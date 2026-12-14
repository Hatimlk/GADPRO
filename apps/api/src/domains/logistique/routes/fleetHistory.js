import { Router } from 'express';
import { logisticsPool,logisticsQuery } from '../../../db.js';
import { requireLogisticsPermission } from '../middleware/authorization.js';
import { fleetHistoryAssetCreateSchema,fleetHistoryDeleteSchema,fleetHistoryEntryCreateSchema,fleetHistoryEntryUpdateSchema,fleetHistoryImportSchema,fleetHistoryListSchema,fleetHistoryVehicleCreateSchema,fleetHistoryVehicleUpdateSchema,validateBody,validateQuery } from '../schemas/validation.js';
import { sendDatabaseError,writeAudit } from '../services/audit.js';
import { createFleetAsset,listPendingFleetAssets } from '../services/fleetAssetReview.js';
import { formatFleetRegistration,normalizeFleetRegistration } from '../services/fleetHistory.js';
import { loadRegistrationAliases, normalizeImportRegistration, parseInterventionCost, recordImportReview } from '../services/importQuality.js';
import { applyNativeHistoryPlan, readNativeHistoryPlan, summarizeNativeHistoryPlan } from '../services/nativeHistory.js';
import { z } from 'zod';

const router=Router();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.param('id',(req,res,next,value)=>UUID.test(value)?next():res.status(400).json({error:'Identifiant invalide.'}));

const costReview = z.object({
  decision: z.enum(['accepted', 'corrected', 'ignored']),
  amount: z.number().min(0).max(999999999999.99).multipleOf(0.01).nullable().default(null),
  version: z.number().int().positive(),
}).refine(value => value.decision !== 'corrected' || value.amount !== null, 'Montant corrigé obligatoire.');

function requireUnrestrictedReview(req, res, next) {
  const scope = req.moduleAccess?.data_scope || {};
  if (!req.moduleAccess.permissions.includes('*') && (scope.allSites === false || Array.isArray(scope.departmentIds))) {
    return res.status(403).json({ error: 'La revue de cet historique nécessite un accès à tous les sites et services.' });
  }
  next();
}

router.get('/import-review', requireLogisticsPermission('imports.confirm'), requireUnrestrictedReview, async (_req, res, next) => {
  try {
    const { rows } = await logisticsQuery(`SELECT domain,source_name,source_sheet,source_row,rule,source_data
      FROM logistics_import_review_rows ORDER BY domain,source_name,source_sheet,source_row LIMIT 250`);
    res.json({ data: rows });
  } catch (error) { next(error); }
});

router.get('/cost-review', requireLogisticsPermission('imports.confirm'), requireUnrestrictedReview, async (_req, res, next) => {
  try {
    const { rows } = await logisticsQuery(`SELECT e.id,e.version,e.cost_amount,e.cost_note,e.cost_issue,e.source_name,
      e.source_sheet,e.source_row,v.registration_number
      FROM logistics_fleet_history_quality e JOIN logistics_fleet_history_vehicles v ON v.id=e.vehicle_id
      WHERE e.cost_issue IS NOT NULL AND e.cost_review_decision IS NULL
      ORDER BY e.source_name,e.source_sheet,e.source_row,e.id LIMIT 200`);
    res.json({ data: rows });
  } catch (error) { next(error); }
});

router.patch('/cost-review/:id', requireLogisticsPermission('imports.confirm'), requireUnrestrictedReview, validateBody(costReview), async (req, res) => {
  const client = await logisticsPool.connect();
  try {
    await client.query('BEGIN');
    const before = (await client.query(`SELECT e.*,q.cost_issue FROM logistics_fleet_history_entries e
      JOIN logistics_fleet_history_quality q ON q.id=e.id WHERE e.id=$1 FOR UPDATE OF e`, [req.params.id])).rows[0];
    const { decision, amount, version } = req.validated;
    if (!before?.cost_issue || before.cost_review_decision || before.version !== version) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cette anomalie a déjà été traitée ou modifiée.' });
    }
    if (decision === 'accepted' && before.cost_amount === null) {
      await client.query('ROLLBACK');
      return res.status(422).json({ error: 'Saisissez un montant corrigé pour cette anomalie.' });
    }
    const result = await client.query(`UPDATE logistics_fleet_history_entries
      SET cost_review_decision=$2,cost_review_amount=$3,updated_by=$4,updated_at=NOW(),version=version+1
      WHERE id=$1 RETURNING *`, [before.id, decision, decision === 'corrected' ? amount : null, req.identity.id]);
    await writeAudit(client, req, 'fleet_history.cost_reviewed', 'fleet_history_entry', before.id, before, result.rows[0]);
    await client.query('COMMIT');
    res.json(result.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    return sendDatabaseError(res, error);
  } finally { client.release(); }
});

router.get('/native-history-review', requireLogisticsPermission('assets.read'), requireUnrestrictedReview, async (_req, res, next) => {
  try {
    const plan = await readNativeHistoryPlan(logisticsPool);
    res.json(summarizeNativeHistoryPlan(plan));
  } catch (error) { next(error); }
});

router.post('/native-history-review/confirm', requireLogisticsPermission('imports.confirm'), requireUnrestrictedReview, async (req, res, next) => {
  const client = await logisticsPool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('logistics:native-history'))");
    const plan = await readNativeHistoryPlan(client);
    const counts = await applyNativeHistoryPlan(client, plan, req.identity.id);
    await writeAudit(client, req, 'native_history.confirmed', 'native_history_import', null, null, null, counts);
    await client.query('COMMIT');
    res.json(counts);
  } catch (error) {
    await client.query('ROLLBACK');
    return sendDatabaseError(res, error);
  } finally { client.release(); }
});

router.get('/mileage-review', requireLogisticsPermission('assets.read'), requireUnrestrictedReview, async (_req, res, next) => {
  try {
    const { rows } = await logisticsQuery(`SELECT normalized_registration,
      source_from,registration_from,date_from::text,mileage_from,
      source_to,registration_to,date_to::text,mileage_to,mileage_gap
      FROM logistics_mileage_jump_quality ORDER BY normalized_registration,date_from`);
    res.json({ data: rows });
  } catch (error) { next(error); }
});

router.get('/asset-review',requireLogisticsPermission('assets.read'),async(_req,res,next)=>{try{
  res.json({data:await listPendingFleetAssets(logisticsPool)});
}catch(error){next(error);}});

router.post('/asset-review/:id',requireLogisticsPermission('assets.create'),validateBody(fleetHistoryAssetCreateSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');
  const result=await createFleetAsset(client,req,{vehicleId:req.params.id,siteId:req.validated.siteId});
  if(result.error){await client.query('ROLLBACK');return res.status(409).json({error:result.error});}
  await writeAudit(client,req,'fleet_history.asset_created','asset',result.asset.id,null,result.asset,{vehicleId:req.params.id});
  await client.query('COMMIT');
  res.status(201).json(result.asset);
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.get('/',requireLogisticsPermission('assets.read'),validateQuery(fleetHistoryListSchema),async(req,res,next)=>{try{
  const {search,fleetType,vehicleId,limit}=req.validatedQuery;const params=[];const conditions=[];
  if(search){params.push(`%${search}%`);conditions.push(`(v.registration_number ILIKE $${params.length} OR v.model_label ILIKE $${params.length} OR v.chassis_number ILIKE $${params.length})`);}if(fleetType){params.push(fleetType);conditions.push(`v.fleet_type=$${params.length}`);}const where=conditions.length?`WHERE ${conditions.join(' AND ')}`:'';
  const [vehicles,totals,sources]=await Promise.all([
    logisticsQuery(`SELECT v.*,COUNT(e.id)::int AS entry_count,COALESCE(SUM(e.eligible_cost),0) AS total_cost,MAX(e.occurred_on) AS last_intervention_on,(array_agg(e.mileage ORDER BY e.occurred_on DESC, e.source_sheet DESC, e.source_row DESC, e.created_at DESC, e.id) FILTER (WHERE e.occurred_on IS NOT NULL AND e.mileage IS NOT NULL))[1] AS latest_mileage,
      EXISTS(SELECT 1 FROM logistics_mileage_jump_quality j WHERE j.normalized_registration=regexp_replace(upper(v.registration_number),'[^A-Z0-9]','','g')) AS mileage_to_review
      FROM logistics_fleet_history_vehicles v LEFT JOIN logistics_fleet_history_quality e ON e.vehicle_id=v.id ${where} GROUP BY v.id ORDER BY v.fleet_type,v.registration_number`,params),
    logisticsQuery(`SELECT COUNT(DISTINCT v.id)::int AS vehicles,COUNT(DISTINCT v.id) FILTER(WHERE v.fleet_type='tractor')::int AS tractors,COUNT(DISTINCT v.id) FILTER(WHERE v.fleet_type='carrier')::int AS carriers,COUNT(e.id)::int AS entries,COALESCE(SUM(e.eligible_cost),0) AS total_cost,COUNT(e.id) FILTER(WHERE e.occurred_on IS NULL)::int AS undated FROM logistics_fleet_history_vehicles v LEFT JOIN logistics_fleet_history_quality e ON e.vehicle_id=v.id ${where}`,params),
    logisticsQuery("SELECT COUNT(DISTINCT source_name)::int AS count FROM logistics_fleet_history_vehicles WHERE source_name IS NOT NULL AND source_name<>'manual'"),
  ]);
  const entryParams=[];const entryConditions=[];if(vehicleId){entryParams.push(vehicleId);entryConditions.push(`e.vehicle_id=$${entryParams.length}`);}if(fleetType){entryParams.push(fleetType);entryConditions.push(`v.fleet_type=$${entryParams.length}`);}if(search){entryParams.push(`%${search}%`);entryConditions.push(`(v.registration_number ILIKE $${entryParams.length} OR v.model_label ILIKE $${entryParams.length} OR v.chassis_number ILIKE $${entryParams.length})`);}entryParams.push(limit);const entries=await logisticsQuery(`SELECT e.*,abs(e.mileage-e.previous_mileage)>50000 AS mileage_jump,v.registration_number,v.fleet_type,v.model_label FROM (SELECT q.*,lag(mileage) OVER (PARTITION BY vehicle_id ORDER BY occurred_on,source_sheet,source_row,created_at,id) AS previous_mileage FROM logistics_fleet_history_quality q WHERE mileage IS NOT NULL AND occurred_on IS NOT NULL UNION ALL SELECT q.*,NULL::numeric FROM logistics_fleet_history_quality q WHERE mileage IS NULL OR occurred_on IS NULL) e JOIN logistics_fleet_history_vehicles v ON v.id=e.vehicle_id ${entryConditions.length?`WHERE ${entryConditions.join(' AND ')}`:''} ORDER BY e.occurred_on DESC NULLS LAST,e.created_at DESC LIMIT $${entryParams.length}`,entryParams);
  res.json({vehicles:vehicles.rows,entries:entries.rows,totals:totals.rows[0],sourceCount:sources.rows[0].count,importAvailable:sources.rows[0].count<2});
}catch(error){next(error);}});

router.post('/import',requireLogisticsPermission('assets.create'),validateBody(fleetHistoryImportSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');const {sourceName,vehicles,entries}=req.validated;const vehicleMap=new Map();
  const aliases=await loadRegistrationAliases(client);
  const references=await client.query(`SELECT registration_number FROM logistics_fleet_history_vehicles
    UNION SELECT registration_number FROM logistics_assets WHERE deleted_at IS NULL`);
  const known=new Set(references.rows.map(row=>normalizeImportRegistration(row.registration_number,aliases).registration).filter(Boolean));
  for(const vehicle of vehicles){const {registration}=normalizeImportRegistration(vehicle.registrationNumber,aliases);if(!known.has(registration))continue;const normalized=normalizeFleetRegistration(registration);const result=await client.query(`INSERT INTO logistics_fleet_history_vehicles(registration_number,normalized_registration,fleet_type,model_label,chassis_number,registered_on,status_note,source_name,source_sheet,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT(normalized_registration) DO UPDATE SET registration_number=EXCLUDED.registration_number,fleet_type=EXCLUDED.fleet_type,model_label=COALESCE(EXCLUDED.model_label,logistics_fleet_history_vehicles.model_label),chassis_number=COALESCE(EXCLUDED.chassis_number,logistics_fleet_history_vehicles.chassis_number),registered_on=COALESCE(EXCLUDED.registered_on,logistics_fleet_history_vehicles.registered_on),status_note=COALESCE(EXCLUDED.status_note,logistics_fleet_history_vehicles.status_note),source_name=EXCLUDED.source_name,source_sheet=EXCLUDED.source_sheet,updated_at=NOW(),updated_by=EXCLUDED.updated_by,version=logistics_fleet_history_vehicles.version+1 RETURNING id`,[registration,normalized,vehicle.fleetType,vehicle.modelLabel,vehicle.chassisNumber,vehicle.registeredOn,vehicle.statusNote,sourceName,vehicle.sourceSheet,req.identity.id]);vehicleMap.set(normalized,result.rows[0].id);}
  let entryCount=0;for(const entry of entries){const plate=normalizeImportRegistration(entry.registrationNumber,aliases);const vehicleId=vehicleMap.get(normalizeFleetRegistration(plate.registration));if(!vehicleId){await recordImportReview(client,req,{domain:'parc',sourceName,sourceSheet:entry.sourceSheet,sourceRow:entry.sourceRow,rule:'Immatriculation inconnue ou ambiguë',data:{...entry,trailer:plate.trailer}});continue;}const cost=parseInterventionCost(entry.costNote ?? entry.costAmount);await client.query(`INSERT INTO logistics_fleet_history_entries(vehicle_id,occurred_on,date_label,driver_name,intervention_label,mileage,cost_amount,cost_note,observation,provider_name,source_name,source_sheet,source_row,cost_import_issue,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$15,$14,$14) ON CONFLICT(source_name,source_sheet,source_row) DO UPDATE SET vehicle_id=EXCLUDED.vehicle_id,occurred_on=EXCLUDED.occurred_on,date_label=EXCLUDED.date_label,driver_name=EXCLUDED.driver_name,intervention_label=EXCLUDED.intervention_label,mileage=EXCLUDED.mileage,cost_amount=EXCLUDED.cost_amount,cost_note=EXCLUDED.cost_note,cost_import_issue=EXCLUDED.cost_import_issue,observation=EXCLUDED.observation,provider_name=EXCLUDED.provider_name,updated_at=NOW(),updated_by=EXCLUDED.updated_by,version=logistics_fleet_history_entries.version+1 WHERE logistics_fleet_history_entries.cost_review_decision IS NULL AND (logistics_fleet_history_entries.cost_amount,logistics_fleet_history_entries.cost_note,logistics_fleet_history_entries.cost_import_issue,logistics_fleet_history_entries.mileage,logistics_fleet_history_entries.occurred_on,logistics_fleet_history_entries.vehicle_id,logistics_fleet_history_entries.intervention_label,logistics_fleet_history_entries.date_label,logistics_fleet_history_entries.driver_name,logistics_fleet_history_entries.observation,logistics_fleet_history_entries.provider_name) IS DISTINCT FROM (EXCLUDED.cost_amount,EXCLUDED.cost_note,EXCLUDED.cost_import_issue,EXCLUDED.mileage,EXCLUDED.occurred_on,EXCLUDED.vehicle_id,EXCLUDED.intervention_label,EXCLUDED.date_label,EXCLUDED.driver_name,EXCLUDED.observation,EXCLUDED.provider_name)`,[vehicleId,entry.occurredOn,entry.dateLabel,entry.driverName,entry.interventionLabel,entry.mileage,cost.amount,entry.costNote,entry.observation,entry.providerName,sourceName,entry.sourceSheet,entry.sourceRow,req.identity.id,cost.reason ?? '']);entryCount++;}
  await writeAudit(client,req,'fleet_history.imported','fleet_history_import',null,null,{sourceName,vehicleCount:vehicleMap.size,entryCount,reviewCount:entries.length-entryCount});await client.query('COMMIT');res.status(201).json({sourceName,vehicleCount:vehicleMap.size,entryCount,reviewCount:entries.length-entryCount});
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.post('/vehicles',requireLogisticsPermission('assets.create'),validateBody(fleetHistoryVehicleCreateSchema),async(req,res)=>{const v=req.validated;const client=await logisticsPool.connect();try{await client.query('BEGIN');const inserted=await client.query(`INSERT INTO logistics_fleet_history_vehicles(registration_number,normalized_registration,fleet_type,model_label,chassis_number,registered_on,status_note,source_name,source_sheet,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,'manual','manual',$8,$8) RETURNING *`,[formatFleetRegistration(v.registrationNumber),normalizeFleetRegistration(v.registrationNumber),v.fleetType,v.modelLabel,v.chassisNumber,v.registeredOn,v.statusNote,req.identity.id]);await writeAudit(client,req,'fleet_history.vehicle_created','fleet_history_vehicle',inserted.rows[0].id,null,inserted.rows[0]);await client.query('COMMIT');res.status(201).json(inserted.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.patch('/vehicles/:id',requireLogisticsPermission('assets.update'),validateBody(fleetHistoryVehicleUpdateSchema),async(req,res)=>{const v=req.validated;const client=await logisticsPool.connect();try{await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fleet_history_vehicles WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Véhicule introuvable.'});}const updated=await client.query(`UPDATE logistics_fleet_history_vehicles SET registration_number=$1,normalized_registration=$2,fleet_type=$3,model_label=$4,chassis_number=$5,registered_on=$6,status_note=$7,updated_at=NOW(),updated_by=$8,version=version+1 WHERE id=$9 AND version=$10 RETURNING *`,[formatFleetRegistration(v.registrationNumber),normalizeFleetRegistration(v.registrationNumber),v.fleetType,v.modelLabel,v.chassisNumber,v.registeredOn,v.statusNote,req.identity.id,req.params.id,v.version]);if(!updated.rows[0]){await client.query('ROLLBACK');return res.status(409).json({error:'Ce véhicule a déjà été modifié.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fleet_history.vehicle_updated','fleet_history_vehicle',req.params.id,before.rows[0],updated.rows[0]);await client.query('COMMIT');res.json(updated.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.delete('/vehicles/:id',requireLogisticsPermission('assets.update'),validateQuery(fleetHistoryDeleteSchema),async(req,res)=>{const client=await logisticsPool.connect();try{await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fleet_history_vehicles WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Véhicule introuvable.'});}const used=await client.query('SELECT 1 FROM logistics_fleet_history_entries WHERE vehicle_id=$1 LIMIT 1',[req.params.id]);if(used.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Supprimez d’abord l’historique lié à ce véhicule.'});}const removed=await client.query('DELETE FROM logistics_fleet_history_vehicles WHERE id=$1 AND version=$2 RETURNING id',[req.params.id,req.validatedQuery.version]);if(!removed.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Ce véhicule a déjà été modifié.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fleet_history.vehicle_deleted','fleet_history_vehicle',req.params.id,before.rows[0],null);await client.query('COMMIT');res.status(204).end();}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.post('/entries',requireLogisticsPermission('assets.update'),validateBody(fleetHistoryEntryCreateSchema),async(req,res)=>{const v=req.validated;const client=await logisticsPool.connect();try{await client.query('BEGIN');const vehicle=await client.query('SELECT id FROM logistics_fleet_history_vehicles WHERE id=$1 FOR SHARE',[v.vehicleId]);if(!vehicle.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Véhicule introuvable.'});}const inserted=await client.query(`INSERT INTO logistics_fleet_history_entries(vehicle_id,occurred_on,date_label,driver_name,intervention_label,mileage,cost_amount,cost_note,observation,provider_name,source_name,source_sheet,source_row,origin,created_by,updated_by) VALUES($1,$2,$2::text,$3,$4,$5,$6,$7,$8,$9,'manual','manual',nextval('logistics_fleet_history_manual_row_seq'),'manual',$10,$10) RETURNING *`,[v.vehicleId,v.occurredOn,v.driverName,v.interventionLabel,v.mileage,v.costAmount,v.costNote,v.observation,v.providerName,req.identity.id]);await writeAudit(client,req,'fleet_history.entry_created','fleet_history_entry',inserted.rows[0].id,null,inserted.rows[0]);await client.query('COMMIT');res.status(201).json(inserted.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.patch('/entries/:id',requireLogisticsPermission('assets.update'),validateBody(fleetHistoryEntryUpdateSchema),async(req,res)=>{const v=req.validated;const client=await logisticsPool.connect();try{await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fleet_history_entries WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Intervention introuvable.'});}const updated=await client.query(`UPDATE logistics_fleet_history_entries SET vehicle_id=$1,occurred_on=$2,date_label=$2::text,driver_name=$3,intervention_label=$4,mileage=$5,cost_amount=$6,cost_note=$7,observation=$8,provider_name=$9,updated_at=NOW(),updated_by=$10,version=version+1 WHERE id=$11 AND version=$12 RETURNING *`,[v.vehicleId,v.occurredOn,v.driverName,v.interventionLabel,v.mileage,v.costAmount,v.costNote,v.observation,v.providerName,req.identity.id,req.params.id,v.version]);if(!updated.rows[0]){await client.query('ROLLBACK');return res.status(409).json({error:'Cette intervention a déjà été modifiée.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fleet_history.entry_updated','fleet_history_entry',req.params.id,before.rows[0],updated.rows[0]);await client.query('COMMIT');res.json(updated.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.delete('/entries/:id',requireLogisticsPermission('assets.update'),validateQuery(fleetHistoryDeleteSchema),async(req,res)=>{const client=await logisticsPool.connect();try{await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fleet_history_entries WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Intervention introuvable.'});}const removed=await client.query('DELETE FROM logistics_fleet_history_entries WHERE id=$1 AND version=$2 RETURNING id',[req.params.id,req.validatedQuery.version]);if(!removed.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Cette intervention a déjà été modifiée.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fleet_history.entry_deleted','fleet_history_entry',req.params.id,before.rows[0],null);await client.query('COMMIT');res.status(204).end();}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

export default router;
