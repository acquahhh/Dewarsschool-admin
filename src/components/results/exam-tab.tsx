import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Save, SendHorizontal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CA_MAX, EXAM_MAX, fmt, gradeOf, statusOf, type ResultStatus } from "@/lib/results";
import { StatusBadge, SubjectPicker } from "./subject-picker";
import { matchesStudent } from "@/components/search-box";
import { ReviewBanner, useResultReview } from "./review-status";
import type { ResultsCtx } from "./types";

type Row = { ca: number | null; exam: string; remarks: string; status: ResultStatus; origExam: string; origRemarks: string };

/**
 * End-of-term exam scores. The class assessment comes from the weekly scores and can't be
 * typed here. When the teacher is done they submit the subject to the administrator.
 */
export function ExamTab({ ctx }: { ctx: ResultsCtx }) {
  const [subjectId, setSubjectId] = useState(ctx.subjects[0]?.id ?? "");
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "submit">("");
  const [reload, setReload] = useState(0);
  const [note, setNote] = useState("");
  const { review, reload: reloadReview } = useResultReview(ctx.classId, subjectId, ctx.trimester, ctx.year);
  useEffect(() => setNote(review?.teacher_note ?? ""), [review?.teacher_note]);

  useEffect(() => {
    if (!ctx.subjects.some((s) => s.id === subjectId)) setSubjectId(ctx.subjects[0]?.id ?? "");
  }, [ctx.subjects, subjectId]);

  useEffect(() => {
    if (!subjectId || ctx.students.length === 0) { setRows({}); return; }
    let cancelled = false;
    setLoading(true);
    supabase
      .from("results")
      .select("student_id, class_assessment, exam_score, teacher_remarks, status")
      .eq("subject_id", subjectId)
      .eq("trimester", ctx.trimester)
      .eq("academic_year", ctx.year)
      .in("student_id", ctx.students.map((s) => s.id))
      .then(({ data, error }) => {
        if (cancelled) return;
        setLoading(false);
        if (error) return toast.error(error.message);
        const map: Record<string, Row> = {};
        for (const s of ctx.students) {
          const r = (data ?? []).find((x) => x.student_id === s.id) as
            | { class_assessment: number | null; exam_score: number | null; teacher_remarks: string | null; status?: string }
            | undefined;
          // A stored 0 with no row is "not entered"; show what's in the database otherwise.
          const exam = r && r.exam_score !== null ? String(Number(r.exam_score)) : "";
          map[s.id] = {
            ca: r?.class_assessment ?? null,
            exam: r && Number(r.exam_score) === 0 && statusOf(r) === "draft" ? "" : exam,
            remarks: r?.teacher_remarks ?? "",
            status: statusOf(r),
            origExam: "",
            origRemarks: r?.teacher_remarks ?? "",
          };
          map[s.id].origExam = map[s.id].exam;
        }
        setRows(map);
      });
    return () => { cancelled = true; };
  }, [subjectId, ctx.students, ctx.trimester, ctx.year, reload]);

  const invalid = useMemo(
    () =>
      new Set(
        Object.entries(rows)
          .filter(([, r]) => r.exam !== "" && (!(Number(r.exam) >= 0) || Number(r.exam) > EXAM_MAX))
          .map(([id]) => id),
      ),
    [rows],
  );

  const editable = ctx.students.filter((s) => rows[s.id] && rows[s.id].status !== "approved");
  const entered = editable.filter((s) => rows[s.id].exam !== "");
  const missing = editable.length - entered.length;
  const allApproved = ctx.students.length > 0 && editable.length === 0 && Object.keys(rows).length > 0;

  async function persist(submit: boolean) {
    if (invalid.size) return toast.error(`Exam scores must be between 0 and ${EXAM_MAX}.`);
    const target = submit ? entered : editable.filter((s) => {
      const r = rows[s.id];
      return r.exam !== r.origExam || r.remarks !== r.origRemarks;
    });
    if (target.length === 0) return toast(submit ? "Enter exam scores first" : "Nothing to save");
    if (submit && missing > 0 && !confirm(`${missing} student(s) have no exam score yet. Submit the ${entered.length} that do?`)) return;

    setBusy(submit ? "submit" : "save");
    const payload = target.map((s) => {
      const r = rows[s.id];
      return {
        student_id: s.id,
        subject_id: subjectId,
        class_id: ctx.classId,
        trimester: ctx.trimester,
        academic_year: ctx.year,
        exam_score: r.exam === "" ? 0 : Number(r.exam),
        teacher_remarks: r.remarks.trim() || null,
        status: (submit ? "submitted" : r.status) as ResultStatus,
      };
    });
    // Only the listed columns are written, so the class assessment from the weekly scores is kept.
    const { error } = await supabase
      .from("results")
      .upsert(payload, { onConflict: "student_id,subject_id,trimester,academic_year" });
    if (!error && submit) {
      const { error: noteError } = await supabase.rpc("save_submission_note", {
        _class_id: ctx.classId, _subject_id: subjectId, _trimester: ctx.trimester, _academic_year: ctx.year, _note: note,
      });
      if (noteError) toast.error(`Scores submitted, but the note was not saved: ${noteError.message}`);
      reloadReview();
    }
    setBusy("");
    if (error) return toast.error(error.message);
    toast.success(submit ? `Submitted ${payload.length} result(s) to the administrator` : "Saved");
    setReload((n) => n + 1);
  }

  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SubjectPicker subjects={ctx.subjects} value={subjectId} onChange={setSubjectId} />
        <div className="flex flex-wrap gap-2 ml-auto">
          <button
            onClick={() => persist(false)}
            disabled={!!busy || !subjectId || allApproved}
            className="h-10 px-4 rounded-md border bg-card text-sm font-medium inline-flex items-center gap-2 hover:bg-muted disabled:opacity-60"
          >
            {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Save draft
          </button>
          <button
            onClick={() => persist(true)}
            disabled={!!busy || !subjectId || allApproved}
            className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {busy === "submit" ? <Loader2 className="size-4 animate-spin" /> : <SendHorizontal className="size-4" />}
            Submit to administrator
          </button>
        </div>
      </div>

      <p className="text-[13px] text-muted-foreground">
        Class assessment (out of {CA_MAX}) comes from the weekly scores. Enter the exam score out of {EXAM_MAX} and a remark for each
        student; the remark is printed on the report card. Submitting sends the class scores and exam scores to the administrator,
        who approves them or returns them to you.
      </p>

      <ReviewBanner statuses={Object.values(rows).map((r) => r.status)} review={review} />

      {!allApproved && (
        <label className="block bg-card border rounded-md p-3">
          <span className="text-[12px] font-medium text-muted-foreground">Note to the administrator (optional, sent with your submission)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="e.g. Two pupils were absent for the exam and will write it next week."
            className="mt-1 w-full p-2.5 rounded-md border border-input bg-card text-sm"
          />
        </label>
      )}

      <div className="bg-card border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Student</th>
                <th className="p-3 text-right w-28">CA /{CA_MAX}</th>
                <th className="p-3 text-right w-32">Exam /{EXAM_MAX}</th>
                <th className="p-3 text-right w-20">Total</th>
                <th className="p-3 text-center w-16">Grade</th>
                <th className="p-3 text-left">Remark (on report card)</th>
                <th className="p-3 text-center w-28">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
              ) : ctx.students.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No students in this class.</td></tr>
              ) : (
                ctx.students.map((s, i) => {
                  const r = rows[s.id];
                  if (!r || !matchesStudent(ctx.query, s)) return null;
                  const locked = r.status === "approved";
                  const hasAny = r.exam !== "" || r.ca !== null;
                  const total = Number(r.ca ?? 0) + Number(r.exam || 0);
                  return (
                    <tr key={s.id} className="border-t">
                      <td className="p-3">
                        <div className="font-medium">{s.full_name}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{s.student_id}</div>
                      </td>
                      <td className="p-3 text-right tabular-nums text-muted-foreground" title="From weekly assessments">
                        {fmt(r.ca)}
                      </td>
                      <td className="p-2 text-right">
                        <input
                          data-exam={i}
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={EXAM_MAX}
                          disabled={locked}
                          value={r.exam}
                          onChange={(e) => set(s.id, { exam: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              document.querySelector<HTMLInputElement>(`input[data-exam="${i + 1}"]`)?.focus();
                            }
                          }}
                          className={`w-24 h-9 px-2 rounded border bg-card text-right tabular-nums disabled:bg-muted/50 ${
                            invalid.has(s.id) ? "border-destructive ring-2 ring-destructive/20" : "border-input"
                          }`}
                        />
                      </td>
                      <td className="p-3 text-right font-semibold tabular-nums">{hasAny ? fmt(total) : "—"}</td>
                      <td className="p-3 text-center font-semibold">{hasAny ? gradeOf(total) : "—"}</td>
                      <td className="p-2">
                        <input
                          disabled={locked}
                          value={r.remarks}
                          maxLength={160}
                          placeholder="e.g. Good effort, keep it up"
                          onChange={(e) => set(s.id, { remarks: e.target.value })}
                          className="w-full h-9 px-2 rounded border border-input bg-card disabled:bg-muted/50"
                        />
                      </td>
                      <td className="p-3 text-center"><StatusBadge status={r.status} /></td>
                    </tr>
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
