import { useState } from 'react';
import { logisticsApi } from '../services/api';

const documentTypeLabels:Record<string,string>={tachograph:'Tachygraphe',technical_inspection:'Visite technique',fire_extinguisher:'Extincteurs',registration:'Carte grise',operating_license:'Agrément'};
const scopeLabels:Record<string,string>={tractor:'Tracteur',trailer:'Plateau'};

type PlanRow={key:string;sheet:string;row:number;category:string|null;registration:string;documentType:string;scope:string;assetId:string|null;expiresAt:string|null;rawText:string|null;issues:string[];duplicate:boolean};
type Preview={token:string;rows:PlanRow[];totals:{total:number;ready:number;issues:number;duplicates:number}};
type Result={documents:number;replayed?:boolean};

export default function VehicleDocumentHistoryImport({canConfirm}:{canConfirm:boolean}){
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
        setResult(await logisticsApi.upload<Result>('/imports/vehicle-documents/confirm',form));
      }else setPreview(await logisticsApi.upload<Preview>('/imports/vehicle-documents/preview',form));
    }catch(reason){setError(reason instanceof Error?reason.message:'Reprise impossible.');}
    finally{setBusy(false);}
  }
  return <details className="mt-6 rounded-2xl border bg-white p-5">
    <summary className="cursor-pointer font-bold">Reprise du suivi des documents véhicules (SUIVI DOC&apos;S)</summary>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <label className="text-sm"><span className="sr-only">Classeur du suivi des documents</span>
        <input type="file" accept=".xlsx" disabled={busy} onChange={event=>{
          setFile(event.currentTarget.files?.[0]??null);setPreview(null);setError('');setResult(null);
        }}/></label>
      <button type="button" disabled={!file||busy} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"
        onClick={()=>void run(false)}>Simuler la reprise</button>
    </div>
    {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {preview&&<div className="mt-4">
      <p className="text-sm">{preview.totals.total} lignes · {preview.totals.ready} prêtes · {preview.totals.issues} à revoir · {preview.totals.duplicates} déjà reprises</p>
      <div className="mt-3 max-h-96 overflow-auto rounded-lg border">
        <table className="w-full text-xs"><thead><tr><th className="p-2 text-left">Immatriculation</th><th className="p-2 text-left">Document</th><th className="p-2 text-left">Échéance</th><th className="p-2 text-left">Statut</th></tr></thead>
        <tbody>{preview.rows.map(row=><tr key={row.key} className="border-t">
          <td className="p-2">{row.registration}{row.category&&<p className="text-[11px] text-slate-400">{row.category}</p>}</td>
          <td className="p-2">{documentTypeLabels[row.documentType]??row.documentType}{row.scope==='trailer'?` (${scopeLabels.trailer})`:''}</td>
          <td className="p-2">{row.expiresAt?new Date(row.expiresAt).toLocaleDateString('fr-FR',{timeZone:'UTC'}):(row.rawText||'—')}</td>
          <td className="p-2">
            {row.duplicate&&<span className="text-slate-500">Déjà reprise</span>}
            {!row.duplicate&&!row.issues.length&&<span className="font-semibold text-emerald-700">Prête</span>}
            {!row.duplicate&&!!row.issues.length&&<span className="text-amber-800">{row.issues.join(' · ')}</span>}
          </td>
        </tr>)}</tbody></table>
      </div>
      {canConfirm&&<button type="button" disabled={busy||!!result||!preview.totals.ready}
        className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        onClick={()=>void run(true)}>Confirmer les lignes prêtes</button>}
    </div>}
    {result&&<p role="status" className="mt-3 text-sm font-bold text-emerald-700">
      {result.replayed?'Aucune nouvelle ligne admissible.':`${result.documents} document(s) créés.`}
    </p>}
  </details>;
}
