import { Router } from 'express';
import { logisticsPool,logisticsQuery } from '../../../db.js';
import { requireLogisticsPermission } from '../middleware/authorization.js';
import { fuelTrackingEntryCreateSchema,fuelTrackingEntryDeleteSchema,fuelTrackingEntryUpdateSchema,fuelTrackingImportSchema,fuelTrackingListSchema,validateBody,validateQuery } from '../schemas/validation.js';
import { sendDatabaseError,writeAudit } from '../services/audit.js';
import { confirmTractorType,fuelTrackingControl,isAbnormalConsumption,listMisclassifiedTractors,normalizeRegistration } from '../services/fuelTracking.js';
import { loadRegistrationAliases, normalizeImportRegistration, reconcileFuel, recordImportReview } from '../services/importQuality.js';

const router=Router();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.param('id',(req,res,next,value)=>UUID.test(value)?next():res.status(400).json({error:'Identifiant invalide.'}));

router.get('/',requireLogisticsPermission('fuel.read'),validateQuery(fuelTrackingListSchema),async(req,res,next)=>{try{
  const monthsResult=await logisticsQuery("SELECT period, COUNT(*)::int AS entries FROM logistics_fuel_tracking_quality WHERE NOT date_to_review GROUP BY period ORDER BY period");
  const months=monthsResult.rows.map(row=>({...row, month:Number(row.period.slice(5))}));
  const selectedPeriod=req.validatedQuery.period ?? (req.validatedQuery.month ? months.findLast(row=>row.month===req.validatedQuery.month)?.period : months.findLast(row=>row.period>= '2022-01' && row.period<=new Date().toISOString().slice(0,7))?.period) ?? new Date().toISOString().slice(0,7);
  const selectedMonth=Number(selectedPeriod.slice(5));
  const eligible="e.fill_type<>'initial' AND e.distance_travelled>0";
  const [summary,entries]=await Promise.all([
    logisticsQuery(`SELECT v.id,v.registration_number,v.vehicle_type,v.target_consumption,v.tank_capacity,
      COALESCE(SUM(e.distance_travelled),0) AS total_distance,COALESCE(SUM(e.quantity),0) AS total_quantity,
      COALESCE(SUM(e.distance_travelled) FILTER(WHERE ${eligible}),0) AS consumption_distance,
      COALESCE(SUM(e.quantity) FILTER(WHERE ${eligible}),0) AS consumption_quantity,
      100*SUM(e.quantity) FILTER(WHERE ${eligible})/NULLIF(SUM(e.distance_travelled) FILTER(WHERE ${eligible}),0) AS actual_consumption,
      COUNT(e.id)::int AS entry_count,COUNT(e.id) FILTER(WHERE e.tank_control='exceeded')::int AS exceeded_count
      FROM logistics_fuel_tracking_vehicles v LEFT JOIN logistics_fuel_tracking_quality e ON e.vehicle_id=v.id AND e.period=$1 AND NOT e.date_to_review AND e.duplicate_rank=1
      GROUP BY v.id ORDER BY v.registration_number`,[selectedPeriod]),
    logisticsQuery(`SELECT e.*,v.registration_number,v.vehicle_type,v.tank_capacity,v.target_consumption
      FROM logistics_fuel_tracking_quality e JOIN logistics_fuel_tracking_vehicles v ON v.id=e.vehicle_id
      WHERE e.period=$1 ORDER BY e.occurred_on DESC,e.source_row DESC LIMIT $2`,[selectedPeriod,req.validatedQuery.limit]),
  ]);
  const summaryRows=summary.rows.map(row=>({...row,consumption_anomaly:isAbnormalConsumption(row.actual_consumption,row.target_consumption)}));
  const active=summaryRows.filter(row=>row.entry_count>0);const totals=active.reduce((value,row)=>{value.distance+=Number(row.total_distance);value.quantity+=Number(row.total_quantity);value.entries+=row.entry_count;value.exceeded+=row.exceeded_count;return value;},{distance:0,quantity:0,entries:0,exceeded:0});
  const consumptionDistance=active.reduce((sum,row)=>sum+Number(row.consumption_distance),0);
  const consumptionQuantity=active.reduce((sum,row)=>sum+Number(row.consumption_quantity),0);
  res.json({months,selectedMonth,selectedPeriod,summary:summaryRows,entries:entries.rows,totals:{
    ...totals,consumption:consumptionDistance>0?consumptionQuantity/consumptionDistance*100:null,
  }});
}catch(error){next(error);}});

router.get('/reconciliation', requireLogisticsPermission('fuel.read'), validateQuery(fuelTrackingListSchema), async (req,res,next)=>{
  const scope=req.moduleAccess.data_scope || {};
  if (!req.moduleAccess.permissions.includes('*') && (scope.allSites === false || Array.isArray(scope.departmentIds))) {
    return res.status(403).json({error:'Le rapprochement nécessite un accès à tous les sites et services.'});
  }
  const {period}=req.validatedQuery;
  if (!period) return res.status(400).json({error:'Sélectionnez une période.'});
  try {
    const [monthly, distribution, aliases] = await Promise.all([
      logisticsQuery(`SELECT e.id,e.occurred_on::text AS day,e.quantity AS liters,e.odometer,v.registration_number AS registration
        FROM logistics_fuel_tracking_quality e JOIN logistics_fuel_tracking_vehicles v ON v.id=e.vehicle_id
        WHERE e.period=$1 AND NOT e.date_to_review AND e.duplicate_rank=1 ORDER BY e.occurred_on,e.source_row,e.id`,[period]),
      logisticsQuery(`SELECT id,kind,day::text AS day,liters,
        CASE WHEN kind='station' THEN km_start ELSE km_end END AS odometer,registration,source_sheet,source_row
        FROM logistics_fuel_tank_entries
        WHERE kind IN ('dispense','station') AND to_char(day,'YYYY-MM')=$1 ORDER BY day,source_row,id`,[period]),
      loadRegistrationAliases({query:logisticsQuery}),
    ]);
    res.json(reconcileFuel(monthly.rows, distribution.rows, aliases));
  } catch (error) { next(error); }
});

router.get('/vehicle-type-review',requireLogisticsPermission('fuel.read'),async(_req,res,next)=>{try{
  res.json({data:await listMisclassifiedTractors(logisticsPool)});
}catch(error){next(error);}});

router.get('/date-review',requireLogisticsPermission('fuel.read'),async(_req,res,next)=>{try{
  const result=await logisticsQuery(`SELECT e.id,e.vehicle_id,v.registration_number,e.occurred_on,e.month,e.fill_type,
    e.odometer,e.distance_travelled,e.quantity,e.note,e.unit_price,e.version,e.vehicle_acquisition_date
    FROM logistics_fuel_tracking_quality e JOIN logistics_fuel_tracking_vehicles v ON v.id=e.vehicle_id
    WHERE e.date_to_review ORDER BY e.occurred_on,e.source_row`);
  res.json({data:result.rows});
}catch(error){next(error);}});

router.post('/vehicle-type-review/:id/confirm',requireLogisticsPermission('fuel.create'),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');
  const result=await confirmTractorType(client,req,req.params.id);
  if(result.error){await client.query('ROLLBACK');return res.status(result.status).json({error:result.error,...(result.code?{code:result.code}:{})});}
  await writeAudit(client,req,'fuel_tracking.vehicle_type_corrected','fuel_tracking_vehicle',req.params.id,result.before,result.after);
  await client.query('COMMIT');res.json(result.after);
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.post('/import',requireLogisticsPermission('fuel.create'),validateBody(fuelTrackingImportSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');const {sourceName,vehicles,entries}=req.validated;const vehicleMap=new Map();let vehicleCount=0;let entryCount=0;
  const aliases=await loadRegistrationAliases(client);
  const references=await client.query(`SELECT registration_number FROM logistics_fleet_history_vehicles
    UNION SELECT registration_number FROM logistics_fuel_tracking_vehicles
    UNION SELECT registration_number FROM logistics_assets WHERE deleted_at IS NULL`);
  const known=new Set(references.rows.map(row=>normalizeImportRegistration(row.registration_number,aliases).registration).filter(Boolean));
  for(const vehicle of vehicles){const {registration}=normalizeImportRegistration(vehicle.registrationNumber,aliases);if(!known.has(registration))continue;const normalized=normalizeRegistration(registration);const result=await client.query(`INSERT INTO logistics_fuel_tracking_vehicles(registration_number,normalized_registration,vehicle_type,target_consumption,tank_capacity,source,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT(normalized_registration) DO UPDATE SET registration_number=EXCLUDED.registration_number,vehicle_type=COALESCE(EXCLUDED.vehicle_type,logistics_fuel_tracking_vehicles.vehicle_type),target_consumption=COALESCE(EXCLUDED.target_consumption,logistics_fuel_tracking_vehicles.target_consumption),tank_capacity=COALESCE(EXCLUDED.tank_capacity,logistics_fuel_tracking_vehicles.tank_capacity),source=EXCLUDED.source,updated_at=NOW(),updated_by=EXCLUDED.updated_by,version=logistics_fuel_tracking_vehicles.version+1 RETURNING id`,[registration,normalized,vehicle.vehicleType,vehicle.targetConsumption,vehicle.tankCapacity,sourceName,req.identity.id]);vehicleMap.set(normalized,result.rows[0].id);vehicleCount++;}
  for(const entry of entries){const plate=normalizeImportRegistration(entry.registrationNumber,aliases);const normalized=normalizeRegistration(plate.registration);if(!known.has(plate.registration)){await recordImportReview(client,req,{domain:'carburant',sourceName,sourceSheet:'Registre_Saisie',sourceRow:entry.sourceRow,rule:'Immatriculation inconnue ou ambiguë',data:{...entry,trailer:plate.trailer}});continue;}let vehicleId=vehicleMap.get(normalized);if(!vehicleId){const found=await client.query(`INSERT INTO logistics_fuel_tracking_vehicles(registration_number,normalized_registration,tank_capacity,source,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT(normalized_registration) DO UPDATE SET tank_capacity=COALESCE(logistics_fuel_tracking_vehicles.tank_capacity,EXCLUDED.tank_capacity),updated_at=NOW(),updated_by=EXCLUDED.updated_by RETURNING id`,[plate.registration,normalized,entry.tankCapacity,sourceName,req.identity.id]);vehicleId=found.rows[0].id;vehicleMap.set(normalized,vehicleId);}
    const capacity=entry.tankCapacity??vehicles.find(vehicle=>normalizeImportRegistration(vehicle.registrationNumber,aliases).registration===plate.registration)?.tankCapacity??null;const control=fuelTrackingControl(entry.quantity,capacity);
    await client.query(`INSERT INTO logistics_fuel_tracking_entries(vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,note,unit_price,source_name,source_row,created_by,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)
      ON CONFLICT(source_name,source_row) DO UPDATE SET vehicle_id=EXCLUDED.vehicle_id,occurred_on=EXCLUDED.occurred_on,month=EXCLUDED.month,fill_type=EXCLUDED.fill_type,odometer=EXCLUDED.odometer,distance_travelled=EXCLUDED.distance_travelled,quantity=EXCLUDED.quantity,tank_control=EXCLUDED.tank_control,note=EXCLUDED.note,unit_price=EXCLUDED.unit_price,updated_at=NOW(),updated_by=EXCLUDED.updated_by`,[vehicleId,entry.occurredOn,Number(entry.occurredOn.slice(5,7)),entry.fillType,entry.odometer,entry.distanceTravelled,entry.quantity,control,entry.note,entry.unitPrice,sourceName,entry.sourceRow,req.identity.id]);entryCount++;}
  await writeAudit(client,req,'fuel_tracking.imported','fuel_tracking_import',null,null,{sourceName,vehicleCount,entryCount},{sourceName});await client.query('COMMIT');res.status(201).json({sourceName,vehicleCount,entryCount});
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.post('/',requireLogisticsPermission('fuel.create'),validateBody(fuelTrackingEntryCreateSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');const v=req.validated;const vehicle=await client.query('SELECT * FROM logistics_fuel_tracking_vehicles WHERE id=$1 FOR SHARE',[v.vehicleId]);if(!vehicle.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Véhicule introuvable.'});}const control=fuelTrackingControl(v.quantity,vehicle.rows[0].tank_capacity);const inserted=await client.query(`INSERT INTO logistics_fuel_tracking_entries(vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,note,unit_price,source_name,source_row,origin,created_by,updated_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'manual',nextval('logistics_fuel_tracking_manual_row_seq'),'manual',$11,$11) RETURNING *`,[v.vehicleId,v.occurredOn,Number(v.occurredOn.slice(5,7)),v.fillType,v.odometer,v.distanceTravelled,v.quantity,control,v.note,v.unitPrice,req.identity.id]);await writeAudit(client,req,'fuel_tracking.created','fuel_tracking_entry',inserted.rows[0].id,null,inserted.rows[0]);await client.query('COMMIT');res.status(201).json(inserted.rows[0]);
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.patch('/:id',requireLogisticsPermission('fuel.create'),validateBody(fuelTrackingEntryUpdateSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fuel_tracking_entries WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Saisie introuvable.'});}const v=req.validated;const vehicle=await client.query('SELECT * FROM logistics_fuel_tracking_vehicles WHERE id=$1 FOR SHARE',[v.vehicleId]);if(!vehicle.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Véhicule introuvable.'});}const control=fuelTrackingControl(v.quantity,vehicle.rows[0].tank_capacity);const updated=await client.query(`UPDATE logistics_fuel_tracking_entries SET vehicle_id=$1,occurred_on=$2,month=$3,fill_type=$4,odometer=$5,distance_travelled=$6,quantity=$7,tank_control=$8,note=$9,unit_price=$10,updated_at=NOW(),updated_by=$11,version=version+1 WHERE id=$12 AND version=$13 RETURNING *`,[v.vehicleId,v.occurredOn,Number(v.occurredOn.slice(5,7)),v.fillType,v.odometer,v.distanceTravelled,v.quantity,control,v.note,v.unitPrice,req.identity.id,req.params.id,v.version]);if(!updated.rows[0]){await client.query('ROLLBACK');return res.status(409).json({error:'Cette saisie a déjà été modifiée.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fuel_tracking.updated','fuel_tracking_entry',req.params.id,before.rows[0],updated.rows[0]);await client.query('COMMIT');res.json(updated.rows[0]);
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

router.delete('/:id',requireLogisticsPermission('fuel.create'),validateQuery(fuelTrackingEntryDeleteSchema),async(req,res)=>{const client=await logisticsPool.connect();try{
  await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_fuel_tracking_entries WHERE id=$1 FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Saisie introuvable.'});}const removed=await client.query('DELETE FROM logistics_fuel_tracking_entries WHERE id=$1 AND version=$2 RETURNING id',[req.params.id,req.validatedQuery.version]);if(!removed.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Cette saisie a déjà été modifiée.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'fuel_tracking.deleted','fuel_tracking_entry',req.params.id,before.rows[0],null);await client.query('COMMIT');res.status(204).end();
}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});

export default router;
