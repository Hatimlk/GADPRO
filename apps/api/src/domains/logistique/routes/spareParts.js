import { Router } from 'express';
import { logisticsPool,logisticsQuery } from '../../../db.js';
import { isSiteAllowed,requireLogisticsPermission } from '../middleware/authorization.js';
import { nativeStockReviewConfirmSchema,sparePartCreateSchema,sparePartListSchema,sparePartUpdateSchema,stockInitialValuationSchema,validateBody,validateQuery } from '../schemas/validation.js';
import { sendDatabaseError,writeAudit } from '../services/audit.js';
import { applyStockHistoryPlan,approveStockReferences,loadStockHistoryPlan } from '../services/nativeStockHistory.js';

const router=Router();const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;router.param('id',(req,res,next,value)=>UUID.test(value)?next():res.status(400).json({error:'Identifiant invalide.'}));

router.get('/native-stock-review',requireLogisticsPermission('stock.read'),async(_req,res,next)=>{try{
  const plan=await loadStockHistoryPlan(logisticsPool,null);
  res.json({data:plan.filter(row=>row.problem!=='Déjà repris').map(row=>({
    reference:row.item.reference,name:row.item.name,problem:row.problem,balance:row.balance,
    countedBalance:row.countedBalance,physicalDifference:row.physicalDifference,undated:row.undated,
    movementCount:row.rows.length,
  }))});
}catch(error){next(error);}});

router.post('/native-stock-review/confirm',requireLogisticsPermission('stock.manage'),validateBody(nativeStockReviewConfirmSchema),async(req,res)=>{
  const client=await logisticsPool.connect();
  try{
    await client.query('BEGIN');
    await client.query('LOCK TABLE logistics_inventory_tracking_items,logistics_inventory_tracking_movements IN SHARE MODE');
    await client.query('LOCK TABLE logistics_spare_parts IN SHARE ROW EXCLUSIVE MODE');
    const approved=approveStockReferences([req.validated]);
    const plan=await loadStockHistoryPlan(client,approved);
    const target=plan.find(row=>row.unit===req.validated.unit);
    if(!target||target.problem){
      await client.query('ROLLBACK');
      return res.status(409).json({error:target?.problem??'Référence introuvable dans le stock G5.'});
    }
    const totals=await applyStockHistoryPlan(client,req,plan);
    if(!totals.articles){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'Création impossible pour cette référence.'});
    }
    await client.query('COMMIT');
    res.status(201).json(totals);
  }catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}
});
router.patch('/:id/initial-valuation',requireLogisticsPermission('stock.adjust'),validateBody(stockInitialValuationSchema),async(req,res)=>{
  const client=await logisticsPool.connect();
  try{
    await client.query('BEGIN');
    const {rows:[before]}=await client.query('SELECT * FROM logistics_spare_parts WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[req.params.id]);
    if(!before){
      await client.query('ROLLBACK');
      return res.status(404).json({error:'Article introuvable.'});
    }
    if(before.average_cost!==null||before.version!==req.validated.version){
      await client.query('ROLLBACK');
      return res.status(409).json({error:'La valorisation est déjà renseignée ou l’article a changé.'});
    }
    const {rows:[after]}=await client.query(`UPDATE logistics_spare_parts SET average_cost=$1,version=version+1,
      updated_at=NOW(),updated_by=$2 WHERE id=$3 RETURNING *`,[req.validated.averageCost,req.identity.id,before.id]);
    await writeAudit(client,req,'stock.initial_valuation','spare_part',before.id,before,after,{reason:req.validated.reason});
    await client.query('COMMIT');
    return res.json(after);
  }catch(error){
    await client.query('ROLLBACK');
    return sendDatabaseError(res,error);
  }finally{client.release();}
});
const inventoryColumns=`c.counted_on::text AS inventory_on,c.physical_quantity AS inventory_quantity,
  c.calculated_quantity AS inventory_calculated,c.calculated_quantity-c.physical_quantity AS inventory_difference,
  c.undated_movements AS inventory_undated`;
const inventoryJoin=`LEFT JOIN LATERAL (
  SELECT counted_on,physical_quantity,calculated_quantity,undated_movements FROM logistics_stock_counts
  WHERE spare_part_id=sp.id ORDER BY counted_on DESC,id LIMIT 1
) c ON true`;
router.get('/',requireLogisticsPermission('stock.read'),validateQuery(sparePartListSchema),async(req,res,next)=>{try{const{page,limit,search,status,lowStock}=req.validatedQuery;const params=[];const conditions=['sp.deleted_at IS NULL'];if(search){params.push(`%${search}%`);conditions.push(`(sp.sku ILIKE $${params.length} OR sp.name ILIKE $${params.length} OR sp.category ILIKE $${params.length})`);}if(status){params.push(status);conditions.push(`sp.status=$${params.length}`);}if(lowStock==='true')conditions.push('sp.quantity_on_hand<=sp.minimum_quantity');const where=conditions.join(' AND ');const total=await logisticsQuery(`SELECT COUNT(*)::int AS count FROM logistics_spare_parts sp WHERE ${where}`,params);params.push(limit,(page-1)*limit);const rows=await logisticsQuery(`SELECT sp.*,p.company_name AS preferred_provider_name,${inventoryColumns} FROM logistics_spare_parts sp LEFT JOIN logistics_service_providers p ON p.id=sp.preferred_provider_id ${inventoryJoin} WHERE ${where} ORDER BY sp.name LIMIT $${params.length-1} OFFSET $${params.length}`,params);res.json({data:rows.rows,page,limit,total:total.rows[0].count,totalPages:Math.ceil(total.rows[0].count/limit)});}catch(error){next(error);}});
router.get('/:id',requireLogisticsPermission('stock.read'),async(req,res,next)=>{try{const part=await logisticsQuery('SELECT sp.*,p.company_name AS preferred_provider_name FROM logistics_spare_parts sp LEFT JOIN logistics_service_providers p ON p.id=sp.preferred_provider_id WHERE sp.id=$1 AND sp.deleted_at IS NULL',[req.params.id]);if(!part.rows[0])return res.status(404).json({error:'Pièce introuvable.'});const compatibility=await logisticsQuery('SELECT c.*,ac.name AS category_name,a.fleet_number,a.site_id,a.department_id FROM logistics_spare_part_compatibility c LEFT JOIN logistics_asset_categories ac ON ac.id=c.category_id LEFT JOIN logistics_assets a ON a.id=c.asset_id WHERE c.spare_part_id=$1',[req.params.id]);res.json({...part.rows[0],compatibility:compatibility.rows.filter(x=>!x.asset_id||isSiteAllowed(req,x.site_id,x.department_id))});}catch(error){next(error);}});
router.post('/',requireLogisticsPermission('stock.manage'),validateBody(sparePartCreateSchema),async(req,res)=>{const v=req.validated;const client=await logisticsPool.connect();try{await client.query('BEGIN');if(v.assetIds.length){const assets=await client.query('SELECT id,site_id,department_id FROM logistics_assets WHERE id=ANY($1::uuid[]) AND deleted_at IS NULL',[v.assetIds]);if(assets.rowCount!==v.assetIds.length||assets.rows.some(x=>!isSiteAllowed(req,x.site_id,x.department_id))){await client.query('ROLLBACK');return res.status(403).json({error:'Actif de compatibilité introuvable ou hors périmètre.'});}}const inserted=await client.query(`INSERT INTO logistics_spare_parts(sku,name,category,unit,minimum_quantity,reorder_quantity,location,preferred_provider_id,status,notes,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING *`,[v.sku,v.name,v.category,v.unit,v.minimumQuantity,v.reorderQuantity,v.location,v.preferredProviderId,v.status,v.notes,req.identity.id]);for(const categoryId of v.categoryIds)await client.query('INSERT INTO logistics_spare_part_compatibility(spare_part_id,category_id,created_by) VALUES($1,$2,$3)',[inserted.rows[0].id,categoryId,req.identity.id]);for(const assetId of v.assetIds)await client.query('INSERT INTO logistics_spare_part_compatibility(spare_part_id,asset_id,created_by) VALUES($1,$2,$3)',[inserted.rows[0].id,assetId,req.identity.id]);await writeAudit(client,req,'spare_part.created','spare_part',inserted.rows[0].id,null,inserted.rows[0]);await client.query('COMMIT');res.status(201).json(inserted.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});
router.patch('/:id',requireLogisticsPermission('stock.manage'),validateBody(sparePartUpdateSchema),async(req,res)=>{const mapping={sku:'sku',name:'name',category:'category',unit:'unit',minimumQuantity:'minimum_quantity',reorderQuantity:'reorder_quantity',location:'location',preferredProviderId:'preferred_provider_id',status:'status',notes:'notes'};const client=await logisticsPool.connect();try{await client.query('BEGIN');const before=await client.query('SELECT * FROM logistics_spare_parts WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[req.params.id]);if(!before.rows[0]){await client.query('ROLLBACK');return res.status(404).json({error:'Pièce introuvable.'});}const sets=[];const params=[];for(const[key,column]of Object.entries(mapping))if(Object.hasOwn(req.validated,key)){params.push(req.validated[key]);sets.push(`${column}=$${params.length}`);}if(!sets.length){await client.query('ROLLBACK');return res.status(400).json({error:'Aucune modification fournie.'});}params.push(req.identity.id,req.params.id,req.validated.version);const updated=await client.query(`UPDATE logistics_spare_parts SET ${sets.join(',')},updated_by=$${params.length-2},updated_at=NOW(),version=version+1 WHERE id=$${params.length-1} AND version=$${params.length} RETURNING *`,params);if(!updated.rows[0]){await client.query('ROLLBACK');return res.status(409).json({error:'Pièce déjà modifiée.',code:'VERSION_CONFLICT'});}await writeAudit(client,req,'spare_part.updated','spare_part',req.params.id,before.rows[0],updated.rows[0]);await client.query('COMMIT');res.json(updated.rows[0]);}catch(error){await client.query('ROLLBACK');return sendDatabaseError(res,error);}finally{client.release();}});
export default router;
