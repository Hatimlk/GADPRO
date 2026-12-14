import { createReadStream } from 'node:fs';
import multer from 'multer';
import { Router } from 'express';
import { logisticsPool, logisticsQuery } from '../../../db.js';
import { appendAssetScope, isSiteAllowed, requireLogisticsPermission } from '../middleware/authorization.js';
import { documentListSchema, documentMetadataSchema, validateQuery } from '../schemas/validation.js';
import { deleteStoredDocument, maximumDocumentBytes, resolveStorageKey, sanitizeDocumentName, storePrivateDocument } from '../services/documents.js';
import { sendDatabaseError, writeAudit } from '../services/audit.js';
import { notifyUser, safelyNotify } from '../services/notifications.js';
import { settingsMap } from '../services/settings.js';

const router=Router();const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.param('id',(req,res,next,value)=>UUID.test(value)?next():res.status(400).json({error:'Identifiant invalide.'}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:maximumDocumentBytes,files:1}}).single('file');
const receiveFile=(req,res,next)=>upload(req,res,(error)=>{if(error?.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'Le fichier dépasse la taille autorisée.',code:'FILE_TOO_LARGE'});if(error)return res.status(400).json({error:'Téléversement invalide.',code:'UPLOAD_ERROR'});next();});

async function assertEntityAccess(req,client,entityType,entityId){let result;if(entityType==='asset')result=await client.query('SELECT id,site_id,department_id FROM logistics_assets WHERE id=$1 AND deleted_at IS NULL',[entityId]);else if(entityType==='intervention')result=await client.query('SELECT i.id,a.site_id,a.department_id FROM logistics_maintenance_interventions i JOIN logistics_assets a ON a.id=i.asset_id WHERE i.id=$1 AND i.deleted_at IS NULL',[entityId]);else if(entityType==='quotation')result=await client.query('SELECT q.id,a.site_id,a.department_id FROM logistics_quotations q JOIN logistics_maintenance_interventions i ON i.id=q.intervention_id JOIN logistics_assets a ON a.id=i.asset_id WHERE q.id=$1 AND q.deleted_at IS NULL',[entityId]);else if(entityType==='invoice')result=await client.query('SELECT inv.id,a.site_id,a.department_id FROM logistics_invoices inv JOIN logistics_maintenance_interventions i ON i.id=inv.intervention_id JOIN logistics_assets a ON a.id=i.asset_id WHERE inv.id=$1',[entityId]);else if(entityType==='provider')result=await client.query('SELECT id,NULL::uuid AS site_id,NULL::uuid AS department_id FROM logistics_service_providers WHERE id=$1 AND deleted_at IS NULL',[entityId]);else{const driver=await client.query('SELECT id FROM logistics_drivers WHERE id=$1 AND deleted_at IS NULL',[entityId]);if(!driver.rowCount)return false;if(req.moduleAccess.permissions.includes('*')||req.moduleAccess.data_scope?.allSites!==false)return true;result=await client.query(`SELECT d.id,a.site_id,a.department_id FROM logistics_drivers d LEFT JOIN logistics_driver_assignments da ON da.driver_id=d.id AND (da.ends_at IS NULL OR da.ends_at>=CURRENT_DATE) LEFT JOIN logistics_assets a ON a.id=da.asset_id WHERE d.id=$1`,[entityId]);return result.rows.some(row=>row.site_id&&isSiteAllowed(req,row.site_id,row.department_id));}if(!result.rowCount)return false;if(entityType==='provider')return true;return isSiteAllowed(req,result.rows[0].site_id,result.rows[0].department_id);}

const categoryLabels={registration:'Carte grise',insurance:'Assurance',technical_inspection:'Visite technique',tachograph:'Tachygraphe',fire_extinguisher:'Extincteurs',operating_license:'Agrément',ownership:'Propriété',contract:'Contrat',warranty:'Garantie',inspection_report:'Rapport d’inspection',quotation:'Devis',invoice:'Facture',receipt:'Reçu',other:'Document'};

router.get('/',requireLogisticsPermission('documents.read'),validateQuery(documentListSchema),async(req,res,next)=>{try{const client=await logisticsPool.connect();try{if(!await assertEntityAccess(req,client,req.validatedQuery.entityType,req.validatedQuery.entityId))return res.status(404).json({error:'Entité introuvable.'});const result=await client.query(`SELECT id,entity_type,entity_id,category,original_name,mime_type,size_bytes,sha256,scan_status,expires_at,notes,uploaded_by,created_at FROM logistics_documents WHERE entity_type=$1 AND entity_id=$2 AND deleted_at IS NULL AND (scan_status='clean' OR scan_status IS NULL) ORDER BY created_at DESC`,[req.validatedQuery.entityType,req.validatedQuery.entityId]);res.json({data:result.rows});}finally{client.release();}}catch(error){next(error);}});

const vehicleCategoryCodes=['tractor','porteur','minibus','truck','light_commercial','passenger_vehicle'];
const matrixDocumentCategories=['tachograph','technical_inspection','fire_extinguisher','registration','operating_license','insurance'];

router.get('/vehicle-matrix',requireLogisticsPermission('documents.read'),async(req,res,next)=>{try{const client=await logisticsPool.connect();try{
  const params=[vehicleCategoryCodes];const conditions=['a.deleted_at IS NULL','c.code=ANY($1::text[])'];
  appendAssetScope(req,conditions,params);
  const{rows:vehicles}=await client.query(`SELECT a.id,a.fleet_number,a.registration_number,c.code AS category_code,s.code AS site_code,
      ta.id AS trailer_id,ta.fleet_number AS trailer_fleet_number,ta.registration_number AS trailer_registration_number
    FROM logistics_assets a JOIN logistics_asset_categories c ON c.id=a.category_id JOIN logistics_sites s ON s.id=a.site_id
    LEFT JOIN LATERAL (SELECT id,fleet_number,registration_number FROM logistics_assets
      WHERE attached_to_asset_id=a.id AND deleted_at IS NULL ORDER BY fleet_number LIMIT 1) ta ON TRUE
    WHERE ${conditions.join(' AND ')} ORDER BY a.fleet_number`,params);
  const entityIds=[...new Set(vehicles.flatMap(vehicle=>[vehicle.id,vehicle.trailer_id].filter(Boolean)))];
  const{rows:documentRows}=entityIds.length?await client.query(`SELECT DISTINCT ON (entity_id,category) entity_id,category,id,expires_at,original_name,(storage_key IS NOT NULL) AS has_file
    FROM logistics_documents WHERE deleted_at IS NULL AND (scan_status='clean' OR scan_status IS NULL)
      AND entity_type='asset' AND entity_id=ANY($1::uuid[]) AND category=ANY($2::text[])
    ORDER BY entity_id,category,expires_at ASC NULLS LAST,created_at DESC`,[entityIds,matrixDocumentCategories]):{rows:[]};
  const documentsByKey=new Map(documentRows.map(row=>[`${row.entity_id}:${row.category}`,
    {id:row.id,expires_at:row.expires_at,original_name:row.original_name,has_file:row.has_file}]));
  const forEntity=(entityId,category)=>entityId?documentsByKey.get(`${entityId}:${category}`)??null:null;
  const matrix=vehicles.map(vehicle=>({
    id:vehicle.id,fleet_number:vehicle.fleet_number,registration_number:vehicle.registration_number,
    category_code:vehicle.category_code,site_code:vehicle.site_code,
    trailer:vehicle.trailer_id?{id:vehicle.trailer_id,fleet_number:vehicle.trailer_fleet_number,registration_number:vehicle.trailer_registration_number}:null,
    tachograph:forEntity(vehicle.id,'tachograph'),
    technical_inspection:forEntity(vehicle.id,'technical_inspection'),
    technical_inspection_trailer:forEntity(vehicle.trailer_id,'technical_inspection'),
    fire_extinguisher:forEntity(vehicle.id,'fire_extinguisher'),
    registration:forEntity(vehicle.id,'registration'),
    registration_trailer:forEntity(vehicle.trailer_id,'registration'),
    operating_license:forEntity(vehicle.id,'operating_license'),
    insurance:forEntity(vehicle.id,'insurance'),
  }));
  const permissions=req.moduleAccess?.permissions||[];
  const canReadDrivers=permissions.includes('*')||permissions.includes('drivers.read');
  const{rows:drivers}=canReadDrivers?await client.query(`SELECT id,full_name,license_expiry_date FROM logistics_drivers
    WHERE active=true AND deleted_at IS NULL AND license_expiry_date IS NOT NULL ORDER BY license_expiry_date ASC`):{rows:[]};
  const{rows:configured}=await client.query('SELECT key,value FROM logistics_module_settings');
  const settings=settingsMap(configured);
  res.json({vehicles:matrix,drivers,
    preavis:{documentDays:Number(settings['alerts.document_expiry_days']??30),licenseDays:Number(settings['alerts.driver_license_expiry_days']??30)}});
}finally{client.release();}}catch(error){next(error);}});

router.post('/',requireLogisticsPermission('documents.create'),receiveFile,async(req,res)=>{const parsed=documentMetadataSchema.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Métadonnées invalides.',code:'VALIDATION_ERROR',details:parsed.error.errors.map(issue=>({field:issue.path.join('.'),message:issue.message}))});const v=parsed.data;const client=await logisticsPool.connect();let stored=null;try{if(!await assertEntityAccess(req,client,v.entityType,v.entityId))return res.status(404).json({error:'Entité introuvable.'});if(req.file)stored=await storePrivateDocument(req.file);const originalName=req.file?sanitizeDocumentName(req.file.originalname):(v.label||categoryLabels[v.category]);await client.query('BEGIN');const result=await client.query(`INSERT INTO logistics_documents(entity_type,entity_id,category,original_name,storage_key,mime_type,extension,size_bytes,sha256,scan_status,scan_engine,expires_at,notes,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,entity_type,entity_id,category,original_name,mime_type,size_bytes,sha256,scan_status,expires_at,notes,uploaded_by,created_at`,[v.entityType,v.entityId,v.category,originalName,stored?.storageKey??null,req.file?.mimetype??null,stored?.extension??null,stored?.sizeBytes??null,stored?.sha256??null,stored?.scanStatus??null,stored?.scanEngine??null,v.expiresAt,v.notes,req.identity.id]);if(v.entityType==='quotation')await client.query('UPDATE logistics_quotations SET attachment_document_id=COALESCE(attachment_document_id,$1),updated_at=NOW(),updated_by=$2,version=version+1 WHERE id=$3',[result.rows[0].id,req.identity.id,v.entityId]);if(v.entityType==='invoice')await client.query('UPDATE logistics_invoices SET attachment_document_id=COALESCE(attachment_document_id,$1),updated_at=NOW(),updated_by=$2,version=version+1 WHERE id=$3',[result.rows[0].id,req.identity.id,v.entityId]);await writeAudit(client,req,'document.created','document',result.rows[0].id,null,result.rows[0],{entityType:v.entityType,entityId:v.entityId,sha256:stored?.sha256??null});await client.query('COMMIT');if(v.expiresAt&&new Date(v.expiresAt)<=new Date(Date.now()+30*86400000))await safelyNotify(()=>notifyUser({userId:req.identity.id,category:'document',severity:'warning',title:'Document bientôt expiré',message:`${result.rows[0].original_name} expire le ${v.expiresAt}.`,entityType:v.entityType,entityId:v.entityId,actionUrl:v.entityType==='asset'?`/logistique/parc/${v.entityId}`:null,deduplicationKey:`document-expiry:${result.rows[0].id}:${v.expiresAt}`}));res.status(201).json(result.rows[0]);}catch(error){if(client)await client.query('ROLLBACK').catch(()=>undefined);if(stored)await deleteStoredDocument(stored.storageKey).catch(()=>undefined);if(['UNSUPPORTED_FILE_TYPE','EMPTY_FILE','FILE_TOO_LARGE','FILE_SIGNATURE_MISMATCH','MALWARE_DETECTED','ANTIVIRUS_REJECTED','ANTIVIRUS_UNAVAILABLE'].includes(error.code))return res.status(error.code==='FILE_TOO_LARGE'?413:422).json({error:error.message,code:error.code});return sendDatabaseError(res,error);}finally{client.release();}});

router.get('/:id/download',requireLogisticsPermission('documents.read'),async(req,res,next)=>{try{const client=await logisticsPool.connect();try{const result=await client.query("SELECT * FROM logistics_documents WHERE id=$1 AND deleted_at IS NULL AND scan_status='clean'",[req.params.id]);const document=result.rows[0];if(!document||!await assertEntityAccess(req,client,document.entity_type,document.entity_id))return res.status(404).json({error:'Document introuvable.'});if(!document.storage_key)return res.status(404).json({error:'Aucun fichier associé : seule l’échéance est enregistrée.'});res.setHeader('Content-Type',document.mime_type);res.setHeader('Content-Length',String(document.size_bytes));res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(sanitizeDocumentName(document.original_name))}`);createReadStream(resolveStorageKey(document.storage_key)).on('error',next).pipe(res);}finally{client.release();}}catch(error){next(error);}});

router.delete('/:id',requireLogisticsPermission('documents.delete'),async(req,res)=>{const client=await logisticsPool.connect();try{await client.query('BEGIN');const found=await client.query('SELECT * FROM logistics_documents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[req.params.id]);const document=found.rows[0];if(!document||!await assertEntityAccess(req,client,document.entity_type,document.entity_id)){await client.query('ROLLBACK');return res.status(404).json({error:'Document introuvable.'});}await client.query('UPDATE logistics_documents SET deleted_at=NOW(),deleted_by=$1 WHERE id=$2',[req.identity.id,document.id]);await writeAudit(client,req,'document.deleted','document',document.id,document,null);await client.query('COMMIT');await deleteStoredDocument(document.storage_key);res.status(204).end();}catch(error){await client.query('ROLLBACK').catch(()=>undefined);return sendDatabaseError(res,error);}finally{client.release();}});

export default router;
