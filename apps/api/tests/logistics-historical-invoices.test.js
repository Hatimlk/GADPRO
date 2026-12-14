import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { normalizeImportRow, parseHistoricalInvoiceFile, parseHistoricalProviderFile, suggestImportMapping, validateNormalizedImportRow } from '../src/domains/logistique/services/imports.js';
import { applyHistoricalInvoice, invoiceKey, resolveHistoricalInvoice } from '../src/domains/logistique/services/historicalInvoices.js';

const type='historical_invoices';
const unrestricted={moduleAccess:{permissions:['imports.confirm','invoices.create'],data_scope:{allSites:true}},identity:{id:'actor'}};

describe('reprise des factures historiques',()=>{
  it('lit les feuilles annuelles avec leurs colonnes et coordonnées d’origine',()=>{
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      ['Titre'],
      ['', 'FACTURE N°', 'FOURNISSEUR ', 'DATE', 'N° BC', 'N°BL', 'MONTANT'],
      ['', '00012', 'FRISHTRANS', '03/11/2025', 'BC 96', '', '12 345,67'],
    ]),'2022');
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      ['', 'N°FACTURE', 'FOURNISSEUR', 'DATE', '', 'N° BC', 'N°BL', 'MONTANT'],
      ['', '00013', 'BRIF', '2025-11-04', '', '98', '54', 48],
    ]),'2023');
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Notes']]),'Feuil1');
    const parsed=parseHistoricalInvoiceFile({originalname:'Factures.xlsx',buffer:XLSX.write(book,{bookType:'xlsx',type:'buffer'})});
    expect(parsed.rows.map(row=>[row.data['Feuille source'],row.data['Ligne source']])).toEqual([['2022',3],['2023',2]]);
    const mapping=suggestImportMapping(type,parsed.headers);
    const [first,second]=parsed.rows.map(row=>normalizeImportRow(type,row.data,mapping).normalized);
    expect(first).toMatchObject({invoiceNumber:'00012',providerName:'FRISH TRANS',invoiceDate:'2025-11-03',totalAmount:12345.67,orderReference:'BC 96'});
    expect(second).toMatchObject({providerName:'BERIF',totalAmount:48,orderReference:'98',deliveryReference:'54'});
    expect(validateNormalizedImportRow(type,first)).toEqual([]);
  });

  it('rejette une date impossible ou future et un montant inexploitable',()=>{
    const raw={'N° facture':'1','Fournisseur':'FREIN FIX','Date':'31/02/2025','Montant':'1 200 ou 1 400'};
    const mapping=suggestImportMapping(type,Object.keys(raw));
    const normalized=normalizeImportRow(type,raw,mapping).normalized;
    expect(validateNormalizedImportRow(type,normalized)).toHaveLength(2);
    expect(validateNormalizedImportRow(type,{...normalized,invoiceDate:'2099-01-01',totalAmount:1200}))
      .toEqual(['Date de facture à revoir.']);
  });

  it('extrait un seul fournisseur par raison sociale connue',()=>{
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      ['N° facture','Fournisseur','Date','Montant'],
      ['F1','BRIF','2025-11-04',99],
      ['F2','BERIF','2025-11-05',100],
      ['', 'Ce texte ne désigne pas un fournisseur','',''],
    ]),'Factures');
    const file={originalname:'Factures.xlsx',buffer:XLSX.write(book,{bookType:'xlsx',type:'buffer'})};
    const preview=parseHistoricalProviderFile(file);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].data).toMatchObject({'Raison sociale':'BERIF','Ligne source':2});
    expect(preview.rows[0].data['Code fournisseur']).toMatch(/^HIST-F-[a-f0-9]{24}$/);
  });

  it('résout les alias vers un seul fournisseur et détecte les doublons par fournisseur',()=>{
    const refs={byName:new Map([['berif',['vendor1']],['frein fix',['vendor2','vendor3']]]),
      duplicates:new Map([[invoiceKey('vendor1','Fact-4'),'existing']])};
    const row={providerName:'BRIF',invoiceNumber:'FACT-4'};
    expect(resolveHistoricalInvoice(row,refs,unrestricted)).toEqual({errors:[],resolved:{providerId:'vendor1'},duplicateId:'existing'});
    expect(resolveHistoricalInvoice({...row,providerName:'FREIN FIXE'},refs,unrestricted).errors[0]).toMatch(/Plusieurs/);
    expect(resolveHistoricalInvoice(row,refs,{moduleAccess:{permissions:['invoices.create'],data_scope:{allSites:false}}}).errors[0]).toMatch(/périmètre/);
  });

  it('empêche la mise à jour d’un doublon et l’écriture hors périmètre',async()=>{
    const client={async query(){throw Error('Écriture inattendue');}};
    await expect(applyHistoricalInvoice(client,unrestricted,{},'update')).rejects.toThrow(/doublon/);
    await expect(applyHistoricalInvoice(client,{moduleAccess:{permissions:[]}}, {},'create')).rejects.toThrow(/périmètre/);
  });
});
