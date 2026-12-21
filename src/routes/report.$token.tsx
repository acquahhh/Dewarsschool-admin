import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, Loader2, Printer, Wallet, FileQuestion } from "lucide-react";
import { buildReportPdf, reportFileName } from "@/lib/report-pdf";
import { supabase } from "@/integrations/supabase/client";
import { ReportCard, ReportCardPrintStyles, type ReportCardData } from "@/components/results/report-card";
import logo from "@/assets/dewars-logo.png";

/** The page a parent opens from the email or WhatsApp message. No sign-in needed: the link is the key. */
export const Route = createFileRoute("/report/$token")({
  ssr: false,
  component: ParentReport,
  head: () => ({
    meta: [
      { title: "Report card — Dewar's School" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});

type Payload = ({ found: true; withheld: false } & ReportCardData) | { found: true; withheld: true } | { found: false };

function ParentReport() {
  const { token } = Route.useParams();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const valid = /^[0-9a-f-]{36}$/i.test(token);
    if (!valid) { setData({ found: false }); return; }
    supabase.rpc("get_report_card", { _token: token }).then(({ data, error }) => {
      if (error) setError("We couldn't load this report card right now. Please try again later.");
      else setData(data as unknown as Payload);
    });
  }, [token]);

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-card border-b print:hidden">
        <div className="h-1 bg-primary" />
        <div className="max-w-[900px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src={logo} alt="" className="size-8" />
            <span className="font-display font-semibold">Dewar's School</span>
          </div>
          {data && data.found && !data.withheld && (
            <div className="flex gap-2">
              <button onClick={() => window.print()} className="h-9 px-3 rounded-md border bg-card text-sm font-medium inline-flex items-center gap-2" aria-label="Print">
                <Printer className="size-4" /> <span className="hidden sm:inline">Print</span>
              </button>
              <button
                onClick={async () => {
                  const bytes = await buildReportPdf(data, { link: window.location.href });
                  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }));
                  const a = document.createElement("a");
                  a.href = url; a.download = reportFileName(data); a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 10000);
                }}
                className="h-9 px-3.5 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-2"
              >
                <Download className="size-4" /> Download PDF
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-[900px] mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {error ? (
          <Notice icon={<FileQuestion className="size-6" />} title="Something went wrong" body={error} />
        ) : !data ? (
          <div className="py-20 text-center text-muted-foreground"><Loader2 className="size-5 animate-spin inline" /></div>
        ) : !data.found ? (
          <Notice
            icon={<FileQuestion className="size-6" />}
            title="This link isn't valid"
            body="The report card link may be incomplete. Please use the full link from the school's message, or contact the school office."
          />
        ) : data.withheld ? (
          <Notice
            icon={<Wallet className="size-6" />}
            title="This report card is on hold"
            body="Results are released once school fees are fully paid. Please contact the school's accounts office. Once the balance is cleared, this same link will show the report card."
          />
        ) : (
          <ReportCard data={data} />
        )}
      </main>
      <ReportCardPrintStyles />
    </div>
  );
}

function Notice({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="bg-card border rounded-md p-8 sm:p-10 text-center max-w-lg mx-auto">
      <div className="mx-auto size-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">{icon}</div>
      <h1 className="mt-4 text-[22px]">{title}</h1>
      <p className="mt-2 text-[14px] text-muted-foreground leading-relaxed">{body}</p>
    </div>
  );
}
