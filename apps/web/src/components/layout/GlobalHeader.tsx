import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, ChevronDown, Grid3X3, LogOut, Settings, UserRound } from 'lucide-react';
import { ProgadBrand } from '../ProgadBrand';
import { useApp } from '../../lib/AppContext';
import { ADMIN_OPTION, DASHBOARD_ROUTE, getActiveModule, getUserRole, getWorkspaceNavigation, isWithin } from '../../lib/workspaces';

export const platformContainer = 'mx-auto w-full max-w-[1360px] px-4 sm:px-7 lg:px-9';
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]';
const control = `inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-2.5 text-slate-600 hover:bg-slate-100 ${focusRing}`;
const row = `flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 ${focusRing}`;

function HeaderDisclosure({ align, label, title, trigger, children }: {
  align: 'left' | 'right';
  label: string;
  title?: string;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [openAt, setOpenAt] = useState<string | null>(null);
  const { key } = useLocation();
  const open = openAt === key;
  const close = () => setOpenAt(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !group.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return <div ref={group} className="relative"
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        button.current?.focus();
        close();
      }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (!open) {
        setOpenAt(key);
        return;
      }
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('a, button') ?? []);
      if (!items.length) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(current < 0 ? (step > 0 ? 0 : items.length - 1) : (current + step + items.length) % items.length)]?.focus();
    }}>
    <button ref={button} type="button" aria-label={label} title={title} aria-controls={open ? id : undefined} aria-expanded={open}
      onClick={() => setOpenAt(open ? null : key)} className={`${control} ${open ? 'bg-slate-100' : ''}`}>
      {trigger}
    </button>
    {open && <div id={id} ref={panel} className={`fixed inset-x-3 top-[66px] z-50 max-h-[calc(100dvh-90px)] overflow-y-auto rounded-xl border border-[#E4E7EC] bg-white p-2.5 shadow-[0_12px_32px_rgba(16,24,40,0.13)] md:top-[74px] lg:absolute lg:inset-x-auto lg:top-[calc(100%+8px)] lg:w-80 ${align === 'left' ? 'lg:left-0' : 'lg:right-0'}`}>
      {children(close)}
    </div>}
  </div>;
}

function ModuleSwitcher() {
  const { currentUser } = useApp();
  const { pathname } = useLocation();
  const { options, showSwitcher } = getWorkspaceNavigation(currentUser);
  const active = getActiveModule(pathname)?.id ?? (isWithin(pathname, ADMIN_OPTION.route) ? 'administration' : isWithin(pathname, DASHBOARD_ROUTE) ? 'dashboard' : undefined);
  if (!showSwitcher) return null;
  return <HeaderDisclosure align="left" label="Changer de module" title="Changer de module" trigger={<Grid3X3 className="size-5" aria-hidden="true" />}>
    {(close) => <nav aria-label="Mes espaces de travail">
      <p className="px-2.5 pb-2 pt-1 text-xs font-semibold text-[#667085]">Mes espaces de travail</p>
      {options.map((option) => {
        const selected = active === option.id;
        return <div key={option.id} className={option.id === 'administration' ? 'mt-1.5 border-t border-slate-200 pt-1.5' : undefined}>
          <Link to={option.route} onClick={close} aria-current={selected ? 'location' : undefined}
            className={row} style={selected ? { backgroundColor: option.tint, color: option.ink, fontWeight: 600 } : undefined}>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ color: option.ink, backgroundColor: option.tint }}>
              <option.icon aria-hidden="true" className="size-4" />
            </span>
            <span className="flex-1">{option.name}</span>
            {selected && <Check className="size-4 shrink-0" aria-hidden="true" />}
          </Link>
        </div>;
      })}
    </nav>}
  </HeaderDisclosure>;
}

function UserMenu() {
  const { currentUser, logout } = useApp();
  const { pathname } = useLocation();
  if (!currentUser) return null;
  const role = getUserRole(currentUser, getActiveModule(pathname)?.id);
  const initials = currentUser.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase();

  return <HeaderDisclosure align="right" label="Ouvrir le menu du profil" trigger={<>
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#EAF1FB] text-xs font-semibold text-[#173B70]" aria-hidden="true">{initials || 'U'}</span>
    <span className="hidden max-w-40 text-left sm:block">
      <span className="block truncate text-xs font-semibold text-[#101828]">{currentUser.name}</span>
      <span className="block truncate text-[11px] text-[#667085]">{role}</span>
    </span>
    <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
  </>}>
    {(close) => <>
      <div className="px-2.5 pb-3 pt-1">
        <p className="break-words text-sm font-semibold text-[#101828]">{currentUser.name}</p>
        <p className="break-all text-xs text-[#667085]">{currentUser.email}</p>
        <p className="mt-2 text-xs font-medium text-[#173B70]">{role}</p>
      </div>
      <Link to="/profil" onClick={close} className={row}><UserRound className="size-4" aria-hidden="true" /> Mon profil</Link>
      <Link to="/profil/mot-de-passe" onClick={close} className={row}><Settings className="size-4" aria-hidden="true" /> Modifier mon mot de passe</Link>
      <div className="mt-1.5 border-t border-slate-200 pt-1.5">
        <button type="button" className={`${row} text-red-700 hover:bg-red-50`} onClick={() => { close(); void logout(); }}>
          <LogOut className="size-4" aria-hidden="true" /> Déconnexion
        </button>
      </div>
    </>}
  </HeaderDisclosure>;
}

export function GlobalHeader({ navigation, notifications }: { navigation?: ReactNode; notifications?: ReactNode }) {
  const { currentUser } = useApp();
  const { pathname } = useLocation();
  const { entry, canAdmin } = getWorkspaceNavigation(currentUser);
  const active = getActiveModule(pathname)?.name ?? (isWithin(pathname, ADMIN_OPTION.route) ? ADMIN_OPTION.name : undefined);

  return <header className="relative z-30 shrink-0 border-b border-[#E4E7EC] bg-white">
    <div className={`${platformContainer} flex h-16 items-center justify-between gap-2 md:h-[72px]`}>
      <div className="flex min-w-0 items-center gap-1 sm:gap-3">
        {navigation}
        <Link to={entry} className={`min-w-0 shrink-1 rounded ${focusRing}`}>
          <ProgadBrand className="w-[116px] sm:w-[152px]" />
        </Link>
        <ModuleSwitcher />
        {active && <p className="hidden truncate border-l border-[#E4E7EC] pl-3 text-xs font-medium text-[#667085] xl:block">{active}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
        {notifications}
        {canAdmin && <Link to={ADMIN_OPTION.route} title="Administration" aria-label="Administration"
          aria-current={isWithin(pathname, ADMIN_OPTION.route) ? 'page' : undefined} className={`${control} border border-[#E4E7EC] text-xs font-semibold`}>
          <Settings className="size-4" aria-hidden="true" /><span className="hidden lg:inline">Administration</span>
        </Link>}
        {currentUser && <UserMenu />}
      </div>
    </div>
  </header>;
}
