import { useState } from 'react';
import { logisticsApi } from '../services/api';

type Preview={
  token:string;
  writable:boolean;
  changed:boolean;
  plan:{sheet:string;type:string;serial:string|null;siteCode:string|null;sourceSites:string[];sourceSerials:string[];reasons:string[];existing:boolean;
    driverIssue:string|null;driverCandidate:string|null;siteResolutionNote:string|null;eligible:number;
    operations:{row:number;day:string|null;description:string;amount:number|null;issues:string[];duplicate:boolean}[]}[];
};
type Result={assets:number;interventions:number;replayed?:boolean};
const money=new Intl.NumberFormat('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function ForkliftHistoryImport({canConfirm}:{canConfirm:boolean}){
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(confirm:boolean){
    if(!file||confirm&&!preview)return;
    setBusy(true);
    setError('');
    try{
      const form=new FormData();
      form.append('file',file);
      if(confirm&&preview){
        form.append('token',preview.token);
        setResult(await logisticsApi.upload<Result>('/imports/forklifts/confirm',form));
      }else setPreview(await logisticsApi.upload<Preview>('/imports/forklifts/preview',form));
    }catch(reason){setError(reason instanceof Error?reason.message:'Reprise impossible.');}
    finally{setBusy(false);}
  }
  return <details className="mt-6 rounded-2xl border bg-white p-5">
    <summary className="cursor-pointer font-bold">Parc et réparations des chariots</summary>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <label className="text-sm"><span className="sr-only">Classeur du suivi des chariots</span>
        <input type="file" accept=".xlsx" disabled={busy} onChange={event=>{
          setFile(event.currentTarget.files?.[0]??null);setPreview(null);setError('');setResult(null);
        }}/></label>
      <button type="button" disabled={!file||busy} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
        onClick={()=>void run(false)}>Simuler la reprise</button>
    </div>
    {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {preview&&<div className="mt-4">
      <p className="text-sm">{preview.plan.length} fiches · {preview.plan.filter(row=>row.reasons.length>0).length} fiches à revoir · {preview.plan.reduce((total,row)=>total+row.eligible,0)} interventions prêtes</p>
      {preview.changed&&<p className="mt-2 text-sm text-amber-700" role="alert">Des lignes déjà reprises ont changé dans le classeur.</p>}
      <div className="mt-3 max-h-96 divide-y overflow-auto rounded-lg border">
        {preview.plan.map(machine=><details key={machine.sheet} className="p-3">
          <summary className="cursor-pointer text-sm font-bold">{machine.sheet} · {machine.type} · {machine.siteCode??'Site à confirmer'}</summary>
          <p className="text-xs text-slate-600">{machine.serial??'Série à confirmer'} · {machine.existing?'Actif déjà présent':'Nouvel actif'}</p>
          {!!machine.reasons.length&&<p className="mt-1 text-xs text-amber-800">{machine.reasons.join(' · ')}</p>}
          {machine.sourceSites.length>1&&<p className="mt-1 text-xs text-slate-600">Sites relevés : {machine.sourceSites.join(', ')}</p>}
          {machine.siteResolutionNote&&<p className="mt-1 text-xs text-emerald-700">Site tranché manuellement : {machine.siteResolutionNote}</p>}
          {machine.sourceSerials.length>1&&<p className="mt-1 text-xs text-slate-600">Numéros de série relevés : {machine.sourceSerials.join(', ')}</p>}
          {(machine.driverIssue||machine.driverCandidate)&&<p className="mt-1 text-xs text-slate-600">
            {machine.driverIssue??`Conducteur à valider pour une affectation : ${machine.driverCandidate}`}</p>}
          <ul className="mt-2 max-h-56 space-y-1 overflow-auto text-xs">
            {machine.operations.map(row=><li key={row.row}>
              Ligne {row.row} · {row.day?new Date(row.day).toLocaleDateString('fr-FR',{timeZone:'UTC'}):'Date à revoir'} · {row.description||'—'}{row.amount===null?'':` · ${money.format(row.amount)} DH`}
              {!!row.issues.length&&<span className="text-amber-800"> · {row.issues.join(' · ')}</span>}
              {row.duplicate&&<span className="text-slate-500"> · Déjà reprise</span>}
            </li>)}
          </ul>
        </details>)}
      </div>
      {canConfirm&&<button type="button" disabled={busy||!!result||!preview.writable||preview.changed}
        className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        onClick={()=>void run(true)}>Confirmer les lignes prêtes</button>}
    </div>}
    {result&&<p role="status" className="mt-3 text-sm font-bold text-emerald-700">
      {result.replayed?'Aucune nouvelle ligne admissible.':`${result.assets} actifs et ${result.interventions} interventions créés.`}
    </p>}
  </details>;
}
