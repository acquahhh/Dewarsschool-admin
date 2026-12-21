import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { toast } from "sonner";
import { Plus } from "lucide-react";

export const Route = createFileRoute("/_authenticated/timetable/")({ component: Timetable });

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

type Slot = { id: string; class_id: string; subject_id: string | null; teacher_id: string | null; day_of_week: number; start_time: string; end_time: string };
type Opt = { id: string; name?: string; full_name?: string };

function Timetable() {
  const [classes, setClasses] = useState<Opt[]>([]);
  const [subjects, setSubjects] = useState<Opt[]>([]);
  const [teachers, setTeachers] = useState<Opt[]>([]);
  const [classId, setClassId] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [f, setF] = useState({ subject_id: "", teacher_id: "", day_of_week: 1, start_time: "08:00", end_time: "09:00" });

  useEffect(() => {
    (async () => {
      const [c, s, t] = await Promise.all([
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("subjects").select("id, name").order("name"),
        supabase.from("teachers").select("id, full_name").order("full_name"),
      ]);
      setClasses(sortClasses(c.data as Opt[]));
      setSubjects((s.data as Opt[]) ?? []);
      setTeachers((t.data as Opt[]) ?? []);
      if (c.data?.[0]) setClassId((c.data[0] as Opt).id);
    })();
  }, []);

  useEffect(() => {
    if (!classId) return;
    supabase.from("timetables").select("*").eq("class_id", classId).order("day_of_week").order("start_time")
      .then(({ data }) => setSlots((data as Slot[]) ?? []));
  }, [classId]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!classId) return;
    const { error } = await supabase.from("timetables").insert({ class_id: classId, ...f, day_of_week: Number(f.day_of_week) });
    if (error) return toast.error(error.message);
    toast.success("Slot added");
    const { data } = await supabase.from("timetables").select("*").eq("class_id", classId).order("day_of_week").order("start_time");
    setSlots((data as Slot[]) ?? []);
  }

  async function del(id: string) {
    await supabase.from("timetables").delete().eq("id", id);
    setSlots(slots.filter((s) => s.id !== id));
  }

  return (
    <DashboardLayout title="Timetable">
      <div className="mb-5 flex items-center gap-3">
        <label className="text-sm font-medium">Class:</label>
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <form onSubmit={add} className="bg-card border rounded-md p-5 shadow-card space-y-3">
          <h3 className="font-display font-semibold">Add slot</h3>
          <select value={f.day_of_week} onChange={(e) => setF({ ...f, day_of_week: Number(e.target.value) })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            {DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card" />
            <input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card" />
          </div>
          <select value={f.subject_id} onChange={(e) => setF({ ...f, subject_id: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Subject —</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={f.teacher_id} onChange={(e) => setF({ ...f, teacher_id: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Teacher —</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
          <button className="w-full h-10 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2"><Plus className="size-4" /> Add</button>
        </form>

        <div className="lg:col-span-2 grid sm:grid-cols-5 gap-2">
          {DAYS.map((d, i) => (
            <div key={d} className="bg-card border rounded-md p-3 shadow-card min-h-[300px]">
              <div className="font-display font-semibold text-sm mb-3 text-center">{d}</div>
              <div className="space-y-2">
                {slots.filter((s) => s.day_of_week === i + 1).map((s) => (
                  <div key={s.id} className="p-2 rounded-md bg-primary/10 border border-primary/20 text-xs">
                    <div className="font-semibold">{s.start_time.slice(0,5)}–{s.end_time.slice(0,5)}</div>
                    <div>{subjects.find((x) => x.id === s.subject_id)?.name ?? "—"}</div>
                    <div className="text-muted-foreground">{teachers.find((x) => x.id === s.teacher_id)?.full_name ?? "—"}</div>
                    <button onClick={() => del(s.id)} className="mt-1 text-destructive text-[10px] hover:underline">remove</button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
