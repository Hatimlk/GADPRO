import { describe, expect, it } from 'vitest';
import { applyNativeHistoryPlan, planNativeHistory, summarizeNativeHistoryPlan } from '../src/domains/logistique/services/nativeHistory.js';
import { canonicalProviderName } from '../src/domains/logistique/services/providerNames.js';

const base = {
  assets: [{ id:'a', registration_number:'52134 A 34' }],
  fleet: [],
  oil: [],
  aliases: { '52434-A-34':'52134-A-34' },
  dateLimit:'2026-12-14',
};
const repair = { id:'r', registration_number:'52434-A-34', day:'2026-11-01',
  intervention_label:'Vidange', eligible_cost:'2100.00' };

describe('reprise native de l’historique', () => {
  it('utilise le parc natif et produit une référence stable', () => {
    const input = { ...base, interventions:[repair] };
    const [row] = planNativeHistory(input).interventions;
    expect(row).toMatchObject({ assetId:'a', issue:null, oilChange:true, eligible_cost:'2100.00' });
    expect(row.reference).toBe(planNativeHistory(input).interventions[0].reference);
  });

  it('isole les coûts en attente, les dates futures et les plaques ambiguës', () => {
    const result = planNativeHistory({ ...base, interventions:[
      { ...repair, cost_issue:'Montant supérieur au plafond', cost_review_decision:null },
      { ...repair, day:'2026-12-15' },
      { ...repair, registration_number:'55989-A-34' },
      { ...repair, registration_number:'12345-A-34' },
    ] });
    expect(result.interventions.map(row=>row.issue)).toEqual([
      'Coût à valider','Date d’intervention à revoir','Immatriculation ambiguë ou invalide','Actif natif à créer ou à rattacher',
    ]);
  });

  it('signale un intervalle différent de celui qui a servi à calculer la prochaine vidange', () => {
    const record = { id:'o',registration_number:'52134-A-34',last_service_date:'2026-06-01',
      last_service_mileage:'100000',service_interval_km:'10000',next_service_mileage:'130000' };
    const preview = row => planNativeHistory({ ...base, interventions:[], oil:[row] }).oil[0].issue;
    expect(preview(record)).toBe('Intervalle de vidange incohérent');
    expect(preview({...record,next_service_mileage:'110000'})).toBeNull();
    expect(planNativeHistory({ ...base, interventions:[], oil:[record,{...record,id:'o2'}] }).oil[0].issue)
      .toBe('Plusieurs suivis de vidange pour le même actif');
  });

  it('écrit le statut et l’audit une seule fois', async () => {
    const statements = [];
    let inserted = false;
    const client = { async query(sql) {
      statements.push(sql);
      if (!sql.includes('INSERT INTO logistics_maintenance_interventions')) return { rows:[] };
      if (inserted) return { rows:[] };
      inserted = true;
      return { rows:[{ id:'i', reported_at:'2026-11-01' }] };
    } };
    const plan = planNativeHistory({ ...base, interventions:[repair] });
    expect((await applyNativeHistoryPlan(client,plan,'actor')).interventionsCreated).toBe(1);
    expect((await applyNativeHistoryPlan(client,plan,'actor')).interventionsCreated).toBe(0);
    expect(statements.filter(sql=>sql.includes('logistics_intervention_status_history'))).toHaveLength(1);
    expect(statements.filter(sql=>sql.includes('logistics_audit_logs'))).toHaveLength(1);
  });

  it('résume les quatre domaines et liste les anomalies avec leur origine', () => {
    const plan = planNativeHistory({ ...base, interventions:[
      repair,
      { ...repair, id:'r2', registration_number:'12345-A-34', source_name:'classeur.xlsx', source_sheet:'Feuil1', source_row:7 },
    ] });
    const summary = summarizeNativeHistoryPlan(plan);
    expect(summary.interventions).toEqual({ total:2, eligibles:1, aRevoir:{ 'Actif natif à créer ou à rattacher':1 } });
    expect(summary.parc).toEqual({ total:0, eligibles:0, aRevoir:{} });
    expect(summary.anomalies).toEqual([{ id:'r2', matricule:'12345-A-34', fichier:'classeur.xlsx', onglet:'Feuil1', ligne:7, motif:'Actif natif à créer ou à rattacher' }]);
  });
});

describe('variantes fournisseurs confirmées', () => {
  it.each([
    ['FRISHTRANS','FRISH TRANS'],['BRIF','BERIF'],['FREIN FIXE','FREIN FIX'],['STE MOKABIR TRANS S.','MOKABIR TRANS'],
    ['FREIN FIX MAROC','FREIN FIX MAROC'],
  ])('normalise %s en %s', (raw, expected) => expect(canonicalProviderName(raw)).toBe(expected));
});
