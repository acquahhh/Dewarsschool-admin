import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarRange, IdCard, Sparkles } from "lucide-react";
import { TimetableGenerator } from "@/components/timetable/timetable-generator";
import { AdminAccounts } from "@/components/admin-accounts";
import { hasRole, useAuth } from "@/hooks/use-auth";
import { useEffect, useState } from "react";
import { DashboardLayout, Panel } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";

export const Route = createFileRoute("/_authenticated/super-admin/")({ component: AccessControl });

/** Only the super administrator may open this page. */
function AccessControl() {
  const { roles, rolesLoaded } = useAuth();
  if (rolesLoaded && !hasRole(roles, "super_admin")) {
    return (
      <DashboardLayout title="Access Control" description="This page is for the super administrator.">
        <div className="bg-card border rounded-md p-8 text-center">
          <p className="text-[15px]">Only the super administrator can manage administrators and school-wide access.</p>
          <Link to="/dashboard" className="mt-4 inline-flex h-10 px-4 items-center rounded-md border text-sm font-medium hover:bg-muted">Back to dashboard</Link>
        </div>
      </DashboardLayout>
    );
  }
  return <SA />;
}

function SA() {
  const [stats, setStats] = useState({ students: 0, teachers: 0, classes: 0, bills: 0, paid: 0, outstanding: 0, attendanceRate: 0 });
  const [billsByType, setBillsByType] = useState<{ name: string; v: number }[]>([]);
  const [enrolByClass, setEnrolByClass] = useState<{ name: string; v: number }[]>([]);

  useEffect(() => {
    (async () => {
      const [s, t, c, b, a] = await Promise.all([
        supabase.from("students").select("*", { count: "exact", head: true }),
        supabase.from("teachers").select("*", { count: "exact", head: true }),
        supabase.from("classes").select("id, name"),
        supabase.from("bills").select("bill_type, amount, amount_paid, status"),
        supabase.from("attendance").select("status"),
      ]);
      const allBills = b.data ?? [];
      const paid = allBills.reduce((x, y) => x + Number(y.amount_paid || 0), 0);
      const outstanding = allBills.reduce((x, y) => x + (Number(y.amount) - Number(y.amount_paid)), 0);
      const totalAtt = (a.data ?? []).length;
      const present = (a.data ?? []).filter((x) => x.status === "present").length;
      setStats({
        students: s.count ?? 0, teachers: t.count ?? 0, classes: c.data?.length ?? 0,
        bills: allBills.length, paid, outstanding,
        attendanceRate: totalAtt ? Math.round((present / totalAtt) * 100) : 0,
      });
      const byType = Array.from(allBills.reduce((m, x) => m.set(x.bill_type, (m.get(x.bill_type) ?? 0) + Number(x.amount)), new Map<string, number>())).map(([name, v]) => ({ name, v }));
      setBillsByType(byType);

      const studentsByClass = await supabase.from("students").select("current_class_id");
      const counts = new Map<string, number>();
      (studentsByClass.data ?? []).forEach((x) => x.current_class_id && counts.set(x.current_class_id, (counts.get(x.current_class_id) ?? 0) + 1));
      setEnrolByClass(sortClasses(c.data).map((cl) => ({ name: cl.name, v: counts.get(cl.id) ?? 0 })));
    })();
  }, []);

  const ghs = (n: number) => `GH₵ ${n.toLocaleString("en-GH", { maximumFractionDigits: 0 })}`;
  const figures = [
    { label: "Students on roll", v: stats.students.toLocaleString() },
    { label: "Teaching staff", v: stats.teachers.toLocaleString() },
    { label: "Fees collected", v: ghs(stats.paid) },
    { label: "Fees outstanding", v: ghs(stats.outstanding) },
  ];
  const [generator, setGenerator] = useState(false);
  const typeLabel: Record<string, string> = { tuition: "Tuition", books: "Books", transport: "Transport", meal: "Meals", misc: "Other" };

  return (
    <DashboardLayout title="Access Control & Overview" description="Who can run the portal, and school-wide figures.">
      <AdminAccounts />
      <Link to="/super-admin/staff" className="mb-6 bg-card border rounded-md p-5 flex flex-wrap items-center gap-4 hover:border-primary/50 transition-colors">
        <IdCard className="size-8 text-primary shrink-0" />
        <div className="flex-1 min-w-60">
          <div className="font-semibold">Staff records</div>
          <div className="text-[13px] text-muted-foreground">Every member of staff: date employed, time at the school, salary and pay rises, emergency contacts, contracts and what they teach.</div>
        </div>
        <span className="h-10 px-4 rounded-md border inline-flex items-center text-sm font-medium">Open</span>
      </Link>
      <div className="mb-6 bg-card border rounded-md p-5 flex flex-wrap items-center gap-4">
        <CalendarRange className="size-8 text-primary shrink-0" />
        <div className="flex-1 min-w-60">
          <h2 className="text-[17px]">School timetable</h2>
          <p className="text-[13px] text-muted-foreground mt-0.5">
            Once every teacher has been assigned their classes and subjects, build the whole timetable in one step. A teacher with
            subjects in several classes is never booked in two places at once, and no class gets two lessons at the same time.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/timetable" className="h-10 px-4 rounded-md border bg-card text-sm font-medium inline-flex items-center hover:bg-muted">View timetable</Link>
          <button onClick={() => setGenerator(true)} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)]">
            <Sparkles className="size-4" /> Create automatically
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 lg:grid-cols-4 bg-card border rounded-md divide-x divide-y lg:divide-y-0 mb-6">
        {figures.map((f) => (
          <div key={f.label} className="p-5">
            <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
            <dd className="mt-1 font-display text-[28px] font-semibold tabular-nums">{f.v}</dd>
          </div>
        ))}
      </dl>

      <div className="grid lg:grid-cols-2 gap-6">
        <Panel title="Enrolment by class" meta={`${stats.classes} classes`}>
          <HBars rows={enrolByClass} format={(v) => v.toLocaleString()} />
        </Panel>
        <Panel title="Amount billed by type" meta={`${stats.bills} bills`}>
          <HBars rows={[...billsByType].sort((a, b) => b.v - a.v).map((r) => ({ ...r, name: typeLabel[r.name] ?? r.name }))} format={ghs} />
        </Panel>
      </div>

      <Panel title="Attendance rate" meta="All registers to date" className="mt-6">
        <div className="flex items-end gap-4">
          <div className="font-display text-[40px] leading-none font-semibold tabular-nums">{stats.attendanceRate}%</div>
          <div className="text-[13px] text-muted-foreground pb-1">of register entries marked present</div>
        </div>
        <div className="mt-4 h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full bg-primary rounded-full" style={{ width: `${stats.attendanceRate}%` }} />
        </div>
      </Panel>
      {generator && <TimetableGenerator onClose={() => setGenerator(false)} onSaved={() => {}} />}
    </DashboardLayout>
  );
}

/** Simple labelled horizontal bars: one series, values printed at the end of each bar. */
function HBars({ rows, format }: { rows: { name: string; v: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  if (rows.length === 0) return <div className="py-8 text-center text-[14px] text-muted-foreground">No data yet.</div>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[6.5rem_1fr] items-center gap-3 text-[13px]" title={`${r.name}: ${format(r.v)}`}>
          <span className="truncate">{r.name}</span>
          <span className="flex items-center gap-2">
            <span className="h-3.5 bg-primary rounded-r" style={{ width: `${(r.v / max) * 85}%`, minWidth: r.v ? 3 : 0 }} />
            <span className="tabular-nums text-muted-foreground whitespace-nowrap">{format(r.v)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
