import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { useAuth, hasRole } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/attendance/")({ component: Attendance });

type Stu = { id: string; full_name: string; student_id: string; current_class_id: string | null };
type Cls = { id: string; name: string };
type Assign = { id: string; teacher_id: string; class_id: string };
type Att = { student_id: string; status: string; date: string };

function Attendance() {
  const { roles, user } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const isTeacher = hasRole(roles, "teacher") && !isAdmin;

  const [classes, setClasses] = useState<Cls[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [myTeacherId, setMyTeacherId] = useState<string | null>(null);
  const [students, setStudents] = useState<Stu[]>([]);
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [marks, setMarks] = useState<Record<string, "present" | "absent" | "late" | "excused">>({});
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<Att[]>([]);

  useEffect(() => {
    (async () => {
      const [c, a] = await Promise.all([
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("teacher_assignments").select("id, teacher_id, class_id"),
      ]);
      setClasses(sortClasses(c.data as Cls[]));
      setAssigns((a.data as Assign[]) ?? []);
      if (user) {
        const { data: t } = await supabase.from("teachers").select("id").eq("user_id", user.id).maybeSingle();
        setMyTeacherId((t as { id: string } | null)?.id ?? null);
      }
    })();
  }, [user]);

  const availableClasses = useMemo(() => {
    if (isAdmin) return classes;
    if (!myTeacherId) return [];
    const ids = new Set(assigns.filter((x) => x.teacher_id === myTeacherId).map((x) => x.class_id));
    return classes.filter((c) => ids.has(c.id));
  }, [classes, assigns, isAdmin, myTeacherId]);

  useEffect(() => { if (!classId && availableClasses[0]) setClassId(availableClasses[0].id); }, [availableClasses, classId]);

  useEffect(() => {
    if (!classId) return;
    supabase.from("students").select("id, full_name, student_id, current_class_id").eq("current_class_id", classId).order("full_name")
      .then(({ data }) => {
        const list = (data as Stu[]) ?? [];
        setStudents(list);
        setMarks(Object.fromEntries(list.map((s) => [s.id, "present" as const])));
      });
  }, [classId]);

  // load existing for date (admin tracking + teacher overwrite hint)
  useEffect(() => {
    if (!classId || students.length === 0) return;
    supabase.from("attendance").select("student_id, status, date").eq("date", date)
      .in("student_id", students.map((s) => s.id))
      .then(({ data }) => {
        const list = (data as Att[]) ?? [];
        setRecent(list);
        if (list.length > 0) {
          setMarks((prev) => {
            const next = { ...prev };
            for (const r of list) next[r.student_id] = r.status as "present" | "absent" | "late" | "excused";
            return next;
          });
        }
      });
  }, [date, classId, students]);

  async function save() {
    if (!classId || students.length === 0) return;
    setBusy(true);
    const rows = students.map((s) => ({ student_id: s.id, status: marks[s.id], date }));
    await supabase.from("attendance").delete().eq("date", date).in("student_id", students.map((s) => s.id));
    const { error } = await supabase.from("attendance").insert(rows);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Attendance saved");
  }

  if (isTeacher && availableClasses.length === 0) {
    return (
      <DashboardLayout title="Attendance">
        <div className="bg-card border rounded-md p-8 text-center max-w-lg mx-auto">
          <h3 className="font-display font-semibold text-lg">No assignments yet</h3>
          <p className="text-sm text-muted-foreground mt-2">An administrator hasn't assigned you to any class yet.</p>
        </div>
      </DashboardLayout>
    );
  }

  const stats = useMemo(() => {
    const t = recent.length;
    const c = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const r of recent) c[r.status as keyof typeof c]++;
    return { total: t, ...c };
  }, [recent]);

  return (
    <DashboardLayout title="Attendance" description={isAdmin ? "Registers are taken by class teachers. Administrators can review them here." : undefined}>
      <div className="flex flex-wrap gap-3 mb-5">
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
          {availableClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card" />
        {!isAdmin && (
          <button onClick={save} disabled={busy} className="ml-auto h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
            <Save className="size-4" /> {busy ? "Saving…" : "Save"}
          </button>
        )}
      </div>

      {isAdmin && recent.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
          <StatTile label="Marked" v={stats.total} />
          <StatTile label="Present" v={stats.present} tone="text-success" />
          <StatTile label="Absent" v={stats.absent} tone="text-destructive" />
          <StatTile label="Late" v={stats.late} tone="text-warning" />
        </div>
      )}

      <div className="bg-card border rounded-md overflow-hidden shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[480px]">
            <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-3 text-left">Student</th><th className="p-3 text-left">Status</th></tr>
            </thead>
            <tbody>
              {students.length === 0 ? <tr><td colSpan={2} className="p-8 text-center text-muted-foreground">No students in this class.</td></tr> :
              students.map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="p-3"><div className="font-medium">{s.full_name}</div><div className="text-xs text-muted-foreground font-mono">{s.student_id}</div></td>
                  <td className="p-3">
                    {isAdmin ? (
                      <span className="text-xs px-2 py-1 rounded-md bg-muted capitalize">{marks[s.id] ?? "—"}</span>
                    ) : (
                      <div className="flex gap-1 flex-wrap">
                        {(["present","absent","late","excused"] as const).map((st) => (
                          <button key={st} onClick={() => setMarks({ ...marks, [s.id]: st })}
                            className={`px-3 py-1 rounded-md text-xs capitalize ${marks[s.id] === st ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/70"}`}>
                            {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}

function StatTile({ label, v, tone = "" }: { label: string; v: number; tone?: string }) {
  return (
    <div className="bg-card border rounded-md p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-display font-semibold ${tone}`}>{v}</div>
    </div>
  );
}
