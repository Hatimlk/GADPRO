import { createHash } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { logisticsPool, logisticsQuery } from '../../../db.js';
import { appendAssetScope, requireLogisticsPermission } from '../middleware/authorization.js';
import { sendDatabaseError } from '../services/audit.js';
import { applyTireHistoryPlan,canReadFullTireHistory,parseHistoricalTireWorkbook,readTireHistoryPlan } from '../services/historicalTires.js';

const router=Router();
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024,fields:1}}).single('file');
const digest=(buffer,plan)=>createHash('sha256').update(buffer).update(JSON.stringify(plan.map(row=>({
  key:row.key,signature:row.signature,issues:row.issues,blocked:row.blocked,
  assetId:row.assetId,existingTireId:row.existingTireId,duplicate:row.duplicate,
})))).digest('hex');
const changed=row=>row.issues.includes('Ligne source modifiée depuis la reprise');

function requireFullScope(req,res,next){
  if(!canReadFullTireHistory(req))return res.status(403).json({error:'La reprise du journal nécessite un accès à tous les sites et services.'});
  next();
}
function receive(req,res,next){
  upload(req,res,error=>{
    if(error)return res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({error:'Classeur XLSX invalide ou supérieur à 5 Mo.'});
    if(!req.file?.originalname.toLowerCase().endsWith('.xlsx'))return res.status(400).json({error:'Sélectionnez un classeur XLSX.'});
    try{req.historyRows=parseHistoricalTireWorkbook(req.file.buffer);}
    catch(error){return res.status(422).json({error:error instanceof Error?error.message:'Classeur illisible.'});}
    next();
  });
}

router.get('/',requireLogisticsPermission('tires.read'),async(req,res,next)=>{
  try{
    const page=Number(req.query.page??1);
    if(!Number.isInteger(page)||page<1||page>1000)return res.status(400).json({error:'Page invalide.'});
    const params=[];
    const conditions=["tm.operation='historical'"];
    appendAssetScope(req,conditions,params);
    const where=conditions.join(' AND ');
    const {rows:[total]}=await logisticsQuery(`SELECT COUNT(*)::int AS count FROM logistics_tire_movements tm
      LEFT JOIN logistics_assets a ON a.id=tm.historical_asset_id AND a.deleted_at IS NULL WHERE ${where}`,params);
    params.push((page-1)*25);
    const {rows}=await logisticsQuery(`SELECT tm.id,tm.historical_data AS source,a.fleet_number,
      t.internal_id,t.size,tm.historical_asset_id FROM logistics_tire_movements tm
      LEFT JOIN logistics_assets a ON a.id=tm.historical_asset_id AND a.deleted_at IS NULL
      LEFT JOIN logistics_tires t ON t.id=tm.tire_id AND t.deleted_at IS NULL WHERE ${where}
      ORDER BY tm.occurred_at DESC NULLS LAST,tm.historical_key,tm.id LIMIT 25 OFFSET $${params.length}`,params);
    res.json({data:rows,page,limit:25,total:total.count,totalPages:Math.ceil(total.count/25)});
  }catch(error){next(error);}
});

router.post('/preview',requireLogisticsPermission('imports.create'),requireLogisticsPermission('tires.create'),requireFullScope,receive,async(req,res,next)=>{
  try{
    const plan=await readTireHistoryPlan({query:logisticsQuery},req.historyRows);
    const rows=plan.map(row=>({row:row.data.row,registration:row.data.registration,serial:row.data.serial,position:row.data.position,
      issues:row.issues,blocked:row.blocked,duplicate:row.duplicate}));
    res.json({token:digest(req.file.buffer,plan),rows,
      totals:{total:rows.length,pending:rows.filter(row=>row.issues.length).length,excluded:rows.filter(row=>row.blocked).length,
        newRows:plan.filter(row=>!row.blocked&&!row.duplicate).length,changed:plan.filter(changed).length}});
  }catch(error){next(error);}
});

router.post('/confirm',requireLogisticsPermission('imports.confirm'),requireLogisticsPermission('tires.create'),requireFullScope,receive,async(req,res)=>{
  if(!/^[a-f0-9]{64}$/.test(req.body.token??''))return res.status(400).json({error:'Générez un aperçu avant de confirmer.'});
  const client=await logisticsPool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('logistics:tire-history'))");
    const plan=await readTireHistoryPlan(client,req.historyRows);
    if(plan.some(changed)){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Des lignes déjà reprises ont changé. Vérifiez les lignes source avant de poursuivre.'});
    }
    if(plan.every(row=>row.blocked||row.duplicate)){
      await client.query('ROLLBACK');
      return res.json({tires:0,events:0,replayed:true});
    }
    if(digest(req.file.buffer,plan)!==req.body.token){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Les données de référence ont changé. Générez un nouvel aperçu.'});
    }
    const result=await applyTireHistoryPlan(client,req,plan,req.file.originalname.slice(0,255));
    await client.query('COMMIT');
    res.status(201).json(result);
  }catch(error){
    await client.query('ROLLBACK');
    return sendDatabaseError(res,error);
  }finally{client.release();}
});

export default router;
