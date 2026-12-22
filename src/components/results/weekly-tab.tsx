import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Lock, Plus, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CA_MAX, DEFAULT_WEEKLY_MAX, MAX_WEEKS, caFromWeekly, fmt, statusOf, type ResultStatus } from "@/lib/results";
import { StatusBadge, SubjectPicker } from "./subject-picker";
import { matchesStudent } from "@/components/search-box";
import { ReviewBanner, useResultReview } from "./review-status";
import type { ResultsCtx } from "./types";

type Weekly = { id: string; student_id: string; week_no: number; score: number; max_score: number };

const key = (studentId: string, week: number) => `${studentId}:${week}`;

/**
 * Teachers record a score for every student each week. The average of the weeks becomes
 * the class-assessment part of the term result (out of 40) automatically.
 */
export function WeeklyTab({ ctx }: { ctx: ResultsCtx }) {
  const [subjectId, setSubjectId] = useState(ctx.subjects[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [weeks, setWeeks] = useState<number[]>([1]);
  const [maxByWeek, setMaxByWeek] = useState<Record<number, string>>({});
  const [cells, setCells] = useState<Record<string, string>>({});
  const [original, setOriginal] = useState<Record<string, Weekly>>({});
  const [status, setStatus] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);
  const { review } = useResultReview(ctx.classId, subjectId, ctx.trimester, ctx.year);

  useEffect(() => {
    if (!ctx.subjects.some((s) => s.id === subjectId)) setSubjectId(ctx.subjects[0]?.id ?? "");
  }, [ctx.subjects, subjectId]);

  useEffect(() => {
    if (!subjectId || ctx.students.length === 0) {
      setCells({}); setOriginal({}); setWeeks([1]); setStatus({});
      return;
    }
    let cancelled = false;
    setLoading(true);
    const ids = ctx.students.map((s) => s.id);
    Promise.all([
      supabase
        .from("weekly_assessments")
        .select("id, student_id, week_no, score, max_score")
        .eq("subject_id", subjectId)
        .eq("trimester", ctx.trimester)
        .eq("academic_year", ctx.year)
        .in("student_id", ids),
      supabase
        .from("results")
        .select("student_id, status")
        .eq("subject_id", subjectId)
        .eq("trimester", ctx.trimester)
        .eq("academic_year", ctx.year)
        .in("student_id", ids),
    ]).then(([w, r]) => {
      if (cancelled) return;
      setLoading(false);
      if (w.error) return toast.error(w.error.message);
      const rows = (w.data ?? []) as Weekly[];
      const orig: Record<string, Weekly> = {};
      const c: Record<string, string> = {};
      const maxes: Record<number, string> = {};
      for (const row of rows) {
        orig[key(row.student_id, row.week_no)] = row;
        c[key(row.student_id, row.week_no)] = String(Number(row.score));
        maxes[row.week_no] = String(Number(row.max_score));
      }
      const found = [...new Set(rows.map((x) => x.week_no))].sort((a, b) => a - b);
      setWeeks(found.length ? found : [1]);
      setMaxByWeek(maxes);
      setOriginal(orig);
      setCells(c);
      const st: Record<string, string> = {};
      for (const x of (r.data ?? []) as { student_id: string; status?: string }[]) st[x.student_id] = statusOf(x);
      setStatus(st);
    });
    return () => { cancelled = true; };
  }, [subjectId, ctx.students, ctx.trimester, ctx.year, reload]);

  const maxOf = (w: number) => Number(maxByWeek[w] || DEFAULT_WEEKLY_MAX);

  const invalid = useMemo(() => {
    const bad = new Set<string>();
    for (const [k, v] of Object.entries(cells)) {
      if (v === "") continue;
      const w = Number(k.split(":")[1]);
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > maxOf(w)) bad.add(k);
    }
    for (const w of weeks) if (!(maxOf(w) > 0)) bad.add(`max:${w}`);
    return bad;
  }, [cells, maxByWeek, weeks]);

  const changes = useMemo(() => {
    const upserts: { student_id: string; week_no: number; score: number; max_score: number }[] = [];
    const deletes: string[] = [];
    for (const s of ctx.students) {
      if (status[s.id] === "approved") continue;
      for (const w of weeks) {
        const k = key(s.id, w);
        const v = cells[k] ?? "";
        const o = original[k];
        if (v === "") {
          if (o) deletes.push(o.id);
          continue;
        }
        if (!o || Number(o.score) !== Number(v) || Number(o.max_score) !== maxOf(w)) {
          upserts.push({ student_id: s.id, week_no: w, score: Number(v), max_score: maxOf(w) });
        }
      }
    }
    return { upserts, deletes };
  }, [cells, original, weeks, maxByWeek, ctx.students, status]);

  const allLocked = ctx.students.length > 0 && ctx.students.every((s) => status[s.id] === "approved");
  const dirty = changes.upserts.length + changes.deletes.length > 0;

  async function save() {
    if (invalid.size) return toast.error("Some scores are higher than the week's maximum. Fix the cells marked in red.");
    if (!dirty) return toast("Nothing to save");
    setSaving(true);
    if (changes.upserts.length) {
      const { error } = await supabase.from("weekly_assessments").upsert(
        changes.upserts.map((u) => ({
          ...u,
          subject_id: subjectId,
          class_id: ctx.classId,
          trimester: ctx.trimester,
          academic_year: ctx.year,
        })),
        { onConflict: "student_id,subject_id,trimester,academic_year,week_no" },
      );
      if (error) { setSaving(false); return toast.error(error.message); }
    }
    if (changes.deletes.length) {
      const { error } = await supabase.from("weekly_assessments").delete().in("id", changes.deletes);
      if (error) { setSaving(false); return toast.error(error.message); }
    }
    setSaving(false);
    toast.success("Weekly scores saved. Class assessment updated.");
    setReload((n) => n + 1);
  }

  function addWeek() {
    const next = Math.max(0, ...weeks) + 1;
    if (next > MAX_WEEKS) return toast.error(`A term can have at most ${MAX_WEEKS} weeks`);
    setWeeks([...weeks, next]);
    setMaxByWeek((m) => ({ ...m, [next]: m[weeks[weeks.length - 1]] ?? String(DEFAULT_WEEKLY_MAX) }));
  }

  function removeLastWeek() {
    const last = weeks[weeks.length - 1];
    if (weeks.length === 1) return;
    const hasScores = ctx.students.some((s) => (cells[key(s.id, last)] ?? "") !== "");
    if (hasScores && !confirm(`Clear all scores for week ${last}?`)) return;
    setCells((c) => {
      const n = { ...c };
      for (const s of ctx.students) n[key(s.id, last)] = "";
      return n;
    });
    if (!ctx.students.some((s) => original[key(s.id, last)])) setWeeks(weeks.slice(0, -1));
  }

  // Move down the column with Enter, like a spreadsheet.
  function onKey(e: React.KeyboardEvent<HTMLInputElement>, row: number, col: number) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = document.querySelector<HTMLInputElement>(`input[data-cell="${row + 1}:${col}"]`);
    next?.focus();
    next?.select();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SubjectPicker subjects={ctx.subjects} value={subjectId} onChange={setSubjectId} />
        <div className="flex gap-2 ml-auto">
          <button
            onClick={addWeek}
            disabled={allLocked}
            className="h-10 px-3 rounded-md border bg-card text-sm inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-50"
          >
            <Plus className="size-4" /> Add week
          </button>
          <button
            onClick={save}
            disabled={saving || !subjectId}
            className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-60"
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {saving ? "Saving…" : dirty ? "Save weekly scores" : "Saved"}
          </button>
        </div>
      </div>

      <p className="text-[13px] text-muted-foreground">
        Enter each week's class exercise or test score. The average of all weeks becomes the class assessment (out of {CA_MAX}) on
        the term result. Set each week's maximum in the column heading. When the term's scores are complete, submit them to the
        administrator from Exam scores.
      </p>

      <ReviewBanner statuses={Object.values(status) as ResultStatus[]} review={review} />

      <div className="bg-card border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="text-sm border-collapse min-w-full">
            <thead>
              <tr className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="sticky left-0 z-10 bg-[#f1efe9] p-3 text-left min-w-56 border-b">Student</th>
                {weeks.map((w, i) => (
                  <th key={w} className="p-2 text-center border-b border-l min-w-[84px] font-medium">
                    <div className="flex items-center justify-center gap-1">
                      Week {w}
                      {i === weeks.length - 1 && weeks.length > 1 && (
                        <button onClick={removeLastWeek} title="Remove this week" className="text-muted-foreground hover:text-destructive normal-case">×</button>
                      )}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1 normal-case tracking-normal">
                      <span>out of</span>
                      <input
                        aria-label={`Maximum score for week ${w}`}
                        type="number"
                        min={1}
                        value={maxByWeek[w] ?? String(DEFAULT_WEEKLY_MAX)}
                        onChange={(e) => setMaxByWeek({ ...maxByWeek, [w]: e.target.value })}
                        className={`w-12 h-7 px-1 rounded border bg-card text-center text-[12px] ${invalid.has(`max:${w}`) ? "border-destructive" : "border-input"}`}
                      />
                    </div>
                  </th>
                ))}
                <th className="p-3 text-right border-b border-l min-w-24">CA /{CA_MAX}</th>
                <th className="p-3 text-center border-b min-w-24">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={weeks.length + 3} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
              ) : ctx.students.length === 0 ? (
                <tr><td colSpan={weeks.length + 3} className="p-8 text-center text-muted-foreground">No students in this class.</td></tr>
              ) : (
                ctx.students.map((s, row) => {
                  if (!matchesStudent(ctx.query, s)) return null;
                  const locked = status[s.id] === "approved";
                  const filled = weeks
                    .map((w) => ({ v: cells[key(s.id, w)] ?? "", w }))
                    .filter((x) => x.v !== "" && !invalid.has(key(s.id, x.w)))
                    .map((x) => ({ score: Number(x.v), max_score: maxOf(x.w) }));
                  const ca = caFromWeekly(filled);
                  return (
                    <tr key={s.id} className="border-t hover:bg-muted/20">
                      <td className="sticky left-0 bg-card p-3 border-r">
                        <div className="font-medium flex items-center gap-1.5">
                          {s.full_name}
                          {locked && <Lock className="size-3 text-muted-foreground" aria-label="Approved — locked" />}
                        </div>
                        <div className="text-[11px] text-muted-foreground font-mono">{s.student_id}</div>
                      </td>
                      {weeks.map((w, col) => {
                        const k = key(s.id, w);
                        return (
                          <td key={w} className="p-1.5 text-center border-l">
                            <input
                              data-cell={`${row}:${col}`}
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={maxOf(w)}
                              disabled={locked}
                              value={cells[k] ?? ""}
                              onChange={(e) => setCells({ ...cells, [k]: e.target.value })}
                              onKeyDown={(e) => onKey(e, row, col)}
                              className={`w-16 h-9 px-1.5 rounded border text-center tabular-nums bg-card disabled:bg-muted/50 disabled:text-muted-foreground ${
                                invalid.has(k) ? "border-destructive ring-2 ring-destructive/20" : "border-input"
                              }`}
                            />
                          </td>
                        );
                      })}
                      <td className="p-3 text-right font-semibold tabular-nums border-l">{fmt(ca)}</td>
                      <td className="p-3 text-center"><StatusBadge status={status[s.id] ?? "draft"} /></td>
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
