import { describe, expect, it } from 'vitest';
import { normalizeImportRegistration, parseInterventionCost, reconcileFuel } from '../src/domains/logistique/services/importQuality.js';

describe('Fiabilisation des imports logistiques', () => {
  it.each([
    ['1700+400', 2100], ['7000dh chez Kamal', 7000], ['1 200,50 + 25,10 DH', 1225.60],
    ['Non cotisé', null], ['non changé', null], ['0', 0],
  ])('lit le coût %s', (raw, amount) => {
    expect(parseInterventionCost(raw)).toEqual({ amount, reason: null });
  });

  it.each(['1700/400', '=1700+400', '-1200', '1200 facture 45'])('signale le coût ambigu %s', raw => {
    expect(parseInterventionCost(raw)).toEqual({ amount: null, reason: 'Montant ambigu' });
  });

  it('normalise les plaques, extrait la remorque et applique les alias', () => {
    const aliases = { '28344-A2-34': '28344-A-34', '52434': '52134-A-34' };
    expect(normalizeImportRegistration('SITUATION TRACTEUR 23980 a 34 // 4743-07', aliases))
      .toEqual({ registration: '23980-A-34', trailer: '4743-07' });
    expect(normalizeImportRegistration('23980A34', aliases).registration).toBe('23980-A-34');
    expect(normalizeImportRegistration('28344-A2-34', aliases).registration).toBe('28344-A-34');
    expect(normalizeImportRegistration('52434', aliases).registration).toBe('52134-A-34');
    expect(normalizeImportRegistration('55989-A-33', aliases).registration).toBeNull();
    expect(normalizeImportRegistration('55989-A-34', aliases).registration).toBeNull();
  });

  it('rapproche les sources sans doubler une distribution ou résoudre une ambiguïté arbitrairement', () => {
    const base = { registration: '23980-A-34', day: '2026-11-10', liters: '35', odometer: 400 };
    const result = reconcileFuel(
      [{ ...base, id: 'm1' }, { ...base, id: 'm2', liters: 40 }, { ...base, id: 'm3', liters: 55 }],
      [{ ...base, id: 's1', kind: 'station' }, { ...base, id: 's2', kind: 'dispense', liters: 40 },
        { ...base, id: 's3', kind: 'station', liters: 40 }],
      {},
    );
    expect(result.entries.map(row => row.status)).toEqual(['matched', 'ambiguous', 'monthly_only']);
    expect(result.unmatchedDistributions.map(row => row.id)).toEqual(['s2', 's3']);
  });
});
