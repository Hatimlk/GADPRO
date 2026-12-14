import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { canReadFullTireHistory, parseHistoricalTireWorkbook, planTireHistory } from '../src/domains/logistique/services/historicalTires.js';

function fixture(){
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    ['Inventaire'],
    ['IMMAT','DATE ','NATURE DES TRAVAUX A FAIRE','MARQUE','NUMERO DE SERIE','EMPLACEMENT','VALEUR','Référence'],
    ['23980-A-34','02/12/2026','changement par nouveau','MICHELIN','0012','AV PORTEUR D',1750,'315/80 R22.5'],
    ['23980-A-34','03/12/2026','changement','MICHELIN','0012','AR/D PLATEAU',500,''],
    ['23980-A-34','31/02/2026','changement','MICHELIN',null,'AV/G',null,''],
    ['23980-A-34','04/12/2026','changement jante','MICHELIN','J012','AR',null,''],
  ]);
  sheet.B6={t:'n',v:46361,f:'1+46360',z:'dd/mm/yyyy'};
  XLSX.utils.book_append_sheet(book,sheet,'Suivi Pneus');
  return XLSX.write(book,{bookType:'xlsx',type:'buffer'});
}

function fixtureWithDefaultSize(){
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    ['Inventaire'],
    ['IMMAT','DATE ','NATURE DES TRAVAUX A FAIRE','MARQUE','NUMERO DE SERIE','EMPLACEMENT','VALEUR','Référence'],
    ['23980-A-34','02/12/2026','changement par nouveau','MICHELIN','0099','AV PORTEUR D',1750,''],
  ]);
  XLSX.utils.book_append_sheet(book,sheet,'Suivi Pneus');
  const lookup=XLSX.utils.aoa_to_sheet([[null,'CHAUFFEUR','MATRICULE','PNEUS'],[null,'YOUSSEF','23980-A-34 ','315/80 R 22,5']]);
  XLSX.utils.book_append_sheet(book,lookup,'Feuil1');
  return XLSX.write(book,{bookType:'xlsx',type:'buffer'});
}

const refs={assets:[{id:'truck',registration_number:'23980-A-34'}],tires:[],aliases:{},today:'2026-12-14'};
describe('reprise des historiques de pneumatiques',()=>{
  it('préserve les coordonnées et le numéro avec ses zéros initiaux',()=>{
    const rows=parseHistoricalTireWorkbook(fixture());
    expect(rows.map(row=>row.data.row)).toEqual([3,4,5,6]);
    expect(rows[0].data.serial).toBe('0012');
    expect(rows[0].day).toBe('2026-12-02');
    expect(rows[2].day).toBeNull();
    expect(rows[3].formulas).toEqual(['date']);
  });

  it('sépare un montage de plateau de celui du tracteur et traite les événements hors pneus',()=>{
    const plan=planTireHistory({...refs,rows:parseHistoricalTireWorkbook(fixture())});
    expect(plan[0]).toMatchObject({assetId:'truck',serial:'0012',size:'315/80R22.5',sourceAmount:1750,blocked:false});
    expect(plan[1]).toMatchObject({assetId:null,serial:'0012',size:null});
    expect(plan[1].issues).toContain('Semi-remorque à rattacher');
    expect(plan[2].issues).toContain('Numéro de série absent');
    expect(plan[3].blocked).toBe(true);
  });

  it('détecte une ligne reprise puis corrigée dans le fichier avant tout réimport',()=>{
    const rows=parseHistoricalTireWorkbook(fixture());
    const [first]=planTireHistory({...refs,rows});
    const existing=[{historical_key:first.key,historical_data:{signature:first.signature}}];
    expect(planTireHistory({...refs,rows,existing})[0]).toMatchObject({duplicate:true,signature:first.signature});
    rows[0].data.amount='9999';
    expect(planTireHistory({...refs,rows,existing})[0].issues).toContain('Ligne source modifiée depuis la reprise');
  });

  it('retombe sur la dimension par défaut du véhicule quand la ligne n’en précise aucune',()=>{
    const rows=parseHistoricalTireWorkbook(fixtureWithDefaultSize());
    expect(rows[0].data.vehicleDefaultSize).toBe('315/80R22.5');
    const [plan]=planTireHistory({...refs,rows});
    expect(plan).toMatchObject({size:'315/80R22.5'});
    expect(plan.issues).toContain('Dimension par défaut du véhicule à confirmer');
    expect(plan.issues).not.toContain('Dimension absente');
  });

  it('rattache une ligne « tracteur/code remorque » à la semi-remorque connue',()=>{
    const rows=parseHistoricalTireWorkbook(fixture());
    rows[1].data.registration='23980-A-34/4743-07';
    const assets=[...refs.assets,{id:'trailer-1',registration_number:'4743-07',category_code:'trailer'}];
    const plan=planTireHistory({...refs,assets,rows});
    expect(plan[1]).toMatchObject({assetId:'trailer-1'});
    expect(plan[1].issues).not.toContain('Semi-remorque à rattacher');
    expect(plan[1].issues).not.toContain('Actif à rattacher');
  });

  it('laisse en revue une ligne « tracteur/code remorque » tant que la semi-remorque n’existe pas',()=>{
    const rows=parseHistoricalTireWorkbook(fixture());
    rows[1].data.registration='23980-A-34/4743-07';
    const plan=planTireHistory({...refs,rows});
    expect(plan[1].assetId).toBeNull();
    expect(plan[1].issues).toContain('Semi-remorque à rattacher');
  });

  it('rattache au tracteur, pas à la remorque, quand la position dit explicitement « tracteur »',()=>{
    const rows=parseHistoricalTireWorkbook(fixture());
    rows[1].data.registration='23980-A-34/4743-07';
    rows[1].data.position='ESSIEU AVANT TRACTEUR AV/D';
    const assets=[...refs.assets,{id:'trailer-1',registration_number:'4743-07',category_code:'trailer'}];
    const plan=planTireHistory({...refs,assets,rows});
    expect(plan[1]).toMatchObject({assetId:'truck'});
  });

  it('réserve les historiques non rattachés aux périmètres globaux',()=>{
    expect(canReadFullTireHistory({moduleAccess:{permissions:['tires.read'],data_scope:{allSites:false,siteIds:['site']}}})).toBe(false);
    expect(canReadFullTireHistory({moduleAccess:{permissions:['tires.read'],data_scope:{departmentIds:[]}}})).toBe(false);
    expect(canReadFullTireHistory({moduleAccess:{permissions:['*']}})).toBe(true);
  });
});
