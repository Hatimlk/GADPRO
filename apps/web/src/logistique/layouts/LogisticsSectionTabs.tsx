import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useApp } from '../../lib/AppContext';

export const logisticsSections = {
  parc: {
    label: 'Parc', tabs: [
      { path: '/logistique/parc', label: 'Véhicules', permission: 'assets.read' },
      { path: '/logistique/etat-parc', label: 'État du parc', permission: 'assets.read' },
      { path: '/logistique/equipements', label: 'Engins & équipements', permission: 'assets.read' },
      { path: '/logistique/conducteurs', label: 'Conducteurs', permission: 'drivers.read' },
      { path: '/logistique/affectations', label: 'Affectations', permission: 'assets.read' },
      { path: '/logistique/documents', label: 'Documents', permission: 'documents.read' },
    ],
  },
  maintenance: {
    label: 'Maintenance', tabs: [
      { path: '/logistique/vidanges', label: 'Vidanges', permission: 'plans.read' },
      { path: '/logistique/preventif', label: 'Maintenance préventive', permission: 'plans.read' },
      { path: '/logistique/plans', label: 'Plans de maintenance', permission: 'plans.read' },
      { path: '/logistique/alertes', label: 'Alertes & échéances', permission: 'alerts.read' },
    ],
  },
  fuel: {
    label: 'Carburant', tabs: [
      { path: '/logistique/suivi-carburant', label: 'Suivi mensuel', permission: 'fuel.read' },
      { path: '/logistique/suivi-cuve', label: 'Cuve G5', permission: 'fuel.read' },
      { path: '/logistique/carburant', label: 'Transactions & anomalies', permission: 'fuel.read' },
    ],
  },
  stock: {
    label: 'Stock', tabs: [
      { path: '/logistique/suivi-stock', label: 'Inventaire G5', permission: 'stock.read' },
      { path: '/logistique/pieces', label: 'Pièces de rechange', permission: 'stock.read' },
      { path: '/logistique/stock', label: 'Mouvements de pièces', permission: 'stock.read' },
      { path: '/logistique/pneumatiques', label: 'Pneumatiques', permission: 'tires.read' },
    ],
  },
  achats: {
    label: 'Achats', tabs: [
      { path: '/logistique/devis', label: 'Demandes & devis', permission: 'quotations.read' },
      { path: '/logistique/commandes', label: 'Bons de commande', permission: 'purchase_orders.read' },
      { path: '/logistique/factures', label: 'Factures & coûts', permission: 'invoices.read' },
    ],
  },
  configuration: {
    label: 'Configuration', tabs: [
      { path: '/logistique/parametres', label: 'Paramètres', permission: 'settings.read' },
      { path: '/logistique/referentiels', label: 'Référentiels', permission: 'settings.read' },
    ],
  },
} satisfies Record<string, { label: string; tabs: { path: string; label: string; permission: string }[] }>;

export function LogisticsSectionTabs({ section }: { section: keyof typeof logisticsSections }) {
  const { currentUser } = useApp();
  const { pathname } = useLocation();
  const { label, tabs } = logisticsSections[section];
  const permissions = currentUser?.accesses?.find(access => access.module === 'logistique')?.permissions ?? [];
  const can = (permission: string) => permissions.includes('*') || permissions.includes(permission);
  const visibleTabs = tabs.filter(tab => can(tab.permission));
  if (!visibleTabs.length) return <Navigate to="/403" replace />;

  const normalized = pathname.replace(/\/$/, '');
  if (!visibleTabs.some(tab => tab.path === normalized)) return <Navigate to={visibleTabs[0].path} replace />;

  return <>
    <nav aria-label={label} className="mx-auto mb-5 flex w-full max-w-7xl flex-wrap gap-2 border-b border-slate-200 pb-3">
      {visibleTabs.map(tab => <NavLink key={tab.path} to={tab.path} end className={({ isActive }) =>
        `rounded-lg px-3 py-2 text-sm font-semibold ${isActive ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`
      }>{tab.label}</NavLink>)}
    </nav>
    <Outlet />
  </>;
}
