import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export default function EmptyState({icon:Icon=Inbox,title,description,action}:{icon?:typeof Inbox;title:string;description?:string;action?:ReactNode}){
  return <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-10 text-center">
    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-400"><Icon className="h-7 w-7"/></span>
    <div>
      <p className="font-bold text-slate-700">{title}</p>
      {description&&<p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
    </div>
    {action}
  </div>;
}
