import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseAssetBatteriesWorkbook, planAssetBatteries } from '../src/domains/logistique/services/assetBatteries.js';

function fixture(){
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    [null,null,null,'SUIVI PNEUS Gadimat s.a'],
    [],
    ['IMMAT','CHAUFFEUR','DATE ','NATURE DES TRAVAUX A FAIRE','MARQUE ','EMPLACEMENT','DATE MONATGE','QTE','PRIX','VALEUR','COMMENTAIRES','N°BON DE COMMANDE','VOLTAGE'],
    ['23980-A-34','RACHID',44802,null,null,'TRACTEUR ROUTIER',44802,2,3820,null,'BL9976',631,'12V175A'],
    ['CHARIOT N°51','MUSTAPHA',44788,null,null,'CHARIOT LINDE',44788,1,null,null,'BL9964',null,'12V17A'],
    ['18753-A-34','NAJEM',44984,null,null,'PORTEUR',44859,2,'garantie',null,null,null,'75AH'],
    ['39591-A-34','YOUSSEF',45000,null,null,'TRACTEUR',null,1,1900,null,null,null,'12V165AH'],
  ]);
  XLSX.utils.book_append_sheet(book,sheet,'Suivi Batteries');
  return XLSX.write(book,{bookType:'xlsx',type:'buffer'});
}

const refs={assets:[{id:'tractor-1',registration_number:'23980-A-34'}],existing:[],aliases:{}};

describe('reprise des historiques de batteries',()=>{
  it('repère la feuille via la colonne VOLTAGE et lit chaque ligne',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({registration:'23980-A-34',driver:'RACHID',location:'TRACTEUR ROUTIER',date:'2022-08-29',installedOn:'2022-08-29',quantity:2,unitCost:3820,voltage:'12V175A',purchaseOrderReference:'631'});
  });

  it('rattache une ligne dont l’immatriculation correspond à un actif connu',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    const plan=planAssetBatteries({...refs,rows});
    expect(plan[0]).toMatchObject({assetId:'tractor-1',issues:[]});
  });

  it('laisse en revue une ligne dont l’IMMAT ne correspond à aucune immatriculation (chariot sans série)',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    const plan=planAssetBatteries({...refs,rows});
    expect(plan[1]).toMatchObject({assetId:null,registration:'CHARIOT N°51'});
    expect(plan[1].issues).toContain('Actif à rattacher');
  });

  it('convertit un prix non numérique en coût à vérifier sans bloquer la ligne',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    const plan=planAssetBatteries({...refs,assets:[...refs.assets,{id:'porteur-1',registration_number:'18753-A-34'}],rows});
    const row=plan.find(entry=>entry.registration==='18753-A-34');
    expect(row.unitCost).toBeNull();
    expect(row.issues).toContain('Coût à vérifier');
    expect(row.notes).toContain('garantie');
  });

  it('retombe sur la date de la colonne DATE quand la date de montage est absente',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    const plan=planAssetBatteries({...refs,assets:[...refs.assets,{id:'tractor-2',registration_number:'39591-A-34'}],rows});
    const row=plan.find(entry=>entry.registration==='39591-A-34');
    expect(row.installedOn).toBe('2023-03-15');
    expect(row.issues).not.toContain('Date de montage à vérifier');
  });

  it('marque en double une ligne déjà reprise',()=>{
    const rows=parseAssetBatteriesWorkbook(fixture());
    const [first]=planAssetBatteries({...refs,rows});
    const existing=[{historical_key:first.key}];
    const plan=planAssetBatteries({...refs,rows,existing});
    expect(plan[0]).toMatchObject({duplicate:true});
  });
});
