import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Sparkles, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { courseColor } from "@/lib/courses";
import {
  DEFAULT_PLAN, buildTimetable, dayRows, defaultPeriods, findClashes, periodTimes,
  type BuildResult, type DayPlan,
} from "@/lib/timetable";
import { WeekGrid, type GridLesson } from "./week-grid";

type Named = { id: string; name: string };
type Assign = { class_id: string; subject_id: string; teacher_id: string };

const PLAN_KEY = "dewars-timetable-plan";
const PERIODS_KEY = "dewars-timetable-periods";

/**
 * Builds a clash-free timetable for every class from the teacher assignments, shows a preview,
 * and saves it in one step (replacing the current timetable).
 */
export function TimetableGenerator({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<Named[]>([]);
  const [subjects, setSubjects] = useState<Named[]>([]);
  const [teachers, setTeachers] = useState<Named[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [existing, setExisting] = useState(0);
  const [plan, setPlan] = useState<DayPlan>(() => {
    try { return { ...DEFAULT_PLAN, ...JSON.parse(localStorage.getItem(PLAN_KEY) ?? "{}") }; } catch { return DEFAULT_PLAN; }
  });
  const [periods, setPeriods] = useState<Record<string, number>>({});
  const [result, setResult] = useState<BuildResult | null>(null);
  const [preview, setPreview] = useState<{ kind: "class" | "teacher"; id: string }>({ kind: "class", id: "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [c, s, t, a, e] = await Promise.all([
        supabase.from("classes").select("id, name"),
        supabase.from("subjects").select("id, name"),
        supabase.from("teachers").select("id, full_name"),
        supabase.from("teacher_assignments").select("class_id, subject_id, teacher_id"),
        supabase.from("timetables").select("id", { count: "exact", head: true }),
      ]);
      const subs = (s.data ?? []) as Named[];
      setClasses(sortClasses(c.data as Named[]));
      setSubjects(subs);
      setTeachers((t.data ?? []).map((x) => ({ id: x.id, name: x.full_name })));
      setAssigns((a.data ?? []) as Assign[]);
      setExisting(e.count ?? 0);
      let saved: Record<string, number> = {};
      try { saved = JSON.parse(localStorage.getItem(PERIODS_KEY) ?? "{}"); } catch { /* ignore */ }
      setPeriods(Object.fromEntries(subs.map((x) => [x.id, saved[x.id] ?? defaultPeriods(x.name)])));
      setLoading(false);
    })();
  }, []);

  const name = useMemo(() => {
    const m = new Map([...classes, ...subjects, ...teachers].map((x) => [x.id, x.name]));
    return (id: string) => m.get(id) ?? "—";
  }, [classes, subjects, teachers]);

  const usedSubjects = useMemo(() => {
    const ids = new Set(assigns.map((a) => a.subject_id));
    return subjects.filter((s) => ids.has(s.id)).sort((a, b) => a.name.localeCompare(b.name));
  }, [assigns, subjects]);

  const capacity = 5 * plan.periodsPerDay;
  const classLoads = useMemo(() => {
    const seen = new Set<string>();
    const load = new Map<string, number>();
    for (const a of assigns) {
      const k = a.class_id + a.subject_id;
      if (seen.has(k)) continue;
      seen.add(k);
      load.set(a.class_id, (load.get(a.class_id) ?? 0) + (periods[a.subject_id] ?? 0));
    }
    return classes.filter((c) => load.has(c.id)).map((c) => ({ ...c, load: load.get(c.id)! }));
  }, [assigns, periods, classes]);

  const times = periodTimes(plan);
  const lessonsRows = useMemo(
    () =>
      (result?.placed ?? []).map((p) => ({
        class_id: p.classId,
        subject_id: p.subjectId,
        teacher_id: p.teacherId,
        day_of_week: p.day + 1,
        start_time: times[p.period].start,
        end_time: times[p.period].end,
      })),
    [result, plan],
  );
  const clashes = useMemo(() => findClashes(lessonsRows).length, [lessonsRows]);

  function build() {
    localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
    localStorage.setItem(PERIODS_KEY, JSON.stringify(periods));
    const r = buildTimetable({
      assignments: assigns.map((a) => ({ classId: a.class_id, subjectId: a.subject_id, teacherId: a.teacher_id })),
      periodsPerWeek: periods,
      periodsPerDay: plan.periodsPerDay,
      names: { cls: name, subject: name, teacher: name },
    });
    setResult(r);
    const firstClass = classLoads[0]?.id ?? "";
    setPreview({ kind: "class", id: firstClass });
  }

  async function save() {
    if (!result || clashes > 0) return;
    if (existing > 0 && !confirm(`Replace the current timetable (${existing} lessons) with the new one (${lessonsRows.length} lessons)?`)) return;
    setSaving(true);
    let { error } = await supabase.rpc("replace_timetable", { _rows: lessonsRows });
    if (error && /replace_timetable|schema cache|does not exist/i.test(error.message)) {
      // Database not updated yet: replace in two steps instead.
      const del = await supabase.from("timetables").delete().not("id", "is", null);
      error = del.error;
      for (let i = 0; !error && i < lessonsRows.length; i += 500) {
        ({ error } = await supabase.from("timetables").insert(lessonsRows.slice(i, i + 500)));
      }
    }
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`Timetable saved: ${lessonsRows.length} lessons, no clashes`);
    onSaved?.();
    onClose();
  }

  const previewLessons: GridLesson[] = lessonsRows
    .filter((l) => (preview.kind === "class" ? l.class_id === preview.id : l.teacher_id === preview.id))
    .map((l, i) => ({
      key: String(i),
      day_of_week: l.day_of_week,
      start_time: l.start_time,
      end_time: l.end_time,
      title: name(l.subject_id),
      subtitle: preview.kind === "class" ? name(l.teacher_id) : name(l.class_id),
      color: courseColor(name(l.subject_id)),
    }));

  const usedTeachers = teachers.filter((t) => assigns.some((a) => a.teacher_id === t.id)).sort((a, b) => a.name.localeCompare(b.name));
  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
  const field = "h-9 px-2.5 rounded-md border border-input bg-card text-sm";

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-background rounded-md shadow-elegant w-full max-w-6xl my-4">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b bg-card rounded-t-md">
          <div>
            <h2 className="text-[22px]">Create timetable automatically</h2>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Uses each teacher's class and subject assignments. No teacher is ever placed in two classes at the same time.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="size-8 rounded-md hover:bg-muted flex items-center justify-center"><X className="size-4" /></button>
        </div>

        {loading ? (
          <div className="p-16 text-center"><Loader2 className="size-5 animate-spin inline" /></div>
        ) : assigns.length === 0 ? (
          <div className="p-10 text-center max-w-md mx-auto">
            <h3 className="text-lg">No teacher assignments yet</h3>
            <p className="text-sm text-muted-foreground mt-2">Assign teachers to classes and subjects first (Classes → Assign, or Staff → Assign), then come back.</p>
          </div>
        ) : (
          <div className="p-6 grid lg:grid-cols-[320px_1fr] gap-6">
            <div className="space-y-5">
              <section className="bg-card border rounded-md p-4 space-y-3">
                <h3 className="text-[15px]">School day</h3>
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <label className="flex flex-col gap-1">Starts at<input type="time" value={plan.start} onChange={(e) => setPlan({ ...plan, start: e.target.value })} className={field} /></label>
                  <label className="flex flex-col gap-1">Period length (min)<input type="number" value={plan.periodMinutes} onChange={(e) => setPlan({ ...plan, periodMinutes: num(e.target.value, 20, 120) })} className={field} /></label>
                  <label className="flex flex-col gap-1">Periods a day<input type="number" value={plan.periodsPerDay} onChange={(e) => setPlan({ ...plan, periodsPerDay: num(e.target.value, 3, 12) })} className={field} /></label>
                  <div />
                  {plan.breaks.map((b, i) => (
                    <div key={i} className="col-span-2 grid grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1">{b.label} after period
                        <input type="number" value={b.afterPeriod} onChange={(e) => setPlan({ ...plan, breaks: plan.breaks.map((x, j) => (j === i ? { ...x, afterPeriod: num(e.target.value, 0, 12) } : x)) })} className={field} />
                      </label>
                      <label className="flex flex-col gap-1">{b.label} length (min)
                        <input type="number" value={b.minutes} onChange={(e) => setPlan({ ...plan, breaks: plan.breaks.map((x, j) => (j === i ? { ...x, minutes: num(e.target.value, 0, 120) } : x)) })} className={field} />
                      </label>
                    </div>
                  ))}
                </div>
                <p className="text-[12px] text-muted-foreground">
                  Day runs {plan.start}–{dayRows(plan).at(-1)?.end}. {capacity} periods a week per class.
                </p>
              </section>

              <section className="bg-card border rounded-md p-4">
                <h3 className="text-[15px] mb-2">Periods a week</h3>
                <ul className="space-y-1.5 max-h-72 overflow-auto pr-1">
                  {usedSubjects.map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="truncate">{s.name}</span>
                      <input
                        type="number"
                        aria-label={`Periods a week for ${s.name}`}
                        value={periods[s.id] ?? 0}
                        onChange={(e) => setPeriods({ ...periods, [s.id]: num(e.target.value, 0, 15) })}
                        className="w-16 h-8 px-2 rounded border border-input bg-card text-right tabular-nums"
                      />
                    </li>
                  ))}
                </ul>
              </section>

              {classLoads.some((c) => c.load > capacity) && (
                <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-[12px] space-y-1">
                  {classLoads.filter((c) => c.load > capacity).map((c) => (
                    <div key={c.id}><strong>{c.name}</strong> needs {c.load} periods but there are only {capacity}.</div>
                  ))}
                </div>
              )}

              <button onClick={build} className="w-full h-11 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2 hover:bg-[var(--primary-hover)]">
                <Sparkles className="size-4" /> {result ? "Build again" : "Build timetable"}
              </button>
            </div>

            <div className="min-w-0 space-y-4">
              {!result ? (
                <div className="bg-card border rounded-md p-10 text-center text-muted-foreground text-sm h-full flex flex-col items-center justify-center">
                  <p className="max-w-sm">
                    {assigns.length} assignments across {classLoads.length} classes and {usedTeachers.length} teachers.
                    Check the school day and periods, then build. You can preview every class and teacher before saving.
                  </p>
                </div>
              ) : (
                <>
                  <div className={`rounded-md border px-4 py-3 text-[13px] ${result.unplaced.length || clashes ? "border-warning/40 bg-warning/10" : "border-success/30 bg-success/10"}`}>
                    <div className="flex items-center gap-2 font-medium">
                      {result.unplaced.length || clashes ? <AlertTriangle className="size-4 text-warning" /> : <CheckCircle2 className="size-4 text-success" />}
                      {lessonsRows.length} lessons placed for {classLoads.length} classes · {clashes} clashes
                      {result.unplaced.length > 0 && ` · ${result.unplaced.length} could not be placed`}
                    </div>
                    {result.issues.length > 0 && (
                      <ul className="mt-2 list-disc pl-5 space-y-0.5 text-[12px]">
                        {result.issues.slice(0, 8).map((i) => <li key={i}>{i}</li>)}
                      </ul>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={`${preview.kind}:${preview.id}`}
                      onChange={(e) => { const [kind, id] = e.target.value.split(":"); setPreview({ kind: kind as "class" | "teacher", id }); }}
                      className="h-9 px-2.5 rounded-md border border-input bg-card text-sm"
                    >
                      <optgroup label="Classes">
                        {classLoads.map((c) => <option key={c.id} value={`class:${c.id}`}>{c.name}</option>)}
                      </optgroup>
                      <optgroup label="Teachers">
                        {usedTeachers.map((t) => <option key={t.id} value={`teacher:${t.id}`}>{t.name}</option>)}
                      </optgroup>
                    </select>
                    <span className="text-[12px] text-muted-foreground">Preview</span>
                    <button
                      onClick={save}
                      disabled={saving || clashes > 0 || lessonsRows.length === 0}
                      className="ml-auto h-10 px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-50"
                    >
                      {saving && <Loader2 className="size-4 animate-spin" />} Save timetable
                    </button>
                  </div>
                  <WeekGrid lessons={previewLessons} compact={false} />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
