import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, Download, Loader2, Mail, Monitor, Plus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { SearchBox } from "@/components/search-box";
import { PayslipLines } from "@/components/payslip-lines";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { emailStaffLetter } from "@/lib/hr.functions";
import {
  CONTRACT_TYPES, LETTER_KINDS, TERMINATION_REASONS, WARNING_REASONS,
  buildLetterPdf, cedi, downloadBytes, draftLetter, letterFileName, longDate, monthLabel, toBase64,
  type LetterDetails, type LetterKind, type MoneyLine,
} from "@/lib/hr-letters";

export const Route = createFileRoute("/_authenticated/hr-letters/")({ component: HRLetters });

type Staff = {
  id: string; full_name: string; employee_id: string; email: string | null; salary: number | null; position?: string | null;
  department: string | null; employment_date: string | null; address?: string | null; status: string; user_id: string | null;
};
type Cls = { id: string; name: string };
type Sub = { id: string; name: string };
type Assign = { teacher_id: string; class_id: string; subject_id: string };
type Letter = {
  id: string; letter_type: string; recipient_name: string; subject: string | null; content: string; created_at: string;
  teacher_id?: string | null; letter_date?: string | null; details?: LetterDetails | null;
  emailed_at?: string | null; emailed_to?: string | null; email_error?: string | null; portal_at?: string | null; read_at?: string | null;
};

const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => new Date().toISOString().slice(0, 7);
const SSNIT_RATE = 0.055; // employee share of SSNIT

function HRLetters() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [subjects, setSubjects] = useState<Sub[]>([]);
  const [assigns, setAssigns] = useState<Assign[]>([]);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [schemaReady, setSchemaReady] = useState(true);
  const [reload, setReload] = useState(0);
  const [viewing, setViewing] = useState<Letter | null>(null);

  useEffect(() => {
    (async () => {
      const [t, c, s, a, l] = await Promise.all([
        supabase.from("teachers").select("*").order("full_name"),
        supabase.from("classes").select("id, name"),
        supabase.from("subjects").select("id, name").order("name"),
        supabase.from("teacher_assignments").select("teacher_id, class_id, subject_id"),
        supabase.from("letters").select("*").order("created_at", { ascending: false }).limit(200),
      ]);
      setStaff((t.data as Staff[]) ?? []);
      setClasses(sortClasses(c.data as Cls[]));
      setSubjects((s.data as Sub[]) ?? []);
      setAssigns((a.data as Assign[]) ?? []);
      setLetters((l.data as unknown as Letter[]) ?? []);
      const probe = await supabase.from("letters").select("portal_at").limit(1);
      setSchemaReady(!probe.error);
    })();
  }, [reload]);

  return (
    <DashboardLayout
      title="HR Letters & Payslips"
      description="Choose a staff member and the kind of letter, fill in the options, check the wording, then send it to their email and their portal at once."
    >
      {!schemaReady && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px]">
          <strong>The database needs a one-time update</strong> before letters can be put on staff portals:{" "}
          <code>supabase/migrations/20261223090000_staff_hr.sql</code>.
        </div>
      )}
      <Composer staff={staff} classes={classes} subjects={subjects} assigns={assigns} onSent={() => setReload((n) => n + 1)} />
      <SentLetters letters={letters} staff={staff} onOpen={setViewing} />
      {viewing && <LetterViewer letter={viewing} staff={staff} onClose={() => setViewing(null)} onChanged={() => setReload((n) => n + 1)} />}
    </DashboardLayout>
  );
}

// ---------------------------------------------------------------- composer

function Composer({ staff, classes, subjects, assigns, onSent }: {
  staff: Staff[]; classes: Cls[]; subjects: Sub[]; assigns: Assign[]; onSent: () => void;
}) {
  const emailFn = useServerFn(emailStaffLetter);
  const [kind, setKind] = useState<LetterKind>("employment");
  const [teacherId, setTeacherId] = useState("");
  const [allStaff, setAllStaff] = useState(false); // payslips for every active staff member
  const [staffQuery, setStaffQuery] = useState("");
  const [date, setDate] = useState(today());
  const [position, setPosition] = useState("Teacher");
  const [salary, setSalary] = useState("");
  const [startDate, setStartDate] = useState(today());
  const [contractType, setContractType] = useState(CONTRACT_TYPES[0]);
  const [contractEnd, setContractEnd] = useState("");
  const [probation, setProbation] = useState("3");
  const [subjectIds, setSubjectIds] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [reasons, setReasons] = useState<string[]>([]);
  const [otherReason, setOtherReason] = useState("");
  const [lastDay, setLastDay] = useState(today());
  const [notice, setNotice] = useState("One month's notice");
  const [month, setMonth] = useState(thisMonth());
  const [basic, setBasic] = useState("");
  const [allowances, setAllowances] = useState<{ label: string; amount: string }[]>([]);
  const [ssnit, setSsnit] = useState(true);
  const [tax, setTax] = useState("");
  const [otherDeductions, setOtherDeductions] = useState<{ label: string; amount: string }[]>([]);
  const [updateRecord, setUpdateRecord] = useState(true);
  const [assignTeaching, setAssignTeaching] = useState(false);
  const [markLeft, setMarkLeft] = useState(true);
  const [viaEmail, setViaEmail] = useState(true);
  const [viaPortal, setViaPortal] = useState(true);
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState<"" | "send" | "save" | "pdf">("");

  const teacher = staff.find((t) => t.id === teacherId);
  // The same subject can exist twice under one name; list each name once and work with the first id.
  const uniqueSubjects = useMemo(() => {
    const seen = new Map<string, Sub>();
    for (const s of subjects) if (!seen.has(s.name.trim().toLowerCase())) seen.set(s.name.trim().toLowerCase(), s);
    return [...seen.values()];
  }, [subjects]);
  const subjectKey = (id: string) => {
    const name = subjects.find((s) => s.id === id)?.name.trim().toLowerCase();
    return uniqueSubjects.find((s) => s.name.trim().toLowerCase() === name)?.id ?? id;
  };
  const staffMatches = staff.filter((t) => {
    const q = staffQuery.trim().toLowerCase();
    return !q || `${t.full_name} ${t.employee_id}`.toLowerCase().includes(q);
  });

  // Fill the form from the staff record when a person is picked.
  useEffect(() => {
    if (!teacher) return;
    setPosition(teacher.position || "Teacher");
    setSalary(teacher.salary != null ? String(Number(teacher.salary)) : "");
    setBasic(teacher.salary != null ? String(Number(teacher.salary)) : "");
    const mine = assigns.filter((a) => a.teacher_id === teacher.id);
    setSubjectIds([...new Set(mine.map((a) => subjectKey(a.subject_id)))]);
    setClassIds([...new Set(mine.map((a) => a.class_id))]);
    setEdited(false);
  }, [teacherId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (staffQuery && staffMatches.length === 1) setTeacherId(staffMatches[0].id); }, [staffQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const deductionsFor = (base: number): MoneyLine[] => [
    ...(ssnit ? [{ label: "SSNIT (5.5%)", amount: Math.round(base * SSNIT_RATE * 100) / 100 }] : []),
    ...(Number(tax) > 0 ? [{ label: "Income tax (PAYE)", amount: Number(tax) }] : []),
    ...otherDeductions.filter((d) => d.label && Number(d.amount) > 0).map((d) => ({ label: d.label, amount: Number(d.amount) })),
  ];
  const allowanceLines: MoneyLine[] = allowances.filter((a) => a.label && Number(a.amount) > 0).map((a) => ({ label: a.label, amount: Number(a.amount) }));

  const detailsFor = (t: Staff | undefined): LetterDetails => {
    const base = kind === "payslip" && allStaff ? Number(t?.salary ?? 0) : Number(basic || 0);
    return {
      kind,
      date,
      staff: { name: t?.full_name ?? "Staff member", employee_id: t?.employee_id, email: t?.email, address: t?.address },
      position: (kind === "payslip" ? t?.position || "Teacher" : position.trim()) || undefined,
      salary: salary ? Number(salary) : null,
      previous_position: t?.position ?? null,
      previous_salary: t?.salary ?? null,
      start_date: startDate,
      contract_type: contractType,
      contract_end: contractType === "Fixed-term contract" || contractType === "National Service" ? contractEnd || undefined : undefined,
      probation_months: Number(probation) || 0,
      subjects: subjectIds.map((id) => subjects.find((s) => s.id === id)?.name ?? "").filter(Boolean),
      classes: classes.filter((c) => classIds.includes(c.id)).map((c) => c.name),
      reasons,
      other_reason: otherReason,
      last_day: lastDay,
      notice,
      month,
      basic: base,
      allowances: allowanceLines,
      deductions: deductionsFor(base),
    };
  };
  const details = detailsFor(teacher);
  const detailsKey = JSON.stringify(details);
  const drafted = useMemo(() => draftLetter(details), [detailsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the wording in step with the options until the administrator edits it by hand.
  useEffect(() => {
    if (!edited) { setBody(drafted.body); setSubject(drafted.subject); }
  }, [drafted, edited]);

  const toggle = (arr: string[], v: string, set: (x: string[]) => void) => set(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const payees = staff.filter((t) => t.status === "active" && t.salary);

  function problems(): string | null {
    if (kind === "payslip" && allStaff) return payees.length ? null : "No active staff have a salary on their record.";
    if (!teacher) return "Choose a staff member.";
    if ((kind === "employment" || kind === "appointment" || kind === "promotion") && !position.trim()) return "Enter the position.";
    if (kind === "promotion" && !salary) return "Enter the new salary.";
    if ((kind === "termination" || kind === "warning") && reasons.length === 0 && !otherReason.trim()) return "Choose at least one reason.";
    if (kind === "payslip" && !(Number(basic) > 0)) return "Enter the basic salary.";
    return null;
  }

  async function applyToRecord(t: Staff) {
    if (kind === "employment" || kind === "appointment" || kind === "promotion") {
      if (updateRecord) {
        const patch: Record<string, unknown> = { position: position.trim() };
        if (kind === "employment") {
          Object.assign(patch, {
            employment_date: startDate, contract_type: contractType, contract_start: startDate,
            contract_end: details.contract_end ?? null, status: "active", left_on: null,
          });
        }
        const { error } = await supabase.from("teachers").update(patch as never).eq("id", t.id);
        if (error) toast.error(`Staff record not updated: ${error.message}`);
        if (salary && Number(salary) !== Number(t.salary ?? NaN)) {
          const { error: e2 } = await supabase.rpc("set_staff_salary", {
            _teacher_id: t.id, _salary: Number(salary), _effective: startDate,
            _reason: LETTER_KINDS.find((k) => k.value === kind)!.label,
          });
          if (e2) toast.error(`Salary not updated: ${e2.message}`);
        }
      }
      if (assignTeaching && subjectIds.length && classIds.length && kind !== "promotion") {
        const have = new Set(assigns.filter((a) => a.teacher_id === t.id).map((a) => `${a.class_id}|${subjectKey(a.subject_id)}`));
        const rows = classIds.flatMap((c) => subjectIds.map((s) => ({ teacher_id: t.id, class_id: c, subject_id: s })))
          .filter((r) => !have.has(`${r.class_id}|${r.subject_id}`));
        if (rows.length) {
          const { error: e3 } = await supabase.from("teacher_assignments").insert(rows);
          if (e3) toast.error(`Classes not assigned: ${e3.message}`);
        }
      }
    }
    if (kind === "termination" && markLeft) {
      const { error } = await supabase.from("teachers").update({ status: "terminated", left_on: lastDay } as never).eq("id", t.id);
      if (error) toast.error(`Staff record not updated: ${error.message}`);
    }
  }

  async function deliver(t: Staff, d: LetterDetails, subj: string, text: string, send: boolean) {
    const { data: row, error } = await supabase
      .from("letters")
      .insert({
        letter_type: kind, recipient_name: t.full_name, recipient_id: t.user_id, teacher_id: t.id,
        subject: subj, content: text || subj, letter_date: date, details: d as never,
        portal_at: send && viaPortal ? new Date().toISOString() : null,
      } as never)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (!(send && viaEmail)) return "";
    const pdf = await buildLetterPdf(d, subj, text);
    const r = await emailFn({ data: { letter_id: (row as { id: string }).id, pdf_base64: toBase64(pdf), file_name: letterFileName(d) } });
    return r.ok ? `emailed to ${r.to}` : `email not sent: ${r.error}`;
  }

  async function submit(send: boolean) {
    const p = problems();
    if (p) return toast.error(p);
    if (send && !viaEmail && !viaPortal) return toast.error("Choose email, portal or both.");
    setBusy(send ? "send" : "save");
    try {
      if (kind === "payslip" && allStaff) {
        let n = 0;
        const notes: string[] = [];
        for (const t of payees) {
          const d = detailsFor(t);
          const note = await deliver(t, d, draftLetter(d).subject, "", send);
          n++;
          if (note.startsWith("email not sent")) notes.push(`${t.full_name}: ${note}`);
        }
        toast.success(`${send ? "Sent" : "Saved"} ${n} payslip(s) for ${monthLabel(month)}`);
        if (notes.length) toast.error(notes.slice(0, 3).join("\n"));
      } else {
        const t = teacher!;
        await applyToRecord(t);
        const note = await deliver(t, details, subject, body, send);
        const where = [send && viaPortal ? "put on their portal" : "", note].filter(Boolean).join(", ");
        if (note.startsWith("email not sent")) toast.error(`Saved${where ? `, ${where}` : ""}`);
        else toast.success(send ? `Sent to ${t.full_name}${where ? `: ${where}` : ""}` : "Saved");
      }
      setEdited(false);
      onSent();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy("");
  }

  async function downloadPdf() {
    const p = problems();
    if (p) return toast.error(p);
    setBusy("pdf");
    const t = kind === "payslip" && allStaff ? payees[0] : teacher;
    const d = detailsFor(t);
    downloadBytes(await buildLetterPdf(d, kind === "payslip" ? draftLetter(d).subject : subject, body), letterFileName(d));
    setBusy("");
  }

  const isOffer = kind === "employment" || kind === "appointment";
  const input = "h-10 px-3 rounded-md border border-input bg-card w-full";
  const label = "flex flex-col gap-1 text-[12px] font-medium text-muted-foreground";

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5">
      <section className="bg-card border rounded-md p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={label}>
            Kind of letter
            <select value={kind} onChange={(e) => { setKind(e.target.value as LetterKind); setEdited(false); setReasons([]); }} className={input}>
              {LETTER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </label>
          <label className={label}>
            {kind === "payslip" ? "Pay date" : "Date on the letter"}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          </label>
        </div>
        <p className="text-[12px] text-muted-foreground -mt-2">{LETTER_KINDS.find((k) => k.value === kind)?.help}</p>

        <div className="space-y-2">
          <span className="text-[12px] font-medium text-muted-foreground">Staff member</span>
          {kind === "payslip" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allStaff} onChange={(e) => setAllStaff(e.target.checked)} className="size-4 accent-primary" />
              Payslips for every active staff member ({payees.length} with a salary)
            </label>
          )}
          {!(kind === "payslip" && allStaff) && (
            <div className="grid sm:grid-cols-2 gap-2">
              <SearchBox value={staffQuery} onChange={setStaffQuery} placeholder="Search staff by name or ID" />
              <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} className={input} aria-label="Staff member">
                <option value="">— Choose ({staffMatches.length}) —</option>
                {staffMatches.map((t) => <option key={t.id} value={t.id}>{t.full_name} · {t.employee_id}</option>)}
              </select>
            </div>
          )}
          {teacher && !(kind === "payslip" && allStaff) && (
            <div className="text-[12px] text-muted-foreground">
              {teacher.position || "Teacher"} · {teacher.salary != null ? cedi(teacher.salary) : "no salary recorded"} ·{" "}
              {teacher.email ?? <span className="text-warning">no email on record</span>}
              {!teacher.user_id && <span className="text-warning"> · no portal login</span>}
            </div>
          )}
        </div>

        {(isOffer || kind === "promotion") && (
          <div className="grid sm:grid-cols-2 gap-3">
            <label className={label}>{kind === "promotion" ? "New position" : "Position"}
              <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Mathematics Teacher" className={input} />
            </label>
            <label className={label}>{kind === "promotion" ? "New monthly salary (GH₵)" : "Monthly salary (GH₵)"}
              <input type="number" min={0} value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="e.g. 3200" className={input} />
            </label>
            <label className={label}>{kind === "employment" ? "Start date" : "Effective from"}
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={input} />
            </label>
            {kind === "employment" && (
              <label className={label}>Contract
                <select value={contractType} onChange={(e) => setContractType(e.target.value)} className={input}>
                  {CONTRACT_TYPES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            )}
            {kind === "employment" && (contractType === "Fixed-term contract" || contractType === "National Service") && (
              <label className={label}>Contract ends
                <input type="date" value={contractEnd} onChange={(e) => setContractEnd(e.target.value)} className={input} />
              </label>
            )}
            {kind === "employment" && (
              <label className={label}>Probation (months, 0 for none)
                <input type="number" min={0} max={12} value={probation} onChange={(e) => setProbation(e.target.value)} className={input} />
              </label>
            )}
          </div>
        )}

        {isOffer && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Checklist title="Subjects (courses) they will teach" items={uniqueSubjects} selected={subjectIds} onToggle={(id) => toggle(subjectIds, id, setSubjectIds)} />
            <Checklist title="Classes they will be in" items={classes} selected={classIds} onToggle={(id) => toggle(classIds, id, setClassIds)} />
          </div>
        )}

        {(kind === "termination" || kind === "warning") && (
          <div className="space-y-3">
            <Checklist
              title={kind === "termination" ? "Reasons for termination" : "Reason for the warning"}
              items={(kind === "termination" ? TERMINATION_REASONS : WARNING_REASONS).map((r) => ({ id: r, name: r }))}
              selected={reasons}
              onToggle={(r) => toggle(reasons, r, setReasons)}
              columns={1}
            />
            <label className={label}>Other reason or details (optional)
              <textarea value={otherReason} onChange={(e) => setOtherReason(e.target.value)} rows={2} className="p-2.5 rounded-md border border-input bg-card text-sm" />
            </label>
            {kind === "termination" && (
              <div className="grid sm:grid-cols-2 gap-3">
                <label className={label}>Last working day
                  <input type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} className={input} />
                </label>
                <label className={label}>Notice
                  <input value={notice} onChange={(e) => setNotice(e.target.value)} className={input} />
                </label>
              </div>
            )}
          </div>
        )}

        {kind === "payslip" && (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <label className={label}>Month
                <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={input} />
              </label>
              {!allStaff && (
                <label className={label}>Basic salary (GH₵)
                  <input type="number" min={0} value={basic} onChange={(e) => setBasic(e.target.value)} className={input} />
                </label>
              )}
            </div>
            <MoneyRows title="Allowances" rows={allowances} setRows={setAllowances} placeholder="e.g. Transport allowance" />
            <div className="space-y-2">
              <div className="text-[12px] font-medium text-muted-foreground">Deductions</div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={ssnit} onChange={(e) => setSsnit(e.target.checked)} className="size-4 accent-primary" />
                SSNIT, employee share 5.5% of basic salary
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span className="w-40">Income tax (PAYE), GH₵</span>
                <input type="number" min={0} value={tax} onChange={(e) => setTax(e.target.value)} placeholder="0" className="h-9 px-2 rounded-md border border-input bg-card w-32" />
              </label>
              <MoneyRows title="" rows={otherDeductions} setRows={setOtherDeductions} placeholder="e.g. Staff loan repayment" />
            </div>
            {allStaff && (
              <p className="text-[12px] text-muted-foreground">
                Each person's basic salary comes from their staff record and SSNIT is worked out for each of them. The allowances, tax and other deductions above apply to everyone.
              </p>
            )}
          </div>
        )}

        {kind !== "payslip" && (
          <div className="rounded-md border bg-muted/20 p-3 space-y-2 text-sm">
            <div className="text-[12px] font-medium text-muted-foreground">Also update the staff record</div>
            {(isOffer || kind === "promotion") && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={updateRecord} onChange={(e) => setUpdateRecord(e.target.checked)} className="size-4 mt-0.5 accent-primary" />
                <span>Save the position{salary ? " and salary (kept in their salary history)" : ""}{kind === "employment" ? ", start date and contract" : ""} on their record</span>
              </label>
            )}
            {isOffer && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={assignTeaching} onChange={(e) => setAssignTeaching(e.target.checked)} className="size-4 mt-0.5 accent-primary" />
                <span>Assign them to teach every chosen subject in every chosen class</span>
              </label>
            )}
            {kind === "termination" && (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={markLeft} onChange={(e) => setMarkLeft(e.target.checked)} className="size-4 mt-0.5 accent-primary" />
                <span>Mark them as left, from the last working day</span>
              </label>
            )}
            {kind === "warning" && <span className="text-muted-foreground">A warning only adds the letter to their file.</span>}
          </div>
        )}
      </section>

      <section className="bg-card border rounded-md p-5 space-y-3 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display font-semibold text-[17px]">{kind === "payslip" ? "Payslip" : "Letter"} preview</h3>
          {edited && kind !== "payslip" && (
            <button onClick={() => setEdited(false)} className="text-[12px] text-primary inline-flex items-center gap-1 hover:underline">
              <RotateCcw className="size-3.5" /> Back to the standard wording
            </button>
          )}
        </div>

        {kind === "payslip" ? (
          <div className="rounded-md border p-4 text-sm space-y-1.5">
            <div className="flex justify-between font-medium">
              <span>{allStaff ? `${payees.length} active staff` : teacher?.full_name ?? "Choose a staff member"}</span>
              <span>{monthLabel(month)}</span>
            </div>
            {!allStaff && <PayslipLines d={details} />}
          </div>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-muted-foreground">Subject
              <input value={subject} onChange={(e) => { setSubject(e.target.value); setEdited(true); }} className={input} />
            </label>
            <textarea
              value={body}
              onChange={(e) => { setBody(e.target.value); setEdited(true); }}
              rows={20}
              aria-label="Letter wording"
              className="w-full flex-1 min-h-[360px] p-3 rounded-md border border-input bg-card text-[14px] leading-relaxed"
            />
          </>
        )}

        <div className="rounded-md border p-3 space-y-2">
          <div className="text-[12px] font-medium text-muted-foreground">Send to</div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={viaEmail} onChange={(e) => setViaEmail(e.target.checked)} className="size-4 accent-primary" />
            <Mail className="size-4 text-muted-foreground" /> Their email, with the PDF attached
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={viaPortal} onChange={(e) => setViaPortal(e.target.checked)} className="size-4 accent-primary" />
            <Monitor className="size-4 text-muted-foreground" /> Their portal (My letters), with a notification
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button onClick={() => submit(true)} disabled={!!busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2 disabled:opacity-60">
            {busy === "send" ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Send {kind === "payslip" ? (allStaff ? "payslips" : "payslip") : "letter"}
          </button>
          <button onClick={downloadPdf} disabled={!!busy} className="h-10 px-4 rounded-md border inline-flex items-center gap-2 text-sm hover:bg-muted">
            {busy === "pdf" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} {allStaff && kind === "payslip" ? "Sample PDF" : "Download PDF"}
          </button>
          <button onClick={() => submit(false)} disabled={!!busy} className="h-10 px-4 rounded-md border inline-flex items-center gap-2 text-sm hover:bg-muted">
            {busy === "save" && <Loader2 className="size-4 animate-spin" />} Save without sending
          </button>
        </div>
      </section>
    </div>
  );
}

function Checklist({ title, items, selected, onToggle, columns = 2 }: {
  title: string; items: { id: string; name: string }[]; selected: string[]; onToggle: (id: string) => void; columns?: number;
}) {
  return (
    <fieldset className="rounded-md border p-3">
      <legend className="px-1 text-[12px] font-medium text-muted-foreground">{title}{selected.length ? ` · ${selected.length} chosen` : ""}</legend>
      <div className={`max-h-48 overflow-y-auto grid gap-x-3 gap-y-1 ${columns === 2 ? "sm:grid-cols-2" : ""}`}>
        {items.map((i) => (
          <label key={i.id} className="flex items-center gap-2 text-[13px] py-0.5">
            <input type="checkbox" checked={selected.includes(i.id)} onChange={() => onToggle(i.id)} className="size-4 accent-primary" />
            {i.name}
          </label>
        ))}
        {items.length === 0 && <span className="text-[13px] text-muted-foreground">None set up yet.</span>}
      </div>
    </fieldset>
  );
}

function MoneyRows({ title, rows, setRows, placeholder }: {
  title: string; rows: { label: string; amount: string }[]; setRows: (r: { label: string; amount: string }[]) => void; placeholder: string;
}) {
  return (
    <div className="space-y-2">
      {title && <div className="text-[12px] font-medium text-muted-foreground">{title}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2">
          <input value={r.label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder={placeholder} className="h-9 px-2 rounded-md border border-input bg-card flex-1 text-sm" />
          <input type="number" min={0} value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} placeholder="GH₵" className="h-9 px-2 rounded-md border border-input bg-card w-28 text-sm" />
          <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove" className="h-9 px-2 rounded-md border hover:bg-muted"><Trash2 className="size-4" /></button>
        </div>
      ))}
      <button type="button" onClick={() => setRows([...rows, { label: "", amount: "" }])} className="text-[13px] text-primary inline-flex items-center gap-1 hover:underline">
        <Plus className="size-3.5" /> Add {title ? "an allowance" : "another deduction"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- sent list + viewer

function SentLetters({ letters, staff, onOpen }: { letters: Letter[]; staff: Staff[]; onOpen: (l: Letter) => void }) {
  const [q, setQ] = useState("");
  const shown = letters.filter((l) => !q.trim() || `${l.recipient_name} ${l.subject ?? ""} ${l.letter_type}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="mt-6 bg-card border rounded-md overflow-hidden">
      <div className="p-4 border-b flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display font-semibold">Sent and saved letters</h3>
        <SearchBox value={q} onChange={setQ} placeholder="Search by staff name or subject" className="w-full sm:w-72" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="p-3 text-left">Date</th><th className="p-3 text-left">Staff</th><th className="p-3 text-left">Kind</th>
              <th className="p-3 text-left">Subject</th><th className="p-3 text-left">Email</th><th className="p-3 text-left">Portal</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">No letters yet.</td></tr>
            ) : shown.map((l) => (
              <tr key={l.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => onOpen(l)}>
                <td className="p-3 whitespace-nowrap">{longDate(l.letter_date ?? l.created_at.slice(0, 10))}</td>
                <td className="p-3">{l.recipient_name}{l.teacher_id && !staff.some((t) => t.id === l.teacher_id) && <span className="text-muted-foreground"> (removed)</span>}</td>
                <td className="p-3">{LETTER_KINDS.find((k) => k.value === l.letter_type)?.label ?? l.letter_type}</td>
                <td className="p-3 text-primary">{l.subject ?? "—"}</td>
                <td className="p-3 text-[12px]">
                  {l.emailed_at ? <span className="text-success inline-flex items-center gap-1"><CheckCircle2 className="size-3.5" /> Sent</span>
                    : l.email_error ? <span className="text-destructive" title={l.email_error}>Not sent</span> : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="p-3 text-[12px]">
                  {l.read_at ? <span className="text-success">Read</span> : l.portal_at ? <span className="text-primary">Delivered</span> : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LetterViewer({ letter, staff, onClose, onChanged }: { letter: Letter; staff: Staff[]; onClose: () => void; onChanged: () => void }) {
  const emailFn = useServerFn(emailStaffLetter);
  const [busy, setBusy] = useState("");
  const d: LetterDetails = letter.details ?? {
    kind: letter.letter_type as LetterKind, date: (letter.letter_date ?? letter.created_at).slice(0, 10), staff: { name: letter.recipient_name },
  };
  const subject = letter.subject ?? "Letter";
  const t = staff.find((x) => x.id === letter.teacher_id);
  const pdf = () => buildLetterPdf(d, subject, letter.content);

  async function email() {
    setBusy("email");
    try {
      const r = await emailFn({ data: { letter_id: letter.id, pdf_base64: toBase64(await pdf()), file_name: letterFileName(d) } });
      if (r.ok) toast.success(`Emailed to ${r.to}`); else toast.error(r.error ?? "Not sent");
      onChanged();
    } catch (e) { toast.error((e as Error).message); }
    setBusy("");
  }
  async function portal() {
    setBusy("portal");
    const { error } = await supabase.from("letters").update({ portal_at: new Date().toISOString() } as never).eq("id", letter.id);
    setBusy("");
    if (error) return toast.error(error.message);
    toast.success("Put on their portal");
    onChanged();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto" onClick={onClose} role="dialog" aria-modal="true">
      <div className="bg-card rounded-md border shadow-elegant w-full max-w-2xl my-8" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b flex items-start justify-between gap-3">
          <div>
            <div className="font-display font-semibold text-[17px]">{subject}</div>
            <div className="text-[12px] text-muted-foreground">{letter.recipient_name} · {longDate(d.date)}</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-muted"><X className="size-4" /></button>
        </div>
        <div className="p-5 max-h-[55vh] overflow-y-auto">
          {letter.letter_type === "payslip" ? <PayslipLines d={d} /> : <pre className="whitespace-pre-wrap font-sans text-[14px] leading-relaxed">{letter.content}</pre>}
        </div>
        <div className="p-4 border-t flex flex-wrap gap-2 items-center">
          <button onClick={async () => { setBusy("pdf"); downloadBytes(await pdf(), letterFileName(d)); setBusy(""); }} className="h-9 px-3 rounded-md border inline-flex items-center gap-1.5 text-sm hover:bg-muted">
            {busy === "pdf" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Download PDF
          </button>
          <button onClick={email} disabled={!!busy || !t} className="h-9 px-3 rounded-md border inline-flex items-center gap-1.5 text-sm hover:bg-muted disabled:opacity-50">
            {busy === "email" ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />} {letter.emailed_at ? "Email again" : "Email it"}
          </button>
          {!letter.portal_at && (
            <button onClick={portal} disabled={!!busy || !t} className="h-9 px-3 rounded-md border inline-flex items-center gap-1.5 text-sm hover:bg-muted disabled:opacity-50">
              <Monitor className="size-4" /> Put on their portal
            </button>
          )}
          <span className="text-[12px] text-muted-foreground ml-auto">
            {letter.emailed_at ? `Emailed to ${letter.emailed_to}` : letter.email_error ? `Email: ${letter.email_error}` : "Not emailed"}
            {" · "}{letter.read_at ? "Read on the portal" : letter.portal_at ? "On their portal" : "Not on the portal"}
          </span>
        </div>
      </div>
    </div>
  );
}
