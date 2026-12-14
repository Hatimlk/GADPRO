import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import XLSX from 'xlsx';
import { parseInterventionCost } from '../domains/logistique/services/importQuality.js';

const args = process.argv.slice(2);
const workbookFlag = args.indexOf('--stock-workbook');
const stockWorkbook = workbookFlag === -1 ? null : args[workbookFlag + 1];
if (workbookFlag !== -1 && !stockWorkbook) throw new Error('Indiquez le chemin du classeur après --stock-workbook.');
const flags = args.filter((_, index) => workbookFlag < 0 || (index !== workbookFlag && index !== workbookFlag + 1));
if (flags.some(flag => !['--dry-run', '--apply'].includes(flag)) || flags.length > 1) {
  throw new Error('Utilisation : review-logistics-phase1.js [--dry-run | --apply] [--stock-workbook <chemin>]');
}
const apply = flags.includes('--apply');
if (!process.env.LOGISTICS_DATABASE_URL) throw new Error('Renseignez LOGISTICS_DATABASE_URL pour la base Logistique à vérifier.');
const url = new URL(process.env.LOGISTICS_DATABASE_URL);
if (apply && (url.pathname !== '/gadimat_logistique' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) {
  throw new Error('Application réservée à la base Logistique locale.');
}

const client = new pg.Client({ connectionString: url.toString(), statement_timeout: 30_000 });
await client.connect();
try {
  await client.query(apply ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const costs = (await client.query(`SELECT id,source_name,source_sheet,source_row,cost_note,cost_amount,eligible_cost
    FROM logistics_fleet_history_quality WHERE origin='import' AND cost_note IS NOT NULL
      AND cost_import_issue IS NULL AND cost_review_decision IS NULL ORDER BY source_name,source_sheet,source_row`)).rows;
  const parsedCosts = costs.map(row => ({ ...row, ...parseInterventionCost(row.cost_note) }));
  const recoverable = (await client.query(`SELECT DISTINCT ON (audit.entity_id) audit.entity_id,audit.before_data
    FROM logistics_audit_logs audit
    JOIN logistics_inventory_tracking_items item ON item.id=(audit.before_data->>'item_id')::uuid
    WHERE audit.action='inventory_tracking.duplicate_removed'
      AND lower(audit.before_data->>'source_name')='g5-2025-de-suivi-stock.xlsx'
      AND audit.before_data->>'movement_type'='exit'
      AND ((audit.before_data->>'source_row'='418' AND item.normalized_reference='blcl' AND (audit.before_data->>'quantity')::numeric=35)
        OR (audit.before_data->>'source_row'='933' AND item.normalized_reference='brh15w40' AND (audit.before_data->>'quantity')::numeric=5))
      AND NOT EXISTS (SELECT 1 FROM logistics_inventory_tracking_movements m
        WHERE m.id=audit.entity_id OR (m.source_name=audit.before_data->>'source_name'
          AND m.source_row=(audit.before_data->>'source_row')::integer AND m.movement_type='exit'))
    ORDER BY audit.entity_id,audit.created_at DESC`)).rows;
  if (stockWorkbook) {
    if (basename(stockWorkbook).toLowerCase() !== 'g5-2025-de-suivi-stock.xlsx') throw new Error('Classeur G5 d’origine attendu.');
    const sheet = XLSX.readFile(stockWorkbook).Sheets['Journal entrées et sorties'];
    if (!sheet) throw new Error('Feuille « Journal entrées et sorties » introuvable.');
    for (const [original, missing, reference, quantity] of [[417,418,'blcl',35],[932,933,'brh15w40',5]]) {
      if (recoverable.some(row => Number(row.before_data.source_row) === missing)) continue;
      if (String(sheet[`C${missing}`]?.v).toLowerCase().replace(/[^a-z0-9]/g,'') !== reference
        || Number(sheet[`E${missing}`]?.v) !== quantity
        || !['B','C','D','E','F','H','I','J'].every(col => sheet[`${col}${original}`]?.v === sheet[`${col}${missing}`]?.v)) {
        throw new Error(`Ligne ${missing} du classeur G5 différente de la copie auditée.`);
      }
      const existing = await client.query(`SELECT to_jsonb(m) AS movement FROM logistics_inventory_tracking_movements m
        JOIN logistics_inventory_tracking_items i ON i.id=m.item_id
        WHERE lower(m.source_name)='g5-2025-de-suivi-stock.xlsx' AND m.origin='import' AND m.version=1
          AND m.movement_type='exit' AND m.source_row=$1 AND i.normalized_reference=$3 AND m.quantity=$4
          AND NOT EXISTS (SELECT 1 FROM logistics_inventory_tracking_movements d
            WHERE d.source_name=m.source_name AND d.source_row=$2 AND d.movement_type='exit')`,
      [original,missing,reference,quantity]);
      for (const row of existing.rows) recoverable.push({ before_data:{ ...row.movement, id:randomUUID(), source_row:missing } });
    }
  }
  const fleet = await client.query(`SELECT SUM(cost_amount) AS total_avant,SUM(eligible_cost) AS total_retenu,
      COUNT(*) FILTER(WHERE cost_issue IS NOT NULL AND cost_review_decision IS NULL) AS a_revoir
      FROM logistics_fleet_history_quality`);
  const stock = await client.query(`WITH balances AS (
      SELECT i.inventory_quantity, i.declared_quantity,
        i.opening_quantity+COALESCE(SUM(CASE m.movement_type WHEN 'entry' THEN m.quantity ELSE -m.quantity END),0) AS calculated
      FROM logistics_inventory_tracking_items i LEFT JOIN logistics_inventory_tracking_movements m ON m.item_id=i.id GROUP BY i.id
    ) SELECT COUNT(*) FILTER(WHERE abs(calculated-inventory_quantity)>0.0001) AS ecarts_physiques,
      COUNT(*) FILTER(WHERE abs(calculated-declared_quantity)>0.0001) AS ecarts_fichier FROM balances`);
  const fuel = await client.query(`SELECT period, COUNT(*) AS lignes,COUNT(*) FILTER(WHERE date_to_review) AS dates_a_revoir,
      COUNT(*) FILTER(WHERE duplicate_rank>1) AS doublons,
      100*SUM(quantity) FILTER (WHERE duplicate_rank=1 AND NOT date_to_review AND fill_type<>'initial' AND distance_travelled>0)
        /NULLIF(SUM(distance_travelled) FILTER (WHERE duplicate_rank=1 AND NOT date_to_review AND fill_type<>'initial' AND distance_travelled>0),0) AS litres_100_km
      FROM logistics_fuel_tracking_quality GROUP BY period ORDER BY period`);
  const review = await client.query('SELECT domain,source_name,source_sheet,source_row,rule FROM logistics_import_review_rows ORDER BY 1,2,3,4');
  const costIssues = await client.query(`SELECT v.registration_number,e.source_name,e.source_sheet,e.source_row,
    e.cost_amount,e.cost_note,e.cost_issue,e.cost_review_decision
    FROM logistics_fleet_history_quality e JOIN logistics_fleet_history_vehicles v ON v.id=e.vehicle_id
    WHERE e.cost_issue IS NOT NULL ORDER BY e.source_name,e.source_sheet,e.source_row`);
  const fuelIssues = await client.query(`SELECT v.registration_number,e.source_name,e.source_row,
    e.occurred_on::text,e.quantity,e.odometer,e.date_to_review,e.duplicate_rank
    FROM logistics_fuel_tracking_quality e JOIN logistics_fuel_tracking_vehicles v ON v.id=e.vehicle_id
    WHERE e.date_to_review OR e.duplicate_rank>1 ORDER BY e.source_name,e.source_row`);
  if (apply) {
    for (const row of parsedCosts) {
      const updated = (await client.query(`UPDATE logistics_fleet_history_entries SET cost_amount=$2,
        cost_import_issue=$3,updated_at=NOW(),version=version+1 WHERE id=$1 RETURNING id,cost_amount,cost_import_issue`,
      [row.id, row.amount, row.reason ?? ''])).rows[0];
      await client.query(`INSERT INTO logistics_audit_logs(action,entity_type,entity_id,before_data,after_data)
        VALUES ('fleet_history.cost_reclassified','fleet_history_entry',$1,$2,$3)`, [row.id, row, updated]);
    }
    for (const row of recoverable) {
      const inserted = await client.query(`INSERT INTO logistics_inventory_tracking_movements
        SELECT restored.* FROM jsonb_populate_record(NULL::logistics_inventory_tracking_movements,$1) restored
        ON CONFLICT DO NOTHING RETURNING *`, [row.before_data]);
      if (inserted.rowCount) await client.query(`INSERT INTO logistics_audit_logs(action,entity_type,entity_id,after_data)
        VALUES ('inventory_tracking.movement_restored','inventory_tracking_movement',$1,$2)`, [inserted.rows[0].id, inserted.rows[0]]);
    }
  }
  await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ mode: apply ? 'application' : 'simulation', parc: fleet.rows[0],
    stock: stock.rows[0], carburant: fuel.rows, revue: review.rows, coutsAReclasser: parsedCosts,
    anomaliesCouts: costIssues.rows, anomaliesCarburant: fuelIssues.rows,
    sortiesARestaurer: recoverable.map(({ before_data: row }) => ({ source: row.source_name, ligne: row.source_row, quantite: row.quantity })) }, null, 2));
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
