import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { supabase } from "@/integrations/supabase/client";
import { courseHref, useMyCourses } from "@/lib/courses";
import { academicYearLabel, currentAcademicYear, currentTerm, termLabel } from "@/lib/results";

export const Route = createFileRoute("/_authenticated/my-classes/")({ component: MyClasses });

/** Every class and subject the teacher teaches, as a list. */
function MyClasses() {
  const mine = useMyCourses();
  const [sizes, setSizes] = useState<Record<string, number>>({});

  useEffect(() => {
    const ids = [...new Set(mine.courses.map((c) => c.classId))];
    if (ids.length === 0) return;
    supabase.from("students").select("current_class_id").in("current_class_id", ids).eq("status", "active").then(({ data }) => {
      const m: Record<string, number> = {};
      for (const s of data ?? []) m[s.current_class_id as string] = (m[s.current_class_id as string] ?? 0) + 1;
      setSizes(m);
    });
  }, [mine.courses]);

  const perWeek = (classId: string, subjectId: string) =>
    mine.lessons.filter((l) => l.class_id === classId && l.subject_id === subjectId).length;

  return (
    <DashboardLayout title="Classes" description={`Everything you teach in ${termLabel(currentTerm())} ${academicYearLabel(currentAcademicYear())}.`} crumbs={[{ label: "Classes" }]}>
      <div className="bg-card border rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="p-3 text-left">Subject</th>
                <th className="p-3 text-left">Class</th>
                <th className="p-3 text-right">Students</th>
                <th className="p-3 text-right">Lessons a week</th>
              </tr>
            </thead>
            <tbody>
              {mine.loading ? (
                <tr><td colSpan={4} className="p-8 text-center"><Loader2 className="size-4 animate-spin inline" /></td></tr>
              ) : mine.courses.length === 0 ? (
                <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">You haven't been assigned any classes yet.</td></tr>
              ) : (
                mine.courses.map((c) => (
                  <tr key={c.classId + c.subjectId} className="border-t">
                    <td className="p-3">
                      <Link to={courseHref(c)} className="inline-flex items-center gap-2.5 font-medium hover:underline" style={{ color: c.color }}>
                        <span className="size-3 rounded-sm" style={{ backgroundColor: c.color }} />
                        {c.subjectName}
                      </Link>
                    </td>
                    <td className="p-3">{c.className}</td>
                    <td className="p-3 text-right tabular-nums">{sizes[c.classId] ?? "—"}</td>
                    <td className="p-3 text-right tabular-nums">{perWeek(c.classId, c.subjectId) || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}
