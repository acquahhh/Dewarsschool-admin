import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ReportCardData } from "@/components/results/report-card";
import { CA_MAX, EXAM_MAX, GRADE_MEANING, ordinal, termLabel } from "@/lib/results";

/*
 * The report card as an A4 PDF, built in the browser (the server plan has too little CPU time
 * to make PDFs). Used for sending to parents and for the Download PDF button on the report page.
 */

const NAVY = rgb(0x24 / 255, 0x31 / 255, 0x8f / 255);
const INK = rgb(0x1b / 255, 0x1f / 255, 0x2a / 255);
const MUTED = rgb(0x5b / 255, 0x61 / 255, 0x70 / 255);
const RULE = rgb(0xe3 / 255, 0xe0 / 255, 0xd8 / 255);
const PAPER = rgb(0xf6 / 255, 0xf5 / 255, 0xf1 / 255);

let crest: Promise<ArrayBuffer | null> | null = null;
export function crestBytes() {
  crest ??= fetch("/dewars-crest-pdf.jpg").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  return crest;
}

/** The built-in PDF fonts only cover Western European letters; swap anything else. */
export const safe = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ɛƐ]/g, "e")
    .replace(/[ɔƆ]/g, "o")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "");

const fmt = (n: number | null | undefined) => (n == null ? "-" : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

export function reportFileName(d: Pick<ReportCardData, "student" | "trimester" | "academic_year">) {
  return `${safe(d.student.full_name).replace(/[^\w .-]/g, "").trim() || "Student"} - ${termLabel(d.trimester)} ${d.academic_year} report card.pdf`;
}

export async function buildReportPdf(data: ReportCardData, opts: { link?: string } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${safe(data.student.full_name)} - ${termLabel(data.trimester)} ${data.academic_year} report card`);
  doc.setAuthor("Dewar's School");
  doc.setCreator("Dewar's School portal");

  const page = doc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const M = 42; // margin
  const W = width - M * 2;

  const text = (p: PDFPage, s: string, x: number, y: number, size: number, font: PDFFont, color = INK) =>
    p.drawText(safe(s), { x, y, size, font, color });
  const textRight = (p: PDFPage, s: string, xRight: number, y: number, size: number, font: PDFFont, color = INK) => {
    const t = safe(s);
    p.drawText(t, { x: xRight - font.widthOfTextAtSize(t, size), y, size, font, color });
  };
  const textCenter = (p: PDFPage, s: string, xMid: number, y: number, size: number, font: PDFFont, color = INK) => {
    const t = safe(s);
    p.drawText(t, { x: xMid - font.widthOfTextAtSize(t, size) / 2, y, size, font, color });
  };
  /** Cut text to fit a width, adding an ellipsis. */
  const fit = (s: string, font: PDFFont, size: number, max: number) => {
    let t = safe(s);
    if (font.widthOfTextAtSize(t, size) <= max) return t;
    while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > max) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };
  /** Wrap text into lines that fit a width. */
  const wrap = (s: string, font: PDFFont, size: number, max: number) => {
    const words = safe(s).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > max && line) { lines.push(line); line = w; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };

  // ---- Top band and header
  page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: NAVY });
  let y = height - 40;
  const img = await crestBytes();
  let tx = M;
  if (img) {
    const jpg = await doc.embedJpg(img);
    page.drawImage(jpg, { x: M, y: y - 52, width: 60, height: 60 });
    tx = M + 74;
  }
  text(page, "Dewar's School", tx, y - 12, 22, serif);
  text(page, "TRUTH & VIRTUE", tx, y - 27, 8, bold, MUTED);
  text(page, `Terminal report  ·  ${termLabel(data.trimester)}  ·  ${data.academic_year}`, tx, y - 45, 11, sans);
  y -= 70;
  page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.8, color: RULE });

  // ---- Student details
  const rows = data.results;
  const totals = rows.map((r) => Number(r.total ?? 0));
  const average = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
  const info: [string, string][] = [
    ["STUDENT", data.student.full_name],
    ["STUDENT ID", data.student.student_id],
    ["CLASS", data.student.class_name ?? "-"],
    ["POSITION IN CLASS", data.overall_position ? `${ordinal(data.overall_position)} of ${data.class_size}` : "-"],
  ];
  page.drawRectangle({ x: M, y: y - 50, width: W, height: 50, color: PAPER });
  const colW = W / 4;
  info.forEach(([label, value], i) => {
    const x = M + 12 + i * colW;
    text(page, label, x, y - 18, 7, bold, MUTED);
    page.drawText(fit(value, i === 0 ? bold : sans, 11, colW - 18), { x, y: y - 35, size: 11, font: i === 0 ? bold : sans, color: INK });
  });
  y -= 50;

  // ---- Results table
  y -= 22;
  const cols = [
    { label: "SUBJECT", w: 0.31, align: "left" as const },
    { label: `CLASS (${CA_MAX})`, w: 0.1, align: "right" as const },
    { label: `EXAM (${EXAM_MAX})`, w: 0.1, align: "right" as const },
    { label: "TOTAL", w: 0.09, align: "right" as const },
    { label: "GRADE", w: 0.08, align: "center" as const },
    { label: "POSITION", w: 0.1, align: "center" as const },
    { label: "REMARKS", w: 0.22, align: "left" as const },
  ];
  const xs: number[] = [];
  let cx = M;
  for (const c of cols) { xs.push(cx); cx += c.w * W; }
  const cell = (i: number, s: string, yy: number, font: PDFFont, size: number, color = INK) => {
    const c = cols[i];
    const pad = 7;
    const w = c.w * W;
    if (c.align === "left") page.drawText(fit(s, font, size, w - pad * 2), { x: xs[i] + pad, y: yy, size, font, color });
    else if (c.align === "right") textRight(page, s, xs[i] + w - pad, yy, size, font, color);
    else textCenter(page, s, xs[i] + w / 2, yy, size, font, color);
  };

  page.drawRectangle({ x: M, y: y - 22, width: W, height: 22, color: PAPER });
  cols.forEach((c, i) => cell(i, c.label, y - 14.5, bold, 7, MUTED));
  y -= 22;

  const rowH = Math.min(26, Math.max(17, (y - 250) / Math.max(rows.length + 1, 1)));
  const sorted = [...rows].sort((a, b) => a.subject.localeCompare(b.subject));
  for (const r of sorted) {
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.5, color: RULE });
    const yy = y - rowH / 2 - 3.5;
    cell(0, r.subject, yy, sans, 9.5);
    cell(1, fmt(r.class_assessment), yy, sans, 10);
    cell(2, fmt(r.exam_score), yy, sans, 10);
    cell(3, fmt(r.total), yy, bold, 10);
    cell(4, r.grade ?? "-", yy, bold, 10, NAVY);
    cell(5, r.position ? `${ordinal(r.position)}${r.of ? ` / ${r.of}` : ""}` : "-", yy, sans, 9, MUTED);
    const remark = wrap(r.remarks || (r.grade ? GRADE_MEANING[r.grade] ?? "" : ""), sans, 8, cols[6].w * W - 14);
    if (remark.length > 1 && rowH >= 21) {
      page.drawText(remark[0], { x: xs[6] + 7, y: yy + 4.5, size: 8, font: sans, color: MUTED });
      page.drawText(fit(remark.slice(1).join(" "), sans, 8, cols[6].w * W - 14), { x: xs[6] + 7, y: yy - 4.5, size: 8, font: sans, color: MUTED });
    } else cell(6, remark.join(" "), yy, sans, 8, MUTED);
    y -= rowH;
  }
  page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 1.2, color: INK });
  const yy = y - rowH / 2 - 3.5;
  cell(0, "Average", yy, bold, 10);
  cell(3, average == null ? "-" : average.toFixed(1), yy, bold, 10);
  y -= rowH + 4;
  page.drawLine({ start: { x: M, y: y + 4 }, end: { x: width - M, y: y + 4 }, thickness: 0.5, color: RULE });

  // ---- Grade key
  y -= 18;
  text(page, "GRADING", M, y, 7, bold, MUTED);
  const key = ["A 80-100 Excellent", "B 70-79 Very good", "C 60-69 Good", "D 50-59 Credit", "E 40-49 Pass", "F 0-39 Fail"];
  let kx = M + 52;
  for (const k of key) { text(page, k, kx, y, 8, sans, MUTED); kx += sans.widthOfTextAtSize(k, 8) + 14; }

  // ---- Remarks and signature
  y -= 30;
  text(page, "HEAD TEACHER'S REMARKS", M, y, 7, bold, MUTED);
  y -= 15;
  const remarks = wrap(data.principal_remarks || "-", sans, 10.5, W);
  for (const line of remarks.slice(0, 4)) { text(page, line, M, y, 10.5, sans); y -= 14; }

  const sigY = 120;
  page.drawLine({ start: { x: M, y: sigY }, end: { x: M + 180, y: sigY }, thickness: 0.6, color: INK });
  text(page, "Head teacher", M, sigY - 13, 8.5, sans, MUTED);
  page.drawLine({ start: { x: width - M - 180, y: sigY }, end: { x: width - M, y: sigY }, thickness: 0.6, color: INK });
  text(page, "Date", width - M - 180, sigY - 13, 8.5, sans, MUTED);

  // ---- Footer
  page.drawLine({ start: { x: M, y: 64 }, end: { x: width - M, y: 64 }, thickness: 0.5, color: RULE });
  text(page, "Dewar's School  ·  This report was issued through the school portal.", M, 48, 8, sans, MUTED);
  if (opts.link) {
    const t = `View online: ${opts.link}`;
    page.drawText(fit(t, sans, 8, W), { x: M, y: 36, size: 8, font: sans, color: NAVY });
  }

  return doc.save();
}
