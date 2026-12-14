import { describe,expect,it } from 'vitest';
import { auditListSchema,interventionListSchema,moduleSettingUpdateSchema } from '../src/domains/logistique/schemas/validation.js';
import { logisticsSettingDefinitions,settingsMap,validateLogisticsSetting } from '../src/domains/logistique/services/settings.js';

describe('paramètres Logistique',()=>{
  it('valide le plafond de revue des coûts',()=>{
    const key='imports.intervention_cost_review_threshold';
    expect(validateLogisticsSetting(key,100000)).toMatchObject({success:true});
    expect(validateLogisticsSetting(key,0)).toMatchObject({success:false});
  });
  it('accepte un préavis entier borné',()=>expect(validateLogisticsSetting('alerts.document_expiry_days',45)).toEqual({success:true,value:45}));
  it('refuse un préavis hors limites',()=>expect(validateLogisticsSetting('alerts.driver_license_expiry_days',366).success).toBe(false));
  it('refuse un type incompatible',()=>expect(validateLogisticsSetting('alerts.low_stock_enabled',1).success).toBe(false));
  it('convertit les lignes SQL en dictionnaire',()=>expect(settingsMap([{key:'a',value:true},{key:'b',value:30}])).toEqual({a:true,b:30}));
  it('valide la version optimiste avec la valeur',()=>expect(moduleSettingUpdateSchema.safeParse({value:false,version:2}).success).toBe(true));
});

describe('filtres du journal d’audit',()=>{
  it('applique la pagination par défaut',()=>expect(auditListSchema.parse({})).toMatchObject({page:1,limit:50}));
  it('accepte les filtres combinés',()=>expect(auditListSchema.safeParse({action:'invoice',entityType:'invoice',actorUserId:'a45cefb3-742a-4e38-9fcc-0b337727785f',from:'2026-01-01',to:'2026-01-31'}).success).toBe(true));
  it('refuse une période inversée',()=>expect(auditListSchema.safeParse({from:'2026-02-01',to:'2026-01-31'}).success).toBe(false));
});

describe('filtre multi-statuts des interventions (regroupement en 4 catégories)',()=>{
  it('accepte un statut unique',()=>expect(interventionListSchema.parse({status:'in_progress'}).status).toEqual(['in_progress']));
  it('accepte une liste de statuts séparés par des virgules (catégorie « À traiter »)',()=>expect(interventionListSchema.parse({status:'requested,validated,planned,waiting_parts,waiting_quote'}).status).toEqual(['requested','validated','planned','waiting_parts','waiting_quote']));
  it('refuse un statut inconnu glissé dans la liste',()=>expect(interventionListSchema.safeParse({status:'in_progress,invalid_status'}).success).toBe(false));
  it('laisse le filtre absent quand aucun statut n’est fourni',()=>expect(interventionListSchema.parse({}).status).toBeUndefined());
});
