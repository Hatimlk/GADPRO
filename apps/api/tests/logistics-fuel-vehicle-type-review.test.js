import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('correction du type de véhicule carburant sur PostgreSQL', () => {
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

  it('liste un tracteur mal classé puis le corrige, et ignore les autres matricules', async () => {
    const { listMisclassifiedTractors, confirmTractorType } = await import('../src/domains/logistique/services/fuelTracking.js');
    const { rows: [misclassified] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration,vehicle_type,source,created_by,updated_by)
      VALUES ('39591-A-34','39591A34','Remorque','classeur-test.xlsx',$1,$1) RETURNING *`, [actor]);
    const { rows: [unrelated] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration,vehicle_type,source,created_by,updated_by)
      VALUES ('12345-A-34','12345A34','Remorque','classeur-test.xlsx',$1,$1) RETURNING *`, [actor]);

    const pending = await listMisclassifiedTractors(db);
    expect(pending.map(row => row.id)).toContain(misclassified.id);
    expect(pending.map(row => row.id)).not.toContain(unrelated.id);

    const req = { identity: { id: randomUUID() } };
    const confirmed = await confirmTractorType(db, req, misclassified.id);
    expect(confirmed.error).toBeUndefined();
    expect(confirmed.after.vehicle_type).toBe('Tracteur');

    const rejected = await confirmTractorType(db, req, unrelated.id);
    expect(rejected.status).toBe(404);

    const stillPending = await listMisclassifiedTractors(db);
    expect(stillPending.map(row => row.id)).not.toContain(misclassified.id);
  });
});
