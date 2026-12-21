import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, CheckSquare, FileText, PencilLine, Send } from "lucide-react";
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
import type { Cls, ResultsCtx, Stu, Sub } from "@/components/results/types";

type Tab = "weekly" | "exam" | "review" | "cards" | "send";
const TAB_IDS: Tab[] = ["weekly", "exam", "review", "cards", "send"];

export const Route = createFileRoute("/_authenticated/results/")({
  component: Results,
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    TAB_IDS.includes(s.tab as Tab) ? { tab: s.tab as Tab } : {},
});

type Assign = { class_id: string; subject_id: string; teacher_id: string };

const TABS: { id: Tab; label: string; icon: typeof CalendarDays; admin?: boolean }[] = [
  { id: "weekly", label: "Weekly assessment", icon: CalendarDays },
  { id: "exam", label: "Exam scores", icon: PencilLine },
  { id: "review", label: "Review & approve", icon: CheckSquare, admin: true },
  { id: "cards", label: "Report cards", icon: FileText, admin: true },
  { id: "send", label: "Send to parents", icon: Send, admin: true },
];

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
  const [tab, setTab] = useState<Tab>(search.tab ?? "weekly");
  const [ready, setReady] = useState(false);
  const [schemaMissing, setSchemaMissing] = useState(false);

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
      if (user) {
        const { data: t } = await supabase.from("teachers").select("id").eq("user_id", user.id).maybeSingle();
        setMyTeacherId((t as { id: string } | null)?.id ?? null);
      }
      setReady(true);
    })();
  }, [user]);

  const availableClasses = useMemo(() => {
    if (isAdmin) return classes;
    if (!myTeacherId) return [];
    const ids = new Set(assigns.filter((a) => a.teacher_id === myTeacherId).map((a) => a.class_id));
    return classes.filter((c) => ids.has(c.id));
  }, [classes, assigns, isAdmin, myTeacherId]);

  useEffect(() => {
    if (!availableClasses.some((c) => c.id === classId)) setClassId(availableClasses[0]?.id ?? "");
  }, [availableClasses, classId]);

  const availableSubjects = useMemo(() => {
    if (!classId) return [];
    if (isAdmin) return subjects;
    const ids = new Set(assigns.filter((a) => a.teacher_id === myTeacherId && a.class_id === classId).map((a) => a.subject_id));
    return subjects.filter((s) => ids.has(s.id));
  }, [subjects, assigns, classId, isAdmin, myTeacherId]);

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
    }),
    [classId, classes, trimester, year, students, availableSubjects, subjects, isAdmin],
  );

  const tabs = TABS.filter((t) => !t.admin || isAdmin);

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
          ? "Teachers record weekly class scores and exam scores. You review and approve them, then send report cards to parents."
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
        {tab !== "send" && (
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

      {tab === "weekly" && <WeeklyTab ctx={ctx} />}
      {tab === "exam" && <ExamTab ctx={ctx} />}
      {tab === "review" && isAdmin && <ReviewTab ctx={ctx} />}
      {tab === "cards" && isAdmin && <ReportCardsTab ctx={ctx} />}
      {tab === "send" && isAdmin && <SendTab classes={classes} trimester={trimester} year={year} />}
    </DashboardLayout>
  );
}
