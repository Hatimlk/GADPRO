import { useRef, useState } from 'react';
import { FileCheck2, UploadCloud } from 'lucide-react';

export default function FileDropzone({accept,file,onFile,hint,disabled=false}:{accept:string;file:File|null;onFile:(file:File|null)=>void;hint?:string;disabled?:boolean}){
  const inputRef=useRef<HTMLInputElement>(null);
  const [dragging,setDragging]=useState(false);
  const extensions=accept.split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  const accepted=(name:string)=>!extensions.length||extensions.some(ext=>name.toLowerCase().endsWith(ext));
  const pick=(files:FileList|null)=>{
    const picked=files?.[0]??null;
    if(picked&&!accepted(picked.name))return;
    onFile(picked);
  };
  return <div
    onClick={()=>!disabled&&inputRef.current?.click()}
    onDragOver={event=>{event.preventDefault();if(!disabled)setDragging(true);}}
    onDragLeave={()=>setDragging(false)}
    onDrop={event=>{event.preventDefault();setDragging(false);if(!disabled)pick(event.dataTransfer.files);}}
    className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${disabled?'cursor-not-allowed opacity-50':'cursor-pointer'} ${dragging?'border-blue-400 bg-blue-50':'border-slate-200 bg-slate-50 hover:border-slate-300'}`}
  >
    <input ref={inputRef} type="file" accept={accept} disabled={disabled} className="hidden" onChange={event=>pick(event.target.files)}/>
    {file?<>
      <FileCheck2 className="h-6 w-6 text-emerald-600"/>
      <p className="max-w-full truncate text-sm font-bold text-slate-800">{file.name}</p>
      <p className="text-xs text-slate-500">Cliquez ou déposez un autre fichier pour le remplacer</p>
    </>:<>
      <UploadCloud className="h-6 w-6 text-slate-400"/>
      <p className="text-sm font-bold text-slate-700">Glissez-déposez le fichier ici</p>
      <p className="text-xs text-slate-500">ou cliquez pour parcourir{hint?` · ${hint}`:''}</p>
    </>}
  </div>;
}
