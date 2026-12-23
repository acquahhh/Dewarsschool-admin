import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, RotateCcw, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CA_MAX, EXAM_MAX, fmt, statusOf, type ResultRow } from "@/lib/results";
import { StatusBadge } from "./subject-picker";
import { matchesStudent } from "@/components/search-box";
import type { ResultsCtx } from "./types";
import { RevertDialog, type RevertTarget } from "./revert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Assign = { subject_id: string; teacher_id: string };
type Teacher = { id: string; full_name: string };
type ReviewRow = {
  subject_id: string;
  teacher_note: string | null;
  submitted_at: string | null;
  decision: string | null;
  review_note: string | null;
  reviewed_at: string | null;
};

/** The administrator checks each subject for the class, then approves it or returns it to the teacher. */
export function ReviewTab({ ctx }: { ctx: ResultsCtx }) {
  const [results, setResults] = useState<ResultRow[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [reload, setReload] = useState(0);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [declining, setDeclining] = useState<{ id: string; name: string } | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [reverting, setReverting] = useState<{ id: string; name: string } | null>(null);

  const studentIds = useMemo(() => ctx.students.map((s) => s.id), [ctx.students]);

  useEffect(() => {
    if (!ctx.classId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      studentIds.length
        ? supabase
            .from("results")
            .select("*")
            .eq("trimester", ctx.trimester)
            .eq("academic_year", ctx.year)
            .in("student_id", studentIds)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("teacher_assignments").select("subject_id, teacher_id").eq("class_id", ctx.classId),
      supabase.from("teachers").select("id, full_name"),
      supabase
        .from("result_reviews")
        .select("subject_id, teacher_note, submitted_at, decision, review_note, reviewed_at")
        .eq("class_id", ctx.classId)
        .eq("trimester", ctx.trimester)
        .eq("academic_year", ctx.year),
    ]).then(([r, a, t, v]) => {
      if (cancelled) return;
      setLoading(false);
      if (r.error) return toast.error(r.error.message);
      setResults((r.data ?? []) as ResultRow[]);
      setAssigns((a.data ?? []) as Assign[]);
      setTeachers((t.data ?? []) as Teacher[]);
      setReviews((v.data ?? []) as ReviewRow[]);
    });
    return () => { cancelled = true; };
  }, [ctx.classId, ctx.trimester, ctx.year, studentIds, reload]);

  const subjectRows = useMemo(() => {
    const assignedIds = new Set(assigns.map((a) => a.subject_id));
    const withResults = new Set(results.map((r) => r.subject_id));
    return ctx.allSubjects
      .filter((s) => assignedIds.has(s.id) || withResults.has(s.id))
      .map((s) => {
        const rows = results.filter((r) => r.subject_id === s.id);
        const count = (st: string) => rows.filter((r) => statusOf(r) === st).length;
        const avg = rows.length ? rows.reduce((a, r) => a + Number(r.total_score ?? 0), 0) / rows.length : null;
        const teacherNames = assigns
          .filter((a) => a.subject_id === s.id)
          .map((a) => teachers.find((t) => t.id === a.teacher_id)?.full_name)
          .filter(Boolean)
          .join(", ");
        return {
          subject: s,
          rows,
          teacherNames,
          draft: count("draft"),
          returned: count("returned"),
          review: reviews.find((v) => v.subject_id === s.id) ?? null,
          submitted: count("submitted"),
          approved: count("approved"),
          avg,
        };
      });
  }, [ctx.allSubjects, results, assigns, teachers, reviews]);

  const pendingSubmitted = subjectRows.reduce((a, s) => a + s.submitted, 0);

  async function review(subjectId: string, decision: "approved" | "returned" | RevertTarget, note?: string) {
    const { data, error } = await supabase.rpc("review_subject_results", {
      _class_id: ctx.classId, _subject_id: subjectId, _trimester: ctx.trimester, _academic_year: ctx.year,
      _decision: decision, _note: note,
    });
    if (error) { toast.error(error.message); return false; }
    return Number(data ?? 0);
  }

  async function approveSubject(row: (typeof subjectRows)[number]) {
    setBusy(row.subject.id);
    const n = await review(row.subject.id, "approved");
    setBusy("");
    if (n) {
      toast.success(`Approved ${n} result(s) in ${row.subject.name}. Their report cards are updated.`);
      setReload((x) => x + 1);
    }
  }

  async function confirmDecline() {
    if (!declining) return;
    if (!declineNote.trim()) return toast.error("Tell the teacher what needs correcting.");
    setBusy(declining.id);
    const n = await review(declining.id, "returned", declineNote.trim());
    setBusy("");
    if (n) {
      toast.success(`Returned ${declining.name} to the teacher with your note`);
      setDeclining(null);
      setDeclineNote("");
      setReload((x) => x + 1);
    }
  }

  async function confirmRevert(target: RevertTarget, reason: string) {
    if (!reverting) return;
    setBusy(reverting.id);
    const n = await review(reverting.id, target, reason);
    setBusy("");
    if (n) {
      toast.success(
        target === "revert_to_teacher"
          ? `Approval of ${reverting.name} reverted. ${n} result(s) sent back to the teacher with your reason.`
          : `Approval of ${reverting.name} reverted. ${n} result(s) are waiting for your approval again.`,
      );
      setReverting(null);
      setReload((x) => x + 1);
    }
  }

  async function approveAllSubmitted() {
    const rows = subjectRows.filter((r) => r.submitted > 0);
    if (!confirm(`Approve all ${pendingSubmitted} submitted result(s) in ${rows.length} subject(s) for ${ctx.className}?`)) return;
    setBusy("__all");
    let total = 0;
    for (const r of rows) total += Number((await review(r.subject.id, "approved")) || 0);
    setBusy("");
    toast.success(`Approved ${total} result(s). The class's report cards are ready to send.`);
    setReload((x) => x + 1);
  }

  const nameOf = (id: string) => ctx.students.find((s) => s.id === id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground max-w-2xl">
          Teachers enter the class scores and exam scores and submit them. Check each submitted subject for {ctx.className}, then
          approve it or decline it with a note telling the teacher what to correct. Approved subjects go onto the report cards. If something was approved by mistake, use Revert.
        </p>
        <button
          onClick={approveAllSubmitted}
          disabled={pendingSubmitted === 0 || !!busy}
          className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-50"
        >
          {busy === "__all" ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
          Approve all submitted ({pendingSubmitted})
        </button>
      </div>

      <div className="bg-card border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Subject</th>
                <th className="p-3 text-left">Teacher</th>
                <th className="p-3 text-right">Entered</th>
                <th className="p-3 text-right">Class avg.</th>
                <th className="p-3 text-center">Progress</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
              ) : subjectRows.length === 0 ? (
                <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No subjects are assigned to this class yet.</td></tr>
              ) : (
                subjectRows.map((row) => {
                  const isOpen = open === row.subject.id;
                  const done = row.rows.length > 0 && row.approved === row.rows.length;
                  return (
                    <Fragment key={row.subject.id}>
                      <tr className="border-t">
                        <td className="p-3">
                          <button
                            onClick={() => setOpen(isOpen ? null : row.subject.id)}
                            className="inline-flex items-center gap-1.5 font-medium hover:text-primary"
                          >
                            {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                            {row.subject.name}
                          </button>
                          {row.review?.teacher_note && row.submitted > 0 && (
                            <div className="mt-1 ml-5.5 text-[12px] text-muted-foreground max-w-sm">
                              <span className="font-medium text-foreground">Teacher's note:</span> {row.review.teacher_note}
                            </div>
                          )}
                          {row.review?.decision === "returned" && row.returned > 0 && row.review.review_note && (
                            <div className="mt-1 ml-5.5 text-[12px] text-warning max-w-sm">You returned it: “{row.review.review_note}”</div>
                          )}
                          {row.review?.decision === "reverted" && row.submitted > 0 && row.review.review_note && (
                            <div className="mt-1 ml-5.5 text-[12px] text-warning max-w-sm">Approval reverted: “{row.review.review_note}”</div>
                          )}
                        </td>
                        <td className="p-3 text-muted-foreground">{row.teacherNames || "—"}</td>
                        <td className="p-3 text-right tabular-nums">
                          {row.rows.length}/{ctx.students.length}
                        </td>
                        <td className="p-3 text-right tabular-nums">{fmt(row.avg)}</td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-1.5 text-[11px]">
                            {done ? (
                              <StatusBadge status="approved" />
                            ) : (
                              <>
                                {row.submitted > 0 && <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-medium">{row.submitted} submitted</span>}
                                {row.returned > 0 && <span className="px-2 py-0.5 rounded bg-warning/15 text-warning font-medium">{row.returned} returned</span>}
                                {row.draft > 0 && <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground">{row.draft} not submitted</span>}
                                {row.approved > 0 && <span className="px-2 py-0.5 rounded bg-success/15 text-success">{row.approved} approved</span>}
                                {row.rows.length === 0 && <span className="text-muted-foreground">Not started</span>}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => { setDeclining({ id: row.subject.id, name: row.subject.name }); setDeclineNote(""); }}
                              disabled={!!busy || row.submitted === 0}
                              className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1 hover:bg-muted disabled:opacity-40"
                            >
                              <Undo2 className="size-3.5" /> Decline
                            </button>
                            {row.approved > 0 && (
                              <button
                                onClick={() => setReverting({ id: row.subject.id, name: row.subject.name })}
                                disabled={!!busy}
                                title="Take back the approval of this subject"
                                className="h-8 px-2.5 rounded-md border border-destructive/40 text-destructive text-[12px] inline-flex items-center gap-1 hover:bg-destructive/10 disabled:opacity-40"
                              >
                                <RotateCcw className="size-3.5" /> Revert
                              </button>
                            )}
                            <button
                              onClick={() => approveSubject(row)}
                              disabled={!!busy || row.submitted === 0}
                              title={row.submitted === 0 ? "Waiting for the teacher to submit" : undefined}
                              className="h-8 px-2.5 rounded-md bg-success text-success-foreground text-[12px] font-medium inline-flex items-center gap-1 disabled:opacity-40"
                            >
                              {busy === row.subject.id ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                              Approve
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-muted/20">
                          <td colSpan={6} className="px-3 pb-3">
                            <table className="w-full text-[13px] bg-card border rounded">
                              <thead className="text-[11px] uppercase text-muted-foreground">
                                <tr>
                                  <th className="p-2 text-left">Student</th>
                                  <th className="p-2 text-right">CA /{CA_MAX}</th>
                                  <th className="p-2 text-right">Exam /{EXAM_MAX}</th>
                                  <th className="p-2 text-right">Total</th>
                                  <th className="p-2 text-center">Grade</th>
                                  <th className="p-2 text-left">Remark</th>
                                  <th className="p-2 text-center">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {ctx.students.filter((s) => matchesStudent(ctx.query, s)).map((s) => {
                                  const r = row.rows.find((x) => x.student_id === s.id);
                                  return (
                                    <tr key={s.id} className="border-t">
                                      <td className="p-2">{nameOf(s.id)?.full_name}</td>
                                      <td className="p-2 text-right tabular-nums">{fmt(r?.class_assessment)}</td>
                                      <td className="p-2 text-right tabular-nums">{fmt(r?.exam_score)}</td>
                                      <td className="p-2 text-right tabular-nums font-semibold">{fmt(r?.total_score)}</td>
                                      <td className="p-2 text-center font-semibold">{r?.grade ?? "—"}</td>
                                      <td className="p-2 text-muted-foreground">{r?.teacher_remarks ?? ""}</td>
                                      <td className="p-2 text-center">{r ? <StatusBadge status={statusOf(r)} /> : <span className="text-muted-foreground text-[11px]">Missing</span>}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RevertDialog
        open={!!reverting}
        title={`Revert approval: ${reverting?.name ?? ""}`}
        scope={`${reverting?.name ?? "this subject"} in ${ctx.className}`}
        busy={!!busy}
        onCancel={() => setReverting(null)}
        onConfirm={confirmRevert}
      />

      <Dialog open={!!declining} onOpenChange={(o) => { if (!o) setDeclining(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline {declining?.name}</DialogTitle>
            <DialogDescription>
              The results go back to the teacher to correct and submit again. They will see your note.
            </DialogDescription>
          </DialogHeader>
          <textarea
            autoFocus
            rows={4}
            maxLength={500}
            value={declineNote}
            onChange={(e) => setDeclineNote(e.target.value)}
            placeholder="e.g. Kwesi's exam score looks too high. Please check it and add remarks for every student."
            className="w-full p-2.5 rounded-md border border-input bg-card text-sm"
          />
          <DialogFooter>
            <button onClick={() => setDeclining(null)} className="h-10 px-4 rounded-md border text-sm hover:bg-muted">Cancel</button>
            <button
              onClick={confirmDecline}
              disabled={!!busy}
              className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />} Return to teacher
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
