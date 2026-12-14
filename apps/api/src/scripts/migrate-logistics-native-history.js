import pg from 'pg';
import { applyNativeHistoryPlan, readNativeHistoryPlan, summarizeNativeHistoryPlan } from '../domains/logistique/services/nativeHistory.js';

const [mode = '--dry-run', actorId, ...extra] = process.argv.slice(2);
const apply = mode === '--apply';
if (extra.length || ![ '--dry-run', '--apply' ].includes(mode)
  || (apply ? !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(actorId ?? '') : actorId !== undefined)) {
  throw new Error('Utilisation : migrate-logistics-native-history.js --dry-run | --apply <identifiant utilisateur>');
}
if (!process.env.LOGISTICS_DATABASE_URL) throw new Error('Renseignez LOGISTICS_DATABASE_URL.');
const target = new URL(process.env.LOGISTICS_DATABASE_URL);
if (apply && (target.pathname !== '/gadimat_logistique' || !['127.0.0.1','localhost','[::1]'].includes(target.hostname))) {
  throw new Error('La reprise est réservée à une base gadimat_logistique locale.');
}

async function nativeTotals(client) {
  const { rows } = await client.query(`SELECT
    (SELECT COUNT(*)::int FROM logistics_assets WHERE deleted_at IS NULL) AS actifs,
    (SELECT COUNT(*)::int FROM logistics_maintenance_interventions WHERE deleted_at IS NULL) AS interventions,
    (SELECT COALESCE(SUM(actual_cost),0) FROM logistics_maintenance_interventions WHERE deleted_at IS NULL) AS cout_maintenance,
    (SELECT COUNT(*)::int FROM logistics_maintenance_plans WHERE deleted_at IS NULL) AS plans,
    (SELECT COUNT(*)::int FROM logistics_fuel_transactions) AS pleins,
    (SELECT COALESCE(SUM(quantity),0) FROM logistics_fuel_transactions) AS litres,
    (SELECT COALESCE(SUM(total_amount),0) FROM logistics_fuel_transactions) AS cout_carburant`);
  return rows[0];
}

const client = new pg.Client({ connectionString:target.href, statement_timeout:30_000 });
await client.connect();
try {
  await client.query(apply ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const plan = await readNativeHistoryPlan(client);
  const before = await nativeTotals(client);
  const result = apply ? await applyNativeHistoryPlan(client,plan,actorId) : null;
  const after = apply ? await nativeTotals(client) : before;
  await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({
    mode:apply?'application':'simulation',
    ...summarizeNativeHistoryPlan(plan),
    ecritures:result,
    tablesNatives:{ avant:before, apres:after },
  },null,2));
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
