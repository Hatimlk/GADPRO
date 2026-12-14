import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { applyStockHistoryPlan, approveStockReferences, loadStockHistoryPlan } from '../src/domains/logistique/services/nativeStockHistory.js';

const url = process.env.LOGISTICS_PHASE1_TEST_DATABASE_URL;
describe.skipIf(!url)('revue de la reprise du stock G5 sur PostgreSQL', () => {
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

  it('propose la référence en attente puis crée la pièce une fois l’unité confirmée', async () => {
    await db.query(`INSERT INTO logistics_inventory_tracking_items
      (reference,normalized_reference,name,opening_quantity,inventory_quantity,source_name)
      VALUES ('REV-TEST','revtest','Article de revue',100,100,'g5-2025-de-suivi-stock.xlsx')`);

    const pending = await loadStockHistoryPlan(db, null);
    const row = pending.find(entry => entry.item.reference === 'REV-TEST');
    expect(row).toMatchObject({ problem: null, balance: 100 });

    const approved = approveStockReferences([{ reference: 'REV-TEST', unit: 'piece' }]);
    const plan = await loadStockHistoryPlan(db, approved);
    const totals = await applyStockHistoryPlan(db, { identity: { id: actor } }, plan);
    expect(totals).toEqual({ articles: 1, mouvements: 1, inventaires: 1 });

    const replay = await applyStockHistoryPlan(db, { identity: { id: actor } }, await loadStockHistoryPlan(db, approved));
    expect(replay).toEqual({ articles: 0, mouvements: 0, inventaires: 0 });

    const stillPending = (await loadStockHistoryPlan(db, null)).find(entry => entry.item.reference === 'REV-TEST');
    expect(stillPending.problem).toBe('Déjà repris');
  });
});
