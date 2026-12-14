import { createHash } from 'node:crypto';
import { loadRegistrationAliases, normalizeImportRegistration } from './importQuality.js';

export function historyReference(domain, id) {
  return `${domain}-${createHash('sha256').update(id).digest('hex').slice(0, 30)}`;
}

export function planNativeHistory({ assets, fleet, interventions, oil, fuel = [], aliases, dateLimit }) {
  const assetsByPlate = new Map();
  for (const asset of assets) {
    const { registration } = normalizeImportRegistration(asset.registration_number, aliases);
    if (!registration) continue;
    const candidates = assetsByPlate.get(registration) ?? [];
    candidates.push(asset.id);
    assetsByPlate.set(registration, candidates);
  }
  const identify = (registrationNumber) => {
    const plate = normalizeImportRegistration(registrationNumber, aliases).registration;
    const candidates = assetsByPlate.get(plate) ?? [];
    if (!plate || candidates.length > 1) return { issue: 'Immatriculation ambiguë ou invalide' };
    if (!candidates.length) return { issue: 'Actif natif à créer ou à rattacher' };
    return { assetId: candidates[0] };
  };

  const oilByAsset = new Map();
  for (const row of oil) {
    const { assetId } = identify(row.registration_number);
    if (!assetId) continue;
    const candidates = oilByAsset.get(assetId) ?? [];
    candidates.push(row);
    oilByAsset.set(assetId, candidates);
  }
  return {
    fleet: fleet.map(row => ({ ...row, ...identify(row.registration_number) })),
    interventions: interventions.map(row => {
      const match = identify(row.registration_number);
      const issue = match.issue ?? (!row.day || row.day > dateLimit ? 'Date d’intervention à revoir'
        : row.cost_issue && !row.cost_review_decision ? 'Coût à valider' : null);
      const oilChange = /\b(?:vidange|vidn?[ae]nge)\b/i.test(row.intervention_label);
      return { ...row, ...match, issue, oilChange, reference: historyReference('HIST', row.id) };
    }),
    oil: oil.map(row => {
      const match = identify(row.registration_number);
      const interval = Number(row.service_interval_km);
      const previous = Number(row.last_service_mileage);
      const next = Number(row.next_service_mileage);
      const candidates = oilByAsset.get(match.assetId) ?? [];
      const issue = match.issue ?? (candidates.length > 1 ? 'Plusieurs suivis de vidange pour le même actif'
        : !row.last_service_date || row.last_service_date > dateLimit
        ? 'Date de dernière vidange à revoir'
        : interval <= 0 || Math.abs(previous + interval - next) > 0.1
          ? 'Intervalle de vidange incohérent' : null);
      return { ...row, ...match, issue, code: historyReference('VID', row.id) };
    }),
    fuel: fuel.map(row => {
      const match = identify(row.registration_number);
      const issue = match.issue ?? (!row.day || row.day > dateLimit ? 'Date de distribution à revoir'
        : row.odometer === null || row.odometer === undefined ? 'Compteur manquant'
        : !(Number(row.unit_price) > 0) ? 'Prix unitaire manquant' : null);
      return { ...row, ...match, issue };
    }),
  };
}

export function summarizeNativeHistoryPlan(plan) {
  const summarize = rows => rows.reduce((result, row) => {
    result.total++;
    if (row.issue) result.aRevoir[row.issue] = (result.aRevoir[row.issue] ?? 0) + 1;
    else result.eligibles++;
    return result;
  }, { total: 0, eligibles: 0, aRevoir: {} });
  return {
    parc: summarize(plan.fleet),
    interventions: summarize(plan.interventions),
    vidanges: summarize(plan.oil),
    carburant: summarize(plan.fuel),
    anomalies: [...plan.fleet, ...plan.interventions, ...plan.oil, ...plan.fuel].filter(row => row.issue).map(row => ({
      id: row.id, matricule: row.registration_number, fichier: row.source_name,
      onglet: row.source_sheet, ligne: row.source_row, motif: row.issue,
    })),
  };
}

export async function readNativeHistoryPlan(client) {
  const aliases = await loadRegistrationAliases(client);
  const { rows: assets } = await client.query('SELECT id, registration_number FROM logistics_assets WHERE deleted_at IS NULL');
  const { rows: fleet } = await client.query('SELECT id, registration_number, source_sheet FROM logistics_fleet_history_vehicles ORDER BY registration_number');
  const { rows: interventions } = await client.query(`SELECT e.id,e.occurred_on::text AS day,e.intervention_label,
    e.eligible_cost,e.cost_issue,e.cost_review_decision,e.mileage,e.source_name,e.source_sheet,e.source_row,
    e.observation,v.registration_number FROM logistics_fleet_history_quality e
    JOIN logistics_fleet_history_vehicles v ON v.id=e.vehicle_id ORDER BY e.occurred_on,e.id`);
  const { rows: oil } = await client.query(`SELECT id,registration_number,operation_label,service_interval_km,
    last_service_mileage,next_service_mileage,last_service_date::text,alert_threshold_km
    FROM logistics_oil_change_tracking ORDER BY registration_number`);
  const { rows: fuel } = await client.query(`SELECT id,registration AS registration_number,kind,day::text,
    CASE WHEN kind='station' THEN km_start ELSE km_end END AS odometer,liters,unit_price,source_sheet,source_row
    FROM logistics_fuel_tank_entries WHERE kind IN ('dispense','station') AND liters>0 ORDER BY day,id`);
  const { rows: [calendar] } = await client.query("SELECT (NOW() AT TIME ZONE 'Africa/Casablanca')::date::text AS today");
  return planNativeHistory({ assets, fleet, interventions, oil, fuel, aliases, dateLimit: calendar.today });
}

async function logCreation(client, actorId, entity, id, sourceId) {
  await client.query(`INSERT INTO logistics_audit_logs(actor_user_id,action,entity_type,entity_id,details)
    VALUES ($1,'native_history.imported',$2,$3,jsonb_build_object('sourceId',$4::text))`,
  [actorId, entity, id, sourceId]);
}

export async function applyNativeHistoryPlan(client, plan, actorId) {
  const counts = { interventionsCreated: 0, plansCreated: 0, fuelCreated: 0 };
  for (const row of plan.interventions.filter(row => !row.issue)) {
    const { rows: [record] } = await client.query(`INSERT INTO logistics_maintenance_interventions
      (reference,asset_id,maintenance_kind,category,issue_description,requester_user_id,reported_at,
       actual_end_at,mileage,actual_cost,status,completion_notes,origin,created_by,updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7::date::timestamp AT TIME ZONE 'Africa/Casablanca',
        $7::date::timestamp AT TIME ZONE 'Africa/Casablanca',$8,$9,'closed',$10,'import',$6,$6)
      ON CONFLICT (reference) DO NOTHING RETURNING id,reported_at`,
    [row.reference,row.assetId,row.oilChange?'preventive':'corrective',row.oilChange?'oil_change':'other',
      row.intervention_label,actorId,row.day,row.mileage,row.eligible_cost,row.observation]);
    if (!record) continue;
    await client.query(`INSERT INTO logistics_intervention_status_history
      (intervention_id,to_status,changed_by,changed_at,reason)
      VALUES ($1,'closed',$2,$3,'Reprise de l’historique parc')`, [record.id,actorId,record.reported_at]);
    await logCreation(client, actorId, 'intervention', record.id, row.id);
    counts.interventionsCreated++;
  }
  for (const row of plan.oil.filter(row => !row.issue)) {
    const { rows: [record] } = await client.query(`INSERT INTO logistics_maintenance_plans
      (code,operation_name,created_by,updated_by) VALUES ($1,$2,$3,$3)
      ON CONFLICT (code) DO NOTHING RETURNING id`, [row.code,row.operation_label,actorId]);
    if (!record) continue;
    await client.query(`INSERT INTO logistics_maintenance_plan_triggers
      (plan_id,trigger_type,interval_value,interval_unit,warning_threshold,created_by)
      VALUES ($1,'mileage',$2,'km',$3,$4)`, [record.id,row.service_interval_km,row.alert_threshold_km,actorId]);
    await client.query(`INSERT INTO logistics_maintenance_plan_assets
      (plan_id,asset_id,activated_at,last_completed_at,last_completed_mileage,next_due_mileage,created_by,updated_by)
      VALUES ($1,$2,$3::date,$3::date::timestamp AT TIME ZONE 'Africa/Casablanca',$4,$5,$6,$6)`,
    [record.id,row.assetId,row.last_service_date,row.last_service_mileage,row.next_service_mileage,actorId]);
    await logCreation(client, actorId, 'maintenance_plan', record.id, row.id);
    counts.plansCreated++;
  }
  const stations = new Map();
  for (const row of plan.fuel.filter(row => !row.issue)) {
    const stationCode = row.kind === 'station' ? 'TOTAL-AZROU' : 'CUVE-G5';
    if (!stations.has(stationCode)) {
      const station = await client.query(`INSERT INTO logistics_fuel_stations(code,name,created_by)
        VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING RETURNING id`,
      [stationCode,row.kind === 'station' ? 'Station Total Azrou' : 'Cuve G5',actorId]);
      const id = station.rows[0]?.id ?? (await client.query('SELECT id FROM logistics_fuel_stations WHERE code=$1',[stationCode])).rows[0].id;
      stations.set(stationCode,id);
      if (station.rowCount) await logCreation(client,actorId,'fuel_station',id,row.id);
    }
    const fingerprint = createHash('sha256').update(`distribution:${row.id}`).digest('hex');
    const { rows: [record] } = await client.query(`INSERT INTO logistics_fuel_transactions
      (asset_id,station_id,occurred_at,fuel_type,quantity,unit_price,total_amount,meter_type,meter_reading,
       review_status,fingerprint,created_by)
      SELECT $1::uuid,$2::uuid,$3::date::timestamp AT TIME ZONE 'Africa/Casablanca','diesel',$4::numeric,
        ROUND($5::numeric,4),ROUND($4::numeric*$5::numeric,2),'odometer',$6::numeric,'pending',$7,$8
      WHERE NOT EXISTS (
        SELECT 1 FROM logistics_fuel_transactions f WHERE f.asset_id=$1 AND f.station_id IS NOT DISTINCT FROM $2::uuid
          AND (f.occurred_at AT TIME ZONE 'Africa/Casablanca')::date=$3::date
          AND f.quantity=$4::numeric AND f.meter_reading=$6::numeric
      ) ON CONFLICT (fingerprint) DO NOTHING RETURNING id`,
    [row.assetId,stations.get(stationCode),row.day,row.liters,row.unit_price,row.odometer,fingerprint,actorId]);
    if (!record) continue;
    await logCreation(client, actorId, 'fuel_transaction', record.id, row.id);
    counts.fuelCreated++;
  }
  return counts;
}
