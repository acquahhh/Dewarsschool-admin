/** Shared rules for results and report cards. The database applies the same rules. */

export const CA_MAX = 40; // class assessment, filled from the weekly scores
export const EXAM_MAX = 60; // end-of-term exam
export const DEFAULT_WEEKLY_MAX = 10;
export const MAX_WEEKS = 20;

export const TERMS = [
  { value: "T1", label: "Term 1" },
  { value: "T2", label: "Term 2" },
  { value: "T3", label: "Term 3" },
] as const;

/** The term in progress, from the Ghanaian basic-school calendar: Sep–Dec, Jan–Apr, May–Aug. */
export function currentTerm(d = new Date()) {
  const m = d.getMonth();
  return m >= 8 ? "T1" : m <= 3 ? "T2" : "T3";
}

export const termLabel = (t: string) => TERMS.find((x) => x.value === t)?.label ?? t;

export function gradeOf(total: number) {
  if (total >= 80) return "A";
  if (total >= 70) return "B";
  if (total >= 60) return "C";
  if (total >= 50) return "D";
  if (total >= 40) return "E";
  return "F";
}

export const GRADE_MEANING: Record<string, string> = {
  A: "Excellent",
  B: "Very good",
  C: "Good",
  D: "Credit",
  E: "Pass",
  F: "Fail",
};

/**
 * The school year runs September to August and is named by the year it starts:
 * "2026" is the 2026/27 school year, so January to August 2027 still belong to "2026".
 */
export function currentAcademicYear(d = new Date()) {
  return String(d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1);
}
export const academicYearLabel = (y: string | number) => `${y}/${String(Number(y) + 1).slice(2)}`;

/** Years offered in the term picker: this year and the five before it, so old report cards stay reachable. */
export function yearOptions() {
  const y = Number(currentAcademicYear());
  return Array.from({ length: 6 }, (_, i) => String(y - i));
}

/** Class assessment out of CA_MAX from weekly scores: the average percentage, scaled. */
export function caFromWeekly(rows: { score: number; max_score: number }[]) {
  if (rows.length === 0) return null;
  const avg = rows.reduce((a, r) => a + r.score / r.max_score, 0) / rows.length;
  return Math.round(avg * CA_MAX * 100) / 100;
}

export type ResultStatus = "draft" | "submitted" | "approved" | "returned";

export type ResultRow = {
  id: string;
  student_id: string;
  subject_id: string;
  class_id: string | null;
  trimester: string;
  academic_year: string;
  class_assessment: number | null;
  exam_score: number | null;
  total_score: number | null;
  grade: string | null;
  teacher_remarks: string | null;
  principal_remarks: string | null;
  status?: ResultStatus;
};

export const statusOf = (r: { status?: string | null } | undefined): ResultStatus =>
  (r?.status as ResultStatus) ?? "draft";

/** Standard competition ranking ("1, 2, 2, 4") of values, highest first. */
export function rankMap<K>(entries: [K, number][]) {
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const out = new Map<K, number>();
  sorted.forEach(([k, v], i) => {
    const prev = sorted[i - 1];
    out.set(k, prev && prev[1] === v ? out.get(prev[0])! : i + 1);
  });
  return out;
}

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1);

/** True when Supabase says a table/column from the new migration doesn't exist yet. */
export function isSchemaMissing(err: { message?: string; code?: string } | null | undefined) {
  if (!err) return false;
  return (
    err.code === "PGRST205" ||
    err.code === "42P01" ||
    err.code === "42703" ||
    /could not find the table|does not exist|schema cache/i.test(err.message ?? "")
  );
}
