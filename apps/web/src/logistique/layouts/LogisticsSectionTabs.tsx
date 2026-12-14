import { Navigate, NavLink, Outlet } from 'react-router-dom';
import { useApp } from '../../lib/AppContext';

export const logisticsSections = {
  parc: {
    label: 'Parc', permission: 'assets.read', tabs: [
      { path: '/logistique/parc', label: 'Véhicules' },
      { path: '/logistique/etat-parc', label: 'État du parc' },
      { path: '/logistique/equipements', label: 'Engins & équipements' },
    ],
  },
  fuel: {
    label: 'Carburant', permission: 'fuel.read', tabs: [
      { path: '/logistique/suivi-carburant', label: 'Suivi mensuel' },
      { path: '/logistique/suivi-cuve', label: 'Cuve G5' },
      { path: '/logistique/carburant', label: 'Transactions & anomalies' },
    ],
  },
  stock: {
    label: 'Stock', permission: 'stock.read', tabs: [
      { path: '/logistique/suivi-stock', label: 'Inventaire G5' },
      { path: '/logistique/pieces', label: 'Pièces de rechange' },
      { path: '/logistique/stock', label: 'Mouvements de pièces' },
    ],
  },
};

export function LogisticsSectionTabs({ section }: { section: keyof typeof logisticsSections }) {
  const { currentUser } = useApp();
  const { label, permission, tabs } = logisticsSections[section];
  const permissions = currentUser?.accesses?.find(access => access.module === 'logistique')?.permissions ?? [];
  if (!permissions.includes('*') && !permissions.includes(permission)) return <Navigate to="/403" replace />;

  return <>
    <nav aria-label={label} className="mx-auto mb-5 flex w-full max-w-7xl flex-wrap gap-2 border-b border-slate-200 pb-3">
      {tabs.map(tab => <NavLink key={tab.path} to={tab.path} end className={({ isActive }) =>
        `rounded-lg px-3 py-2 text-sm font-semibold ${isActive ? 'bg-blue-100 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`
      }>{tab.label}</NavLink>)}
    </nav>
    <Outlet />
  </>;
}
