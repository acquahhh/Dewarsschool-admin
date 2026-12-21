/**
 * School order for class names: Creche → Nursery → KG → Primary/Basic → JHS → SHS.
 * Unknown names go last, alphabetically. Numbers sort numerically (Primary 2 before Primary 10).
 */
const STAGES: [RegExp, number][] = [
  [/^(creche|cr[eè]che|playgroup|pre-?school)/i, 0],
  [/^(nursery|n\s?\d)/i, 1],
  [/^(kg|kindergarten|k\s?\d)/i, 2],
  [/^(primary|basic|class|p\s?\d)/i, 3],
  [/^(jhs|junior|j\.?h\.?s|form)/i, 4],
  [/^(shs|senior)/i, 5],
];

export function classRank(name: string): [number, number, string] {
  const n = name.trim();
  const stage = STAGES.find(([re]) => re.test(n))?.[1] ?? 99;
  const num = Number(n.match(/\d+/)?.[0] ?? 0);
  return [stage, num, n.toLowerCase()];
}

export function compareClassNames(a: string, b: string) {
  const [sa, na, ta] = classRank(a);
  const [sb, nb, tb] = classRank(b);
  return sa - sb || na - nb || ta.localeCompare(tb);
}

export function sortClasses<T extends { name?: string | null }>(rows: T[] | null | undefined): T[] {
  return [...(rows ?? [])].sort((a, b) => compareClassNames(a.name ?? "", b.name ?? ""));
}
