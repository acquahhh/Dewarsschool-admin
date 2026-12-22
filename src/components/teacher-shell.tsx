import { Link, useLocation } from "@tanstack/react-router";
import { LayoutDashboard, BookOpen, CalendarDays, FileText, LogOut, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { initials } from "@/components/app-sidebar";
import { cn } from "@/lib/utils";

/**
 * Teachers get a Canvas-style global navigation: a slim rail of icons with short labels.
 * Teachers only take attendance, record scores and check their timetable, so the rail is short.
 */
const ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: ["/dashboard"] },
  { to: "/my-classes", label: "Classes", icon: BookOpen, match: ["/my-classes", "/teach"] },
  { to: "/timetable", label: "Timetable", icon: CalendarDays, match: ["/timetable"] },
  { to: "/my-letters", label: "Letters", icon: FileText, match: ["/my-letters"] },
];

export function TeacherRail({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void }) {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const isActive = (m: string[]) => m.some((x) => pathname === x || pathname.startsWith(x + "/"));
  const accountActive = pathname.startsWith("/settings");

  const item = (to: string, label: string, active: boolean, icon: React.ReactNode, wide = false) => (
    <Link
      key={to}
      to={to}
      onClick={onClose}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center transition-colors",
        wide ? "gap-3 px-5 py-3 text-[15px]" : "flex-col justify-center gap-1 h-[72px] text-[12px]",
        active ? "bg-white text-primary" : "text-white/85 hover:bg-white/10 hover:text-white",
      )}
    >
      {icon}
      <span className={wide ? "" : "leading-none"}>{label}</span>
    </Link>
  );

  const avatar = (active: boolean) => (
    <span
      className={cn(
        "size-[30px] rounded-full flex items-center justify-center text-[11px] font-semibold border-2",
        active ? "bg-primary text-white border-primary" : "bg-white text-sidebar border-white/70",
      )}
    >
      {initials(user?.email)}
    </span>
  );

  const links = (wide: boolean) => (
    <>
      {item("/settings", "Account", accountActive, avatar(accountActive), wide)}
      {ITEMS.map((i) => {
        const Icon = i.icon;
        return item(i.to, i.label, isActive(i.match), <Icon className={wide ? "size-5" : "size-[26px]"} strokeWidth={1.6} />, wide);
      })}
    </>
  );

  return (
    <>
      <aside className="hidden md:flex w-[84px] shrink-0 flex-col bg-sidebar sticky top-0 h-screen print:hidden" aria-label="Main">
        <Link to="/dashboard" className="h-[84px] flex items-center justify-center border-b border-white/10" title="Dewar's School">
          <img src="/dewars-logo.png" alt="Dewar's School" className="size-11 rounded-sm" />
        </Link>
        <nav className="flex-1 flex flex-col">{links(false)}</nav>
        <button
          onClick={signOut}
          className="flex flex-col items-center justify-center gap-1 h-[72px] text-[12px] text-white/70 hover:bg-white/10 hover:text-white border-t border-white/10"
        >
          <LogOut className="size-5" strokeWidth={1.6} />
          Sign out
        </button>
      </aside>

      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 print:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-[#0b0e26]/60" onClick={onClose} />
          <aside className="relative w-72 max-w-[85%] h-full flex flex-col bg-sidebar">
            <div className="h-16 px-5 flex items-center gap-3 border-b border-white/10">
              <img src="/dewars-logo.png" alt="" className="size-9 rounded-sm" />
              <div className="flex-1 font-display text-[17px] font-semibold text-white">Dewar's School</div>
              <button onClick={onClose} aria-label="Close menu" className="size-8 rounded hover:bg-white/10 flex items-center justify-center text-white">
                <X className="size-4" />
              </button>
            </div>
            <nav className="flex-1 py-2">{links(true)}</nav>
            <button onClick={signOut} className="flex items-center gap-3 px-5 py-4 text-[15px] text-white/80 border-t border-white/10">
              <LogOut className="size-5" /> Sign out
            </button>
          </aside>
        </div>
      )}
    </>
  );
}
