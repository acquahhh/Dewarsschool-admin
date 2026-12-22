import type { Sub } from "./types";

export function SubjectPicker({ subjects, value, onChange }: { subjects: Sub[]; value: string; onChange: (id: string) => void }) {
  if (subjects.length === 1) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-medium text-muted-foreground">Subject</span>
        <span className="h-10 flex items-center font-medium">{subjects[0].name}</span>
      </div>
    );
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[12px] font-medium text-muted-foreground">Subject</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 px-3 rounded-md border border-input bg-card min-w-52"
      >
        {subjects.length === 0 && <option value="">No subjects assigned</option>}
        {subjects.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    draft: ["Draft", "bg-muted text-muted-foreground"],
    submitted: ["Submitted", "bg-primary/10 text-primary"],
    approved: ["Approved", "bg-success/15 text-success"],
    returned: ["Returned", "bg-warning/15 text-warning"],
  };
  const [label, cls] = map[status] ?? map.draft;
  return <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded ${cls}`}>{label}</span>;
}
