import { readFileSync } from 'node:fs';
import pg from 'pg';
import { applyStockHistoryPlan, approveStockReferences, loadStockHistoryPlan } from '../domains/logistique/services/nativeStockHistory.js';

const args=process.argv.slice(2);
const mode=args.shift()??'--dry-run';
const apply=mode==='--apply';
const actorId=apply?args.shift():null;
const selectionPath=args[0]==='--references'?args[1]:null;
if(!['--dry-run','--apply'].includes(mode)||args.length!==0&&!(args.length===2&&selectionPath)
  ||apply&&(!selectionPath||!(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(actorId??'')))){
  throw new Error('Utilisation : migrate-logistics-native-stock.js --dry-run [--references <JSON>] | --apply <utilisateur> --references <JSON>');
}
if(!process.env.LOGISTICS_DATABASE_URL)throw new Error('Renseignez LOGISTICS_DATABASE_URL.');
const target=new URL(process.env.LOGISTICS_DATABASE_URL);
if(apply&&(target.pathname!=='/gadimat_logistique'||!['127.0.0.1','localhost','[::1]'].includes(target.hostname))){
  throw new Error('La reprise est réservée à la base Logistique locale.');
}
const approved=selectionPath?approveStockReferences(JSON.parse(readFileSync(selectionPath,'utf8'))):null;
const client=new pg.Client({connectionString:target.href,statement_timeout:30_000});
await client.connect();
try{
  await client.query(apply?'BEGIN ISOLATION LEVEL REPEATABLE READ':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  if(apply){
    await client.query('LOCK TABLE logistics_inventory_tracking_items,logistics_inventory_tracking_movements IN SHARE MODE');
    await client.query('LOCK TABLE logistics_spare_parts IN SHARE ROW EXCLUSIVE MODE');
  }
  const plan=await loadStockHistoryPlan(client,approved);
  const writes=apply?await applyStockHistoryPlan(client,{identity:{id:actorId}},plan):null;
  await client.query(apply?'COMMIT':'ROLLBACK');
  console.log(JSON.stringify({mode:apply?'application':'simulation',selection:approved?'confirmée':'toutes les références pour aperçu',
    ecritures:writes,articles:plan.map(row=>({
      reference:row.item.reference,article:row.item.name,uniteConfirmee:row.unit,
      issue:row.problem,soldeJournal:row.balance,nombreMouvements:row.rows.length,
      stockCalculeAu31122025:row.countedBalance,inventairePhysique:row.item.inventory_quantity,
      ecart:row.physicalDifference,mouvementsSansDate:row.undated,montantValorise:null,
    })),
  },null,2));
}catch(error){
  await client.query('ROLLBACK');
  throw error;
}finally{
  await client.end();
}
