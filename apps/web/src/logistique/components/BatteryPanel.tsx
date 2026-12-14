import { useEffect,useState,type FormEvent } from 'react';
import { format } from 'date-fns';
import { BatteryCharging,Plus } from 'lucide-react';
import { DatePicker } from '../../components/DatePicker';
import { logisticsApi } from '../services/api';
import type { AssetBattery } from '../types';

const blankForm={installedOn:'',voltage:'',quantity:'',unitCost:'',purchaseOrderReference:'',deliveryNoteReference:'',notes:''};

export default function BatteryPanel({assetId,canCreate=true}:{assetId:string;canCreate?:boolean}){
  const[batteries,setBatteries]=useState<AssetBattery[]>([]);
  const[form,setForm]=useState(blankForm);
  const[error,setError]=useState('');
  const[busy,setBusy]=useState(false);
  const load=async()=>{try{const result=await logisticsApi.get<{data:AssetBattery[]}>(`/assets/${assetId}/batteries`);setBatteries(result.data);setError('');}
    catch(e){setError(e instanceof Error?e.message:'Batteries indisponibles.');}};
  useEffect(()=>{void load();},[assetId]);
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);
    try{
      await logisticsApi.post(`/assets/${assetId}/batteries`,{
        installedOn:form.installedOn||null,voltage:form.voltage||null,
        quantity:form.quantity?Number(form.quantity):null,unitCost:form.unitCost?Number(form.unitCost):null,
        purchaseOrderReference:form.purchaseOrderReference||null,deliveryNoteReference:form.deliveryNoteReference||null,
        notes:form.notes||null,
      });
      setForm(blankForm);
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:'Enregistrement impossible.');}
    finally{setBusy(false);}
  };
  return <section className="rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex items-center justify-between"><div><h2 className="font-black">Batteries</h2>
      <p className="mt-1 text-xs text-slate-500">Historique des remplacements de batterie.</p></div>
      <BatteryCharging className="h-5 w-5 text-blue-600"/></div>
    {error&&<p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p>}
    <div className="mt-4 divide-y">
      {batteries.length===0?<p className="py-4 text-sm text-slate-500">Aucune batterie enregistrée.</p>:
        batteries.map(battery=><div key={battery.id} className="py-3 text-sm">
          <div className="flex items-center justify-between">
            <p className="font-bold">{battery.voltage||'Voltage non renseigné'}{battery.quantity?` · ${battery.quantity} unité(s)`:''}</p>
            <p className="text-xs text-slate-400">{battery.installed_on?new Date(`${battery.installed_on}T12:00:00`).toLocaleDateString('fr-FR'):'Date non renseignée'}</p>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {battery.unit_cost?`${Number(battery.unit_cost).toLocaleString('fr-FR')} DH`:''}
            {battery.purchase_order_reference?` · BC ${battery.purchase_order_reference}`:''}
            {battery.notes?` · ${battery.notes}`:''}
          </p>
        </div>)}
    </div>
    {canCreate&&<form onSubmit={submit} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-3">
      <div className="mt-1"><DatePicker label="Date de montage" value={form.installedOn?new Date(`${form.installedOn}T12:00:00`):null} onChange={date=>setForm({...form,installedOn:format(date,'yyyy-MM-dd')})}/></div>
      <label className="text-xs font-bold">Voltage<input className="field mt-1.5 w-full" placeholder="12V175A" value={form.voltage} onChange={e=>setForm({...form,voltage:e.target.value})}/></label>
      <label className="text-xs font-bold">Quantité<input type="number" min="1" className="field mt-1.5 w-full" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})}/></label>
      <label className="text-xs font-bold">Coût unitaire (DH)<input type="number" min="0" step="0.01" className="field mt-1.5 w-full" value={form.unitCost} onChange={e=>setForm({...form,unitCost:e.target.value})}/></label>
      <label className="text-xs font-bold">N° bon de commande<input className="field mt-1.5 w-full" value={form.purchaseOrderReference} onChange={e=>setForm({...form,purchaseOrderReference:e.target.value})}/></label>
      <label className="text-xs font-bold">N° bon de livraison<input className="field mt-1.5 w-full" value={form.deliveryNoteReference} onChange={e=>setForm({...form,deliveryNoteReference:e.target.value})}/></label>
      <label className="text-xs font-bold sm:col-span-3">Notes<input className="field mt-1.5 w-full" value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
      <button disabled={busy} className="sm:col-span-3 mt-auto inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white disabled:opacity-50"><Plus className="h-4 w-4"/> Enregistrer</button>
    </form>}
  </section>;
}
