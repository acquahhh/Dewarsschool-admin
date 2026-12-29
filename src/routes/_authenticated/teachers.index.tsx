import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { Plus, Search, Loader2, Copy, Image as ImageIcon, Trash2, KeyRound, Users as UsersIcon, X } from "lucide-react";
import { toast } from "sonner";
import { schoolEmail, SCHOOL_EMAIL_DOMAIN } from "@/lib/school-email";
import { createTeacherAccount, deleteTeacher, resetTeacherPassword } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/teachers/")({ component: Teachers });

type Teacher = {
  id: string; full_name: string; employee_id: string; email: string | null;
  phone: string | null; department: string | null; status: string; photo_url: string | null; user_id: string | null;
};
type Cls = { id: string; name: string };
type Sub = { id: string; name: string };
type Assign = { id: string; teacher_id: string; class_id: string; subject_id: string };

function Teachers() {
  const [rows, setRows] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [subjects, setSubjects] = useState<Sub[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [credentials, setCredentials] = useState<{ email: string; password: string; employee_id?: string } | null>(null);
  const [assigning, setAssigning] = useState<Teacher | null>(null);

  const load = async () => {
    setLoading(true);
    const [t, c, s, a] = await Promise.all([
      supabase.from("teachers").select("*").order("created_at", { ascending: false }),
      supabase.from("classes").select("id, name").order("name"),
      supabase.from("subjects").select("id, name").order("name"),
      supabase.from("teacher_assignments").select("*"),
    ]);
    setRows((t.data as Teacher[]) ?? []);
    setClasses(sortClasses(c.data as Cls[]));
    setSubjects((s.data as Sub[]) ?? []);
    setAssigns((a.data as Assign[]) ?? []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const filtered = rows.filter((r) =>
    [r.full_name, r.employee_id, r.email, r.department].some((v) => v?.toLowerCase().includes(q.toLowerCase()))
  );

  async function uploadPhoto(teacherId: string, file: File) {
    const path = `teachers/${teacherId}/${Date.now()}-${file.name}`;
    const { error: upErr } = await supabase.storage.from("student-photos").upload(path, file, { upsert: true });
    if (upErr) return toast.error(upErr.message);
    const { data: pub } = supabase.storage.from("student-photos").getPublicUrl(path);
    await supabase.from("teachers").update({ photo_url: pub.publicUrl }).eq("id", teacherId);
    toast.success("Photo updated");
    load();
  }

  const reset = useServerFn(resetTeacherPassword);
  const del = useServerFn(deleteTeacher);

  async function resetPwd(t: Teacher) {
    if (!confirm(`Reset login password for ${t.full_name}?`)) return;
    try {
      const res = await reset({ data: { teacher_id: t.id } });
      if (res.emailed || !res.password) {
        toast.success(`A password reset link was emailed to ${res.email}`);
      } else {
        setCredentials({ email: res.email, password: res.password });
        toast.success("Password reset");
      }
    } catch (e) { toast.error((e as Error).message); }
  }

  async function delTeacher(t: Teacher) {
    if (!confirm(`Delete teacher ${t.full_name}? This removes their login and all assignments.`)) return;
    try {
      await del({ data: { teacher_id: t.id } });
      toast.success("Teacher removed");
      load();
    } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <DashboardLayout title="Teachers & Staff">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-5">
        <div className="relative flex-1 max-w-md">
          <Search className="size-4 absolute left-3 top-3 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teachers…"
            className="w-full h-10 pl-9 pr-3 rounded-md border border-input bg-card" />
        </div>
        <button onClick={() => setOpen(true)} className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium hover:bg-[var(--primary-hover)]">
          <Plus className="size-4" /> Add Teacher
        </button>
      </div>

      <div className="bg-card border rounded-md overflow-hidden shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-3 text-left">Photo</th><th className="p-3 text-left">Employee ID</th><th className="p-3 text-left">Name</th><th className="p-3 text-left">Email (login)</th><th className="p-3 text-left">Dept</th><th className="p-3 text-left">Phone</th><th className="p-3 text-right">Assignments</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody>
              {loading ? <tr><td colSpan={8} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr> :
              filtered.length === 0 ? <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No teachers yet.</td></tr> :
              filtered.map((t) => (
                <tr key={t.id} className="border-t hover:bg-muted/30">
                  <td className="p-3">
                    <label className="cursor-pointer block">
                      {t.photo_url
                        ? <img src={t.photo_url} alt="" className="size-10 rounded-full object-cover" />
                        : <div className="size-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground"><ImageIcon className="size-4" /></div>}
                      <input type="file" accept="image/*" className="hidden"
                        onChange={(e) => e.target.files?.[0] && uploadPhoto(t.id, e.target.files[0])} />
                    </label>
                  </td>
                  <td className="p-3 font-mono text-xs">{t.employee_id}</td>
                  <td className="p-3 font-medium">{t.full_name}</td>
                  <td className="p-3">{t.email ?? "—"}</td>
                  <td className="p-3">{t.department ?? "—"}</td>
                  <td className="p-3">{t.phone ?? "—"}</td>
                  <td className="p-3 text-right">{assigns.filter((a) => a.teacher_id === t.id).length}</td>
                  <td className="p-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button onClick={() => setAssigning(t)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1"><UsersIcon className="size-3" /> Assign</button>
                      <button onClick={() => resetPwd(t)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1"><KeyRound className="size-3" /> Reset</button>
                      <button onClick={() => delTeacher(t)} className="text-xs px-2 py-1 rounded border hover:bg-destructive/10 text-destructive inline-flex items-center gap-1"><Trash2 className="size-3" /> Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {open && <NewTeacherDialog onClose={() => setOpen(false)} onCreated={(c) => { setOpen(false); setCredentials(c); load(); }} />}
      {credentials && <CredentialsDialog c={credentials} onClose={() => setCredentials(null)} />}
      {assigning && (
        <TeacherAssignDialog
          teacher={assigning} classes={classes} subjects={subjects}
          existing={assigns.filter((a) => a.teacher_id === assigning.id)}
          onClose={() => setAssigning(null)} onChanged={load}
        />
      )}
    </DashboardLayout>
  );
}

function NewTeacherDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (c: { email: string; password: string; employee_id: string }) => void }) {
  const create = useServerFn(createTeacherAccount);
  const [f, setF] = useState({ full_name: "", phone: "", department: "", qualification: "", salary: "" });
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await create({ data: {
        full_name: f.full_name,
        phone: f.phone || null, department: f.department || null,
        qualification: f.qualification || null,
        salary: f.salary ? Number(f.salary) : null,
      }});
      toast.success(`Teacher account created (${res.employee_id})`);
      if (res.needsConfirm) toast.info("The teacher must click the confirmation link sent to their email before signing in.");
      onCreated(res);
    } catch (err) { toast.error((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <Modal onClose={onClose} title="Add Teacher">
      <form onSubmit={save} className="space-y-4">
        <p className="text-xs text-muted-foreground">A login account is created automatically. You'll see the temporary password once.</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <Input label="Full name *" v={f.full_name} on={(v) => setF({ ...f, full_name: v })} required />
          <Input label="Department" v={f.department} on={(v) => setF({ ...f, department: v })} />
          <Input label="Phone" v={f.phone} on={(v) => setF({ ...f, phone: v })} />
          <Input label="Qualification" v={f.qualification} on={(v) => setF({ ...f, qualification: v })} />
          <Input label="Salary" type="number" v={f.salary} on={(v) => setF({ ...f, salary: v })} />
        </div>
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Login email: </span>
          <span className="font-medium">{schoolEmail(f.full_name) || `m.aveey@${SCHOOL_EMAIL_DOMAIN}`}</span>
          <p className="text-xs text-muted-foreground mt-0.5">Made from their name. If it is already taken, a number is added.</p>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 h-10 rounded-md border">Cancel</button>
          <button disabled={busy} className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
            {busy && <Loader2 className="size-4 animate-spin" />}{busy ? "Creating…" : "Create account"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CredentialsDialog({ c, onClose }: { c: { email: string; password: string; employee_id?: string }; onClose: () => void }) {
  function copy() {
    navigator.clipboard.writeText(`Email: ${c.email}\nPassword: ${c.password}${c.employee_id ? `\nEmployee ID: ${c.employee_id}` : ""}`);
    toast.success("Copied");
  }
  return (
    <Modal onClose={onClose} title="Login credentials">
      <p className="text-sm text-muted-foreground">Share these with the teacher. This is the only time the password is shown.</p>
      <div className="rounded-md border bg-muted/40 p-4 font-mono text-sm space-y-1 my-4">
        <div><span className="text-muted-foreground">Email:</span> {c.email}</div>
        <div><span className="text-muted-foreground">Password:</span> {c.password}</div>
        {c.employee_id && <div><span className="text-muted-foreground">Employee:</span> {c.employee_id}</div>}
      </div>
      <div className="flex justify-end gap-2">
        <button onClick={copy} className="px-4 h-10 rounded-md border inline-flex items-center gap-2"><Copy className="size-4" /> Copy</button>
        <button onClick={onClose} className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium">Done</button>
      </div>
    </Modal>
  );
}

function TeacherAssignDialog({ teacher, classes, subjects, existing, onClose, onChanged }: {
  teacher: Teacher; classes: Cls[]; subjects: Sub[]; existing: Assign[]; onClose: () => void; onChanged: () => void;
}) {
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  async function add() {
    if (!classId || !subjectId) return;
    const { error } = await supabase.from("teacher_assignments").insert({ teacher_id: teacher.id, class_id: classId, subject_id: subjectId });
    if (error) return toast.error(error.message);
    toast.success("Assigned"); onChanged();
  }
  async function remove(id: string) {
    const { error } = await supabase.from("teacher_assignments").delete().eq("id", id);
    if (error) return toast.error(error.message);
    onChanged();
  }

  return (
    <Modal onClose={onClose} title={`Assignments · ${teacher.full_name}`}>
      <div className="space-y-3">
        <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2">
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Class —</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
            <option value="">— Subject —</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button onClick={add} disabled={!classId || !subjectId} className="h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2"><Plus className="size-4" /> Add</button>
        </div>
        <div className="border rounded-md divide-y">
          {existing.length === 0 ? <div className="p-4 text-sm text-muted-foreground text-center">No assignments yet.</div> :
            existing.map((a) => (
              <div key={a.id} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <div className="font-medium">{classes.find((c) => c.id === a.class_id)?.name ?? "Unknown class"}</div>
                  <div className="text-xs text-muted-foreground">{subjects.find((s) => s.id === a.subject_id)?.name ?? "—"}</div>
                </div>
                <button onClick={() => remove(a.id)} className="size-8 rounded-md hover:bg-destructive/10 text-destructive flex items-center justify-center"><X className="size-4" /></button>
              </div>
            ))}
        </div>
      </div>
    </Modal>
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

function Input({ label, v, on, type = "text", required }: { label: string; v: string; on: (v: string) => void; type?: string; required?: boolean }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input type={type} value={v} onChange={(e) => on(e.target.value)} required={required}
        className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card" />
    </label>
  );
}
