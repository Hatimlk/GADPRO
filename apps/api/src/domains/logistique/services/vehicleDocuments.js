import { createHash } from 'node:crypto';
import XLSX from 'xlsx';
import { normalizeImportHeader } from './imports.js';
import { loadRegistrationAliases, normalizeImportRegistration } from './importQuality.js';
import { writeAudit } from './audit.js';

const trim=value=>String(value??'').trim();
const key=value=>normalizeImportHeader(value);
const registrationKey=value=>trim(value).toUpperCase().replace(/\s+/g,'');
const maxRows=1000;

function excelDate(value,date1904){
  if(typeof value!=='number')return null;
  const parsed=XLSX.SSF.parse_date_code(value,{date1904});
  if(!parsed)return null;
  return `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;
}
const monthRangePattern=/^(\d{1,2})\s*\/\s*(\d{2,4})\s*-\s*(\d{1,2})\s*\/\s*(\d{2,4})$/;
function parseDocumentDate(value,date1904){
  if(typeof value==='number')return{day:excelDate(value,date1904),text:null};
  const raw=trim(value);
  const range=raw.match(monthRangePattern);
  if(range){
    const [,,,endMonth,endYearRaw]=range;
    const endYear=endYearRaw.length===2?`20${endYearRaw}`:endYearRaw;
    const day=`${endYear}-${endMonth.padStart(2,'0')}-01`;
    return{day,text:raw};
  }
  return{day:null,text:raw||null};
}

function findColumn(headerRow,bounds,cellAt,label){
  for(let c=bounds.s.c;c<=bounds.e.c;c++)if(key(cellAt(headerRow,c))===label)return c;
  return undefined;
}
function findNearbyColumn(subHeaderRow,bounds,cellAt,fromCol,label){
  for(let c=fromCol;c<=Math.min(bounds.e.c,fromCol+3);c++)if(key(cellAt(subHeaderRow,c))===label)return c;
  return undefined;
}

export function parseVehicleDocumentsWorkbook(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length>5*1024*1024||buffer[0]!==0x50||buffer[1]!==0x4b){
    throw new Error('Sélectionnez un classeur XLSX de 5 Mo maximum.');
  }
  const workbook=XLSX.read(buffer,{type:'buffer',cellDates:false,sheetRows:maxRows+10});
  const sheetName=workbook.SheetNames.find(name=>{
    const sheet=workbook.Sheets[name];
    return sheet?.['!ref']&&Object.values(sheet).some(cell=>cell?.v&&key(cell.v)==='immatriculation');
  })??workbook.SheetNames[0];
  const sheet=workbook.Sheets[sheetName];
  if(!sheet?.['!ref'])throw new Error('Feuille de suivi des documents introuvable.');
  const bounds=XLSX.utils.decode_range(sheet['!ref']);
  if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>bounds.e.r){
    throw new Error(`Maximum ${maxRows} lignes dans la feuille de suivi des documents.`);
  }
  const cellAt=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})]?.v;
  let headerRow=-1;
  for(let r=bounds.s.r;r<=bounds.e.r;r++){
    for(let c=bounds.s.c;c<=bounds.e.c;c++)if(key(cellAt(r,c))==='immatriculation'){headerRow=r;break;}
    if(headerRow>=0)break;
  }
  if(headerRow<0)throw new Error('Colonne IMMATRICULATION introuvable.');
  const subHeaderRow=headerRow+1;
  const categoryCol=bounds.s.c;
  const registrationCol=findColumn(headerRow,bounds,cellAt,'immatriculation');
  const tachographCol=findColumn(headerRow,bounds,cellAt,'visite tachygraphe');
  const inspectionCol=findColumn(headerRow,bounds,cellAt,'visite technique');
  const inspectionTrailerCol=inspectionCol!==undefined?findNearbyColumn(subHeaderRow,bounds,cellAt,inspectionCol+1,'plateau'):undefined;
  const extinguisherCol=findColumn(headerRow,bounds,cellAt,'extincteurs');
  const registrationCardCol=findColumn(headerRow,bounds,cellAt,'carte grise');
  const registrationCardTrailerCol=registrationCardCol!==undefined?findNearbyColumn(subHeaderRow,bounds,cellAt,registrationCardCol+1,'plateau'):undefined;
  const licenseCol=findColumn(headerRow,bounds,cellAt,'agrement');
  if(registrationCol===undefined)throw new Error('Colonne IMMATRICULATION introuvable.');

  const date1904=Boolean(workbook.Workbook?.WBProps?.date1904);
  const rows=[];
  let category=null;
  for(let r=subHeaderRow+1;r<=bounds.e.r;r++){
    const rawCategory=trim(cellAt(r,categoryCol));
    if(rawCategory)category=rawCategory.replace(/\s+/g,' ');
    const registration=trim(cellAt(r,registrationCol));
    if(!registration)continue;
    const entries=[
      {documentType:'tachograph',scope:'tractor',col:tachographCol},
      {documentType:'technical_inspection',scope:'tractor',col:inspectionCol},
      {documentType:'technical_inspection',scope:'trailer',col:inspectionTrailerCol},
      {documentType:'fire_extinguisher',scope:'tractor',col:extinguisherCol},
      {documentType:'registration',scope:'tractor',col:registrationCardCol},
      {documentType:'registration',scope:'trailer',col:registrationCardTrailerCol},
      {documentType:'operating_license',scope:'tractor',col:licenseCol},
    ].filter(entry=>entry.col!==undefined).map(entry=>{
      const raw=cellAt(r,entry.col);
      if(raw===undefined||raw===null||trim(raw)==='')return null;
      const {day,text}=parseDocumentDate(raw,date1904);
      const formula=Boolean(sheet[XLSX.utils.encode_cell({r,c:entry.col})]?.f);
      return {...entry,row:r+1,day,rawText:text,formula};
    }).filter(Boolean);
    if(entries.length)rows.push({sheet:sheetName,row:r+1,category,registration,entries,
      key:`doc-vehicule:${sheetName}:${r+1}`});
  }
  if(!rows.length)throw new Error('Aucune ligne de suivi de document trouvée.');
  return rows;
}

const currentYearWindow=(today)=>{
  const year=Number(today.slice(0,4));
  return {min:year-5,max:year+10};
};

export function planVehicleDocuments({rows,assets,existing=[],aliases,today}){
  const byPlate=new Map();
  const byTrailerCode=new Map();
  for(const asset of assets){
    const plate=normalizeImportRegistration(asset.registration_number,aliases).registration;
    if(plate)byPlate.set(plate,byPlate.has(plate)?null:asset.id);
    if(asset.category_code==='trailer'){
      const code=registrationKey(asset.registration_number);
      if(code)byTrailerCode.set(code,byTrailerCode.has(code)?null:asset.id);
    }
  }
  const booked=new Map(existing.map(row=>[row.historical_key,row.historical_data?.signature]));
  const window=currentYearWindow(today??new Date().toISOString().slice(0,10));
  const plan=[];
  for(const row of rows){
    const {registration:tractorPlate,trailer:trailerCodeRaw}=normalizeImportRegistration(row.registration,aliases);
    const trailerCode=trailerCodeRaw?registrationKey(trailerCodeRaw):null;
    const tractorAssetId=tractorPlate?byPlate.get(tractorPlate)??null:null;
    const trailerAssetId=trailerCode?byTrailerCode.get(trailerCode)??null:null;
    for(const entry of row.entries){
      const assetId=entry.scope==='trailer'?trailerAssetId:tractorAssetId;
      const issues=[];
      if(entry.formula)issues.push('Cellule avec formule à vérifier');
      if(!assetId){
        issues.push(entry.scope==='trailer'?(trailerCode?'Semi-remorque à rattacher':'Document plateau sans remorque identifiée'):'Actif à rattacher');
      }
      const year=entry.day?Number(entry.day.slice(0,4)):null;
      if(!entry.day||year<window.min||year>window.max)issues.push('Date à vérifier');
      const entryKey=`${row.key}:${entry.documentType}:${entry.scope}`;
      const signature=createHash('sha256').update(JSON.stringify([row.registration,entry])).digest('hex');
      const changed=booked.has(entryKey);
      plan.push({
        key:entryKey,sheet:row.sheet,row:entry.row,category:row.category,registration:row.registration,
        documentType:entry.documentType,scope:entry.scope,assetId,
        expiresAt:issues.includes('Date à vérifier')?null:entry.day,rawText:entry.rawText,
        issues,duplicate:changed,signature,
      });
    }
  }
  return plan;
}

export async function readVehicleDocumentsPlan(client,rows){
  const aliases=await loadRegistrationAliases(client);
  const {rows:assets}=await client.query(`SELECT a.id,a.registration_number,c.code AS category_code
    FROM logistics_assets a JOIN logistics_asset_categories c ON c.id=a.category_id WHERE a.deleted_at IS NULL`);
  const {rows:existing}=await client.query('SELECT historical_key,historical_data FROM logistics_documents WHERE historical_key IS NOT NULL');
  const {rows:[calendar]}=await client.query("SELECT (NOW() AT TIME ZONE 'Africa/Casablanca')::date::text AS today");
  return planVehicleDocuments({rows,assets,existing,aliases,today:calendar.today});
}

const categoryLabels={tachograph:'Tachygraphe',technical_inspection:'Visite technique',fire_extinguisher:'Extincteurs',registration:'Carte grise',operating_license:'Agrément'};

export async function applyVehicleDocumentsPlan(client,req,plan,fileName){
  const totals={documents:0};
  for(const row of plan.filter(entry=>!entry.duplicate&&!entry.issues.length)){
    const label=`${categoryLabels[row.documentType]}${row.scope==='trailer'?' (plateau)':''} · ${row.registration}`;
    const historicalData={signature:row.signature,source:fileName,sheet:row.sheet,row:row.row};
    const {rows:[document]}=await client.query(`INSERT INTO logistics_documents
      (entity_type,entity_id,category,original_name,expires_at,notes,historical_key,historical_data,uploaded_by)
      VALUES('asset',$1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (historical_key) DO NOTHING RETURNING id`,
    [row.assetId,row.documentType,label,row.expiresAt,row.rawText,row.key,historicalData,req.identity.id]);
    if(!document)continue;
    totals.documents++;
    await writeAudit(client,req,'document.history_imported','document',document.id,null,null,{source:fileName,sheet:row.sheet,row:row.row});
  }
  return totals;
}
