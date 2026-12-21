/**
 * School-day layout and the automatic timetable builder.
 *
 * The builder places every assigned lesson (class + subject + teacher) into the week so that
 * no class has two lessons at once and no teacher is in two places at once. Subjects are spread
 * across the week, and each class's days are kept evenly loaded.
 */

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri"];

export type DayPlan = {
  start: string; // "08:00"
  periodMinutes: number;
  periodsPerDay: number;
  breaks: { afterPeriod: number; minutes: number; label: string }[];
};

export const DEFAULT_PLAN: DayPlan = {
  start: "08:00",
  periodMinutes: 40,
  periodsPerDay: 8,
  breaks: [
    { afterPeriod: 3, minutes: 20, label: "Break" },
    { afterPeriod: 6, minutes: 40, label: "Lunch" },
  ],
};

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export type Row =
  | { kind: "period"; period: number; start: string; end: string }
  | { kind: "break"; label: string; start: string; end: string };

/** The day as a list of periods and breaks with clock times. */
export function dayRows(plan: DayPlan): Row[] {
  const rows: Row[] = [];
  let t = toMin(plan.start);
  for (let p = 0; p < plan.periodsPerDay; p++) {
    rows.push({ kind: "period", period: p, start: toTime(t), end: toTime(t + plan.periodMinutes) });
    t += plan.periodMinutes;
    for (const b of plan.breaks) {
      if (b.afterPeriod === p + 1 && p + 1 < plan.periodsPerDay && b.minutes > 0) {
        rows.push({ kind: "break", label: b.label, start: toTime(t), end: toTime(t + b.minutes) });
        t += b.minutes;
      }
    }
  }
  return rows;
}

export const periodTimes = (plan: DayPlan) =>
  dayRows(plan).filter((r): r is Extract<Row, { kind: "period" }> => r.kind === "period");

/** Sensible weekly periods for common Ghanaian basic-school subjects. */
/** Periods a week per subject, close to the Ghana Education Service guide for basic schools. */
export function defaultPeriods(subjectName: string) {
  const n = subjectName.toLowerCase();
  if (/math|numeracy/.test(n)) return 5;
  if (/english|literacy/.test(n)) return 5;
  if (/^science|integrated science|general science/.test(n)) return 5;
  if (/social/.test(n)) return 4;
  if (/religious|r\.?m\.?e\b/.test(n)) return 2;
  if (/physical|p\.?e\.?\b/.test(n)) return 2;
  return 3;
}

export type Assignment = { classId: string; subjectId: string; teacherId: string };
export type Placed = Assignment & { day: number; period: number }; // day 0..4, period 0..n-1

export type BuildResult = {
  placed: Placed[];
  unplaced: Assignment[];
  issues: string[];
};

/** Small seeded random generator so a build can be repeated. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export function buildTimetable(input: {
  assignments: Assignment[];
  periodsPerWeek: Record<string, number>; // by subject id
  days?: number;
  periodsPerDay: number;
  attempts?: number;
  seed?: number;
  names?: { cls?: (id: string) => string; teacher?: (id: string) => string; subject?: (id: string) => string };
}): BuildResult {
  const D = input.days ?? 5;
  const P = input.periodsPerDay;
  const capacity = D * P;
  const nm = { cls: input.names?.cls ?? ((x: string) => x), teacher: input.names?.teacher ?? ((x: string) => x), subject: input.names?.subject ?? ((x: string) => x) };
  const issues: string[] = [];

  // One teacher per class+subject.
  const byCourse = new Map<string, Assignment>();
  for (const a of input.assignments) {
    const k = `${a.classId}|${a.subjectId}`;
    if (byCourse.has(k)) {
      if (byCourse.get(k)!.teacherId !== a.teacherId) {
        issues.push(`${nm.subject(a.subjectId)} in ${nm.cls(a.classId)} has more than one teacher; ${nm.teacher(byCourse.get(k)!.teacherId)} was used.`);
      }
      continue;
    }
    byCourse.set(k, a);
  }
  const courses = [...byCourse.values()];

  // Expand to individual lessons.
  let lessons: Assignment[] = [];
  for (const c of courses) {
    const n = Math.max(0, Math.round(input.periodsPerWeek[c.subjectId] ?? 0));
    for (let i = 0; i < n; i++) lessons.push(c);
  }

  // Loads that can never fit.
  const classLoad = new Map<string, number>();
  const teacherLoad = new Map<string, number>();
  for (const l of lessons) {
    classLoad.set(l.classId, (classLoad.get(l.classId) ?? 0) + 1);
    teacherLoad.set(l.teacherId, (teacherLoad.get(l.teacherId) ?? 0) + 1);
  }
  for (const [c, n] of classLoad) if (n > capacity) issues.push(`${nm.cls(c)} needs ${n} periods but the week only has ${capacity}. Reduce some subjects' periods.`);
  for (const [t, n] of teacherLoad) if (n > capacity) issues.push(`${nm.teacher(t)} would teach ${n} periods but the week only has ${capacity}. Share some classes with another teacher.`);

  const maxPerDay = (subjectId: string) => Math.max(1, Math.ceil((input.periodsPerWeek[subjectId] ?? 1) / D));

  let best: { placed: Placed[]; unplaced: Assignment[] } | null = null;
  const attempts = input.attempts ?? 40;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const rand = rng((input.seed ?? 20261221) + attempt * 7919);
    const classAt = new Map<string, Placed | undefined>(); // `${class}|${d}|${p}`
    const teacherAt = new Map<string, Placed | undefined>(); // `${teacher}|${d}|${p}`
    const subjDay = new Map<string, number>(); // `${class}|${subject}|${d}`
    const classDay = new Map<string, number>(); // `${class}|${d}`
    const placed: Placed[] = [];
    const unplaced: Assignment[] = [];

    const ck = (c: string, d: number, p: number) => `${c}|${d}|${p}`;
    const inc = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

    const put = (x: Placed) => {
      classAt.set(ck(x.classId, x.day, x.period), x);
      teacherAt.set(ck(x.teacherId, x.day, x.period), x);
      inc(subjDay, `${x.classId}|${x.subjectId}|${x.day}`, 1);
      inc(classDay, `${x.classId}|${x.day}`, 1);
    };
    const take = (x: Placed) => {
      classAt.delete(ck(x.classId, x.day, x.period));
      teacherAt.delete(ck(x.teacherId, x.day, x.period));
      inc(subjDay, `${x.classId}|${x.subjectId}|${x.day}`, -1);
      inc(classDay, `${x.classId}|${x.day}`, -1);
    };
    const fits = (l: Assignment, d: number, p: number) =>
      !classAt.get(ck(l.classId, d, p)) &&
      !teacherAt.get(ck(l.teacherId, d, p)) &&
      (subjDay.get(`${l.classId}|${l.subjectId}|${d}`) ?? 0) < maxPerDay(l.subjectId);

    // Hardest first: busiest teachers and classes, then random.
    const order = lessons
      .map((l) => ({ l, k: (teacherLoad.get(l.teacherId) ?? 0) * 1000 + (classLoad.get(l.classId) ?? 0) + rand() }))
      .sort((a, b) => b.k - a.k)
      .map((x) => x.l);

    for (const l of order) {
      let bestSlot: [number, number] | null = null;
      let bestScore = Infinity;
      for (let d = 0; d < D; d++) {
        for (let p = 0; p < P; p++) {
          if (!fits(l, d, p)) continue;
          const score =
            (subjDay.get(`${l.classId}|${l.subjectId}|${d}`) ?? 0) * 20 + // spread the subject over the week
            (classDay.get(`${l.classId}|${d}`) ?? 0) * 2 + // keep the class's days even
            rand() * 3;
          if (score < bestScore) { bestScore = score; bestSlot = [d, p]; }
        }
      }
      if (bestSlot) {
        const x = { ...l, day: bestSlot[0], period: bestSlot[1] };
        put(x); placed.push(x);
        continue;
      }

      // Repair: free a slot by moving one lesson that blocks it.
      let done = false;
      for (let d = 0; d < D && !done; d++) {
        for (let p = 0; p < P && !done; p++) {
          if ((subjDay.get(`${l.classId}|${l.subjectId}|${d}`) ?? 0) >= maxPerDay(l.subjectId)) continue;
          const blockers = [classAt.get(ck(l.classId, d, p)), teacherAt.get(ck(l.teacherId, d, p))].filter(Boolean) as Placed[];
          const unique = [...new Set(blockers)];
          if (unique.length !== 1) continue;
          const b = unique[0];
          take(b);
          // the blocked slot must now be free for l
          if (!fits(l, d, p)) { put(b); continue; }
          // put l there provisionally so b can't come back to the same slot
          const x = { ...l, day: d, period: p };
          put(x);
          let moved = false;
          for (let d2 = 0; d2 < D && !moved; d2++) {
            for (let p2 = 0; p2 < P && !moved; p2++) {
              if (fits(b, d2, p2)) {
                b.day = d2; b.period = p2;
                put(b);
                moved = true;
              }
            }
          }
          if (moved) { placed.push(x); done = true; }
          else { take(x); put(b); }
        }
      }
      if (!done) unplaced.push(l);
    }

    if (!best || unplaced.length < best.unplaced.length) best = { placed: placed.map((x) => ({ ...x })), unplaced };
    if (unplaced.length === 0) break;
  }

  if (best && best.unplaced.length) {
    const counts = new Map<string, number>();
    for (const u of best.unplaced) {
      const k = `${nm.subject(u.subjectId)} in ${nm.cls(u.classId)} (${nm.teacher(u.teacherId)})`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [k, n] of counts) issues.push(`Could not fit ${n} period${n === 1 ? "" : "s"} of ${k} without a clash.`);
  }
  return { placed: best?.placed ?? [], unplaced: best?.unplaced ?? [], issues };
}

/** Lessons that overlap for the same teacher or the same class. Times are "HH:MM[:SS]". */
export function findClashes<T extends { id?: string; class_id: string; teacher_id: string | null; day_of_week: number; start_time: string; end_time: string }>(rows: T[]) {
  const clashes: [T, T, "teacher" | "class"][] = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      if (a.day_of_week !== b.day_of_week) continue;
      if (!(toMin(a.start_time) < toMin(b.end_time) && toMin(b.start_time) < toMin(a.end_time))) continue;
      if (a.class_id === b.class_id) clashes.push([a, b, "class"]);
      else if (a.teacher_id && a.teacher_id === b.teacher_id) clashes.push([a, b, "teacher"]);
    }
  }
  return clashes;
}

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  toMin(aStart) < toMin(bEnd) && toMin(bStart) < toMin(aEnd);
