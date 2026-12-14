import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, Bell, CircleDollarSign, Droplets, FileClock, RefreshCw, Wrench } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useApp } from '../../lib/AppContext';
import { logisticsApi } from '../services/api';
import type { LogisticsAlert, Page } from '../types';

type Bootstrap = {
  role: string;
  permissions: string[];
  kpis: { openInterventions: number; monthlyMaintenanceCost: number; monthlyFuelCost: number; oilChangesDue: number; documentsExpiringSoon: number };
};
type AnalyticsSnapshot = { summary: { availabilityRate: number | null } };
type MaintenanceReport = { monthly: Array<{ month: string; interventions: number; cost: number }> };

const MONTH_SHORT = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];
const gridline = '#e1e0d9';
const axisTick = { fontSize: 11, fill: '#52514e' };

function formatMonthLabel(month: string) {
  const [, m] = month.split('-').map(Number);
  return MONTH_SHORT[(m || 1) - 1] || month;
}

function formatK(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { currentUser } = useApp();
  const permissions = currentUser?.accesses?.find((a) => a.module === 'logistique')?.permissions || [];
  const canSeeAlerts = permissions.includes('*') || permissions.includes('alerts.read');

  const [data, setData] = useState<Bootstrap | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);
  const [report, setReport] = useState<MaintenanceReport | null>(null);
  const [alerts, setAlerts] = useState<Page<LogisticsAlert> | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const today = new Date().toISOString().slice(0, 10);
      const from = `${today.slice(0, 4)}-01-01`;
      const calls: Array<Promise<unknown>> = [
        logisticsApi.get<Bootstrap>('/bootstrap').then(setData),
        logisticsApi.get<AnalyticsSnapshot>(`/analytics/overview?from=${from}&to=${today}`).then(setAnalytics),
        logisticsApi.get<MaintenanceReport>('/reports/maintenance').then(setReport),
      ];
      if (canSeeAlerts) calls.push(logisticsApi.get<Page<LogisticsAlert>>('/alerts?status=open&limit=6').then(setAlerts));
      await Promise.all(calls);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chargement impossible.'); }
  };

  useEffect(() => { void load(); }, []);

  const monthly = (report?.monthly || []).map((m) => ({ ...m, label: formatMonthLabel(m.month) }));

  return <div className="mx-auto w-full max-w-7xl">
    <header>
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">Pilotage</p>
      <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">Tableau de bord Logistique & GMAO</h1>
      <p className="mt-2 max-w-3xl text-sm text-slate-500">L’essentiel du parc et de la maintenance, en un coup d’œil.</p>
    </header>
    {error && <div role="alert" className="mt-6 flex items-center justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><span>{error}</span><button onClick={() => void load()} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold">Réessayer</button></div>}
    {!data && !error && <div className="mt-8 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500"><RefreshCw className="h-5 w-5 animate-spin text-blue-600" /> Chargement du tableau de bord…</div>}
    {data && <>
      <section className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Indicateurs clés">
        <KpiCard icon={CircleDollarSign} label="Coût maintenance du mois" value={`${data.kpis.monthlyMaintenanceCost.toLocaleString('fr-FR')} DH`} />
        <KpiCard icon={Activity} label="Disponibilité" value={analytics?.summary.availabilityRate == null ? '—' : `${analytics.summary.availabilityRate.toLocaleString('fr-FR')} %`} />
        <KpiCard icon={Wrench} label="Interventions ouvertes" value={String(data.kpis.openInterventions)} onClick={() => navigate('/logistique/interventions')} />
        <KpiCard icon={Droplets} label="Vidanges à planifier" value={String(data.kpis.oilChangesDue)} onClick={() => navigate('/logistique/vidanges')} />
        <KpiCard icon={FileClock} label="Documents sous 30 jours" value={String(data.kpis.documentsExpiringSoon)} onClick={() => navigate('/logistique/documents')} />
        <KpiCard icon={CircleDollarSign} label="Carburant du mois" value={`${data.kpis.monthlyFuelCost.toLocaleString('fr-FR')} DH`} />
      </section>

      <section className="mt-7 grid gap-5 lg:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="font-black text-slate-950">Coût de maintenance · 12 derniers mois</h2>
          {monthly.length ? <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ left: -10, right: 10, top: 10, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={gridline} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={formatK} tick={axisTick} axisLine={false} tickLine={false} width={48} />
                <Tooltip formatter={(value: unknown) => [`${Number(value).toLocaleString('fr-FR')} DH`, 'Coût']} />
                <Bar dataKey="cost" name="Coût" radius={[6, 6, 0, 0]} maxBarSize={28} fill="#2a78d6" />
              </BarChart>
            </ResponsiveContainer>
          </div> : <p className="mt-4 text-sm text-slate-500">Aucune donnée de coût disponible.</p>}
        </article>

        {canSeeAlerts && <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-slate-950">À traiter aujourd’hui</h2>
            <button onClick={() => navigate('/logistique/alertes')} className="text-xs font-bold text-blue-600">Tout voir</button>
          </div>
          <div className="mt-4 space-y-3">
            {alerts?.data.length ? alerts.data.map((a) => <div key={a.id} className="flex items-start gap-3">
              <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${a.severity === 'critical' ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'}`}>
                {a.severity === 'critical' ? <AlertTriangle className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900">{a.title}</p>
                <p className="truncate text-xs text-slate-500">{a.fleet_number ? `${a.fleet_number} · ` : ''}{a.message}</p>
              </div>
            </div>) : <p className="text-sm text-slate-500">Rien à traiter pour l’instant.</p>}
          </div>
        </article>}
      </section>
    </>}
  </div>;
}

function KpiCard({ icon: Icon, label, value, onClick }: { icon: typeof Activity; label: string; value: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag onClick={onClick} className={`rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm ${onClick ? 'transition hover:border-blue-200 hover:shadow-md' : ''}`}>
    <div className="flex items-center justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-700"><Icon className="h-5 w-5" /></span><span className="text-2xl font-black text-slate-950">{value}</span></div>
    <p className="mt-4 text-xs font-semibold text-slate-500">{label}</p>
  </Tag>;
}
