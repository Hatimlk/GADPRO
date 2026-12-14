import { createHash } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { logisticsPool, logisticsQuery } from '../../../db.js';
import { requireLogisticsPermission } from '../middleware/authorization.js';
import { sendDatabaseError } from '../services/audit.js';
import { applyForkliftPlan, loadForkliftPlan, parseForkliftWorkbook } from '../services/forkliftHistory.js';

const router=Router();
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024,fields:1}}).single('file');
const digest=(buffer,plan)=>createHash('sha256').update(buffer).update(JSON.stringify(plan)).digest('hex');
const assetPermission=requireLogisticsPermission('assets.create');
const historyPermission=requireLogisticsPermission('interventions.create');
const hasChanges=row=>row.operations.some(operation=>operation.issues.includes('Ligne source modifiée depuis la reprise'));
const canWrite=machine=>!machine.reasons.length&&(!machine.existingAssetId||machine.operations.some(row=>!row.duplicate&&!row.issues.length));

function requireFullScope(req,res,next){
  const {permissions=[],data_scope:scope={}}=req.moduleAccess??{};
  if(!permissions.includes('*')&&(scope.allSites===false||Array.isArray(scope.departmentIds))){
    return res.status(403).json({error:'La reprise des chariots nécessite un accès à tous les sites et services.'});
  }
  next();
}

function receive(req,res,next){
  upload(req,res,error=>{
    if(error)return res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({error:'Classeur XLSX invalide ou supérieur à 5 Mo.'});
    if(!req.file?.originalname.toLowerCase().endsWith('.xlsx'))return res.status(400).json({error:'Sélectionnez un classeur XLSX.'});
    try{req.forkliftBook=parseForkliftWorkbook(req.file.buffer);}
    catch(reason){return res.status(422).json({error:reason instanceof Error?reason.message:'Classeur illisible.'});}
    next();
  });
}

function formatPreview(plan){
  return plan.map(({sheet,type,number,serial,siteCode,sourceSites,sourceSerials,reasons,existingAssetId,driverIssue,driverCandidate,siteResolutionNote,operations})=>({
    sheet,type,number,serial,siteCode,sourceSites,sourceSerials,reasons,existing:Boolean(existingAssetId),driverIssue,driverCandidate,siteResolutionNote,
    eligible:reasons.length?0:operations.filter(row=>!row.duplicate&&!row.issues.length).length,
    operations:operations.map(({row,day,description,amount,issues,duplicate})=>({row,day,description,amount,issues,duplicate})),
  }));
}

router.post('/preview',requireLogisticsPermission('imports.create'),assetPermission,historyPermission,requireFullScope,receive,async(req,res,next)=>{
  try{
    const plan=await loadForkliftPlan({query:logisticsQuery},req.forkliftBook);
    res.json({token:digest(req.file.buffer,plan),plan:formatPreview(plan),
      writable:plan.some(canWrite),changed:plan.some(hasChanges)});
  }catch(error){next(error);}
});

router.post('/confirm',requireLogisticsPermission('imports.confirm'),assetPermission,historyPermission,requireFullScope,receive,async(req,res)=>{
  if(!/^[a-f0-9]{64}$/.test(req.body.token??''))return res.status(400).json({error:'Générez un aperçu avant de confirmer.'});
  const client=await logisticsPool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('logistics:forklift-history'))");
    const plan=await loadForkliftPlan(client,req.forkliftBook);
    if(plan.some(hasChanges)){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Des lignes déjà reprises ont changé. Vérifiez les lignes du classeur.'});
    }
    if(!plan.some(canWrite)){
      await client.query('ROLLBACK');
      return res.json({assets:0,interventions:0,replayed:true});
    }
    if(digest(req.file.buffer,plan)!==req.body.token){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Les références ont changé. Générez un nouvel aperçu.'});
    }
    const result=await applyForkliftPlan(client,req,plan,req.file.originalname.slice(0,255));
    await client.query('COMMIT');
    res.status(201).json(result);
  }catch(error){
    await client.query('ROLLBACK');
    return sendDatabaseError(res,error);
  }finally{client.release();}
});

export default router;
