import { useState } from 'react';
import { logisticsApi } from '../services/api';

type Preview={
  token:string;
  rows:{row:number;registration:string|null;serial:string|null;position:string|null;issues:string[];blocked:boolean;duplicate:boolean}[];
  totals:{total:number;pending:number;excluded:number;newRows:number;changed:number};
};
type Result={tires:number;events:number;replayed?:boolean};

export default function TireHistoryImport({canConfirm}:{canConfirm:boolean}){
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(confirm:boolean){
    if(!file||confirm&&!preview)return;
    setError('');
    setBusy(true);
    try{
      const body=new FormData();
      body.append('file',file);
      if(confirm&&preview){
        body.append('token',preview.token);
        setResult(await logisticsApi.upload<Result>('/tires/history/confirm',body));
      }else{
        setPreview(await logisticsApi.upload<Preview>('/tires/history/preview',body));
        setResult(null);
      }
    }catch(reason){setError(reason instanceof Error?reason.message:'Impossible de traiter le classeur.');}
    finally{setBusy(false);}
  }
  return <details className="mt-6 rounded-2xl border bg-white p-5">
    <summary className="cursor-pointer font-bold">Historique des pneumatiques</summary>
    <p className="mt-2 text-sm text-slate-500">Sélectionnez le classeur contenant la feuille « Suivi Pneus ».</p>
    <div className="mt-3 flex flex-wrap gap-3">
      <label className="text-sm">
        <span className="sr-only">Classeur des pneumatiques</span>
        <input type="file" accept=".xlsx" disabled={busy}
          onChange={event=>{setFile(event.currentTarget.files?.[0]??null);setPreview(null);setResult(null);setError('');}}/>
      </label>
      <button className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50" disabled={!file||busy}
        onClick={()=>void run(false)}>Simuler la reprise</button>
    </div>
    {error&&<p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {preview&&<div className="mt-4">
      <p className="text-sm font-semibold">{preview.totals.total} lignes lues · {preview.totals.newRows} à reprendre · {preview.totals.pending} signalées · {preview.totals.excluded} hors périmètre pneus</p>
      {!!preview.totals.changed&&<p role="alert" className="mt-2 text-sm text-amber-700">Des lignes déjà reprises ont changé dans le classeur.</p>}
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-left text-xs">
          <thead><tr><th>Ligne</th><th>Actif source</th><th>N° de série</th><th>Contrôle</th></tr></thead>
          <tbody>{preview.rows.map(row=><tr key={row.row} className="border-t">
            <td>{row.row}</td><td>{row.registration??'—'}</td><td>{row.serial??'—'}</td>
            <td className="p-2">{row.issues.join(' · ')||(row.duplicate?'Déjà reprise':'Prête')}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {canConfirm&&<button className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        disabled={busy||preview.totals.newRows===0||preview.totals.changed>0||!!result}
        onClick={()=>void run(true)}>Confirmer la reprise</button>}
    </div>}
    {result&&<p role="status" className="mt-3 text-sm font-bold text-emerald-700">
      {result.replayed?'Historique déjà repris.':`${result.events} lignes archivées, dont ${result.tires} nouvelles fiches pneus.`}
    </p>}
  </details>;
}
