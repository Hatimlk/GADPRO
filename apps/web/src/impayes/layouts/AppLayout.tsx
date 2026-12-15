import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { createPortal } from 'react-dom';
import { ProgadBrand } from '../../components/ProgadBrand';
import { useApp } from '../../lib/AppContext';
import { ROLE_LABELS, cn } from '../utils';
import { useAlerts } from '../hooks/useAlerts';
import { api } from '../services/api';
import {
  LayoutDashboard,
  FileText,
  Bell,
  Settings,
  LogOut,
  Grid2X2,
  Menu,
  Scale,
  User,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  ChevronDown,
  Mail,
} from 'lucide-react';
import { useEffect, useState } from 'react';

type AppNotification = {
  id: string;
  dossier_id: string;
  titre: string;
  message: string;
  lu: boolean;
  date_creation: string;
};

const SIDEBAR_PREFERENCE = 'progad-impayes-sidebar-collapsed';
const DESKTOP_QUERY = '(min-width: 64rem)';

export function AppLayout() {
  const { user, logout } = useAuth();
  const { currentUser } = useApp();
  const navigate = useNavigate();
  const { rappels, dormants, contentieux } = useAlerts();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  const [compactPreference, setCompactPreference] = useState(() => localStorage.getItem(SIDEBAR_PREFERENCE) === 'true');
  const [tooltip, setTooltip] = useState<{ label: string; left: number; top: number } | null>(null);
  const collapsed = isDesktop && compactPreference;
  const [accountOpen, setAccountOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const alertCount = rappels.length + dormants.length + contentieux.length;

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

  const closeSidebar = () => {
    setSidebarOpen(false);
    hideTooltip();
  };

  const toggleSidebar = () => {
    const next = !compactPreference;
    setCompactPreference(next);
    localStorage.setItem(SIDEBAR_PREFERENCE, String(next));
    hideTooltip();
  };

  const loadNotifications = async () => {
    try {
      const data = await api.getNotifications();
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Ne pas perturber la navigation si le service de notifications est indisponible.
    }
  };

  useEffect(() => {
    loadNotifications();
    const interval = window.setInterval(loadNotifications, 30000);
    return () => window.clearInterval(interval);
  }, [user?.id]);

  useEffect(() => {
    document.title = 'Suivi des Impayés · PROGAD';
    return () => {
      document.title = 'PROGAD · ERP interne GADIMAT';
    };
  }, []);

  const openNotification = async (notification: AppNotification) => {
    if (!notification.lu) {
      await api.markNotificationRead(notification.id).catch(() => undefined);
      setNotifications((items) => items.map((item) => item.id === notification.id ? { ...item, lu: true } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    setNotificationsOpen(false);
    navigate(`/impayes/dossiers/${notification.dossier_id}`);
  };

  const markAllRead = async () => {
    await api.markAllNotificationsRead();
    setNotifications((items) => items.map((item) => ({ ...item, lu: true })));
    setUnreadCount(0);
  };

  const handleLogout = async () => {
    hideTooltip();
    await logout();
    navigate('/login');
  };

  const isCommercial = user?.role === 'commercial';
  const hasPersonalPortfolio = isCommercial || user?.role === 'responsable_recouvrement';
  const hasInstances = currentUser?.accesses?.some((access) => access.module === 'cheques') ?? false;

  const links = [
      ...(isCommercial
    ? [
        { to: '/impayes/mes-dossiers', icon: User, label: 'Mes Dossiers' },
        { to: '/impayes/alertes', icon: Bell, label: 'Alertes', badge: alertCount },
      ]
    : [
        { to: '/impayes/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
        ...(hasPersonalPortfolio
          ? [{ to: '/impayes/mes-dossiers', icon: User, label: 'Mes dossiers' }]
          : []),
        { to: '/impayes/dossiers', icon: FileText, label: 'Dossiers' },
        { to: '/impayes/alertes', icon: Bell, label: 'Alertes', badge: alertCount },
        ...(user?.role === 'admin'
          ? [{ to: '/impayes/derogation', icon: Scale, label: 'Dérogations' }]
          : []),
        ...(user?.role === 'admin'
          ? [{ to: '/impayes/admin', icon: Settings, label: 'Paramètres' }]
          : []),
      ]),
    ];

  const moduleLinks = [
    { to: '/dashboard', icon: Grid2X2, label: 'Accueil PROGAD' },
    ...(hasInstances ? [{ to: '/cheques', icon: FileText, label: 'Suivi des instances' }] : []),
  ];

  return (
    <div className="flex h-[100dvh] bg-[#f5f7fb]">
      {sidebarOpen && (
        <button type="button" aria-label="Fermer la navigation" className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden" onClick={closeSidebar} />
      )}
      <aside
        id="impayes-sidebar"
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
          <ProgadBrand tone="dark" variant={collapsed ? 'compact' : 'full'} className={collapsed ? 'w-[38px]' : 'w-[174px]'} />
          {!collapsed && <p className="absolute bottom-3 left-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Suivi des impayés</p>}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-controls="impayes-navigation"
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

        <nav id="impayes-navigation" aria-label="Navigation Suivi des impayés" onScroll={hideTooltip} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 [scrollbar-width:none]">
          <div className={cn('space-y-1', !collapsed && 'rounded-2xl bg-slate-800/25 p-1.5')}>
            {links.map((link) => {
              const count = link.badge ?? 0;
              const label = count > 0 ? `${link.label} (${count})` : link.label;
              return (
                <NavLink
                  key={link.to}
                  to={link.to}
                  onClick={closeSidebar}
                  aria-label={label}
                  {...tooltipEvents(label)}
                  className={({ isActive }) => cn(
                    'relative flex min-w-0 items-center rounded-xl text-xs font-semibold leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-blue-400',
                    collapsed ? 'mx-auto h-11 w-11 justify-center' : 'gap-3 px-3 py-2.5',
                    isActive ? 'bg-blue-500/15 text-blue-300 ring-1 ring-inset ring-blue-400/15' : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100',
                  )}
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className={cn('absolute left-0 h-5 w-[3px] rounded-r-full bg-blue-400', collapsed && '-left-1')} />}
                      <link.icon aria-hidden="true" className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.4 : 1.8} />
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{link.label}</span>}
                      {count > 0 && (
                        <span aria-hidden="true" className={cn(
                          'shrink-0 rounded-full bg-danger-600 px-1.5 text-[10px] font-bold leading-4 text-white',
                          collapsed && 'absolute right-0.5 top-0.5',
                        )}>
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>

        <div className="shrink-0 border-t border-slate-800 p-3">
          <div className="grid gap-2">
            {moduleLinks.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                onClick={closeSidebar}
                aria-label={link.label}
                {...tooltipEvents(link.label)}
                className={cn(
                  'flex items-center rounded-xl border border-slate-700/70 text-xs font-bold text-slate-200 transition hover:bg-slate-800',
                  collapsed ? 'mx-auto h-11 w-11 justify-center' : 'gap-3 px-3 py-2.5',
                )}
              >
                <link.icon className="h-4 w-4 shrink-0" />
                {!collapsed && link.label}
              </NavLink>
            ))}
          </div>
          <div className={cn('mt-3 flex items-center border-t border-slate-800 pt-3', collapsed ? 'justify-center' : 'gap-3 px-1')}>
            {!collapsed && <>
              <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-600/20 text-xs font-bold text-blue-300">{user?.nom?.charAt(0) || '?'}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-slate-200">{user?.nom}</p>
                <p className="truncate text-[10px] text-slate-400">{user?.role ? ROLE_LABELS[user.role] : ''}</p>
              </div>
            </>}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Se déconnecter"
              title={collapsed ? undefined : 'Se déconnecter'}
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

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Desktop & Mobile Header Bar */}
        <header className="flex items-center justify-between gap-2 px-3 py-3 sm:px-5 sm:py-3.5 bg-white border-b border-gray-200/80 shadow-2xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 text-gray-600 hover:bg-gray-100 rounded-xl"
              aria-label="Ouvrir le menu"
              aria-expanded={sidebarOpen}
              aria-controls="impayes-sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-base font-bold text-gray-900 tracking-tight sm:text-lg">Suivi des Impayés</h2>
              <p className="hidden text-xs text-gray-500 sm:block">Dernière mise à jour : aujourd’hui</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Quick date display */}
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-100/80 text-xs font-medium text-gray-600 border border-gray-200/50">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Session active: <span className="text-gray-900 font-semibold">{user?.nom}</span>
            </div>

            {/* Notification alert icon */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((open) => !open);
                  setAccountOpen(false);
                  loadNotifications();
                }}
                className="relative p-2 text-gray-500 hover:text-brand-600 hover:bg-gray-100 rounded-xl transition-colors"
                title="Notifications"
                aria-label={`${unreadCount} notification(s) non lue(s)`}
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex min-w-4.5 h-4.5 items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <>
                  <button type="button" className="fixed inset-0 z-40 cursor-default" onClick={() => setNotificationsOpen(false)} aria-label="Fermer les notifications" />
                  <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl shadow-slate-900/10">
                    <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                      <div>
                        <p className="text-sm font-bold text-gray-950">Notifications</p>
                        <p className="text-xs text-gray-500">{unreadCount} non lue(s)</p>
                      </div>
                      {unreadCount > 0 && <button onClick={markAllRead} className="text-xs font-semibold text-brand-600 hover:text-brand-700">Tout marquer comme lu</button>}
                    </div>
                    <div className="max-h-96 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="px-5 py-10 text-center text-sm text-gray-500">Aucune notification</div>
                      ) : notifications.map((notification) => (
                        <button
                          key={notification.id}
                          type="button"
                          onClick={() => openNotification(notification)}
                          className={cn('block w-full border-b border-gray-100 px-4 py-3 text-left transition hover:bg-gray-50', !notification.lu && 'bg-brand-50/60')}
                        >
                          <div className="flex gap-3">
                            <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', notification.lu ? 'bg-gray-200' : 'bg-brand-600')} />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900">{notification.titre}</p>
                              <p className="mt-0.5 line-clamp-2 text-xs text-gray-600">{notification.message}</p>
                              <p className="mt-1.5 text-[11px] text-gray-400">{new Date(notification.date_creation).toLocaleString('fr-FR')}</p>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => { setNotificationsOpen(false); navigate('/impayes/alertes'); }} className="w-full border-t border-gray-100 px-4 py-3 text-center text-xs font-semibold text-brand-600 hover:bg-gray-50">Voir toutes les alertes</button>
                  </div>
                </>
              )}
            </div>

            {/* Account menu */}
            <div className="relative border-l border-gray-200 pl-2">
              <button
                type="button"
                onClick={() => setAccountOpen((open) => !open)}
                className="flex items-center gap-2 rounded-xl p-1.5 pr-2 text-left transition hover:bg-gray-100"
                aria-expanded={accountOpen}
                aria-label="Ouvrir le menu du compte"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 text-xs font-bold text-white shadow-sm">
                  {user?.nom?.charAt(0) || 'U'}
                </div>
                <div className="hidden min-w-0 sm:block">
                  <p className="max-w-[150px] truncate text-xs font-bold text-gray-900">{user?.nom}</p>
                  <p className="text-[10px] text-gray-500">{user?.role ? ROLE_LABELS[user.role] : ''}</p>
                </div>
                <ChevronDown className={cn('hidden h-4 w-4 text-gray-400 transition sm:block', accountOpen && 'rotate-180')} />
              </button>

              {accountOpen && (
                <>
                <button
                  type="button"
                  className="fixed inset-0 z-40 cursor-default"
                  onClick={() => setAccountOpen(false)}
                  aria-label="Fermer le menu du compte"
                />
                <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-72 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl shadow-slate-900/10">
                  <div className="bg-gradient-to-br from-slate-50 to-brand-50/60 p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-indigo-600 font-bold text-white shadow-sm">
                        {user?.nom?.charAt(0) || 'U'}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-gray-950">{user?.nom}</p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-gray-500">
                          <Mail className="h-3 w-3" /> {user?.email}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 ring-1 ring-brand-100">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {user?.role ? ROLE_LABELS[user.role] : ''}
                    </div>
                  </div>
                  <div className="space-y-1 p-2">
                    <button
                      onClick={() => {
                        navigate(isCommercial ? '/impayes/mes-dossiers' : '/impayes/dashboard');
                        setAccountOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-100"
                    >
                      <User className="h-4 w-4 text-gray-400" />
                      {isCommercial ? 'Mon portefeuille' : 'Mon espace de gestion'}
                    </button>
                    <button
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" /> Se déconnecter
                    </button>
                  </div>
                </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Dynamic page outlet */}
        <main className="flex-1 space-y-4 overflow-x-hidden overflow-y-auto p-3 sm:space-y-6 sm:p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

