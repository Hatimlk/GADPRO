import { useEffect, useState, type FormEvent } from 'react';
import { format } from 'date-fns';
import { useApp } from '../../lib/AppContext';
import { DatePicker } from '../../components/DatePicker';
import { logisticsApi } from '../services/api';

const endpoint = '/fuel-tank';
const kinds = { delivery: 'Livraison', dispense: 'Distribution G5', station: 'Station Total Azrou', reading: 'Relevé Excel' };
type Kind = keyof typeof kinds;
const inputs = [
  ['liters', 'Volume (L)', 'number'], ['pump', 'Compteur pompe', 'number'],
  ['beneficiary', 'Bénéficiaire', 'text'], ['vehicle', 'Type de véhicule', 'text'], ['registration', 'Matricule', 'text'],
  ['km_start', 'Kilométrage départ', 'number'], ['km_end', 'Kilométrage arrivée', 'number'], ['unit_price', 'Prix unitaire (DH/L)', 'number'],
  ['note', 'Observation', 'text'],
] as const;
type InputKey = typeof inputs[number][0];
type Entry = Record<InputKey, string | null> & {
  id: string; kind: Kind; day: string | null; version: number; running_balance: string | null;
  source_balance: string | null; source_amount: string | null; adjustment: string; source_row: number | null;
};
type Result = { month: string | null; months: string[]; entries: Entry[]; closingBalance: string | null; imported: { filename: string } | null };
type Editor = { id?: string; version?: number; kind: Exclude<Kind, 'reading'>; day: string; values: Partial<Record<InputKey, string>> };
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });
const display = (value: number | string | null, suffix = '') => value === null ? '—' : `${number.format(Number(value))}${suffix}`;
const dateLabel = (day: string | null) => day?.split('-').reverse().join('/') ?? '—';
const button = 'rounded-xl border bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50';
const primary = 'rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';

export default function FuelTankPage() {
  const { currentUser } = useApp();
  const permissions = currentUser?.accesses?.find(access => access.module === 'logistique')?.permissions ?? [];
  const canCreate = permissions.includes('*') || permissions.includes('fuel.create');
  const canReview = permissions.includes('*') || permissions.includes('fuel.review');
  const [month, setMonth] = useState('');
  const [kind, setKind] = useState<Kind | ''>('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<Result>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<Editor>();
  useEffect(() => {
    let active = true;
    logisticsApi.get<Result>(`${endpoint}${month ? `?month=${month}` : ''}`).then(result => {
      if (active) setData(result);
    }).catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [month, revision]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); setRevision(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Opération impossible.'); }
    finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    void run(async () => {
      const values = Object.fromEntries(inputs.map(([key, , type]) => {
        const value = editor.values[key]?.trim();
        return [key, value ? (type === 'number' ? Number(value) : value) : null];
      }));
      const payload = { ...values, day: editor.day || null, kind: editor.kind };
      if (editor.id) await logisticsApi.patch(`${endpoint}/${editor.id}`, { ...payload, version: editor.version });
      else await logisticsApi.post(endpoint, payload);
      setMonth(editor.day.slice(0, 7) || 'undated');
      setEditor(undefined);
    });
  }

  const entries = data?.entries ?? [];
  const total = (category: Kind) => entries.reduce((sum, row) => sum + (row.kind === category ? Number(row.liters) : 0), 0);
  const closing = data?.closingBalance ?? null;
  const query = search.trim().toLocaleLowerCase('fr');
  const visible = entries.filter(row => (!kind || row.kind === kind) && (!query || [row.registration, row.beneficiary, row.vehicle, row.note].some(text => text?.toLocaleLowerCase('fr').includes(query))));
  const metrics: [string, number | string | null][] = [
    ['Livraisons G5', total('delivery')], ['Distributions G5', total('dispense')],
    ['Pleins Total Azrou', total('station')], ['Solde cuve en fin de période', data?.month === 'undated' ? null : closing],
  ];
  return <div className="mx-auto max-w-7xl space-y-5 pb-10">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-black">Suivi de la cuve G5</h1>
        <p className="mt-1 text-sm text-slate-500">Suivez les livraisons, distributions et le niveau de carburant de la cuve.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {data && !data.imported && canCreate && <label className={button}>
          Importer le journal Excel <input type="file" accept=".xlsx" disabled={busy} className="ml-2 max-w-52 text-xs" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            void run(async () => {
              const body = new FormData(); body.append('file', file);
              const result = await logisticsApi.upload<{ count: number }>(`${endpoint}/import`, body);
              setMonth(''); setNotice(`${number.format(result.count)} lignes importées.`);
            });
          }} />
        </label>}
        {canCreate && <button className={primary} disabled={busy} onClick={() => setEditor({ kind: 'dispense', day: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Casablanca' }).format(new Date()), values: {} })}>Nouveau mouvement</button>}
      </div>
    </header>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    {data && <>
      <div className="flex flex-wrap gap-2">
        {(() => {
          const dated = data.months.filter(value => value !== 'undated').sort();
          const years = Array.from(new Set(dated.map(value => value.slice(0, 4)))).sort((a, b) => b.localeCompare(a));
          const hasUndated = data.months.includes('undated');
          const current = month || data.month || '';
          const currentYear = current === 'undated' ? 'undated' : current ? current.slice(0, 4) : years[0] ?? (hasUndated ? 'undated' : '');
          const monthsInYear = dated.filter(value => value.slice(0, 4) === currentYear);
          const monthName = (value: string) => new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${value}-01`));
          return <>
            <select aria-label="Année" className="field capitalize" value={currentYear} onChange={event => {
              const year = event.target.value;
              if (year === 'undated') { setMonth('undated'); return; }
              setMonth(dated.find(value => value.slice(0, 4) === year) ?? '');
            }}>
              {!years.length && !hasUndated && <option value="">Aucune période</option>}
              {years.map(year => <option key={year} value={year}>{year}</option>)}
              {hasUndated && <option value="undated">Non daté</option>}
            </select>
            {currentYear !== 'undated' && monthsInYear.length > 0 && <select aria-label="Mois" className="field capitalize" value={current && current !== 'undated' ? current : monthsInYear[0]} onChange={event => setMonth(event.target.value)}>
              {monthsInYear.map(value => <option key={value} value={value}>{monthName(value)}</option>)}
            </select>}
          </>;
        })()}
        <select aria-label="Type de mouvement" className="field" value={kind} onChange={event => setKind(event.target.value as Kind | '')}>
          <option value="">Tous les mouvements</option>
          {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input aria-label="Rechercher dans le journal" className="field min-w-56" placeholder="Matricule, bénéficiaire ou note" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(([label, value]) => <article key={label} className="rounded-2xl border bg-white p-4">
          <p className="text-sm text-slate-600">{label}</p><p className={`text-xl font-bold ${label.startsWith('Solde') && value !== null && Number(value) < 10000 ? 'text-amber-700' : ''}`}>{display(value, ' L')}</p>
          {label.startsWith('Solde') && value !== null && Number(value) < 10000 && <p className="text-xs text-amber-800">Sous le seuil de 10 000 L</p>}
        </article>)}
      </section>
      <div className="overflow-x-auto rounded-2xl border bg-white">
        <table className="w-full text-sm"><thead><tr>{['Date', 'Mouvement', 'Véhicule / bénéficiaire', 'Pompe', 'Volume', 'Kilométrage', 'Prix / montant', 'Solde G5', 'Rapprochement Excel', 'Actions'].map(label => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{visible.map(row => {
            const distance = row.km_start !== null && row.km_end !== null ? Number(row.km_end) - Number(row.km_start) : null;
            const calculatedAmount = row.unit_price !== null && row.liters !== null ? Number(row.unit_price) * Number(row.liters) : null;
            const amount = row.version === 1 ? row.source_amount ?? calculatedAmount : calculatedAmount;
            return <tr key={row.id}>
              <td className="whitespace-nowrap">{dateLabel(row.day)}</td><td className="font-semibold">{kinds[row.kind]}</td>
              <td>{row.registration || row.vehicle || '—'}<p className="text-xs text-slate-500">{[row.vehicle && row.registration ? row.vehicle : null, row.beneficiary].filter(Boolean).join(' · ')}</p>{row.note && <p className="max-w-56 whitespace-pre-line text-xs text-slate-600">{row.note}</p>}</td>
              <td>{display(row.pump)}</td><td>{display(row.liters, ' L')}</td>
              <td>{display(row.km_start, ' km')}{row.km_end !== null && <p>{display(row.km_end, ' km')}</p>}{distance !== null && distance > 0 && row.liters !== null && <p className="text-xs text-slate-500">{display(100 * Number(row.liters) / distance, ' L/100 km')}</p>}</td>
              <td>{display(row.unit_price, ' DH/L')}<p>{display(amount, ' DH')}</p></td><td>{display(row.running_balance, ' L')}</td>
              <td>{display(row.source_balance, ' L')}{Number(row.adjustment) !== 0 && <p className="text-xs text-amber-800">Ajustement {display(row.adjustment, ' L')}</p>}</td>
              <td>{canReview && row.kind !== 'reading' && <div className="flex gap-2">
                <button className="font-semibold text-blue-700" disabled={busy} onClick={() => setEditor({ id: row.id, version: row.version, kind: row.kind as Editor['kind'], day: row.day ?? '', values: Object.fromEntries(inputs.map(([key]) => [key, row[key] ?? ''])) })}>Modifier</button>
                <button className="text-red-700" disabled={busy} onClick={() => { if (window.confirm('Supprimer ce mouvement du journal de la cuve ?')) void run(() => logisticsApi.delete(`${endpoint}/${row.id}?version=${row.version}`)); }}>Supprimer</button>
              </div>}</td>
            </tr>;
          })}</tbody>
        </table>
        {!visible.length && <p className="p-6 text-center text-sm text-slate-500">Aucun mouvement à afficher.</p>}
      </div>
    </>}
    {editor && <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="tank-editor" onSubmit={save} className="max-h-[90dvh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-5">
        <h2 id="tank-editor" className="mb-4 text-xl font-bold">{editor.id ? 'Modifier le mouvement' : 'Nouveau mouvement'}</h2>
        {error && <p role="alert" className="mb-3 text-red-700">{error}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Type<select className="field block w-full" value={editor.kind} onChange={event => setEditor({ ...editor, kind: event.target.value as Editor['kind'] })}>{Object.entries(kinds).filter(([key]) => key !== 'reading').map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <div className="mt-1"><DatePicker label="Date" value={editor.day ? new Date(`${editor.day}T12:00:00`) : null} onChange={date => setEditor({ ...editor, day: format(date, 'yyyy-MM-dd') })} /></div>
          {inputs.map(([key, label, type]) => <label key={key}>{label}<input className="field block w-full" type={type} min={type === 'number' ? (key === 'liters' ? '0.001' : '0') : undefined} step={type === 'number' ? 'any' : undefined} required={key === 'liters'} value={editor.values[key] ?? ''} onChange={event => setEditor({ ...editor, values: { ...editor.values, [key]: event.target.value } })} /></label>)}
        </div>
        <div className="mt-4 flex justify-end gap-2"><button type="button" className={button} onClick={() => setEditor(undefined)}>Annuler</button><button className={primary} disabled={busy}>Enregistrer</button></div>
      </form>
    </div>}
  </div>;
}
