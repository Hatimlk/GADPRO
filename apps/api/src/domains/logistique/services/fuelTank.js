import XLSX from 'xlsx';

const clean = value => String(value ?? '').trim();
const normalize = value => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const number = value => {
  const raw = clean(value).replace(/\s/g, '').replace(',', '.');
  return raw && /^-?\d+(\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)) ? Number(raw) : null;
};

function day(value, date1904) {
  const serial = typeof value === 'number' && value > 0 ? XLSX.SSF.parse_date_code(value, { date1904 }) : null;
  if (serial) value = `${serial.d}/${serial.m}/${serial.y}`;
  const match = clean(value).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return null;
  const iso = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  const parsed = new Date(iso);
  return Number.isFinite(+parsed) && parsed.toISOString().startsWith(iso) ? iso : null;
}

export function parseFuelTankWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: 20001 });
  const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
  const sheets = workbook.SheetNames.map(name => ({ name, sheet: workbook.Sheets[name], rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], {
    header: 1, range: 0, raw: true, defval: null, blankrows: true,
  }) }));
  const tankSheets = sheets.filter(({ rows }) => normalize(rows[6]?.[2]) === 'compteur pompe' && normalize(rows[6]?.[13]) === 'reste cuve');
  // In the supplied workbook the older tab is an overlapping copy of the cumulative journal.
  const journal = tankSheets.sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!journal || journal.rows.length >= 20001) throw new Error('Journal cuve absent ou supérieur à 20 000 lignes.');
  const entries = [];
  let running = 0;
  for (const [offset, row] of journal.rows.slice(7).entries()) {
    const [rawDay, pump, beneficiary, vehicle, registration, kmStart, kmEnd, distance, fuel, price, amount, , balance, alert] = row.slice(1);
    const deliveryPattern = /\b(?:entr\w*|enter|entere)\s+(?:de\s+)*(\d+(?:[.,]\d+)?)\s*([tl])?/i;
    const label = [beneficiary, vehicle, registration, kmStart, price].map(clean).find(value => deliveryPattern.test(normalize(value)));
    const delivery = normalize(label).match(deliveryPattern);
    const declared = number(delivery?.[1]);
    const recorded = number(balance);
    const rowNumber = offset + 8;
    const formula = journal.sheet[`N${rowNumber}`]?.f?.replace(/\s|\$/g, '').toUpperCase() ?? '';
    const previous = `N${rowNumber - 1}`;
    const addition = formula.match(new RegExp(`^(?:${previous}\\+(\\d+(?:\\.\\d+)?)|(\\d+(?:\\.\\d+)?)\\+${previous})(?:[-+].*)?$`));
    const formulaLiters = number(addition?.[1] ?? addition?.[2]);
    const labelLiters = declared === null ? null : declared * (delivery[2] === 't' && declared < 100 ? 1000 : 1);
    const incoming = label ? formulaLiters ?? labelLiters : null;
    const outgoing = number(fuel);
    if (!label && !(outgoing > 0) && !(recorded !== null && (clean(rawDay) || number(pump) !== null))) continue;
    const kind = incoming > 0 ? 'delivery' : outgoing > 0 ? 'dispense' : 'reading';
    const date = day(rawDay, date1904) ?? day(clean(rawDay).match(/\d{1,2}[/-]\d{1,2}[/-]\d{4}/)?.[0], date1904);
    running += (incoming || 0) - (kind === 'dispense' ? outgoing : 0);
    const adjustment = recorded === null ? 0 : Number((recorded - running).toFixed(3));
    running += adjustment;
    entries.push({ kind, day: date, liters: kind === 'delivery' ? incoming : kind === 'dispense' ? outgoing : null,
      pump: number(pump), beneficiary: kind === 'delivery' ? null : clean(beneficiary) || null,
      vehicle: kind === 'delivery' ? null : clean(vehicle) || null, registration: kind === 'delivery' ? null : clean(registration) || null,
      km_start: kind === 'dispense' ? number(kmStart) : null, km_end: kind === 'dispense' ? number(kmEnd) : null,
      unit_price: number(price), source_amount: number(amount), source_balance: recorded, adjustment,
      note: [...new Set([label, !date && clean(rawDay), clean(alert), number(price) === null && clean(price),
        kind === 'delivery' && number(distance) !== null && `Volume renseigné dans la colonne distance : ${number(distance)} L`].filter(Boolean))].join('\n') || null,
      source_sheet: journal.name, source_row: rowNumber });
  }
  if (!entries.some(entry => entry.kind === 'dispense')) throw new Error('Aucune distribution trouvée dans le journal cuve.');
  const station = sheets.find(({ name }) => normalize(name) === 'station total azrou');
  for (const [offset, row] of (station?.rows ?? []).slice(1).entries()) {
    const [rawDay, beneficiary, vehicle, registration, kmStart, fuel, amount, price] = row;
    const liters = number(fuel);
    if (!(liters > 0)) continue;
    entries.push({ kind: 'station', day: day(rawDay, date1904), liters, beneficiary: clean(beneficiary) || null,
      vehicle: clean(vehicle) || null, registration: clean(registration) || null, km_start: number(kmStart),
      unit_price: number(price) ?? (number(amount) === null ? null : number(amount) / liters), source_amount: number(amount),
      source_sheet: station.name, source_row: offset + 2 });
  }
  return entries;
}
