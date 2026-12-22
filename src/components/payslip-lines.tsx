import { cedi, payslipTotals, type LetterDetails } from "@/lib/hr-letters";

export function MoneyLineRow({ l, v, strong }: { l: string; v: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between tabular-nums ${strong ? "font-semibold" : ""}`}>
      <span>{l}</span>
      <span>{v < 0 ? `− ${cedi(-v)}` : cedi(v)}</span>
    </div>
  );
}

/** Earnings, deductions and net pay of a payslip. */
export function PayslipLines({ d }: { d: LetterDetails }) {
  const t = payslipTotals(d);
  return (
    <div className="text-sm space-y-1.5">
      <MoneyLineRow l="Basic salary" v={Number(d.basic ?? 0)} />
      {(d.allowances ?? []).map((a, i) => <MoneyLineRow key={i} l={a.label} v={a.amount} />)}
      <MoneyLineRow l="Gross pay" v={t.gross} strong />
      {(d.deductions ?? []).map((x, i) => <MoneyLineRow key={i} l={x.label} v={-x.amount} />)}
      <div className="border-t pt-1.5"><MoneyLineRow l="Net pay" v={t.net} strong /></div>
    </div>
  );
}
