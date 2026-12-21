import { useState, type ReactNode } from "react";
import { AppSidebar, TopBar } from "./app-sidebar";

export function DashboardLayout({
  title, description, actions, children,
}: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar title={title} onMenu={() => setMobileOpen(true)} />
        <main className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-[1240px] px-4 md:px-8 py-6 md:py-8">
            <PageHeader title={title} description={description} actions={actions} />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 pb-4 border-b flex flex-col sm:flex-row sm:items-end justify-between gap-3 print:hidden">
      <div className="min-w-0">
        <h1 className="text-[28px] md:text-[32px] text-foreground">{title}</h1>
        {description && <p className="mt-1 text-[14px] text-muted-foreground max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

/** A plain white panel with an optional serif heading and hairline divider. */
export function Panel({ title, meta, children, className = "", bodyClassName = "p-5" }: {
  title?: ReactNode; meta?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string;
}) {
  return (
    <section className={`bg-card border rounded-md ${className}`}>
      {title && (
        <header className="px-5 py-3.5 border-b flex items-baseline justify-between gap-3">
          <h2 className="text-[17px]">{title}</h2>
          {meta && <div className="text-[12px] text-muted-foreground">{meta}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
