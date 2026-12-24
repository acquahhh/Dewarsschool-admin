import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Download, FileSpreadsheet, FileText, GraduationCap, Loader2, Printer, Users, X } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { SearchBox, matchesStudent } from "@/components/search-box";
import { ReportCard, type ReportCardData } from "@/components/results/report-card";
import { hasRole, useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { compareClassNames } from "@/lib/classes";
import { buildReportPdf, reportFileName } from "@/lib/report-pdf";
import { academicYearLabel, currentAcademicYear, termLabel } from "@/lib/results";
import { cedi, downloadBytes } from "@/lib/hr-letters";
import { buildTranscriptPdf } from "@/lib/transcript";

export const Route = createFileRoute("/_authenticated/records/")({ component: RecordsPage });

type Rec = {
  academic_year: string; class_id: string; class_name: string | null; student_id: string; student_code: string | null;
  student_name: string | null; joined_on: string; left_on: string | null; outcome: string | null; still_enrolled: boolean;
  subjects: number; average: number | null; overall_position: number | null; class_size: number | null; terms: string[];
  billed: number; paid: number; owed: number; days_present: number; days_recorded: number;
};
type TeachRow = { class_id: string; subject_name: string | null; teacher_name: string | null; from_on: string; to_on: string | null };
type ArchiveRow = { id: string; trimester: string; academic_year: string; class_name: string | null; data: ReportCardData; reverted_at?: string | null };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const shortDate = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const OUTCOME: Record<string, string> = {
  promoted: "Moved up", moved: "Changed class", left: "Left", graduated: "Graduated", withdrawn: "Withdrawn", transferred: "Transferred",
};

function RecordsPage() {
  const { roles, rolesLoaded } = useAuth();
  if (rolesLoaded && !hasRole(roles, "admin", "super_admin")) {
    return (
      <DashboardLayout title="School records" description="This page is for administrators.">
        <div className="bg-card border rounded-md p-8 text-center">
          <p className="text-[15px]">Only administrators can view school records.</p>
          <Link to="/dashboard" className="mt-4 inline-flex h-10 px-4 items-center rounded-md border text-sm font-medium hover:bg-muted">Back to dashboard</Link>
        </div>
      </DashboardLayout>
    );
  }
  return <Records />;
}

function Records() {
  const [years, setYears] = useState<string[]>([currentAcademicYear()]);
  const [year, setYear] = useState(currentAcademicYear());
  const [mode, setMode] = useState<"classes" | "student">("classes");
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [teach, setTeach] = useState<TeachRow[]>([]);
  const [classId, setClassId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);

  useEffect(() => {
    supabase.rpc("record_years").then(({ data, error }) => {
      if (error) { setSchemaMissing(true); return; }
      const ys = (data as unknown as string[]) ?? [];
      if (ys.length) setYears(ys);
    });
  }, []);

  useEffect(() => {
    setRows(null);
    setClassId(null);
    Promise.all([
      supabase.rpc("year_student_records", { _year: year }),
      supabase.from("class_teacher_history").select("class_id, subject_name, teacher_name, from_on, to_on").eq("academic_year", year),
    ]).then(([r, t]) => {
      if (r.error) { setSchemaMissing(true); setRows([]); return; }
      setRows((r.data as unknown as Rec[]) ?? []);
      setTeach((t.data as TeachRow[]) ?? []);
    });
  }, [year]);

  const openStudent = (id: string) => { setStudentId(id); setMode("student"); };

  return (
    <DashboardLayout
      title="School records"
      description="Every school year is kept: which class each student was in, their results, fees paid and owed, attendance, and the teachers who taught the class."
    >
      {schemaMissing && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px]">
          <strong>The database needs a one-time update</strong> before records can be shown:{" "}
          <code>supabase/migrations/20261223150000_year_records.sql</code>.
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-5">
        <label className="flex flex-col gap-1 text-[12px] font-medium text-muted-foreground">
          School year
          <select value={year} onChange={(e) => setYear(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card text-sm text-foreground min-w-40">
            {years.map((y) => (
              <option key={y} value={y}>{academicYearLabel(y)}{y === currentAcademicYear() ? " (this year)" : ""}</option>
            ))}
          </select>
        </label>
        <div className="inline-flex rounded-md border bg-card p-0.5" role="tablist">
          {([["classes", "By class", Users], ["student", "A student's history", GraduationCap]] as const).map(([k, label, Icon]) => (
            <button
              key={k}
              role="tab"
              aria-selected={mode === k}
              onClick={() => setMode(k)}
              className={`h-9 px-3 rounded text-sm inline-flex items-center gap-1.5 ${mode === k ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      {mode === "classes" ? (
        rows === null ? (
          <div className="p-10 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
        ) : classId ? (
          <ClassYear
            year={year}
            classId={classId}
            rows={rows.filter((r) => r.class_id === classId)}
            teach={teach.filter((t) => t.class_id === classId)}
            onBack={() => setClassId(null)}
            onStudent={openStudent}
          />
        ) : (
          <ClassList year={year} rows={rows} teach={teach} onOpen={setClassId} />
        )
      ) : (
        <StudentHistory studentId={studentId} setStudentId={setStudentId} />
      )}
    </DashboardLayout>
  );
}

// ---------------------------------------------------------------- all classes for a year

function ClassList({ year, rows, teach, onOpen }: { year: string; rows: Rec[]; teach: TeachRow[]; onOpen: (id: string) => void }) {
  const classes = useMemo(() => {
    const m = new Map<string, Rec[]>();
    for (const r of rows) m.set(r.class_id, [...(m.get(r.class_id) ?? []), r]);
    return [...m].map(([id, rs]) => {
      const avgs = rs.map((r) => r.average).filter((x): x is number => x != null).map(Number);
      return {
        id,
        name: rs[0].class_name ?? "Class",
        students: new Set(rs.map((r) => r.student_id)).size,
        stillHere: rs.filter((r) => !r.left_on).length,
        average: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null,
        billed: rs.reduce((a, r) => a + Number(r.billed), 0),
        paid: rs.reduce((a, r) => a + Number(r.paid), 0),
        owed: rs.reduce((a, r) => a + Number(r.owed), 0),
        owing: rs.filter((r) => Number(r.owed) > 0).length,
        present: rs.reduce((a, r) => a + r.days_present, 0),
        recorded: rs.reduce((a, r) => a + r.days_recorded, 0),
        teachers: [...new Set(teach.filter((t) => t.class_id === id).map((t) => t.teacher_name).filter(Boolean))] as string[],
      };
    }).sort((a, b) => compareClassNames(a.name, b.name));
  }, [rows, teach]);

  const total = classes.reduce((a, c) => ({ billed: a.billed + c.billed, paid: a.paid + c.paid, owed: a.owed + c.owed }), { billed: 0, paid: 0, owed: 0 });

  if (classes.length === 0) {
    return <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">No records for {academicYearLabel(year)}.</div>;
  }
  return (
    <>
      <div className="grid sm:grid-cols-4 gap-3 mb-5">
        <Stat label="Students" value={String(new Set(rows.map((r) => r.student_id)).size)} />
        <Stat label="Fees billed" value={cedi(total.billed)} />
        <Stat label="Fees paid" value={cedi(total.paid)} />
        <Stat label="Still owed" value={cedi(total.owed)} tone={total.owed > 0 ? "warn" : undefined} />
      </div>
      <div className="bg-card border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="p-3 text-left">Class</th>
              <th className="p-3 text-right">Students</th>
              <th className="p-3 text-right">Class average</th>
              <th className="p-3 text-right">Attendance</th>
              <th className="p-3 text-right">Fees paid</th>
              <th className="p-3 text-right">Owed</th>
              <th className="p-3 text-left">Teachers</th>
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => (
              <tr key={c.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => onOpen(c.id)}>
                <td className="p-3 font-medium text-primary">{c.name}</td>
                <td className="p-3 text-right tabular-nums">{c.students}{c.stillHere !== c.students && <span className="text-muted-foreground text-[12px]"> ({c.stillHere} stayed)</span>}</td>
                <td className="p-3 text-right tabular-nums">{c.average == null ? "—" : c.average.toFixed(1)}</td>
                <td className="p-3 text-right tabular-nums">{pct(c.present, c.recorded)}</td>
                <td className="p-3 text-right tabular-nums">{cedi(c.paid)} <span className="text-muted-foreground text-[12px]">of {cedi(c.billed)}</span></td>
                <td className={`p-3 text-right tabular-nums ${c.owed > 0 ? "text-destructive font-medium" : ""}`}>
                  {cedi(c.owed)}{c.owing > 0 && <div className="text-[11px] font-normal text-muted-foreground">{c.owing} student{c.owing === 1 ? "" : "s"}</div>}
                </td>
                <td className="p-3 text-[13px] text-muted-foreground max-w-[260px]">{c.teachers.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="bg-card border rounded-md p-4">
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className={`text-[22px] font-display font-semibold tabular-nums mt-0.5 ${tone === "warn" ? "text-destructive" : ""}`}>{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------- one class, one year

function ClassYear({ year, classId, rows, teach, onBack, onStudent }: {
  year: string; classId: string; rows: Rec[]; teach: TeachRow[]; onBack: () => void; onStudent: (id: string) => void;
}) {
  const [tab, setTab] = useState<"students" | "fees" | "teachers">("students");
  const [q, setQ] = useState("");
  const [owingOnly, setOwingOnly] = useState(false);
  const [card, setCard] = useState<{ studentId: string; name: string } | null>(null);
  const name = rows[0]?.class_name ?? "Class";
  const shown = rows
    .filter((r) => matchesStudent(q, { full_name: r.student_name ?? "", student_id: r.student_code ?? "" }))
    .filter((r) => !owingOnly || Number(r.owed) > 0)
    .sort((a, b) => (tab === "students" ? (a.overall_position ?? 999) - (b.overall_position ?? 999) || (a.student_name ?? "").localeCompare(b.student_name ?? "") : (a.student_name ?? "").localeCompare(b.student_name ?? "")));

  const totals = rows.reduce((a, r) => ({ billed: a.billed + Number(r.billed), paid: a.paid + Number(r.paid), owed: a.owed + Number(r.owed) }), { billed: 0, paid: 0, owed: 0 });

  const bySubject = useMemo(() => {
    const m = new Map<string, TeachRow[]>();
    for (const t of teach) m.set(t.subject_name ?? "Subject", [...(m.get(t.subject_name ?? "Subject") ?? []), t]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [teach]);

  function exportCsv() {
    const head = ["Student", "Student ID", "Average", "Position", "Terms", "Fees billed", "Fees paid", "Owed", "Days present", "Days recorded", "Joined", "Left", "Outcome"];
    const lines = rows.map((r) => [
      r.student_name, r.student_code, r.average ?? "", r.overall_position ? `${r.overall_position} of ${r.class_size}` : "",
      r.terms.map(termLabel).join(" / "), r.billed, r.paid, r.owed, r.days_present, r.days_recorded, r.joined_on, r.left_on ?? "",
      r.outcome ? OUTCOME[r.outcome] ?? r.outcome : "",
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name} ${academicYearLabel(year).replace("/", "-")} records.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button onClick={onBack} className="text-[13px] text-primary inline-flex items-center gap-1 hover:underline"><ArrowLeft className="size-3.5" /> All classes</button>
          <h2 className="text-[24px] font-display mt-1">{name} · {academicYearLabel(year)}</h2>
          <p className="text-[13px] text-muted-foreground">
            {rows.length} student{rows.length === 1 ? "" : "s"} · fees paid {cedi(totals.paid)} of {cedi(totals.billed)}
            {totals.owed > 0 && <span className="text-destructive"> · {cedi(totals.owed)} still owed</span>}
          </p>
        </div>
        <button onClick={exportCsv} className="h-10 px-4 rounded-md border inline-flex items-center gap-2 text-sm hover:bg-muted"><FileSpreadsheet className="size-4" /> Download spreadsheet</button>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b">
        {([["students", "Students & results"], ["fees", "Fees"], ["teachers", "Teachers"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-10 px-3 text-sm -mb-px border-b-2 ${tab === k ? "border-primary text-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {tab !== "teachers" && (
        <div className="flex flex-wrap gap-3 items-center">
          <SearchBox value={q} onChange={setQ} placeholder="Find a student" className="w-full sm:w-72" />
          {tab === "fees" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={owingOnly} onChange={(e) => setOwingOnly(e.target.checked)} className="size-4 accent-primary" /> Only students who owe
            </label>
          )}
        </div>
      )}

      {tab === "students" && (
        <div className="bg-card border rounded-md overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Student</th>
                <th className="p-3 text-right">Subjects</th>
                <th className="p-3 text-right">Average</th>
                <th className="p-3 text-right">Position</th>
                <th className="p-3 text-left">Report cards</th>
                <th className="p-3 text-right">Attendance</th>
                <th className="p-3 text-left">In the class</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No students match.</td></tr>
              ) : shown.map((r) => (
                <tr key={r.student_id + r.joined_on} className="border-t">
                  <td className="p-3">
                    <button onClick={() => onStudent(r.student_id)} className="font-medium text-primary hover:underline text-left">{r.student_name}</button>
                    <div className="text-[11px] text-muted-foreground font-mono">{r.student_code}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{r.subjects || "—"}</td>
                  <td className="p-3 text-right tabular-nums">{r.average == null ? "—" : Number(r.average).toFixed(1)}</td>
                  <td className="p-3 text-right tabular-nums">{r.overall_position ? `${r.overall_position} of ${r.class_size}` : "—"}</td>
                  <td className="p-3">
                    {r.terms.length ? (
                      <button onClick={() => setCard({ studentId: r.student_id, name: r.student_name ?? "" })} className="text-primary hover:underline text-[13px]">
                        {r.terms.map(termLabel).join(", ")}
                      </button>
                    ) : <span className="text-muted-foreground text-[13px]">None approved</span>}
                  </td>
                  <td className="p-3 text-right tabular-nums">{pct(r.days_present, r.days_recorded)}{r.days_recorded > 0 && <div className="text-[11px] text-muted-foreground">{r.days_present}/{r.days_recorded} days</div>}</td>
                  <td className="p-3 text-[12px] text-muted-foreground">
                    {shortDate(r.joined_on)} – {r.left_on ? shortDate(r.left_on) : r.still_enrolled ? "now" : "end of year"}
                    {r.outcome && <div className="text-foreground">{OUTCOME[r.outcome] ?? r.outcome}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "fees" && (
        <div className="bg-card border rounded-md overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Student</th>
                <th className="p-3 text-right">Billed</th>
                <th className="p-3 text-right">Paid</th>
                <th className="p-3 text-right">Owed</th>
                <th className="p-3 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">No students match.</td></tr>
              ) : shown.map((r) => (
                <tr key={r.student_id + r.joined_on} className="border-t">
                  <td className="p-3">
                    <button onClick={() => onStudent(r.student_id)} className="font-medium text-primary hover:underline text-left">{r.student_name}</button>
                    <div className="text-[11px] text-muted-foreground font-mono">{r.student_code}</div>
                  </td>
                  <td className="p-3 text-right tabular-nums">{cedi(r.billed)}</td>
                  <td className="p-3 text-right tabular-nums">{cedi(r.paid)}</td>
                  <td className={`p-3 text-right tabular-nums ${Number(r.owed) > 0 ? "text-destructive font-medium" : ""}`}>{cedi(r.owed)}</td>
                  <td className="p-3 text-[12px]">
                    {Number(r.billed) === 0 ? <span className="text-muted-foreground">{r.left_on && r.outcome === "moved" ? "Counted in their later class" : "No bills"}</span>
                      : Number(r.owed) <= 0 ? <span className="text-success">Paid in full</span>
                      : <span className="text-destructive">Owes {cedi(r.owed)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/30 font-semibold">
              <tr>
                <td className="p-3">Total</td>
                <td className="p-3 text-right tabular-nums">{cedi(totals.billed)}</td>
                <td className="p-3 text-right tabular-nums">{cedi(totals.paid)}</td>
                <td className="p-3 text-right tabular-nums">{cedi(totals.owed)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {tab === "teachers" && (
        <div className="bg-card border rounded-md overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-3 text-left">Subject</th><th className="p-3 text-left">Taught by</th><th className="p-3 text-left">When</th></tr>
            </thead>
            <tbody>
              {bySubject.length === 0 ? (
                <tr><td colSpan={3} className="p-8 text-center text-muted-foreground">No teachers recorded for this class and year.</td></tr>
              ) : bySubject.flatMap(([subject, ts]) => ts.map((t, i) => (
                <tr key={subject + i} className="border-t">
                  <td className="p-3 font-medium">{i === 0 ? subject : ""}</td>
                  <td className="p-3">{t.teacher_name ?? "—"}</td>
                  <td className="p-3 text-[12px] text-muted-foreground">{shortDate(t.from_on)} – {t.to_on ? shortDate(t.to_on) : year === currentAcademicYear() ? "now" : "end of year"}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}

      {card && <ReportCardsModal studentId={card.studentId} name={card.name} year={year} classId={classId} onClose={() => setCard(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- one student, every year

function StudentHistory({ studentId, setStudentId }: { studentId: string | null; setStudentId: (id: string | null) => void }) {
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<{ student_id: string; student_name: string | null; student_code: string | null; class_name: string | null; academic_year: string }[]>([]);
  const [history, setHistory] = useState<Rec[] | null>(null);
  const [card, setCard] = useState<{ year: string; classId: string } | null>(null);
  const [making, setMaking] = useState(false);

  async function transcript() {
    if (!studentId) return;
    setMaking(true);
    try {
      const { bytes, fileName } = await buildTranscriptPdf(studentId);
      downloadBytes(bytes, fileName);
    } catch (e) {
      toast.error(`Could not make the transcript: ${(e as Error).message}`);
    }
    setMaking(false);
  }

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setMatches([]); return; }
    const t = setTimeout(async () => {
      const like = `%${term.replace(/[%_,()]/g, " ")}%`;
      const { data } = await supabase
        .from("class_enrollments")
        .select("student_id, student_name, student_code, class_name, academic_year")
        .or(`student_name.ilike.${like},student_code.ilike.${like}`)
        .order("academic_year", { ascending: false })
        .limit(200);
      const seen = new Map<string, (typeof matches)[number]>();
      for (const r of data ?? []) if (!seen.has(r.student_id)) seen.set(r.student_id, r);
      setMatches([...seen.values()]);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!studentId) { setHistory(null); return; }
    setHistory(null);
    supabase.rpc("year_student_records", { _student_id: studentId }).then(({ data, error }) => {
      if (error) toast.error(error.message);
      setHistory((data as unknown as Rec[]) ?? []);
    });
  }, [studentId]);

  const who = history?.[0];
  const totalOwed = (history ?? []).reduce((a, r) => a + Number(r.owed), 0);

  return (
    <div className="space-y-4">
      <div className="relative max-w-xl">
        <SearchBox value={q} onChange={setQ} placeholder="Type a student's name or ID, including students who have left" autoFocus={!studentId} />
        {matches.length > 0 && q.trim().length >= 2 && (
          <ul className="absolute z-20 mt-1 w-full bg-card border rounded-md shadow-elegant max-h-72 overflow-y-auto">
            {matches.map((m) => (
              <li key={m.student_id}>
                <button onClick={() => { setStudentId(m.student_id); setQ(""); setMatches([]); }} className="w-full text-left px-3 py-2 hover:bg-muted/50">
                  <div className="text-sm font-medium">{m.student_name}</div>
                  <div className="text-[12px] text-muted-foreground">{m.student_code} · last in {m.class_name} ({academicYearLabel(m.academic_year)})</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!studentId ? (
        <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">Search for a student to see every year they've spent at the school.</div>
      ) : history === null ? (
        <div className="p-10 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
      ) : history.length === 0 ? (
        <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">No records for this student yet.</div>
      ) : (
        <>
          <div className="bg-card border rounded-md p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[22px] font-display">{who?.student_name}</h2>
              <div className="text-[13px] text-muted-foreground font-mono">{who?.student_code}</div>
            </div>
            <div className="flex items-center gap-4">
            <button onClick={transcript} disabled={making} className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2 disabled:opacity-60">
              {making ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />} Download transcript
            </button>
            <div className="text-right text-[13px]">
              <div>{new Set(history.map((h) => h.academic_year)).size} school year(s) on record</div>
              <div className={totalOwed > 0 ? "text-destructive font-medium" : "text-success"}>{totalOwed > 0 ? `Owes ${cedi(totalOwed)} in total` : "No fees owed"}</div>
            </div>
            </div>
          </div>
          <ol className="space-y-3">
            {history.map((r) => (
              <li key={r.academic_year + r.class_id + r.joined_on} className="bg-card border rounded-md p-4 grid md:grid-cols-[180px_1fr_1fr_1fr] gap-4 items-start">
                <div>
                  <div className="text-[12px] text-muted-foreground">{academicYearLabel(r.academic_year)}</div>
                  <div className="font-display text-[18px] font-semibold">{r.class_name}</div>
                  {r.outcome && <div className="text-[12px] mt-0.5">{OUTCOME[r.outcome] ?? r.outcome}{r.left_on ? ` · ${shortDate(r.left_on)}` : ""}</div>}
                  {r.still_enrolled && <div className="text-[12px] text-primary mt-0.5">Current class</div>}
                </div>
                <div className="text-[13px]">
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Results</div>
                  {r.subjects ? (
                    <>
                      <div>Average <strong>{Number(r.average).toFixed(1)}</strong> in {r.subjects} subjects</div>
                      {r.overall_position && <div>Position {r.overall_position} of {r.class_size}</div>}
                      <button onClick={() => setCard({ year: r.academic_year, classId: r.class_id })} className="text-primary hover:underline">
                        Report cards: {r.terms.map(termLabel).join(", ")}
                      </button>
                    </>
                  ) : <span className="text-muted-foreground">No approved report cards</span>}
                </div>
                <div className="text-[13px]">
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Fees</div>
                  {Number(r.billed) > 0 ? (
                    <>
                      <div>Paid {cedi(r.paid)} of {cedi(r.billed)}</div>
                      <div className={Number(r.owed) > 0 ? "text-destructive font-medium" : "text-success"}>{Number(r.owed) > 0 ? `Owes ${cedi(r.owed)}` : "Paid in full"}</div>
                    </>
                  ) : <span className="text-muted-foreground">{r.outcome === "moved" ? "Counted in their later class" : "No bills"}</span>}
                </div>
                <div className="text-[13px]">
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-1">Attendance</div>
                  {r.days_recorded ? <div>{pct(r.days_present, r.days_recorded)} ({r.days_present} of {r.days_recorded} days)</div> : <span className="text-muted-foreground">Not recorded</span>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {card && studentId && <ReportCardsModal studentId={studentId} name={who?.student_name ?? ""} year={card.year} classId={card.classId} onClose={() => setCard(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- archived report cards

function ReportCardsModal({ studentId, name, year, classId, onClose }: { studentId: string; name: string; year: string; classId: string; onClose: () => void }) {
  const [cards, setCards] = useState<ArchiveRow[] | null>(null);
  const [term, setTerm] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("report_card_archive")
      .select("id, trimester, academic_year, class_name, data, reverted_at")
      .eq("student_id", studentId)
      .eq("academic_year", year)
      .eq("class_id", classId)
      .order("trimester")
      .then(({ data }) => {
        const rows = (data as unknown as ArchiveRow[]) ?? [];
        setCards(rows);
        if (rows.length) setTerm(rows[rows.length - 1].trimester);
      });
  }, [studentId, year, classId]);

  const open = cards?.find((c) => c.trimester === term) ?? null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto print:static print:bg-transparent print:p-0" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Report cards for ${name}`}>
      <div className="bg-background rounded-md border shadow-elegant w-full max-w-4xl my-6 print:my-0 print:border-0 print:shadow-none" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b flex flex-wrap items-center gap-2 justify-between print:hidden">
          <div className="font-display font-semibold">{name} · {academicYearLabel(year)}</div>
          <div className="flex items-center gap-2">
            {(cards ?? []).map((c) => (
              <button key={c.id} onClick={() => setTerm(c.trimester)} className={`h-8 px-3 rounded-md text-[13px] border ${term === c.trimester ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                {termLabel(c.trimester)}
              </button>
            ))}
            {open && (
              <>
                <button
                  onClick={async () => { setBusy(true); try { downloadBytes(await buildReportPdf(open.data), reportFileName(open.data)); } finally { setBusy(false); } }}
                  className="h-8 px-3 rounded-md border text-[13px] inline-flex items-center gap-1.5 hover:bg-muted"
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} PDF
                </button>
                <button onClick={() => window.print()} className="h-8 px-3 rounded-md border text-[13px] inline-flex items-center gap-1.5 hover:bg-muted"><Printer className="size-3.5" /> Print</button>
              </>
            )}
            <button onClick={onClose} aria-label="Close" className="p-1.5 rounded hover:bg-muted"><X className="size-4" /></button>
          </div>
        </div>
        <div className="p-4">
          {cards === null ? (
            <div className="p-10 text-center"><Loader2 className="size-5 animate-spin inline text-muted-foreground" /></div>
          ) : !open ? (
            <div className="p-10 text-center text-muted-foreground">No archived report cards.</div>
          ) : (
            <>
              {open.reverted_at && <div className="mb-3 text-[12px] rounded-md bg-warning/10 border border-warning/30 p-2 print:hidden">The approval of this report card was reverted; this is the version that was approved.</div>}
              <ReportCard data={open.data} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
