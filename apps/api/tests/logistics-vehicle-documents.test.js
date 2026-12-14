import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseVehicleDocumentsWorkbook, planVehicleDocuments } from '../src/domains/logistique/services/vehicleDocuments.js';

function fixture(){
  const book=XLSX.utils.book_new();
  const sheet=XLSX.utils.aoa_to_sheet([
    ['SUIVI DOC\'S VÉHICULES'],
    [],
    [null,null,null,'IMMATRICULATION','VISITE TACHYGRAPHE','VISITE TECHNIQUE',null,'EXTINCTEURS','CARTE GRISE',null,'AGRÉMENT'],
    [null,null,null,null,null,'véhicule motorisé','plateau',null,'véhicule motorisé','plateau',null],
    ['TRACTEUR ROUTIER & PLATEAU','CHAUFFEUR X',null,'23980-A-34 // 4743-07','11/25 - 03/26','11/25 - 03/26','11/25 - 03/26',null,11393,'11/25 - 03/26','11/25 - 03/26'],
    ['PORTEUR',null,null,'73040-A-34',null,null,'11/25 - 03/26',null,null,null,null],
  ]);
  XLSX.utils.book_append_sheet(book,sheet,'Feuil1');
  return XLSX.write(book,{bookType:'xlsx',type:'buffer'});
}

const refs={
  assets:[
    {id:'tractor-1',registration_number:'23980-A-34',category_code:'tractor'},
    {id:'trailer-1',registration_number:'4743-07',category_code:'trailer'},
    {id:'porteur-1',registration_number:'73040-A-34',category_code:'porteur'},
  ],
  existing:[],aliases:{},today:'2026-12-14',
};

describe('reprise des historiques de documents véhicules',()=>{
  it('détecte les colonnes appariées véhicule motorisé / plateau',()=>{
    const [row1,row2]=parseVehicleDocumentsWorkbook(fixture());
    expect(row1.category).toBe('TRACTEUR ROUTIER & PLATEAU');
    expect(row1.registration).toBe('23980-A-34 // 4743-07');
    const types=row1.entries.map(entry=>`${entry.documentType}:${entry.scope}`);
    expect(types).toEqual([
      'tachograph:tractor','technical_inspection:tractor','technical_inspection:trailer',
      'registration:tractor','registration:trailer','operating_license:tractor',
    ]);
    expect(row2.category).toBe('PORTEUR');
    expect(row2.entries.map(entry=>`${entry.documentType}:${entry.scope}`)).toEqual(['technical_inspection:trailer']);
  });

  it('lit le format "MM/AA - MM/AA" des extincteurs comme une échéance de fin de plage',()=>{
    const [row1]=parseVehicleDocumentsWorkbook(fixture());
    const tachograph=row1.entries.find(entry=>entry.documentType==='tachograph');
    expect(tachograph.day).toBe('2026-03-01');
    expect(tachograph.rawText).toBe('11/25 - 03/26');
  });

  it('rattache le tracteur et la semi-remorque via la double barre de l\'immatriculation',()=>{
    const rows=parseVehicleDocumentsWorkbook(fixture());
    const plan=planVehicleDocuments({...refs,rows});
    const tractorEntry=plan.find(entry=>entry.documentType==='tachograph');
    expect(tractorEntry).toMatchObject({assetId:'tractor-1',issues:[]});
    const trailerEntry=plan.find(entry=>entry.documentType==='technical_inspection'&&entry.scope==='trailer');
    expect(trailerEntry).toMatchObject({assetId:'trailer-1',issues:[]});
  });

  it('signale une date hors fenêtre de vraisemblance (ex. carte grise datée 1931) sans bloquer le reste',()=>{
    const rows=parseVehicleDocumentsWorkbook(fixture());
    const plan=planVehicleDocuments({...refs,rows});
    const suspect=plan.find(entry=>entry.documentType==='registration'&&entry.scope==='tractor');
    expect(suspect.issues).toContain('Date à vérifier');
    expect(suspect.expiresAt).toBeNull();
    const trailerRegistration=plan.find(entry=>entry.documentType==='registration'&&entry.scope==='trailer');
    expect(trailerRegistration.issues).toEqual([]);
  });

  it('signale un document plateau sans code remorque identifiable dans l\'immatriculation',()=>{
    const rows=parseVehicleDocumentsWorkbook(fixture());
    const plan=planVehicleDocuments({...refs,rows});
    const orphan=plan.find(entry=>entry.registration==='73040-A-34');
    expect(orphan).toMatchObject({documentType:'technical_inspection',scope:'trailer',assetId:null});
    expect(orphan.issues).toContain('Document plateau sans remorque identifiée');
  });

  it('laisse en revue une semi-remorque tant qu\'elle n\'est pas déclarée comme actif',()=>{
    const rows=parseVehicleDocumentsWorkbook(fixture());
    const assets=refs.assets.filter(asset=>asset.id!=='trailer-1');
    const plan=planVehicleDocuments({...refs,assets,rows});
    const trailerEntry=plan.find(entry=>entry.documentType==='technical_inspection'&&entry.scope==='trailer');
    expect(trailerEntry.assetId).toBeNull();
    expect(trailerEntry.issues).toContain('Semi-remorque à rattacher');
  });

  it('marque en double une ligne déjà reprise dans logistics_documents',()=>{
    const rows=parseVehicleDocumentsWorkbook(fixture());
    const [first]=planVehicleDocuments({...refs,rows});
    const existing=[{historical_key:first.key,historical_data:{signature:first.signature}}];
    const plan=planVehicleDocuments({...refs,rows,existing});
    expect(plan[0]).toMatchObject({duplicate:true});
  });
});
