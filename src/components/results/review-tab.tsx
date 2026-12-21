import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CA_MAX, EXAM_MAX, fmt, statusOf, type ResultRow } from "@/lib/results";
import { StatusBadge } from "./subject-picker";
import type { ResultsCtx } from "./types";

type Assign = { subject_id: string; teacher_id: string };
type Teacher = { id: string; full_name: string };

/** The administrator checks each subject for the class, then approves it or returns it to the teacher. */
export function ReviewTab({ ctx }: { ctx: ResultsCtx }) {
  const [results, setResults] = useState<ResultRow[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [reload, setReload] = useState(0);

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
    ]).then(([r, a, t]) => {
      if (cancelled) return;
      setLoading(false);
      if (r.error) return toast.error(r.error.message);
      setResults((r.data ?? []) as ResultRow[]);
      setAssigns((a.data ?? []) as Assign[]);
      setTeachers((t.data ?? []) as Teacher[]);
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
          submitted: count("submitted"),
          approved: count("approved"),
          avg,
        };
      });
  }, [ctx.allSubjects, results, assigns, teachers]);

  const pendingSubmitted = subjectRows.reduce((a, s) => a + s.submitted, 0);

  async function setStatus(subjectIds: string[], to: "approved" | "draft", onlyFrom?: string[]) {
    const ids = results
      .filter((r) => subjectIds.includes(r.subject_id) && (!onlyFrom || onlyFrom.includes(statusOf(r))))
      .map((r) => r.id);
    if (ids.length === 0) return toast("Nothing to update");
    const { error } = await supabase.from("results").update({ status: to }).in("id", ids);
    if (error) return toast.error(error.message);
    toast.success(to === "approved" ? `Approved ${ids.length} result(s)` : `Returned ${ids.length} result(s) to the teacher`);
    setReload((n) => n + 1);
  }

  async function approveSubject(row: (typeof subjectRows)[number]) {
    const unsent = row.draft;
    if (unsent > 0 && !confirm(`${unsent} result(s) in ${row.subject.name} are still drafts the teacher hasn't submitted. Approve them anyway?`)) return;
    setBusy(row.subject.id);
    await setStatus([row.subject.id], "approved", ["draft", "submitted"]);
    setBusy("");
  }

  async function returnSubject(row: (typeof subjectRows)[number]) {
    if (!confirm(`Return ${row.subject.name} to the teacher for correction? Approved results become editable again.`)) return;
    setBusy(row.subject.id);
    await setStatus([row.subject.id], "draft", ["submitted", "approved"]);
    setBusy("");
  }

  async function approveAllSubmitted() {
    if (!confirm(`Approve all ${pendingSubmitted} submitted result(s) for ${ctx.className}?`)) return;
    setBusy("__all");
    await setStatus(subjectRows.map((s) => s.subject.id), "approved", ["submitted"]);
    setBusy("");
  }

  const nameOf = (id: string) => ctx.students.find((s) => s.id === id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground max-w-2xl">
          Check each subject's scores for {ctx.className}. Approve when they are correct, or return them to the teacher. Only
          approved results appear on report cards sent to parents.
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
                                {row.draft > 0 && <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground">{row.draft} draft</span>}
                                {row.approved > 0 && <span className="px-2 py-0.5 rounded bg-success/15 text-success">{row.approved} approved</span>}
                                {row.rows.length === 0 && <span className="text-muted-foreground">Not started</span>}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex justify-end gap-1.5">
                            <button
                              onClick={() => returnSubject(row)}
                              disabled={!!busy || row.submitted + row.approved === 0}
                              className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1 hover:bg-muted disabled:opacity-40"
                            >
                              <Undo2 className="size-3.5" /> Return
                            </button>
                            <button
                              onClick={() => approveSubject(row)}
                              disabled={!!busy || row.draft + row.submitted === 0}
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
                                {ctx.students.map((s) => {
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
    </div>
  );
}
