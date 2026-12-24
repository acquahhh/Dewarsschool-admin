import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, FileText, Folder, FolderOpen, Loader2, RotateCcw } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { SearchBox, matchesStudent } from "@/components/search-box";
import { hasRole, useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { cedi, downloadBytes } from "@/lib/hr-letters";
import { buildTranscriptPdf } from "@/lib/transcript";

export const Route = createFileRoute("/_authenticated/old-students/")({
  component: OldStudentsPage,
  // The router reads ?year=2026 as a number, so accept either.
  validateSearch: (s: Record<string, unknown>): { year?: string } => {
    const y = s.year == null ? "" : String(s.year);
    return { year: /^\d{4}$/.test(y) ? y : undefined };
  },
});

type Old = {
  id: string; full_name: string; student_id: string; gender: string | null; parent_name: string | null; parent_phone: string | null;
  admission_date: string | null; created_at: string; graduation_year: string | null; graduated_on: string | null;
  previous_class_id: string | null; photo_url: string | null;
};

const shortDate = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
function yearsAt(from: string | null, to: string | null) {
  if (!from || !to) return "—";
  const months = (new Date(to).getFullYear() - new Date(from).getFullYear()) * 12 + (new Date(to).getMonth() - new Date(from).getMonth());
  const y = Math.floor(months / 12), m = months % 12;
  return [y ? `${y} yr${y === 1 ? "" : "s"}` : "", m ? `${m} mo${m === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ") || "Under a month";
}

function OldStudentsPage() {
  const { roles, rolesLoaded } = useAuth();
  if (rolesLoaded && !hasRole(roles, "admin", "super_admin")) {
    return (
      <DashboardLayout title="Old students" description="This page is for administrators.">
        <div className="bg-card border rounded-md p-8 text-center">
          <p className="text-[15px]">Only administrators can view old students.</p>
          <Link to="/dashboard" className="mt-4 inline-flex h-10 px-4 items-center rounded-md border text-sm font-medium hover:bg-muted">Back to dashboard</Link>
        </div>
      </DashboardLayout>
    );
  }
  return <OldStudents />;
}

function OldStudents() {
  const search = Route.useSearch();
  const [rows, setRows] = useState<Old[] | null>(null);
  const [owed, setOwed] = useState<Map<string, number>>(new Map());
  const [classes, setClasses] = useState<Map<string, string>>(new Map());
  const [year, setYear] = useState<string | null>(search.year ?? null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [reload, setReload] = useState(0);
  const [schemaMissing, setSchemaMissing] = useState(false);

  useEffect(() => {
    (async () => {
      const [s, c] = await Promise.all([
        supabase.from("students").select("*").eq("status", "graduated").order("full_name"),
        supabase.from("classes").select("id, name"),
      ]);
      if (s.error) { setSchemaMissing(true); setRows([]); return; }
      const list = (s.data as unknown as Old[]) ?? [];
      setSchemaMissing(list.length > 0 && !("graduation_year" in list[0]));
      setRows(list);
      setClasses(new Map((c.data ?? []).map((x) => [x.id, x.name])));
      if (list.length) {
        const { data: bills } = await supabase.from("bills").select("student_id, amount, amount_paid").in("student_id", list.map((x) => x.id));
        const m = new Map<string, number>();
        for (const b of bills ?? []) m.set(b.student_id, (m.get(b.student_id) ?? 0) + Number(b.amount) - Number(b.amount_paid));
        setOwed(m);
      }
    })();
  }, [reload]);

  const folders = useMemo(() => {
    const m = new Map<string, Old[]>();
    for (const r of rows ?? []) {
      const y = r.graduation_year ?? "Year not recorded";
      m.set(y, [...(m.get(y) ?? []), r]);
    }
    return [...m].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  // A search looks through every year's folder.
  const searching = q.trim().length > 0;
  const shown = (rows ?? []).filter((r) => (searching ? matchesStudent(q, r) : (r.graduation_year ?? "Year not recorded") === year));

  async function transcript(r: Old) {
    setBusy(r.id);
    try {
      const { bytes, fileName } = await buildTranscriptPdf(r.id);
      downloadBytes(bytes, fileName);
    } catch (e) {
      toast.error(`Could not make the transcript: ${(e as Error).message}`);
    }
    setBusy("");
  }

  async function restore(r: Old) {
    const cls = r.previous_class_id ? classes.get(r.previous_class_id) : null;
    if (!confirm(`Bring ${r.full_name} back as a current student${cls ? ` in ${cls}` : ""}? Use this only if they were made an old student by mistake.`)) return;
    setBusy(r.id);
    const { error } = await supabase.rpc("restore_old_student", { _student_id: r.id });
    setBusy("");
    if (error) return toast.error(error.message);
    toast.success(`${r.full_name} is back${cls ? ` in ${cls}` : ""}`);
    setReload((n) => n + 1);
  }

  return (
    <DashboardLayout
      title="Old students"
      description="Students who completed their time at the school, kept in a folder for the year they finished. Every record stays, and you can download a full transcript for any of them."
    >
      {schemaMissing && (
        <div className="mb-5 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-[13px]">
          <strong>The database needs a one-time update</strong>: <code>supabase/migrations/20261224090000_old_students.sql</code>.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <SearchBox value={q} onChange={setQ} placeholder="Find an old student in any year" className="w-full sm:w-96" />
        {year && !searching && (
          <button onClick={() => setYear(null)} className="text-[13px] text-primary inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="size-3.5" /> All folders
          </button>
        )}
      </div>

      {rows === null ? (
        <div className="p-10 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
      ) : !year && !searching ? (
        folders.length === 0 ? (
          <div className="bg-card border rounded-md p-10 text-center text-muted-foreground">
            No old students yet. When JHS 3 students finish, use <strong>Make old students</strong> on the Students page.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {folders.map(([y, list]) => (
              <button
                key={y}
                onClick={() => setYear(y)}
                className="group text-left bg-card border rounded-md p-5 hover:border-primary/60 hover:shadow-card transition"
              >
                <div className="flex items-start justify-between">
                  <Folder className="size-9 text-primary group-hover:hidden" />
                  <FolderOpen className="size-9 text-primary hidden group-hover:block" />
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">{list.length} student{list.length === 1 ? "" : "s"}</span>
                </div>
                <div className="mt-3 font-display text-[22px] font-semibold">{/^\d{4}$/.test(y) ? `${y} old students` : y}</div>
                <div className="text-[12px] text-muted-foreground mt-0.5">
                  {/^\d{4}$/.test(y) ? `Finished in ${y}` : "Marked as graduated before years were recorded"}
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        <>
          <h2 className="text-[22px] font-display mb-3">
            {searching ? `Old students matching “${q.trim()}”` : /^\d{4}$/.test(year ?? "") ? `${year} old students` : year}
            <span className="text-[14px] text-muted-foreground font-sans"> · {shown.length}</span>
          </h2>
          <div className="bg-card border rounded-md overflow-x-auto">
            <table className="w-full text-sm min-w-[880px]">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="p-3 text-left">Old student</th>
                  <th className="p-3 text-left">Joined</th>
                  <th className="p-3 text-left">Finished</th>
                  <th className="p-3 text-left">At the school</th>
                  <th className="p-3 text-left">Last class</th>
                  <th className="p-3 text-right">Fees owed</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No old students match.</td></tr>
                ) : shown.map((r) => {
                  const joined = r.admission_date ?? r.created_at;
                  const o = owed.get(r.id) ?? 0;
                  return (
                    <tr key={r.id} className="border-t">
                      <td className="p-3">
                        <div className="font-medium">{r.full_name}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">{r.student_id}{searching && r.graduation_year ? ` · ${r.graduation_year} old student` : ""}</div>
                      </td>
                      <td className="p-3 whitespace-nowrap">{shortDate(joined)}</td>
                      <td className="p-3 whitespace-nowrap">{shortDate(r.graduated_on)}</td>
                      <td className="p-3 whitespace-nowrap">{yearsAt(joined, r.graduated_on)}</td>
                      <td className="p-3">{(r.previous_class_id && classes.get(r.previous_class_id)) || "—"}</td>
                      <td className={`p-3 text-right tabular-nums ${o > 0 ? "text-destructive font-medium" : "text-muted-foreground"}`}>{o > 0 ? cedi(o) : "None"}</td>
                      <td className="p-3">
                        <div className="flex justify-end gap-1.5">
                          <button onClick={() => transcript(r)} disabled={!!busy} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[12px] font-medium inline-flex items-center gap-1.5 disabled:opacity-50">
                            {busy === r.id ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />} Transcript
                          </button>
                          <button onClick={() => restore(r)} disabled={!!busy} title="Made an old student by mistake? Bring them back." className="h-8 px-2.5 rounded-md border text-[12px] inline-flex items-center gap-1 hover:bg-muted disabled:opacity-50">
                            <RotateCcw className="size-3.5" /> Undo
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </DashboardLayout>
  );
}
