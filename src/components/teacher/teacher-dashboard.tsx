import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarDays, ClipboardCheck, ListChecks, Loader2, PencilLine, RotateCcw, Clock } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { currentTerm, termLabel, statusOf } from "@/lib/results";
import { courseHref, hhmm, localISODate, todayIndex, useMyCourses, type Course } from "@/lib/courses";
import { DAY_NAMES } from "@/lib/timetable";

type Progress = {
  weeks: number;
  results: number;
  draft: number;
  submitted: number;
  approved: number;
  returned: number;
};
type Todo = { key: string; icon: React.ReactNode; title: string; sub: string; to: string; search?: Record<string, string>; tone: string };

const courseKey = (classId: string, subjectId: string) => `${classId}|${subjectId}`;

export function useCourseProgress(courses: Course[], trimester: string, year: string) {
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [registerToday, setRegisterToday] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (courses.length === 0) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      const classIds = [...new Set(courses.map((c) => c.classId))];
      const subjectIds = [...new Set(courses.map((c) => c.subjectId))];
      const { data: studs } = await supabase.from("students").select("id, current_class_id").in("current_class_id", classIds).eq("status", "active");
      const classOf = new Map((studs ?? []).map((s) => [s.id, s.current_class_id as string]));
      const ids = [...classOf.keys()];
      const [w, r, a] = await Promise.all([
        supabase.from("weekly_assessments").select("class_id, subject_id, week_no").eq("trimester", trimester).eq("academic_year", year).in("class_id", classIds).in("subject_id", subjectIds),
        ids.length
          ? supabase.from("results").select("student_id, subject_id, status, submitted_at").eq("trimester", trimester).eq("academic_year", year).in("student_id", ids).in("subject_id", subjectIds)
          : Promise.resolve({ data: [] as never[] }),
        ids.length
          ? supabase.from("attendance").select("student_id").eq("date", localISODate()).in("student_id", ids)
          : Promise.resolve({ data: [] as never[] }),
      ]);
      if (cancelled) return;
      const p: Record<string, Progress> = {};
      for (const c of courses) p[courseKey(c.classId, c.subjectId)] = { weeks: 0, results: 0, draft: 0, submitted: 0, approved: 0, returned: 0 };
      const weekSets = new Map<string, Set<number>>();
      for (const x of (w.data ?? []) as { class_id: string; subject_id: string; week_no: number }[]) {
        const k = courseKey(x.class_id, x.subject_id);
        if (!weekSets.has(k)) weekSets.set(k, new Set());
        weekSets.get(k)!.add(x.week_no);
      }
      for (const [k, set] of weekSets) if (p[k]) p[k].weeks = set.size;
      for (const x of (r.data ?? []) as { student_id: string; subject_id: string; status?: string; submitted_at?: string | null }[]) {
        const k = courseKey(classOf.get(x.student_id) ?? "", x.subject_id);
        if (!p[k]) continue;
        const st = statusOf(x);
        p[k].results++;
        p[k][st]++;
        if (st === "draft" && x.submitted_at) p[k].returned++;
      }
      const taken: Record<string, boolean> = {};
      for (const x of (a.data ?? []) as { student_id: string }[]) taken[classOf.get(x.student_id) ?? ""] = true;
      setProgress(p);
      setRegisterToday(taken);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [courses, trimester, year]);

  return { progress, registerToday, loading };
}

export function TeacherDashboard() {
  const mine = useMyCourses();
  const trimester = currentTerm();
  const year = String(new Date().getFullYear());
  const { progress, registerToday, loading } = useCourseProgress(mine.courses, trimester, year);

  const today = todayIndex();
  const nextDay = today ?? 1;
  const dayLessons = mine.lessons.filter((l) => l.day_of_week === nextDay);
  const courseFor = (classId: string, subjectId: string | null) =>
    mine.courses.find((c) => c.classId === classId && c.subjectId === subjectId);
  const classNames = new Map(mine.courses.map((c) => [c.classId, c.className]));

  const todos = useMemo(() => {
    const list: Todo[] = [];
    if (loading) return list;
    for (const c of mine.courses) {
      const p = progress[courseKey(c.classId, c.subjectId)];
      if (!p) continue;
      const to = courseHref(c);
      const sub = `${c.subjectName} · ${c.className}`;
      if (p.returned > 0)
        list.push({ key: "ret" + to, icon: <RotateCcw className="size-4" />, title: "Returned for correction", sub, to, search: { tab: "exam" }, tone: "text-destructive" });
      else if (p.draft > 0 && p.submitted + p.approved === 0 && p.weeks > 0)
        list.push({ key: "sub" + to, icon: <ClipboardCheck className="size-4" />, title: "Submit exam scores", sub, to, search: { tab: "exam" }, tone: "text-primary" });
      if (p.weeks === 0)
        list.push({ key: "wk" + to, icon: <PencilLine className="size-4" />, title: "Record class scores", sub: `${sub} · none this term`, to, search: { tab: "scores" }, tone: "text-primary" });
    }
    if (today) {
      for (const [classId, name] of classNames) {
        if (!registerToday[classId]) {
          const c = mine.courses.find((x) => x.classId === classId)!;
          list.unshift({ key: "att" + classId, icon: <CalendarCheck className="size-4" />, title: "Take attendance", sub: `${name} · today`, to: courseHref(c), search: { tab: "attendance" }, tone: "text-warning" });
        }
      }
    }
    return list;
  }, [loading, mine.courses, progress, registerToday, today]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = mine.teacherName?.split(" ")[0];

  return (
    <DashboardLayout
      title="Dashboard"
      description={`${greeting}${first ? `, ${first}` : ""}. ${termLabel(trimester)} ${year}.`}
    >
      {mine.loading ? (
        <div className="py-16 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
      ) : mine.courses.length === 0 ? (
        <div className="bg-card border rounded-md p-10 text-center max-w-lg mx-auto">
          <h2 className="text-xl">No classes yet</h2>
          <p className="mt-2 text-[14px] text-muted-foreground">
            When the administrator assigns you a class and subject, it appears here as a card.
          </p>
        </div>
      ) : (
        <div className="grid xl:grid-cols-[1fr_300px] gap-8 items-start">
          <section aria-label="Your classes">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {mine.courses.map((c) => (
                <CourseCard
                  key={courseKey(c.classId, c.subjectId)}
                  course={c}
                  progress={progress[courseKey(c.classId, c.subjectId)]}
                  registerTaken={!today || !!registerToday[c.classId]}
                  term={`${termLabel(trimester)} · ${year}`}
                />
              ))}
            </div>
          </section>

          <aside className="space-y-8">
            <section>
              <h2 className="text-[17px] pb-2 border-b flex items-center gap-2"><ListChecks className="size-4" /> To do</h2>
              {loading ? (
                <div className="py-6 text-center text-muted-foreground"><Loader2 className="size-4 animate-spin inline" /></div>
              ) : todos.length === 0 ? (
                <p className="py-4 text-[13px] text-muted-foreground">Nothing for now.</p>
              ) : (
                <ul className="divide-y">
                  {todos.slice(0, 8).map((t) => (
                    <li key={t.key}>
                      <Link to={t.to} search={t.search as never} className="flex gap-3 py-3 group">
                        <span className={`mt-0.5 ${t.tone}`}>{t.icon}</span>
                        <span className="min-w-0">
                          <span className={`block text-[14px] font-medium group-hover:underline ${t.tone}`}>{t.title}</span>
                          <span className="block text-[12px] text-muted-foreground truncate">{t.sub}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="text-[17px] pb-2 border-b flex items-center justify-between gap-2">
                <span className="flex items-center gap-2"><Clock className="size-4" /> {today ? "Today" : DAY_NAMES[nextDay - 1]}</span>
                <Link to="/timetable" className="text-[12px] font-normal text-primary hover:underline">Full timetable</Link>
              </h2>
              {dayLessons.length === 0 ? (
                <p className="py-4 text-[13px] text-muted-foreground">
                  {mine.lessons.length === 0 ? "Your timetable hasn't been set yet." : "No lessons."}
                </p>
              ) : (
                <ul className="divide-y">
                  {dayLessons.map((l) => {
                    const c = courseFor(l.class_id, l.subject_id);
                    const body = (
                      <>
                        <span className="w-[4.5rem] shrink-0 text-[12px] tabular-nums text-muted-foreground pt-0.5">{hhmm(l.start_time)}–{hhmm(l.end_time)}</span>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-medium" style={{ color: c?.color }}>{c?.subjectName ?? "Lesson"}</span>
                          <span className="block text-[12px] text-muted-foreground">{c?.className ?? classNames.get(l.class_id) ?? ""}</span>
                        </span>
                      </>
                    );
                    return (
                      <li key={l.id}>
                        {c ? <Link to={courseHref(c)} className="flex gap-3 py-2.5 hover:bg-muted/40 -mx-2 px-2 rounded">{body}</Link> : <div className="flex gap-3 py-2.5">{body}</div>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        </div>
      )}
    </DashboardLayout>
  );
}

function CourseCard({ course, progress, registerTaken, term }: { course: Course; progress?: Progress; registerTaken: boolean; term: string }) {
  const href = courseHref(course);
  const examLabel = !progress
    ? ""
    : progress.returned
      ? "Returned"
      : progress.results && progress.approved === progress.results
        ? "Approved"
        : progress.submitted
          ? "Submitted"
          : "";
  return (
    <article className="bg-card border rounded-md overflow-hidden flex flex-col hover:shadow-[0_2px_10px_rgba(27,31,42,0.08)] transition-shadow">
      <Link to={href} className="block h-[84px] sm:h-[120px] relative" style={{ backgroundColor: course.color }} aria-label={`${course.subjectName}, ${course.className}`}>
        <div
          className="absolute inset-0 opacity-[0.13]"
          style={{ backgroundImage: "repeating-linear-gradient(135deg, #fff 0 1px, transparent 1px 14px)" }}
        />
        <span className="absolute left-4 bottom-3 text-white/90 text-[12px] font-medium tracking-wide uppercase">{course.className}</span>
      </Link>
      <div className="px-4 pt-3 pb-2 flex-1">
        <Link to={href} className="block font-semibold text-[15px] leading-snug truncate hover:underline" style={{ color: course.color }}>
          {course.subjectName}
        </Link>
        <div className="text-[13px] text-foreground/80 truncate">{course.className}{course.subjectCode ? ` · ${course.subjectCode}` : ""}</div>
        <div className="text-[12px] text-muted-foreground">{term}</div>
      </div>
      <div className="px-2 pb-2 flex items-center gap-1 text-muted-foreground">
        <IconLink to={href} tab="attendance" label={registerTaken ? "Attendance" : "Attendance not taken today"} alert={!registerTaken}>
          <CalendarCheck className="size-[18px]" />
        </IconLink>
        <IconLink to={href} tab="scores" label="Class scores">
          <PencilLine className="size-[18px]" />
          {progress && progress.weeks > 0 && <span className="text-[11px] tabular-nums">{progress.weeks} wk</span>}
        </IconLink>
        <IconLink to={href} tab="exam" label="Exam scores">
          <ClipboardCheck className="size-[18px]" />
          {examLabel && <span className="text-[11px]">{examLabel}</span>}
        </IconLink>
        <IconLink to={href} tab="schedule" label="Schedule">
          <CalendarDays className="size-[18px]" />
        </IconLink>
      </div>
    </article>
  );
}

function IconLink({ to, tab, label, alert, children }: { to: string; tab: string; label: string; alert?: boolean; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      search={{ tab } as never}
      title={label}
      aria-label={label}
      className="relative h-9 px-2 rounded inline-flex items-center gap-1 hover:bg-muted hover:text-foreground"
    >
      {children}
      {alert && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-destructive ring-2 ring-card" />}
    </Link>
  );
}
