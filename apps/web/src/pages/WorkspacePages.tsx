import { ArrowRight, LogOut, ShieldOff, TriangleAlert } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { GlobalHeader, platformContainer } from '../components/layout/GlobalHeader';
import { ProgadBrand } from '../components/ProgadBrand';
import { useApp } from '../lib/AppContext';
import { DASHBOARD_ROUTE, getWorkspaceNavigation } from '../lib/workspaces';

type AccessibleModule = ReturnType<typeof getWorkspaceNavigation>['modules'][number];
const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Casablanca',
});

function WelcomeBanner({ name }: { name: string }) {
  const firstName = name.trim().split(/\s+/)[0];
  return <section aria-labelledby="dashboard-title" className="flex min-h-[148px] flex-col justify-center rounded-[18px] bg-linear-to-r from-[#173B70] to-[#214B85] p-7 text-white sm:px-9">
    <h1 id="dashboard-title" className="text-[30px] font-semibold leading-tight tracking-[-0.035em] sm:text-[36px]">Bonjour{firstName && ' ' + firstName}</h1>
    <p className="mt-2 text-[15px] text-[#E2ECFA] first-letter:uppercase">{dateFormatter.format(new Date())}</p>
  </section>;
}

function ModuleCard({ module }: { module: AccessibleModule }) {
  return <Link to={module.route}
    className="group flex min-h-[226px] flex-col rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_2px_5px_rgba(16,24,40,0.04)] transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-(--module-color) hover:shadow-[0_8px_18px_rgba(16,24,40,0.08)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] motion-reduce:transform-none motion-reduce:transition-none"
    style={{ '--module-color': module.color } as React.CSSProperties}>
    <span className="grid size-11 place-items-center rounded-xl" style={{ color: module.ink, backgroundColor: module.tint }}>
      <module.icon className="size-[21px]" aria-hidden="true" />
    </span>
    <p className="mt-4 text-xs font-medium text-[#667085]">{module.category}</p>
    <h3 className="mt-1 text-lg font-semibold tracking-tight text-[#101828]">{module.name}</h3>
    <p className="mt-2 max-w-[42ch] text-sm leading-5 text-[#667085]">{module.description}</p>
    <span style={{ color: module.ink }} className="mt-auto flex items-center gap-2 pt-5 text-sm font-semibold">
      Accéder au module <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none" aria-hidden="true" />
    </span>
  </Link>;
}

export function DashboardPage() {
  const { currentUser } = useApp();
  const { entry, modules } = getWorkspaceNavigation(currentUser);
  if (entry !== DASHBOARD_ROUTE) return <Navigate to={entry} replace />;
  if (!modules.length) return <NoAccessPage />;

  return <div className="min-h-screen bg-[#F6F8FB] font-sans text-[#101828]">
    <GlobalHeader />
    <main className={`${platformContainer} pb-10 pt-6 sm:pt-8`}>
      <WelcomeBanner name={currentUser?.name ?? ''} />
      <section aria-labelledby="workspaces-title" className="mt-7 sm:mt-8">
        <h2 id="workspaces-title" className="mb-4 text-xl font-semibold tracking-tight">Mes espaces de travail</h2>
        <div className={`grid gap-5 sm:grid-cols-2 lg:gap-6 ${modules.length >= 3 ? 'lg:grid-cols-3' : ''} ${modules.length >= 4 ? 'xl:grid-cols-4' : ''}`}>
          {modules.map((module) => <ModuleCard key={module.id} module={module} />)}
        </div>
      </section>
    </main>
  </div>;
}

function NoAccessPage() {
  const { logout } = useApp();
  return <div className="min-h-screen bg-[#F6F8FB]">
    <GlobalHeader />
    <main className={`${platformContainer} py-12`}>
      <section className="mx-auto max-w-xl rounded-2xl border border-[#E4E7EC] bg-white p-6 sm:p-9">
        <ShieldOff className="mb-4 size-6 text-[#173B70]" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-[#101828]">Aucun espace de travail ne vous est actuellement attribué.</h1>
        <p className="mt-3 text-sm text-[#667085]">Veuillez contacter votre administrateur pour obtenir un accès.</p>
        <button type="button" onClick={() => void logout()} className="action secondary mt-6">
          <LogOut className="size-4" aria-hidden="true" /> Déconnexion
        </button>
      </section>
    </main>
  </div>;
}

export function SessionErrorPage() {
  const { retrySession, logout, logoutError } = useApp();
  return <main className="grid min-h-screen place-items-center bg-[#F6F8FB] p-4">
    <section className="w-full max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
      <ProgadBrand className="mb-6 w-36" />
      <TriangleAlert className="mb-3 size-5 text-amber-700" aria-hidden="true" />
      <h1 className="text-xl font-semibold">{logoutError ? 'Déconnexion interrompue' : 'Impossible de vérifier vos accès'}</h1>
      <p className="mt-2 text-sm text-[#667085]" role="alert">{logoutError ? 'La fermeture de votre session n’a pas pu être confirmée.' : 'PROGAD n’a pas pu charger votre session et vos autorisations.'}</p>
      <button type="button" onClick={() => void (logoutError ? logout() : retrySession())} className="action primary mt-5">Réessayer</button>
    </section>
  </main>;
}
