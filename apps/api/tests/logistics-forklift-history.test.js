import { describe,expect,it } from 'vitest';
import XLSX from 'xlsx';
import { parseForkliftWorkbook, prepareForkliftPlan } from '../src/domains/logistique/services/forkliftHistory.js';

const reference={sites:[{code:'G1',id:'s1'},{code:'G5',id:'s5'}],category:'forklift',
  assets:[],drivers:[],links:[],today:'2026-12-14'};
function workbook(menuSite='G1'){
  const book=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ['Chariot'],['TYPE','conducteur','Dépôt','Réf','N°','date','ETAT DU VEHICULE','vidange','compteur','prochaine vidange','montant'],
    ['Linde h60','Conducteur Test','G1','CH000063','N°63',46340,'Vidange moteur',null,null,null,123.45],
    ['',null,null,null,null,'31/02/2026','Réparation'],
    ['',null,null,null,null,'10/11/2026','DATE D’ACQUISITION DU CHARIOT'],
    ['',null,null,null,null,'11/11/2026','Réparation',null,null,null,'1 200 ou 1 500'],
  ]),'N°63-G1');
  XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
    ['Menu'],[null,'TYPE DE CHASIE','Marque/N°','dépôt','conducteur','MATRICULE'],
    [null,null,'Linde h60/63',menuSite,'Conducteur Test','CH000063'],
  ]),'MENU');
  return XLSX.write(book,{type:'buffer',bookType:'xlsx'});
}

describe('reprise native des chariots',()=>{
  it('conserve les emplacements source et distingue les réparations des acquisitions',()=>{
    const parsed=parseForkliftWorkbook(workbook());
    expect(parsed.machines).toHaveLength(1);
    expect(parsed.machines[0].operations.map(row=>row.row)).toEqual([3,4,6]);
    const [plan]=prepareForkliftPlan(parsed,reference);
    expect(plan).toMatchObject({siteCode:'G1',siteId:'s1',serial:'CH000063',reasons:[]});
    expect(plan.operations[0]).toMatchObject({amount:123.45,isPreventive:true,issues:[]});
    expect(plan.operations[1].issues).toContain('Date à vérifier');
    expect(plan.operations[2].issues).toContain('Coût à vérifier');
  });

  it('laisse le choix du site ouvert quand les feuilles divergent',()=>{
    const [preview]=prepareForkliftPlan(parseForkliftWorkbook(workbook('G5')),reference);
    expect(preview.siteCode).toBeNull();
    expect(preview.sourceSites).toEqual(['G1','G5']);
    expect(preview.reasons).toContain('Sites contradictoires dans le classeur');
  });

  it('retient le site tranché manuellement quand les feuilles divergent pour un numéro de série connu',()=>{
    const resolutions=new Map([['CH000063',{serial_number:'CH000063',resolved_site_code:'G1',note:'Fiche détaillée retenue.'}]]);
    const [preview]=prepareForkliftPlan(parseForkliftWorkbook(workbook('G5')),{...reference,resolutions});
    expect(preview).toMatchObject({siteCode:'G1',siteId:'s1',siteResolutionNote:'Fiche détaillée retenue.'});
    expect(preview.reasons).not.toContain('Sites contradictoires dans le classeur');
  });

  it('ignore une résolution dont le site ne fait plus partie des sites relevés', () => {
    const resolutions=new Map([['CH000063',{serial_number:'CH000063',resolved_site_code:'G3',note:'Site obsolète.'}]]);
    const [preview]=prepareForkliftPlan(parseForkliftWorkbook(workbook('G5')),{...reference,resolutions});
    expect(preview.siteCode).toBeNull();
    expect(preview.siteResolutionNote).toBeNull();
    expect(preview.reasons).toContain('Sites contradictoires dans le classeur');
  });

  it('propose un conducteur connu sans attribuer une affectation actuelle',()=>{
    const [preview]=prepareForkliftPlan(parseForkliftWorkbook(workbook()),{...reference,drivers:[{full_name:'Conducteur Test'}]});
    expect(preview.driverCandidate).toBe('Conducteur Test');
    expect(preview.driverIssue).toBeNull();
  });

  it('détecte les modifications d’une ligne déjà transférée',()=>{
    const book=parseForkliftWorkbook(workbook());
    const [preview]=prepareForkliftPlan(book,reference);
    const row=preview.operations[0];
    const links=[{source_key:row.sourceKey,source_signature:row.signature}];
    expect(prepareForkliftPlan(book,{...reference,links})[0].operations[0].duplicate).toBe(true);
    book.machines[0].operations[0].rawCost=999;
    expect(prepareForkliftPlan(book,{...reference,links})[0].operations[0].issues).toContain('Ligne source modifiée depuis la reprise');
  });
});
