import XLSX from 'xlsx';
import { expect, it } from 'vitest';
import { parseFuelTankWorkbook } from '../src/domains/logistique/services/fuelTank.js';

it('reprend le journal cumulatif, le volume de la formule et les pleins externes', () => {
  const workbook = XLSX.utils.book_new();
  const headers = Array.from({ length: 6 }, () => []);
  headers.push([null, 'DATE', 'COMPTEUR POMPE', null, null, null, null, null, null, null, null, null, null, 'reste cuve']);
  const initial = [null, 46350, 100, 'Entrée de 1000 L'];
  const delivery = [null, 46350, 100, 'ENTERE DE 089T'];
  const dispense = [null, null, 300, 'Conducteur', 'PC', '12345-A-34', 1000, 1100, null, 200];
  const sheet = XLSX.utils.aoa_to_sheet([...headers, initial, delivery, dispense]);
  sheet.N8 = { t: 'n', v: 1000 };
  sheet.N9 = { t: 'n', f: 'N8+8000', v: 9000 };
  sheet.N10 = { t: 'n', f: 'N9-J10', v: 8800 };
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([...headers, initial]), 'Archive');
  XLSX.utils.book_append_sheet(workbook, sheet, 'Journal');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['DATE'], [46350, 'Conducteur', 'PC', '12345-A-34', 1000, 100, 1500]]), 'STATION TOTAL AZROU');
  const rows = parseFuelTankWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  expect(rows.map(({ kind, liters }) => [kind, liters])).toEqual([['delivery', 1000], ['delivery', 8000], ['dispense', 200], ['station', 100]]);
  expect(rows[2]).toMatchObject({ day: null, source_balance: 8800, adjustment: 0 });
  expect(rows[3]).toMatchObject({ unit_price: 15 });
});
