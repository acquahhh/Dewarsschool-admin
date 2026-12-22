import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Archive, CalendarDays, CheckSquare, FileText, PencilLine, Send } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { TERMS, currentTerm, isSchemaMissing, yearOptions } from "@/lib/results";
import { useAuth, hasRole } from "@/hooks/use-auth";
import { WeeklyTab } from "@/components/results/weekly-tab";
import { ExamTab } from "@/components/results/exam-tab";
import { ReviewTab } from "@/components/results/review-tab";
import { ReportCardsTab } from "@/components/results/report-cards-tab";
import { SendTab } from "@/components/results/send-tab";
import { ArchiveTab } from "@/components/results/archive-tab";
import type { Cls, ResultsCtx, Stu, Sub } from "@/components/results/types";
import { SearchBox, matchesStudent } from "@/components/search-box";

type Tab = "weekly" | "exam" | "review" | "cards" | "send" | "archive";
const TAB_IDS: Tab[] = ["weekly", "exam", "review", "cards", "send", "archive"];

export const Route = createFileRoute("/_authenticated/results/")({
  component: Results,
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    TAB_IDS.includes(s.tab as Tab) ? { tab: s.tab as Tab } : {},
});

type Assign = { class_id: string; subject_id: string; teacher_id: string };

// Teachers enter scores; administrators review, approve, send and keep the archive.
const TABS: { id: Tab; label: string; icon: typeof CalendarDays; who: "teacher" | "admin" }[] = [
  { id: "weekly", label: "Class scores", icon: CalendarDays, who: "teacher" },
  { id: "exam", label: "Exam scores", icon: PencilLine, who: "teacher" },
  { id: "review", label: "Review & approve", icon: CheckSquare, who: "admin" },
  { id: "cards", label: "Report cards", icon: FileText, who: "admin" },
  { id: "send", label: "Send to parents", icon: Send, who: "admin" },
  { id: "archive", label: "Archive", icon: Archive, who: "admin" },
];
const isTeacherTab = (t: Tab) => t === "weekly" || t === "exam";

function Results() {
  const { roles, user } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");

  const [classes, setClasses] = useState<Cls[]>([]);
  const [subjects, setSubjects] = useState<Sub[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [myTeacherId, setMyTeacherId] = useState<string | null>(null);
  const [students, setStudents] = useState<Stu[]>([]);
  const [classId, setClassId] = useState("");
  const [trimester, setTrimester] = useState(currentTerm());
  const [year, setYear] = useState(yearOptions()[0]);
  const search = Route.useSearch();
  const [tab, setTab] = useState<Tab>(search.tab ?? (isAdmin ? "review" : "weekly"));
  const [ready, setReady] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [query, setQuery] = useState("");
  const [focusStudentId, setFocusStudentId] = useState<string | null>(null);
  const [everyone, setEveryone] = useState<Stu[]>([]);

  useEffect(() => {
    (async () => {
      const [c, s, a, probe] = await Promise.all([
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("subjects").select("id, name, code").order("name"),
        supabase.from("teacher_assignments").select("class_id, subject_id, teacher_id"),
        supabase.from("weekly_assessments").select("id").limit(1),
      ]);
      setClasses(sortClasses(c.data as Cls[]));
      setSubjects((s.data as Sub[]) ?? []);
      setAssigns((a.data as Assign[]) ?? []);
      setSchemaMissing(isSchemaMissing(probe.error));
      const all = await supabase
        .from("students")
        .select("id, full_name, student_id, current_class_id, photo_url")
        .eq("status", "active")
        .order("full_name");
      setEveryone((all.data as Stu[]) ?? []);
      if (user) {
        const { data: t } = await supabase.from("teachers").select("id").eq("user_id", user.id).maybeSingle();
        setMyTeacherId((t as { id: string } | null)?.id ?? null);
      }
      setReady(true);
    })();
  }, [user]);

  // Classes this person teaches. Score entry is always limited to these, administrators included.
  const teachingClasses = useMemo(() => {
    if (!myTeacherId) return [];
    const ids = new Set(assigns.filter((a) => a.teacher_id === myTeacherId).map((a) => a.class_id));
    return classes.filter((c) => ids.has(c.id));
  }, [classes, assigns, myTeacherId]);
  const teaches = teachingClasses.length > 0;

  const availableClasses = useMemo(
    () => (isTeacherTab(tab) || !isAdmin ? teachingClasses : classes),
    [tab, isAdmin, teachingClasses, classes],
  );

  useEffect(() => {
    if (!availableClasses.some((c) => c.id === classId)) setClassId(availableClasses[0]?.id ?? "");
  }, [availableClasses, classId]);

  const availableSubjects = useMemo(() => {
    if (!classId) return [];
    const ids = new Set(assigns.filter((a) => a.teacher_id === myTeacherId && a.class_id === classId).map((a) => a.subject_id));
    return subjects.filter((s) => ids.has(s.id));
  }, [subjects, assigns, classId, myTeacherId]);

  useEffect(() => {
    if (!classId) { setStudents([]); return; }
    supabase
      .from("students")
      .select("id, full_name, student_id, current_class_id, photo_url")
      .eq("current_class_id", classId)
      .eq("status", "active")
      .order("full_name")
      .then(({ data }) => setStudents((data as Stu[]) ?? []));
  }, [classId]);

  const ctx: ResultsCtx = useMemo(
    () => ({
      classId,
      className: classes.find((c) => c.id === classId)?.name ?? "",
      trimester,
      year,
      students,
      subjects: availableSubjects,
      allSubjects: subjects,
      isAdmin,
      query,
      focusStudentId,
    }),
    [classId, classes, trimester, year, students, availableSubjects, subjects, isAdmin, query, focusStudentId],
  );

  // Students matching the search who are in another class this person can open.
  const elsewhere = useMemo(() => {
    if (!query.trim()) return [];
    const allowed = new Set(availableClasses.map((c) => c.id));
    return everyone
      .filter((s) => s.current_class_id && s.current_class_id !== classId && allowed.has(s.current_class_id) && matchesStudent(query, s))
      .slice(0, 8);
  }, [query, everyone, availableClasses, classId]);

  function openStudent(s: Stu) {
    if (s.current_class_id) setClassId(s.current_class_id);
    setFocusStudentId(s.id);
    if (isAdmin && (tab === "review" || tab === "send" || tab === "archive")) setTab("cards");
  }

  const tabs = TABS.filter((t) => (t.who === "admin" ? isAdmin : teaches));
  useEffect(() => {
    if (ready && !tabs.some((t) => t.id === tab) && tabs[0]) setTab(tabs[0].id);
  }, [ready, tabs, tab]);

  if (ready && !isAdmin && availableClasses.length === 0) {
    return (
      <DashboardLayout title="Results">
        <div className="bg-card border rounded-md p-8 text-center max-w-lg mx-auto">
          <h3 className="text-lg">No classes assigned yet</h3>
          <p className="text-sm text-muted-foreground mt-2">
            An administrator needs to assign you to a class and subject before you can record scores.
          </p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Results & Report Cards"
      description={
        isAdmin
          ? "Teachers enter class scores and exam scores and submit them. You approve or decline each subject, then send the report cards to parents. Every approved report card is kept in the archive."
          : "Record each week's class scores, then the exam scores at the end of term, and submit them to the administrator."
      }
    >
      {schemaMissing && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px] flex gap-2.5 print:hidden">
          <AlertTriangle className="size-4 text-warning shrink-0 mt-0.5" />
          <div>
            <strong>The database needs a one-time update</strong> before weekly assessments, approvals and sending can be used.
            The update is in <code>supabase/migrations/20261221120000_weekly_assessments_and_result_release.sql</code>.
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-5 print:hidden">
        {tab !== "send" && tab !== "archive" && (
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-muted-foreground">Class</span>
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-44">
              {availableClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">Term</span>
          <select value={trimester} onChange={(e) => setTrimester(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            {TERMS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">Year</span>
          <select value={year} onChange={(e) => setYear(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            {yearOptions().map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        <div className="flex flex-col gap-1 w-full sm:w-80 sm:ml-auto relative">
          <span className="text-[12px] font-medium text-muted-foreground">Find a student</span>
          <SearchBox value={query} onChange={(v) => { setQuery(v); setFocusStudentId(null); }} placeholder="Name or student ID" />
          {elsewhere.length > 0 && (
            <div className="absolute top-full mt-1 left-0 right-0 z-20 bg-card border rounded-md shadow-elegant overflow-hidden">
              <div className="px-3 py-1.5 text-[11px] uppercase tracking-wider text-muted-foreground bg-muted/40">In other classes</div>
              {elsewhere.map((s) => (
                <button key={s.id} onClick={() => openStudent(s)} className="w-full px-3 py-2 text-left text-sm flex justify-between gap-2 hover:bg-muted/50">
                  <span>{s.full_name}</span>
                  <span className="text-muted-foreground text-[12px]">{classes.find((c) => c.id === s.current_class_id)?.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <nav className="mb-5 border-b flex gap-1 overflow-x-auto print:hidden" aria-label="Results sections">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={active ? "page" : undefined}
              className={`shrink-0 inline-flex items-center gap-2 px-3.5 h-11 text-sm border-b-2 -mb-px transition ${
                active ? "border-primary text-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-4" /> {t.label}
            </button>
          );
        })}
      </nav>

      {tab === "weekly" && teaches && <WeeklyTab ctx={ctx} />}
      {tab === "exam" && teaches && <ExamTab ctx={ctx} />}
      {tab === "review" && isAdmin && <ReviewTab ctx={ctx} />}
      {tab === "cards" && isAdmin && <ReportCardsTab ctx={ctx} />}
      {tab === "send" && isAdmin && <SendTab classes={classes} trimester={trimester} year={year} query={query} />}
      {tab === "archive" && isAdmin && <ArchiveTab trimester={trimester} year={year} query={query} />}
    </DashboardLayout>
  );
}
