import { isSiteAllowed } from '../middleware/authorization.js';
import { writeAudit } from './audit.js';
import { normalizeImportRegistration } from './importQuality.js';
import { canonicalProviderName } from './providerNames.js';
import { applyHistoricalInvoice, applyHistoricalProvider, canImportHistoricalProviders, invoiceKey, loadHistoricalInvoiceReferences, resolveHistoricalInvoice } from './historicalInvoices.js';

const toMap=(rows,key)=>new Map(rows.map(row=>[String(row[key]).trim().toLowerCase(),row]));
const lookup=(map,value)=>value?map.get(String(value).trim().toLowerCase()):null;
export const extendedImportTypes=new Set(['drivers','providers','maintenance_history','historical_invoices','historical_providers']);

export async function loadExtendedImportReferences(client,type){
  if(type==='historical_invoices')return loadHistoricalInvoiceReferences(client);
  if(type==='historical_providers'){
    const {rows}=await client.query('SELECT id,supplier_code,company_name FROM logistics_service_providers WHERE deleted_at IS NULL');
    return {providers:rows};
  }
  if(type==='drivers'){const result=await client.query('SELECT id,employee_identifier,professional_email FROM logistics_drivers WHERE deleted_at IS NULL');return{duplicates:toMap(result.rows,'employee_identifier'),emails:toMap(result.rows.filter(row=>row.professional_email),'professional_email')};}
  if(type==='providers'){const[providers,specialties]=await Promise.all([client.query('SELECT id,supplier_code,company_name FROM logistics_service_providers WHERE deleted_at IS NULL'),client.query('SELECT id,code FROM logistics_specialties WHERE active=true')]);return{duplicates:toMap(providers.rows,'supplier_code'),names:toMap(providers.rows.map(row=>({...row,canonical_name:canonicalProviderName(row.company_name)})),'canonical_name'),specialties:toMap(specialties.rows,'code')};}
  const[assets,providers,interventions]=await Promise.all([client.query('SELECT id,fleet_number,registration_number,site_id,department_id FROM logistics_assets WHERE deleted_at IS NULL'),client.query('SELECT id,supplier_code FROM logistics_service_providers WHERE deleted_at IS NULL'),client.query('SELECT id,reference FROM logistics_maintenance_interventions WHERE deleted_at IS NULL')]);const registrations=new Map();
  for(const row of assets.rows){
    const {registration}=normalizeImportRegistration(row.registration_number);
    if(registration) registrations.set(registration,registrations.has(registration)?null:row.fleet_number);
  }
  return{assets:toMap(assets.rows,'fleet_number'),registrations,providers:toMap(providers.rows,'supplier_code'),duplicates:toMap(interventions.rows,'reference')};
}

export function extendedImportBusinessKey(type,row){if(type==='historical_invoices')return row.providerName&&row.invoiceNumber?invoiceKey(row.providerName,row.invoiceNumber):null;if(type==='drivers')return String(row.employeeIdentifier||'').toLowerCase();if(type==='providers'||type==='historical_providers')return String(row.supplierCode||'').toLowerCase();return String(row.reference||'').toLowerCase();}

export function resolveExtendedImportRow(type,row,refs,req){
  if(type==='historical_invoices')return resolveHistoricalInvoice(row,refs,req);
  if(type==='historical_providers'){
    const key=canonicalProviderName(row.companyName).toLowerCase();
    const matching=refs.providers.filter(provider=>canonicalProviderName(provider.company_name).toLowerCase()===key);
    const codeOwner=refs.providers.find(provider=>provider.supplier_code.toLowerCase()===String(row.supplierCode).toLowerCase());
    const errors=[];
    if(!canImportHistoricalProviders(req))errors.push('Création de fournisseurs non autorisée.');
    if(matching.length>1||codeOwner&&codeOwner.id!==matching[0]?.id)errors.push('Identité fournisseur ambiguë.');
    return {errors,resolved:{},duplicateId:matching[0]?.id??null};
  }
  const errors=[];const resolved={};let duplicateId=null;
  if(type==='drivers'){const duplicate=lookup(refs.duplicates,row.employeeIdentifier);const emailOwner=lookup(refs.emails,row.professionalEmail);duplicateId=duplicate?.id||null;if(emailOwner&&emailOwner.id!==duplicateId)errors.push('Cet e-mail professionnel appartient déjà à un autre conducteur.');}
  else if(type==='providers'){const duplicate=lookup(refs.duplicates,row.supplierCode);const nameOwner=lookup(refs.names,row.companyName);duplicateId=duplicate?.id||null;if(nameOwner&&nameOwner.id!==duplicateId)errors.push('Cette raison sociale appartient déjà à un autre prestataire.');const specialties=row.specialtyCodes.map(code=>lookup(refs.specialties,code));const missing=row.specialtyCodes.filter((_code,index)=>!specialties[index]);if(missing.length)errors.push(`Spécialités inconnues ou inactives : ${missing.join(', ')}.`);resolved.specialtyIds=specialties.filter(Boolean).map(item=>item.id);}
  else{const asset=lookup(refs.assets,row.fleetNumber);const provider=lookup(refs.providers,row.providerCode);if(!asset)errors.push('Actif inconnu.');else if(!isSiteAllowed(req,asset.site_id,asset.department_id))errors.push('Actif hors de votre périmètre.');if(row.providerCode&&!provider)errors.push('Prestataire inconnu.');Object.assign(resolved,{assetId:asset?.id||null,providerId:provider?.id||null});duplicateId=lookup(refs.duplicates,row.reference)?.id||null;}
  return{errors,resolved,duplicateId};
}

async function replaceLicenseCategories(client,driverId,categories,userId){await client.query('DELETE FROM logistics_driver_license_categories WHERE driver_id=$1',[driverId]);for(const category of categories)await client.query('INSERT INTO logistics_driver_license_categories(driver_id,category,expires_at,created_by) VALUES($1,$2,NULL,$3)',[driverId,category,userId]);}
async function replaceProviderSpecialties(client,providerId,specialtyIds,userId){await client.query('DELETE FROM logistics_provider_specialties WHERE provider_id=$1',[providerId]);for(const specialtyId of specialtyIds)await client.query('INSERT INTO logistics_provider_specialties(provider_id,specialty_id,created_by) VALUES($1,$2,$3)',[providerId,specialtyId,userId]);}

export async function applyExtendedImportRow(client,req,type,v,action,duplicateId){
  if(type==='historical_invoices')return applyHistoricalInvoice(client,req,v,action);
  if(type==='historical_providers')return applyHistoricalProvider(client,req,v,action);
  if(type==='drivers'){
    if(action==='update'){const before=(await client.query('SELECT * FROM logistics_drivers WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[duplicateId])).rows[0];if(!before)throw new Error('Conducteur doublon introuvable.');const result=await client.query(`UPDATE logistics_drivers SET full_name=$1,employee_status=$2,professional_phone=$3,professional_email=$4,license_expiry_date=$5,notes=$6,active=$7,updated_at=NOW(),updated_by=$8,version=version+1 WHERE id=$9 RETURNING *`,[v.fullName,v.employeeStatus,v.professionalPhone,v.professionalEmail,v.licenseExpiryDate,v.notes,v.employeeStatus==='active',req.identity.id,duplicateId]);await replaceLicenseCategories(client,duplicateId,v.licenseCategories,req.identity.id);await writeAudit(client,req,'driver.import_updated','driver',duplicateId,before,result.rows[0]);return duplicateId;}
    const result=await client.query(`INSERT INTO logistics_drivers(employee_identifier,full_name,employee_status,professional_phone,professional_email,license_expiry_date,notes,active,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING *`,[v.employeeIdentifier,v.fullName,v.employeeStatus,v.professionalPhone,v.professionalEmail,v.licenseExpiryDate,v.notes,v.employeeStatus==='active',req.identity.id]);await replaceLicenseCategories(client,result.rows[0].id,v.licenseCategories,req.identity.id);await writeAudit(client,req,'driver.import_created','driver',result.rows[0].id,null,result.rows[0]);return result.rows[0].id;
  }
  if(type==='providers'){
    if(v.specialtyIds.length){const specialties=await client.query('SELECT id FROM logistics_specialties WHERE id=ANY($1::uuid[]) AND active=true',[v.specialtyIds]);if(specialties.rowCount!==v.specialtyIds.length)throw new Error('Une spécialité est devenue inactive.');}
    if(action==='update'){const before=(await client.query('SELECT * FROM logistics_service_providers WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[duplicateId])).rows[0];if(!before)throw new Error('Prestataire doublon introuvable.');const result=await client.query(`UPDATE logistics_service_providers SET company_name=$1,contact_name=$2,phone=$3,email=$4,address=$5,contract_reference=$6,contract_starts_at=$7,contract_ends_at=$8,payment_terms=$9,status=$10,notes=$11,updated_at=NOW(),updated_by=$12,version=version+1 WHERE id=$13 RETURNING *`,[v.companyName,v.contactName,v.phone,v.email,v.address,v.contractReference,v.contractStartsAt,v.contractEndsAt,v.paymentTerms,v.status,v.notes,req.identity.id,duplicateId]);await replaceProviderSpecialties(client,duplicateId,v.specialtyIds,req.identity.id);await writeAudit(client,req,'provider.import_updated','provider',duplicateId,before,result.rows[0]);return duplicateId;}
    const result=await client.query(`INSERT INTO logistics_service_providers(supplier_code,company_name,contact_name,phone,email,address,contract_reference,contract_starts_at,contract_ends_at,payment_terms,status,notes,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13) RETURNING *`,[v.supplierCode,v.companyName,v.contactName,v.phone,v.email,v.address,v.contractReference,v.contractStartsAt,v.contractEndsAt,v.paymentTerms,v.status,v.notes,req.identity.id]);await replaceProviderSpecialties(client,result.rows[0].id,v.specialtyIds,req.identity.id);await writeAudit(client,req,'provider.import_created','provider',result.rows[0].id,null,result.rows[0]);return result.rows[0].id;
  }
  const asset=(await client.query('SELECT id,site_id,department_id FROM logistics_assets WHERE id=$1 AND deleted_at IS NULL FOR SHARE',[v.assetId])).rows[0];if(!asset||!isSiteAllowed(req,asset.site_id,asset.department_id))throw new Error('Actif indisponible ou hors périmètre.');if(v.providerId&&!((await client.query('SELECT 1 FROM logistics_service_providers WHERE id=$1 AND deleted_at IS NULL',[v.providerId])).rowCount))throw new Error('Prestataire devenu indisponible.');
  if(action==='update'){const before=(await client.query('SELECT * FROM logistics_maintenance_interventions WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[duplicateId])).rows[0];if(!before)throw new Error('Intervention doublon introuvable.');const result=await client.query(`UPDATE logistics_maintenance_interventions SET asset_id=$1,maintenance_kind=$2,category=$3,issue_description=$4,priority=$5,provider_id=$6,reported_at=$7,planned_start_at=$8,planned_end_at=$9,actual_start_at=$10,actual_end_at=$11,mileage=$12,operating_hours=$13,estimated_cost=$14,actual_cost=$15,downtime_hours=$16,status=$17,completion_notes=$18,updated_at=NOW(),updated_by=$19,version=version+1 WHERE id=$20 RETURNING *`,[v.assetId,v.maintenanceKind,v.category,v.issueDescription,v.priority,v.providerId,v.reportedAt,v.plannedStartAt,v.plannedEndAt,v.actualStartAt,v.actualEndAt,v.mileage,v.operatingHours,v.estimatedCost,v.actualCost,v.downtimeHours,v.status,v.notes,req.identity.id,duplicateId]);if(before.status!==v.status)await client.query('INSERT INTO logistics_intervention_status_history(intervention_id,from_status,to_status,changed_by,changed_at,reason,metadata) VALUES($1,$2,$3,$4,$5,$6,$7)',[duplicateId,before.status,v.status,req.identity.id,v.reportedAt,'Correction par import historique',{imported:true}]);await writeAudit(client,req,'intervention.import_updated','intervention',duplicateId,before,result.rows[0]);return duplicateId;}
  const result=await client.query(`INSERT INTO logistics_maintenance_interventions(reference,asset_id,maintenance_kind,category,issue_description,priority,requester_user_id,provider_id,reported_at,planned_start_at,planned_end_at,actual_start_at,actual_end_at,mileage,operating_hours,estimated_cost,actual_cost,downtime_hours,status,completion_notes,origin,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'import',$7,$7) RETURNING *`,[v.reference,v.assetId,v.maintenanceKind,v.category,v.issueDescription,v.priority,req.identity.id,v.providerId,v.reportedAt,v.plannedStartAt,v.plannedEndAt,v.actualStartAt,v.actualEndAt,v.mileage,v.operatingHours,v.estimatedCost,v.actualCost,v.downtimeHours,v.status,v.notes]);await client.query('INSERT INTO logistics_intervention_status_history(intervention_id,from_status,to_status,changed_by,changed_at,reason,metadata) VALUES($1,NULL,$2,$3,$4,$5,$6)',[result.rows[0].id,v.status,req.identity.id,v.reportedAt,'Import historique',{imported:true}]);await writeAudit(client,req,'intervention.import_created','intervention',result.rows[0].id,null,result.rows[0]);return result.rows[0].id;
}
