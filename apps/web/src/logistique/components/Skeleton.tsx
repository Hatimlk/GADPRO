export function ListSkeleton({rows=4}:{rows?:number}){
  return <div className="space-y-3" role="status" aria-label="Chargement en cours">
    {Array.from({length:rows}).map((_,i)=><div key={i} className="animate-pulse rounded-2xl border border-slate-100 bg-white p-4">
      <div className="h-3.5 w-1/3 rounded bg-slate-200"/>
      <div className="mt-2.5 h-3 w-2/3 rounded bg-slate-100"/>
    </div>)}
  </div>;
}

export function CardSkeleton({count=4}:{count?:number}){
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Chargement en cours">
    {Array.from({length:count}).map((_,i)=><div key={i} className="animate-pulse rounded-2xl border border-slate-100 bg-white p-5">
      <div className="h-10 w-10 rounded-xl bg-slate-100"/>
      <div className="mt-4 h-6 w-1/2 rounded bg-slate-200"/>
      <div className="mt-3 h-3 w-2/3 rounded bg-slate-100"/>
    </div>)}
  </div>;
}

export function TableSkeleton({rows=6}:{rows?:number}){
  return <div className="divide-y" role="status" aria-label="Chargement en cours">
    {Array.from({length:rows}).map((_,i)=><div key={i} className="flex animate-pulse items-center gap-4 p-4">
      <div className="h-9 w-9 shrink-0 rounded-lg bg-slate-100"/>
      <div className="flex-1 space-y-2"><div className="h-3 w-1/3 rounded bg-slate-200"/><div className="h-3 w-1/4 rounded bg-slate-100"/></div>
    </div>)}
  </div>;
}
