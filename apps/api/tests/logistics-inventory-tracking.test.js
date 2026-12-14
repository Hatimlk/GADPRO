import { describe,expect,it } from 'vitest';
import { inventoryBalance,movementTotalsByReference,normalizeInventoryReference,partitionStrictDuplicates } from '../src/domains/logistique/services/inventoryTracking.js';
import { inventoryTrackingImportSchema,inventoryTrackingItemUpdateSchema,inventoryTrackingMovementCreateSchema } from '../src/domains/logistique/schemas/validation.js';

describe('suivi du stock G5',()=>{
  it('conserve les sorties identiques dont la ligne source diffère',()=>{
    const movement = { reference: 'BL-Cl', quantity: 35, movementType: 'exit', occurredOn: '2025-01-07',
      requester: null, vehicleRegistration: null, operationLabel: null, depot: null };
    const items = [{ sourceRow:7,reference:'BL-Cl',name:'Blouses Client',openingQuantity:414,
      declaredQuantity:965,inventoryQuantity:183,inventoryNote:null,unit:'piece' }];
    const movements = [417,418].map(sourceRow=>({...movement,sourceRow}));
    const payload = inventoryTrackingImportSchema.parse({ sourceName:'G5-2025-de-Suivi-Stock.xlsx',items,movements });
    expect(payload.movements).toHaveLength(2);
    expect(inventoryBalance(414,1342,721+payload.movements.reduce((out,row)=>out+row.quantity,0))).toBe(965);
  });
  it('normalise les variantes de référence',()=>{
    expect(normalizeInventoryReference(' Fl-H-mo-div-mc 473 ')).toBe('flhmodivmc473');
    expect(normalizeInventoryReference('Équipement-01')).toBe('equipement01');
  });
  it('calcule le solde depuis le stock initial',()=>{
    expect(inventoryBalance(52,90,117)).toBe(25);
    expect(inventoryBalance(4,3,8)).toBe(-1);
  });
  it('accepte les dates absentes du journal importé sans perdre le mouvement',()=>{
    const result=inventoryTrackingImportSchema.safeParse({sourceName:'G5-stock.xlsx',items:[{sourceRow:5,reference:'BL-OV',name:'Blouses Ouvrier',openingQuantity:52,declaredQuantity:25,inventoryQuantity:10,inventoryNote:null,unit:'piece'}],movements:[{sourceRow:8,reference:'BL-OV',occurredOn:null,movementType:'exit',quantity:2,requester:'Atelier',vehicleRegistration:null,operationLabel:null,depot:null}]});
    expect(result.success).toBe(true);
  });
  it('ne considère comme doublon que deux lignes strictement identiques, hors numéro de ligne',()=>{
    const base={reference:'BL-Cl',quantity:35,movementType:'exit',occurredOn:'2025-01-07',requester:null,vehicleRegistration:null,operationLabel:null,depot:null};
    const {kept,duplicates}=partitionStrictDuplicates([{...base,sourceRow:417},{...base,sourceRow:418}]);
    expect(kept).toHaveLength(1);
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].sourceRow).toBe(418);

    const differentRequester=partitionStrictDuplicates([{...base,sourceRow:417},{...base,sourceRow:420,requester:'Atelier'}]);
    expect(differentRequester.kept).toHaveLength(2);
    expect(differentRequester.duplicates).toHaveLength(0);
  });
  it('totalise les mouvements retenus par référence pour le contrôle post-import',()=>{
    const totals=movementTotalsByReference([
      {reference:'BL-Cl',movementType:'exit',quantity:35},
      {reference:'bl cl',movementType:'exit',quantity:5},
      {reference:'BL-Cl',movementType:'entry',quantity:10},
    ]);
    expect(totals.get('blcl')).toEqual({entries:10,exits:40});
  });
  it('valide le CRUD et exige une version pour modifier un article',()=>{
    const item={reference:'BL-OV',name:'Blouses Ouvrier',openingQuantity:52,declaredQuantity:25,inventoryQuantity:10,inventoryNote:null,unit:'piece'};
    expect(inventoryTrackingItemUpdateSchema.safeParse(item).success).toBe(false);
    expect(inventoryTrackingItemUpdateSchema.safeParse({...item,version:1}).success).toBe(true);
    expect(inventoryTrackingMovementCreateSchema.safeParse({itemId:'11111111-1111-4111-8111-111111111111',occurredOn:'2026-11-11',movementType:'entry',quantity:4,requester:null,vehicleRegistration:null,operationLabel:null,depot:null}).success).toBe(true);
  });
});
