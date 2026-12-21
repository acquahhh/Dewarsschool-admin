import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isEmail, toWhatsAppNumber } from "@/lib/contacts";
import { supabaseUrl } from "@/integrations/supabase/client.server";
import { ordinal, termLabel } from "@/lib/results";

/*
 * Sending report cards to parents.
 *
 * Email goes through Resend (https://resend.com). WhatsApp goes through the WhatsApp Business
 * Cloud API with an approved message template. Set these as Cloudflare secrets:
 *   RESEND_API_KEY, RESULTS_EMAIL_FROM            e.g. "Dewar's School <results@yourschool.com>"
 *   WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATE_NAME, WHATSAPP_TEMPLATE_LANG (default "en")
 * Each parent gets their own child's results, sent to the WhatsApp number saved on that student.
 * Each parent receives the report card as a PDF. The admin's browser builds the PDFs and stores
 * them as report-cards/<token>.pdf (the server plan has too little CPU time to make PDFs).
 * The approved WhatsApp template has a DOCUMENT header (the PDF) and a body with four values:
 *   "Dear Parent, please find attached {{1}}'s report card for {{2}} from Dewar's School.
 *    {{3}}. You can also view it online: {{4}}"
 *   {{1}} student name, {{2}} term, {{3}} average and class position ("Average 71.5 · 3rd of 28 in class"),
 *   {{4}} private report link.
 * All messages in a batch are sent at the same time, and the admin's page sends several batches
 * at once. Without WhatsApp keys, the admin gets a ready-made WhatsApp link per parent instead.
 *
 * Every check is repeated here on the server: only administrators can send, only approved
 * results go out, and nothing is sent for a student who owes fees.
 */

const SCHOOL = "Dewar's School";

function setup() {
  return {
    email: Boolean(process.env.RESEND_API_KEY),
    whatsapp: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE_NAME),
  };
}

export const getSendingSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => setup());

const SendInput = z.object({
  trimester: z.enum(["T1", "T2", "T3"]),
  academic_year: z.string().regex(/^\d{4}$/),
  student_ids: z.array(z.string().uuid()).min(1).max(15),
  /** "prepare" checks who can receive results and makes their private links, without sending. */
  stage: z.enum(["prepare", "send"]).default("send"),
  /** Students whose PDF has been stored as report-cards/<token>.pdf. */
  pdf_ids: z.array(z.string().uuid()).max(15).default([]),
});

export type SendOutcome = {
  student_id: string;
  outcome: "ready" | "sent" | "withheld" | "not_approved" | "no_contact" | "failed";
  owed?: number;
  link?: string;
  token?: string;
  pdf_url?: string;
  email?: { to: string; ok: boolean; error?: string };
  whatsapp?: { to: string; ok: boolean; error?: string };
  /** A wa.me link with the message filled in, when the WhatsApp API isn't set up. */
  whatsapp_link?: string;
};

type StudentRow = {
  id: string;
  full_name: string;
  parent_name: string | null;
  parent_email: string | null;
  parent_phone: string | null;
  parent_whatsapp?: string | null;
  status: string;
};

export const sendResultsBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => SendInput.parse(d))
  .handler(async ({ data, context }): Promise<{ outcomes: SendOutcome[] }> => {
    const db = context.supabase;
    const { data: roles } = await db.from("user_roles").select("role").eq("user_id", context.userId);
    if (!(roles ?? []).some((r) => r.role === "admin" || r.role === "super_admin")) {
      throw new Error("Only administrators can send results");
    }

    const ids = data.student_ids;
    const [stuRes, resRes, subRes, billRes] = await Promise.all([
      db.from("students").select("*").in("id", ids),
      db
        .from("results")
        .select("student_id, subject_id, class_id, total_score, grade, status")
        .eq("trimester", data.trimester)
        .eq("academic_year", data.academic_year)
        .in("student_id", ids),
      db.from("subjects").select("id, name"),
      db.from("bills").select("student_id, amount, amount_paid").in("student_id", ids),
    ]);
    if (stuRes.error) throw new Error(stuRes.error.message);
    if (resRes.error) throw new Error(resRes.error.message);

    const students = (stuRes.data ?? []) as unknown as StudentRow[];
    const results = (resRes.data ?? []) as { student_id: string; subject_id: string; class_id: string | null; total_score: number | null; grade: string | null; status?: string }[];
    const subjectName = new Map((subRes.data ?? []).map((s) => [s.id, s.name]));
    const owedBy = new Map<string, number>();
    for (const b of billRes.data ?? []) {
      owedBy.set(b.student_id, (owedBy.get(b.student_id) ?? 0) + Math.max(Number(b.amount) - Number(b.amount_paid), 0));
    }

    const outcomes: SendOutcome[] = [];
    const eligible: { s: StudentRow; email: string | null; wa: string | null; rows: typeof results }[] = [];

    for (const id of ids) {
      const s = students.find((x) => x.id === id);
      if (!s) continue;
      const rows = results.filter((r) => r.student_id === id);
      const owed = Math.round((owedBy.get(id) ?? 0) * 100) / 100;
      if (owed > 0) { outcomes.push({ student_id: id, outcome: "withheld", owed }); continue; }
      if (rows.length === 0 || rows.some((r) => (r.status ?? "draft") !== "approved")) {
        outcomes.push({ student_id: id, outcome: "not_approved" });
        continue;
      }
      const email = isEmail(s.parent_email) ? s.parent_email!.trim() : null;
      const wa = toWhatsAppNumber(s.parent_whatsapp ?? s.parent_phone);
      if (!email && !wa) { outcomes.push({ student_id: id, outcome: "no_contact" }); continue; }
      eligible.push({ s, email, wa, rows });
    }
    if (eligible.length === 0) return { outcomes };

    // One private link per student and term. Re-sending reuses the same link.
    const { data: releases, error: relErr } = await db
      .from("result_releases")
      .upsert(
        eligible.map((e) => ({ student_id: e.s.id, trimester: data.trimester, academic_year: data.academic_year })),
        { onConflict: "student_id,trimester,academic_year" },
      )
      .select("id, student_id, token");
    if (relErr) throw new Error(relErr.message);

    const positions = await classPositions(db, data.trimester, data.academic_year, eligible.flatMap((e) => e.rows.map((r) => r.class_id)));
    const summaryOf = (e: (typeof eligible)[number]) => {
      const rows = e.rows
        .map((r) => ({ subject: subjectName.get(r.subject_id) ?? "Subject", total: r.total_score, grade: r.grade }))
        .sort((a, b) => a.subject.localeCompare(b.subject));
      const totals = rows.map((r) => Number(r.total ?? 0));
      const average = totals.length ? (totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(1) : "—";
      const pos = positions.get(e.s.id);
      return {
        rows,
        line: rows.map((r) => `${r.subject} ${r.total ?? "—"}${r.grade ? ` (${r.grade})` : ""}`).join(" · "),
        overall: `Average ${average}${pos ? ` · ${ordinal(pos.pos)} of ${pos.of} in class` : ""}`,
      };
    };

    const origin = new URL(getRequest().url).origin;
    if (data.stage === "prepare") {
      for (const e of eligible) {
        const rel = releases!.find((r) => r.student_id === e.s.id)!;
        outcomes.push({ student_id: e.s.id, outcome: "ready", token: rel.token, link: `${origin}/report/${rel.token}` });
      }
      return { outcomes };
    }
    const storageBase = `${supabaseUrl()}/storage/v1/object/public/report-cards`;
    const term = `${termLabel(data.trimester)} ${data.academic_year}`;
    const cfg = setup();
    const deliveries: { release_id: string; channel: "email" | "whatsapp"; recipient: string; status: "sent" | "failed" | "manual"; error: string | null }[] = [];

    const items = eligible.map((e) => {
      const rel = releases!.find((r) => r.student_id === e.s.id)!;
      const link = `${origin}/report/${rel.token}`;
      const pdf = data.pdf_ids.includes(e.s.id) ? `${storageBase}/${rel.token}.pdf` : null;
      const out: SendOutcome = { student_id: e.s.id, outcome: "sent", link, token: rel.token, pdf_url: pdf ?? undefined };
      outcomes.push(out);
      const fileName = `${e.s.full_name.replace(/[^\w .-]/g, "").trim() || "Student"} - ${term} report card.pdf`;
      return { ...e, rel, link, pdf, fileName, out, sum: summaryOf(e) };
    });

    // ---- Email (one batch request) ----
    const emailItems = items.filter((i) => i.email);
    if (emailItems.length) {
      if (!cfg.email) {
        for (const i of emailItems) i.out.email = { to: i.email!, ok: false, error: "Email sending is not set up" };
      } else {
        const from = process.env.RESULTS_EMAIL_FROM || `${SCHOOL} <onboarding@resend.dev>`;
        const payload = emailItems.map((i) => ({
          from,
          to: [i.email!],
          subject: `${i.s.full_name}'s ${term} report card`,
          html: emailHtml({ parent: i.s.parent_name, student: i.s.full_name, term, link: i.link, rows: i.sum.rows, overall: i.sum.overall }),
          text: messageText(i.s.parent_name, i.s.full_name, term, i.link, i.sum, i.pdf),
          ...(i.pdf ? { attachments: [{ filename: i.fileName, path: i.pdf }] } : {}),
        }));
        let error: string | undefined;
        try {
          const res = await fetch("https://api.resend.com/emails/batch", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          if (!res.ok) error = `Email service: ${(await res.text()).slice(0, 200)}`;
        } catch (e) {
          error = `Email service unreachable: ${(e as Error).message}`;
        }
        for (const i of emailItems) {
          i.out.email = { to: i.email!, ok: !error, error };
          deliveries.push({ release_id: i.rel.id, channel: "email", recipient: i.email!, status: error ? "failed" : "sent", error: error ?? null });
        }
      }
    }

    // ---- WhatsApp ----
    await Promise.all(
      items
        .filter((i) => i.wa)
        .map(async (i) => {
          if (!cfg.whatsapp) {
            i.out.whatsapp_link = `https://wa.me/${i.wa}?text=${encodeURIComponent(messageText(i.s.parent_name, i.s.full_name, term, i.link, i.sum, i.pdf ? `${origin}/r/${i.rel.token}` : null))}`;
            deliveries.push({ release_id: i.rel.id, channel: "whatsapp", recipient: i.wa!, status: "manual", error: null });
            return;
          }
          let error: string | undefined;
          if (!i.pdf) {
            i.out.whatsapp = { to: i.wa!, ok: false, error: "The PDF could not be prepared, so WhatsApp was not sent" };
            deliveries.push({ release_id: i.rel.id, channel: "whatsapp", recipient: i.wa!, status: "failed", error: i.out.whatsapp.error! });
            return;
          }
          try {
            const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
              method: "POST",
              headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                to: i.wa,
                type: "template",
                template: {
                  name: process.env.WHATSAPP_TEMPLATE_NAME,
                  language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
                  components: [
                    {
                      type: "header",
                      parameters: [{ type: "document", document: { link: i.pdf, filename: i.fileName } }],
                    },
                    {
                      type: "body",
                      parameters: [
                        { type: "text", text: param(i.s.full_name) },
                        { type: "text", text: param(term) },
                        { type: "text", text: param(i.sum.overall) },
                        { type: "text", text: i.link },
                      ],
                    },
                  ],
                },
              }),
            });
            if (!res.ok) {
              const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
              error = `WhatsApp: ${body.error?.message ?? res.statusText}`;
            }
          } catch (e) {
            error = `WhatsApp unreachable: ${(e as Error).message}`;
          }
          i.out.whatsapp = { to: i.wa!, ok: !error, error };
          deliveries.push({ release_id: i.rel.id, channel: "whatsapp", recipient: i.wa!, status: error ? "failed" : "sent", error: error ?? null });
        }),
    );

    for (const i of items) {
      const anyOk = i.out.email?.ok || i.out.whatsapp?.ok || !!i.out.whatsapp_link;
      if (!anyOk) i.out.outcome = "failed";
    }

    if (deliveries.length) await db.from("result_deliveries").insert(deliveries);
    return { outcomes };
  });

function messageText(parent: string | null, student: string, term: string, link: string, sum: { rows: { subject: string; total: number | null; grade: string | null }[]; overall: string }, pdf?: string | null) {
  if (pdf) {
    return `Dear ${parent?.trim() || "Parent/Guardian"},\n\n${student}'s ${term} report card from ${SCHOOL} is ready.\n\nReport card (PDF):\n${pdf}\n\n${sum.overall}\n\nThank you.\n${SCHOOL}`;
  }
  const lines = sum.rows.map((r) => `• ${r.subject}: ${r.total ?? "—"}${r.grade ? ` (${r.grade})` : ""}`).join("\n");
  return `Dear ${parent?.trim() || "Parent/Guardian"},\n\n${student}'s ${term} results from ${SCHOOL}:\n\n${lines}\n\n${sum.overall}\n\nFull report card:\n${link}\n\nThank you.\n${SCHOOL}`;
}

/** WhatsApp template values can't be empty or contain line breaks, tabs or long runs of spaces. */
function param(text: string, max = 200) {
  const clean = text.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim() || "—";
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Each student's overall position in their class this term, ranked by average, as on the report card. */
async function classPositions(db: any, trimester: string, year: string, classIds: (string | null)[]) {
  const ids = [...new Set(classIds.filter(Boolean))] as string[];
  const out = new Map<string, { pos: number; of: number }>();
  if (ids.length === 0) return out;
  const rows: { student_id: string; class_id: string; total_score: number | null }[] = [];
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await db
      .from("results")
      .select("student_id, class_id, total_score")
      .eq("trimester", trimester)
      .eq("academic_year", year)
      .eq("status", "approved")
      .in("class_id", ids)
      .order("id")
      .range(from, from + 999);
    if (error) return out;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const byClass = new Map<string, Map<string, number[]>>();
  for (const r of rows) {
    const c = byClass.get(r.class_id) ?? new Map<string, number[]>();
    const list = c.get(r.student_id) ?? [];
    list.push(Number(r.total_score ?? 0));
    c.set(r.student_id, list);
    byClass.set(r.class_id, c);
  }
  for (const students of byClass.values()) {
    const avgs = [...students].map(([id, t]) => ({ id, avg: t.reduce((a, b) => a + b, 0) / t.length })).sort((a, b) => b.avg - a.avg);
    avgs.forEach((a, i) => {
      // Ties share a position, like rank() on the report card.
      const pos = i > 0 && a.avg === avgs[i - 1].avg ? out.get(avgs[i - 1].id)!.pos : i + 1;
      out.set(a.id, { pos, of: avgs.length });
    });
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function emailHtml(p: { parent: string | null; student: string; term: string; link: string; overall: string; rows: { subject: string; total: number | null; grade: string | null }[] }) {
  const rows = [...p.rows]
    .sort((a, b) => a.subject.localeCompare(b.subject))
    .map(
      (r) =>
        `<tr><td style="padding:8px 12px;border-top:1px solid #e3e0d8">${esc(r.subject)}</td><td style="padding:8px 12px;border-top:1px solid #e3e0d8;text-align:right">${r.total ?? "—"}</td><td style="padding:8px 12px;border-top:1px solid #e3e0d8;text-align:center;font-weight:600">${esc(r.grade ?? "—")}</td></tr>`,
    )
    .join("");
  const avg = p.rows.length ? (p.rows.reduce((a, r) => a + Number(r.total ?? 0), 0) / p.rows.length).toFixed(1) : "—";
  return `<!doctype html><html><body style="margin:0;background:#f6f5f1;font-family:Arial,Helvetica,sans-serif;color:#1b1f2a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f5f1;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e0d8;border-radius:6px;overflow:hidden">
<tr><td style="background:#24318f;height:6px;line-height:6px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px 28px 8px">
<div style="font-family:Georgia,serif;font-size:22px;font-weight:600">${SCHOOL}</div>
<div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#5b6170">Truth &amp; Virtue</div>
</td></tr>
<tr><td style="padding:12px 28px 4px;font-size:15px;line-height:1.6">
<p style="margin:0 0 12px">Dear ${esc(p.parent?.trim() || "Parent/Guardian")},</p>
<p style="margin:0 0 16px"><strong>${esc(p.student)}</strong>'s ${esc(p.term)} report card is ready. A summary is below.</p>
</td></tr>
<tr><td style="padding:0 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border:1px solid #e3e0d8;border-radius:4px">
<tr style="background:#f6f5f1;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#5b6170"><td style="padding:8px 12px">Subject</td><td style="padding:8px 12px;text-align:right">Total</td><td style="padding:8px 12px;text-align:center">Grade</td></tr>
${rows}
<tr style="font-weight:600"><td style="padding:8px 12px;border-top:2px solid #1b1f2a">Average</td><td style="padding:8px 12px;border-top:2px solid #1b1f2a;text-align:right">${avg}</td><td style="border-top:2px solid #1b1f2a"></td></tr>
</table>
</td></tr>
<tr><td style="padding:24px 28px" align="left">
<p style="margin:0 0 16px;font-size:14px;font-weight:600">${esc(p.overall)}</p>
<a href="${esc(p.link)}" style="display:inline-block;background:#24318f;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:4px;font-weight:600;font-size:14px">View full report card</a>
<p style="margin:16px 0 0;font-size:12px;color:#5b6170">The full report shows class scores, exam scores, positions and remarks, and can be printed or saved as a PDF.</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e3e0d8;font-size:12px;color:#5b6170">${SCHOOL} · This email was sent to the parent or guardian on record.</td></tr>
</table></td></tr></table></body></html>`;
}
