import { DAY_SHORT, DAY_NAMES } from "@/lib/timetable";
import { hhmm, todayIndex } from "@/lib/courses";

export type GridLesson = {
  key: string;
  day_of_week: number; // 1..5
  start_time: string;
  end_time: string;
  title: string;
  subtitle?: string;
  color?: string;
  href?: string;
  onRemove?: () => void;
};

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/**
 * A week laid out as a school timetable: days across, periods down. The rows come from the
 * lessons' own times, and gaps between periods are shown as breaks.
 */
export function WeekGrid({ lessons, emptyText = "No lessons yet.", compact = false }: { lessons: GridLesson[]; emptyText?: string; compact?: boolean }) {
  if (lessons.length === 0) {
    return <div className="bg-card border rounded-md p-10 text-center text-muted-foreground text-sm">{emptyText}</div>;
  }

  const slots = [...new Map(lessons.map((l) => [`${hhmm(l.start_time)}-${hhmm(l.end_time)}`, { start: hhmm(l.start_time), end: hhmm(l.end_time) }])).values()].sort(
    (a, b) => toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end),
  );
  const rows: ({ kind: "slot"; start: string; end: string } | { kind: "gap"; start: string; end: string })[] = [];
  slots.forEach((s, i) => {
    const prev = slots[i - 1];
    if (prev && toMin(s.start) > toMin(prev.end)) rows.push({ kind: "gap", start: prev.end, end: s.start });
    rows.push({ kind: "slot", ...s });
  });
  const today = todayIndex();

  return (
    <div className="bg-card border rounded-md overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px] min-w-[720px] table-fixed">
          <colgroup>
            <col className="w-[92px]" />
            {DAY_SHORT.map((d) => <col key={d} />)}
          </colgroup>
          <thead>
            <tr className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="p-2.5 text-left font-medium">Time</th>
              {DAY_NAMES.map((d, i) => (
                <th key={d} className={`p-2.5 text-left font-medium border-l ${today === i + 1 ? "text-primary" : ""}`}>
                  {d}{today === i + 1 && <span className="ml-1.5 normal-case tracking-normal text-[10px] font-semibold">today</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              r.kind === "gap" ? (
                <tr key={"g" + r.start} className="bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(27,31,42,0.035)_6px_12px)]">
                  <td className="px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums border-t">{r.start}</td>
                  <td colSpan={5} className="px-2.5 py-1 text-[11px] text-muted-foreground border-t border-l">
                    Break · {toMin(r.end) - toMin(r.start)} min
                  </td>
                </tr>
              ) : (
                <tr key={r.start + r.end}>
                  <td className="px-2.5 py-2 align-top border-t tabular-nums">
                    <div className="font-medium">{r.start}</div>
                    <div className="text-[11px] text-muted-foreground">{r.end}</div>
                  </td>
                  {DAY_SHORT.map((_, i) => {
                    const here = lessons.filter((l) => l.day_of_week === i + 1 && hhmm(l.start_time) === r.start && hhmm(l.end_time) === r.end);
                    return (
                      <td key={i} className={`p-1 align-top border-t border-l ${today === i + 1 ? "bg-primary/[0.03]" : ""}`}>
                        {here.map((l) => <Cell key={l.key} l={l} compact={compact} />)}
                      </td>
                    );
                  })}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cell({ l, compact }: { l: GridLesson; compact: boolean }) {
  const color = l.color ?? "#24318f";
  const inner = (
    <>
      <div className="font-semibold truncate" style={{ color }}>{l.title}</div>
      {l.subtitle && !compact && <div className="text-[11px] text-muted-foreground truncate">{l.subtitle}</div>}
    </>
  );
  return (
    <div className="group relative rounded-[3px] border-l-[3px] bg-[#f8f7f4] px-2 py-1.5 mb-1 last:mb-0" style={{ borderLeftColor: color }}>
      {l.href ? <a href={l.href} className="block hover:underline">{inner}</a> : inner}
      {l.onRemove && (
        <button
          onClick={l.onRemove}
          title="Remove lesson"
          className="absolute top-1 right-1 hidden group-hover:flex size-5 items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-card"
        >
          ×
        </button>
      )}
    </div>
  );
}
