import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { crestBytes, safe } from "@/lib/report-pdf";

/*
 * HR letters and payslips from fixed templates. Everything is filled in from the options the
 * administrator picks, so no drafting service or API key is needed. The administrator can still
 * edit the wording before sending.
 */

export type LetterKind = "employment" | "appointment" | "promotion" | "warning" | "termination" | "payslip";

export const LETTER_KINDS: { value: LetterKind; label: string; help: string }[] = [
  { value: "employment", label: "Employment letter", help: "Offer of employment with position, salary, subjects and classes." },
  { value: "appointment", label: "Appointment letter", help: "Confirms an appointment to a role, e.g. head of department." },
  { value: "promotion", label: "Promotion letter", help: "New position and salary from a date." },
  { value: "warning", label: "Warning letter", help: "A formal warning with the reason." },
  { value: "termination", label: "Termination letter", help: "Ends employment, with reasons and the last working day." },
  { value: "payslip", label: "Payslip", help: "Monthly pay statement with allowances and deductions." },
];

export const CONTRACT_TYPES = ["Permanent", "Fixed-term contract", "Probation", "Part-time", "National Service"];

export const TERMINATION_REASONS = [
  "Resignation accepted",
  "End of fixed-term contract",
  "Misconduct",
  "Poor performance after warnings",
  "Persistent lateness or absenteeism",
  "Redundancy (restructuring)",
  "Failure to complete probation",
  "Breach of school policy",
];

export const WARNING_REASONS = [
  "Lateness",
  "Absence without permission",
  "Failure to submit scores or lesson notes on time",
  "Misconduct",
  "Poor performance",
  "Breach of school policy",
];

export type MoneyLine = { label: string; amount: number };

export type LetterDetails = {
  kind: LetterKind;
  date: string; // yyyy-mm-dd
  staff: { name: string; employee_id?: string | null; email?: string | null; address?: string | null };
  position?: string;
  salary?: number | null;
  previous_position?: string | null;
  previous_salary?: number | null;
  start_date?: string;
  contract_type?: string;
  contract_end?: string;
  probation_months?: number;
  subjects?: string[];
  classes?: string[];
  reasons?: string[];
  other_reason?: string;
  last_day?: string;
  notice?: string;
  // Payslip
  month?: string; // yyyy-mm
  basic?: number;
  allowances?: MoneyLine[];
  deductions?: MoneyLine[];
};

const SCHOOL = "Dewar's School";
export const cedi = (n: number | null | undefined) =>
  `GH₵ ${Number(n ?? 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const longDate = (iso?: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
export const monthLabel = (ym?: string) =>
  ym ? new Date(`${ym}-15T12:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : "";
const list = (xs: string[] | undefined) => {
  const a = (xs ?? []).filter(Boolean);
  if (a.length <= 1) return a.join("");
  return `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
};

export function payslipTotals(d: Pick<LetterDetails, "basic" | "allowances" | "deductions">) {
  const allowances = (d.allowances ?? []).reduce((a, x) => a + Number(x.amount || 0), 0);
  const gross = Number(d.basic || 0) + allowances;
  const deductions = (d.deductions ?? []).reduce((a, x) => a + Number(x.amount || 0), 0);
  return { allowances, gross, deductions, net: gross - deductions };
}

/** Subject line and body text for a letter. Payslips have a subject only; the PDF draws the table. */
export function draftLetter(d: LetterDetails): { subject: string; body: string } {
  const first = d.staff.name.split(" ")[0] || d.staff.name;
  const sign = `Yours faithfully,\n\n\n______________________\nHead Teacher\nFor and on behalf of ${SCHOOL}`;
  const p: string[] = [];

  switch (d.kind) {
    case "employment": {
      p.push(`Dear ${d.staff.name},`);
      p.push(
        `We are pleased to offer you employment at ${SCHOOL} as ${d.position || "a Teacher"}, starting on ${longDate(d.start_date) || "a date to be agreed"}.`,
      );
      const teach: string[] = [];
      if (d.subjects?.length) teach.push(`You will teach ${list(d.subjects)}`);
      if (d.classes?.length) teach.push(`${teach.length ? "in" : "You will be assigned to"} ${list(d.classes)}`);
      if (teach.length) p.push(`${teach.join(" ")}. Your timetable will be shared with you through the school portal.`);
      if (d.salary) p.push(`Your gross monthly salary will be ${cedi(d.salary)}, paid at the end of each month, less statutory deductions (SSNIT and income tax).`);
      const c = d.contract_type || "Permanent";
      let terms = `This is a ${c.toLowerCase()} appointment`;
      if (d.contract_end) terms += ` ending on ${longDate(d.contract_end)}`;
      terms += ".";
      if (d.probation_months) terms += ` The first ${d.probation_months} month${d.probation_months === 1 ? "" : "s"} will be a probation period, after which your appointment will be reviewed.`;
      p.push(terms);
      p.push(
        "You will be expected to record attendance, weekly class scores and end-of-term examination scores on the school portal, and to follow the school's code of conduct.",
      );
      p.push("Please sign and return a copy of this letter to confirm that you accept this offer. We look forward to working with you.");
      return { subject: `Offer of employment: ${d.position || "Teacher"}`, body: [...p, sign].join("\n\n") };
    }
    case "appointment": {
      p.push(`Dear ${first},`);
      p.push(`I am pleased to inform you that you have been appointed ${d.position || "to a new role"} with effect from ${longDate(d.start_date || d.date)}.`);
      if (d.subjects?.length || d.classes?.length)
        p.push(`In this role you will be responsible for ${[list(d.subjects), d.classes?.length ? `in ${list(d.classes)}` : ""].filter(Boolean).join(" ")}.`);
      if (d.salary) p.push(`Your monthly salary will be ${cedi(d.salary)}.`);
      p.push("Congratulations on your appointment. We trust you will carry out these duties with dedication.");
      return { subject: `Appointment as ${d.position || "staff"}`, body: [...p, sign].join("\n\n") };
    }
    case "promotion": {
      p.push(`Dear ${first},`);
      p.push(
        `In recognition of your hard work and commitment, I am pleased to inform you that you have been promoted${d.previous_position ? ` from ${d.previous_position}` : ""} to ${d.position || "a new position"}, with effect from ${longDate(d.start_date || d.date)}.`,
      );
      if (d.salary)
        p.push(`Your monthly salary will increase${d.previous_salary ? ` from ${cedi(d.previous_salary)}` : ""} to ${cedi(d.salary)} from the same date.`);
      p.push("Congratulations. We look forward to your continued contribution to the school.");
      return { subject: `Promotion to ${d.position || "a new position"}`, body: [...p, sign].join("\n\n") };
    }
    case "warning": {
      const why = [...(d.reasons ?? []), d.other_reason?.trim()].filter(Boolean) as string[];
      p.push(`Dear ${d.staff.name},`);
      p.push(`This letter is a formal warning concerning ${why.length ? list(why.map((x) => x.toLowerCase())) : "your conduct"}.`);
      if (d.other_reason?.trim() && !d.reasons?.length) p.push(d.other_reason.trim());
      p.push(
        "You are expected to improve immediately. A copy of this letter will be kept on your staff file. Further occurrences may lead to more serious disciplinary action, including termination of employment.",
      );
      p.push("If you wish to respond, please do so in writing to the Head Teacher within five working days.");
      return { subject: "Formal warning", body: [...p, sign].join("\n\n") };
    }
    case "termination": {
      const why = [...(d.reasons ?? []), d.other_reason?.trim()].filter(Boolean) as string[];
      p.push(`Dear ${d.staff.name},`);
      p.push(
        `This letter is to inform you that your employment with ${SCHOOL}${d.position ? ` as ${d.position}` : ""} will end, with your last working day being ${longDate(d.last_day || d.date)}.`,
      );
      if (why.length) p.push(`This decision has been made for the following reason${why.length === 1 ? "" : "s"}:\n${why.map((r) => `  •  ${r}`).join("\n")}`);
      if (d.notice) p.push(`Notice: ${d.notice}`);
      p.push(
        "Any salary and entitlements due to you up to your last working day will be paid in your final salary. Please return all school property, keys, books and records to the school office before you leave, and hand over your class records.",
      );
      p.push("We thank you for your service to the school and wish you well in the future.");
      return { subject: "Termination of employment", body: [...p, sign].join("\n\n") };
    }
    case "payslip":
      return { subject: `Payslip for ${monthLabel(d.month)}`, body: "" };
  }
}

// ---------------- PDF ----------------

const NAVY = rgb(0x24 / 255, 0x31 / 255, 0x8f / 255);
const INK = rgb(0x1b / 255, 0x1f / 255, 0x2a / 255);
const MUTED = rgb(0x5b / 255, 0x61 / 255, 0x70 / 255);
const RULE = rgb(0xe3 / 255, 0xe0 / 255, 0xd8 / 255);
const PAPER = rgb(0xf6 / 255, 0xf5 / 255, 0xf1 / 255);
const money = (n: number) => `GHS ${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function letterFileName(d: Pick<LetterDetails, "kind" | "staff" | "month" | "date">) {
  const who = safe(d.staff.name).replace(/[^\w .-]/g, "").trim() || "Staff";
  const what = d.kind === "payslip" ? `Payslip ${monthLabel(d.month)}` : `${LETTER_KINDS.find((k) => k.value === d.kind)?.label ?? "Letter"} ${d.date}`;
  return `${who} - ${safe(what)}.pdf`;
}

/** An A4 PDF on the school letterhead: the letter text, or the payslip table. */
export async function buildLetterPdf(d: LetterDetails, subject: string, body: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(safe(`${subject} - ${d.staff.name}`));
  doc.setAuthor(SCHOOL);
  const page = doc.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  const M = 56;
  const W = width - M * 2;
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // The cedi sign isn't in the built-in PDF fonts, so it is written GHS.
  const clean = (s: string) => safe(s.replace(/₵/g, "S").replace(/•/g, "-"));
  const text = (pg: PDFPage, s: string, x: number, y: number, size: number, font: PDFFont, color = INK) =>
    pg.drawText(clean(s), { x, y, size, font, color });
  const right = (pg: PDFPage, s: string, xr: number, y: number, size: number, font: PDFFont, color = INK) =>
    text(pg, s, xr - font.widthOfTextAtSize(clean(s), size), y, size, font, color);
  const wrap = (s: string, size: number, font: PDFFont, max: number) => {
    const out: string[] = [];
    for (const raw of s.split("\n")) {
      const para = clean(raw);
      let line = "";
      for (const word of para.split(/( +)/)) {
        const t = line + word;
        if (font.widthOfTextAtSize(t, size) > max && line.trim()) {
          out.push(line.trimEnd());
          line = word.trimStart();
        } else line = t;
      }
      out.push(line);
    }
    return out;
  };

  // Letterhead
  page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: NAVY });
  let y = height - 40;
  const img = await crestBytes();
  let tx = M;
  if (img) {
    page.drawImage(await doc.embedJpg(img), { x: M, y: y - 50, width: 56, height: 56 });
    tx = M + 68;
  }
  text(page, SCHOOL, tx, y - 14, 21, serif);
  text(page, "TRUTH & VIRTUE", tx, y - 29, 8, bold, MUTED);
  y -= 66;
  page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.8, color: RULE });
  y -= 26;

  if (d.kind === "payslip") {
    text(page, "PAYSLIP", M, y, 16, serif, NAVY);
    right(page, monthLabel(d.month), width - M, y, 12, bold);
    y -= 26;
    const info: [string, string][] = [
      ["EMPLOYEE", d.staff.name],
      ["STAFF ID", d.staff.employee_id || "-"],
      ["POSITION", d.position || "-"],
      ["PAY DATE", longDate(d.date)],
    ];
    page.drawRectangle({ x: M, y: y - 44, width: W, height: 44, color: PAPER });
    info.forEach(([k, v], i) => {
      const x = M + 12 + i * (W / 4);
      text(page, k, x, y - 16, 7, bold, MUTED);
      text(page, v.length > 26 ? `${v.slice(0, 25)}...` : v, x, y - 31, 9.5, sans);
    });
    y -= 70;

    const t = payslipTotals(d);
    const section = (title: string, rows: MoneyLine[], totalLabel: string, total: number) => {
      text(page, title, M, y, 9, bold, MUTED);
      y -= 8;
      page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.6, color: RULE });
      y -= 16;
      for (const r of rows) {
        text(page, r.label, M + 4, y, 10.5, sans);
        right(page, money(r.amount), width - M - 4, y, 10.5, sans);
        y -= 18;
      }
      if (rows.length === 0) {
        text(page, "None", M + 4, y, 10.5, sans, MUTED);
        y -= 18;
      }
      page.drawLine({ start: { x: M, y: y + 10 }, end: { x: width - M, y: y + 10 }, thickness: 0.6, color: RULE });
      text(page, totalLabel, M + 4, y - 4, 10.5, bold);
      right(page, money(total), width - M - 4, y - 4, 10.5, bold);
      y -= 34;
    };
    section("EARNINGS", [{ label: "Basic salary", amount: Number(d.basic || 0) }, ...(d.allowances ?? [])], "Gross pay", t.gross);
    section("DEDUCTIONS", d.deductions ?? [], "Total deductions", t.deductions);
    page.drawRectangle({ x: M, y: y - 14, width: W, height: 38, color: NAVY });
    text(page, "NET PAY", M + 14, y, 12, bold, rgb(1, 1, 1));
    right(page, money(t.net), width - M - 14, y, 14, bold, rgb(1, 1, 1));
    y -= 60;
    for (const line of wrap("This payslip is confidential. Please report any error to the school office within seven days.", 9, sans, W))
      (text(page, line, M, y, 9, sans, MUTED), (y -= 13));
  } else {
    right(page, longDate(d.date), width - M, y, 10.5, sans);
    y -= 22;
    for (const line of [d.staff.name, d.staff.address || ""].filter(Boolean)) (text(page, line, M, y, 10.5, sans), (y -= 15));
    y -= 14;
    for (const line of wrap(subject.toUpperCase(), 11, bold, W)) (text(page, line, M, y, 11, bold), (y -= 16));
    y -= 10;
    for (const line of wrap(body, 10.5, sans, W)) {
      if (y < 80) break;
      text(page, line, M, y, 10.5, sans);
      y -= line ? 15.5 : 9;
    }
  }

  page.drawLine({ start: { x: M, y: 48 }, end: { x: width - M, y: 48 }, thickness: 0.6, color: RULE });
  text(page, `${SCHOOL}  ·  Truth & Virtue`, M, 34, 8, sans, MUTED);
  return doc.save();
}

export function downloadBytes(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
