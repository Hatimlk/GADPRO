export const defaultInterventionCostLimit = 100_000;

export function parseInterventionCost(value) {
  const raw = String(value ?? '').trim();
  if (!raw || /^(non cotis[eé]|non chang[eé])$/iu.test(raw)) {
    return { amount: null, reason: null };
  }
  const number = '(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?';
  const term = `${number}(?:\\s*DH)?`;
  const match = raw.match(new RegExp(`^(${term}(?:\\s*\\+\\s*${term})*)(?:\\s+chez\\s+[^\\d+*/=-]+)?$`, 'iu'));
  if (!match) return { amount: null, reason: 'Montant ambigu' };
  const cents = match[1].split('+').reduce((total, part) => {
    const parsed = Number(part.replace(/\s|dh/giu, '').replace(',', '.'));
    return total + Math.round(parsed * 100);
  }, 0);
  return Number.isSafeInteger(cents)
    ? { amount: cents / 100, reason: null }
    : { amount: null, reason: 'Montant hors plage' };
}

export function normalizeImportRegistration(value, aliases = {}) {
  const [vehicle, trailer] = String(value ?? '').trim().toUpperCase().split(/\s*\/\/\s*/, 2);
  const rawPlate = vehicle.match(/(?:^|\s)(\d{1,5})[\s-]*([A-Z](?:\d(?=[\s-]))?)[\s-]*(\d{1,2})$/);
  const compact = vehicle.replace(/[\s-]/g, '');
  const plate = rawPlate ? `${rawPlate[1].padStart(5, '0')}-${rawPlate[2]}-${rawPlate[3].padStart(2, '0')}` : null;
  const candidate = aliases[plate] ?? aliases[compact] ?? plate;
  const registration = /^\d{5}-[A-Z]-\d{2}$/.test(candidate ?? '') ? candidate : null;
  return {
    registration: /^55989-A-(33|34)$/.test(registration ?? '') && !aliases[plate] ? null : registration,
    trailer: trailer || null,
  };
}

export async function loadRegistrationAliases(client) {
  const { rows } = await client.query('SELECT alias,registration FROM logistics_registration_aliases');
  return Object.assign(Object.create(null), Object.fromEntries(rows.map(row => [row.alias, row.registration])));
}

export async function recordImportReview(client, req, { domain, sourceName, sourceSheet, sourceRow, rule, data }) {
  await client.query(`INSERT INTO logistics_import_review_rows
    (domain,source_name,source_sheet,source_row,rule,source_data,recorded_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
  [domain, sourceName, sourceSheet, sourceRow, rule, data, req.identity.id]);
}

export function reconcileFuel(monthly, distribution, aliases) {
  const byKey = new Map();
  const key = (row, registration) => JSON.stringify([registration, row.day, Number(row.liters)]);
  for (const row of distribution) {
    const { registration } = normalizeImportRegistration(row.registration, aliases);
    if (!registration) continue;
    const fingerprint = key(row, registration);
    const candidates = byKey.get(fingerprint) ?? [];
    candidates.push(row);
    byKey.set(fingerprint, candidates);
  }
  const matched = new Set();
  const candidatesByMonthly = monthly.map(row => {
    const { registration } = normalizeImportRegistration(row.registration, aliases);
    return registration ? (byKey.get(key(row, registration)) ?? []).filter(candidate =>
      candidate.odometer == null || Number(candidate.odometer) === Number(row.odometer)) : [];
  });
  const candidateCounts = new Map();
  for (const candidates of candidatesByMonthly) {
    for (const candidate of candidates) candidateCounts.set(candidate.id, (candidateCounts.get(candidate.id) ?? 0) + 1);
  }
  const entries = monthly.map((row, index) => {
    const candidates = candidatesByMonthly[index];
    if (!candidates.length) return { monthlyId: row.id, status: 'monthly_only' };
    if (candidates.length !== 1 || candidateCounts.get(candidates[0].id) !== 1) {
      return { monthlyId: row.id, status: 'ambiguous' };
    }
    matched.add(candidates[0].id);
    return { monthlyId: row.id, distributionId: candidates[0].id, source: candidates[0].kind, status: 'matched' };
  });
  return { entries, unmatchedDistributions: distribution.filter(row => !matched.has(row.id)) };
}
