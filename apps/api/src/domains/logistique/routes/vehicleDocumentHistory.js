import { createHash } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { logisticsPool, logisticsQuery } from '../../../db.js';
import { requireLogisticsPermission } from '../middleware/authorization.js';
import { sendDatabaseError } from '../services/audit.js';
import { applyVehicleDocumentsPlan, parseVehicleDocumentsWorkbook, readVehicleDocumentsPlan } from '../services/vehicleDocuments.js';

const router=Router();
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:5*1024*1024,fields:1}}).single('file');
const digest=(buffer,plan)=>createHash('sha256').update(buffer).update(JSON.stringify(plan.map(row=>({
  key:row.key,signature:row.signature,issues:row.issues,assetId:row.assetId,duplicate:row.duplicate,
})))).digest('hex');

function requireFullScope(req,res,next){
  const {permissions=[],data_scope:scope={}}=req.moduleAccess??{};
  if(!permissions.includes('*')&&(scope.allSites===false||Array.isArray(scope.departmentIds))){
    return res.status(403).json({error:'La reprise des documents véhicules nécessite un accès à tous les sites et services.'});
  }
  next();
}
function receive(req,res,next){
  upload(req,res,error=>{
    if(error)return res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({error:'Classeur XLSX invalide ou supérieur à 5 Mo.'});
    if(!req.file?.originalname.toLowerCase().endsWith('.xlsx'))return res.status(400).json({error:'Sélectionnez un classeur XLSX.'});
    try{req.documentRows=parseVehicleDocumentsWorkbook(req.file.buffer);}
    catch(error){return res.status(422).json({error:error instanceof Error?error.message:'Classeur illisible.'});}
    next();
  });
}

router.post('/preview',requireLogisticsPermission('imports.create'),requireLogisticsPermission('documents.create'),requireFullScope,receive,async(req,res,next)=>{
  try{
    const plan=await readVehicleDocumentsPlan({query:logisticsQuery},req.documentRows);
    const rows=plan.map(({key,sheet,row,category,registration,documentType,scope,expiresAt,rawText,issues,duplicate})=>
      ({key,sheet,row,category,registration,documentType,scope,expiresAt,rawText,issues,duplicate}));
    res.json({token:digest(req.file.buffer,plan),rows,
      totals:{total:rows.length,ready:rows.filter(row=>!row.issues.length&&!row.duplicate).length,
        issues:rows.filter(row=>row.issues.length>0).length,
        duplicates:rows.filter(row=>row.duplicate&&!row.issues.length).length}});
  }catch(error){next(error);}
});

router.post('/confirm',requireLogisticsPermission('imports.confirm'),requireLogisticsPermission('documents.create'),requireFullScope,receive,async(req,res)=>{
  if(!/^[a-f0-9]{64}$/.test(req.body.token??''))return res.status(400).json({error:'Générez un aperçu avant de confirmer.'});
  const client=await logisticsPool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('logistics:vehicle-document-history'))");
    const plan=await readVehicleDocumentsPlan(client,req.documentRows);
    if(plan.every(row=>row.issues.length||row.duplicate)){
      await client.query('ROLLBACK');
      return res.json({documents:0,replayed:true});
    }
    if(digest(req.file.buffer,plan)!==req.body.token){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Les données de référence ont changé. Générez un nouvel aperçu.'});
    }
    const result=await applyVehicleDocumentsPlan(client,req,plan,req.file.originalname.slice(0,255));
    await client.query('COMMIT');
    res.status(201).json(result);
  }catch(error){
    await client.query('ROLLBACK');
    return sendDatabaseError(res,error);
  }finally{client.release();}
});

export default router;
