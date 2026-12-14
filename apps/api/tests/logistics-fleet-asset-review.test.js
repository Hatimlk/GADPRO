import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { deriveFleetAssetFields } from '../src/domains/logistique/services/fleetAssetReview.js';

describe('déduction des champs d’actif depuis le véhicule historique', () => {
  it('propose une catégorie et une marque à partir du type de flotte', () => {
    expect(deriveFleetAssetFields({ fleet_type: 'tractor', model_label: 'Volvo FM 450 TYPE 40T' }))
      .toEqual({ categoryCode: 'truck', brand: 'Volvo', model: 'FM 450 TYPE 40T' });
    expect(deriveFleetAssetFields({ fleet_type: 'carrier', model_label: null }))
      .toEqual({ categoryCode: 'trailer', brand: 'Semi-remorque', model: 'Semi-remorque' });
  });
});

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('reprise du parc principal sur PostgreSQL', () => {
  let db;
  const actor = randomUUID();

  beforeAll(async () => {
    db = new pg.Client({ connectionString: url });
    await db.connect();
    await db.query('BEGIN');
  });

  afterAll(async () => {
    if (!db) return;
    await db.query('ROLLBACK');
    await db.end();
  });

  it('liste le véhicule sans actif puis le crée une fois le site choisi', async () => {
    const { listPendingFleetAssets, createFleetAsset } = await import('../src/domains/logistique/services/fleetAssetReview.js');
    const { rows: [site] } = await db.query(
      "INSERT INTO logistics_sites(code,name) VALUES ('REVUE-TEST','Site de revue') ON CONFLICT(code) DO UPDATE SET active=true RETURNING id");
    await db.query(
      "INSERT INTO logistics_asset_categories(code,name,meter_type,requires_registration) VALUES ('truck','Camion','odometer',true) ON CONFLICT(code) DO NOTHING");
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number,normalized_registration,fleet_type,model_label,chassis_number,source_name,source_sheet)
      VALUES ('99999-A-34',$1,'tractor','Volvo FM 450','CHASSIS-TEST-1','classeur-test.xlsx','99999-A-34') RETURNING id`, [actor]);

    const pending = await listPendingFleetAssets(db);
    expect(pending.map(row => row.id)).toContain(vehicle.id);

    const req = { identity: { id: randomUUID() } };
    const result = await createFleetAsset(db, req, { vehicleId: vehicle.id, siteId: site.id });
    expect(result.error).toBeUndefined();
    expect(result.asset).toMatchObject({ registration_number: '99999-A-34', site_id: site.id, brand: 'Volvo', model: 'FM 450' });

    const again = await createFleetAsset(db, req, { vehicleId: vehicle.id, siteId: site.id });
    expect(again.error).toBe('Un actif existe déjà pour cette immatriculation.');

    const stillPending = await listPendingFleetAssets(db);
    expect(stillPending.map(row => row.id)).not.toContain(vehicle.id);
  });
});
