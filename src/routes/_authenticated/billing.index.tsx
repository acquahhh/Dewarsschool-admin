import { createFileRoute } from "@tanstack/react-router";
import { academicYearLabel, currentAcademicYear } from "@/lib/results";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { toast } from "sonner";
import { Plus, Receipt, Wand2, Download } from "lucide-react";
import { downloadXlsx } from "@/lib/exports";
import { SearchBox, matchesStudent } from "@/components/search-box";

export const Route = createFileRoute("/_authenticated/billing/")({ component: Billing });

type Bill = { id: string; student_id: string; bill_type: string; amount: number; amount_paid: number; status: string; due_date: string; description: string | null; trimester: string | null; academic_year: string | null; paid_at: string | null; created_at: string };
type Stu = { id: string; full_name: string; student_id: string; current_class_id: string | null };
type Cls = { id: string; name: string };
type Payment = { id: string; bill_id: string | null; student_id: string; amount: number; method: string; reference: string | null; paid_at: string; receipt_no: string };

function Billing() {
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [students, setStudents] = useState<Stu[]>([]);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [tab, setTab] = useState<"outstanding" | "paid" | "all" | "new" | "auto" | "pay">("outstanding");
  const [classFilter, setClassFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [b, s, c, p] = await Promise.all([
      supabase.from("bills").select("*").order("created_at", { ascending: false }),
      supabase.from("students").select("id, full_name, student_id, current_class_id").order("full_name"),
      supabase.from("classes").select("id, name").order("name"),
      supabase.from("payments").select("*").order("paid_at", { ascending: false }),
    ]);
    setBills((b.data as Bill[]) ?? []);
    setPayments((p.data as Payment[]) ?? []);
    setStudents((s.data as Stu[]) ?? []);
    setClasses(sortClasses(c.data as Cls[]));
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const stuById = useMemo(() => Object.fromEntries(students.map((s) => [s.id, s])), [students]);
  const clsById = useMemo(() => Object.fromEntries(classes.map((c) => [c.id, c])), [classes]);

  const filteredBills = useMemo(() => bills.filter((b) => {
    const s = stuById[b.student_id];
    if (classFilter && s?.current_class_id !== classFilter) return false;
    if (typeFilter && b.bill_type !== typeFilter) return false;
    if (!matchesStudent(query, s)) return false;
    if (tab === "outstanding") return b.status !== "paid";
    if (tab === "paid") return b.status === "paid";
    return true;
  }), [bills, tab, classFilter, typeFilter, query, stuById]);

  const outstanding = bills.filter((b) => b.status !== "paid").reduce((s, b) => s + Number(b.amount) - Number(b.amount_paid), 0);
  const collected = bills.reduce((s, b) => s + Number(b.amount_paid), 0);

  function exportXlsx() {
    const billRows = bills.map((b) => {
      const s = stuById[b.student_id];
      return {
        Student: s?.full_name ?? "—", "Student ID": s?.student_id ?? "—",
        Class: clsById[s?.current_class_id ?? ""]?.name ?? "—",
        Type: b.bill_type, Amount: Number(b.amount), Paid: Number(b.amount_paid),
        Outstanding: Number(b.amount) - Number(b.amount_paid),
        Status: b.status, Trimester: b.trimester ?? "", Year: b.academic_year ?? "",
        "Due Date": b.due_date, "Paid At": b.paid_at ?? "", Description: b.description ?? "",
      };
    });
    const payRows = payments.map((p) => {
      const s = stuById[p.student_id];
      return {
        Receipt: p.receipt_no, Date: new Date(p.paid_at).toLocaleString(),
        Student: s?.full_name ?? "—", "Student ID": s?.student_id ?? "—",
        Class: clsById[s?.current_class_id ?? ""]?.name ?? "—",
        Amount: Number(p.amount), Method: p.method, Reference: p.reference ?? "",
      };
    });
    downloadXlsx(`dewars-billing-${new Date().toISOString().slice(0, 10)}.xlsx`, {
      Bills: billRows, Payments: payRows,
    });
    toast.success("Exported");
  }

  return (
    <DashboardLayout title="Billing & Payments">
      <div className="grid sm:grid-cols-3 gap-4 mb-5">
        <Stat label="Outstanding" value={`GH₵ ${outstanding.toLocaleString()}`} tone="bg-destructive/10 text-destructive" />
        <Stat label="Collected" value={`GH₵ ${collected.toLocaleString()}`} tone="bg-success/10 text-success" />
        <Stat label="Total bills" value={bills.length} tone="bg-primary/10 text-primary" />
      </div>

      <div className="flex flex-wrap gap-2 mb-4 border-b">
        {([
          ["outstanding", "Outstanding"], ["paid", "Paid"], ["all", "All Bills"],
          ["new", "New Bill"], ["auto", "Auto-Generate"], ["pay", "Record Payment"],
        ] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-3 py-2 text-sm font-medium border-b-2 ${tab === k ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {(tab === "outstanding" || tab === "paid" || tab === "all") && (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            <SearchBox value={query} onChange={setQuery} className="w-full sm:w-72" />
            <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card text-sm">
              <option value="">All classes</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card text-sm">
              <option value="">All types</option>
              {["tuition","books","transport","meal","misc"].map((x) => <option key={x}>{x}</option>)}
            </select>
            <button onClick={exportXlsx} className="ml-auto h-10 px-3 rounded-md border inline-flex items-center gap-2 text-sm">
              <Download className="size-4" /> Export Excel
            </button>
          </div>

          <div className="bg-card border rounded-md overflow-hidden shadow-card">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead className="bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
                  <tr><th className="p-3 text-left">Student</th><th className="p-3 text-left">Class</th><th className="p-3 text-left">Type</th><th className="p-3 text-right">Amount</th><th className="p-3 text-right">Paid</th><th className="p-3 text-right">Outstanding</th><th className="p-3 text-left">Due</th><th className="p-3 text-left">Status</th></tr>
                </thead>
                <tbody>
                  {loading ? <tr><td colSpan={8} className="p-8 text-center">Loading…</td></tr> :
                  filteredBills.length === 0 ? <tr><td colSpan={8} className="p-8 text-center text-muted-foreground">No bills match.</td></tr> :
                  filteredBills.map((b) => {
                    const s = stuById[b.student_id];
                    const out = Number(b.amount) - Number(b.amount_paid);
                    return (
                      <tr key={b.id} className="border-t hover:bg-muted/30">
                        <td className="p-3">
                          <div className="font-medium">{s?.full_name ?? "—"}</div>
                          <div className="text-xs font-mono text-muted-foreground">{s?.student_id ?? ""}</div>
                        </td>
                        <td className="p-3 text-xs">{clsById[s?.current_class_id ?? ""]?.name ?? "—"}</td>
                        <td className="p-3 capitalize">{b.bill_type}</td>
                        <td className="p-3 text-right">{Number(b.amount).toLocaleString()}</td>
                        <td className="p-3 text-right text-success">{Number(b.amount_paid).toLocaleString()}</td>
                        <td className="p-3 text-right font-medium">{out.toLocaleString()}</td>
                        <td className="p-3 text-xs">{b.due_date}</td>
                        <td className="p-3"><StatusPill v={b.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === "new" && <NewBill students={students} onSaved={() => { setTab("outstanding"); load(); }} />}
      {tab === "auto" && <AutoBill students={students} classes={classes} onSaved={() => { setTab("outstanding"); load(); }} />}
      {tab === "pay" && <RecordPayment bills={bills} students={students} onSaved={() => { setTab("paid"); load(); }} />}
    </DashboardLayout>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone: string }) {
  return (
    <div className="bg-card border rounded-md p-5">
      <div className="text-[13px] text-muted-foreground flex items-center gap-2"><span className="size-2 rounded-sm" style={{ background: `var(--color-${["destructive", "success", "warning", "primary"].find((k) => tone.includes(k)) ?? "muted-foreground"})` }} aria-hidden />{label}</div>
      <div className="mt-1 text-[26px] font-display font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function StatusPill({ v }: { v: string }) {
  const map: Record<string, string> = {
    paid: "bg-success/15 text-success", partial: "bg-warning/15 text-warning",
    unpaid: "bg-muted text-muted-foreground", overdue: "bg-destructive/15 text-destructive",
  };
  return <span className={`text-xs px-2 py-1 rounded capitalize ${map[v] ?? "bg-muted"}`}>{v}</span>;
}

function NewBill({ students, onSaved }: { students: Stu[]; onSaved: () => void }) {
  const [f, setF] = useState({ student_id: "", bill_type: "tuition", amount: "", due_date: "", description: "", trimester: "T1", academic_year: currentAcademicYear() });
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const matches = students.filter((s) => matchesStudent(q, s));
  useEffect(() => { if (q && matches.length === 1) setF((x) => ({ ...x, student_id: matches[0].id })); }, [q, matches.length]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.from("bills").insert({ ...f, amount: Number(f.amount), bill_type: f.bill_type as "tuition" });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Bill created"); onSaved();
  }
  return (
    <form onSubmit={submit} className="bg-card border rounded-md p-6 shadow-card max-w-xl space-y-3">
      <h3 className="font-display font-semibold">New Bill</h3>
      <SearchBox value={q} onChange={setQ} placeholder="Type a student's name or ID to find them" />
      <select value={f.student_id} onChange={(e) => setF({ ...f, student_id: e.target.value })} required className="w-full h-10 px-3 rounded-md border border-input bg-card">
        <option value="">{q ? `— ${matches.length} matching student(s) —` : "— Student —"}</option>
        {matches.map((s) => <option key={s.id} value={s.id}>{s.student_id} — {s.full_name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-3">
        <select value={f.bill_type} onChange={(e) => setF({ ...f, bill_type: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card">
          {["tuition","books","transport","meal","misc"].map((x) => <option key={x}>{x}</option>)}
        </select>
        <input type="number" placeholder="Amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required className="h-10 px-3 rounded-md border border-input bg-card" />
        <input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} required className="h-10 px-3 rounded-md border border-input bg-card" />
        <select value={f.trimester} onChange={(e) => setF({ ...f, trimester: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card">
          {["T1","T2","T3"].map((x) => <option key={x}>{x}</option>)}
        </select>
      </div>
      <textarea placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="w-full p-3 rounded-md border border-input bg-card" rows={2} />
      <button disabled={busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium">{busy ? "Saving…" : "Create bill"}</button>
    </form>
  );
}

function AutoBill({ students, classes, onSaved }: { students: Stu[]; classes: Cls[]; onSaved: () => void }) {
  const [amount, setAmount] = useState("500");
  const [trimester, setTrimester] = useState("T1");
  const [dueDate, setDueDate] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const targets = classFilter ? students.filter((s) => s.current_class_id === classFilter) : students;

  async function generate() {
    if (!amount || !dueDate) return toast.error("Set amount and due date");
    setBusy(true);
    const rows = targets.map((s) => ({
      student_id: s.id, bill_type: "tuition" as const, amount: Number(amount),
      due_date: dueDate, trimester, academic_year: currentAcademicYear(),
      description: `Tuition ${trimester} ${academicYearLabel(currentAcademicYear())}`,
    }));
    const { error } = await supabase.from("bills").insert(rows);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`Generated ${rows.length} bills`); onSaved();
  }

  return (
    <div className="bg-card border rounded-md p-6 shadow-card max-w-2xl space-y-4">
      <div className="flex items-center gap-2"><Wand2 className="size-4 text-primary" /><h3 className="font-display font-semibold">Auto-generate tuition</h3></div>
      <p className="text-sm text-muted-foreground">Create a tuition bill for every active student (optionally filter by class).</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" className="h-10 px-3 rounded-md border border-input bg-card" />
        <select value={trimester} onChange={(e) => setTrimester(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
          {["T1","T2","T3"].map((x) => <option key={x}>{x}</option>)}
        </select>
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card" />
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card">
          <option value="">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <button onClick={generate} disabled={busy || targets.length === 0} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
        <Plus className="size-4" /> {busy ? "Generating…" : `Generate for ${targets.length} students`}
      </button>
    </div>
  );
}

function RecordPayment({ bills, students, onSaved }: { bills: Bill[]; students: Stu[]; onSaved: () => void }) {
  const [f, setF] = useState({ bill_id: "", amount: "", method: "cash", reference: "" });
  const [receipt, setReceipt] = useState<{ no: string; amount: number; student: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function pay(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const bill = bills.find((b) => b.id === f.bill_id);
    if (!bill) { setBusy(false); return; }
    const { data, error } = await supabase.from("payments").insert({
      bill_id: bill.id, student_id: bill.student_id, amount: Number(f.amount),
      method: f.method as "cash", reference: f.reference || null,
    }).select().single();
    setBusy(false);
    if (error) return toast.error(error.message);
    const s = students.find((x) => x.id === bill.student_id);
    setReceipt({ no: data.receipt_no, amount: Number(f.amount), student: s?.full_name ?? "" });
    toast.success("Payment recorded — bill and student tuition status updated");
    onSaved();
  }

  const [q, setQ] = useState("");
  const openBills = bills.filter((b) => b.status !== "paid" && matchesStudent(q, students.find((x) => x.id === b.student_id)));
  useEffect(() => { if (q && openBills.length === 1) setF((x) => ({ ...x, bill_id: openBills[0].id })); }, [q, openBills.length]);

  return (
    <div className="space-y-4 max-w-xl">
      <form onSubmit={pay} className="bg-card border rounded-md p-6 shadow-card space-y-3">
        <h3 className="font-display font-semibold">Record payment</h3>
        <SearchBox value={q} onChange={setQ} placeholder="Type a student's name or ID to find their bill" />
        <select value={f.bill_id} onChange={(e) => setF({ ...f, bill_id: e.target.value })} required className="w-full h-10 px-3 rounded-md border border-input bg-card">
          <option value="">{q ? `— ${openBills.length} unpaid bill(s) match —` : "— Unpaid bill —"}</option>
          {openBills.map((b) => {
            const s = students.find((x) => x.id === b.student_id);
            return <option key={b.id} value={b.id}>{s?.student_id} — {s?.full_name} — {b.bill_type} (outstanding GH₵{Number(b.amount) - Number(b.amount_paid)})</option>;
          })}
        </select>
        <div className="grid grid-cols-3 gap-3">
          <input type="number" placeholder="Amount" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required className="h-10 px-3 rounded-md border border-input bg-card" />
          <select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card">
            {["cash","mobile_money","bank_transfer","card"].map((x) => <option key={x}>{x}</option>)}
          </select>
          <input placeholder="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} className="h-10 px-3 rounded-md border border-input bg-card" />
        </div>
        <button disabled={busy} className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-2">
          <Receipt className="size-4" /> {busy ? "Saving…" : "Record & issue receipt"}
        </button>
      </form>
      {receipt && (
        <div className="bg-card border rounded-md p-6 shadow-card space-y-2">
          <div className="font-display font-semibold">Receipt issued</div>
          <div className="font-mono text-sm">No. {receipt.no}</div>
          <div className="text-sm">{receipt.student} — GH₵ {receipt.amount.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">Linked bill is updated automatically; student tuition status now reflects across the system.</div>
          <button onClick={() => window.print()} className="text-xs px-3 py-1.5 rounded border inline-flex items-center gap-1"><Receipt className="size-3" /> Print receipt</button>
        </div>
      )}
    </div>
  );
}
