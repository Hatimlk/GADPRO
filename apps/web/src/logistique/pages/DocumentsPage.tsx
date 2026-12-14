import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { FileWarning } from 'lucide-react';
import { useApp } from '../../lib/AppContext';
import { logisticsApi } from '../services/api';
import type { DocumentDue,VehicleDocumentMatrix,VehicleDocumentRow } from '../types';

type Status='missing'|'overdue'|'warning'|'ok';
function status(dateValue:string|null,preavisDays:number):Status{
  if(!dateValue)return 'missing';
  const days=Math.floor((new Date(dateValue).getTime()-Date.now())/86400000);
  if(days<0)return 'overdue';
  if(days<=preavisDays)return 'warning';
  return 'ok';
}
const toneClasses:Record<Status,string>={missing:'text-slate-400',overdue:'bg-red-50 text-red-700 font-bold',warning:'bg-amber-50 text-amber-800 font-semibold',ok:'text-slate-700'};
function formatDate(value:string){return new Date(`${value.slice(0,10)}T12:00:00`).toLocaleDateString('fr-FR')}

function Cell({due,preavisDays}:{due:DocumentDue|null;preavisDays:number}){
  const state=status(due?.expires_at??null,preavisDays);
  return <td className={`whitespace-nowrap p-2 text-xs ${toneClasses[state]}`}>
    {due?.expires_at?formatDate(due.expires_at):due?'Sans échéance':'—'}
  </td>;
}

export default function DocumentsPage(){
  const{currentUser}=useApp();
  const permissions=currentUser?.accesses?.find(access=>access.module==='logistique')?.permissions||[];
  const canSeeDrivers=permissions.includes('*')||permissions.includes('drivers.read');
  const[data,setData]=useState<VehicleDocumentMatrix|null>(null);
  const[error,setError]=useState('');
  useEffect(()=>{logisticsApi.get<VehicleDocumentMatrix>('/documents/vehicle-matrix').then(setData)
    .catch(reason=>setError(reason instanceof Error?reason.message:'Chargement impossible.'));},[]);
  const hasTrailers=data?.vehicles.some(vehicle=>vehicle.trailer)??false;
  return <div className="mx-auto w-full max-w-7xl pb-10">
    <header><p className="text-xs font-bold uppercase tracking-[.18em] text-blue-600">Gestion du parc</p>
      <h1 className="mt-2 text-3xl font-black">Documents</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">Échéances réglementaires par véhicule et par type de document : tachygraphe, visite technique, extincteurs, carte grise, agrément, assurance, et permis de conduire des chauffeurs.</p>
      {data&&<p className="mt-2 text-xs text-slate-400">Préavis d’alerte : {data.preavis.documentDays} jours pour les documents, {data.preavis.licenseDays} jours pour les permis.</p>}
    </header>
    {error&&<p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <div className="flex items-center justify-between border-b p-4"><h2 className="font-black">Véhicules</h2>
        <p className="text-xs text-slate-500">{data?.vehicles.length??0} véhicule(s)</p></div>
      {!data?.vehicles.length?<p className="p-12 text-center text-sm text-slate-500">{data?'Aucun véhicule dans votre périmètre.':'Chargement…'}</p>:
      <div className="overflow-x-auto"><table className="w-full">
        <thead><tr className="text-left text-xs text-slate-500">
          <th className="p-2">Véhicule</th><th className="p-2">Tachygraphe</th>
          <th className="p-2">Visite technique{hasTrailers?' (tracteur)':''}</th>{hasTrailers&&<th className="p-2">Visite technique (plateau)</th>}
          <th className="p-2">Extincteurs</th><th className="p-2">Carte grise{hasTrailers?' (tracteur)':''}</th>
          {hasTrailers&&<th className="p-2">Carte grise (plateau)</th>}
          <th className="p-2">Agrément</th><th className="p-2">Assurance</th>
        </tr></thead>
        <tbody>{data.vehicles.map(vehicle=><VehicleRow key={vehicle.id} vehicle={vehicle} preavisDays={data.preavis.documentDays} hasTrailers={hasTrailers}/>)}</tbody>
      </table></div>}
    </section>
    {canSeeDrivers&&<section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <div className="flex items-center justify-between border-b p-4"><h2 className="font-black">Permis de conduire</h2>
        <p className="text-xs text-slate-500">{data?.drivers.length??0} permis suivi(s)</p></div>
      {!data?.drivers.length?<p className="p-12 text-center text-sm text-slate-500">Aucun permis avec échéance renseignée.</p>:
      <div className="overflow-x-auto"><table className="w-full">
        <thead><tr className="text-left text-xs text-slate-500"><th className="p-2">Chauffeur</th><th className="p-2">Échéance du permis</th></tr></thead>
        <tbody>{data.drivers.map(driver=>{
          const state=status(driver.license_expiry_date,data.preavis.licenseDays);
          return <tr key={driver.id} className="border-t"><td className="p-2 text-sm font-semibold">{driver.full_name}</td>
            <td className={`p-2 text-xs ${toneClasses[state]}`}>{formatDate(driver.license_expiry_date)}{state==='overdue'&&<span className="ml-2 inline-flex items-center gap-1"><FileWarning className="h-3 w-3"/> Expiré</span>}</td></tr>;
        })}</tbody>
      </table></div>}
    </section>}
  </div>;
}

function VehicleRow({vehicle,preavisDays,hasTrailers}:{vehicle:VehicleDocumentRow;preavisDays:number;hasTrailers:boolean}){
  return <tr className="border-t align-top">
    <td className="p-2"><Link to={`/logistique/parc/${vehicle.id}`} className="text-sm font-bold text-blue-700">{vehicle.fleet_number}</Link>
      <p className="text-[11px] text-slate-400">{vehicle.registration_number||'—'}{vehicle.trailer?` · Plateau ${vehicle.trailer.fleet_number}`:''}</p></td>
    <Cell due={vehicle.tachograph} preavisDays={preavisDays}/>
    <Cell due={vehicle.technical_inspection} preavisDays={preavisDays}/>
    {hasTrailers&&(vehicle.trailer?<Cell due={vehicle.technical_inspection_trailer} preavisDays={preavisDays}/>:<td className="p-2 text-xs text-slate-300">—</td>)}
    <Cell due={vehicle.fire_extinguisher} preavisDays={preavisDays}/>
    <Cell due={vehicle.registration} preavisDays={preavisDays}/>
    {hasTrailers&&(vehicle.trailer?<Cell due={vehicle.registration_trailer} preavisDays={preavisDays}/>:<td className="p-2 text-xs text-slate-300">—</td>)}
    <Cell due={vehicle.operating_license} preavisDays={preavisDays}/>
    <Cell due={vehicle.insurance} preavisDays={preavisDays}/>
  </tr>;
}
