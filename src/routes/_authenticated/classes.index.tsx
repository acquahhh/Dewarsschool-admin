import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { Plus, Loader2, Pencil, Trash2, Users as UsersIcon, X, ChevronDown, ChevronRight } from "lucide-react";
import { SearchBox, matchesStudent } from "@/components/search-box";
import { toast } from "sonner";
import { useAuth, hasRole } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/classes/")({ component: Classes });

type Cls = { id: string; name: string; grade_level: string | null; homeroom_teacher_id: string | null; is_active: boolean };
type T = { id: string; full_name: string };
type Sub = { id: string; name: string; code: string | null };
type Assign = { id: string; teacher_id: string; class_id: string; subject_id: string };
type Stu = { id: string; full_name: string; student_id: string; current_class_id: string | null; status: string };

function Classes() {
  const { roles } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const [rows, setRows] = useState<Cls[]>([]);
  const [teachers, setTeachers] = useState<T[]>([]);
  const [subjects, setSubjects] = useState<Sub[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [studentCounts, setStudentCounts] = useState<Record<string, number>>({});
  const [students, setStudents] = useState<Stu[]>([]);
  const [query, setQuery] = useState("");
  const [openClass, setOpenClass] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Cls | null>(null);
  const [assigning, setAssigning] = useState<Cls | null>(null);
  const [tab, setTab] = useState<"classes" | "subjects">("classes");

  const load = async () => {
    setLoading(true);
    const [c, t, sub, a, st] = await Promise.all([
      supabase.from("classes").select("*").order("name"),
      supabase.from("teachers").select("id, full_name").order("full_name"),
      supabase.from("subjects").select("*").order("name"),
      supabase.from("teacher_assignments").select("*"),
      supabase.from("students").select("id, full_name, student_id, current_class_id, status").order("full_name"),
    ]);
    setRows(sortClasses(c.data as Cls[]));
    setTeachers((t.data as T[]) ?? []);
    setSubjects((sub.data as Sub[]) ?? []);
    setAssigns((a.data as Assign[]) ?? []);
    const counts: Record<string, number> = {};
    setStudents((st.data as Stu[]) ?? []);
    for (const s of (st.data as Stu[]) ?? []) {
      if (s.current_class_id) counts[s.current_class_id] = (counts[s.current_class_id] ?? 0) + 1;
    }
    setStudentCounts(counts);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  return (
    <DashboardLayout title="Classes & Subjects">
      <div className="flex gap-2 mb-4 border-b">
        {(["classes", "subjects"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium border-b-2 capitalize ${tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === "classes" && (
        <div className="space-y-5">
          {isAdmin && <NewClassCard onSaved={load} />}
          <div className="space-y-2">
            <SearchBox value={query} onChange={setQuery} placeholder="Find a student's class by name or ID" className="max-w-md" />
            {query.trim() && (() => {
              const found = students.filter((x) => matchesStudent(query, x)).slice(0, 30);
              return (
                <div className="bg-card border rounded-md divide-y max-w-2xl">
                  {found.length === 0 ? (
                    <div className="p-3 text-sm text-muted-foreground">No student matches “{query}”.</div>
                  ) : found.map((x) => {
                    const cls = rows.find((c) => c.id === x.current_class_id);
                    return (
                      <button key={x.id} onClick={() => { if (cls) { setOpenClass(cls.id); setQuery(""); } }}
                        className="w-full p-3 flex items-center justify-between gap-3 text-left hover:bg-muted/40">
                        <span><span className="font-medium">{x.full_name}</span> <span className="text-xs font-mono text-muted-foreground">{x.student_id}</span></span>
                        <span className="text-sm">{cls ? <span className="text-primary">{cls.name} →</span> : <span className="text-muted-foreground">No class</span>}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
          <div className="bg-card border rounded-md shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="p-3 text-left">Name</th>
                    <th className="p-3 text-left">Grade</th>
                    <th className="p-3 text-left">Homeroom</th>
                    <th className="p-3 text-right">Students</th>
                    <th className="p-3 text-right">Subject teachers</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? <tr><td colSpan={6} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr> :
                  rows.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No classes yet.</td></tr> :
                  rows.map((c) => (
                    <Fragment key={c.id}>
                    <tr className="border-t hover:bg-muted/30">
                      <td className="p-3 font-medium">
                        <button onClick={() => setOpenClass(openClass === c.id ? null : c.id)} className="inline-flex items-center gap-1.5 hover:text-primary" aria-expanded={openClass === c.id}>
                          {openClass === c.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {c.name}
                        </button>
                      </td>
                      <td className="p-3">{c.grade_level ?? "—"}</td>
                      <td className="p-3">{teachers.find((t) => t.id === c.homeroom_teacher_id)?.full_name ?? "—"}</td>
                      <td className="p-3 text-right">{studentCounts[c.id] ?? 0}</td>
                      <td className="p-3 text-right">{assigns.filter((a) => a.class_id === c.id).length}</td>
                      <td className="p-3 text-right">
                        {isAdmin && (
                          <div className="inline-flex gap-2">
                            <button onClick={() => setAssigning(c)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1">
                              <UsersIcon className="size-3" /> Assign
                            </button>
                            <button onClick={() => setEditing(c)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1">
                              <Pencil className="size-3" /> Edit
                            </button>
                            <button onClick={async () => {
                              if (!confirm(`Delete class "${c.name}"? Students in this class will be unassigned.`)) return;
                              const { error } = await supabase.from("classes").delete().eq("id", c.id);
                              if (error) return toast.error(error.message);
                              toast.success("Class deleted"); load();
                            }} className="text-xs px-2 py-1 rounded border hover:bg-destructive/10 text-destructive inline-flex items-center gap-1">
                              <Trash2 className="size-3" /> Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {openClass === c.id && (
                      <tr className="bg-muted/20">
                        <td colSpan={6} className="px-3 pb-3">
                          {(() => {
                            const list = students.filter((x) => x.current_class_id === c.id);
                            return list.length === 0 ? (
                              <div className="p-3 text-sm text-muted-foreground">No students in {c.name} yet.</div>
                            ) : (
                              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 bg-card border rounded p-3 text-[13px]">
                                {list.map((x) => (
                                  <div key={x.id} className="py-1 flex justify-between gap-2 border-b last:border-b-0">
                                    <span>{x.full_name}</span>
                                    <span className="font-mono text-[11px] text-muted-foreground">{x.student_id}</span>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "subjects" && (
        <SubjectsPanel subjects={subjects} isAdmin={isAdmin} onChange={load} />
      )}

      {editing && (
        <EditClassDialog cls={editing} teachers={teachers} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {assigning && (
        <AssignDialog cls={assigning} teachers={teachers} subjects={subjects}
          existing={assigns.filter((a) => a.class_id === assigning.id)}
          onClose={() => setAssigning(null)} onSaved={() => { setAssigning(null); load(); }} />
      )}
    </DashboardLayout>
  );
}

function NewClassCard({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from("classes").insert({ name, grade_level: grade || null });
    if (error) return toast.error(error.message);
    setName(""); setGrade("");
    toast.success("Class added"); onSaved();
  }
  return (
    <form onSubmit={add} className="bg-card border rounded-md p-4 shadow-card flex flex-col sm:flex-row gap-3">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Class name (e.g. Primary 4)" required className="flex-1 h-10 px-3 rounded-md border border-input bg-card" />
      <input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="Grade level" className="h-10 px-3 rounded-md border border-input bg-card sm:w-48" />
      <button className="h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2"><Plus className="size-4" /> Add class</button>
    </form>
  );
}

function EditClassDialog({ cls, teachers, onClose, onSaved }: { cls: Cls; teachers: T[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: cls.name, grade_level: cls.grade_level ?? "", homeroom_teacher_id: cls.homeroom_teacher_id ?? "" });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase.from("classes").update({
      name: f.name, grade_level: f.grade_level || null, homeroom_teacher_id: f.homeroom_teacher_id || null,
    }).eq("id", cls.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Class updated"); onSaved();
  }
  return (
    <Modal onClose={onClose} title="Edit class">
      <div className="space-y-3">
        <Field label="Name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
        <Field label="Grade level"><input value={f.grade_level} onChange={(e) => setF({ ...f, grade_level: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
        <Field label="Homeroom teacher">
          <select value={f.homeroom_teacher_id} onChange={(e) => setF({ ...f, homeroom_teacher_id: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— None —</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex justify-end gap-2 pt-4">
        <button onClick={onClose} className="px-4 h-10 rounded-md border">Cancel</button>
        <button onClick={save} disabled={busy} className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium">{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}

function AssignDialog({ cls, teachers, subjects, existing, onClose, onSaved }: {
  cls: Cls; teachers: T[]; subjects: Sub[]; existing: Assign[]; onClose: () => void; onSaved: () => void;
}) {
  const [teacherId, setTeacherId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    if (!teacherId || !subjectId) return;
    setBusy(true);
    const { error } = await supabase.from("teacher_assignments").insert({ class_id: cls.id, teacher_id: teacherId, subject_id: subjectId });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Assigned"); onSaved();
  }
  async function remove(id: string) {
    const { error } = await supabase.from("teacher_assignments").delete().eq("id", id);
    if (error) return toast.error(error.message);
    onSaved();
  }

  return (
    <Modal onClose={onClose} title={`Assign teachers · ${cls.name}`}>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2">
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Teacher —</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Subject —</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button onClick={add} disabled={busy || !teacherId || !subjectId} className="h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
            <Plus className="size-4" /> Add
          </button>
        </div>

        <div className="border rounded-md divide-y">
          {existing.length === 0 ? <div className="p-4 text-sm text-muted-foreground text-center">No teachers assigned yet.</div> :
            existing.map((a) => (
              <div key={a.id} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <div className="font-medium">{teachers.find((t) => t.id === a.teacher_id)?.full_name ?? "Unknown"}</div>
                  <div className="text-xs text-muted-foreground">{subjects.find((s) => s.id === a.subject_id)?.name ?? "—"}</div>
                </div>
                <button onClick={() => remove(a.id)} className="size-8 rounded-md hover:bg-destructive/10 text-destructive flex items-center justify-center">
                  <X className="size-4" />
                </button>
              </div>
            ))
          }
        </div>
      </div>
    </Modal>
  );
}

function SubjectsPanel({ subjects, isAdmin, onChange }: { subjects: Sub[]; isAdmin: boolean; onChange: () => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from("subjects").insert({ name, code: code || null });
    if (error) return toast.error(error.message);
    setName(""); setCode(""); onChange();
  }
  async function rename(s: Sub) {
    const newName = prompt("New subject name", s.name);
    if (!newName || newName === s.name) return;
    const { error } = await supabase.from("subjects").update({ name: newName }).eq("id", s.id);
    if (error) return toast.error(error.message);
    onChange();
  }
  async function del(s: Sub) {
    if (!confirm(`Delete subject "${s.name}"? All assignments and saved grades for this subject will be lost.`)) return;
    const { error } = await supabase.from("subjects").delete().eq("id", s.id);
    if (error) return toast.error(error.message);
    onChange();
  }

  return (
    <div className="space-y-4">
      {isAdmin && (
        <form onSubmit={add} className="bg-card border rounded-md p-4 shadow-card flex flex-col sm:flex-row gap-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Subject name" required className="flex-1 h-10 px-3 rounded-md border border-input bg-card" />
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" className="h-10 px-3 rounded-md border border-input bg-card sm:w-32" />
          <button className="h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2"><Plus className="size-4" /> Add</button>
        </form>
      )}
      <div className="bg-card border rounded-md shadow-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase text-muted-foreground"><tr><th className="p-3 text-left">Subject</th><th className="p-3 text-left">Code</th><th className="p-3 text-right">Actions</th></tr></thead>
          <tbody>
            {subjects.length === 0 ? <tr><td colSpan={3} className="p-8 text-center text-muted-foreground">No subjects.</td></tr> :
            subjects.map((s) => (
              <tr key={s.id} className="border-t">
                <td className="p-3 font-medium">{s.name}</td>
                <td className="p-3 text-muted-foreground">{s.code ?? "—"}</td>
                <td className="p-3 text-right">
                  {isAdmin && (
                    <div className="inline-flex gap-2">
                      <button onClick={() => rename(s)} className="text-xs px-2 py-1 rounded border hover:bg-muted"><Pencil className="size-3 inline" /> Rename</button>
                      <button onClick={() => del(s)} className="text-xs px-2 py-1 rounded border hover:bg-destructive/10 text-destructive"><Trash2 className="size-3 inline" /> Delete</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Modal({ children, onClose, title }: { children: React.ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-md shadow-elegant w-full max-w-lg p-6">
        <div className="flex items-center justify-between mb-4"><h2 className="font-display font-semibold text-lg">{title}</h2><button onClick={onClose} className="size-8 rounded-md hover:bg-muted flex items-center justify-center"><X className="size-4" /></button></div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-sm font-medium">{label}</span><div className="mt-1">{children}</div></label>;
}
