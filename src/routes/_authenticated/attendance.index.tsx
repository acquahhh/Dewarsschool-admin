import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/dashboard-layout";
import { AttendanceRegister } from "@/components/attendance-register";
import { supabase } from "@/integrations/supabase/client";
import { sortClasses } from "@/lib/classes";
import { useMyCourses } from "@/lib/courses";
import { useAuth, hasRole } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/attendance/")({ component: Attendance });

type Cls = { id: string; name: string };

function Attendance() {
  const { roles } = useAuth();
  const isAdmin = hasRole(roles, "admin", "super_admin");
  const mine = useMyCourses();
  const [classes, setClasses] = useState<Cls[]>([]);
  const [classId, setClassId] = useState("");

  useEffect(() => {
    supabase.from("classes").select("id, name").then(({ data }) => setClasses(sortClasses(data as Cls[])));
  }, []);

  const available = useMemo(() => {
    if (isAdmin) return classes;
    const ids = new Set(mine.courses.map((c) => c.classId));
    return classes.filter((c) => ids.has(c.id));
  }, [classes, isAdmin, mine.courses]);

  useEffect(() => {
    if (!available.some((c) => c.id === classId)) setClassId(available[0]?.id ?? "");
  }, [available, classId]);

  return (
    <DashboardLayout
      title="Attendance"
      description={isAdmin ? "Daily registers for every class. Teachers take them from their class pages." : "Take the daily register for your classes."}
    >
      {!isAdmin && !mine.loading && available.length === 0 ? (
        <div className="bg-card border rounded-md p-8 text-center max-w-lg mx-auto">
          <h3 className="text-lg">No classes assigned yet</h3>
          <p className="text-sm text-muted-foreground mt-2">An administrator needs to assign you to a class first.</p>
        </div>
      ) : (
        <>
          <label className="flex flex-col gap-1 mb-4 w-fit">
            <span className="text-[12px] font-medium text-muted-foreground">Class</span>
            <select value={classId} onChange={(e) => setClassId(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-card min-w-44">
              {available.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {classId && (
            <AttendanceRegister classId={classId} className={available.find((c) => c.id === classId)?.name} editable />
          )}
        </>
      )}
    </DashboardLayout>
  );
}
