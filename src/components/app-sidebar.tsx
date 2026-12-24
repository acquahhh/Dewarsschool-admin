import { Link, useLocation } from "@tanstack/react-router";
import { currentAcademicYear } from "@/lib/results";
import {
  LayoutDashboard, Users, GraduationCap, Wallet, CalendarCheck,
  ClipboardList, MessagesSquare, FileText, CalendarDays, Settings,
  Shield, BookOpen, LogOut, Menu, X, IdCard, Mail, Archive, Award,
} from "lucide-react";
import { useAuth, hasRole, type AppRole } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

type NavItem = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; roles: AppRole[] };
type NavGroup = { heading: string; items: NavItem[] };

const ALL: AppRole[] = ["super_admin", "admin", "teacher"];
const ADMIN: AppRole[] = ["super_admin", "admin"];

export const NAV: NavGroup[] = [
  {
    heading: "Overview",
    items: [{ to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL }],
  },
  {
    heading: "Academics",
    items: [
      { to: "/students", label: "Students", icon: GraduationCap, roles: ALL },
      { to: "/old-students", label: "Old Students", icon: Award, roles: ADMIN },
      { to: "/classes", label: "Classes", icon: BookOpen, roles: ALL },
      { to: "/attendance", label: "Attendance", icon: CalendarCheck, roles: ALL },
      { to: "/results", label: "Results", icon: ClipboardList, roles: ALL },
      { to: "/timetable", label: "Timetable", icon: CalendarDays, roles: ALL },
    ],
  },
  {
    heading: "Administration",
    items: [
      { to: "/teachers", label: "Staff", icon: Users, roles: ADMIN },
      { to: "/billing", label: "Fees & Billing", icon: Wallet, roles: ADMIN },
      { to: "/records", label: "School Records", icon: Archive, roles: ADMIN },
      { to: "/hr-letters", label: "HR Letters", icon: FileText, roles: ADMIN },
      { to: "/super-admin/staff", label: "Staff Records", icon: IdCard, roles: ["super_admin"] },
      { to: "/super-admin", label: "Access Control", icon: Shield, roles: ["super_admin"] },
    ],
  },
  {
    heading: "Communication",
    items: [
      { to: "/messages", label: "Messages", icon: MessagesSquare, roles: ALL },
      { to: "/my-letters", label: "My Letters", icon: Mail, roles: ["teacher"] },
      { to: "/settings", label: "Settings", icon: Settings, roles: ALL },
    ],
  },
];

export function labelFor(pathname: string) {
  let best: { group: string; label: string; to: string } | null = null;
  for (const g of NAV) for (const i of g.items) {
    if ((pathname === i.to || pathname.startsWith(i.to + "/")) && (!best || i.to.length > best.to.length)) best = { group: g.heading, label: i.label, to: i.to };
  }
  return best;
}

function roleLabel(r?: AppRole) {
  if (!r) return "Staff";
  return { super_admin: "Super administrator", admin: "Administrator", teacher: "Teacher", student: "Student", parent: "Parent" }[r];
}

export function initials(text?: string | null) {
  if (!text) return "U";
  const name = text.split("@")[0].replace(/[._-]+/g, " ").trim();
  return name.split(" ").filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "U";
}

export function AppSidebar({ mobileOpen = false, onClose }: { mobileOpen?: boolean; onClose?: () => void } = {}) {
  const location = useLocation();
  const { roles, user, signOut } = useAuth();

  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((n) => roles.length === 0 || hasRole(roles, ...n.roles)),
  })).filter((g) => g.items.length > 0);

  const content = (
    <>
      <div className="h-16 px-5 flex items-center gap-3 border-b border-sidebar-border">
        <img src="/dewars-logo.png" alt="" className="size-9 rounded-sm" />
        <div className="flex-1 min-w-0 leading-tight">
          <div className="font-display text-[17px] font-semibold text-white">Dewar's School</div>
          <div className="text-[11px] text-sidebar-foreground/60">Truth &amp; Virtue</div>
        </div>
        {onClose && (
          <button onClick={onClose} aria-label="Close menu" className="md:hidden size-8 rounded hover:bg-sidebar-accent flex items-center justify-center">
            <X className="size-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto py-4" aria-label="Main">
        {groups.map((g) => (
          <div key={g.heading} className="mb-5 last:mb-0">
            <div className="eyebrow px-5 mb-1.5 text-sidebar-foreground/45">{g.heading}</div>
            <ul>
              {g.items.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to || (location.pathname.startsWith(item.to + "/") && !g.items.some((o) => o.to !== item.to && o.to.startsWith(item.to + "/") && location.pathname.startsWith(o.to)));
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={onClose}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex items-center gap-3 pl-5 pr-4 py-2 text-[14px] transition-colors",
                        active
                          ? "bg-sidebar-accent text-white font-medium before:absolute before:left-0 before:top-1 before:bottom-1 before:w-[3px] before:bg-white"
                          : "text-sidebar-foreground/75 hover:text-white hover:bg-sidebar-accent/60",
                      )}
                    >
                      <Icon className="size-[17px] shrink-0 opacity-90" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 px-2 py-1.5">
          <div className="size-8 rounded-full bg-white text-sidebar text-[12px] font-semibold flex items-center justify-center">
            {initials(user?.email)}
          </div>
          <div className="flex-1 min-w-0 leading-tight">
            <div className="text-[13px] text-white truncate">{user?.email}</div>
            <div className="text-[11px] text-sidebar-foreground/60">{roleLabel((["super_admin", "admin", "teacher", "parent", "student"] as AppRole[]).find((r) => roles.includes(r)))}</div>
          </div>
          <button onClick={signOut} aria-label="Sign out" title="Sign out"
            className="size-8 rounded hover:bg-sidebar-accent flex items-center justify-center text-sidebar-foreground/80 hover:text-white">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <aside className="hidden md:flex w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground sticky top-0 h-screen print:hidden">
        {content}
      </aside>
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 print:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-[#0b0e26]/60" onClick={onClose} />
          <aside className="relative w-72 max-w-[85%] h-full flex flex-col bg-sidebar text-sidebar-foreground">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}

export type Crumb = { label: string; to?: string };

export function TopBar({ title, onMenu, crumbs }: { title: string; onMenu?: () => void; crumbs?: Crumb[] }) {
  const location = useLocation();
  const here = labelFor(location.pathname);
  const year = Number(currentAcademicYear());
  return (
    <header className="h-14 border-b bg-card flex items-center justify-between gap-3 px-4 md:px-8 print:hidden">
      <div className="flex items-center gap-2 min-w-0">
        {onMenu && (
          <button onClick={onMenu} aria-label="Open menu" className="md:hidden -ml-1 size-9 rounded hover:bg-muted flex items-center justify-center">
            <Menu className="size-5" />
          </button>
        )}
        <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground truncate">
          <Link to="/dashboard" className="hover:text-foreground hover:underline">Dewar's School</Link>
          {crumbs ? (
            crumbs.map((c, i) => (
              <span key={i}>
                <span className="mx-2 text-border">/</span>
                {c.to && i < crumbs.length - 1 ? (
                  <Link to={c.to} className="hover:text-foreground hover:underline">{c.label}</Link>
                ) : (
                  <span className={i === crumbs.length - 1 ? "text-foreground" : ""}>{c.label}</span>
                )}
              </span>
            ))
          ) : here && here.to !== "/dashboard" && (
            <>
              <span className="mx-2 text-border">/</span>
              <span className="hidden sm:inline">{here.group}</span>
              <span className="hidden sm:inline mx-2 text-border">/</span>
            </>
          )}
          {!crumbs && here && here.to !== "/dashboard" && <span className="text-foreground">{title}</span>}
        </nav>
      </div>
      <div className="hidden sm:block text-[12px] text-muted-foreground whitespace-nowrap">
        Academic year {year}/{String(year + 1).slice(2)}
      </div>
    </header>
  );
}
