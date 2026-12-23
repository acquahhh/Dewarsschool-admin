import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarDays, ClipboardCheck, Home, Loader2, PencilLine, Users, ArrowRight } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { SearchBox, matchesStudent } from "@/components/search-box";
import { AttendanceRegister } from "@/components/attendance-register";
import { WeeklyTab } from "@/components/results/weekly-tab";
import { ExamTab } from "@/components/results/exam-tab";
import { useCourseProgress } from "@/components/teacher/teacher-dashboard";
import type { ResultsCtx, Stu } from "@/components/results/types";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, hasRole } from "@/hooks/use-auth";
import { courseColor, hhmm, todayIndex, useMyCourses, type Course, type Lesson } from "@/lib/courses";
import { CA_MAX, EXAM_MAX, currentAcademicYear, currentTerm, termLabel } from "@/lib/results";
import { DAY_NAMES } from "@/lib/timetable";

const TABS = ["home", "attendance", "scores", "exam", "students", "schedule"] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_authenticated/teach/$classId/$subjectId")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({
    tab: TABS.includes(s.tab as Tab) ? (s.tab as Tab) : undefined,
  }),
  component: CoursePage,
});

const NAV: { id: Tab; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "attendance", label: "Attendance", icon: CalendarCheck },
  { id: "scores", label: "Class scores", icon: PencilLine },
  { id: "exam", label: "Exam scores", icon: ClipboardCheck },
  { id: "students", label: "Students", icon: Users },
  { id: "schedule", label: "Schedule", icon: CalendarDays },
];

/** One class + subject, laid out like a Canvas course: course menu on the left, the work on the right. */
function CoursePage() {
  const { classId, subjectId } = Route.useParams();
  const { tab = "home" } = Route.useSearch();
  const { roles } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const mine = useMyCourses();

  const [adminCourse, setAdminCourse] = useState<Course | null>(null);
  const [students, setStudents] = useState<(Stu & { gender?: string | null })[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);

  const course = mine.courses.find((c) => c.classId === classId && c.subjectId === subjectId) ?? adminCourse;

  // Administrators can open any class page.
  useEffect(() => {
    if (!isAdmin) return;
    Promise.all([
      supabase.from("classes").select("id, name").eq("id", classId).maybeSingle(),
      supabase.from("subjects").select("id, name, code").eq("id", subjectId).maybeSingle(),
    ]).then(([c, s]) => {
      if (c.data && s.data)
        setAdminCourse({ classId, className: c.data.name, subjectId, subjectName: s.data.name, subjectCode: s.data.code, color: courseColor(s.data.name) });
    });
  }, [isAdmin, classId, subjectId]);

  useEffect(() => {
    supabase
      .from("students")
      .select("id, full_name, student_id, current_class_id, photo_url, gender")
      .eq("current_class_id", classId)
      .eq("status", "active")
      .order("full_name")
      .then(({ data }) => setStudents((data ?? []) as Stu[]));
    supabase
      .from("timetables")
      .select("*")
      .eq("class_id", classId)
      .eq("subject_id", subjectId)
      .order("day_of_week")
      .order("start_time")
      .then(({ data }) => setLessons((data ?? []) as Lesson[]));
  }, [classId, subjectId]);

  const [query, setQuery] = useState("");
  const trimester = currentTerm();
  const year = currentAcademicYear();
  const ctx: ResultsCtx | null = useMemo(
    () =>
      course
        ? {
            classId,
            className: course.className,
            trimester,
            year,
            students,
            subjects: [{ id: subjectId, name: course.subjectName, code: course.subjectCode }],
            allSubjects: [{ id: subjectId, name: course.subjectName, code: course.subjectCode }],
            isAdmin,
            query,
            focusStudentId: null,
          }
        : null,
    [course, classId, subjectId, students, trimester, year, isAdmin, query],
  );

  const courses = useMemo(() => (course ? [course] : []), [course]);
  const { progress, registerToday } = useCourseProgress(courses, trimester, year);
  const p = progress[`${classId}|${subjectId}`];

  if (mine.loading && !course) {
    return <DashboardLayout title="Class" hideHeader><div className="py-16 text-center"><Loader2 className="size-5 animate-spin inline" /></div></DashboardLayout>;
  }
  if (!course || !ctx) {
    return (
      <DashboardLayout title="Class" hideHeader>
        <div className="bg-card border rounded-md p-10 text-center max-w-lg mx-auto">
          <h1 className="text-xl">You don't teach this class</h1>
          <p className="mt-2 text-[14px] text-muted-foreground">Only teachers assigned to this class and subject can open it.</p>
          <Link to="/dashboard" className="mt-4 inline-block text-primary hover:underline">Back to the dashboard</Link>
        </div>
      </DashboardLayout>
    );
  }

  const tabLabel = NAV.find((n) => n.id === tab)!.label;
  const title = `${course.subjectName} · ${course.className}`;
  const crumbs = [
    { label: "Classes", to: "/my-classes" },
    { label: title, to: `/teach/${classId}/${subjectId}` },
    ...(tab === "home" ? [] : [{ label: tabLabel }]),
  ];

  return (
    <DashboardLayout title={title} crumbs={crumbs} hideHeader>
      <div className="grid md:grid-cols-[190px_1fr] gap-6 md:gap-8">
        <nav aria-label="Class menu" className="md:pt-1">
          <div className="hidden md:block text-[12px] text-muted-foreground mb-2 px-3">{termLabel(trimester)} {year}</div>
          <ul className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible -mx-1 px-1 pb-1 md:pb-0 border-b md:border-b-0">
            {NAV.map((n) => {
              const active = n.id === tab;
              return (
                <li key={n.id} className="shrink-0">
                  <Link
                    to="/teach/$classId/$subjectId"
                    params={{ classId, subjectId }}
                    search={{ tab: n.id === "home" ? undefined : n.id }}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2 px-3 py-2 text-[14px] rounded md:rounded-none md:border-l-[3px] ${
                      active ? "md:border-[var(--c)] text-foreground font-semibold bg-muted md:bg-transparent" : "md:border-transparent text-primary hover:underline"
                    }`}
                    style={{ ["--c" as string]: course.color }}
                  >
                    <span className="md:hidden"><n.icon className="size-4" /></span>
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <section className="min-w-0">
          <header className="mb-5 pb-4 border-b">
            <div className="text-[12px] font-medium uppercase tracking-wider" style={{ color: course.color }}>{course.className}</div>
            <h1 className="text-[26px] md:text-[30px] leading-tight">{tab === "home" ? course.subjectName : tabLabel}</h1>
            {tab !== "home" && <div className="text-[13px] text-muted-foreground">{course.subjectName} · {students.length} students</div>}
          </header>
          {(tab === "scores" || tab === "exam" || tab === "students") && (
            <SearchBox value={query} onChange={setQuery} placeholder="Find a student by name or ID" className="max-w-sm mb-4" />
          )}

          {tab === "home" && (
            <CourseHome
              course={course}
              students={students.length}
              lessons={lessons}
              weeks={p?.weeks ?? 0}
              examState={!p ? "" : p.returned ? "Returned for correction" : p.results && p.approved === p.results ? "Approved by the administrator" : p.submitted ? "Submitted to the administrator" : p.results ? "Not submitted yet" : "Not started"}
              registerTaken={!todayIndex() || !!registerToday[classId]}
            />
          )}
          {tab === "attendance" && <AttendanceRegister classId={classId} className={course.className} editable />}
          {tab === "scores" && <WeeklyTab ctx={ctx} />}
          {tab === "exam" && <ExamTab ctx={ctx} />}
          {tab === "students" && <Roster students={students.filter((x) => matchesStudent(query, x))} />}
          {tab === "schedule" && <Schedule lessons={lessons} color={course.color} />}
        </section>
      </div>
    </DashboardLayout>
  );
}

function CourseHome({ course, students, lessons, weeks, examState, registerTaken }: {
  course: Course; students: number; lessons: Lesson[]; weeks: number; examState: string; registerTaken: boolean;
}) {
  const today = todayIndex();
  const todays = today ? lessons.filter((l) => l.day_of_week === today) : [];
  const go = (tab: Tab) => ({ to: "/teach/$classId/$subjectId" as const, params: { classId: course.classId, subjectId: course.subjectId }, search: { tab } });
  const cards: { tab: Tab; title: string; status: string; tone: string; action: string; icon: typeof Home }[] = [
    { tab: "attendance", title: "Attendance", status: !today ? "No school today" : registerTaken ? "Taken today" : "Not taken today", tone: registerTaken || !today ? "text-success" : "text-warning", action: "Take register", icon: CalendarCheck },
    { tab: "scores", title: `Class scores (out of ${CA_MAX})`, status: weeks ? `${weeks} week${weeks === 1 ? "" : "s"} recorded this term` : "None recorded this term", tone: weeks ? "text-foreground" : "text-warning", action: "Record this week", icon: PencilLine },
    { tab: "exam", title: `Exam scores (out of ${EXAM_MAX})`, status: examState, tone: examState.startsWith("Returned") ? "text-destructive" : examState.startsWith("Approved") ? "text-success" : "text-foreground", action: "Enter exam scores", icon: ClipboardCheck },
  ];
  return (
    <div className="space-y-6">
      <div className="h-24 rounded-md relative overflow-hidden" style={{ backgroundColor: course.color }}>
        <div className="absolute inset-0 opacity-[0.13]" style={{ backgroundImage: "repeating-linear-gradient(135deg, #fff 0 1px, transparent 1px 14px)" }} />
        <div className="absolute left-5 bottom-3 text-white">
          <div className="text-[13px] opacity-90">{students} students · {lessons.length} lesson{lessons.length === 1 ? "" : "s"} a week</div>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        {cards.map((c) => (
          <Link key={c.tab} {...go(c.tab)} className="group bg-card border rounded-md p-4 hover:border-foreground/25 flex flex-col">
            <div className="flex items-center gap-2 text-[14px] font-semibold"><c.icon className="size-4 text-muted-foreground" /> {c.title}</div>
            <div className={`mt-1.5 text-[13px] flex-1 ${c.tone}`}>{c.status}</div>
            <div className="mt-3 text-[13px] text-primary inline-flex items-center gap-1 group-hover:underline">{c.action} <ArrowRight className="size-3.5" /></div>
          </Link>
        ))}
      </div>

      <div className="bg-card border rounded-md">
        <h2 className="px-4 py-3 border-b text-[16px]">{today ? "Today's lessons" : "This week"}</h2>
        {(today ? todays : lessons).length === 0 ? (
          <p className="px-4 py-4 text-[13px] text-muted-foreground">{lessons.length ? "No lesson for this class today." : "Not on the timetable yet."}</p>
        ) : (
          <ul className="divide-y">
            {(today ? todays : lessons).map((l) => (
              <li key={l.id} className="px-4 py-2.5 text-[14px] flex gap-4">
                <span className="w-24 text-muted-foreground">{DAY_NAMES[l.day_of_week - 1]}</span>
                <span className="tabular-nums">{hhmm(l.start_time)}–{hhmm(l.end_time)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Roster({ students }: { students: (Stu & { gender?: string | null })[] }) {
  return (
    <div className="bg-card border rounded-md overflow-hidden">
      {students.length === 0 ? (
        <p className="p-8 text-center text-muted-foreground text-sm">No students in this class.</p>
      ) : (
        <ul className="divide-y">
          {students.map((s, i) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-6 text-[12px] text-muted-foreground tabular-nums">{i + 1}</span>
              {s.photo_url ? (
                <img src={s.photo_url} alt="" className="size-9 rounded-full object-cover" />
              ) : (
                <span className="size-9 rounded-full bg-muted text-muted-foreground text-[12px] font-semibold flex items-center justify-center">
                  {s.full_name.split(" ").map((x) => x[0]).slice(0, 2).join("")}
                </span>
              )}
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-medium truncate">{s.full_name}</div>
                <div className="text-[11px] text-muted-foreground font-mono">{s.student_id}</div>
              </div>
              {s.gender && <span className="text-[12px] text-muted-foreground capitalize">{s.gender}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Schedule({ lessons, color }: { lessons: Lesson[]; color: string }) {
  if (lessons.length === 0) {
    return <div className="bg-card border rounded-md p-8 text-center text-muted-foreground text-sm">This subject isn't on the class timetable yet.</div>;
  }
  return (
    <div className="grid sm:grid-cols-5 gap-3">
      {DAY_NAMES.map((d, i) => (
        <div key={d} className="bg-card border rounded-md">
          <div className="px-3 py-2 border-b text-[13px] font-semibold">{d}</div>
          <div className="p-2 space-y-2 min-h-16">
            {lessons.filter((l) => l.day_of_week === i + 1).map((l) => (
              <div key={l.id} className="rounded px-2.5 py-2 text-[13px] text-white tabular-nums" style={{ backgroundColor: color }}>
                {hhmm(l.start_time)}–{hhmm(l.end_time)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
