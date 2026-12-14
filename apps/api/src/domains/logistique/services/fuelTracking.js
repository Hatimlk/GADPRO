export function normalizeRegistration(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function fuelTrackingRate(quantity, distance) {
  const km=Number(distance);const liters=Number(quantity);
  return Number.isFinite(km)&&km>0&&Number.isFinite(liters) ? liters/km*100 : null;
}

export function fuelTrackingControl(quantity, capacity) {
  if(capacity===null||capacity===undefined||!Number.isFinite(Number(capacity)))return'unknown';
  return Number(quantity)>Number(capacity)?'exceeded':'ok';
}

export function isAbnormalConsumption(actualConsumption, targetConsumption) {
  if(actualConsumption===null||actualConsumption===undefined||targetConsumption===null||targetConsumption===undefined)return false;
  const actual=Number(actualConsumption);const target=Number(targetConsumption);
  if(!Number.isFinite(actual)||!Number.isFinite(target)||target<=0)return false;
  return actual<target*0.5||actual>target*1.5;
}

// Immatriculations classées « Remorque » dans Base_Donnees mais qui sont en réalité des tracteurs,
// confirmées manuellement — on ne corrige que ces matricules, jamais une règle générale.
export const MISCLASSIFIED_TRACTOR_PREFIXES=['39591','11567','69256','23980','52134','22891','49141','72573','76898','66913','49143'];

export async function listMisclassifiedTractors(client) {
  const {rows}=await client.query(`SELECT id,registration_number,vehicle_type,version FROM logistics_fuel_tracking_vehicles
    WHERE left(normalized_registration,5)=ANY($1) AND (vehicle_type IS DISTINCT FROM 'Tracteur') ORDER BY registration_number`,[MISCLASSIFIED_TRACTOR_PREFIXES]);
  return rows;
}

export async function confirmTractorType(client, req, vehicleId) {
  const before=await client.query('SELECT * FROM logistics_fuel_tracking_vehicles WHERE id=$1 AND left(normalized_registration,5)=ANY($2) FOR UPDATE',[vehicleId,MISCLASSIFIED_TRACTOR_PREFIXES]);
  if(!before.rows[0]) return {error:'Véhicule introuvable dans cette liste de revue.',status:404};
  const updated=await client.query(`UPDATE logistics_fuel_tracking_vehicles SET vehicle_type='Tracteur',updated_at=NOW(),updated_by=$1,version=version+1 WHERE id=$2 AND version=$3 RETURNING *`,[req.identity.id,vehicleId,before.rows[0].version]);
  if(!updated.rows[0]) return {error:'Ce véhicule a déjà été modifié.',status:409,code:'VERSION_CONFLICT'};
  return {before:before.rows[0],after:updated.rows[0]};
}
