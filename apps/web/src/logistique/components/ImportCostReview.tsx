import { useEffect, useState } from 'react';
import { logisticsApi } from '../services/api';

type ReviewRow = {
  id: string;
  version: number;
  registration_number: string;
  cost_amount: string | null;
  cost_note: string | null;
  cost_issue: string;
  source_name: string;
  source_sheet: string;
  source_row: number;
};

const money = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type SourceIssue = {
  domain: string;
  source_name: string;
  source_sheet: string;
  source_row: number;
  rule: string;
  source_data: { registrationNumber?: string; inventoryNote?: string; reference?: string; day?: string };
};

export default function ImportCostReview() {
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [sourceIssues, setSourceIssues] = useState<SourceIssue[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [correction, setCorrection] = useState<{ id: string; amount: string } | null>(null);
  const load = async () => {
    setRows((await logisticsApi.get<{ data: ReviewRow[] }>('/fleet-history/cost-review')).data);
  };
  useEffect(() => {
    void Promise.all([
      load(),
      logisticsApi.get<{ data: SourceIssue[] }>('/fleet-history/import-review').then(result => setSourceIssues(result.data)),
    ]).catch((reason: Error) => setError(reason.message));
  }, []);

  async function decide(row: ReviewRow, decision: 'accepted' | 'corrected' | 'ignored') {
    setBusy(true);
    setError('');
    try {
      const amount = decision === 'corrected' ? Number(correction?.amount.replace(',', '.')) : null;
      await logisticsApi.patch(`/fleet-history/cost-review/${row.id}`, { decision, version: row.version, amount });
      setCorrection(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Décision impossible à enregistrer.');
    } finally { setBusy(false); }
  }

  return <section className="mt-6 rounded-2xl border bg-white p-5">
    <h2 className="font-black">Coûts d’intervention à revoir</h2>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!rows && !error && <p className="mt-2 text-sm text-slate-500">Chargement…</p>}
    {rows?.length === 0 && <p className="mt-2 text-sm text-slate-500">Aucun coût en attente de validation.</p>}
    <ul className="divide-y">
      {rows?.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div>
          <p className="font-bold">{row.registration_number} · {row.cost_issue}</p>
          <p>{row.cost_note ?? (row.cost_amount === null ? '—' : `${money.format(Number(row.cost_amount))} DH`)}</p>
          <p className="text-xs text-slate-500">{row.source_name} · {row.source_sheet} · ligne {row.source_row}</p>
        </div>
        {correction?.id === row.id
          ? <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void decide(row, 'corrected'); }}>
            <label className="text-xs">Montant corrigé (DH)
              <input className="field block" type="number" min="0" step="0.01" required value={correction.amount}
                onChange={event => setCorrection({ id: row.id, amount: event.target.value })} />
            </label>
            <button disabled={busy} className="rounded-lg bg-blue-600 px-3 py-2 text-white">Valider</button>
            <button type="button" disabled={busy} onClick={() => setCorrection(null)}>Annuler</button>
          </form>
          : <div className="flex gap-2">
            <button disabled={busy || row.cost_amount === null} className="rounded-lg border px-3 py-2 disabled:opacity-40"
              onClick={() => void decide(row, 'accepted')}>Accepter</button>
            <button disabled={busy} className="rounded-lg border px-3 py-2"
              onClick={() => setCorrection({ id: row.id, amount: row.cost_amount ?? '' })}>Corriger</button>
            <button disabled={busy} className="rounded-lg border px-3 py-2" onClick={() => void decide(row, 'ignored')}>Ignorer</button>
          </div>}
      </li>)}
    </ul>
    {sourceIssues.length > 0 && <details className="mt-4 border-t pt-4 text-sm">
      <summary className="cursor-pointer font-bold">Autres anomalies d’import</summary>
      <ul className="mt-2 max-h-72 divide-y overflow-auto">
        {sourceIssues.map(issue => <li className="py-2"
          key={JSON.stringify([issue.domain, issue.source_name, issue.source_sheet, issue.source_row, issue.rule])}>
          <p className="font-semibold">{issue.rule} · {issue.source_data.registrationNumber ?? issue.source_data.inventoryNote ?? issue.source_data.reference}</p>
          <p className="text-xs text-slate-500">{issue.source_name} · {issue.source_sheet} · ligne {issue.source_row}</p>
        </li>)}
      </ul>
    </details>}
  </section>;
}
