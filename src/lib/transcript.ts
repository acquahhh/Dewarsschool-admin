import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { supabase } from "@/integrations/supabase/client";
import { crestBytes, safe } from "@/lib/report-pdf";
import { academicYearLabel, termLabel } from "@/lib/results";
import type { ReportCardData } from "@/components/results/report-card";

/*
 * A student's transcript: every school year from the day they joined to the day they left,
 * with each term's subjects, totals and grades, the term average and position, and attendance.
 * Built in the browser from the permanent records (class history and archived report cards).
 */

const NAVY = rgb(0x24 / 255, 0x31 / 255, 0x8f / 255);
const INK = rgb(0x1b / 255, 0x1f / 255, 0x2a / 255);
const MUTED = rgb(0x5b / 255, 0x61 / 255, 0x70 / 255);
const RULE = rgb(0xe3 / 255, 0xe0 / 255, 0xd8 / 255);
const PAPER = rgb(0xf6 / 255, 0xf5 / 255, 0xf1 / 255);
const SCHOOL = "Dewar's School";

type Student = {
  id: string; full_name: string; student_id: string; gender: string | null; date_of_birth: string | null;
  admission_date: string | null; status: string; graduation_year?: string | null; graduated_on?: string | null; created_at: string;
};
type YearRow = {
  academic_year: string; class_id: string; class_name: string | null; joined_on: string; left_on: string | null;
  outcome: string | null; days_present: number; days_recorded: number;
};
type ArchiveRow = { academic_year: string; trimester: string; class_id: string | null; class_name: string | null; data: ReportCardData };

const longDate = (iso?: string | null) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "-";
const num = (n: number | null | undefined) => (n == null ? "-" : Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

export async function transcriptData(studentId: string) {
  const [s, y, a] = await Promise.all([
    supabase.from("students").select("*").eq("id", studentId).single(),
    supabase.rpc("year_student_records", { _student_id: studentId }),
    supabase.from("report_card_archive").select("academic_year, trimester, class_id, class_name, data").eq("student_id", studentId),
  ]);
  if (s.error || !s.data) throw new Error(s.error?.message ?? "Student not found");
  if (y.error) throw new Error(y.error.message);
  return {
    student: s.data as unknown as Student,
    years: ((y.data as unknown as YearRow[]) ?? []).slice().sort((p, q) => p.academic_year.localeCompare(q.academic_year) || p.joined_on.localeCompare(q.joined_on)),
    cards: ((a.data as unknown as ArchiveRow[]) ?? []),
  };
}

export function transcriptFileName(name: string) {
  return `${safe(name).replace(/[^\w .-]/g, "").trim() || "Student"} - transcript.pdf`;
}

export async function buildTranscriptPdf(studentId: string): Promise<{ bytes: Uint8Array; fileName: string }> {
  const { student, years, cards } = await transcriptData(studentId);

  const doc = await PDFDocument.create();
  doc.setTitle(safe(`${student.full_name} - Transcript`));
  doc.setAuthor(SCHOOL);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const crestRaw = await crestBytes();
  const crest = crestRaw ? await doc.embedJpg(crestRaw) : null;

  const W0 = 595.28, H0 = 841.89, M = 48, W = W0 - M * 2;
  let page!: PDFPage;
  let y = 0;
  let pageNo = 0;
  const text = (s: string, x: number, yy: number, size: number, font: PDFFont, color = INK) =>
    page.drawText(safe(s), { x, y: yy, size, font, color });
  const right = (s: string, xr: number, yy: number, size: number, font: PDFFont, color = INK) =>
    text(s, xr - font.widthOfTextAtSize(safe(s), size), yy, size, font, color);
  const center = (s: string, xc: number, yy: number, size: number, font: PDFFont, color = INK) =>
    text(s, xc - font.widthOfTextAtSize(safe(s), size) / 2, yy, size, font, color);
  const fit = (s: string, size: number, font: PDFFont, max: number) => {
    let t = safe(s);
    while (t.length > 1 && font.widthOfTextAtSize(t, size) > max) t = t.slice(0, -1);
    return t.length < safe(s).length ? `${t.slice(0, -1)}.` : t;
  };

  function newPage() {
    page = doc.addPage([W0, H0]);
    pageNo++;
    page.drawRectangle({ x: 0, y: H0 - 8, width: W0, height: 8, color: NAVY });
    y = H0 - 36;
    let tx = M;
    if (crest) {
      page.drawImage(crest, { x: M, y: y - 44, width: 48, height: 48 });
      tx = M + 60;
    }
    text(SCHOOL, tx, y - 12, 19, serif);
    text("TRUTH & VIRTUE", tx, y - 26, 7.5, bold, MUTED);
    text("Academic transcript", tx, y - 41, 10.5, sans);
    right(pageNo === 1 ? "" : `${student.full_name}  ·  page ${pageNo}`, W0 - M, y - 12, 8.5, sans, MUTED);
    y -= 58;
    page.drawLine({ start: { x: M, y }, end: { x: W0 - M, y }, thickness: 0.8, color: RULE });
    y -= 16;
    page.drawLine({ start: { x: M, y: 40 }, end: { x: W0 - M, y: 40 }, thickness: 0.6, color: RULE });
    text(`${SCHOOL}  ·  Transcript of ${student.full_name} (${student.student_id})`, M, 28, 7.5, sans, MUTED);
    right(`Page ${pageNo}`, W0 - M, 28, 7.5, sans, MUTED);
  }
  const need = (h: number) => { if (y - h < 56) newPage(); };

  newPage();

  // ---- Student details
  const joined = student.admission_date ?? years[0]?.joined_on ?? student.created_at?.slice(0, 10);
  const last = years.at(-1);
  const left = student.status === "graduated"
    ? student.graduated_on
    : ["withdrawn", "transferred"].includes(student.status) ? last?.left_on ?? null : null;
  const info: [string, string][] = [
    ["STUDENT", student.full_name],
    ["STUDENT ID", student.student_id],
    ["DATE OF BIRTH", longDate(student.date_of_birth)],
    ["GENDER", student.gender ? student.gender[0].toUpperCase() + student.gender.slice(1) : "-"],
    ["JOINED", longDate(joined)],
    ["LEFT", left ? longDate(left) : "Still at the school"],
    ["STATUS", student.status === "graduated" ? `Old student, ${student.graduation_year ?? ""}` : student.status[0].toUpperCase() + student.status.slice(1)],
    ["LAST CLASS", last?.class_name ?? "-"],
  ];
  const boxH = 86;
  page.drawRectangle({ x: M, y: y - boxH, width: W, height: boxH, color: PAPER });
  info.forEach(([k, v], i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = M + 12 + col * (W / 4);
    const yy = y - 18 - row * 40;
    text(k, x, yy, 6.8, bold, MUTED);
    text(fit(v, 9.5, sans, W / 4 - 16), x, yy - 14, 9.5, sans);
  });
  y -= boxH + 22;

  // ---- Summary of every year
  text("SCHOOL YEARS", M, y, 8.5, bold, NAVY);
  y -= 8;
  const cols = [M, M + 80, M + 190, M + 300, M + 400];
  const head = ["Year", "Class", "Average", "Attendance", "Result"];
  page.drawLine({ start: { x: M, y }, end: { x: W0 - M, y }, thickness: 0.6, color: RULE });
  y -= 13;
  head.forEach((h, i) => text(h.toUpperCase(), cols[i], y, 7, bold, MUTED));
  y -= 6;
  const cardsFor = (yr: YearRow) => cards
    .filter((c) => c.academic_year === yr.academic_year && (c.class_id === yr.class_id || c.class_name === yr.class_name))
    .sort((p, q) => p.trimester.localeCompare(q.trimester));
  const avgOf = (c: ReportCardData) => {
    const t = c.results.map((r) => Number(r.total ?? 0));
    return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
  };
  let allTotals: number[] = [];
  for (const yr of years) {
    need(18);
    const cs = cardsFor(yr);
    const totals = cs.flatMap((c) => c.data.results.map((r) => Number(r.total ?? 0)));
    allTotals = allTotals.concat(totals);
    const avg = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
    y -= 14;
    page.drawLine({ start: { x: M, y: y + 10 }, end: { x: W0 - M, y: y + 10 }, thickness: 0.4, color: RULE });
    text(academicYearLabel(yr.academic_year), cols[0], y, 9.5, sans);
    text(fit(yr.class_name ?? "-", 9.5, sans, 105), cols[1], y, 9.5, sans);
    text(avg == null ? "-" : avg.toFixed(1), cols[2], y, 9.5, sans);
    text(yr.days_recorded ? `${Math.round((yr.days_present / yr.days_recorded) * 100)}% (${yr.days_present}/${yr.days_recorded})` : "-", cols[3], y, 9.5, sans);
    const outcome = { promoted: "Moved up", moved: "Changed class", graduated: "Completed", withdrawn: "Withdrawn", transferred: "Transferred", left: "Left" }[yr.outcome ?? ""] ?? (yr.left_on ? "Left" : "In progress");
    text(outcome, cols[4], y, 9.5, sans);
  }
  if (years.length === 0) { y -= 14; text("No school years recorded.", M, y, 9.5, sans, MUTED); }
  y -= 22;

  // ---- Each year in detail: subjects by term
  for (const yr of years) {
    const cs = cardsFor(yr);
    if (cs.length === 0) continue;
    const subjects = [...new Set(cs.flatMap((c) => c.data.results.map((r) => r.subject)))].sort((a, b) => a.localeCompare(b));
    const termCols = cs.map((c) => c.trimester);
    const tableH = 46 + subjects.length * 15 + 34;
    need(Math.min(tableH, 300));

    text(`${academicYearLabel(yr.academic_year)}  ·  ${yr.class_name ?? ""}`, M, y, 12, serif, NAVY);
    y -= 10;
    page.drawLine({ start: { x: M, y }, end: { x: W0 - M, y }, thickness: 0.6, color: RULE });
    y -= 14;
    const subjW = 190;
    const termW = (W - subjW) / Math.max(termCols.length, 1);
    text("SUBJECT", M, y, 7, bold, MUTED);
    termCols.forEach((t, i) => center(`${termLabel(t).toUpperCase()} (TOTAL / GRADE)`, M + subjW + termW * i + termW / 2, y, 7, bold, MUTED));
    y -= 6;

    for (const sub of subjects) {
      need(16);
      y -= 13;
      page.drawLine({ start: { x: M, y: y + 9.5 }, end: { x: W0 - M, y: y + 9.5 }, thickness: 0.3, color: RULE });
      text(fit(sub, 9, sans, subjW - 8), M, y, 9, sans);
      cs.forEach((c, i) => {
        const r = c.data.results.find((x) => x.subject === sub);
        center(r ? `${num(r.total)}  ${r.grade ?? ""}` : "-", M + subjW + termW * i + termW / 2, y, 9, r ? sans : sans, r ? INK : MUTED);
      });
    }
    need(30);
    y -= 15;
    page.drawLine({ start: { x: M, y: y + 10 }, end: { x: W0 - M, y: y + 10 }, thickness: 0.6, color: RULE });
    text("Average", M, y, 9, bold);
    cs.forEach((c, i) => { const a = avgOf(c.data); center(a == null ? "-" : a.toFixed(1), M + subjW + termW * i + termW / 2, y, 9, bold); });
    y -= 13;
    text("Position in class", M, y, 9, sans, MUTED);
    cs.forEach((c, i) => center(c.data.overall_position ? `${c.data.overall_position} of ${c.data.class_size}` : "-", M + subjW + termW * i + termW / 2, y, 9, sans, MUTED));
    y -= 26;
  }

  // ---- Closing
  need(110);
  const overall = allTotals.length ? allTotals.reduce((a, b) => a + b, 0) / allTotals.length : null;
  page.drawRectangle({ x: M, y: y - 34, width: W, height: 34, color: NAVY });
  text("OVERALL AVERAGE (ALL YEARS)", M + 14, y - 21, 9, bold, rgb(1, 1, 1));
  right(overall == null ? "-" : overall.toFixed(1), W0 - M - 14, y - 22, 13, bold, rgb(1, 1, 1));
  y -= 70;
  text("Grades: A 80-100 Excellent · B 70-79 Very good · C 60-69 Good · D 50-59 Credit · E 40-49 Pass · F below 40 Fail", M, y, 7.5, sans, MUTED);
  y -= 40;
  page.drawLine({ start: { x: M, y }, end: { x: M + 170, y }, thickness: 0.6, color: INK });
  page.drawLine({ start: { x: W0 - M - 170, y }, end: { x: W0 - M, y }, thickness: 0.6, color: INK });
  text("Head Teacher", M, y - 12, 8.5, sans, MUTED);
  text(`Issued ${longDate(new Date().toISOString())}`, W0 - M - 170, y - 12, 8.5, sans, MUTED);

  return { bytes: await doc.save(), fileName: transcriptFileName(student.full_name) };
}
