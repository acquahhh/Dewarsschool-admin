import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { parentContactError, isMissingColumn } from "@/lib/contacts";
import { ParentContactFields } from "@/components/parent-contact-fields";
import { Plus, GraduationCap, ArrowUpCircle, Pencil, X, Upload, Award, Loader2, Users as UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { promoteStudent } from "@/lib/admin.functions";
import { useAuth, hasRole } from "@/hooks/use-auth";
import { SearchBox, matchesStudent } from "@/components/search-box";

export const Route = createFileRoute("/_authenticated/students/")({ component: StudentsList });

type Student = {
  id: string; student_id: string; full_name: string; gender: string | null;
  current_class_id: string | null; status: string; tuition_status: string;
  parent_name: string | null; parent_phone: string | null; parent_email: string | null; parent_whatsapp?: string | null;
  address: string | null; nationality: string | null; date_of_birth: string | null;
  medical_info: string | null; photo_url: string | null;
};
type ClassRow = { id: string; name: string; grade_level: string | null };

function StudentsList() {
  const { roles } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const [rows, setRows] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeClass, setActiveClass] = useState<string>("__all");
  const [editing, setEditing] = useState<Student | null>(null);
  const [actionFor, setActionFor] = useState<Student | null>(null);
  const [query, setQuery] = useState("");
  const [oldCount, setOldCount] = useState(0);
  const [bulkFor, setBulkFor] = useState<ClassRow | null>(null);

  async function load() {
    setLoading(true);
    const [s, c] = await Promise.all([
      supabase.from("students").select("*").order("full_name"),
      supabase.from("classes").select("id, name, grade_level").order("name"),
    ]);
    const all = (s.data as Student[]) ?? [];
    setRows(all.filter((x) => x.status !== "graduated"));
    setOldCount(all.filter((x) => x.status === "graduated").length);
    setClasses(sortClasses(c.data as ClassRow[]));
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function uploadPhoto(student: Student, file: File) {
    const path = `students/${student.student_id}/${Date.now()}-${file.name}`;
    const { error } = await supabase.storage.from("student-photos").upload(path, file, { upsert: true });
    if (error) return toast.error(error.message);
    const url = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
    await supabase.from("students").update({ photo_url: url }).eq("id", student.id);
    toast.success("Photo updated"); load();
  }

  const grouped = useMemo(() => {
    const map: Record<string, Student[]> = { __unassigned: [] };
    for (const c of classes) map[c.id] = [];
    for (const r of rows) {
      const key = r.current_class_id && map[r.current_class_id] ? r.current_class_id : "__unassigned";
      map[key].push(r);
    }
    return map;
  }, [rows, classes]);

  // A search looks across every class, so a student is found wherever they are.
  const visible = query.trim()
    ? rows.filter((r) => matchesStudent(query, r) || (r.parent_name ?? "").toLowerCase().includes(query.trim().toLowerCase()))
    : activeClass === "__all" ? rows : (grouped[activeClass] ?? []);

  return (
    <DashboardLayout title="Students">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <SearchBox value={query} onChange={setQuery} placeholder="Search by student name, ID or parent" className="w-full sm:w-80" />
          <div className="text-sm text-muted-foreground">
            {query.trim() ? `${visible.length} match${visible.length === 1 ? "" : "es"} across all classes` : `${rows.length} student${rows.length === 1 ? "" : "s"} · grouped by class`}
          </div>
        </div>
        {isAdmin && (
          <Link to="/old-students" className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md border bg-card text-sm font-medium hover:bg-muted">
            <Award className="size-4" /> Old students ({oldCount})
          </Link>
        )}
        <Link to="/students/new" className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-md bg-primary text-primary-foreground font-medium hover:bg-[var(--primary-hover)]">
          <Plus className="size-4" /> Admit student
        </Link>
      </div>

      {/* Class tabs */}
      <div className="flex gap-1 overflow-x-auto mb-4 border-b pb-1">
        <TabBtn active={activeClass === "__all"} onClick={() => setActiveClass("__all")} label={`All (${rows.length})`} />
        {classes.map((c) => (
          <TabBtn key={c.id} active={activeClass === c.id} onClick={() => setActiveClass(c.id)} label={`${c.name} (${grouped[c.id]?.length ?? 0})`} />
        ))}
        {grouped["__unassigned"].length > 0 && (
          <TabBtn active={activeClass === "__unassigned"} onClick={() => setActiveClass("__unassigned")} label={`Unassigned (${grouped["__unassigned"].length})`} />
        )}
      </div>

      {isAdmin && !query.trim() && activeClass !== "__all" && activeClass !== "__unassigned" && (grouped[activeClass]?.length ?? 0) > 0 && (() => {
        const cls = classes.find((c) => c.id === activeClass)!;
        const final = isFinalClass(cls, classes);
        return (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-4 py-3">
            <div className="text-sm">
              {final
                ? <><strong>{cls.name}</strong> is the final class. Students who finish become old students.</>
                : <>Moving <strong>{cls.name}</strong> up at the end of the year?</>}
            </div>
            <button onClick={() => setBulkFor(cls)} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2">
              {final ? <Award className="size-4" /> : <UsersIcon className="size-4" />} {final ? "Make old students" : "Promote whole class"}
            </button>
          </div>
        );
      })()}

      <div className="bg-card border rounded-md shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-3">Student</th>
                <th className="text-left px-4 py-3">ID</th>
                <th className="text-left px-4 py-3">Class</th>
                <th className="text-left px-4 py-3">Parent</th>
                <th className="text-left px-4 py-3">Status</th>
                <th className="text-left px-4 py-3">Tuition</th>
                <th className="text-right px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading && <tr><td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">Loading…</td></tr>}
              {!loading && visible.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-16 text-center">
                  <GraduationCap className="size-10 text-muted-foreground mx-auto mb-2" />
                  <div className="font-medium">{query.trim() ? "No student matches your search" : "No students in this class"}</div>
                  <div className="text-sm text-muted-foreground">{query.trim() ? "Check the spelling, or search by student ID." : 'Click "Admit student" to add one.'}</div>
                </td></tr>
              )}
              {visible.map((s) => {
                const cls = classes.find((c) => c.id === s.current_class_id);
                return (
                  <tr key={s.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <label className="cursor-pointer">
                          {s.photo_url
                            ? <img src={s.photo_url} alt="" className="size-9 rounded-full object-cover" />
                            : <div className="size-9 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-semibold">{s.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("")}</div>}
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadPhoto(s, e.target.files[0])} />
                        </label>
                        <div>
                          <div className="font-medium">{s.full_name}</div>
                          <div className="text-xs text-muted-foreground capitalize">{s.gender ?? "—"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{s.student_id}</td>
                    <td className="px-4 py-3">{cls?.name ?? <span className="text-muted-foreground">Unassigned</span>}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium">{s.parent_name ?? "—"}</div>
                      <div className="text-muted-foreground">{s.parent_phone ?? ""}</div>
                    </td>
                    <td className="px-4 py-3"><Pill v={s.status} kind="status" /></td>
                    <td className="px-4 py-3"><Pill v={s.tuition_status} kind="bill" /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        {isAdmin && (
                          <button onClick={() => setEditing(s)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1">
                            <Pencil className="size-3" /> Edit
                          </button>
                        )}
                        <button onClick={() => setActionFor(s)} className="text-xs px-2 py-1 rounded border hover:bg-muted inline-flex items-center gap-1">
                          <ArrowUpCircle className="size-3" /> Promote
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <EditStudentDialog student={editing} classes={classes} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {actionFor && (
        <PromoteDialog student={actionFor} classes={classes} isAdmin={isAdmin} onClose={() => setActionFor(null)} onDone={() => { setActionFor(null); load(); }} />
      )}
      {bulkFor && (
        <PromoteClassDialog
          cls={bulkFor}
          classes={classes}
          students={grouped[bulkFor.id] ?? []}
          onClose={() => setBulkFor(null)}
          onDone={() => { setBulkFor(null); load(); }}
        />
      )}
    </DashboardLayout>
  );
}

function TabBtn({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} className={`whitespace-nowrap text-xs sm:text-sm px-3 py-1.5 rounded-md ${active ? "bg-primary text-primary-foreground font-medium" : "hover:bg-muted text-muted-foreground"}`}>
      {label}
    </button>
  );
}

function Pill({ v, kind }: { v: string; kind: "status" | "bill" }) {
  const status: Record<string, string> = {
    active: "bg-success/15 text-success", suspended: "bg-warning/15 text-warning",
    transferred: "bg-muted text-muted-foreground", graduated: "bg-primary/10 text-primary",
    withdrawn: "bg-destructive/15 text-destructive",
  };
  const bill: Record<string, string> = {
    paid: "bg-success/15 text-success", partial: "bg-warning/15 text-warning",
    unpaid: "bg-destructive/15 text-destructive", overdue: "bg-destructive/20 text-destructive",
  };
  const cls = (kind === "status" ? status : bill)[v] ?? "bg-muted";
  return <span className={`px-2 py-0.5 rounded text-xs font-medium capitalize ${cls}`}>{v}</span>;
}

function EditStudentDialog({ student, classes, onClose, onSaved }: { student: Student; classes: ClassRow[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    full_name: student.full_name,
    gender: (student.gender ?? "other") as "male" | "female" | "other",
    date_of_birth: student.date_of_birth ?? "",
    nationality: student.nationality ?? "",
    address: student.address ?? "",
    current_class_id: student.current_class_id ?? "",
    parent_name: student.parent_name ?? "",
    parent_phone: student.parent_phone ?? "",
    parent_email: student.parent_email ?? "",
    parent_whatsapp: student.parent_whatsapp ?? "",
    medical_info: student.medical_info ?? "",
    status: student.status as "active" | "suspended" | "transferred" | "graduated" | "withdrawn",
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const contactErr = parentContactError(f);
    if (contactErr) return toast.error(contactErr);
    setBusy(true);
    let photo_url = student.photo_url;
    if (photo) {
      const path = `students/${student.student_id}/${Date.now()}-${photo.name}`;
      const { error: upErr } = await supabase.storage.from("student-photos").upload(path, photo, { upsert: true });
      if (upErr) { setBusy(false); return toast.error(upErr.message); }
      photo_url = supabase.storage.from("student-photos").getPublicUrl(path).data.publicUrl;
    }
    const row = {
      ...f, photo_url, date_of_birth: f.date_of_birth || null, current_class_id: f.current_class_id || null,
      parent_email: f.parent_email.trim() || null, parent_whatsapp: f.parent_whatsapp.trim() || null,
    };
    let { error } = await supabase.from("students").update(row).eq("id", student.id);
    if (isMissingColumn(error, "parent_whatsapp")) {
      const { parent_whatsapp: _wa, ...rest } = row;
      ({ error } = await supabase.from("students").update(rest).eq("id", student.id));
    }
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Student updated"); onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-center justify-center p-4 overflow-y-auto" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-md shadow-elegant w-full max-w-2xl p-6 my-8">
        <div className="flex justify-between mb-4">
          <h2 className="font-display font-semibold text-xl">Edit Student</h2>
          <button onClick={onClose} className="size-8 rounded-md hover:bg-muted flex items-center justify-center"><X className="size-4" /></button>
        </div>

        <div className="flex items-center gap-3 mb-5">
          <label className="cursor-pointer">
            {photo
              ? <img src={URL.createObjectURL(photo)} alt="" className="size-16 rounded-full object-cover border" />
              : student.photo_url
                ? <img src={student.photo_url} alt="" className="size-16 rounded-full object-cover border" />
                : <div className="size-16 rounded-full bg-muted border flex items-center justify-center"><Upload className="size-5 text-muted-foreground" /></div>}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          <div className="text-sm">
            <div className="font-medium">{student.full_name}</div>
            <div className="text-xs font-mono text-muted-foreground">{student.student_id} · click photo to change</div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Full name"><input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
          <Field label="Class">
            <select value={f.current_class_id} onChange={(e) => setF({ ...f, current_class_id: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
              <option value="">— Unassigned —</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Gender">
            <select value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as "male" | "female" | "other" })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
              <option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
            </select>
          </Field>
          <Field label="Date of birth"><input type="date" value={f.date_of_birth} onChange={(e) => setF({ ...f, date_of_birth: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
          <Field label="Nationality"><input value={f.nationality} onChange={(e) => setF({ ...f, nationality: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
          <Field label="Status">
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as typeof f.status })} className="w-full h-10 px-3 rounded-md border border-input bg-card">
              {["active","suspended","transferred","graduated","withdrawn"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-2 border-t pt-4 mt-1">
            <ParentContactFields
              value={f}
              onChange={(v) => setF({ ...f, ...v })}
              fieldClass="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card"
              labelClass="text-xs font-medium text-muted-foreground"
            />
          </div>
          <Field label="Address"><input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} className="w-full h-10 px-3 rounded-md border border-input bg-card" /></Field>
          <div className="sm:col-span-2">
            <Field label="Medical info"><textarea rows={2} value={f.medical_info} onChange={(e) => setF({ ...f, medical_info: e.target.value })} className="w-full p-2 rounded-md border border-input bg-card" /></Field>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button onClick={onClose} className="px-4 h-10 rounded-md border">Cancel</button>
          <button onClick={save} disabled={busy} className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium">{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}

/** The last class in school order (JHS 3) is the end of a student's time at the school. */
function isFinalClass(cls: ClassRow | undefined, classes: ClassRow[]) {
  if (!cls) return false;
  if (/\b(jhs|form)\s*3\b/i.test(cls.name)) return true;
  return classes.length > 0 && classes[classes.length - 1].id === cls.id;
}
function nextClass(cls: ClassRow | undefined, classes: ClassRow[]) {
  const i = classes.findIndex((c) => c.id === cls?.id);
  return i >= 0 ? classes[i + 1] : undefined;
}

type Action = "promote" | "repeat" | "transfer" | "old_student";

function PromoteDialog({ student, classes, isAdmin, onClose, onDone }: { student: Student; classes: ClassRow[]; isAdmin: boolean; onClose: () => void; onDone: () => void }) {
  const promote = useServerFn(promoteStudent);
  const current = classes.find((c) => c.id === student.current_class_id);
  const final = isFinalClass(current, classes);
  const [action, setAction] = useState<Action>(final && isAdmin ? "old_student" : "promote");
  const [target, setTarget] = useState(nextClass(current, classes)?.id ?? student.current_class_id ?? "");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const actions: Action[] = final && isAdmin ? ["old_student", "repeat", "transfer"] : ["promote", "repeat", "transfer"];
  const label = (a: Action) => ({ promote: "Promote", repeat: "Repeat", transfer: "Transfer", old_student: "Make old student" })[a];

  async function submit() {
    setBusy(true);
    try {
      if (action === "old_student") {
        const { error } = await supabase.rpc("make_old_students", { _student_ids: [student.id], _year: year, _note: note || null });
        if (error) throw new Error(error.message);
        toast.success(`${student.full_name} is now one of the ${year} old students`);
      } else {
        const target_id = action === "repeat" ? student.current_class_id : target;
        await promote({ data: { student_id: student.id, new_class_id: target_id, action, note } });
        toast.success(action === "repeat" ? "Student kept in current class" : "Student moved");
      }
      onDone();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-md shadow-elegant w-full max-w-md p-6 space-y-4">
        <h2 className="font-display font-semibold text-xl">{final ? "Finish, repeat or transfer" : "Promote / Repeat"}</h2>
        <div className="text-sm">{student.full_name} <span className="text-muted-foreground font-mono text-xs">({student.student_id})</span>{current && <span className="text-muted-foreground"> · {current.name}</span>}</div>

        <div>
          <label className="text-sm font-medium">Action</label>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {actions.map((a) => (
              <button key={a} onClick={() => setAction(a)} className={`h-9 rounded-md border text-sm ${action === a ? "bg-primary text-primary-foreground border-primary" : ""}`}>{label(a)}</button>
            ))}
          </div>
        </div>

        {action === "old_student" ? (
          <div className="space-y-2">
            <p className="text-[13px] text-muted-foreground">
              {current?.name ?? "This class"} is the last class. {student.full_name.split(" ")[0]} leaves the class lists and goes into the old students folder for the year below. All records are kept, and you can undo this from Old students.
            </p>
            <label className="block text-sm font-medium">Year they finished
              <input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card" />
            </label>
          </div>
        ) : action !== "repeat" && (
          <div>
            <label className="text-sm font-medium">Target class</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card">
              <option value="">— Select —</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}

        <div>
          <label className="text-sm font-medium">Note (optional)</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="mt-1 w-full p-2 rounded-md border border-input bg-card text-sm" />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className="px-4 h-10 rounded-md border">Cancel</button>
          <button
            onClick={submit}
            disabled={busy || (action === "old_student" ? !/^\d{4}$/.test(year) : action !== "repeat" && !target)}
            className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium disabled:opacity-50"
          >
            {busy ? "Saving…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** End of year: move every chosen student in a class up, or make the final class old students. */
function PromoteClassDialog({ cls, classes, students, onClose, onDone }: {
  cls: ClassRow; classes: ClassRow[]; students: Student[]; onClose: () => void; onDone: () => void;
}) {
  const promote = useServerFn(promoteStudent);
  const final = isFinalClass(cls, classes);
  const [target, setTarget] = useState(nextClass(cls, classes)?.id ?? "");
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [picked, setPicked] = useState<Set<string>>(new Set(students.map((s) => s.id)));
  const [busy, setBusy] = useState(false);
  const targetName = classes.find((c) => c.id === target)?.name;

  async function submit() {
    const ids = students.filter((s) => picked.has(s.id)).map((s) => s.id);
    if (ids.length === 0) return toast.error("Choose at least one student.");
    if (!final && !target) return toast.error("Choose the class they move up to.");
    const what = final ? `make ${ids.length} student(s) ${year} old students` : `move ${ids.length} student(s) from ${cls.name} to ${targetName}`;
    if (!confirm(`This will ${what}. Students left unticked stay in ${cls.name}. Continue?`)) return;
    setBusy(true);
    try {
      if (final) {
        const { data, error } = await supabase.rpc("make_old_students", { _student_ids: ids, _year: year, _note: `Completed ${cls.name}` });
        if (error) throw new Error(error.message);
        toast.success(`${data ?? ids.length} student(s) are now ${year} old students`);
      } else {
        let done = 0;
        const failed: string[] = [];
        for (let k = 0; k < ids.length; k += 8) {
          const batch = ids.slice(k, k + 8);
          const res = await Promise.allSettled(batch.map((id) => promote({ data: { student_id: id, new_class_id: target, action: "promote", note: `End of year: ${cls.name} to ${targetName}` } })));
          res.forEach((r, i) => (r.status === "fulfilled" ? done++ : failed.push(students.find((s) => s.id === batch[i])?.full_name ?? "")));
        }
        toast.success(`Moved ${done} student(s) to ${targetName}`);
        if (failed.length) toast.error(`Not moved: ${failed.join(", ")}`);
      }
      onDone();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0e26]/55 flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-md shadow-elegant w-full max-w-lg p-6 space-y-4 max-h-[90vh] flex flex-col">
        <h2 className="font-display font-semibold text-xl">{final ? `Make ${cls.name} old students` : `Promote ${cls.name}`}</h2>
        {final ? (
          <div className="space-y-2">
            <p className="text-[13px] text-muted-foreground">
              Ticked students finish at the school and go into the old students folder for the year below. Untick anyone repeating {cls.name}.
            </p>
            <label className="block text-sm font-medium">Year they finished
              <input value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card" />
            </label>
          </div>
        ) : (
          <label className="block text-sm font-medium">Move up to
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-card">
              <option value="">— Select —</option>
              {classes.filter((c) => c.id !== cls.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <span className="block mt-1 text-[12px] font-normal text-muted-foreground">Untick anyone repeating {cls.name}; they stay where they are.</span>
          </label>
        )}
        <div className="flex items-center justify-between text-[13px]">
          <span>{picked.size} of {students.length} ticked</span>
          <button onClick={() => setPicked(picked.size === students.length ? new Set() : new Set(students.map((s) => s.id)))} className="text-primary hover:underline">
            {picked.size === students.length ? "Untick all" : "Tick all"}
          </button>
        </div>
        <ul className="border rounded-md divide-y overflow-y-auto min-h-0 flex-1">
          {students.map((s) => (
            <li key={s.id}>
              <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40">
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={() => { const n = new Set(picked); if (n.has(s.id)) n.delete(s.id); else n.add(s.id); setPicked(n); }}
                  className="size-4 accent-primary"
                />
                <span className="flex-1">{s.full_name}</span>
                <span className="text-[11px] text-muted-foreground font-mono">{s.student_id}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="px-4 h-10 rounded-md border">Cancel</button>
          <button onClick={submit} disabled={busy || picked.size === 0} className="px-4 h-10 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2 disabled:opacity-50">
            {busy && <Loader2 className="size-4 animate-spin" />} {final ? "Make old students" : `Promote ${picked.size}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-sm font-medium">{label}</span><div className="mt-1">{children}</div></label>;
}
