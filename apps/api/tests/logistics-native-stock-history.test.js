import { describe, expect, it } from 'vitest';
import { applyStockHistoryPlan, approveStockReferences, planStockHistory } from '../src/domains/logistique/services/nativeStockHistory.js';

const source='G5-2025-de-Suivi-Stock.xlsx';
const item={id:'blouses',reference:'BL-Cl',name:'Blouses Client',opening_quantity:'414',inventory_quantity:'183',source_name:source};
const movements=[
  {id:'late',item_id:'blouses',day:'2026-01-01',quantity:'1322',movement_type:'entry',source_row:10,source_name:source},
  {id:'old',item_id:'blouses',day:'2025-12-31',quantity:'20',movement_type:'entry',source_row:11,source_name:source},
  {id:'duplicate1',item_id:'blouses',day:'2025-12-31',quantity:'35',movement_type:'exit',source_row:417,source_name:source},
  {id:'duplicate2',item_id:'blouses',day:'2025-12-31',quantity:'35',movement_type:'exit',source_row:418,source_name:source},
  {id:'undated',item_id:'blouses',day:null,quantity:'721',movement_type:'exit',source_row:455,source_name:source},
];
const approved=approveStockReferences([{reference:'bl cl',unit:'piece'}]);
const base={items:[item],movements,nativeParts:[],approved};

describe('reprise native du stock G5',()=>{
  it('conserve les lignes source et compare le stock à la date du comptage physique',()=>{
    const [row]=planStockHistory(base);
    expect(row).toMatchObject({unit:'piece',balance:965,countedBalance:364,physicalDifference:181,undated:1});
    expect(row.rows.map(entry=>[entry.sourceRow,entry.quantity])).toEqual([
      [null,414],[11,20],[417,-35],[418,-35],[10,1322],[455,-721],
    ]);
    expect(row.rows[5].day).toBeNull();
  });

  it('garde la précision au millième et conserve une différence nulle avec un inventaire de zéro',()=>{
    const item={...base.items[0],opening_quantity:'0.300',inventory_quantity:'0'};
    const [row]=planStockHistory({...base,items:[item],movements:[
      {id:'exit',item_id:item.id,day:'2025-12-31',quantity:'0.300',movement_type:'exit'},
    ]});
    expect(row.physicalDifference).toBe(0);
    expect(row.balance).toBe(0);
  });

  it('signale les références existantes et exige une sélection de références et unités valides',()=>{
    expect(planStockHistory({...base,nativeParts:[{sku:'bl cl'}]})[0].problem).toBe('Référence native existante à rapprocher');
    expect(planStockHistory({...base,nativeParts:[{sku:'BL-Cl',stock_history_source_id:'blouses'}]})[0].problem).toBe('Déjà repris');
    expect(()=>approveStockReferences([{reference:'BL-Cl',unit:'inconnue'}])).toThrow(/unité/);
    expect(()=>planStockHistory({...base,approved:new Map([['autre','liter']])})).toThrow(/absente/);
  });

  it('n’écrit aucune ligne en l’absence d’une unité approuvée',async()=>{
    const client={async query(){throw Error('Écriture inattendue');}};
    expect(await applyStockHistoryPlan(client,{identity:{id:'actor'}},planStockHistory({...base,approved:null})))
      .toEqual({articles:0,mouvements:0,inventaires:0});
  });
});
