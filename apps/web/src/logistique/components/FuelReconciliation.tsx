import { useState } from 'react';
import { logisticsApi } from '../services/api';

type Result = {
  entries: { status: 'matched' | 'ambiguous' | 'monthly_only'; source?: string }[];
  unmatchedDistributions: { id: string; kind: string }[];
};

export default function FuelReconciliation({ period }: { period: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function compare() {
    setBusy(true);
    setError('');
    try {
      setResult(await logisticsApi.get<Result>(`/fuel-tracking/reconciliation?period=${encodeURIComponent(period)}`));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rapprochement impossible.');
    } finally { setBusy(false); }
  }

  return <section className="mt-5 rounded-2xl border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-black">Rapprochement avec la Cuve G5 et Total Azrou</h2>
      <button type="button" disabled={busy} onClick={() => void compare()} className="rounded-lg border px-3 py-2 font-bold disabled:opacity-50">
        {busy ? 'Comparaison…' : 'Comparer les pleins'}
      </button>
    </div>
    {error && <p className="mt-2 text-red-700" role="alert">{error}</p>}
    {result && <dl className="mt-3 grid gap-2 sm:grid-cols-2">
      <div><dt>Rapprochés avec la Cuve G5</dt><dd className="font-bold">{result.entries.filter(row => row.source === 'dispense').length}</dd></div>
      <div><dt>Rapprochés avec Total Azrou</dt><dd className="font-bold">{result.entries.filter(row => row.source === 'station').length}</dd></div>
      <div><dt>Pleins du suivi sans correspondance</dt><dd className="font-bold">{result.entries.filter(row => row.status === 'monthly_only').length}</dd></div>
      <div><dt>Correspondances ambiguës</dt><dd className="font-bold">{result.entries.filter(row => row.status === 'ambiguous').length}</dd></div>
      <div><dt>Distributions sans rapprochement</dt><dd className="font-bold">{result.unmatchedDistributions.length}</dd></div>
    </dl>}
  </section>;
}
