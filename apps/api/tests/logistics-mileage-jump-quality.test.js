import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('écart de kilométrage entre Parc, Vidanges et Carburant sur PostgreSQL', () => {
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

  it('signale un écart supérieur à 50 000 km entre le Parc et le Carburant, pas un petit écart', async () => {
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number,normalized_registration,fleet_type,source_name,source_sheet)
      VALUES ('11567-A-34','11567A34','tractor','test.xlsx','test') RETURNING id`);
    await db.query(`INSERT INTO logistics_fleet_history_entries
      (vehicle_id,occurred_on,date_label,intervention_label,mileage,source_name,source_sheet,source_row,origin)
      VALUES ($1,'2026-10-15','2026-10-15','Révision',22367,'test.xlsx','test',101,'import')`, [vehicle.id]);
    await db.query(`INSERT INTO logistics_oil_change_tracking
      (registration_number,vehicle_name,current_mileage,operation_label,service_interval_km,last_service_mileage,next_service_mileage,mileage_updated_at)
      VALUES ('11567-A-34','Test',31252,'S+M',30000,22367,52367,'2026-10-02')`);
    const { rows: [fuelVehicle] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration,source,created_by,updated_by)
      VALUES ('11567-A-34','11567A34','test.xlsx',$1,$1) RETURNING id`, [actor]);
    await db.query(`INSERT INTO logistics_fuel_tracking_entries
      (vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,source_name,source_row)
      VALUES ($1,'2026-10-20',10,'addition',1031252,500,200,'ok','test.xlsx',4)`, [fuelVehicle.id]);

    const { rows } = await db.query(`SELECT source_from,mileage_from,source_to,mileage_to,mileage_gap
      FROM logistics_mileage_jump_quality WHERE normalized_registration='11567A34'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source_from: 'parc', mileage_from: '22367.0', source_to: 'carburant', mileage_to: '1031252.0' });
    expect(Number(rows[0].mileage_gap)).toBeCloseTo(1008885, 0);

    const { rows: badge } = await db.query(`SELECT EXISTS(SELECT 1 FROM logistics_mileage_jump_quality j
      WHERE j.normalized_registration=regexp_replace(upper(v.registration_number),'[^A-Z0-9]','','g')) AS mileage_to_review
      FROM logistics_fleet_history_vehicles v WHERE v.id=$1`, [vehicle.id]);
    expect(badge[0].mileage_to_review).toBe(true);
  });

  it('ne signale pas un petit écart entre deux relevés consécutifs', async () => {
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number,normalized_registration,fleet_type,source_name,source_sheet)
      VALUES ('99991-A-34','99991A34','tractor','test.xlsx','test') RETURNING id`);
    await db.query(`INSERT INTO logistics_fleet_history_entries
      (vehicle_id,occurred_on,date_label,intervention_label,mileage,source_name,source_sheet,source_row,origin)
      VALUES ($1,'2026-10-15','2026-10-15','Révision',100000,'test.xlsx','test',102,'import')`, [vehicle.id]);
    await db.query(`INSERT INTO logistics_oil_change_tracking
      (registration_number,vehicle_name,current_mileage,operation_label,service_interval_km,last_service_mileage,next_service_mileage,mileage_updated_at)
      VALUES ('99991-A-34','Test',105000,'S+M',30000,80000,110000,'2026-10-20')`);

    const { rows } = await db.query(`SELECT 1 FROM logistics_mileage_jump_quality WHERE normalized_registration='99991A34'`);
    expect(rows).toHaveLength(0);
  });
});
