import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Plus, Sparkles } from "lucide-react";
import { DashboardLayout, useTeacherMode } from "@/components/dashboard-layout";
import { WeekGrid, type GridLesson } from "@/components/timetable/week-grid";
import { TimetableGenerator } from "@/components/timetable/timetable-generator";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { courseColor, courseHref, hhmm, useMyCourses, type Lesson } from "@/lib/courses";
import { DAY_NAMES, findClashes, overlaps } from "@/lib/timetable";

export const Route = createFileRoute("/_authenticated/timetable/")({ component: TimetablePage });

type Named = { id: string; name: string };

function TimetablePage() {
  const teacher = useTeacherMode();
  return teacher ? <MyTimetable /> : <AdminTimetable />;
}

/** A teacher's own week across all their classes. */
function MyTimetable() {
  const mine = useMyCourses();
  const [classNames, setClassNames] = useState<Map<string, string>>(new Map());
  const [subjectNames, setSubjectNames] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    Promise.all([supabase.from("classes").select("id, name"), supabase.from("subjects").select("id, name")]).then(([c, s]) => {
      setClassNames(new Map((c.data ?? []).map((x) => [x.id, x.name])));
      setSubjectNames(new Map((s.data ?? []).map((x) => [x.id, x.name])));
    });
  }, []);

  const lessons: GridLesson[] = mine.lessons.map((l) => {
    const subject = (l.subject_id && subjectNames.get(l.subject_id)) || "Lesson";
    const course = mine.courses.find((c) => c.classId === l.class_id && c.subjectId === l.subject_id);
    return {
      key: l.id,
      day_of_week: l.day_of_week,
      start_time: l.start_time,
      end_time: l.end_time,
      title: subject,
      subtitle: classNames.get(l.class_id) ?? "",
      color: courseColor(subject),
      href: course ? courseHref(course) : undefined,
    };
  });

  return (
    <DashboardLayout title="Timetable" description={`${mine.lessons.length} lessons a week across ${new Set(mine.lessons.map((l) => l.class_id)).size} classes.`}>
      <WeekGrid lessons={lessons} emptyText="Your timetable hasn't been set yet. The administrator creates it." />
    </DashboardLayout>
  );
}

async function loadAll() {
  const out: Lesson[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("timetables").select("*").order("day_of_week").order("start_time").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Lesson[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Administrators: every class's and teacher's timetable, manual edits, and the automatic builder. */
function AdminTimetable() {
  const [classes, setClasses] = useState<Named[]>([]);
  const [subjects, setSubjects] = useState<Named[]>([]);
  const [teachers, setTeachers] = useState<Named[]>([]);
  const [all, setAll] = useState<Lesson[]>([]);
  const [view, setView] = useState<{ kind: "class" | "teacher"; id: string }>({ kind: "class", id: "" });
  const [generator, setGenerator] = useState(false);
  const [f, setF] = useState({ subject_id: "", teacher_id: "", day_of_week: 1, start_time: "08:00", end_time: "08:40" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    Promise.all([
      supabase.from("classes").select("id, name"),
      supabase.from("subjects").select("id, name").order("name"),
      supabase.from("teachers").select("id, full_name").order("full_name"),
    ]).then(([c, s, t]) => {
      const cls = sortClasses(c.data as Named[]);
      setClasses(cls);
      setSubjects((s.data ?? []) as Named[]);
      setTeachers((t.data ?? []).map((x) => ({ id: x.id, name: x.full_name })));
      setView((v) => (v.id ? v : { kind: "class", id: cls[0]?.id ?? "" }));
    });
  }, []);

  useEffect(() => {
    loadAll().then(setAll).catch((e) => toast.error(e.message));
  }, [reload]);

  const name = (list: Named[], id: string | null) => list.find((x) => x.id === id)?.name ?? "—";
  const clashes = useMemo(() => findClashes(all), [all]);

  const shown: GridLesson[] = all
    .filter((l) => (view.kind === "class" ? l.class_id === view.id : l.teacher_id === view.id))
    .map((l) => {
      const subject = name(subjects, l.subject_id);
      return {
        key: l.id,
        day_of_week: l.day_of_week,
        start_time: l.start_time,
        end_time: l.end_time,
        title: subject,
        subtitle: view.kind === "class" ? name(teachers, l.teacher_id) : name(classes, l.class_id),
        color: courseColor(subject),
        onRemove: () => remove(l.id),
      };
    });

  async function remove(id: string) {
    const { error } = await supabase.from("timetables").delete().eq("id", id);
    if (error) return toast.error(error.message);
    setAll((a) => a.filter((x) => x.id !== id));
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const classId = view.kind === "class" ? view.id : "";
    if (!classId) return toast.error("Choose a class first");
    if (f.end_time <= f.start_time) return toast.error("The lesson must end after it starts");
    const sameDay = all.filter((l) => l.day_of_week === f.day_of_week && overlaps(f.start_time, f.end_time, hhmm(l.start_time), hhmm(l.end_time)));
    const classClash = sameDay.find((l) => l.class_id === classId);
    if (classClash) return toast.error(`${name(classes, classId)} already has ${name(subjects, classClash.subject_id)} at that time.`);
    const teacherClash = f.teacher_id && sameDay.find((l) => l.teacher_id === f.teacher_id);
    if (teacherClash) return toast.error(`${name(teachers, f.teacher_id)} is already teaching ${name(classes, teacherClash.class_id)} at that time.`);
    const { error } = await supabase.from("timetables").insert({
      class_id: classId,
      subject_id: f.subject_id || null,
      teacher_id: f.teacher_id || null,
      day_of_week: f.day_of_week,
      start_time: f.start_time,
      end_time: f.end_time,
    });
    if (error) return toast.error(error.message);
    toast.success("Lesson added");
    setReload((n) => n + 1);
  }

  const field = "w-full h-10 px-3 rounded-md border border-input bg-card text-sm";

  return (
    <DashboardLayout
      title="Timetable"
      description="Each class's and teacher's week. Build the whole school's timetable automatically, then adjust it by hand."
      actions={
        <button onClick={() => setGenerator(true)} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)]">
          <Sparkles className="size-4" /> Create automatically
        </button>
      }
    >
      {clashes.length > 0 && (
        <div className="mb-5 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-[13px]">
          <div className="flex items-center gap-2 font-medium text-destructive"><AlertTriangle className="size-4" /> {clashes.length} clash{clashes.length === 1 ? "" : "es"} in the current timetable</div>
          <ul className="mt-1.5 list-disc pl-6 space-y-0.5">
            {clashes.slice(0, 5).map(([a, b, kind], i) => (
              <li key={i}>
                {kind === "teacher"
                  ? `${name(teachers, a.teacher_id)} is in ${name(classes, a.class_id)} and ${name(classes, b.class_id)}`
                  : `${name(classes, a.class_id)} has two lessons`}{" "}
                on {DAY_NAMES[a.day_of_week - 1]} at {hhmm(a.start_time)}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-muted-foreground">Use "Create automatically" to rebuild without clashes, or remove one of the lessons.</p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">Show</span>
          <select
            value={`${view.kind}:${view.id}`}
            onChange={(e) => { const [kind, id] = e.target.value.split(":"); setView({ kind: kind as "class" | "teacher", id }); }}
            className="h-10 px-3 rounded-md border border-input bg-card min-w-56"
          >
            <optgroup label="Classes">{classes.map((c) => <option key={c.id} value={`class:${c.id}`}>{c.name}</option>)}</optgroup>
            <optgroup label="Teachers">{teachers.map((t) => <option key={t.id} value={`teacher:${t.id}`}>{t.name}</option>)}</optgroup>
          </select>
        </label>
        <span className="text-[13px] text-muted-foreground pb-2.5">{shown.length} lessons a week · {all.length} in the whole school</span>
      </div>

      <div className="grid xl:grid-cols-[1fr_260px] gap-5 items-start">
        <WeekGrid lessons={shown} emptyText='Nothing scheduled yet. Use "Create automatically" to build the timetable.' />

        {view.kind === "class" && (
          <form onSubmit={add} className="bg-card border rounded-md p-4 space-y-3">
            <h3 className="text-[15px]">Add a lesson to {name(classes, view.id)}</h3>
            <select value={f.day_of_week} onChange={(e) => setF({ ...f, day_of_week: Number(e.target.value) })} className={field}>
              {DAY_NAMES.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="time" aria-label="Starts" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} className={field} />
              <input type="time" aria-label="Ends" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} className={field} />
            </div>
            <select value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: e.target.value })} className={field}>
              <option value="">Subject</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={f.teacher_id} onChange={(e) => setF({ ...f, teacher_id: e.target.value })} className={field}>
              <option value="">Teacher</option>
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="w-full h-10 rounded-md border bg-card text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-muted">
              <Plus className="size-4" /> Add lesson
            </button>
            <p className="text-[12px] text-muted-foreground">Lessons that clash with the class or the teacher are refused.</p>
          </form>
        )}
      </div>

      {generator && <TimetableGenerator onClose={() => setGenerator(false)} onSaved={() => setReload((n) => n + 1)} />}
    </DashboardLayout>
  );
}
