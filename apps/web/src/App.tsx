import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AppProvider, useApp } from './lib/AppContext';
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary';
import { InstallAppPrompt } from './components/InstallAppPrompt';
import { Layout } from './components/layout/Layout';
import { AuthProvider as ImpayesAuthProvider } from './impayes/contexts/AuthContext';
import { AppLayout as ImpayesLayout } from './impayes/layouts/AppLayout';
import { LogisticsLayout } from './logistique/layouts/LogisticsLayout';
import { LogisticsSectionTabs } from './logistique/layouts/LogisticsSectionTabs';
import { ForbiddenPage, NotFoundPage, AdministrationPage } from './pages/PlatformPages';
import { DashboardPage, SessionErrorPage } from './pages/WorkspacePages';
import { ProfilePage } from './pages/ProfilePage';
import { ADMIN_ROUTE, DASHBOARD_ROUTE, getWorkspaceNavigation, hasPermission, type WorkspaceModuleId } from './lib/workspaces';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const ChequesDashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const BankAccounts = lazy(() => import('./pages/BankAccounts').then((m) => ({ default: m.BankAccounts })));
const RegleChecks = lazy(() => import('./pages/RegleChecks').then((m) => ({ default: m.RegleChecks })));
const Instances = lazy(() => import('./pages/Instances').then((m) => ({ default: m.Instances })));
const PrintModule = lazy(() => import('./pages/PrintModule').then((m) => ({ default: m.PrintModule })));
const Virements = lazy(() => import('./pages/Virements').then((m) => ({ default: m.Virements })));
const Roles = lazy(() => import('./pages/Roles').then((m) => ({ default: m.Roles })));
const Calendar = lazy(() => import('./pages/Calendar').then((m) => ({ default: m.Calendar })));
const Partners = lazy(() => import('./pages/Partners').then((m) => ({ default: m.Partners })));
const Consumptions = lazy(() => import('./pages/Consumptions').then((m) => ({ default: m.Consumptions })));
const ConsumptionBranch = lazy(() => import('./pages/ConsumptionBranch').then((m) => ({ default: m.ConsumptionBranch })));
const Guide = lazy(() => import('./pages/Guide').then((m) => ({ default: m.Guide })));
const ImpayesDashboard = lazy(() => import('./impayes/pages/DashboardPage'));
const Dossiers = lazy(() => import('./impayes/pages/DossiersPage'));
const DossierDetail = lazy(() => import('./impayes/pages/DossierDetailPage'));
const Commercial = lazy(() => import('./impayes/pages/CommercialPage'));
const Alerts = lazy(() => import('./impayes/pages/AlertsPage'));
const Derogation = lazy(() => import('./impayes/pages/DerogationPage'));
const ImpayesAdmin = lazy(() => import('./impayes/pages/AdminPage'));
const LogisticsDashboard = lazy(() => import('./logistique/pages/DashboardPage'));
const LogisticsAssets = lazy(() => import('./logistique/pages/AssetsPage'));
const LogisticsAssetDetail = lazy(() => import('./logistique/pages/AssetDetailPage'));
const LogisticsDrivers = lazy(() => import('./logistique/pages/DriversPage'));
const LogisticsAssignments = lazy(() => import('./logistique/pages/AssignmentsPage'));
const LogisticsDocuments = lazy(() => import('./logistique/pages/DocumentsPage'));
const LogisticsFleetHistory = lazy(() => import('./logistique/pages/FleetHistoryPage'));
const LogisticsReferences = lazy(() => import('./logistique/pages/ReferencesPage'));
const LogisticsProviders = lazy(() => import('./logistique/pages/ProvidersPage'));
const LogisticsInterventions = lazy(() => import('./logistique/pages/InterventionsPage'));
const LogisticsInterventionDetail = lazy(() => import('./logistique/pages/InterventionDetailPage'));
const LogisticsPlans = lazy(() => import('./logistique/pages/MaintenancePlansPage'));
const LogisticsPreventive = lazy(() => import('./logistique/pages/PreventivePage'));
const LogisticsOilChanges = lazy(() => import('./logistique/pages/OilChangesPage'));
const LogisticsAlerts = lazy(() => import('./logistique/pages/LogisticsAlertsPage'));
const LogisticsReports = lazy(() => import('./logistique/pages/LogisticsReportsPage'));
const LogisticsFuel = lazy(() => import('./logistique/pages/FuelPage'));
const LogisticsFuelTracking = lazy(() => import('./logistique/pages/FuelTrackingPage'));
const LogisticsFuelTank = lazy(() => import('./logistique/pages/FuelTankPage'));
const LogisticsTires = lazy(() => import('./logistique/pages/TiresPage'));
const LogisticsSpareParts = lazy(() => import('./logistique/pages/SparePartsPage'));
const LogisticsStock = lazy(() => import('./logistique/pages/StockPage'));
const LogisticsInventoryTracking = lazy(() => import('./logistique/pages/InventoryTrackingPage'));
const LogisticsQuotations = lazy(() => import('./logistique/pages/QuotationsPage'));
const LogisticsPurchaseOrders = lazy(() => import('./logistique/pages/PurchaseOrdersPage'));
const LogisticsInvoices = lazy(() => import('./logistique/pages/InvoicesPage'));
const LogisticsImports = lazy(() => import('./logistique/pages/ImportsPage'));
const LogisticsSettings = lazy(() => import('./logistique/pages/SettingsPage'));
const LogisticsAudit = lazy(() => import('./logistique/pages/AuditPage'));

function ProtectedRoute({ module, administration, children }: { module?: WorkspaceModuleId; administration?: boolean; children: ReactNode }) {
  const { currentUser, initialized, sessionError, logoutError, signedOut } = useApp();
  const { pathname, search, hash } = useLocation();
  if (!initialized) return <Loading />;
  if (sessionError || logoutError) return <SessionErrorPage />;
  if (!currentUser) return <Navigate to="/login" replace state={signedOut ? undefined : { from: pathname + search + hash }} />;
  const { canAdmin, modules } = getWorkspaceNavigation(currentUser);
  if ((administration && !canAdmin) || (module && !modules.some((item) => item.id === module))) {
    return <Navigate to="/403" replace />;
  }
  return <>{children}</>;
}

function ImpayesGate() {
  return <ProtectedRoute module="impayes"><ImpayesAuthProvider><Outlet /></ImpayesAuthProvider></ProtectedRoute>;
}

function ImpayesEntry() {
  const { currentUser } = useApp();
  const destination = getWorkspaceNavigation(currentUser).modules.find((module) => module.id === 'impayes')?.route;
  return <Navigate to={destination ?? DASHBOARD_ROUTE} replace />;
}
function LegacyConsumptionBranchRedirect() {
  const { code } = useParams();
  return <Navigate to={`/cheques/consommations/branches/${encodeURIComponent(code || '')}`} replace />;
}
function ChequesAdmin({ children }: { children: ReactNode }) {
  const { currentUser } = useApp();
  const access = currentUser?.accesses?.find((item) => item.module === 'cheques');
  return access?.role === 'Administrateur' && hasPermission(access, 'admin') ? <>{children}</> : <Navigate to="/403" replace />;
}

export default function App() {
  return <BrowserRouter><AppProvider><InstallAppPrompt /><ChunkErrorBoundary><Suspense fallback={<Loading />}><Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path={DASHBOARD_ROUTE} element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
    <Route path={ADMIN_ROUTE} element={<ProtectedRoute administration><AdministrationPage /></ProtectedRoute>} />
    <Route path="/profil" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
    <Route path="/profil/mot-de-passe" element={<ProtectedRoute><ProfilePage changePassword /></ProtectedRoute>} />
    <Route path="/cheques" element={<ProtectedRoute module="cheques"><Layout /></ProtectedRoute>}>
      <Route index element={<ChequesDashboard />} />
      <Route path="comptes" element={<BankAccounts />} /><Route path="regles" element={<RegleChecks />} />
      <Route path="instances" element={<Instances />} /><Route path="impression" element={<PrintModule />} />
      <Route path="virements" element={<Virements />} /><Route path="roles" element={<ChequesAdmin><Roles /></ChequesAdmin>} />
      <Route path="calendrier" element={<Calendar />} /><Route path="partenaires" element={<Partners />} /><Route path="guide" element={<Guide />} />
      <Route path="consommations" element={<Consumptions />} />
      <Route path="consommations/branches/:code" element={<ConsumptionBranch />} />
    </Route>
    <Route element={<ImpayesGate />}><Route path="/impayes" element={<ImpayesLayout />}>
      <Route index element={<ImpayesEntry />} /><Route path="dashboard" element={<ImpayesDashboard />} />
      <Route path="dossiers" element={<Dossiers />} /><Route path="dossiers/:id" element={<DossierDetail />} />
      <Route path="mes-dossiers" element={<Commercial />} /><Route path="alertes" element={<Alerts />} />
      <Route path="derogation" element={<Derogation />} /><Route path="admin" element={<ImpayesAdmin />} />
    </Route></Route>
    <Route path="/logistique" element={<ProtectedRoute module="logistique"><LogisticsLayout /></ProtectedRoute>}>
      <Route index element={<LogisticsDashboard />} />
      <Route path="rapports" element={<LogisticsReports />} />
      <Route path="parc/:id" element={<LogisticsAssetDetail />} />
      <Route path="equipements/:id" element={<LogisticsAssetDetail />} />
      <Route element={<LogisticsSectionTabs section="parc" />}>
        <Route path="parc" element={<LogisticsAssets group="vehicles" />} />
        <Route path="etat-parc" element={<LogisticsFleetHistory />} />
        <Route path="equipements" element={<LogisticsAssets group="equipment" />} />
        <Route path="conducteurs" element={<LogisticsDrivers />} />
        <Route path="affectations" element={<LogisticsAssignments />} />
        <Route path="documents" element={<LogisticsDocuments />} />
      </Route>
      <Route path="interventions" element={<LogisticsInterventions />} />
      <Route path="interventions/:id" element={<LogisticsInterventionDetail />} />
      <Route element={<LogisticsSectionTabs section="maintenance" />}>
        <Route path="preventif" element={<LogisticsPreventive />} />
        <Route path="vidanges" element={<LogisticsOilChanges />} />
        <Route path="plans" element={<LogisticsPlans />} />
        <Route path="alertes" element={<LogisticsAlerts />} />
      </Route>
      <Route element={<LogisticsSectionTabs section="fuel" />}>
        <Route path="carburant" element={<LogisticsFuel />} />
        <Route path="suivi-carburant" element={<LogisticsFuelTracking />} />
        <Route path="suivi-cuve" element={<LogisticsFuelTank />} />
      </Route>
      <Route element={<LogisticsSectionTabs section="stock" />}>
        <Route path="pieces" element={<LogisticsSpareParts />} />
        <Route path="stock" element={<LogisticsStock />} />
        <Route path="suivi-stock" element={<LogisticsInventoryTracking />} />
        <Route path="pneumatiques" element={<LogisticsTires />} />
      </Route>
      <Route path="prestataires" element={<LogisticsProviders />} />
      <Route element={<LogisticsSectionTabs section="achats" />}>
        <Route path="devis" element={<LogisticsQuotations />} />
        <Route path="commandes" element={<LogisticsPurchaseOrders />} />
        <Route path="factures" element={<LogisticsInvoices />} />
      </Route>
      <Route path="imports" element={<LogisticsImports />} />
      <Route element={<LogisticsSectionTabs section="configuration" />}>
        <Route path="parametres" element={<LogisticsSettings />} />
        <Route path="referentiels" element={<LogisticsReferences />} />
      </Route>
      <Route path="audit" element={<LogisticsAudit />} />
    </Route>
    <Route path="/consommations" element={<Navigate to="/cheques/consommations" replace />} />
    <Route path="/impayes/consommations" element={<Navigate to="/cheques/consommations" replace />} />
    <Route path="/impayes/consommations/branches/:code" element={<LegacyConsumptionBranchRedirect />} />
    <Route path="/403" element={<ForbiddenPage />} /><Route path="/404" element={<NotFoundPage />} />
    <Route path="/" element={<Navigate to={DASHBOARD_ROUTE} replace />} /><Route path="*" element={<NotFoundPage />} />
  </Routes></Suspense></ChunkErrorBoundary></AppProvider></BrowserRouter>;
}
function Loading() { return <div role="status" aria-label="Chargement de la session" className="flex min-h-screen items-center justify-center bg-slate-50"><div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-200 border-t-blue-600" /></div>; }
