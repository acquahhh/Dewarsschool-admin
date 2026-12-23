import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronLeft, ChevronRight, Loader2, Printer, RotateCcw, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { rankMap, statusOf, type ResultRow } from "@/lib/results";
import { ReportCard, ReportCardPrintStyles, type ReportCardData } from "./report-card";
import type { ResultsCtx } from "./types";
import { RevertDialog, type RevertTarget } from "./revert-dialog";
import { matchesStudent } from "@/components/search-box";

/** Preview and print each student's report card, and add the head teacher's remark. */
export function ReportCardsTab({ ctx }: { ctx: ResultsCtx }) {
  const [allResults, setResults] = useState<ResultRow[]>([]);
  const [approving, setApproving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [studentId, setStudentId] = useState(ctx.students[0]?.id ?? "");
  const [remark, setRemark] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!ctx.students.some((s) => s.id === studentId)) setStudentId(ctx.students[0]?.id ?? "");
  }, [ctx.students, studentId]);
  // Jump to a student picked from the search, or to the first match while typing.
  useEffect(() => {
    if (ctx.focusStudentId && ctx.students.some((s) => s.id === ctx.focusStudentId)) setStudentId(ctx.focusStudentId);
  }, [ctx.focusStudentId, ctx.students]);
  const pickable = ctx.students.filter((s) => matchesStudent(ctx.query, s));
  useEffect(() => {
    if (ctx.query.trim() && pickable.length && !pickable.some((s) => s.id === studentId)) setStudentId(pickable[0].id);
  }, [ctx.query, pickable, studentId]);

  useEffect(() => {
    if (ctx.students.length === 0) { setResults([]); return; }
    let cancelled = false;
    setLoading(true);
    supabase
      .from("results")
      .select("*")
      .eq("trimester", ctx.trimester)
      .eq("academic_year", ctx.year)
      .in("student_id", ctx.students.map((s) => s.id))
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoading(false);
        if (error) return toast.error(error.message);
        setResults((data ?? []) as ResultRow[]);
      });
    return () => { cancelled = true; };
  }, [ctx.students, ctx.trimester, ctx.year, reload]);

  // A report card forms as soon as a teacher submits; drafts and returned results stay off it.
  const results = useMemo(
    () => allResults.filter((r) => statusOf(r) === "submitted" || statusOf(r) === "approved"),
    [allResults],
  );
  const pendingSubjects = useMemo(
    () => [...new Set(results.filter((r) => statusOf(r) === "submitted").map((r) => r.subject_id))],
    [results],
  );
  const notSubmitted = useMemo(
    () =>
      [...new Set(allResults.filter((r) => statusOf(r) === "draft" || statusOf(r) === "returned").map((r) => r.subject_id))]
        .map((id) => ctx.allSubjects.find((s) => s.id === id)?.name)
        .filter(Boolean) as string[],
    [allResults, ctx.allSubjects],
  );

  const approvedSubjects = useMemo(
    () => [...new Set(results.filter((r) => statusOf(r) === "approved").map((r) => r.subject_id))],
    [results],
  );
  const [revertOpen, setRevertOpen] = useState(false);

  async function revertClass(target: RevertTarget, reason: string) {
    setApproving(true);
    let n = 0;
    for (const subjectId of approvedSubjects) {
      const { data, error } = await supabase.rpc("review_subject_results", {
        _class_id: ctx.classId, _subject_id: subjectId, _trimester: ctx.trimester, _academic_year: ctx.year,
        _decision: target, _note: reason,
      });
      if (error) toast.error(error.message);
      else n += Number(data ?? 0);
    }
    setApproving(false);
    setRevertOpen(false);
    if (n) toast.success(`Approval reverted for ${n} result(s) in ${ctx.className}.`);
    setReload((x) => x + 1);
  }

  async function approveClass() {
    if (!confirm(`Approve ${pendingSubjects.length} submitted subject(s) for ${ctx.className}? Every report card in the class is updated.`)) return;
    setApproving(true);
    let n = 0;
    for (const subjectId of pendingSubjects) {
      const { data, error } = await supabase.rpc("review_subject_results", {
        _class_id: ctx.classId, _subject_id: subjectId, _trimester: ctx.trimester, _academic_year: ctx.year, _decision: "approved",
      });
      if (error) toast.error(error.message);
      else n += Number(data ?? 0);
    }
    setApproving(false);
    if (n) toast.success(`Approved ${n} result(s). These report cards are saved in the archive and ready to send.`);
    setReload((x) => x + 1);
  }

  const { card, draft } = useMemo(() => {
    const student = ctx.students.find((s) => s.id === studentId);
    if (!student) return { card: null, draft: false };
    const mine = results.filter((r) => r.student_id === studentId);

    // Position per subject, and overall by average, within this class.
    const subjectRank = new Map<string, Map<string, number>>();
    for (const subId of new Set(results.map((r) => r.subject_id))) {
      const rows = results.filter((r) => r.subject_id === subId);
      subjectRank.set(subId, rankMap(rows.map((r) => [r.student_id, Number(r.total_score ?? 0)])));
    }
    const byStudent = new Map<string, number[]>();
    for (const r of results) byStudent.set(r.student_id, [...(byStudent.get(r.student_id) ?? []), Number(r.total_score ?? 0)]);
    const overall = rankMap([...byStudent].map(([id, t]) => [id, t.reduce((a, b) => a + b, 0) / t.length]));

    const subjectName = (id: string) => ctx.allSubjects.find((s) => s.id === id)?.name ?? "Subject";
    const data: ReportCardData = {
      student: { full_name: student.full_name, student_id: student.student_id, photo_url: student.photo_url, class_name: ctx.className },
      trimester: ctx.trimester,
      academic_year: ctx.year,
      results: mine
        .map((r) => ({
          subject: subjectName(r.subject_id),
          class_assessment: r.class_assessment,
          exam_score: r.exam_score,
          total: r.total_score,
          grade: r.grade,
          position: subjectRank.get(r.subject_id)?.get(studentId) ?? null,
          of: results.filter((x) => x.subject_id === r.subject_id).length,
          remarks: r.teacher_remarks,
        }))
        .sort((a, b) => a.subject.localeCompare(b.subject)),
      overall_position: mine.length ? overall.get(studentId) ?? null : null,
      class_size: byStudent.size,
      principal_remarks: mine.find((r) => r.principal_remarks)?.principal_remarks ?? null,
    };
    return { card: data, draft: mine.some((r) => statusOf(r) !== "approved") };
  }, [results, studentId, ctx]);

  useEffect(() => setRemark(card?.principal_remarks ?? ""), [card?.principal_remarks, studentId]);

  async function saveRemark() {
    const ids = allResults.filter((r) => r.student_id === studentId).map((r) => r.id);
    if (ids.length === 0) return toast.error("This student has no results this term yet");
    setSaving(true);
    const { error } = await supabase.from("results").update({ principal_remarks: remark.trim() || null }).in("id", ids);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Remark saved");
    setReload((n) => n + 1);
  }

  const idx = ctx.students.findIndex((s) => s.id === studentId);
  const step = (d: number) => {
    const next = ctx.students[idx + d];
    if (next) setStudentId(next.id);
  };

  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-5 items-start">
      <div className="min-w-0">
        {loading ? (
          <div className="bg-card border rounded-md p-10 text-center"><Loader2 className="size-4 animate-spin inline" /></div>
        ) : card ? (
          <ReportCard data={card} draft={draft} />
        ) : (
          <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">No students in this class.</div>
        )}
      </div>

      <aside className="space-y-4 print:hidden lg:sticky lg:top-4">
        <div className="bg-card border rounded-md p-4 space-y-2.5">
          <div className="text-[12px] font-medium text-muted-foreground">Class approval</div>
          {pendingSubjects.length > 0 ? (
            <p className="text-[13px]">
              {pendingSubjects.length} subject(s) submitted by teachers are waiting for your approval.
            </p>
          ) : (
            <p className="text-[13px] text-muted-foreground">Nothing is waiting for approval.</p>
          )}
          {notSubmitted.length > 0 && (
            <p className="text-[12px] text-muted-foreground">Not yet submitted: {notSubmitted.join(", ")}</p>
          )}
          <button
            onClick={approveClass}
            disabled={approving || pendingSubjects.length === 0}
            className="w-full h-10 rounded-md bg-success text-success-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {approving ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Approve class report cards
          </button>
          {approvedSubjects.length > 0 && (
            <button
              onClick={() => setRevertOpen(true)}
              disabled={approving}
              className="w-full h-9 rounded-md border border-destructive/40 text-destructive text-[13px] font-medium inline-flex items-center justify-center gap-2 hover:bg-destructive/10 disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" /> Revert class approval ({approvedSubjects.length} subject{approvedSubjects.length === 1 ? "" : "s"})
            </button>
          )}
          <p className="text-[11px] text-muted-foreground">To revert or send back one subject, use Review &amp; approve.</p>
          <RevertDialog
            open={revertOpen}
            title={`Revert approval: ${ctx.className}`}
            scope={`all ${approvedSubjects.length} approved subject(s) in ${ctx.className}`}
            busy={approving}
            onCancel={() => setRevertOpen(false)}
            onConfirm={revertClass}
          />
        </div>

        <div className="bg-card border rounded-md p-4 space-y-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-muted-foreground">Student</span>
            <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
              {(pickable.length ? pickable : ctx.students).map((s) => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button onClick={() => step(-1)} disabled={idx <= 0} className="flex-1 h-9 rounded-md border text-sm inline-flex items-center justify-center gap-1 disabled:opacity-40">
              <ChevronLeft className="size-4" /> Previous
            </button>
            <button onClick={() => step(1)} disabled={idx >= ctx.students.length - 1} className="flex-1 h-9 rounded-md border text-sm inline-flex items-center justify-center gap-1 disabled:opacity-40">
              Next <ChevronRight className="size-4" />
            </button>
          </div>
          <button onClick={() => window.print()} disabled={!card} className="w-full h-10 rounded-md border bg-card text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-muted">
            <Printer className="size-4" /> Print or save as PDF
          </button>
        </div>

        <div className="bg-card border rounded-md p-4 space-y-2">
          <label htmlFor="ht-remark" className="text-[12px] font-medium text-muted-foreground">Head teacher's remark</label>
          <textarea
            id="ht-remark"
            rows={4}
            maxLength={300}
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder="e.g. A hardworking pupil. Keep it up."
            className="w-full p-2.5 rounded-md border border-input bg-card text-sm"
          />
          <button onClick={saveRemark} disabled={saving} className="w-full h-9 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60">
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save remark
          </button>
        </div>
      </aside>
      <ReportCardPrintStyles />
    </div>
  );
}
