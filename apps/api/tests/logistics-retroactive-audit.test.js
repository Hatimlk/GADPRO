import { describe, expect, it } from 'vitest';
import pg from 'pg';

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('Migration 027 — journal d’audit rétroactif', () => {
  it('enregistre une fois les trois opérations déjà effectuées via les vues de revue', async () => {
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    try {
      const { rows } = await db.query(`SELECT action, entity_type, actor_user_id, details FROM logistics_audit_logs
        WHERE action IN ('fleet_history.cost_threshold_review_backfilled',
          'fuel_tracking.date_and_consumption_review_backfilled',
          'inventory_tracking.stock_variance_backfilled')
        ORDER BY action`);
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(row.actor_user_id).toBeNull();
        expect(row.details).toBeTruthy();
      }
      expect(rows.map(row => row.entity_type)).toEqual([
        'fleet_history_entry', 'fuel_tracking_entry', 'inventory_tracking_item',
      ]);
    } finally {
      await db.end();
    }
  });
});
