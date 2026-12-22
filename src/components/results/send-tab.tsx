import { matchesStudent } from "@/components/search-box";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Mail, MessageCircle, Send, Wallet, UserX, Clock, FileText, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isEmail, toWhatsAppNumber } from "@/lib/contacts";
import { termLabel, statusOf } from "@/lib/results";
import { getSendingSetup, sendResultsBatch, type SendOutcome } from "@/lib/results.functions";
import { sortClasses } from "@/lib/classes";
import type { Cls } from "./types";
import type { ReportCardData } from "./report-card";
import { buildReportPdf, reportFileName } from "@/lib/report-pdf";

type Pdf = { file: File; url: string };

/** Build a student's report card PDF from the same data the parent's link shows, and store it. */
async function makeAndStorePdf(token: string, link: string): Promise<File> {
  const { data, error } = await supabase.rpc("get_report_card", { _token: token });
  if (error) throw new Error(error.message);
  const card = data as unknown as ({ found: boolean; withheld?: boolean } & ReportCardData);
  if (!card?.found || card.withheld) throw new Error("Report card not available");
  const bytes = await buildReportPdf(card, { link });
  const file = new File([bytes as unknown as BlobPart], reportFileName(card), { type: "application/pdf" });
  const { error: upErr } = await supabase.storage.from("report-cards").upload(`${token}.pdf`, file, { upsert: true, contentType: "application/pdf" });
  if (upErr) throw new Error(upErr.message);
  return file;
}

type Category = "ready" | "withheld" | "not_approved" | "no_contact";
type Row = {
  id: string;
  full_name: string;
  student_id: string;
  class_id: string | null;
  parent_name: string | null;
  email: string | null;
  wa: string | null;
  owed: number;
  subjects: number;
  approved: number;
  category: Category;
  /** Last time it went out by email or the WhatsApp API. */
  lastSent: string | null;
  /** Last time a WhatsApp link was prepared for the admin to send by hand. */
  lastManual: string | null;
};

const BATCH = 15;
/** How many batches are sent at once. */
const PARALLEL = 8;
const PAGE = 1000;

/** Supabase returns at most 1000 rows per request, so read big tables page by page. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

const money = (n: number) => `GH₵ ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * One button sends every eligible student's report card to their parents by email and WhatsApp.
 * Students who owe fees, whose results aren't approved, or who have no parent contact are left out.
 */
export function SendTab({ classes, trimester, year, query = "" }: { classes: Cls[]; trimester: string; year: string; query?: string }) {
  const getSetup = useServerFn(getSendingSetup);
  const send = useServerFn(sendResultsBatch);

  const [setup, setSetup] = useState<{ email: boolean; whatsapp: boolean } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [classFilter, setClassFilter] = useState("__all");
  const [view, setView] = useState<Category | "all">("ready");
  const [skipSent, setSkipSent] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = useState<SendOutcome[]>([]);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const pdfs = useRef(new Map<string, Pdf>());
  const canShareFiles = typeof navigator !== "undefined" && !!navigator.canShare &&
    navigator.canShare({ files: [new File([""], "x.pdf", { type: "application/pdf" })] });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    getSetup().then(setSetup).catch(() => setSetup({ email: false, whatsapp: false }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [students, results, bills, releases] = await Promise.all([
          fetchAll<Record<string, unknown>>((a, b) => supabase.from("students").select("*").eq("status", "active").order("full_name").range(a, b)),
          fetchAll<{ student_id: string; status?: string }>((a, b) =>
            supabase.from("results").select("student_id, status").eq("trimester", trimester).eq("academic_year", year).range(a, b),
          ),
          fetchAll<{ student_id: string; amount: number; amount_paid: number }>((a, b) =>
            supabase.from("bills").select("student_id, amount, amount_paid").range(a, b),
          ),
          fetchAll<{ student_id: string; result_deliveries: { status: string; created_at: string }[] }>((a, b) =>
            supabase
              .from("result_releases")
              .select("student_id, result_deliveries(status, created_at)")
              .eq("trimester", trimester)
              .eq("academic_year", year)
              .range(a, b),
          ),
        ]);
        if (cancelled) return;

        const owed = new Map<string, number>();
        for (const b of bills) owed.set(b.student_id, (owed.get(b.student_id) ?? 0) + Math.max(Number(b.amount) - Number(b.amount_paid), 0));
        const counts = new Map<string, { n: number; ok: number }>();
        for (const r of results) {
          const c = counts.get(r.student_id) ?? { n: 0, ok: 0 };
          c.n += 1;
          if (statusOf(r) === "approved") c.ok += 1;
          counts.set(r.student_id, c);
        }
        const sent = new Map<string, string>();
        const manual = new Map<string, string>();
        const latest = (ds: { status: string; created_at: string }[], st: string) =>
          ds.filter((d) => d.status === st).map((d) => d.created_at).sort().pop();
        for (const rel of releases) {
          const ok = latest(rel.result_deliveries ?? [], "sent");
          const by = latest(rel.result_deliveries ?? [], "manual");
          if (ok) sent.set(rel.student_id, ok);
          if (by) manual.set(rel.student_id, by);
        }

        setRows(
          students.map((s) => {
            const id = s.id as string;
            const email = isEmail(s.parent_email as string) ? (s.parent_email as string).trim() : null;
            const wa = toWhatsAppNumber((s.parent_whatsapp as string) ?? (s.parent_phone as string));
            const c = counts.get(id) ?? { n: 0, ok: 0 };
            const o = Math.round((owed.get(id) ?? 0) * 100) / 100;
            const category: Category =
              o > 0 ? "withheld" : c.n === 0 || c.ok < c.n ? "not_approved" : !email && !wa ? "no_contact" : "ready";
            return {
              id,
              full_name: s.full_name as string,
              student_id: s.student_id as string,
              class_id: (s.current_class_id as string) ?? null,
              parent_name: (s.parent_name as string) ?? null,
              email,
              wa,
              owed: o,
              subjects: c.n,
              approved: c.ok,
              category,
              lastSent: sent.get(id) ?? null,
              lastManual: manual.get(id) ?? null,
            };
          }),
        );
      } catch (e) {
        if (!cancelled) toast.error((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [trimester, year, reload]);

  const inScope = useMemo(() => rows.filter((r) => classFilter === "__all" || r.class_id === classFilter), [rows, classFilter]);
  const counts = useMemo(() => {
    const c = { ready: 0, withheld: 0, not_approved: 0, no_contact: 0, owedTotal: 0 };
    for (const r of inScope) { c[r.category] += 1; if (r.category === "withheld") c.owedTotal += r.owed; }
    return c;
  }, [inScope]);
  const toSend = inScope.filter((r) => r.category === "ready" && !(skipSent && (r.lastSent || r.lastManual)));
  const visible = (view === "all" ? inScope : inScope.filter((r) => r.category === view)).filter((r) => matchesStudent(query, r));
  const className = (id: string | null) => classes.find((c) => c.id === id)?.name ?? "—";

  async function sendTo(list: Row[]) {
    if (list.length === 0) return toast("No parents to send to");
    setOutcomes([]);
    setOpened(new Set());
    setProgress({ done: 0, total: list.length });
    // Every batch goes out at the same time (a few requests in flight at once), so all parents
    // get their child's results together instead of one after another.
    const all: SendOutcome[] = [];
    let pdfError: string | null = null;
    const chunks: Row[][] = [];
    for (let i = 0; i < list.length; i += BATCH) chunks.push(list.slice(i, i + BATCH));
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < chunks.length) {
        const chunk = chunks[next++];
        const base = { trimester: trimester as "T1", academic_year: year };
        try {
          // 1. Check who can receive results and get their private links.
          const prep = await send({ data: { ...base, student_ids: chunk.map((r) => r.id), stage: "prepare" } });
          all.push(...prep.outcomes.filter((o) => o.outcome !== "ready"));
          const ready = prep.outcomes.filter((o) => o.outcome === "ready" && o.token);
          if (ready.length) {
            // 2. Make each student's PDF report card and store it.
            const pdfIds = (
              await Promise.all(
                ready.map(async (o) => {
                  try {
                    const file = await makeAndStorePdf(o.token!, o.link!);
                    pdfs.current.set(o.student_id, { file, url: URL.createObjectURL(file) });
                    return o.student_id;
                  } catch (e) {
                    pdfError ??= (e as Error).message;
                    return null;
                  }
                }),
              )
            ).filter((x): x is string => !!x);
            // 3. Send: every parent gets their own child's PDF.
            const res = await send({ data: { ...base, student_ids: ready.map((o) => o.student_id), pdf_ids: pdfIds } });
            all.push(...res.outcomes);
          }
        } catch (e) {
          all.push(...chunk.map((r) => ({ student_id: r.id, outcome: "failed" as const, email: { to: r.email ?? "", ok: false, error: (e as Error).message } })));
        }
        done += chunk.length;
        setProgress({ done, total: list.length });
        setOutcomes([...all]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, chunks.length) }, worker));
    setProgress(null);
    if (pdfError) {
      toast.error(/bucket|not found/i.test(pdfError)
        ? "PDF report cards couldn't be saved. Run the database update 20261222120000_report_card_pdfs.sql in Supabase."
        : `Some PDF report cards couldn't be made: ${pdfError}`);
    }
    const ok = all.filter((o) => o.outcome === "sent").length;
    const failed = all.filter((o) => o.outcome === "failed").length;
    if (failed) toast.error(`${failed} could not be sent. See the details below.`);
    toast.success(`Report cards released for ${ok} student(s)`);
    setReload((n) => n + 1);
  }

  async function sendAll() {
    const channels = [setup?.email && "email", "WhatsApp"].filter(Boolean).join(" and ");
    if (!confirm(`Send ${termLabel(trimester)} ${year} report cards to the parents of ${toSend.length} student(s) by ${channels}?\n\nStudents who owe fees will not receive results.`)) return;
    await sendTo(toSend);
  }

  const waLinks = outcomes.filter((o) => o.whatsapp_link);
  // "Not set up" is already explained above, so only list it when the parent got nothing at all.
  const NOT_SET_UP = "Email sending is not set up";
  const failures = outcomes.filter(
    (o) => o.outcome === "failed" || (o.email && !o.email.ok && o.email.error !== NOT_SET_UP) || o.whatsapp?.ok === false,
  );
  const nameOf = (id: string) => rows.find((r) => r.id === id)?.full_name ?? "Student";

  return (
    <div className="space-y-5">
      {setup && (!setup.email || !setup.whatsapp) && (
        <div className="rounded-md border bg-card px-4 py-3 text-[13px] space-y-1.5">
          {!setup.email && (
            <p className="flex gap-2"><AlertTriangle className="size-4 text-warning shrink-0 mt-0.5" />
              <span><strong>Email isn't set up yet.</strong> Add the <code>RESEND_API_KEY</code> and <code>RESULTS_EMAIL_FROM</code> secrets in Cloudflare to send results by email.</span></p>
          )}
          {!setup.whatsapp && (
            <p className="flex gap-2"><MessageCircle className="size-4 text-success shrink-0 mt-0.5" />
              <span><strong>WhatsApp:</strong> after sending you'll get a Send PDF button for each parent, with their own child's report card, to send from the school's phone. Add the WhatsApp Business API secrets so every parent's PDF goes out automatically at the same time.</span></p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat icon={<CheckCircle2 className="size-4" />} tone="text-success" label="Ready to send" value={counts.ready} active={view === "ready"} onClick={() => setView("ready")} />
        <Stat icon={<Wallet className="size-4" />} tone="text-destructive" label="Withheld: fees owed" value={counts.withheld} sub={counts.withheld ? money(counts.owedTotal) : undefined} active={view === "withheld"} onClick={() => setView("withheld")} />
        <Stat icon={<Clock className="size-4" />} tone="text-warning" label="Results not approved" value={counts.not_approved} active={view === "not_approved"} onClick={() => setView("not_approved")} />
        <Stat icon={<UserX className="size-4" />} tone="text-muted-foreground" label="No parent contact" value={counts.no_contact} active={view === "no_contact"} onClick={() => setView("no_contact")} />
      </div>

      <div className="bg-card border rounded-md p-4 flex flex-col md:flex-row md:items-center gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            <option value="__all">Whole school</option>
            {sortClasses(classes).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={skipSent} onChange={(e) => setSkipSent(e.target.checked)} />
            Skip parents who already received this term's results
          </label>
        </div>
        <button
          onClick={sendAll}
          disabled={!!progress || loading || toSend.length === 0}
          className="h-11 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-50"
        >
          {progress ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {progress ? `Sending ${progress.done}/${progress.total}…` : `Send results to ${toSend.length} parent${toSend.length === 1 ? "" : "s"}`}
        </button>
      </div>

      {progress && (
        <div className="h-1.5 rounded bg-muted overflow-hidden">
          <div className="h-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
      )}

      {waLinks.length > 0 && (
        <div className="bg-card border rounded-md">
          <div className="px-4 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3">
            <h3 className="text-[15px] flex items-center gap-2"><MessageCircle className="size-4 text-success shrink-0" /> WhatsApp messages to send ({opened.size}/{waLinks.length} opened)</h3>
            <span className="text-[12px] text-muted-foreground">
              Open chat opens WhatsApp on the parent's own number, with a link to their child's PDF. Just tap send.
            </span>
          </div>
          <ul className="divide-y max-h-80 overflow-auto">
            {waLinks.map((o) => (
              <li key={o.student_id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                <span className="min-w-0">
                  <span className={opened.has(o.student_id) ? "text-muted-foreground line-through" : ""}>{nameOf(o.student_id)}</span>
                  <span className="block text-[12px] text-muted-foreground tabular-nums">+{o.whatsapp_link?.match(/wa\.me\/(\d+)/)?.[1]}</span>
                </span>
                <span className="flex gap-2 shrink-0">
                  {pdfs.current.get(o.student_id) && canShareFiles && (
                    <button
                      onClick={async () => {
                        const pdf = pdfs.current.get(o.student_id)!;
                        try { await navigator.share({ files: [pdf.file] }); } catch { /* share sheet closed */ }
                      }}
                      className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-muted"
                      title="Attach the PDF file (you choose the chat)"
                    >
                      <Share2 className="size-3.5" /> Attach file
                    </button>
                  )}
                  {pdfs.current.get(o.student_id) && !canShareFiles && (
                    <a
                      href={pdfs.current.get(o.student_id)!.url}
                      download={pdfs.current.get(o.student_id)!.file.name}
                      className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1.5 hover:bg-muted"
                      title="Download the PDF"
                    >
                      <FileText className="size-3.5" /> PDF
                    </a>
                  )}
                  <a
                    href={o.whatsapp_link}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpened((s) => new Set(s).add(o.student_id))}
                    className="h-8 px-3 rounded-md bg-success text-success-foreground text-[12px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    title={`Opens the chat with ${o.whatsapp_link?.match(/wa\.me\/(\d+)/)?.[1] ?? "the parent"}`}
                  >
                    <MessageCircle className="size-3.5" /> Open chat
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {failures.length > 0 && (
        <div className="bg-card border border-destructive/30 rounded-md">
          <div className="px-4 py-3 border-b text-[15px] text-destructive">Problems while sending</div>
          <ul className="divide-y text-[13px]">
            {failures.map((o) => (
              <li key={o.student_id} className="px-4 py-2.5">
                <span className="font-medium">{nameOf(o.student_id)}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {o.outcome === "failed" && o.email?.error === NOT_SET_UP && !o.whatsapp && !o.whatsapp_link
                    ? "This parent only has an email address, and email sending isn't set up yet."
                    : [o.email?.error, o.whatsapp?.error].filter(Boolean).join(" · ") || "Not sent"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-card border rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b flex flex-wrap gap-1.5 text-[12px]">
          {([["ready", "Ready"], ["withheld", "Fees owed"], ["not_approved", "Not approved"], ["no_contact", "No contact"], ["all", "All students"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setView(k)} className={`h-7 px-2.5 rounded ${view === k ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{l}</button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Student</th>
                <th className="p-3 text-left">Class</th>
                <th className="p-3 text-left">Parent contact</th>
                <th className="p-3 text-left">Results</th>
                <th className="p-3 text-left">Status</th>
                <th className="p-3 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
              ) : visible.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No students in this list.</td></tr>
              ) : (
                visible.map((r) => (
                  <tr key={r.id} className="border-t">
                    <td className="p-3">
                      <div className="font-medium">{r.full_name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{r.student_id}</div>
                    </td>
                    <td className="p-3 text-muted-foreground">{className(r.class_id)}</td>
                    <td className="p-3 text-[12px]">
                      <div className="text-foreground">{r.parent_name ?? "—"}</div>
                      <div className="flex flex-wrap gap-x-3 text-muted-foreground">
                        {r.email && <span className="inline-flex items-center gap-1"><Mail className="size-3" />{r.email}</span>}
                        {r.wa && <span className="inline-flex items-center gap-1"><MessageCircle className="size-3" />+{r.wa}</span>}
                        {!r.email && !r.wa && <span className="text-destructive">Add an email or WhatsApp number on the student's record</span>}
                      </div>
                    </td>
                    <td className="p-3 text-[12px] tabular-nums">{r.subjects ? `${r.approved}/${r.subjects} approved` : "None yet"}</td>
                    <td className="p-3 text-[12px]">
                      {r.category === "withheld" ? (
                        <span className="px-2 py-0.5 rounded bg-destructive/10 text-destructive font-medium">Owes {money(r.owed)}</span>
                      ) : r.category === "ready" ? (
                        r.lastSent ? (
                          <span className="px-2 py-0.5 rounded bg-success/15 text-success">Sent {new Date(r.lastSent).toLocaleDateString()}</span>
                        ) : r.lastManual ? (
                          <span className="px-2 py-0.5 rounded bg-success/10 text-success">WhatsApp link made {new Date(r.lastManual).toLocaleDateString()}</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-primary/10 text-primary">Ready</span>
                        )
                      ) : r.category === "not_approved" ? (
                        <span className="px-2 py-0.5 rounded bg-warning/10 text-warning">Awaiting approval</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground">No contact</span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      {r.category === "ready" && (
                        <button onClick={() => sendTo([r])} disabled={!!progress} className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1 hover:bg-muted disabled:opacity-40">
                          <Send className="size-3.5" /> {r.lastSent || r.lastManual ? "Resend" : "Send"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, tone, label, value, sub, active, onClick }: { icon: React.ReactNode; tone: string; label: string; value: number; sub?: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`text-left bg-card border rounded-md p-4 transition ${active ? "border-primary ring-2 ring-primary/15" : "hover:border-foreground/20"}`}>
      <div className={`flex items-center gap-1.5 text-[12px] font-medium ${tone}`}>{icon}{label}</div>
      <div className="mt-1.5 font-display text-[28px] leading-none">{value}</div>
      {sub && <div className="mt-1 text-[12px] text-muted-foreground">{sub}</div>}
    </button>
  );
}
