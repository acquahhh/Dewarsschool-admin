import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Archive, Download, Loader2, Printer, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isSchemaMissing, termLabel } from "@/lib/results";
import { buildReportPdf, reportFileName } from "@/lib/report-pdf";
import { ReportCard, ReportCardPrintStyles, type ReportCardData } from "./report-card";

type Entry = {
  id: string;
  student_id: string;
  student_code: string | null;
  student_name: string;
  class_name: string | null;
  trimester: string;
  academic_year: string;
  data: ReportCardData;
  archived_at: string;
  reverted_at?: string | null;
  revert_note?: string | null;
};

/**
 * Every approved end-of-term report card, kept permanently. Cards stay here even after a
 * student leaves or a class is renamed or removed.
 */
export function ArchiveTab({ trimester, year, query: outer = "" }: { trimester: string; year: string; query?: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  const [className, setClassName] = useState("");
  const [query, setQuery] = useState(outer);
  useEffect(() => setQuery(outer), [outer]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    supabase
      .from("report_card_archive")
      .select("*")
      .eq("trimester", trimester)
      .eq("academic_year", year)
      .order("class_name")
      .order("student_name")
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoading(false);
        setMissing(isSchemaMissing(error));
        if (error && !isSchemaMissing(error)) return toast.error(error.message);
        setEntries((data ?? []) as unknown as Entry[]);
        setOpenId(null);
      });
    return () => { cancelled = true; };
  }, [trimester, year]);

  const classNames = useMemo(() => [...new Set(entries.map((e) => e.class_name ?? "No class"))], [entries]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(
      (e) =>
        (!className || (e.class_name ?? "No class") === className) &&
        (!q || e.student_name.toLowerCase().includes(q) || (e.student_code ?? "").toLowerCase().includes(q)),
    );
  }, [entries, className, query]);
  const open = entries.find((e) => e.id === openId) ?? null;

  async function download(e: Entry) {
    setDownloading(true);
    try {
      const bytes = await buildReportPdf(e.data);
      const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = reportFileName(e.data);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      toast.error(`Could not make the PDF: ${(err as Error).message}`);
    }
    setDownloading(false);
  }

  if (missing) {
    return (
      <div className="bg-card border rounded-md p-8 text-center text-sm text-muted-foreground">
        The archive needs the database update <code>20261222210000_result_review_and_archive.sql</code>.
      </div>
    );
  }

  if (open) {
    return (
      <div className="grid lg:grid-cols-[1fr_280px] gap-5 items-start">
        <div className="min-w-0"><ReportCard data={open.data} /></div>
        <aside className="space-y-3 print:hidden lg:sticky lg:top-4">
          <div className="bg-card border rounded-md p-4 space-y-2.5">
            <div className="font-medium">{open.student_name}</div>
            <div className="text-[12px] text-muted-foreground">
              {open.class_name ?? "No class"} · {termLabel(open.trimester)} {open.academic_year}
            </div>
            <div className="text-[12px] text-muted-foreground">
              Saved {new Date(open.archived_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
            </div>
            {open.reverted_at && (
              <div className="text-[12px] rounded-md bg-warning/10 border border-warning/30 p-2">
                <strong>Approval reverted</strong> on {new Date(open.reverted_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                {open.revert_note ? `: ${open.revert_note}` : ""}. This is the version that was approved; it is replaced when the corrected results are approved.
              </div>
            )}
            <button onClick={() => download(open)} disabled={downloading} className="w-full h-10 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60">
              {downloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Download PDF
            </button>
            <button onClick={() => window.print()} className="w-full h-10 rounded-md border bg-card text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-muted">
              <Printer className="size-4" /> Print
            </button>
            <button onClick={() => setOpenId(null)} className="w-full h-9 rounded-md text-sm text-primary hover:underline">Back to the archive</button>
          </div>
        </aside>
        <ReportCardPrintStyles />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <p className="text-[13px] text-muted-foreground max-w-2xl mr-auto">
          Every report card is saved here the moment it is approved, and kept for good, even after a student leaves. Choose the
          term and year above to look back at any end of term.
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">Class</span>
          <select value={className} onChange={(e) => setClassName(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-40">
            <option value="">All classes</option>
            {classNames.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="relative">
          <Search className="size-4 absolute left-3 top-3 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a student" className="h-10 pl-9 pr-3 rounded-md border border-input bg-card w-56" />
        </label>
      </div>

      <div className="bg-card border rounded-md overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="p-3 text-left">Student</th>
              <th className="p-3 text-left">Class</th>
              <th className="p-3 text-right">Subjects</th>
              <th className="p-3 text-right">Average</th>
              <th className="p-3 text-right">Position</th>
              <th className="p-3 text-right">Saved</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-10 text-center text-muted-foreground">
                  <Archive className="size-5 inline mb-2" />
                  <div>No approved report cards for {termLabel(trimester)} {year} yet.</div>
                </td>
              </tr>
            ) : (
              shown.map((e) => {
                const totals = e.data.results.map((r) => Number(r.total ?? 0));
                const avg = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
                return (
                  <tr key={e.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => setOpenId(e.id)}>
                    <td className="p-3">
                      <div className="font-medium text-primary">{e.student_name}</div>
                      <div className="text-[11px] text-muted-foreground font-mono">{e.student_code}</div>
                      {e.reverted_at && <span className="mt-0.5 inline-block text-[10px] px-1.5 py-0.5 rounded bg-warning/15 text-warning font-medium">Approval reverted</span>}
                    </td>
                    <td className="p-3">{e.class_name ?? "—"}</td>
                    <td className="p-3 text-right tabular-nums">{e.data.results.length}</td>
                    <td className="p-3 text-right tabular-nums">{avg === null ? "—" : avg.toFixed(1)}</td>
                    <td className="p-3 text-right tabular-nums">
                      {e.data.overall_position ? `${e.data.overall_position} of ${e.data.class_size}` : "—"}
                    </td>
                    <td className="p-3 text-right text-[12px] text-muted-foreground">
                      {new Date(e.archived_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
