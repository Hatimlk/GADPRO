import { Banknote, FileWarning, House, Shield, Truck } from 'lucide-react';

type WorkspaceAccess = { module: string; role: string; permissions: string[]; legacyUserId?: string };
type WorkspaceUser = { platformAdmin?: boolean; accesses?: WorkspaceAccess[] };

export const DASHBOARD_ROUTE = '/dashboard';
export const ADMIN_ROUTE = '/administration';

const workspaceModules = [
  {
    id: 'cheques', name: 'Suivi des Instances', category: 'Finance & Exploitation',
    description: 'Gérez les règlements, les échéances et les consommations de vos sites.',
    icon: Banknote, color: '#2563EB', ink: '#1D4ED8', tint: '#EFF6FF',
    route: '/cheques', basePath: '/cheques', requiredPermission: 'read', requiresLegacyIdentity: true, order: 1,
  },
  {
    id: 'impayes', name: 'Suivi des Impayés', category: 'Recouvrement',
    description: 'Suivez les dossiers clients, les relances et les actions de recouvrement.',
    icon: FileWarning, color: '#EA8800', ink: '#92400E', tint: '#FFF4E5',
    route: '/impayes/dashboard', basePath: '/impayes', requiredPermission: 'read', requiresLegacyIdentity: true, order: 2,
  },
  {
    id: 'logistique', name: 'Logistique & GMAO', category: 'Parc & Maintenance',
    description: 'Gérez le parc, les équipements et les opérations de maintenance.',
    icon: Truck, color: '#0D9488', ink: '#0F766E', tint: '#E8F8F5',
    route: '/logistique', basePath: '/logistique', requiredPermission: 'dashboard.read', requiresLegacyIdentity: false, order: 3,
  },
] as const;

export const MODULES = [...workspaceModules].sort((left, right) => left.order - right.order);
export type WorkspaceModule = typeof MODULES[number];
export type WorkspaceModuleId = WorkspaceModule['id'];

export const HOME_OPTION = { id: 'dashboard', name: 'Accueil PROGAD', icon: House, route: DASHBOARD_ROUTE, ink: '#173B70', tint: '#EFF4FA' } as const;
export const ADMIN_OPTION = { id: 'administration', name: 'Administration', icon: Shield, route: ADMIN_ROUTE, ink: '#6D28D9', tint: '#F5F0FF' } as const;

export function hasPermission(access: WorkspaceAccess | undefined, permission: string) {
  return !!access && (access.permissions.includes('*') || access.permissions.includes(permission));
}

export function getAccessibleModules(user: WorkspaceUser | null) {
  return MODULES.filter((module) => {
    const access = user?.accesses?.find((item) => item.module === module.id);
    return hasPermission(access, module.requiredPermission) && (!module.requiresLegacyIdentity || !!access?.legacyUserId);
  }).map((module) => module.id === 'impayes' && user?.accesses?.find((item) => item.module === module.id)?.role === 'commercial'
    ? { ...module, route: '/impayes/mes-dossiers' }
    : module);
}

export function getWorkspaceNavigation(user: WorkspaceUser | null) {
  const modules = getAccessibleModules(user);
  const canAdmin = user?.platformAdmin === true;
  const showHome = modules.length > 1 || (canAdmin && modules.length > 0);
  const entry = showHome ? DASHBOARD_ROUTE : canAdmin ? ADMIN_ROUTE : modules[0]?.route ?? DASHBOARD_ROUTE;
  const options = [...(showHome ? [HOME_OPTION] : []), ...modules, ...(canAdmin ? [ADMIN_OPTION] : [])];
  return { modules, canAdmin, showHome, entry, options, showSwitcher: modules.length + Number(canAdmin) > 1 };
}

export function isWithin(pathname: string, base: string) {
  const path = pathname.toLowerCase();
  return path === base || path.startsWith(base + '/');
}

export function getActiveModule(pathname: string) {
  return MODULES.find((module) => isWithin(pathname, module.basePath));
}

export function getPostLoginPath(destination: unknown, entry: string) {
  // The destination is captured by the route guard and always stays within the SPA.
  if (typeof destination !== 'string' || !destination.startsWith('/') || /[\\\x00-\x20]/.test(destination)) return entry;
  const url = new URL(destination, 'https://progad.invalid');
  if (url.origin !== 'https://progad.invalid' || isWithin(url.pathname, '/login') || url.pathname === '/') return entry;
  return url.pathname + url.search + url.hash;
}

const roleLabels: Record<string, string> = {
  commercial: 'Commercial', responsable_recouvrement: 'Utilisateur', lecture_seule: 'Lecture seule', admin: 'Administrateur Impayés',
  logistics_admin: 'Administrateur Logistique', fleet_manager: 'Gestionnaire de parc', maintenance_manager: 'Responsable maintenance',
  logistics_operator: 'Opérateur logistique', finance: 'Finance', read_only: 'Lecture seule',
};

export function getRoleLabel(role: string) {
  return roleLabels[role] ?? role;
}

export function getUserRole(user: WorkspaceUser, module?: WorkspaceModuleId) {
  const accesses = getAccessibleModules(user);
  const moduleId = module ?? (accesses.length === 1 ? accesses[0].id : undefined);
  const access = user.accesses?.find((item) => item.module === moduleId);
  if (module && access) return getRoleLabel(access.role);
  if (user.platformAdmin) return 'Administration de la plateforme';
  return access ? getRoleLabel(access.role) : 'Collaborateur';
}
