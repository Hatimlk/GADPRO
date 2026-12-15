import { Link, useLocation } from "react-router-dom";
import {
  Users, Printer, CalendarDays, LayoutDashboard, Briefcase, UserCog,
  FileEdit, BookOpen, FileCheck, Clock, LogOut, Send, Droplets,
  PanelLeftClose, PanelLeftOpen, Grid2X2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useApp } from "@/lib/AppContext";
import { ProgadBrand } from "@/components/ProgadBrand";

const NAV_GROUPS = [
  {
    title: "TABLEAU DE BORD",
    items: [
      { name: "Tableau de bord", path: "/cheques", icon: LayoutDashboard, requiredModule: "cheques" },
      { name: "Comptes", path: "/cheques/comptes", icon: Briefcase, requiredModule: "cheques" },
      { name: "Rôles", path: "/cheques/roles", icon: UserCog, hasInfo: true, requiredModule: "cheques" },
      { name: "Consommations", path: "/cheques/consommations", icon: Droplets, requiredModule: "cheques" },
    ]
  },
  {
    title: "SUIVI DES INSTANCES",
    items: [
      { name: "Règles", path: "/cheques/regles", icon: FileCheck, requiredModule: "cheques" },
      { name: "Instances", path: "/cheques/instances", icon: Clock, requiredModule: "cheques" },
      { name: "Calendrier", path: "/cheques/calendrier", icon: CalendarDays, requiredModule: "cheques" },
      { name: "Partenaires", path: "/cheques/partenaires", icon: Users, requiredModule: "cheques" },
      { name: "Ordres de virement", path: "/cheques/virements", icon: Send, requiredModule: "cheques" },
      { name: "Impression", path: "/cheques/impression", icon: Printer, requiredModule: "cheques" },
    ]
  },
  {
    title: "AIDE",
    items: [{ name: "Guide d'utilisation", path: "/cheques/guide", icon: BookOpen, requiredModule: "cheques" }]
  }
];

type SidebarProps = {
  className?: string;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
};

export function Sidebar({ className, collapsed = false, onToggleCollapsed, onNavigate }: SidebarProps) {
  const location = useLocation();
  const { currentUser, logout } = useApp();
  const hasCheques = currentUser?.accesses?.some((access) => access.module === "cheques");

  return (
    <aside
      data-collapsed={collapsed}
      className={cn(
        "group/sidebar flex h-[100dvh] w-[280px] flex-col overflow-visible border-r border-slate-800 bg-[#0b1220] text-slate-300 shadow-2xl shadow-slate-950/20 transition-[width,transform] duration-300 ease-out md:w-[264px]",
        collapsed && "md:w-[76px]",
        className
      )}
    >
      <div className={cn("relative flex h-[104px] shrink-0 items-center border-b border-slate-800/80 px-5", collapsed ? "md:justify-center md:px-3" : "justify-start")}>
        <ProgadBrand tone="dark" variant={collapsed ? "compact" : "full"} className={cn("transition-all duration-300", collapsed ? "w-[38px]" : "w-[174px]")} />
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="absolute -right-3 top-9 z-20 hidden h-7 w-7 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-slate-300 shadow-lg transition hover:border-blue-400 hover:bg-blue-600 hover:text-white md:flex"
          aria-label={collapsed ? "Développer le menu" : "Réduire le menu"}
          title={collapsed ? "Développer le menu" : "Réduire le menu"}
        >
          {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
        </button>
        {!collapsed && <p className="absolute bottom-3 left-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Suivi des instances</p>}
      </div>

      <nav className="hide-scrollbar flex-1 overflow-y-auto overflow-x-visible px-3 py-4">
        {NAV_GROUPS.map((group, groupIdx) => (
          <div key={group.title} className={cn(groupIdx > 0 && (collapsed ? "mt-3" : "mt-5"))}>
            {!collapsed ? (
              <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{group.title}</div>
            ) : groupIdx > 0 ? <div className="mx-2 mb-3 border-t border-slate-800" /> : null}
            <div className={cn("space-y-1", !collapsed && "rounded-2xl bg-slate-800/25 p-1.5")}>
              {group.items.map((item) => {
                if (item.requiredModule === "cheques" && !hasCheques) return null;
                if (item.path === "/cheques/roles" && currentUser?.role !== "Administrateur") return null;
                const isActive = location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    data-tour={item.name}
                    onClick={onNavigate}
                    aria-label={collapsed ? item.name : undefined}
                    title={collapsed ? item.name : undefined}
                    className={cn(
                      "group/item relative flex min-w-0 items-center rounded-xl text-[12px] font-semibold leading-5 transition-all duration-200",
                      collapsed ? "mx-auto h-11 w-11 justify-center px-0" : "gap-3 px-3 py-2.5",
                      isActive
                        ? "bg-blue-500/15 text-blue-300 shadow-[inset_0_0_0_1px_rgb(96_165_250/0.12)]"
                        : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
                    )}
                  >
                    {isActive && <span className={cn("absolute bg-blue-400", collapsed ? "-left-1 h-5 w-[3px] rounded-r-full" : "left-0 h-5 w-[3px] rounded-r-full")} />}
                    <div className="relative flex items-center justify-center">
                      <item.icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2.4 : 1.8} />
                      {item.hasInfo && <span className="absolute -left-2 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 border-[#0b1220] bg-slate-400 text-[9px] font-bold text-slate-950">i</span>}
                    </div>
                    {!collapsed && <span className="min-w-0 flex-1 truncate">{item.name}</span>}
                    {collapsed && <span className="pointer-events-none absolute left-[56px] z-50 hidden whitespace-nowrap rounded-lg bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-xl group-hover/item:block">{item.name}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}

        <div className="mx-2 my-4 border-t border-slate-800" />
        <div className={cn("mb-3 grid gap-2", !collapsed && "px-1")}>
          <Link to="/dashboard" onClick={onNavigate} title={collapsed ? "Accueil PROGAD" : undefined} className={cn("flex items-center rounded-xl border border-slate-700/70 font-bold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800", collapsed ? "mx-auto h-11 w-11 justify-center" : "gap-3 px-3 py-2.5 text-xs")}>
            <Grid2X2 className="h-4 w-4 shrink-0" />{!collapsed && "Accueil PROGAD"}
          </Link>
          {currentUser?.accesses?.some((access) => access.module === "impayes") && (
            <Link to="/impayes" onClick={onNavigate} title={collapsed ? "Suivi des impayés" : undefined} className={cn("flex items-center rounded-xl bg-blue-600 font-bold text-white transition hover:bg-blue-500", collapsed ? "mx-auto h-11 w-11 justify-center" : "gap-3 px-3 py-2.5 text-xs")}>
              <FileEdit className="h-4 w-4 shrink-0" />{!collapsed && "Suivi des impayés"}
            </Link>
          )}
        </div>

        <div className={cn("tour-user-profile flex items-center border-t border-slate-800 pt-4", collapsed ? "justify-center" : "justify-between px-3")}>
          {!collapsed && <div className="min-w-0">
            <div className="truncate text-[11px] text-slate-400">{currentUser?.name}</div>
            <div className="truncate text-[10px] text-slate-500">{currentUser?.email}</div>
          </div>}
          <button onClick={logout} className={cn("text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-400", collapsed ? "flex h-11 w-11 items-center justify-center rounded-xl" : "rounded-md p-1.5")} title="Se déconnecter" aria-label="Se déconnecter">
            <LogOut className="h-[15px] w-[15px]" strokeWidth={2.5} />
          </button>
        </div>
      </nav>
    </aside>
  );
}
