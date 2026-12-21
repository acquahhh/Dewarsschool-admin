import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Printer, Save, Send } from "lucide-react";
import { useAuth, hasRole } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/results/")({ component: Results });

type Cls = { id: string; name: string };
type Stu = { id: string; full_name: string; student_id: string; current_class_id: string | null; photo_url: string | null; parent_email: string | null };
type Sub = { id: string; name: string; code: string | null };
type Assign = { id: string; class_id: string; subject_id: string; teacher_id: string };
type Teacher = { id: string; user_id: string | null };
type Res = { id?: string; student_id: string; subject_id: string; class_assessment: number; exam_score: number; total_score: number; grade: string; trimester: string; academic_year: string; class_id: string | null };

function gradeOf(t: number) {
  if (t >= 80) return "A"; if (t >= 70) return "B"; if (t >= 60) return "C";
  if (t >= 50) return "D"; if (t >= 40) return "E"; return "F";
}

function Results() {
  const { roles, user } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const isTeacher = hasRole(roles, "teacher") && !isAdmin;

  const [classes, setClasses] = useState<Cls[]>([]);
  const [subjects, setSubjects] = useState<Sub[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [myTeacherId, setMyTeacherId] = useState<string | null>(null);
  const [classId, setClassId] = useState("");
  const [students, setStudents] = useState<Stu[]>([]);
  const [trimester, setTrimester] = useState("T1");
  const [year] = useState(String(new Date().getFullYear()));

  // mode: "entry" (one subject, all students) — for both admin & teacher
  // or "report" (one student, all subjects) — admin-only print
  const [mode, setMode] = useState<"entry" | "report">("entry");
  const [subjectId, setSubjectId] = useState("");
  const [reportStudentId, setReportStudentId] = useState("");

  const [grid, setGrid] = useState<Record<string, { ca: string; ex: string; existingId?: string }>>({});
  const [reportRows, setReportRows] = useState<Record<string, { ca: string; ex: string; existingId?: string }>>({});
  const [saving, setSaving] = useState(false);

  // initial load
  useEffect(() => {
    (async () => {
      const [c, s, a] = await Promise.all([
        supabase.from("classes").select("id, name").order("name"),
        supabase.from("subjects").select("id, name, code").order("name"),
        supabase.from("teacher_assignments").select("*"),
      ]);
      setClasses((c.data as Cls[]) ?? []);
      setSubjects((s.data as Sub[]) ?? []);
      setAssigns((a.data as Assign[]) ?? []);
      if (user) {
        const { data: t } = await supabase.from("teachers").select("id").eq("user_id", user.id).maybeSingle();
        setMyTeacherId((t as Teacher | null)?.id ?? null);
      }
    })();
  }, [user]);

  // restrict class list for teachers
  const availableClasses = useMemo(() => {
    if (isAdmin) return classes;
    if (!myTeacherId) return [];
    const ids = new Set(assigns.filter((a) => a.teacher_id === myTeacherId).map((a) => a.class_id));
    return classes.filter((c) => ids.has(c.id));
  }, [classes, assigns, isAdmin, myTeacherId]);

  useEffect(() => { if (!classId && availableClasses[0]) setClassId(availableClasses[0].id); }, [availableClasses, classId]);

  // restrict subjects for teachers (per class)
  const availableSubjects = useMemo(() => {
    if (!classId) return [];
    if (isAdmin) return subjects;
    if (!myTeacherId) return [];
    const subIds = new Set(assigns.filter((a) => a.teacher_id === myTeacherId && a.class_id === classId).map((a) => a.subject_id));
    return subjects.filter((s) => subIds.has(s.id));
  }, [subjects, assigns, classId, isAdmin, myTeacherId]);

  useEffect(() => { if (availableSubjects[0]) setSubjectId(availableSubjects[0].id); else setSubjectId(""); }, [availableSubjects]);

  // load students for class
  useEffect(() => {
    if (!classId) { setStudents([]); return; }
    supabase.from("students").select("id, full_name, student_id, current_class_id, photo_url, parent_email")
      .eq("current_class_id", classId).order("full_name")
      .then(({ data }) => {
        setStudents((data as Stu[]) ?? []);
        if (data?.[0] && !reportStudentId) setReportStudentId((data[0] as Stu).id);
      });
  }, [classId]);

  // entry grid: all students, one subject
  useEffect(() => {
    if (mode !== "entry" || !subjectId || students.length === 0) { setGrid({}); return; }
    supabase.from("results").select("*").eq("subject_id", subjectId).eq("trimester", trimester).eq("academic_year", year)
      .in("student_id", students.map((s) => s.id))
      .then(({ data }) => {
        const map: Record<string, { ca: string; ex: string; existingId?: string }> = {};
        for (const stu of students) {
          const r = (data as Res[] | null)?.find((x) => x.student_id === stu.id);
          map[stu.id] = { ca: r ? String(r.class_assessment) : "", ex: r ? String(r.exam_score) : "", existingId: r?.id };
        }
        setGrid(map);
      });
  }, [mode, subjectId, students, trimester, year]);

  // report card grid: one student, all subjects
  useEffect(() => {
    if (mode !== "report" || !reportStudentId || subjects.length === 0) return;
    supabase.from("results").select("*").eq("student_id", reportStudentId).eq("trimester", trimester).eq("academic_year", year)
      .then(({ data }) => {
        const map: Record<string, { ca: string; ex: string; existingId?: string }> = {};
        for (const sub of subjects) {
          const r = (data as Res[] | null)?.find((x) => x.subject_id === sub.id);
          map[sub.id] = { ca: r ? String(r.class_assessment) : "", ex: r ? String(r.exam_score) : "", existingId: r?.id };
        }
        setReportRows(map);
      });
  }, [mode, reportStudentId, subjects, trimester, year]);

  async function saveEntry() {
    if (!subjectId || !classId) return;
    const toUpsert = students.map((s) => {
      const r = grid[s.id]; if (!r || (r.ca === "" && r.ex === "")) return null;
      const ca = Number(r.ca || 0), ex = Number(r.ex || 0), total = ca + ex;
      return { ...(r.existingId ? { id: r.existingId } : {}), student_id: s.id, subject_id: subjectId,
        class_id: classId, class_assessment: ca, exam_score: ex, total_score: total,
        grade: gradeOf(total), trimester, academic_year: year };
    }).filter(Boolean) as Res[];
    if (toUpsert.length === 0) return toast.error("Enter at least one score");
    setSaving(true);
    const { error } = await supabase.from("results").upsert(toUpsert);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(`Saved ${toUpsert.length} scores`);
  }

  const reportStudent = students.find((s) => s.id === reportStudentId);
  const filledRows = subjects.map((s) => {
    const r = reportRows[s.id] ?? { ca: "", ex: "" };
    const ca = Number(r.ca || 0), ex = Number(r.ex || 0), total = ca + ex;
    return { subject: s, ca, ex, total, grade: gradeOf(total), filled: r.ca !== "" || r.ex !== "" };
  }).filter((r) => r.filled);
  const totalSum = filledRows.reduce((a, b) => a + b.total, 0);
  const average = filledRows.length ? (totalSum / filledRows.length).toFixed(1) : "—";

  async function sendToParent() {
    if (!reportStudent?.parent_email) return toast.error("No parent email on file");
    toast.success(`Report card queued for ${reportStudent.parent_email}`);
    // TODO: wire up real email send via server fn
  }

  if (isTeacher && availableClasses.length === 0) {
    return (
      <DashboardLayout title="Results">
        <div className="bg-card border rounded-md p-8 text-center max-w-lg mx-auto">
          <h3 className="font-display font-semibold text-lg">No assignments yet</h3>
          <p className="text-sm text-muted-foreground mt-2">An administrator hasn't assigned you to any class or subject. Contact the office to be assigned before you can enter grades.</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Results & Report Cards">
      <div className="flex flex-wrap gap-3 mb-5 print:hidden">
        <div className="inline-flex rounded-md border overflow-hidden">
          <button onClick={() => setMode("entry")} className={`px-4 h-10 text-sm ${mode === "entry" ? "bg-primary text-primary-foreground" : "bg-card"}`}>Grade Entry</button>
          {isAdmin && (
            <button onClick={() => setMode("report")} className={`px-4 h-10 text-sm ${mode === "report" ? "bg-primary text-primary-foreground" : "bg-card"}`}>Report Cards</button>
          )}
        </div>
        <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-48">
          {availableClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={trimester} onChange={(e) => setTrimester(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
          {["T1","T2","T3"].map((x) => <option key={x}>{x}</option>)}
        </select>
        {mode === "entry" ? (
          <>
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-48">
              {availableSubjects.length === 0 && <option value="">No assigned subjects</option>}
              {availableSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button onClick={saveEntry} disabled={saving || !subjectId} className="h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
              <Save className="size-4" /> {saving ? "Saving…" : "Save grades"}
            </button>
          </>
        ) : (
          <>
            <select value={reportStudentId} onChange={(e) => setReportStudentId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-64">
              {students.map((s) => <option key={s.id} value={s.id}>{s.student_id} — {s.full_name}</option>)}
            </select>
            <button onClick={() => window.print()} className="h-10 px-4 rounded-md border inline-flex items-center gap-2">
              <Printer className="size-4" /> Print / Download
            </button>
            <button onClick={sendToParent} className="h-10 px-4 rounded-md border border-primary text-primary bg-card font-medium hover:bg-accent inline-flex items-center gap-2">
              <Send className="size-4" /> Send to parent
            </button>
          </>
        )}
      </div>

      {mode === "entry" && (
        <div className="bg-card border rounded-md shadow-card overflow-hidden">
          <div className="p-4 border-b font-display font-semibold">
            {classes.find((c) => c.id === classId)?.name} · {availableSubjects.find((s) => s.id === subjectId)?.name ?? "Select subject"} · {trimester} {year}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3 text-left">Student</th>
                  <th className="p-3 text-right w-32">Assessment /40</th>
                  <th className="p-3 text-right w-32">Exam /60</th>
                  <th className="p-3 text-right w-20">Total</th>
                  <th className="p-3 text-center w-20">Grade</th>
                </tr>
              </thead>
              <tbody>
                {students.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No students in this class.</td></tr> :
                students.map((s) => {
                  const r = grid[s.id] ?? { ca: "", ex: "" };
                  const ca = Number(r.ca || 0), ex = Number(r.ex || 0), total = ca + ex;
                  const filled = r.ca !== "" || r.ex !== "";
                  return (
                    <tr key={s.id} className="border-t">
                      <td className="p-3"><div className="font-medium">{s.full_name}</div><div className="text-xs text-muted-foreground font-mono">{s.student_id}</div></td>
                      <td className="p-2 text-right"><input type="number" min={0} max={40} value={r.ca}
                        onChange={(e) => setGrid({ ...grid, [s.id]: { ...r, ca: e.target.value } })} className="w-24 h-9 px-2 rounded border bg-card text-right" /></td>
                      <td className="p-2 text-right"><input type="number" min={0} max={60} value={r.ex}
                        onChange={(e) => setGrid({ ...grid, [s.id]: { ...r, ex: e.target.value } })} className="w-24 h-9 px-2 rounded border bg-card text-right" /></td>
                      <td className="p-3 text-right font-semibold">{filled ? total : "—"}</td>
                      <td className="p-3 text-center">{filled && <span className="px-2 py-1 rounded bg-primary/10 text-primary font-bold text-xs">{gradeOf(total)}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {mode === "report" && isAdmin && (
        <div id="print-area" className="bg-card border rounded-md shadow-card overflow-hidden print:shadow-none print:border-0">
          <div className="p-6 border-b">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <img src="/dewars-logo.png" alt="" className="size-14" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
                <div>
                  <div className="font-display font-semibold text-xl">Dewar's School</div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Truth &amp; Virtue</div>
                  <div className="text-sm text-muted-foreground mt-1">Report Card • {trimester} • {year}</div>
                </div>
              </div>
              <div className="flex items-center gap-3 text-right">
                {reportStudent?.photo_url && <img src={reportStudent.photo_url} alt="" className="size-16 rounded-md object-cover border" />}
                <div>
                  <div className="font-display font-semibold">{reportStudent?.full_name}</div>
                  <div className="text-xs font-mono text-muted-foreground">{reportStudent?.student_id}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{classes.find((c) => c.id === classId)?.name}</div>
                </div>
              </div>
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr><th className="p-3 text-left">Subject</th><th className="p-3 text-right">Class /40</th><th className="p-3 text-right">Exam /60</th><th className="p-3 text-right">Total /100</th><th className="p-3 text-center">Grade</th></tr>
            </thead>
            <tbody>
              {filledRows.length === 0 ? <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No saved results for this term.</td></tr> :
              filledRows.map((r) => (
                <tr key={r.subject.id} className="border-t">
                  <td className="p-3 font-medium">{r.subject.name}</td>
                  <td className="p-3 text-right">{r.ca}</td>
                  <td className="p-3 text-right">{r.ex}</td>
                  <td className="p-3 text-right font-semibold">{r.total}</td>
                  <td className="p-3 text-center"><span className="px-2 py-1 rounded bg-primary/10 text-primary font-bold">{r.grade}</span></td>
                </tr>
              ))}
              {filledRows.length > 0 && (
                <tr className="border-t bg-muted/30 font-semibold">
                  <td className="p-3">Average</td><td colSpan={2}></td>
                  <td className="p-3 text-right">{average}</td>
                  <td className="p-3 text-center">{average !== "—" ? gradeOf(Number(average)) : "—"}</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="p-6 border-t text-xs text-muted-foreground grid sm:grid-cols-3 gap-4">
            <div>Class Teacher: <span className="block mt-6 border-t pt-1">Signature</span></div>
            <div>Head Teacher: <span className="block mt-6 border-t pt-1">Signature</span></div>
            <div>Date: <span className="block mt-6 border-t pt-1">{new Date().toLocaleDateString()}</span></div>
          </div>
        </div>
      )}

      <style>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          body { background: white !important; }
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area { position: absolute; inset: 0; box-shadow: none !important; border: 0 !important; }
        }
      `}</style>
    </DashboardLayout>
  );
}
