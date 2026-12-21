import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCheck, Loader2, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { localISODate } from "@/lib/courses";

type Status = "present" | "absent" | "late" | "excused";
type Stu = { id: string; full_name: string; student_id: string };

const STATUSES: { v: Status; label: string; key: string; on: string }[] = [
  { v: "present", label: "Present", key: "P", on: "bg-success text-white border-success" },
  { v: "absent", label: "Absent", key: "A", on: "bg-destructive text-white border-destructive" },
  { v: "late", label: "Late", key: "L", on: "bg-warning text-white border-warning" },
  { v: "excused", label: "Excused", key: "E", on: "bg-primary text-white border-primary" },
];

/**
 * The daily register for one class. Attendance is per class per day, so every teacher of the
 * class sees the same register; whoever takes it first saves it and others can correct it.
 */
export function AttendanceRegister({ classId, className, editable }: { classId: string; className?: string; editable: boolean }) {
  const { user } = useAuth();
  const [date, setDate] = useState(localISODate());
  const [students, setStudents] = useState<Stu[]>([]);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [saved, setSaved] = useState<Record<string, Status>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from("students")
      .select("id, full_name, student_id")
      .eq("current_class_id", classId)
      .eq("status", "active")
      .order("full_name")
      .then(async ({ data }) => {
        const list = (data as Stu[]) ?? [];
        const { data: att } = list.length
          ? await supabase.from("attendance").select("student_id, status").eq("date", date).in("student_id", list.map((s) => s.id))
          : { data: [] };
        if (cancelled) return;
        const got = Object.fromEntries((att ?? []).map((a) => [a.student_id as string, a.status as Status]));
        setStudents(list);
        setSaved(got);
        setMarks(Object.fromEntries(list.map((s) => [s.id, got[s.id] ?? "present"])));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [classId, date]);

  const taken = Object.keys(saved).length > 0;
  const dirty = students.some((s) => marks[s.id] !== saved[s.id]);
  const counts = useMemo(() => {
    const c: Record<Status, number> = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const s of students) c[marks[s.id] ?? "present"]++;
    return c;
  }, [marks, students]);

  async function save() {
    if (students.length === 0) return;
    setBusy(true);
    const ids = students.map((s) => s.id);
    const { error: delErr } = await supabase.from("attendance").delete().eq("date", date).in("student_id", ids);
    if (delErr) { setBusy(false); return toast.error(delErr.message); }
    const { error } = await supabase
      .from("attendance")
      .insert(students.map((s) => ({ student_id: s.id, status: marks[s.id], date, recorded_by: user?.id ?? null })));
    setBusy(false);
    if (error) return toast.error(error.message);
    setSaved({ ...marks });
    toast.success(`Attendance saved for ${className ?? "the class"}`);
  }

  const longDate = new Date(date + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-muted-foreground">Date</span>
          <input type="date" value={date} max={localISODate()} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card" />
        </label>
        <div className="text-[13px] pb-2.5">
          {loading ? "" : taken ? (
            <span className="text-success">Register taken for {longDate}</span>
          ) : (
            <span className="text-warning">Not taken yet for {longDate}</span>
          )}
        </div>
        {editable && (
          <div className="flex gap-2 ml-auto">
            <button
              onClick={() => setMarks(Object.fromEntries(students.map((s) => [s.id, "present" as Status])))}
              className="h-10 px-3 rounded-md border bg-card text-sm inline-flex items-center gap-1.5 hover:bg-muted"
            >
              <CheckCheck className="size-4" /> Mark all present
            </button>
            <button
              onClick={save}
              disabled={busy || loading || students.length === 0 || (taken && !dirty)}
              className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {taken && !dirty ? "Saved" : "Save register"}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-4 bg-card border rounded-md divide-x text-center">
        {STATUSES.map((s) => (
          <div key={s.v} className="py-3">
            <div className="text-[12px] text-muted-foreground">{s.label}</div>
            <div className="font-display text-[22px] leading-tight tabular-nums">{counts[s.v]}</div>
          </div>
        ))}
      </div>

      <div className="bg-card border rounded-md overflow-hidden">
        {loading ? (
          <div className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></div>
        ) : students.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground text-sm">No students in this class.</div>
        ) : (
          <ul className="divide-y">
            {students.map((s, i) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="w-6 text-[12px] text-muted-foreground tabular-nums">{i + 1}</span>
                <div className="flex-1 min-w-40">
                  <div className="font-medium text-[14px]">{s.full_name}</div>
                  <div className="text-[11px] text-muted-foreground font-mono">{s.student_id}</div>
                </div>
                <div className="flex gap-1" role="radiogroup" aria-label={`Attendance for ${s.full_name}`}>
                  {STATUSES.map((st) => {
                    const on = marks[s.id] === st.v;
                    return (
                      <button
                        key={st.v}
                        role="radio"
                        aria-checked={on}
                        disabled={!editable}
                        title={st.label}
                        onClick={() => setMarks({ ...marks, [s.id]: st.v })}
                        className={`h-9 min-w-9 px-2.5 rounded-md border text-[13px] font-medium transition ${
                          on ? st.on : "bg-card text-muted-foreground border-input hover:bg-muted"
                        } disabled:cursor-default`}
                      >
                        <span className="sm:hidden">{st.key}</span>
                        <span className="hidden sm:inline">{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
