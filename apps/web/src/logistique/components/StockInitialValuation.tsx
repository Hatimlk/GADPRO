import { useState, type FormEvent } from 'react';
import { logisticsApi } from '../services/api';
import type { SparePart } from '../types';

export function StockInventoryCount({ part }: { part: SparePart }) {
  if (!part.inventory_on) return null;
  const date = new Date(part.inventory_on).toLocaleDateString('fr-FR',{timeZone:'UTC'});
  const quantity = (value?: string | null) => value==null?'—':Number(value).toLocaleString('fr-FR');
  return <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs">
    <dt>Inventaire du {date}</dt><dd className="font-semibold">{quantity(part.inventory_quantity)}</dd>
    <dt>Stock calculé à cette date</dt><dd className="font-semibold">{quantity(part.inventory_calculated)}</dd>
    <dt>Écart physique</dt><dd className="font-semibold">{quantity(part.inventory_difference)}</dd>
    {Number(part.inventory_undated)>0&&<div className="col-span-2 text-amber-700">
      {part.inventory_undated} mouvement(s) sans date, hors calcul à cette date.
    </div>}
  </dl>;
}

export function StockInitialValuation({ part,onSaved }: { part: SparePart; onSaved: () => void }) {
  const [editing,setEditing]=useState(false);
  const [amount,setAmount]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try{
      await logisticsApi.patch(`/spare-parts/${part.id}/initial-valuation`,{
        averageCost:Number(amount),reason,version:part.version,
      });
      setEditing(false);
      onSaved();
    }catch(err){
      setError(err instanceof Error?err.message:'Valorisation impossible.');
    }finally{setBusy(false);}
  }

  return editing?<form className="mt-3 grid gap-2 text-xs" onSubmit={submit}>
    <label>Coût moyen initial (DH)<input className="field block w-full" type="number" min="0" max="9999999999.9999"
      step="0.0001" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <label>Motif ou référence du justificatif<input className="field block w-full" required minLength={3} maxLength={2000}
      value={reason} onChange={e=>setReason(e.target.value)}/></label>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-3 py-2 font-bold text-white">Enregistrer le coût</button>
      <button type="button" disabled={busy} onClick={()=>setEditing(false)}>Annuler</button>
    </div>
  </form>:<button type="button" className="mt-3 rounded-lg border px-3 py-2 text-xs font-bold" onClick={()=>setEditing(true)}>Renseigner le coût initial</button>;
}
