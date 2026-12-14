import { loadRegistrationAliases, normalizeImportRegistration } from './importQuality.js';

export function deriveFleetAssetFields(vehicle) {
  const categoryCode = vehicle.fleet_type === 'carrier' ? 'trailer' : 'truck';
  const fallback = vehicle.fleet_type === 'carrier' ? 'Semi-remorque' : 'Tracteur';
  const [brand, ...rest] = String(vehicle.model_label ?? '').trim().split(/\s+/).filter(Boolean);
  return { categoryCode, brand: brand || fallback, model: rest.join(' ') || brand || fallback };
}

export async function listPendingFleetAssets(client) {
  const aliases = await loadRegistrationAliases(client);
  const { rows: assets } = await client.query('SELECT registration_number FROM logistics_assets WHERE deleted_at IS NULL');
  const known = new Set(assets.map(row => normalizeImportRegistration(row.registration_number, aliases).registration).filter(Boolean));
  const { rows: vehicles } = await client.query(`SELECT v.id,v.registration_number,v.fleet_type,v.model_label,v.chassis_number,
      v.source_name,v.source_sheet,COUNT(e.id)::int AS entry_count,
      MIN(e.occurred_on)::text AS first_entry_on,MAX(e.occurred_on)::text AS last_entry_on
    FROM logistics_fleet_history_vehicles v LEFT JOIN logistics_fleet_history_entries e ON e.vehicle_id=v.id
    GROUP BY v.id ORDER BY v.fleet_type,v.registration_number`);
  return vehicles.filter(vehicle => {
    const { registration } = normalizeImportRegistration(vehicle.registration_number, aliases);
    return !registration || !known.has(registration);
  });
}

export async function createFleetAsset(client, req, { vehicleId, siteId }) {
  const { rows: [vehicle] } = await client.query('SELECT * FROM logistics_fleet_history_vehicles WHERE id=$1', [vehicleId]);
  if (!vehicle) return { error: 'Véhicule introuvable.' };
  const { rows: [existing] } = await client.query(
    'SELECT id FROM logistics_assets WHERE LOWER(registration_number)=LOWER($1) AND deleted_at IS NULL', [vehicle.registration_number]);
  if (existing) return { error: 'Un actif existe déjà pour cette immatriculation.' };
  const { categoryCode, brand, model } = deriveFleetAssetFields(vehicle);
  const { rows: [category] } = await client.query(
    "SELECT id FROM logistics_asset_categories WHERE code=$1 AND active=true AND deleted_at IS NULL", [categoryCode]);
  if (!category) return { error: `Catégorie ${categoryCode} indisponible.` };
  const { rows: [site] } = await client.query(
    'SELECT id FROM logistics_sites WHERE id=$1 AND active=true AND deleted_at IS NULL', [siteId]);
  if (!site) return { error: 'Site invalide.' };
  const notes = `Créé depuis la reprise du parc · ${vehicle.source_name ?? ''}${vehicle.source_sheet ? ` · ${vehicle.source_sheet}` : ''}`.trim();
  const { rows: [asset] } = await client.query(`INSERT INTO logistics_assets
    (fleet_number,registration_number,category_id,brand,model,serial_number,site_id,status,notes,created_by,updated_by)
    VALUES ($1,$1,$2,$3,$4,$5,$6,'inventory_review',$7,$8,$8) RETURNING *`,
  [vehicle.registration_number, category.id, brand, model, vehicle.chassis_number, siteId, notes, req.identity.id]);
  return { asset, vehicle };
}
