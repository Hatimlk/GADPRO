import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, matchPath, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Bell, ChevronDown, ClipboardList, FileCheck2,
  Fuel, Grid2X2, History, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings,
  ShieldCheck, Truck, Upload, UsersRound, Warehouse, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import { ProgadBrand } from '../../components/ProgadBrand';
import { useApp } from '../../lib/AppContext';
import { cn } from '../../lib/utils';
import { logisticsApi } from '../services/api';
import type { LogisticsNotification } from '../types';
import { logisticsSections } from './LogisticsSectionTabs';

type NavItem = { to: string; label: string; icon: LucideIcon; permissions: string[]; relatedPaths?: string[] };
type NavGroup = { label: string; items: NavItem[] };

const SIDEBAR_PREFERENCE = 'progad-logistics-sidebar-collapsed';
const DESKTOP_QUERY = '(min-width: 64rem)';

function sectionItem(key: keyof typeof logisticsSections, icon: NavItem['icon']): NavItem {
  const { tabs, label } = logisticsSections[key];
  return { to: tabs[0].path, label, permissions: tabs.map(tab => tab.permission), icon, relatedPaths: tabs.slice(1).map(tab => tab.path) };
}

const groups: NavGroup[] = [
  { label: 'Pilotage', items: [
    { to: '/logistique', label: 'Tableau de bord', icon: LayoutDashboard, permissions: ['dashboard.read'] },
    { to: '/logistique/rapports', label: 'Rapports & analyses', icon: BarChart3, permissions: ['reports.read'] },
  ] },
  { label: 'Gestion du parc', items: [
    sectionItem('parc', Truck),
  ] },
  { label: 'Maintenance', items: [
    { to: '/logistique/interventions', label: 'Interventions', icon: Wrench, permissions: ['interventions.read'] },
    sectionItem('maintenance', ClipboardList),
  ] },
  { label: 'Exploitation', items: [
    sectionItem('fuel', Fuel),
    sectionItem('stock', Warehouse),
  ] },
  { label: 'Achats & prestataires', items: [
    { to: '/logistique/prestataires', label: 'Prestataires externes', icon: UsersRound, permissions: ['providers.read'] },
    sectionItem('achats', FileCheck2),
  ] },
  { label: 'Administration', items: [
    { to: '/logistique/imports', label: 'Imports guidés', icon: Upload, permissions: ['imports.create'] },
    sectionItem('configuration', Settings),
    { to: '/logistique/audit', label: 'Historique & audit', icon: History, permissions: ['audit.read'] },
  ] },
];

const roleLabels: Record<string, string> = {
  logistics_admin: 'Administrateur Logistique', fleet_manager: 'Gestionnaire de parc',
  maintenance_manager: 'Responsable maintenance', logistics_operator: 'Opérateur logistique',
  finance: 'Finance', read_only: 'Lecture seule',
};

export function LogisticsLayout() {
  const { currentUser, logout } = useApp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const access = currentUser?.accesses?.find((item) => item.module === 'logistique');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  const [compactPreference, setCompactPreference] = useState(() => localStorage.getItem(SIDEBAR_PREFERENCE) === 'true');
  const [tooltip, setTooltip] = useState<{ label: string; left: number; top: number } | null>(null);
  const collapsed = isDesktop && compactPreference;
  const [notificationsOpen,setNotificationsOpen]=useState(false);
  const [notifications,setNotifications]=useState<LogisticsNotification[]>([]);
  const [unreadCount,setUnreadCount]=useState(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => Object.fromEntries(groups.map((group) => [group.label, true])));
  const permissions = access?.permissions || [];
  const can = (permission: string) => permissions.includes('*') || permissions.includes(permission);
  const visibleGroups = useMemo(() => groups.map((group) => ({ ...group, items: group.items.filter((item) => item.permissions.some(can)) })).filter((group) => group.items.length), [permissions]);
  const initials = currentUser?.name?.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'GA';

  useEffect(() => {
    document.title = 'Logistique & GMAO · PROGAD';
    return () => { document.title = 'PROGAD · ERP interne GADIMAT'; };
  }, []);

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const updateViewport = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches);
      setSidebarOpen(false);
      setTooltip(null);
    };
    media.addEventListener('change', updateViewport);
    return () => media.removeEventListener('change', updateViewport);
  }, []);

  const hideTooltip = () => setTooltip(null);
  const tooltipEvents = (label: string) => {
    if (!collapsed) return {};
    const show = ({ currentTarget }: { currentTarget: HTMLElement }) => {
      const { right, top, height } = currentTarget.getBoundingClientRect();
      setTooltip({ label, left: right + 12, top: top + height / 2 });
    };
    return { onMouseEnter: show, onMouseLeave: hideTooltip, onFocus: show, onBlur: hideTooltip };
  };

  const toggleSidebar = () => {
    const next = !compactPreference;
    setCompactPreference(next);
    localStorage.setItem(SIDEBAR_PREFERENCE, String(next));
    hideTooltip();
  };

  const closeSidebar = () => {
    setSidebarOpen(false);
    hideTooltip();
  };

  const loadNotifications=async()=>{try{const result=await logisticsApi.get<{data:LogisticsNotification[];unreadCount:number}>('/notifications?limit=30');setNotifications(result.data);setUnreadCount(result.unreadCount);}catch{/* Le centre ne doit pas bloquer la navigation. */}};
  useEffect(()=>{void Promise.all([logisticsApi.post('/notifications/sync-alerts',{}),logisticsApi.post('/notifications/sync-approvals',{})]).catch(()=>undefined).then(loadNotifications);const timer=window.setInterval(()=>void loadNotifications(),30000);return()=>window.clearInterval(timer);},[]);
  const openNotification=async(item:LogisticsNotification)=>{if(item.status==='unread'){await logisticsApi.patch(`/notifications/${item.id}/read`,{}).catch(()=>undefined);setUnreadCount(value=>Math.max(0,value-1));setNotifications(values=>values.map(value=>value.id===item.id?{...value,status:'read'}:value));}setNotificationsOpen(false);if(item.action_url)navigate(item.action_url);};
  const readAll=async()=>{await logisticsApi.patch('/notifications/actions/read-all',{});setUnreadCount(0);setNotifications(values=>values.map(value=>({...value,status:'read'})));};

  const handleLogout = async () => { await logout(); navigate('/login'); };

  return <div className="flex h-[100dvh] bg-[#f4f6f9] text-slate-900">
    {sidebarOpen && <button type="button" aria-label="Fermer la navigation" className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden" onClick={() => setSidebarOpen(false)} />}
    <aside
      id="logistics-sidebar"
      data-collapsed={collapsed}
      inert={!isDesktop && !sidebarOpen}
      onKeyDown={(event) => { if (event.key === 'Escape') closeSidebar(); }}
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex h-[100dvh] w-[280px] shrink-0 flex-col border-r border-slate-800 bg-[#0b1220] text-slate-300 shadow-2xl shadow-slate-950/20 transition-[width,transform] duration-300 ease-out motion-reduce:transition-none lg:static lg:translate-x-0',
        collapsed ? 'lg:w-[76px]' : 'lg:w-[264px]',
        sidebarOpen ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <div className={cn('relative flex h-[104px] shrink-0 items-center justify-between border-b border-slate-800/80 px-5', collapsed && 'justify-center px-3')}>
        <Link to="/dashboard" aria-label="Accueil PROGAD" onClick={closeSidebar}>
          <ProgadBrand tone="dark" variant={collapsed ? 'compact' : 'full'} className={collapsed ? 'w-[38px]' : 'w-[174px]'} />
        </Link>
        {!collapsed && <p className="absolute bottom-3 left-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Logistique &amp; GMAO</p>}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-expanded={!collapsed}
          aria-controls="logistics-navigation"
          aria-label={collapsed ? 'Développer le menu' : 'Réduire le menu'}
          title={collapsed ? 'Développer le menu' : 'Réduire le menu'}
          className="absolute -right-3 top-9 z-20 hidden h-7 w-7 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-slate-300 shadow-lg transition hover:border-blue-400 hover:bg-blue-600 hover:text-white lg:flex"
        >
          {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={closeSidebar} aria-label="Fermer le menu" className="grid h-9 w-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-800 lg:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav id="logistics-navigation" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4 [scrollbar-width:none]" aria-label="Navigation Logistique" onScroll={hideTooltip}>
        {visibleGroups.map((group, index) => {
          const groupId = `logistics-nav-group-${index}`;
          return (
            <section key={group.label} aria-label={group.label}>
              {collapsed ? (
                index > 0 && <div className="mx-2 mb-3 border-t border-slate-800" />
              ) : (
                <button
                  type="button"
                  aria-controls={groupId}
                  aria-expanded={expanded[group.label]}
                  onClick={() => setExpanded((value) => ({ ...value, [group.label]: !value[group.label] }))}
                  className="mb-1 flex w-full items-center justify-between px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 hover:text-slate-200"
                >
                  {group.label}
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !expanded[group.label] && '-rotate-90')} />
                </button>
              )}
              <div id={groupId} hidden={!collapsed && !expanded[group.label]} className={cn('space-y-1', !collapsed && 'rounded-2xl bg-slate-800/25 p-1.5')}>
                {group.items.map((item) => {
                  const active = [item.to, ...(item.relatedPaths ?? [])].some(
                    (path) => matchPath({ path, end: path === '/logistique' }, pathname),
                  );
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={closeSidebar}
                      aria-label={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      {...tooltipEvents(item.label)}
                      className={cn(
                        'relative flex min-w-0 items-center rounded-xl text-xs font-semibold leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-blue-400',
                        collapsed ? 'mx-auto h-11 w-11 justify-center' : 'gap-3 px-3 py-2.5',
                        active ? 'bg-blue-500/15 text-blue-300 ring-1 ring-inset ring-blue-400/15' : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100',
                      )}
                    >
                      {active && <span className={cn('absolute left-0 h-5 w-[3px] rounded-r-full bg-blue-400', collapsed && '-left-1')} />}
                      <item.icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.4 : 1.8} />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </nav>
      <div className="shrink-0 border-t border-slate-800 p-3">
        <Link
          to="/dashboard"
          onClick={closeSidebar}
          aria-label={collapsed ? 'Retour au cockpit' : undefined}
          {...tooltipEvents('Retour au cockpit')}
          className={cn(
            'flex items-center rounded-xl border border-slate-700/70 text-xs font-bold text-slate-200 transition hover:bg-slate-800',
            collapsed ? 'mx-auto h-11 w-11 justify-center' : 'gap-3 px-3 py-2.5',
          )}
        >
          <Grid2X2 className="h-4 w-4 shrink-0" />
          {!collapsed && 'Retour au cockpit'}
        </Link>
        <div className={cn('mt-3 flex items-center border-t border-slate-800 pt-3', collapsed ? 'justify-center' : 'gap-3 px-1')}>
          {!collapsed && <>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-600/20 text-xs font-bold text-blue-300">{initials}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-200">{currentUser?.name}</p>
              <p className="truncate text-[10px] text-slate-400">{roleLabels[access?.role || ''] || access?.role}</p>
            </div>
          </>}
          <button
            type="button"
            title={collapsed ? undefined : 'Se déconnecter'}
            aria-label="Se déconnecter"
            onClick={() => { hideTooltip(); void handleLogout(); }}
            {...tooltipEvents('Se déconnecter')}
            className={cn('grid shrink-0 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-400', collapsed ? 'h-11 w-11' : 'h-9 w-9')}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
    {collapsed && tooltip && createPortal(
      <span
        aria-hidden="true"
        className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-950 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-xl"
        style={{ left: tooltip.left, top: tooltip.top }}
      >
        {tooltip.label}
      </span>,
      document.body,
    )}
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Ouvrir la navigation" aria-expanded={sidebarOpen} aria-controls="logistics-sidebar" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 lg:hidden">
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <p className="text-sm font-black text-slate-900">Logistique &amp; GMAO</p>
            <p className="hidden text-[11px] text-slate-500 sm:block">Parc, maintenance et coûts opérationnels</p>
          </div>
        </div>
        <div className="relative flex items-center gap-2"><span className="hidden items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-700 sm:flex"><ShieldCheck className="h-4 w-4" /> Session sécurisée</span><button type="button" onClick={()=>{setNotificationsOpen(value=>!value);void loadNotifications();}} title="Notifications" aria-label={`${unreadCount} notification(s) non lue(s)`} className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600"><Bell className="h-4 w-4" />{unreadCount>0&&<span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-[10px] font-black leading-5 text-white">{unreadCount>99?'99+':unreadCount}</span>}</button>{notificationsOpen&&<><button aria-label="Fermer" className="fixed inset-0 z-40" onClick={()=>setNotificationsOpen(false)}/><div className="absolute right-0 top-12 z-50 w-[min(92vw,390px)] overflow-hidden rounded-2xl border bg-white shadow-2xl"><div className="flex items-center justify-between border-b p-4"><div><p className="text-sm font-black">Notifications</p><p className="text-[11px] text-slate-500">{unreadCount} non lue(s)</p></div>{unreadCount>0&&<button onClick={()=>void readAll()} className="text-xs font-bold text-blue-600">Tout marquer comme lu</button>}</div><div className="max-h-[420px] overflow-y-auto">{notifications.length===0?<p className="p-8 text-center text-sm text-slate-500">Aucune notification.</p>:notifications.map(item=><button key={item.id} onClick={()=>void openNotification(item)} className={`block w-full border-b p-4 text-left hover:bg-slate-50 ${item.status==='unread'?'bg-blue-50/50':''}`}><div className="flex gap-3"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.severity==='critical'?'bg-red-500':item.severity==='warning'?'bg-amber-500':'bg-blue-500'}`}/><div><p className="text-sm font-bold">{item.title}</p><p className="mt-1 line-clamp-2 text-xs text-slate-600">{item.message}</p><p className="mt-1.5 text-[10px] text-slate-400">{new Date(item.created_at).toLocaleString('fr-FR')}</p></div></div></button>)}</div></div></>}</div>
      </header>
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8"><Outlet /></main>
    </div>
  </div>;
}
