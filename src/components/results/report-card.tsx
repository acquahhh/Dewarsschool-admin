import logo from "@/assets/dewars-logo.png";
import { CA_MAX, EXAM_MAX, GRADE_MEANING, fmt, gradeOf, ordinal, termLabel } from "@/lib/results";

export type ReportCardData = {
  student: { full_name: string; student_id: string; photo_url: string | null; class_name: string | null };
  trimester: string;
  academic_year: string;
  results: {
    subject: string;
    class_assessment: number | null;
    exam_score: number | null;
    total: number | null;
    grade: string | null;
    position?: number | null;
    of?: number | null;
    remarks?: string | null;
  }[];
  overall_position?: number | null;
  class_size?: number | null;
  principal_remarks?: string | null;
};

/** A printable A4 report card. `draft` adds a visible "not yet approved" notice. */
export function ReportCard({ data, draft = false }: { data: ReportCardData; draft?: boolean }) {
  const rows = data.results;
  const totals = rows.map((r) => Number(r.total ?? 0));
  const average = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;

  return (
    <article className="report-card relative bg-white text-[#1b1f2a] border rounded-md print:border-0 print:rounded-none overflow-hidden">
      {draft && (
        <div className="bg-warning/10 text-warning text-[12px] font-medium px-6 py-2 border-b print:border-b-0">
          Waiting for approval: some subjects on this card are submitted but not yet approved. Parents only receive approved results.
        </div>
      )}
      <div className="h-1.5 bg-primary print:bg-[#24318f]" />

      <header className="px-6 sm:px-8 pt-6 pb-5 flex items-start justify-between gap-6 border-b">
        <div className="flex items-center gap-4">
          <img src={logo} alt="Dewar's School crest" className="size-16 shrink-0" />
          <div>
            <div className="font-display text-[22px] leading-tight font-semibold">Dewar's School</div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Truth &amp; Virtue</div>
            <div className="mt-2 text-[13px]">
              Terminal report · {termLabel(data.trimester)} · {data.academic_year}
            </div>
          </div>
        </div>
        {data.student.photo_url && (
          <img src={data.student.photo_url} alt="" className="size-20 rounded-sm object-cover border shrink-0" />
        )}
      </header>

      <dl className="px-6 sm:px-8 py-4 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 text-[13px] border-b bg-[#f6f5f1]/60">
        <Info label="Student" value={data.student.full_name} strong />
        <Info label="Student ID" value={data.student.student_id} mono />
        <Info label="Class" value={data.student.class_name ?? "—"} />
        <Info
          label="Position in class"
          value={data.overall_position ? `${ordinal(data.overall_position)} of ${data.class_size}` : "—"}
        />
      </dl>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px] min-w-[560px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted-foreground border-b">
              <th className="px-6 sm:px-8 py-2.5 text-left font-medium">Subject</th>
              <th className="px-3 py-2.5 text-right font-medium">Class /{CA_MAX}</th>
              <th className="px-3 py-2.5 text-right font-medium">Exam /{EXAM_MAX}</th>
              <th className="px-3 py-2.5 text-right font-medium">Total</th>
              <th className="px-3 py-2.5 text-center font-medium">Grade</th>
              <th className="px-3 py-2.5 text-center font-medium">Pos.</th>
              <th className="px-6 sm:px-8 py-2.5 text-left font-medium">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-8 py-10 text-center text-muted-foreground">No results recorded for this term.</td>
              </tr>
            ) : (
              rows.map((r, i) => (
                <tr key={`${r.subject}-${i}`} className="border-b last:border-b-0">
                  <td className="px-6 sm:px-8 py-2.5 font-medium">{r.subject}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmt(r.class_assessment)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmt(r.exam_score)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{fmt(r.total)}</td>
                  <td className="px-3 py-2.5 text-center font-semibold">{r.grade ?? "—"}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-muted-foreground">
                    {r.position ? ordinal(r.position) : "—"}
                  </td>
                  <td className="px-6 sm:px-8 py-2.5 text-muted-foreground">{r.remarks || GRADE_MEANING[r.grade ?? ""] || ""}</td>
                </tr>
              ))
            )}
          </tbody>
          {average !== null && (
            <tfoot>
              <tr className="border-t-2 border-[#1b1f2a]/80 font-semibold">
                <td className="px-6 sm:px-8 py-3">Average</td>
                <td colSpan={2} />
                <td className="px-3 py-3 text-right tabular-nums">{average.toFixed(1)}</td>
                <td className="px-3 py-3 text-center">{gradeOf(average)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <section className="px-6 sm:px-8 py-5 border-t grid sm:grid-cols-[1fr_auto] gap-6 text-[13px]">
        <div>
          <div className="eyebrow">Head teacher's remarks</div>
          <p className="mt-1.5 min-h-10 leading-relaxed">{data.principal_remarks || "—"}</p>
        </div>
        <div className="text-[11px] text-muted-foreground leading-5">
          <div className="eyebrow mb-1">Grading</div>
          A 80–100 · B 70–79 · C 60–69
          <br />D 50–59 · E 40–49 · F below 40
        </div>
      </section>

      <footer className="px-6 sm:px-8 pt-8 pb-6 grid grid-cols-3 gap-6 text-[11px] text-muted-foreground">
        <div className="border-t pt-1.5">Class teacher</div>
        <div className="border-t pt-1.5">Head teacher</div>
        <div className="border-t pt-1.5">Date</div>
      </footer>
    </article>
  );
}

function Info({ label, value, strong, mono }: { label: string; value: string; strong?: boolean; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 truncate ${strong ? "font-semibold" : ""} ${mono ? "font-mono text-[12px]" : ""}`}>{value}</dd>
    </div>
  );
}

/** Print styles: only the report card is printed, on A4. */
export function ReportCardPrintStyles() {
  return (
    <style>{`
      @media print {
        @page { size: A4; margin: 12mm; }
        body { background: white !important; }
        body * { visibility: hidden !important; }
        .report-card, .report-card * { visibility: visible !important; }
        .report-card { position: absolute; inset: 0 auto auto 0; width: 100%; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }
    `}</style>
  );
}
