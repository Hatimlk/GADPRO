import { createHash } from 'node:crypto';
import XLSX from 'xlsx';
import { normalizeImportHeader } from './imports.js';
import { loadRegistrationAliases, normalizeImportRegistration } from './importQuality.js';
import { writeAudit } from './audit.js';

const trim=value=>String(value??'').trim();
const key=value=>normalizeImportHeader(value);
const maxRows=1000;

function excelDate(value,date1904){
  if(typeof value!=='number')return null;
  const parsed=XLSX.SSF.parse_date_code(value,{date1904});
  if(!parsed)return null;
  return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;
}
function parseDay(value,date1904){
  if(typeof value==='number')return excelDate(value,date1904);
  return null;
}
function parseNumber(value){
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value==='string'){const parsed=Number(value.replace(/\s/g,'').replace(',','.'));return Number.isFinite(parsed)?parsed:null;}
  return null;
}

function findColumn(headerRow,bounds,cellAt,...labels){
  for(let c=bounds.s.c;c<=bounds.e.c;c++)if(labels.includes(key(cellAt(headerRow,c))))return c;
  return undefined;
}

export function parseAssetBatteriesWorkbook(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length>5*1024*1024||buffer[0]!==0x50||buffer[1]!==0x4b){
    throw new Error('Sélectionnez un classeur XLSX de 5 Mo maximum.');
  }
  const workbook=XLSX.read(buffer,{type:'buffer',cellDates:false,sheetRows:maxRows+10});
  const sheetName=workbook.SheetNames.find(name=>{
    const sheet=workbook.Sheets[name];
    return sheet?.['!ref']&&Object.values(sheet).some(cell=>cell?.v&&key(cell.v)==='voltage');
  });
  if(!sheetName)throw new Error('Feuille de suivi des batteries introuvable (colonne VOLTAGE absente).');
  const sheet=workbook.Sheets[sheetName];
  const bounds=XLSX.utils.decode_range(sheet['!ref']);
  if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>bounds.e.r){
    throw new Error(`Maximum ${maxRows} lignes dans la feuille de suivi des batteries.`);
  }
  const cellAt=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})]?.v;
  let headerRow=-1;
  for(let r=bounds.s.r;r<=bounds.e.r;r++){
    for(let c=bounds.s.c;c<=bounds.e.c;c++)if(key(cellAt(r,c))==='immat'){headerRow=r;break;}
    if(headerRow>=0)break;
  }
  if(headerRow<0)throw new Error('Colonne IMMAT introuvable.');
  const registrationCol=findColumn(headerRow,bounds,cellAt,'immat');
  const driverCol=findColumn(headerRow,bounds,cellAt,'chauffeur');
  const dateCol=findColumn(headerRow,bounds,cellAt,'date');
  const installedCol=findColumn(headerRow,bounds,cellAt,'date monatge','date montage');
  const locationCol=findColumn(headerRow,bounds,cellAt,'emplacement');
  const quantityCol=findColumn(headerRow,bounds,cellAt,'qte');
  const priceCol=findColumn(headerRow,bounds,cellAt,'prix');
  const noteCol=findColumn(headerRow,bounds,cellAt,'commentaires');
  const orderCol=findColumn(headerRow,bounds,cellAt,'n bon de commande');
  const voltageCol=findColumn(headerRow,bounds,cellAt,'voltage');
  if(registrationCol===undefined)throw new Error('Colonne IMMAT introuvable.');

  const date1904=Boolean(workbook.Workbook?.WBProps?.date1904);
  const rows=[];
  for(let r=headerRow+1;r<=bounds.e.r;r++){
    const registration=trim(cellAt(r,registrationCol));
    if(!registration)continue;
    const rawQuantity=quantityCol!==undefined?cellAt(r,quantityCol):null;
    const rawPrice=priceCol!==undefined?cellAt(r,priceCol):null;
    const rawInstalled=installedCol!==undefined?cellAt(r,installedCol):null;
    const rawDate=dateCol!==undefined?cellAt(r,dateCol):null;
    rows.push({
      sheet:sheetName,row:r+1,registration,
      driver:driverCol!==undefined?trim(cellAt(r,driverCol))||null:null,
      location:locationCol!==undefined?trim(cellAt(r,locationCol))||null:null,
      date:parseDay(rawDate,date1904),
      installedOn:parseDay(rawInstalled,date1904),
      installedRawText:rawInstalled!=null&&parseDay(rawInstalled,date1904)===null?trim(rawInstalled):null,
      quantity:parseNumber(rawQuantity),
      quantityRawText:rawQuantity!=null&&parseNumber(rawQuantity)===null?trim(rawQuantity):null,
      unitCost:parseNumber(rawPrice),
      priceRawText:rawPrice!=null&&parseNumber(rawPrice)===null?trim(rawPrice):null,
      notes:noteCol!==undefined?trim(cellAt(r,noteCol))||null:null,
      purchaseOrderReference:orderCol!==undefined?trim(cellAt(r,orderCol))||null:null,
      voltage:voltageCol!==undefined?trim(cellAt(r,voltageCol))||null:null,
      key:`bat-vehicule:${sheetName}:${r+1}`,
    });
  }
  if(!rows.length)throw new Error('Aucune ligne de suivi de batterie trouvée.');
  return rows;
}

export function planAssetBatteries({rows,assets,existing=[],aliases}){
  const byPlate=new Map();
  for(const asset of assets){
    const plate=normalizeImportRegistration(asset.registration_number,aliases).registration;
    if(plate)byPlate.set(plate,byPlate.has(plate)?null:asset.id);
  }
  const booked=new Set(existing.map(row=>row.historical_key));
  return rows.map(row=>{
    const {registration:plate}=normalizeImportRegistration(row.registration,aliases);
    const assetId=plate?byPlate.get(plate)??null:null;
    const issues=[];
    if(!assetId)issues.push('Actif à rattacher');
    const installedOn=row.installedOn??row.date;
    if(!installedOn)issues.push('Date de montage à vérifier');
    else if(row.installedRawText)issues.push('Date de montage à vérifier');
    else if(row.date&&row.installedOn&&Math.abs(new Date(row.installedOn)-new Date(row.date))>60*86400000)issues.push('Date de montage à vérifier');
    if(row.quantityRawText)issues.push('Quantité à vérifier');
    if(row.priceRawText)issues.push('Coût à vérifier');
    const signature=createHash('sha256').update(JSON.stringify(row)).digest('hex');
    return {
      key:row.key,sheet:row.sheet,row:row.row,registration:row.registration,location:row.location,
      assetId,installedOn:installedOn??null,voltage:row.voltage,quantity:row.quantity,unitCost:row.unitCost,
      purchaseOrderReference:row.purchaseOrderReference,
      notes:[row.notes,row.priceRawText?`Prix source : ${row.priceRawText}`:null,row.installedRawText?`Date montage source : ${row.installedRawText}`:null]
        .filter(Boolean).join(' · ')||null,
      issues,duplicate:booked.has(row.key),signature,
    };
  });
}

export async function readAssetBatteriesPlan(client,rows){
  const aliases=await loadRegistrationAliases(client);
  const {rows:assets}=await client.query('SELECT id,registration_number FROM logistics_assets WHERE deleted_at IS NULL');
  const {rows:existing}=await client.query('SELECT historical_key FROM logistics_asset_batteries WHERE historical_key IS NOT NULL');
  return planAssetBatteries({rows,assets,existing,aliases});
}

export async function applyAssetBatteriesPlan(client,req,plan,fileName){
  const totals={batteries:0};
  for(const row of plan.filter(entry=>!entry.duplicate&&!entry.issues.length)){
    const historicalData={signature:row.signature,source:fileName,sheet:row.sheet,row:row.row,location:row.location};
    const {rows:[battery]}=await client.query(`INSERT INTO logistics_asset_batteries
      (asset_id,installed_on,voltage,quantity,unit_cost,purchase_order_reference,notes,historical_key,historical_data,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (historical_key) DO NOTHING RETURNING id`,
    [row.assetId,row.installedOn,row.voltage,row.quantity,row.unitCost,row.purchaseOrderReference,row.notes,row.key,historicalData,req.identity.id]);
    if(!battery)continue;
    totals.batteries++;
    await writeAudit(client,req,'battery.history_imported','asset',row.assetId,null,null,{source:fileName,sheet:row.sheet,row:row.row});
  }
  return totals;
}
