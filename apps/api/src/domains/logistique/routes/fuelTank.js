import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { logisticsPool, logisticsQuery } from '../../../db.js';
import { requireLogisticsPermission } from '../middleware/authorization.js';
import { validateBody, validateQuery } from '../schemas/validation.js';
import { sendDatabaseError, writeAudit } from '../services/audit.js';
import { parseFuelTankWorkbook } from '../services/fuelTank.js';
import { loadRegistrationAliases, normalizeImportRegistration, recordImportReview } from '../services/importQuality.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const list = z.object({ month: z.union([period, z.literal('undated')]).optional() });
const quantity = z.number().finite().min(0).max(99999999);
const shortText = z.string().trim().max(220).nullable();
const version = z.object({ version: z.coerce.number().int().positive() });
const entry = z.object({
  kind: z.enum(['delivery', 'dispense', 'station']),
  day: z.string().date(), liters: quantity.positive(), pump: quantity.nullable(),
  beneficiary: shortText, vehicle: shortText, registration: shortText,
  km_start: quantity.nullable(), km_end: quantity.nullable(), unit_price: quantity.max(9999999).nullable(),
  note: z.string().trim().max(2000).nullable(),
});

router.param('id', (_req, res, next, id) => z.string().uuid().safeParse(id).success ? next() : res.status(400).json({ error: 'Identifiant invalide.' }));

router.get('/', requireLogisticsPermission('fuel.read'), validateQuery(list), async (req, res, next) => {
  try {
    const [periods, imported] = await Promise.all([
      logisticsQuery(`SELECT DISTINCT to_char(day, 'YYYY-MM') AS month FROM logistics_fuel_tank_entries ORDER BY month DESC NULLS LAST`),
      logisticsQuery('SELECT filename, imported_at FROM logistics_fuel_tank_import'),
    ]);
    const months = periods.rows.map(row => row.month ?? 'undated');
    const month = req.validatedQuery.month ?? months[0] ?? null;
    const { rows } = await logisticsQuery(`WITH journal AS (
      SELECT *, sum(CASE kind WHEN 'delivery' THEN liters WHEN 'dispense' THEN -liters ELSE 0 END + adjustment)
        OVER tank_order AS running_balance, row_number() OVER tank_order AS tank_sequence
      FROM logistics_fuel_tank_entries WHERE kind <> 'station'
      WINDOW tank_order AS (ORDER BY (source_row IS NULL), source_row, day, created_at, id)
    ), combined AS (
      SELECT * FROM journal UNION ALL SELECT *, NULL::numeric, NULL::bigint FROM logistics_fuel_tank_entries WHERE kind = 'station'
    ) SELECT *, day::text AS day FROM combined
      WHERE CASE WHEN $1 = 'undated' THEN day IS NULL ELSE to_char(day, 'YYYY-MM') = $1 END
      ORDER BY combined.day DESC NULLS LAST, tank_sequence DESC NULLS LAST, source_row DESC, created_at DESC, id`, [month]);
    const closing = rows.reduce((latest, row) => Number(row.tank_sequence) > Number(latest?.tank_sequence ?? 0) ? row : latest, null);
    res.json({ month, months, entries: rows, closingBalance: closing?.running_balance ?? null, imported: imported.rows[0] ?? null });
  } catch (error) { next(error); }
});

router.post('/import', requireLogisticsPermission('fuel.create'), (req, res, next) => {
  upload(req, res, error => error ? res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: 'Fichier Excel invalide ou supérieur à 5 Mo.' }) : next());
}, async (req, res) => {
  if (!req.file?.originalname.toLowerCase().endsWith('.xlsx') || req.file.buffer.subarray(0, 2).toString() !== 'PK') {
    return res.status(400).json({ error: 'Sélectionnez un fichier XLSX.' });
  }
  let rows;
  try { rows = parseFuelTankWorkbook(req.file.buffer); }
  catch { return res.status(422).json({ error: 'Classeur cuve illisible ou structure non reconnue.' }); }
  await transaction(req, res, async client => {
    const imported = await client.query('INSERT INTO logistics_fuel_tank_import(filename) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [req.file.originalname]);
    if (!imported.rowCount) return { status: 409, body: { error: 'Le classeur initial a déjà été importé.' } };
    const aliases = await loadRegistrationAliases(client);
    const references = await client.query(`SELECT registration_number FROM logistics_fleet_history_vehicles
      UNION SELECT registration_number FROM logistics_assets WHERE deleted_at IS NULL`);
    const known = new Set(references.rows.map(row => normalizeImportRegistration(row.registration_number, aliases).registration).filter(Boolean));
    for (const row of rows) {
      if (!row.registration || !['dispense','station'].includes(row.kind)) continue;
      const { registration, trailer } = normalizeImportRegistration(row.registration, aliases);
      if (known.has(registration)) {
        row.registration = trailer ? `${registration} // ${trailer}` : registration;
      } else if (/\d{4,5}[\s-]*[a-z]/i.test(row.registration)) {
        await recordImportReview(client, req, {
          domain: 'cuve', sourceName: req.file.originalname, sourceSheet: row.source_sheet,
          sourceRow: row.source_row, rule: 'Immatriculation inconnue ou ambiguë',
          data: { registrationNumber: row.registration, day: row.day, liters: row.liters, trailer },
        });
      }
    }
    await client.query(`INSERT INTO logistics_fuel_tank_entries
      (kind, day, liters, pump, beneficiary, vehicle, registration, km_start, km_end, unit_price, source_amount, source_balance, adjustment, note, source_sheet, source_row)
      SELECT kind, day, liters, pump, beneficiary, vehicle, registration, km_start, km_end, unit_price, source_amount, source_balance, coalesce(adjustment,0), note, source_sheet, source_row
      FROM jsonb_populate_recordset(NULL::logistics_fuel_tank_entries, $1::jsonb)`, [JSON.stringify(rows)]);
    await writeAudit(client, req, 'fuel_tank.imported', 'fuel_tank', null, null, { entries: rows.length });
    return { status: 201, body: { count: rows.length } };
  });
});

const fields = Object.keys(entry.shape);
router.post('/', requireLogisticsPermission('fuel.create'), validateBody(entry), (req, res) => transaction(req, res, async client => {
  const { rows: [saved] } = await client.query(`INSERT INTO logistics_fuel_tank_entries (${fields.join(',')}) VALUES (${fields.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, fields.map(key => req.validated[key]));
  await writeAudit(client, req, 'fuel_tank.created', 'fuel_tank_entry', saved.id, null, saved);
  return { status: 201, body: saved };
}));

router.patch('/:id', requireLogisticsPermission('fuel.review'), validateBody(entry.extend({ day: entry.shape.day.nullable(), version: version.shape.version })), (req, res) => mutate(req, res, false));
router.delete('/:id', requireLogisticsPermission('fuel.review'), validateQuery(version), (req, res) => mutate(req, res, true));

function mutate(req, res, remove) {
  return transaction(req, res, async client => {
    const { rows: [before] } = await client.query('SELECT * FROM logistics_fuel_tank_entries WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!before) return { status: 404, body: { error: 'Mouvement introuvable.' } };
    if (before.kind === 'reading') return { status: 409, body: { error: 'Ce relevé provient du rapprochement Excel.' } };
    if (before.version !== (remove ? req.validatedQuery.version : req.validated.version)) return { status: 409, body: { error: 'Le mouvement a été modifié. Actualisez la page.' } };
    if (remove) {
      await client.query('DELETE FROM logistics_fuel_tank_entries WHERE id=$1', [before.id]);
      await writeAudit(client, req, 'fuel_tank.deleted', 'fuel_tank_entry', before.id, before);
      return { status: 204 };
    }
    if ((before.kind === 'station') !== (req.validated.kind === 'station') && before.source_sheet) {
      return { status: 409, body: { error: 'La source d’un mouvement importé ne peut pas être modifiée.' } };
    }
    const { rows: [saved] } = await client.query(`UPDATE logistics_fuel_tank_entries SET ${fields.map((key, i) => `${key}=$${i + 2}`).join(',')}, version=version+1 WHERE id=$1 RETURNING *`, [before.id, ...fields.map(key => req.validated[key])]);
    await writeAudit(client, req, 'fuel_tank.updated', 'fuel_tank_entry', before.id, before, saved);
    return { status: 200, body: saved };
  });
}

async function transaction(req, res, run) {
  let client;
  try {
    client = await logisticsPool.connect();
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    if (result.status === 204) return res.status(204).end();
    return res.status(result.status).json(result.body);
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => {});
    return sendDatabaseError(res, error);
  } finally { client?.release(); }
}

export default router;
