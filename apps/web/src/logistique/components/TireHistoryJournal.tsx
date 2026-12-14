import { useEffect, useState } from 'react';
import { logisticsApi } from '../services/api';
import type { Page } from '../types';

type Event={
  id:string;
  internal_id:string|null;
  fleet_number:string|null;
  size:string|null;
  source:{row:number;sheet:string;sourceFile:string;date:string|null;occurredOn?:string|null;serial:string|null;registration:string|null;
    position:string|null;operation:string|null;issues:string[];amountObserved:number|null};
};
const price=new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function TireHistoryJournal(){
  const [page,setPage]=useState(1);
  const [result,setResult]=useState<Page<Event>|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setError('');
    logisticsApi.get<Page<Event>>(`/tires/history?page=${page}`).then(value=>{if(active)setResult(value);},
      reason=>{if(active)setError(reason instanceof Error?reason.message:'Chargement impossible.');});
    return ()=>{active=false;};
  },[page]);
  return <section className="mt-5 overflow-hidden rounded-2xl border bg-white">
    <h2 className="p-4 font-bold">Journal des pneumatiques importés</h2>
    {error&&<p role="alert" className="px-4 pb-4 text-sm text-red-700">{error}</p>}
    {!result&&!error&&<p className="px-4 pb-4 text-sm text-slate-500">Chargement…</p>}
    {result?.data.length===0&&<p className="px-4 pb-4 text-sm text-slate-500">Aucune ligne d’historique.</p>}
    {!!result?.data.length&&<div className="overflow-auto">
      <table className="w-full text-left text-xs">
        <thead><tr><th>Date source</th><th>Pneu</th><th>Actif et emplacement</th><th>Intervention source</th><th>Montant source</th><th>Contrôle</th></tr></thead>
        <tbody>{result.data.map(({id,source,fleet_number,size})=><tr key={id} className="border-t">
          <td>{source.occurredOn?new Date(source.occurredOn).toLocaleDateString('fr-FR',{timeZone:'UTC'}):source.date??'—'}
            <small className="block text-slate-500">{source.sheet} · ligne {source.row}</small></td>
          <td>{source.serial??'—'}<small className="block text-slate-500">{size??'Dimension à confirmer'}</small></td>
          <td>{fleet_number??source.registration??'—'}<small className="block text-slate-500">{source.position??'—'}</small></td>
          <td>{source.operation??'—'}</td>
          <td>{source.amountObserved===null?'—':`${price.format(source.amountObserved)} DH`}</td>
          <td>{source.issues.join(' · ')||'—'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {result&&result.totalPages>1&&<nav className="flex items-center justify-end gap-3 border-t p-4 text-xs" aria-label="Pages du journal de pneus">
      <button disabled={page<=1} onClick={()=>setPage(value=>value-1)}>Précédent</button>
      <span>{page} / {result.totalPages}</span>
      <button disabled={page>=result.totalPages} onClick={()=>setPage(value=>value+1)}>Suivant</button>
    </nav>}
  </section>;
}
