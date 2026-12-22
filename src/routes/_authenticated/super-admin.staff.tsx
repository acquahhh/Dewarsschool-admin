import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FileText, Loader2, Pencil, Phone, TrendingUp, X } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { SearchBox } from "@/components/search-box";
import { hasRole, useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { CONTRACT_TYPES, LETTER_KINDS, cedi, longDate } from "@/lib/hr-letters";

export const Route = createFileRoute("/_authenticated/super-admin/staff")({ component: StaffRecordsPage });

type Staff = {
  id: string; employee_id: string; full_name: string; email: string | null; phone: string | null; gender: string | null;
  employment_date: string | null; qualification: string | null; department: string | null; salary: number | null; status: string;
  position: string | null; address: string | null; emergency_contact_name: string | null; emergency_contact_phone: string | null;
  emergency_contact_relation: string | null; contract_type: string | null; contract_start: string | null; contract_end: string | null;
  left_on: string | null; user_id: string | null;
};
type Change = { id: string; teacher_id: string; old_salary: number | null; new_salary: number | null; effective_date: string; reason: string | null };
type Assign = { teacher_id: string; class_id: string; subject_id: string };
type LetterRow = { id: string; teacher_id: string | null; letter_type: string; subject: string | null; letter_date: string | null; created_at: string };

/** Years and months between two dates, e.g. "3 yrs 4 mos". */
function tenure(from: string | null, to?: string | null) {
  if (!from) return "—";
  const a = new Date(`${from.slice(0, 10)}T12:00:00`);
  const b = to ? new Date(`${to.slice(0, 10)}T12:00:00`) : new Date();
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months -= 1;
  if (months < 0) return "Not started";
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0 && m === 0) return "Under a month";
  return [y ? `${y} yr${y === 1 ? "" : "s"}` : "", m ? `${m} mo${m === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
}

function StaffRecordsPage() {
  const { roles, rolesLoaded } = useAuth();
  if (rolesLoaded && !hasRole(roles, "super_admin")) {
    return (
      <DashboardLayout title="Staff records" description="This page is for the super administrator.">
        <div className="bg-card border rounded-md p-8 text-center">
          <p className="text-[15px]">Only the super administrator can see salaries and staff contracts.</p>
          <Link to="/dashboard" className="mt-4 inline-flex h-10 px-4 items-center rounded-md border text-sm font-medium hover:bg-muted">Back to dashboard</Link>
        </div>
      </DashboardLayout>
    );
  }
  return <StaffRecords />;
}

function StaffRecords() {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [subjects, setSubjects] = useState<{ id: string; name: string }[]>([]);
  const [letters, setLetters] = useState<LetterRow[]>([]);
  const [schemaReady, setSchemaReady] = useState(true);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("current");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [raising, setRaising] = useState<Staff | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    (async () => {
      const [t, sc, a, c, s, l] = await Promise.all([
        supabase.from("teachers").select("*").order("full_name"),
        supabase.from("salary_changes").select("id, teacher_id, old_salary, new_salary, effective_date, reason").order("effective_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("teacher_assignments").select("teacher_id, class_id, subject_id"),
        supabase.from("classes").select("id, name"),
        supabase.from("subjects").select("id, name"),
        supabase.from("letters").select("id, teacher_id, letter_type, subject, letter_date, created_at").not("teacher_id", "is", null).order("created_at", { ascending: false }),
      ]);
      setSchemaReady(!sc.error);
      setStaff((t.data as unknown as Staff[]) ?? []);
      setChanges((sc.data as Change[]) ?? []);
      setAssigns((a.data as Assign[]) ?? []);
      setClasses(sortClasses(c.data as { id: string; name: string }[]));
      setSubjects((s.data as { id: string; name: string }[]) ?? []);
      setLetters((l.data as unknown as LetterRow[]) ?? []);
    })();
  }, [reload]);

  const className = (id: string) => classes.find((c) => c.id === id)?.name ?? "—";
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? "—";
  const classOrder = (id: string) => classes.findIndex((c) => c.id === id);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (staff ?? []).filter((t) => {
      if (status === "current" && t.status === "terminated") return false;
      if (status !== "current" && status !== "all" && t.status !== status) return false;
      const hay = `${t.full_name} ${t.employee_id} ${t.position ?? ""} ${t.department ?? ""} ${t.phone ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [staff, q, status]);

  const payroll = (staff ?? []).filter((t) => t.status === "active").reduce((a, t) => a + Number(t.salary ?? 0), 0);
  const active = (staff ?? []).filter((t) => t.status === "active").length;

  return (
    <DashboardLayout
      title="Staff records"
      description="Every member of staff: when they joined, how long they've been here, their pay and pay rises, contacts, contract and what they teach."
      actions={<Link to="/hr-letters" className="h-10 px-4 rounded-md border inline-flex items-center gap-2 text-sm font-medium hover:bg-muted"><FileText className="size-4" /> Write a letter</Link>}
    >
      {!schemaReady && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px]">
          <strong>The database needs a one-time update</strong> to keep salary history and contracts:{" "}
          <code>supabase/migrations/20261223090000_staff_hr.sql</code>.
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-3 mb-5">
        <Stat label="Active staff" value={String(active)} />
        <Stat label="Monthly payroll (active)" value={cedi(payroll)} />
        <Stat label="Pay changes recorded" value={String(changes.filter((c) => c.old_salary != null).length)} />
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <SearchBox value={q} onChange={setQ} placeholder="Search by name, staff ID, position or phone" className="flex-1 min-w-[240px]" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card text-sm" aria-label="Status">
          <option value="current">Current staff</option>
          <option value="active">Active</option>
          <option value="on_leave">On leave</option>
          <option value="suspended">Suspended</option>
          <option value="terminated">Left the school</option>
          <option value="all">Everyone</option>
        </select>
      </div>

      <div className="bg-card border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[980px]">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="p-3 w-8" />
              <th className="p-3 text-left">Staff</th>
              <th className="p-3 text-left">Employed</th>
              <th className="p-3 text-left">With us</th>
              <th className="p-3 text-left">Salary</th>
              <th className="p-3 text-left">Contact</th>
              <th className="p-3 text-left">Contract</th>
              <th className="p-3 text-left">Teaches</th>
            </tr>
          </thead>
          <tbody>
            {staff === null ? (
              <tr><td colSpan={8} className="p-10 text-center"><Loader2 className="size-5 animate-spin inline text-muted-foreground" /></td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={8} className="p-10 text-center text-muted-foreground">No staff match.</td></tr>
            ) : shown.map((t) => {
              const mine = changes.filter((c) => c.teacher_id === t.id);
              const lastRaise = mine.find((c) => c.old_salary != null && c.new_salary != null);
              const teach = assigns.filter((a) => a.teacher_id === t.id).sort((a, b) => classOrder(a.class_id) - classOrder(b.class_id));
              const subjectsTaught = [...new Set(teach.map((a) => subjectName(a.subject_id)))];
              const classesTaught = [...new Set(teach.map((a) => className(a.class_id)))];
              const isOpen = open === t.id;
              return (
                <Fragment key={t.id}>
                  <tr className={`border-t align-top hover:bg-muted/20 cursor-pointer ${isOpen ? "bg-muted/20" : ""}`} onClick={() => setOpen(isOpen ? null : t.id)}>
                    <td className="p-3 text-muted-foreground">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</td>
                    <td className="p-3">
                      <div className="font-medium">{t.full_name}</div>
                      <div className="text-[12px] text-muted-foreground">{t.employee_id} · {t.position || "Teacher"}</div>
                      {t.status !== "active" && <StatusTag s={t.status} />}
                    </td>
                    <td className="p-3 whitespace-nowrap">{t.employment_date ? longDate(t.employment_date) : <span className="text-muted-foreground">Not set</span>}</td>
                    <td className="p-3 whitespace-nowrap">{tenure(t.employment_date, t.status === "terminated" ? t.left_on : null)}</td>
                    <td className="p-3">
                      <div className="font-medium tabular-nums">{t.salary != null ? cedi(t.salary) : <span className="text-muted-foreground font-normal">Not set</span>}</div>
                      {lastRaise && (
                        <div className="text-[12px] text-muted-foreground">
                          {Number(lastRaise.new_salary) >= Number(lastRaise.old_salary) ? "Increased" : "Reduced"} from {cedi(lastRaise.old_salary)} to {cedi(lastRaise.new_salary)}
                          <br />on {longDate(lastRaise.effective_date)}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-[13px]">
                      <div>{t.phone ?? "—"}</div>
                      <div className="text-[12px] text-muted-foreground truncate max-w-[180px]">{t.email ?? ""}</div>
                      {t.emergency_contact_name || t.emergency_contact_phone ? (
                        <div className="text-[12px] mt-1"><span className="text-muted-foreground">Emergency:</span> {t.emergency_contact_name}{t.emergency_contact_relation ? ` (${t.emergency_contact_relation})` : ""} {t.emergency_contact_phone}</div>
                      ) : <div className="text-[12px] text-warning mt-1">No emergency contact</div>}
                    </td>
                    <td className="p-3 text-[13px]">
                      <div>{t.contract_type ?? <span className="text-muted-foreground">Not set</span>}</div>
                      {t.contract_end && <div className={`text-[12px] ${t.contract_end < new Date().toISOString().slice(0, 10) ? "text-destructive" : "text-muted-foreground"}`}>Ends {longDate(t.contract_end)}</div>}
                    </td>
                    <td className="p-3 text-[13px] max-w-[220px]">
                      {teach.length ? (
                        <>
                          <div>{subjectsTaught.join(", ")}</div>
                          <div className="text-[12px] text-muted-foreground">{classesTaught.join(", ")}</div>
                        </>
                      ) : <span className="text-muted-foreground">Nothing assigned</span>}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-muted/10">
                      <td />
                      <td colSpan={7} className="p-4">
                        <Detail
                          t={t}
                          history={mine}
                          teach={teach.map((a) => ({ cls: className(a.class_id), sub: subjectName(a.subject_id) }))}
                          letters={letters.filter((l) => l.teacher_id === t.id)}
                          onEdit={() => setEditing(t)}
                          onRaise={() => setRaising(t)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && <EditStaff t={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setReload((n) => n + 1); }} />}
      {raising && <SalaryDialog t={raising} onClose={() => setRaising(null)} onSaved={() => { setRaising(null); setReload((n) => n + 1); }} />}
    </DashboardLayout>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card border rounded-md p-4">
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="text-[22px] font-display font-semibold tabular-nums mt-0.5">{value}</div>
    </div>
  );
}

function StatusTag({ s }: { s: string }) {
  const label = { terminated: "Left", suspended: "Suspended", on_leave: "On leave" }[s] ?? s;
  const tone = s === "terminated" ? "bg-destructive/10 text-destructive" : "bg-warning/15 text-warning-foreground";
  return <span className={`mt-1 inline-block text-[11px] px-1.5 py-0.5 rounded ${tone}`}>{label}</span>;
}

function Detail({ t, history, teach, letters, onEdit, onRaise }: {
  t: Staff; history: Change[]; teach: { cls: string; sub: string }[]; letters: LetterRow[]; onEdit: () => void; onRaise: () => void;
}) {
  const byClass = teach.reduce((m, x) => m.set(x.cls, [...(m.get(x.cls) ?? []), x.sub]), new Map<string, string[]>());
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      <section className="bg-card border rounded-md p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-semibold">Salary history</h4>
          <button onClick={onRaise} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[13px] inline-flex items-center gap-1.5"><TrendingUp className="size-3.5" /> Change salary</button>
        </div>
        {history.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No salary recorded yet.</p>
        ) : (
          <ol className="space-y-2.5 text-[13px]">
            {history.map((c) => (
              <li key={c.id} className="border-l-2 border-primary/40 pl-3">
                {c.old_salary == null ? (
                  <div>Started on <strong>{cedi(c.new_salary)}</strong></div>
                ) : (
                  <div>
                    Salary {Number(c.new_salary) >= Number(c.old_salary) ? "increased" : "reduced"} from <strong>{cedi(c.old_salary)}</strong> to <strong>{cedi(c.new_salary)}</strong>
                  </div>
                )}
                <div className="text-[12px] text-muted-foreground">{longDate(c.effective_date)}{c.reason ? ` · ${c.reason}` : ""}</div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="bg-card border rounded-md p-4 space-y-2 text-[13px]">
        <div className="flex items-center justify-between">
          <h4 className="font-semibold text-sm">Details and contract</h4>
          <button onClick={onEdit} className="h-8 px-3 rounded-md border text-[13px] inline-flex items-center gap-1.5 hover:bg-muted"><Pencil className="size-3.5" /> Edit</button>
        </div>
        <Row k="Position" v={t.position || "Teacher"} />
        <Row k="Department" v={t.department} />
        <Row k="Qualification" v={t.qualification} />
        <Row k="Phone" v={t.phone} />
        <Row k="Email" v={t.email} />
        <Row k="Address" v={t.address} />
        <Row k="Emergency contact" v={[t.emergency_contact_name, t.emergency_contact_relation && `(${t.emergency_contact_relation})`].filter(Boolean).join(" ") || null} />
        <Row k="Emergency phone" v={t.emergency_contact_phone} />
        <Row k="Contract" v={t.contract_type} />
        <Row k="Contract dates" v={t.contract_start || t.contract_end ? `${longDate(t.contract_start) || "?"} to ${t.contract_end ? longDate(t.contract_end) : "open-ended"}` : null} />
        {t.left_on && <Row k="Left on" v={longDate(t.left_on)} />}
        <Row k="Portal login" v={t.user_id ? "Yes" : "No"} />
      </section>

      <section className="bg-card border rounded-md p-4 space-y-3 text-[13px]">
        <h4 className="font-semibold text-sm">Teaching</h4>
        {byClass.size === 0 ? <p className="text-muted-foreground">Not assigned to any class.</p> : (
          <ul className="space-y-1">
            {[...byClass].map(([cls, subs]) => <li key={cls}><strong>{cls}:</strong> {subs.join(", ")}</li>)}
          </ul>
        )}
        <h4 className="font-semibold text-sm pt-2">Letters on file</h4>
        {letters.length === 0 ? <p className="text-muted-foreground">None yet.</p> : (
          <ul className="space-y-1">
            {letters.slice(0, 6).map((l) => (
              <li key={l.id} className="flex justify-between gap-2">
                <span>{LETTER_KINDS.find((k) => k.value === l.letter_type)?.label ?? l.letter_type}</span>
                <span className="text-muted-foreground">{longDate(l.letter_date ?? l.created_at.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        )}
        <Link to="/hr-letters" className="text-primary hover:underline inline-flex items-center gap-1"><FileText className="size-3.5" /> Write a letter or payslip</Link>
      </section>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="text-right">{v || "—"}</span>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-card rounded-md border shadow-elegant w-full max-w-xl my-10" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b flex items-center justify-between">
          <h3 className="font-display font-semibold text-[17px]">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-muted"><X className="size-4" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

const field = "h-10 px-3 rounded-md border border-input bg-card w-full text-sm";
const lab = "flex flex-col gap-1 text-[12px] font-medium text-muted-foreground";

function SalaryDialog({ t, onClose, onSaved }: { t: Staff; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(t.salary != null ? String(Number(t.salary)) : "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("Annual increment");
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const diff = t.salary != null && n ? n - Number(t.salary) : null;

  async function save() {
    if (!(n > 0)) return toast.error("Enter the new monthly salary.");
    if (t.salary != null && n === Number(t.salary)) return toast.error("That is the same as the current salary.");
    setBusy(true);
    const { error } = await supabase.rpc("set_staff_salary", { _teacher_id: t.id, _salary: n, _effective: date, _reason: reason });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t.salary != null ? `Salary changed from ${cedi(t.salary)} to ${cedi(n)}` : `Salary set to ${cedi(n)}`);
    onSaved();
  }

  return (
    <Modal title={`Change salary: ${t.full_name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="text-sm">Current salary: <strong>{t.salary != null ? cedi(t.salary) : "not set"}</strong></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={lab}>New monthly salary (GH₵)
            <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className={field} autoFocus />
          </label>
          <label className={lab}>From
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
        </div>
        <label className={lab}>Reason
          <select value={reason} onChange={(e) => setReason(e.target.value)} className={field}>
            {["Annual increment", "Promotion", "Cost of living adjustment", "Performance award", "Extra responsibility", "Correction", "Salary reduction"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        {diff != null && diff !== 0 && (
          <p className="text-[13px] rounded-md bg-muted/40 p-2.5">
            Salary will be {diff > 0 ? "increased" : "reduced"} from {cedi(t.salary)} to {cedi(n)} ({diff > 0 ? "+" : "−"}{cedi(Math.abs(diff))}, {((Math.abs(diff) / Number(t.salary)) * 100).toFixed(1)}%).
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="h-10 px-4 rounded-md border text-sm">Cancel</button>
          <button onClick={save} disabled={busy} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2">
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EditStaff({ t, onClose, onSaved }: { t: Staff; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    position: t.position ?? "", phone: t.phone ?? "", email: t.email ?? "", address: t.address ?? "",
    employment_date: t.employment_date ?? "", department: t.department ?? "", qualification: t.qualification ?? "",
    emergency_contact_name: t.emergency_contact_name ?? "", emergency_contact_relation: t.emergency_contact_relation ?? "",
    emergency_contact_phone: t.emergency_contact_phone ?? "", contract_type: t.contract_type ?? "",
    contract_start: t.contract_start ?? "", contract_end: t.contract_end ?? "", status: t.status,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    const patch = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === "" ? null : v]));
    if (f.status === "terminated" && !t.left_on) Object.assign(patch, { left_on: new Date().toISOString().slice(0, 10) });
    if (f.status !== "terminated") Object.assign(patch, { left_on: null });
    const { error } = await supabase.from("teachers").update(patch as never).eq("id", t.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Saved");
    onSaved();
  }

  return (
    <Modal title={`Edit: ${t.full_name}`} onClose={onClose}>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={lab}>Position<input value={f.position} onChange={set("position")} className={field} placeholder="e.g. Science Teacher" /></label>
        <label className={lab}>Date employed<input type="date" value={f.employment_date} onChange={set("employment_date")} className={field} /></label>
        <label className={lab}>Phone<input value={f.phone} onChange={set("phone")} className={field} /></label>
        <label className={lab}>Email<input type="email" value={f.email} onChange={set("email")} className={field} /></label>
        <label className={`${lab} sm:col-span-2`}>Address<input value={f.address} onChange={set("address")} className={field} /></label>
        <label className={lab}>Department<input value={f.department} onChange={set("department")} className={field} /></label>
        <label className={lab}>Qualification<input value={f.qualification} onChange={set("qualification")} className={field} /></label>
        <div className="sm:col-span-2 text-[12px] font-semibold text-foreground pt-2 flex items-center gap-1.5"><Phone className="size-3.5" /> Emergency contact</div>
        <label className={lab}>Name<input value={f.emergency_contact_name} onChange={set("emergency_contact_name")} className={field} /></label>
        <label className={lab}>Relationship<input value={f.emergency_contact_relation} onChange={set("emergency_contact_relation")} className={field} placeholder="e.g. Spouse" /></label>
        <label className={lab}>Phone<input value={f.emergency_contact_phone} onChange={set("emergency_contact_phone")} className={field} /></label>
        <div />
        <div className="sm:col-span-2 text-[12px] font-semibold text-foreground pt-2">Contract</div>
        <label className={lab}>Type
          <select value={f.contract_type} onChange={set("contract_type")} className={field}>
            <option value="">Not set</option>
            {CONTRACT_TYPES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className={lab}>Status
          <select value={f.status} onChange={set("status")} className={field}>
            <option value="active">Active</option><option value="on_leave">On leave</option>
            <option value="suspended">Suspended</option><option value="terminated">Left the school</option>
          </select>
        </label>
        <label className={lab}>Starts<input type="date" value={f.contract_start} onChange={set("contract_start")} className={field} /></label>
        <label className={lab}>Ends (blank if open-ended)<input type="date" value={f.contract_end} onChange={set("contract_end")} className={field} /></label>
      </div>
      <p className="text-[12px] text-muted-foreground mt-3">To change the salary, use <em>Change salary</em> so the rise is kept in their history.</p>
      <div className="flex justify-end gap-2 pt-4">
        <button onClick={onClose} className="h-10 px-4 rounded-md border text-sm">Cancel</button>
        <button onClick={save} disabled={busy} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2">
          {busy && <Loader2 className="size-4 animate-spin" />} Save
        </button>
      </div>
    </Modal>
  );
}
