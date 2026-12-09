import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const sourceRoot = '/var/www/cheques-app';
const targetRoot = '/var/www/gadpro-preprod';
const require = createRequire(`${targetRoot}/app/apps/api/package.json`);
const { Client } = require('pg');
const sourceUrl = parseEnv(readFileSync(`${sourceRoot}/server/.env`, 'utf8')).DATABASE_URL;
const targetUrl = parseEnv(readFileSync(`${targetRoot}/shared/.env`, 'utf8')).CHEQUES_DATABASE_URL;
if (!sourceUrl || !targetUrl) throw new Error('Configuration PostgreSQL manquante.');

const source = new Client({ connectionString: sourceUrl });
const target = new Client({ connectionString: targetUrl });
const apply = process.argv.includes('--apply');
const archive = process.argv.includes('--archive-preprod-only');

function backupTarget(database) {
  process.umask(0o077);
  const backup = join(mkdtempSync(join(homedir(), 'gadpro-cheques-backup-')), 'preprod.dump');
  const connection = new URL(targetUrl);
  const env = {
    ...process.env,
    PGHOST: connection.hostname,
    PGPORT: connection.port || '5432',
    PGDATABASE: database,
    PGUSER: decodeURIComponent(connection.username),
    PGPASSWORD: decodeURIComponent(connection.password),
  };
  execFileSync('pg_dump', ['--no-password', '--format=custom', '--file', backup], { env, stdio: 'pipe' });
  const contents = execFileSync('pg_restore', ['--list', backup], { encoding: 'utf8' });
  if (!statSync(backup).size || !contents.includes('TABLE DATA public instances ')) {
    throw new Error('Sauvegarde inutilisable.');
  }
  console.log(JSON.stringify({ backup }));
}

try {
  if (apply && archive) throw new Error('Sélectionner un seul mode d’écriture.');
  await source.connect();
  await target.connect();
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await target.query(apply || archive ? 'BEGIN' : 'BEGIN READ ONLY');
  if (apply || archive) {
    await target.query("SET LOCAL lock_timeout = '5s'");
    await target.query('LOCK TABLE public.instances, public.partners IN SHARE ROW EXCLUSIVE MODE');
  }
  const inventory = async db => {
    const identity = (await db.query('SELECT current_database() AS db, inet_server_addr()::text AS host, inet_server_port() AS port')).rows[0];
    const summary = (await db.query(`
      SELECT count(*)::int AS total, count(payment_date)::int AS paid,
             min(date)::text AS first, max(date)::text AS last,
             max(payment_date)::text AS last_payment, sum(amount)::text AS amount
      FROM public.instances
    `)).rows[0];
    const { rows } = await db.query(`
      SELECT id, date::text AS date, facture, partner_id, partner_name, amount::text AS amount,
             payment_delay, convention, mdp, payment_date::text AS payment_date, observation,
             created_at::text AS created_at
      FROM public.instances ORDER BY id
    `);
    return { identity, summary, rows };
  };
  const [original, preprod] = await Promise.all([inventory(source), inventory(target)]);
  const key = row => JSON.stringify([row.facture.trim().toLowerCase(), row.partner_name.trim().toLowerCase()]);
  const same = (left, right) => key(left) === key(right) && left.date === right.date && left.amount === right.amount;
  const keyCounts = rows => {
    const counts = new Map();
    for (const row of rows) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
    return counts;
  };
  const compare = (left, right) => {
    const byId = new Map(right.map(row => [row.id, row]));
    const byKey = keyCounts(right);
    return {
      missingIds: left.filter(row => !byId.has(row.id)).length,
      mismatchedIds: left.filter(row => byId.has(row.id) && !same(row, byId.get(row.id))).length,
      missingKeys: left.filter(row => !byKey.has(key(row))).length,
      duplicateKeys: [...keyCounts(left).values()].filter(count => count > 1).length,
      differentPaymentDates: left.filter(row => {
        const match = byId.get(row.id);
        return match && same(row, match) && row.payment_date !== match.payment_date;
      }).length,
      newPaymentDates: left.filter(row => {
        const match = byId.get(row.id);
        return match && same(row, match) && row.payment_date && !match.payment_date;
      }).length,
      changedFields: left.filter(row => {
        const match = byId.get(row.id);
        return match && same(row, match) && ['payment_delay', 'convention', 'mdp', 'observation'].some(field => row[field] !== match[field]);
      }).length,
      remappedPartnerIds: left.filter(row => {
        const match = byId.get(row.id);
        return match && same(row, match) && row.partner_id !== match.partner_id;
      }).length,
    };
  };
  console.log(JSON.stringify({
    original: { ...original.identity, ...original.summary },
    preprod: { ...preprod.identity, ...preprod.summary },
    originalAgainstPreprod: compare(original.rows, preprod.rows),
    preprodAgainstOriginal: compare(preprod.rows, original.rows),
  }, null, 2));
  const targetIds = new Set(preprod.rows.map(row => row.id));
  const missing = original.rows.filter(row => !targetIds.has(row.id));
  const [sourcePartners, targetPartners] = await Promise.all([source, target].map(db => db.query(
    'SELECT id::text AS id, name, type, contact, phone, balance::text, convention, created_at::text FROM public.partners'
  )));
  const targetPartnersById = new Map(targetPartners.rows.map(row => [row.id, row]));
  const sourcePartnersById = new Map(sourcePartners.rows.map(row => [row.id, row]));
  const partnerConflicts = missing.filter(row => {
    if (!row.partner_id) return false;
    const before = sourcePartnersById.get(row.partner_id);
    const after = targetPartnersById.get(row.partner_id);
    return !before || !after || before.name !== after.name || before.type !== after.type;
  });
  console.log(JSON.stringify({ partnerConflicts: partnerConflicts.length, missingPaid: missing.filter(row => row.payment_date).length }));
  const supplierKey = row => JSON.stringify([row.type, row.name.trim().toLowerCase()]);
  const alternateMatches = partnerConflicts.map(row => {
    const originalPartner = sourcePartnersById.get(row.partner_id);
    return originalPartner ? targetPartners.rows.filter(candidate => supplierKey(candidate) === supplierKey(originalPartner)).length : null;
  });
  console.log(JSON.stringify({
    missingSourcePartners: alternateMatches.filter(count => count === null).length,
    missingTargetPartners: alternateMatches.filter(count => count === 0).length,
    mappedByName: alternateMatches.filter(count => count === 1).length,
    ambiguousPartners: alternateMatches.filter(count => count > 1).length,
  }));
  if (apply) {
    if (original.identity.db !== 'gadimat_db' || preprod.identity.db !== 'gadpro_cheques_copy') {
      throw new Error('Bases inattendues.');
    }
    const comparison = compare(original.rows, preprod.rows);
    if (original.rows.length !== 649 || preprod.rows.length !== 506 ||
        missing.length !== 176 || comparison.missingKeys !== missing.length || comparison.mismatchedIds ||
        comparison.newPaymentDates !== 52 || comparison.differentPaymentDates !== 52 ||
        comparison.changedFields || comparison.remappedPartnerIds || alternateMatches.some(count => count !== 0)) {
      throw new Error('Le rapprochement a changé depuis la vérification.');
    }

    backupTarget(preprod.identity.db);

    const importedPartners = new Map();
    for (const row of partnerConflicts) {
      if (importedPartners.has(row.partner_id)) continue;
      const partner = sourcePartnersById.get(row.partner_id);
      const { rows: [inserted] } = await target.query(
        `INSERT INTO public.partners (name, type, contact, phone, balance, convention, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text AS id`,
        [partner.name, partner.type, partner.contact, partner.phone, partner.balance, partner.convention, partner.created_at]
      );
      importedPartners.set(row.partner_id, inserted.id);
    }

    for (const row of missing) {
      await target.query(
        `INSERT INTO public.instances
          (id, date, facture, partner_id, partner_name, amount, payment_delay, convention, mdp, payment_date, observation, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [row.id, row.date, row.facture, importedPartners.get(row.partner_id) ?? row.partner_id,
          row.partner_name, row.amount, row.payment_delay, row.convention, row.mdp,
          row.payment_date, row.observation, row.created_at]
      );
    }
    const previouslyUnpaid = new Set(preprod.rows.filter(row => !row.payment_date).map(row => row.id));
    for (const row of original.rows) {
      if (row.payment_date && previouslyUnpaid.has(row.id)) {
        const result = await target.query(
          'UPDATE public.instances SET payment_date = $1 WHERE id = $2 AND payment_date IS NULL',
          [row.payment_date, row.id]
        );
        if (result.rowCount !== 1) throw new Error('Le règlement attendu a changé.');
      }
    }
    const verified = await inventory(target);
    const finalComparison = compare(original.rows, verified.rows);
    if (verified.rows.length !== 682 || verified.summary.paid !== 534 || finalComparison.missingIds ||
        finalComparison.mismatchedIds || finalComparison.differentPaymentDates || finalComparison.changedFields) {
      throw new Error('Contrôle de la migration en échec.');
    }
    await target.query(`
      SELECT setval(pg_get_serial_sequence('public.instances', 'id'),
        GREATEST((SELECT max(id) FROM public.instances),
          COALESCE(pg_sequence_last_value(pg_get_serial_sequence('public.instances', 'id')), 0)))
    `);
    await target.query('COMMIT');
    console.log(JSON.stringify({ committed: true, inserted: missing.length, updated: 52, partners: importedPartners.size, ...verified.summary }));
  }
  if (archive) {
    const originalIds = new Set(original.rows.map(row => row.id));
    const extras = preprod.rows.filter(row => !originalIds.has(row.id));
    const sourceKeys = keyCounts(original.rows);
    const comparison = compare(original.rows, preprod.rows);
    if (original.identity.db !== 'gadimat_db' || preprod.identity.db !== 'gadpro_cheques_copy' ||
        original.summary.total !== 649 || original.summary.paid !== 531 || preprod.summary.total !== 682 ||
        extras.length !== 33 || extras.filter(row => row.payment_date).length !== 3 ||
        extras.some(row => sourceKeys.has(key(row))) || comparison.missingIds ||
        comparison.mismatchedIds || comparison.differentPaymentDates || comparison.changedFields) {
      throw new Error('Les écarts ont changé depuis la confirmation.');
    }
    const { rows: [dependencies] } = await target.query(`
      SELECT
        EXISTS (SELECT 1 FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.instances'::regclass) AS referenced,
        EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.instances'::regclass
                AND NOT tgisinternal AND tgenabled <> 'D' AND (tgtype & 8) <> 0) AS delete_trigger
    `);
    if (dependencies.referenced || dependencies.delete_trigger) {
      throw new Error('Des dépendances doivent être examinées avant l’archivage.');
    }

    backupTarget(preprod.identity.db);
    const ids = extras.map(row => row.id);
    await target.query(`
      CREATE TABLE public.instances_archive_preprod_20261209 AS
      SELECT instances.*, CURRENT_TIMESTAMP AS archived_at
      FROM public.instances WITH NO DATA
    `);
    await target.query('ALTER TABLE public.instances_archive_preprod_20261209 ADD PRIMARY KEY (id)');
    await target.query(`
      INSERT INTO public.instances_archive_preprod_20261209
      SELECT instances.*, CURRENT_TIMESTAMP
      FROM public.instances WHERE id = ANY($1::int[])
    `, [ids]);
    const { rows: [saved] } = await target.query(
      'SELECT count(*)::int AS count FROM public.instances_archive_preprod_20261209'
    );
    if (saved.count !== ids.length) throw new Error('Archive incomplète.');
    const removed = await target.query('DELETE FROM public.instances WHERE id = ANY($1::int[])', [ids]);
    const verified = await inventory(target);
    const finalComparison = compare(original.rows, verified.rows);
    if (removed.rowCount !== ids.length || verified.summary.total !== original.summary.total ||
        verified.summary.paid !== original.summary.paid || verified.summary.amount !== original.summary.amount ||
        finalComparison.missingIds || finalComparison.mismatchedIds || finalComparison.differentPaymentDates ||
        finalComparison.changedFields) {
      throw new Error('Contrôle de l’alignement en échec.');
    }
    await target.query('COMMIT');
    console.log(JSON.stringify({ committed: true, archived: ids.length, ...verified.summary }));
  }
} catch (error) {
  console.error(error.code || error.message);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([source.end(), target.end()]);
}
