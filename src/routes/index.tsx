import { createFileRoute, Link } from "@tanstack/react-router";
import logo from "@/assets/dewars-logo.png";
import { ArrowRight } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Landing,
  head: () => ({
    meta: [
      { title: "Dewar's School — Management Portal" },
      { name: "description", content: "Official management portal for Dewar's School — Truth & Virtue." },
    ],
  }),
});

const AREAS = [
  ["Admissions & records", "Student profiles, guardians, class placement and promotion."],
  ["Fees & billing", "Bills by term, payments, receipts and exportable ledgers."],
  ["Attendance", "Daily registers taken by class teachers."],
  ["Results & report cards", "Continuous assessment, exams and printable reports."],
  ["Timetables", "Weekly lesson schedules for every class."],
  ["Staff & HR", "Teacher accounts, subject assignments and official letters."],
];

function Landing() {
  const year = new Date().getFullYear();
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="bg-sidebar text-sidebar-foreground text-[12px]">
        <div className="max-w-6xl mx-auto px-6 h-9 flex items-center justify-between">
          <span>Management Portal</span>
          <Link to="/auth" className="text-white hover:underline">Staff sign in</Link>
        </div>
      </div>

      <header className="bg-card border-b">
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center gap-4">
          <img src={logo} alt="Dewar's School crest" className="size-14 rounded-sm" />
          <div className="leading-tight">
            <div className="font-display text-2xl font-semibold">Dewar's School</div>
            <div className="text-[13px] text-muted-foreground italic font-display">Truth &amp; Virtue</div>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-6 py-14 md:py-20 grid lg:grid-cols-[1.1fr_1fr] gap-12 lg:gap-20">
          <div>
            <div className="eyebrow text-primary">For staff and administrators</div>
            <h1 className="mt-4 text-[40px] md:text-[52px] leading-[1.08] tracking-[-0.02em]">
              The school's records, fees and results, in one place.
            </h1>
            <p className="mt-6 text-[17px] text-muted-foreground max-w-xl leading-relaxed">
              The Dewar's School portal is where teachers take registers and enter marks, and where the
              office manages admissions, billing and staff.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link to="/auth" className="inline-flex items-center gap-2 h-11 px-6 rounded-md bg-primary text-primary-foreground font-medium hover:bg-[var(--primary-hover)]">
                Sign in to the portal <ArrowRight className="size-4" />
              </Link>
              <span className="text-[13px] text-muted-foreground">Accounts are issued by the school office.</span>
            </div>
          </div>

          <div className="border-t-2 border-foreground">
            <div className="eyebrow text-muted-foreground pt-4 pb-2">What's in the portal</div>
            <ol>
              {AREAS.map(([t, d], i) => (
                <li key={t} className="grid grid-cols-[2.25rem_1fr] py-3.5 border-b">
                  <span className="font-display text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <div className="font-medium">{t}</div>
                    <div className="text-[14px] text-muted-foreground">{d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t bg-card">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col sm:flex-row justify-between gap-2 text-[13px] text-muted-foreground">
          <span>© {year} Dewar's School. All rights reserved.</span>
          <span>Need an account? Contact the school office.</span>
        </div>
      </footer>
    </div>
  );
}
