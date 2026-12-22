import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isEmail } from "@/lib/contacts";

/*
 * Emails an HR letter or payslip to the staff member, with the PDF (made in the browser)
 * attached. Uses the same Resend account as results: RESEND_API_KEY and RESULTS_EMAIL_FROM.
 */

const Input = z.object({
  letter_id: z.string().uuid(),
  pdf_base64: z.string().min(100).max(3_000_000),
  file_name: z.string().min(1).max(160),
});

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const emailStaffLetter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Input.parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean; to?: string; error?: string }> => {
    const db = context.supabase;
    const { data: roles } = await db.from("user_roles").select("role").eq("user_id", context.userId);
    if (!(roles ?? []).some((r) => r.role === "admin" || r.role === "super_admin")) {
      throw new Error("Only an administrator can send staff letters.");
    }

    const { data: letter, error } = await db
      .from("letters")
      .select("id, subject, letter_type, recipient_name, teacher_id")
      .eq("id", data.letter_id)
      .maybeSingle();
    if (error || !letter) throw new Error(error?.message ?? "Letter not found");

    let to: string | null = null;
    if (letter.teacher_id) {
      const { data: t } = await db.from("teachers").select("email").eq("id", letter.teacher_id).maybeSingle();
      to = t?.email ?? null;
    }
    const record = async (ok: boolean, err?: string) => {
      await db
        .from("letters")
        .update(ok ? { emailed_to: to, emailed_at: new Date().toISOString(), email_error: null } : { emailed_to: to, email_error: err ?? "Not sent" })
        .eq("id", letter.id);
    };

    if (!to || !isEmail(to)) {
      await record(false, "No email address on the staff record");
      return { ok: false, error: "This staff member has no email address. Add one on the Staff page." };
    }
    if (!process.env.RESEND_API_KEY) {
      await record(false, "Email is not set up");
      return { ok: false, to, error: "Email sending is not set up. Add RESEND_API_KEY and RESULTS_EMAIL_FROM in Cloudflare." };
    }

    const subject = letter.subject || "Letter from Dewar's School";
    const first = letter.recipient_name.split(" ")[0];
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1b1f2a;line-height:1.5">
<p>Dear ${esc(first)},</p>
<p>Please find attached your ${letter.letter_type === "payslip" ? "payslip" : "letter"} from Dewar's School: <strong>${esc(subject)}</strong>.</p>
<p>You can also read it in the school portal under <em>My letters</em>.</p>
<p>Dewar's School<br><span style="color:#5b6170">Truth &amp; Virtue</span></p></div>`;

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.RESULTS_EMAIL_FROM || "Dewar's School <onboarding@resend.dev>",
          to: [to],
          subject,
          html,
          text: `Dear ${first},\n\nPlease find attached your ${letter.letter_type === "payslip" ? "payslip" : "letter"} from Dewar's School: ${subject}.\nYou can also read it in the school portal under My letters.\n\nDewar's School`,
          attachments: [{ filename: data.file_name, content: data.pdf_base64 }],
        }),
      });
      if (!res.ok) {
        const err = `Email service: ${(await res.text()).slice(0, 200)}`;
        await record(false, err);
        return { ok: false, to, error: err };
      }
    } catch (e) {
      const err = `Email service unreachable: ${(e as Error).message}`;
      await record(false, err);
      return { ok: false, to, error: err };
    }
    await record(true);
    return { ok: true, to };
  });
