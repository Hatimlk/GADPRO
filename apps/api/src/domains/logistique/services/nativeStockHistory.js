import { normalizeInventoryReference } from './inventoryTracking.js';
import { writeAudit } from './audit.js';

export const g5Workbook = 'g5-2025-de-suivi-stock.xlsx';
const countDate = '2025-12-31';
const units = new Set(['piece','liter','kg','meter','set']);
const milli = value => Math.round(Number(value)*1000);

export function approveStockReferences(input) {
  if (!Array.isArray(input) || !input.length) throw new Error('La sélection doit contenir des références et leurs unités confirmées.');
  const approved = new Map();
  for (const row of input) {
    const reference = normalizeInventoryReference(row?.reference);
    if (!reference || !units.has(row?.unit) || approved.has(reference)) {
      throw new Error('La sélection contient une référence en double ou une unité non reconnue.');
    }
    approved.set(reference,row.unit);
  }
  return approved;
}

export function planStockHistory({ items,movements,nativeParts,approved }) {
  const targetBySku = new Map();
  for (const part of nativeParts) {
    const key=normalizeInventoryReference(part.sku);
    targetBySku.set(key,[...(targetBySku.get(key)??[]),part]);
  }
  const movementsByItem=new Map();
  for (const movement of movements) {
    if(!movementsByItem.has(movement.item_id))movementsByItem.set(movement.item_id,[]);
    movementsByItem.get(movement.item_id).push(movement);
  }
  const sourceKeys=new Set(items.map(item=>normalizeInventoryReference(item.reference)));
  if(approved)for(const ref of approved.keys())if(!sourceKeys.has(ref))throw new Error(`Référence absente du stock G5 : ${ref}`);
  return items.map(item=>{
    const key=normalizeInventoryReference(item.reference);
    const unit=approved?.get(key);
    const targets=targetBySku.get(key)??[];
    const imported=targets.some(row=>row.stock_history_source_id===item.id);
    const problem=imported?'Déjà repris'
      :targets.length?'Référence native existante à rapprocher'
      :approved&&!unit?'Hors sélection'
      :item.unrestored_movement?'Mouvement G5 à restaurer avant la reprise'
      :item.reference.length>80||item.name.length>200?'Référence ou libellé trop long'
      :null;
    const journal=(movementsByItem.get(item.id)??[]).map(row=>({
      ...row, signed:row.movement_type==='exit'?-milli(row.quantity):milli(row.quantity),
    })).sort((a,b)=>String(a.day??'9999-99-99').localeCompare(String(b.day??'9999-99-99'))
      ||(a.source_row??0)-(b.source_row??0)||a.id.localeCompare(b.id));
    let balance=milli(item.opening_quantity);
    let countedBalance=balance;
    let undated=0;
    const rows=[];
    if(balance)rows.push({key:`g5-opening:${item.id}`,operation:'adjustment',quantity:balance/1000,balance:balance/1000,day:null,
      sourceName:item.source_name,sourceRow:null,reason:'Stock initial du classeur G5'});
    for(const row of journal){
      balance+=row.signed;
      if(!row.day)undated++;
      else if(row.day<=countDate)countedBalance+=row.signed;
      rows.push({key:`g5-movement:${row.id}`,operation:row.signed>0?'receipt':'issue',quantity:row.signed/1000,
        balance:balance/1000,day:row.day,sourceName:row.source_name,sourceRow:row.source_row,reason:row.operation_label});
    }
    return {item,unit:unit??null,problem,rows,balance:balance/1000,countedBalance:countedBalance/1000,undated,
      physicalDifference:item.inventory_quantity===null?null:(countedBalance-milli(item.inventory_quantity))/1000};
  });
}

export async function loadStockHistoryPlan(client,approved) {
  const {rows:items}=await client.query(`SELECT i.*,EXISTS (
      SELECT 1 FROM logistics_audit_logs a
      WHERE a.action='inventory_tracking.duplicate_removed' AND a.before_data->>'item_id'=i.id::text
        AND NOT EXISTS (SELECT 1 FROM logistics_inventory_tracking_movements m
          WHERE m.item_id=i.id AND m.source_name=a.before_data->>'source_name'
            AND m.source_row::text=a.before_data->>'source_row' AND m.movement_type='exit')
    ) AS unrestored_movement
    FROM logistics_inventory_tracking_items i WHERE lower(i.source_name)=$1 ORDER BY i.normalized_reference`,[g5Workbook]);
  const {rows:movements}=await client.query(`SELECT m.*,m.occurred_on::text AS day
    FROM logistics_inventory_tracking_movements m JOIN logistics_inventory_tracking_items i ON i.id=m.item_id
    WHERE lower(i.source_name)=$1`,[g5Workbook]);
  const {rows:nativeParts}=await client.query('SELECT sku,stock_history_source_id FROM logistics_spare_parts');
  return planStockHistory({items,movements,nativeParts,approved});
}

export async function applyStockHistoryPlan(client,req,plan) {
  const totals={articles:0,mouvements:0,inventaires:0};
  for(const {item,unit,problem,rows,balance,countedBalance,undated} of plan){
    if(problem||!units.has(unit))continue;
    const created=await client.query(`INSERT INTO logistics_spare_parts
      (sku,name,unit,quantity_on_hand,average_cost,stock_history_source_id,created_by,updated_by)
      VALUES ($1,$2,$3,$4,NULL,$5,$6,$6) ON CONFLICT DO NOTHING RETURNING *`,
    [item.reference,item.name,unit,balance,item.id,req.identity.id]);
    const part=created.rows[0];
    if(!part)continue;
    for(const row of rows){
      await client.query(`INSERT INTO logistics_stock_movements
        (spare_part_id,operation,quantity_signed,occurred_at,responsible_user_id,source_document,reason,balance_after,created_by,stock_history_key)
        VALUES ($1,$2,$3,$4::date::timestamp AT TIME ZONE 'Africa/Casablanca',$5,$6,$7,$8,$5,$9)`,
      [part.id,row.operation,row.quantity,row.day,req.identity.id,
        [row.sourceName,row.sourceRow? `ligne ${row.sourceRow}`:null].filter(Boolean).join(' · ')||null,row.reason,row.balance,row.key]);
    }
    const {rows:[count]}=await client.query(`INSERT INTO logistics_stock_counts
      (spare_part_id,counted_on,physical_quantity,calculated_quantity,undated_movements,note,source_name,source_item_id,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [part.id,countDate,item.inventory_quantity,countedBalance,undated,item.inventory_note,item.source_name,item.id,req.identity.id]);
    await writeAudit(client,req,'stock.history_imported','spare_part',part.id,null,part,{count,movementCount:rows.length,sourceItemId:item.id});
    totals.articles++;
    totals.mouvements+=rows.length;
    totals.inventaires++;
  }
  return totals;
}
