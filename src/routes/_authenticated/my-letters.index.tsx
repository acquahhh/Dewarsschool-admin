import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { LETTER_KINDS, buildLetterPdf, downloadBytes, letterFileName, longDate, type LetterDetails, type LetterKind } from "@/lib/hr-letters";
import { PayslipLines } from "@/components/payslip-lines";

export const Route = createFileRoute("/_authenticated/my-letters/")({ component: MyLetters });

type Letter = {
  id: string; letter_type: string; recipient_name: string; subject: string | null; content: string; created_at: string;
  letter_date: string | null; details: LetterDetails | null; portal_at: string | null; read_at: string | null;
};

/** A staff member's own letters and payslips, put on the portal by the school office. */
function MyLetters() {
  const { user } = useAuth();
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data: me } = await supabase.from("teachers").select("id").eq("user_id", user.id).maybeSingle();
      if (!me) return setLetters([]);
      const { data } = await supabase
        .from("letters")
        .select("id, letter_type, recipient_name, subject, content, created_at, letter_date, details, portal_at, read_at")
        .eq("teacher_id", me.id)
        .not("portal_at", "is", null)
        .order("portal_at", { ascending: false });
      const rows = (data as unknown as Letter[]) ?? [];
      setLetters(rows);
      if (rows[0]) setOpenId(rows[0].id);
    })();
  }, [user]);

  const open = letters?.find((l) => l.id === openId) ?? null;

  useEffect(() => {
    if (!open || open.read_at) return;
    supabase.rpc("mark_letter_read", { _letter_id: open.id }).then(({ error }) => {
      if (!error) setLetters((ls) => ls?.map((l) => (l.id === open.id ? { ...l, read_at: new Date().toISOString() } : l)) ?? null);
    });
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const detailsOf = (l: Letter): LetterDetails =>
    l.details ?? { kind: l.letter_type as LetterKind, date: (l.letter_date ?? l.created_at).slice(0, 10), staff: { name: l.recipient_name } };

  async function download(l: Letter) {
    setBusy(true);
    const d = detailsOf(l);
    downloadBytes(await buildLetterPdf(d, l.subject ?? "Letter", l.content), letterFileName(d));
    setBusy(false);
  }

  return (
    <DashboardLayout title="My letters" description="Letters and payslips the school office has sent you.">
      {letters === null ? (
        <div className="p-10 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
      ) : letters.length === 0 ? (
        <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">
          <FileText className="size-6 mx-auto mb-2" /> You have no letters yet.
        </div>
      ) : (
        <div className="grid md:grid-cols-[300px_minmax(0,1fr)] gap-5">
          <ul className="bg-card border rounded-md divide-y self-start overflow-hidden">
            {letters.map((l) => (
              <li key={l.id}>
                <button
                  onClick={() => setOpenId(l.id)}
                  className={`w-full text-left p-3 hover:bg-muted/40 ${l.id === openId ? "bg-muted/60" : ""}`}
                >
                  <div className="flex items-center gap-2">
                    {!l.read_at && <span className="size-2 rounded-full bg-primary shrink-0" aria-label="New" />}
                    <span className={`text-sm ${l.read_at ? "" : "font-semibold"}`}>{l.subject ?? "Letter"}</span>
                  </div>
                  <div className="text-[12px] text-muted-foreground mt-0.5">
                    {LETTER_KINDS.find((k) => k.value === l.letter_type)?.label ?? l.letter_type} · {longDate(l.letter_date ?? l.created_at.slice(0, 10))}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {open && (
            <article className="bg-card border rounded-md">
              <header className="p-5 border-b flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-[19px]">{open.subject}</h2>
                  <div className="text-[12px] text-muted-foreground">{longDate(open.letter_date ?? open.created_at.slice(0, 10))}</div>
                </div>
                <button onClick={() => download(open)} disabled={busy} className="h-9 px-3 rounded-md border inline-flex items-center gap-1.5 text-sm hover:bg-muted">
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Download PDF
                </button>
              </header>
              <div className="p-6">
                {open.letter_type === "payslip"
                  ? <PayslipLines d={detailsOf(open)} />
                  : <pre className="whitespace-pre-wrap font-sans text-[14.5px] leading-relaxed">{open.content}</pre>}
              </div>
            </article>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
