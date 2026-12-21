import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { compareClassNames } from "@/lib/classes";

/** A "course" is one subject a teacher teaches in one class, shown as a card on their dashboard. */
export type Course = {
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string | null;
  color: string;
};

export type Lesson = {
  id: string;
  class_id: string;
  subject_id: string | null;
  teacher_id: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
};

// Muted, print-friendly colours for course cards. Chosen per subject so a subject keeps its colour.
const PALETTE = ["#24318f", "#8a2f3b", "#2f6f5e", "#9a5b13", "#5b3f8c", "#1f6a87", "#646a1f", "#8c3d6b", "#3d5a80", "#7a4a2a"];

export function courseColor(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export const courseHref = (c: { classId: string; subjectId: string }) => `/teach/${c.classId}/${c.subjectId}`;

/** The signed-in teacher's record, their courses and their lessons from the timetable. */
export function useMyCourses() {
  const { user } = useAuth();
  const [state, setState] = useState<{
    loading: boolean;
    teacherId: string | null;
    teacherName: string | null;
    courses: Course[];
    lessons: Lesson[];
  }>({ loading: true, teacherId: null, teacherName: null, courses: [], lessons: [] });

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data: t } = await supabase.from("teachers").select("id, full_name").eq("user_id", user.id).maybeSingle();
      if (!t) {
        if (!cancelled) setState({ loading: false, teacherId: null, teacherName: null, courses: [], lessons: [] });
        return;
      }
      const [a, c, s, l] = await Promise.all([
        supabase.from("teacher_assignments").select("class_id, subject_id").eq("teacher_id", t.id),
        supabase.from("classes").select("id, name"),
        supabase.from("subjects").select("id, name, code"),
        supabase.from("timetables").select("*").eq("teacher_id", t.id).order("day_of_week").order("start_time"),
      ]);
      const cls = new Map((c.data ?? []).map((x) => [x.id, x.name]));
      const sub = new Map((s.data ?? []).map((x) => [x.id, x]));
      const courses = (a.data ?? [])
        .filter((x) => cls.has(x.class_id) && sub.has(x.subject_id))
        .map((x) => ({
          classId: x.class_id,
          className: cls.get(x.class_id)!,
          subjectId: x.subject_id,
          subjectName: sub.get(x.subject_id)!.name,
          subjectCode: sub.get(x.subject_id)!.code,
          color: courseColor(sub.get(x.subject_id)!.name),
        }))
        .sort((p, q) => compareClassNames(p.className, q.className) || p.subjectName.localeCompare(q.subjectName));
      if (!cancelled) {
        setState({ loading: false, teacherId: t.id, teacherName: t.full_name, courses, lessons: (l.data ?? []) as Lesson[] });
      }
    })();
    return () => { cancelled = true; };
  }, [user]);

  return state;
}

/** Today as the timetable counts days (1 = Monday … 5 = Friday), or null at the weekend. */
export function todayIndex(d = new Date()) {
  const n = d.getDay();
  return n >= 1 && n <= 5 ? n : null;
}

export const hhmm = (t: string) => t.slice(0, 5);
export const localISODate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
