import { Search, X } from "lucide-react";

/** True when the student's name or student ID contains every word typed. */
export function matchesStudent(query: string, s: { full_name?: string | null; student_id?: string | null } | undefined) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  if (!s) return false;
  const hay = `${s.full_name ?? ""} ${s.student_id ?? ""}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function SearchBox({
  value,
  onChange,
  placeholder = "Search students by name or ID",
  className = "",
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input
        type="search"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full h-10 pl-9 pr-8 rounded-md border border-input bg-card text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
