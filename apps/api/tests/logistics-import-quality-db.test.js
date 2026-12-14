import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('Calculs Logistique sur PostgreSQL', () => {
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

  it('met les coûts suspects en revue et restitue un coût corrigé', async () => {
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number, normalized_registration, fleet_type) VALUES ($1,$2,'tractor') RETURNING id`,
    ['12345-A-34', actor]);
    const { rows: [entry] } = await db.query(`INSERT INTO logistics_fleet_history_entries
      (vehicle_id, occurred_on, intervention_label, mileage, cost_amount) VALUES
      ($1,'2026-01-01','Vidange',464748,464748) RETURNING id`, [vehicle.id]);
    const read = async () => (await db.query('SELECT eligible_cost,cost_issue FROM logistics_fleet_history_quality WHERE id=$1', [entry.id])).rows[0];
    expect(await read()).toMatchObject({ eligible_cost: null, cost_issue: 'Montant supérieur au plafond' });
    await db.query("UPDATE logistics_fleet_history_entries SET cost_review_decision='corrected',cost_review_amount=2100 WHERE id=$1", [entry.id]);
    expect((await read()).eligible_cost).toBe('2100.00');
    await db.query("UPDATE logistics_fleet_history_entries SET cost_review_decision='ignored' WHERE id=$1", [entry.id]);
    expect((await read()).eligible_cost).toBeNull();
  });

  it('classe les pleins selon leur date et donne priorité à l’ajout sur un doublon initial', async () => {
    const plate = `34567${actor.slice(0, 2)}`.toUpperCase();
    await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number,normalized_registration,fleet_type,registered_on) VALUES ($1,$1,'tractor','2010-01-01')`,
    [plate]);
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration) VALUES ($1,$1) RETURNING id`, [plate]);
    await db.query(`INSERT INTO logistics_fuel_tracking_entries
      (vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,source_name,source_row) VALUES
      ($1,'2026-11-01',10,'initial',200,0,40,'ok',$2,4),
      ($1,'2026-11-01',10,'addition',200,100,40,'ok',$2,5),
      ($1,'2026-11-02',11,'initial',400,0,50,'ok',$2,6),
      ($1,'2002-11-03',11,'addition',700,300,80,'ok',$2,7),
      ($1,'2029-11-04',11,'addition',900,200,60,'ok',$2,8)`, [vehicle.id, actor]);
    const { rows } = await db.query(`SELECT period,duplicate_rank,date_to_review FROM logistics_fuel_tracking_quality
      WHERE vehicle_id=$1 ORDER BY source_row`, [vehicle.id]);
    expect(rows.map(row => [row.period, Number(row.duplicate_rank), row.date_to_review])).toEqual([
      ['2026-11',2,false], ['2026-11',1,false], ['2026-11',1,false], ['2002-11',1,true], ['2029-11',1,true],
    ]);
    const months = await db.query(`SELECT period FROM logistics_fuel_tracking_quality
      WHERE vehicle_id=$1 AND NOT date_to_review GROUP BY period ORDER BY period`, [vehicle.id]);
    expect(months.rows.map(row => row.period)).toEqual(['2026-11']);
  });

  it('retombe sur la date d’acquisition des Vidanges quand le Parc n’en a pas', async () => {
    const plate = `45678${actor.slice(0, 2)}`.toUpperCase();
    await db.query(`INSERT INTO logistics_fleet_history_vehicles
      (registration_number,normalized_registration,fleet_type) VALUES ($1,$1,'tractor')`, [plate]);
    await db.query(`INSERT INTO logistics_oil_change_tracking
      (registration_number,vehicle_name,acquisition_date,current_mileage,operation_label,service_interval_km,last_service_mileage,next_service_mileage)
      VALUES ($1,'Test','2020-06-01',100,'S',10000,90,10090)`, [plate]);
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration) VALUES ($1,$1) RETURNING id`, [plate]);
    await db.query(`INSERT INTO logistics_fuel_tracking_entries
      (vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,source_name,source_row) VALUES
      ($1,'2015-01-01',1,'addition',100,50,10,'ok',$2,9),
      ($1,'2021-01-01',1,'addition',150,50,10,'ok',$2,10)`, [vehicle.id, actor]);
    const { rows } = await db.query(`SELECT occurred_on::text,date_to_review,vehicle_acquisition_date::text
      FROM logistics_fuel_tracking_quality WHERE vehicle_id=$1 ORDER BY source_row`, [vehicle.id]);
    expect(rows).toEqual([
      { occurred_on: '2015-01-01', date_to_review: true, vehicle_acquisition_date: '2020-06-01' },
      { occurred_on: '2021-01-01', date_to_review: false, vehicle_acquisition_date: '2020-06-01' },
    ]);
  });

  it('ne signale que les dates futures quand aucune date d’acquisition n’est connue', async () => {
    const plate = `56789${actor.slice(0, 2)}`.toUpperCase();
    const { rows: [vehicle] } = await db.query(`INSERT INTO logistics_fuel_tracking_vehicles
      (registration_number,normalized_registration) VALUES ($1,$1) RETURNING id`, [plate]);
    await db.query(`INSERT INTO logistics_fuel_tracking_entries
      (vehicle_id,occurred_on,month,fill_type,odometer,distance_travelled,quantity,tank_control,source_name,source_row) VALUES
      ($1,'1999-01-01',1,'addition',100,50,10,'ok',$2,11),
      ($1,'2029-01-01',1,'addition',150,50,10,'ok',$2,12)`, [vehicle.id, actor]);
    const { rows } = await db.query(`SELECT occurred_on::text,date_to_review FROM logistics_fuel_tracking_quality
      WHERE vehicle_id=$1 ORDER BY source_row`, [vehicle.id]);
    expect(rows).toEqual([
      { occurred_on: '1999-01-01', date_to_review: false },
      { occurred_on: '2029-01-01', date_to_review: true },
    ]);
  });
});
