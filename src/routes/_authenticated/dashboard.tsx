import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout, Panel, useTeacherMode } from "@/components/dashboard-layout";
import { TeacherDashboard } from "@/components/teacher/teacher-dashboard";
import { useAuth, hasRole } from "@/hooks/use-auth";
import { academicYearLabel, currentAcademicYear, currentTerm, termLabel } from "@/lib/results";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

/** Teachers get their Canvas-style class cards; administrators get the school overview. */
function Dashboard() {
  const { rolesLoaded } = useAuth();
  const teacher = useTeacherMode();
  if (!rolesLoaded) return <DashboardLayout title="Dashboard"><span /></DashboardLayout>;
  return teacher ? <TeacherDashboard /> : <AdminDashboard />;
}

type Student = { id: string; current_class_id: string | null; status: string; tuition_status: string };
type Cls = { id: string; name: string };
type Att = { date: string; status: string };
type Pay = { id: string; receipt_no: string; amount: number; paid_at: string; student_id: string };

const INK = "#1b1f2a";
const MUTED = "#5b6170";
const GRID = "#ebe8e1";
const BRAND = "#24318f";

const ghs = (n: number) => `GH₵ ${n.toLocaleString("en-GH", { maximumFractionDigits: 0 })}`;
const isoDaysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);

function AdminDashboard() {
  const { user, roles } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");

  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [teachers, setTeachers] = useState(0);
  const [outstanding, setOutstanding] = useState(0);
  const [results, setResults] = useState(0);
  const [attendance, setAttendance] = useState<Att[]>([]);
  const [payments, setPayments] = useState<Pay[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [termResults, setTermResults] = useState<{ submitted: number; approved: number; classes: number } | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    supabase
      .from("results")
      .select("status, class_id")
      .eq("trimester", currentTerm())
      .eq("academic_year", currentAcademicYear())
      .in("status", ["submitted", "approved"])
      .then(({ data }) => {
        const rows = (data ?? []) as { status: string; class_id: string | null }[];
        const sub = rows.filter((r) => r.status === "submitted");
        setTermResults({ submitted: sub.length, approved: rows.length - sub.length, classes: new Set(sub.map((r) => r.class_id)).size });
      });
  }, [isAdmin]);

  useEffect(() => {
    (async () => {
      const [s, c, t, b, r, a, p] = await Promise.all([
        supabase.from("students").select("id, full_name, current_class_id, status, tuition_status"),
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("teachers").select("*", { count: "exact", head: true }),
        supabase.from("bills").select("amount, amount_paid, status").in("status", ["unpaid", "partial", "overdue"]),
        supabase.from("results").select("*", { count: "exact", head: true }),
        supabase.from("attendance").select("date, status").gte("date", isoDaysAgo(20)),
        supabase.from("payments").select("id, receipt_no, amount, paid_at, student_id").order("paid_at", { ascending: false }).limit(6),
      ]);
      const srows = (s.data ?? []) as (Student & { full_name: string })[];
      setStudents(srows);
      setNames(Object.fromEntries(srows.map((x) => [x.id, x.full_name])));
      setClasses(sortClasses(c.data as Cls[]));
      setTeachers(t.count ?? 0);
      setOutstanding((b.data ?? []).reduce((sum, x) => sum + Number(x.amount || 0) - Number(x.amount_paid || 0), 0));
      setResults(r.count ?? 0);
      setAttendance((a.data ?? []) as Att[]);
      setPayments((p.data ?? []) as Pay[]);
      setLoading(false);
    })();
  }, []);

  const active = students.filter((s) => s.status === "active");

  const byClass = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of active) if (s.current_class_id) counts.set(s.current_class_id, (counts.get(s.current_class_id) ?? 0) + 1);
    return classes.map((c) => ({ name: c.name, students: counts.get(c.id) ?? 0 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, classes]);

  const fees = useMemo(() => {
    const order = [
      { key: "paid", label: "Paid in full", color: "var(--color-success)" },
      { key: "partial", label: "Part paid", color: "var(--color-warning)" },
      { key: "unpaid", label: "Unpaid", color: "var(--color-destructive)" },
      { key: "overdue", label: "Overdue", color: "#7a1610" },
    ];
    const total = active.length || 1;
    return order.map((o) => {
      const n = active.filter((s) => s.tuition_status === o.key).length;
      return { ...o, n, pct: Math.round((n / total) * 100) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students]);

  const attendanceByDay = useMemo(() => {
    const days = new Map<string, { present: number; total: number }>();
    for (const a of attendance) {
      const d = days.get(a.date) ?? { present: 0, total: 0 };
      d.total += 1;
      if (a.status === "present" || a.status === "late") d.present += 1;
      days.set(a.date, d);
    }
    return [...days.entries()]
      .sort(([x], [y]) => x.localeCompare(y))
      .slice(-10)
      .map(([date, v]) => ({
        day: new Date(date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }),
        rate: Math.round((v.present / v.total) * 100),
        marked: v.total,
      }));
  }, [attendance]);

  const firstName = user?.email?.split("@")[0]?.split(/[._-]/)[0] ?? "";
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const stats = [
    { label: "Students enrolled", value: active.length.toLocaleString(), note: `${students.length - active.length} not currently active`, to: "/students" },
    { label: "Teaching staff", value: teachers.toLocaleString(), note: `${classes.length} classes`, to: isAdmin ? "/teachers" : "/classes" },
    ...(isAdmin ? [{ label: "Fees outstanding", value: ghs(outstanding), note: "Unpaid, part paid and overdue bills", to: "/billing" }] : []),
    { label: "Results recorded", value: results.toLocaleString(), note: "Subject marks this year", to: "/results" },
  ];

  return (
    <DashboardLayout
      title={firstName ? `Good day, ${firstName[0].toUpperCase()}${firstName.slice(1)}` : "Dashboard"}
      description={today}
    >
      <div className="space-y-6">
        {isAdmin && termResults && (termResults.submitted > 0 || termResults.approved > 0) && (
          <section className="bg-card border rounded-md flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
            <div className="flex-1 min-w-56">
              <div className="eyebrow">Results · {termLabel(currentTerm())} {academicYearLabel(currentAcademicYear())}</div>
              <p className="mt-1 text-[14px]">
                {termResults.submitted > 0
                  ? <><strong className="font-semibold">{termResults.submitted} results</strong> from {termResults.classes} class{termResults.classes === 1 ? "" : "es"} are waiting for your approval.</>
                  : <>All handed-in results are approved.</>}
                {termResults.approved > 0 && <span className="text-muted-foreground"> {termResults.approved} approved.</span>}
              </p>
            </div>
            <div className="flex gap-2">
              {termResults.submitted > 0 && (
                <Link to="/results" search={{ tab: "review" }} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center hover:bg-[var(--primary-hover)]">Review &amp; approve</Link>
              )}
              {termResults.approved > 0 && (
                <Link to="/results" search={{ tab: "send" }} className="h-10 px-4 rounded-md border bg-card text-sm font-medium inline-flex items-center hover:bg-muted">Send results to parents</Link>
              )}
            </div>
          </section>
        )}
        <dl className={`grid ${stats.length === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3"} bg-card border rounded-md divide-x divide-y lg:divide-y-0`}>
          {stats.map((s) => (
            <Link key={s.label} to={s.to} className="p-5 hover:bg-muted/50 transition-colors group">
              <dt className="text-[13px] text-muted-foreground">{s.label}</dt>
              <dd className="mt-1 font-display text-[30px] leading-tight font-semibold tabular-nums group-hover:text-primary">
                {loading ? "—" : s.value}
              </dd>
              <dd className="mt-0.5 text-[12px] text-muted-foreground">{loading ? "" : s.note}</dd>
            </Link>
          ))}
        </dl>

        <div className="grid lg:grid-cols-3 gap-6">
          <Panel title="Enrolment by class" meta="Active students" className="lg:col-span-2">
            {byClass.length === 0 ? (
              <Empty text={loading ? "Loading…" : "No classes have been set up yet."} />
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(220, byClass.length * 30 + 30)}>
                <BarChart data={byClass} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 0 }} barCategoryGap={6}>
                  <CartesianGrid horizontal={false} stroke={GRID} />
                  <XAxis type="number" allowDecimals={false} stroke={MUTED} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={92} stroke={INK} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "rgba(36,49,143,0.06)" }} content={<Tip unit="students" />} />
                  <Bar dataKey="students" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>

          <Panel title="Tuition status" meta={`${active.length} active students`}>
            <ul className="space-y-4">
              {fees.map((f) => (
                <li key={f.key}>
                  <div className="flex items-baseline justify-between text-[14px]">
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 rounded-sm" style={{ background: f.color }} aria-hidden />
                      {f.label}
                    </span>
                    <span className="tabular-nums"><span className="font-medium">{f.n}</span> <span className="text-muted-foreground text-[12px]">· {f.pct}%</span></span>
                  </div>
                  <div className="mt-1.5 h-1.5 bg-muted rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${f.pct}%`, background: f.color }} />
                  </div>
                </li>
              ))}
            </ul>
            {isAdmin && <Link to="/billing" className="mt-5 inline-block text-[13px] text-primary hover:underline">Open fees &amp; billing</Link>}
          </Panel>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          <Panel title="Attendance" meta="Present or late, last 10 school days" className={isAdmin ? "lg:col-span-2" : "lg:col-span-3"}>
            {attendanceByDay.length === 0 ? (
              <Empty text={loading ? "Loading…" : "No registers have been taken in the last few weeks."} />
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={attendanceByDay} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="day" stroke={MUTED} fontSize={12} tickLine={false} axisLine={{ stroke: GRID }} />
                  <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} stroke={MUTED} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: "rgba(36,49,143,0.06)" }} content={<Tip unit="%" />} />
                  <Bar dataKey="rate" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>

          {isAdmin && (
            <Panel title="Recent payments" bodyClassName="">
              {payments.length === 0 ? (
                <div className="p-5"><Empty text={loading ? "Loading…" : "No payments recorded yet."} /></div>
              ) : (
                <ul className="divide-y">
                  {payments.map((p) => (
                    <li key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-[14px]">
                      <div className="min-w-0">
                        <div className="truncate">{names[p.student_id] ?? "Student"}</div>
                        <div className="text-[12px] text-muted-foreground font-mono">{p.receipt_no} · {new Date(p.paid_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</div>
                      </div>
                      <div className="font-medium tabular-nums whitespace-nowrap">{ghs(Number(p.amount))}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="py-10 text-center text-[14px] text-muted-foreground">{text}</div>;
}

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { value: number; payload: { marked?: number } }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="bg-card border rounded-md px-3 py-2 text-[13px] shadow-elegant">
      <div className="text-muted-foreground">{label}</div>
      <div className="font-medium tabular-nums">
        {unit === "%" ? `${p.value}% present` : `${p.value} ${unit}`}
      </div>
      {p.payload.marked != null && <div className="text-[12px] text-muted-foreground">{p.payload.marked} marked</div>}
    </div>
  );
}
