import { createHash } from 'node:crypto';
import XLSX from 'xlsx';
import { normalizeImportRegistration, loadRegistrationAliases } from './importQuality.js';
import { normalizeImportHeader } from './imports.js';
import { writeAudit } from './audit.js';

const headings = {
  registration:'IMMAT',date:'DATE',operation:'NATURE DES TRAVAUX A FAIRE',brand:'MARQUE',serial:'NUMERO DE SERIE',
  position:'EMPLACEMENT',installMileage:'KM MONTAGE',removeMileage:'KM DEMONTAGE',quantity:'QTE',unitPrice:'PRIX',
  amount:'VALEUR',notes:'COMMENTAIRES',order:'N°BON DE COMMANDE',reference:'Référence',
};
const maxRows=4000;
const trim=value=>String(value??'').trim();
const text=value=>trim(value)||null;
const serialKey=value=>trim(value).toUpperCase().replace(/\s+/g,'');
const decimal=value=>{
  const normalized=trim(value).replace(/\s/g,'').replace(',','.');
  return /^\d+(?:\.\d+)?$/.test(normalized)&&Number.isFinite(Number(normalized)) ? Number(normalized) : null;
};
const sizePattern=/\b\d{3}\s*\/\s*\d{2,3}\s*R\s*\d{2}(?:[.,]\d)?\b|\b\d{1,2}(?:[.,]\d{1,2})\s*R\s*\d{2}(?:[.,]\d)?\b/gi;
const extractSizes=text=>[...new Set((text??'').match(sizePattern)?.map(size=>size.toUpperCase().replace(/\s/g,'').replace(',','.'))??[])];
const registrationKey=value=>trim(value).toUpperCase().replace(/\s+/g,'');

function readVehicleDefaultSizes(workbook){
  const sizeByRegistration=new Map();
  for(const sheetName of workbook.SheetNames){
    const sheet=workbook.Sheets[sheetName];
    if(!sheet?.['!ref'])continue;
    const bounds=XLSX.utils.decode_range(sheet['!ref']);
    const cell=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})];
    let registrationCol,sizeCol,heading=-1;
    for(let r=bounds.s.r;r<=Math.min(bounds.e.r,bounds.s.r+10);r++){
      let matricule,pneus;
      for(let c=bounds.s.c;c<=Math.min(bounds.e.c,bounds.s.c+20);c++){
        const header=normalizeImportHeader(cell(r,c)?.v);
        if(header==='matricule')matricule=c;
        if(header==='pneus')pneus=c;
      }
      if(matricule!==undefined&&pneus!==undefined){registrationCol=matricule;sizeCol=pneus;heading=r;break;}
    }
    if(heading<0)continue;
    for(let r=heading+1;r<=bounds.e.r;r++){
      const registration=registrationKey(cell(r,registrationCol)?.v);
      const [size]=extractSizes(trim(cell(r,sizeCol)?.v));
      if(!registration||!size)continue;
      if(!sizeByRegistration.has(registration))sizeByRegistration.set(registration,size);
    }
  }
  return sizeByRegistration;
}

function sourceDate(value,date1904){
  if(typeof value==='number'){
    const d=XLSX.SSF.parse_date_code(value,{date1904});
    if(!d)return null;
    value=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
  }
  const raw=trim(value);
  const french=raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const day=french?`${french[3]}-${french[2].padStart(2,'0')}-${french[1].padStart(2,'0')}`:raw;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const date=new Date(day);
  return !Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===day?day:null;
}

export function parseHistoricalTireWorkbook(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length>5*1024*1024||buffer[0]!==0x50||buffer[1]!==0x4b){
    throw new Error('Sélectionnez un classeur XLSX de 5 Mo maximum.');
  }
  const workbook=XLSX.read(buffer,{type:'buffer',sheetRows:maxRows+1,cellDates:false});
  const sheetName=workbook.SheetNames.find(name=>normalizeImportHeader(name)==='suivi pneus');
  const sheet=workbook.Sheets[sheetName];
  if(!sheet?.['!ref'])throw new Error('Feuille « Suivi Pneus » introuvable.');
  const bounds=XLSX.utils.decode_range(sheet['!ref']);
  if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>bounds.e.r){
    throw new Error(`Maximum ${maxRows} lignes dans la feuille « Suivi Pneus ».`);
  }
  const cell=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})];
  let heading=-1;
  let fields={};
  for(let r=bounds.s.r;r<=Math.min(bounds.e.r,bounds.s.r+24);r++){
    const headers=new Map();
    for(let c=bounds.s.c;c<=Math.min(bounds.e.c,bounds.s.c+99);c++)headers.set(normalizeImportHeader(cell(r,c)?.v),c);
    fields=Object.fromEntries(Object.entries(headings).map(([key,label])=>[key,headers.get(normalizeImportHeader(label))]));
    if(['registration','date','serial','position'].every(key=>fields[key]!==undefined)){heading=r;break;}
  }
  if(heading<0)throw new Error('Colonnes du suivi des pneus non reconnues.');
  const defaultSizes=readVehicleDefaultSizes(workbook);
  const rows=[];
  for(let r=heading+1;r<=bounds.e.r;r++){
    const cells=Object.fromEntries(Object.entries(fields).map(([key,c])=>[key,c===undefined?undefined:cell(r,c)]));
    if(!['registration','date','operation','brand','serial','position'].some(key=>trim(cells[key]?.v)))continue;
    const enteredSerial=cells.serial?.t==='n'&&/^\d+$/.test(cells.serial?.w??'')?cells.serial.w:cells.serial?.v;
    const data=Object.fromEntries(Object.entries(cells).map(([key,value])=>[key,text(value?.v)]));
    data.serial=text(enteredSerial);
    data.sheet=sheetName;
    data.row=r+1;
    data.vehicleDefaultSize=defaultSizes.get(registrationKey(cells.registration?.v))??null;
    const day=sourceDate(cells.date?.v,Boolean(workbook.Workbook?.WBProps?.date1904));
    const formulas=Object.entries(cells).filter(([,value])=>value?.f).map(([key])=>key);
    rows.push({data,day,formulas,key:`gadimat-pneus:${r+1}`});
  }
  if(!rows.length)throw new Error('Aucune ligne de pneumatique trouvée.');
  return rows;
}

export function canReadFullTireHistory(req){
  const {permissions=[],data_scope:scope={}}=req.moduleAccess??{};
  return permissions.includes('*')||(scope.allSites!==false&&!Array.isArray(scope.departmentIds));
}

const trailerCodePattern=/^(.+?)\s*\/\s*(\d{2,4}[-_]\d{1,2})$/;
const splitSingleSlashTrailer=value=>{
  const match=trim(value).toUpperCase().match(trailerCodePattern);
  return match?{vehiclePart:match[1],trailerCode:match[2].replace(/_/g,'-')}:null;
};

export function planTireHistory({rows,assets,tires,existing=[],aliases,today}){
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
  const bySerial=new Map();
  for(const tire of tires)if(tire.dot_serial){
    const key=serialKey(tire.dot_serial);
    bySerial.set(key,bySerial.has(key)?null:tire.id);
  }
  const booked=new Map(existing.map(row=>[row.historical_key,row.historical_data?.signature]));
  return rows.map(row=>{
    const changed=booked.has(row.key);
    const signature=createHash('sha256').update(JSON.stringify([row.data,row.day,row.formulas])).digest('hex');
    const data=row.data;
    const issues=[];
    if(row.formulas.length)issues.push('Cellule avec formule à vérifier');
    const serial=serialKey(data.serial);
    const serialOk=Boolean(serial)&&serial.length<=120&&/^[A-Z0-9][A-Z0-9./-]*$/.test(serial)&&/\d/.test(serial);
    if(!serialOk)issues.push(data.serial?'Numéro de série à vérifier':'Numéro de série absent');
    if(serialOk&&bySerial.has(serial)&&!bySerial.get(serial))issues.push('Numéro partagé par plusieurs pneus natifs');
    const day=row.day&&row.day<=(today??'9999-12-31')?row.day:null;
    if(!day)issues.push('Date à vérifier');
    const plate=normalizeImportRegistration(data.registration,aliases);
    const split=!plate.trailer?splitSingleSlashTrailer(data.registration):null;
    const trailerCode=plate.trailer??split?.trailerCode??null;
    const vehicleRegistration=plate.registration??(split?normalizeImportRegistration(split.vehiclePart,aliases).registration:null);
    const trailerMention=/plateau|remorque|\bsemi\b/i.test(`${data.position??''} ${data.operation??''}`)
      ||/(?:^|[\s/-])PL(?:[\s/-]|$)/i.test(data.position??'');
    const tractorMention=/\btracteur\b/i.test(data.position??'');
    const looksLikeTrailer=(trailerMention||Boolean(trailerCode))&&!tractorMention;
    const assetId=looksLikeTrailer
      ?(trailerCode?byTrailerCode.get(registrationKey(trailerCode))??null:null)
      :(vehicleRegistration?byPlate.get(vehicleRegistration)??null:null);
    if(!assetId)issues.push(looksLikeTrailer?'Semi-remorque à rattacher':'Actif à rattacher');
    if(data.position)issues.push('Position actuelle à confirmer');
    const sizes=extractSizes(`${data.reference??''} ${data.notes??''} ${data.brand??''}`);
    const fromDefault=!sizes.length&&data.vehicleDefaultSize?[data.vehicleDefaultSize]:[];
    const resolvedSizes=sizes.length?sizes:fromDefault;
    if(!sizes.length&&fromDefault.length)issues.push('Dimension par défaut du véhicule à confirmer');
    else if(resolvedSizes.length!==1)issues.push(resolvedSizes.length?'Dimensions contradictoires':'Dimension absente');
    if(changed&&booked.get(row.key)!==signature)issues.push('Ligne source modifiée depuis la reprise');
    const nonTire=/\bjante\b|\bplaquette\b/i.test(data.operation??'')&&!/\bpneu/i.test(data.operation??'');
    if(nonTire)issues.push('Intervention hors pneumatique');
    return {...row,day,signature,assetId,issues,duplicate:changed,
      serial:serialOk&&!(bySerial.has(serial)&&!bySerial.get(serial))&&!row.formulas.includes('serial')&&!nonTire?serial:null,
      existingTireId:bySerial.get(serial)??null,size:resolvedSizes.length===1?resolvedSizes[0]:null,brand:data.brand?.length<=120?data.brand:null,
      sourceAmount:decimal(data.amount),blocked:nonTire};
  });
}

export async function readTireHistoryPlan(client,rows){
  const aliases=await loadRegistrationAliases(client);
  const {rows:assets}=await client.query(`SELECT a.id,a.registration_number,c.code AS category_code
    FROM logistics_assets a JOIN logistics_asset_categories c ON c.id=a.category_id WHERE a.deleted_at IS NULL`);
  const {rows:tires}=await client.query('SELECT id,dot_serial FROM logistics_tires WHERE deleted_at IS NULL');
  const {rows:existing}=await client.query("SELECT historical_key,historical_data FROM logistics_tire_movements WHERE operation='historical'");
  const {rows:[calendar]}=await client.query("SELECT (NOW() AT TIME ZONE 'Africa/Casablanca')::date::text AS today");
  return planTireHistory({rows,assets,tires,existing,aliases,today:calendar.today});
}

export async function applyTireHistoryPlan(client,req,plan,fileName){
  const ids=new Map();
  const totals={tires:0,events:0};
  const candidates=plan.filter(row=>!row.blocked&&!row.duplicate);
  const groups=Map.groupBy(candidates.filter(row=>row.serial),row=>row.serial);
  for(const [serial,rows] of groups){
    const existing=rows.find(row=>row.existingTireId);
    if(existing){ids.set(serial,existing.existingTireId);continue;}
    const brands=[...new Set(rows.map(row=>row.brand?.toUpperCase()).filter(Boolean))];
    const sizes=[...new Set(rows.map(row=>row.size).filter(Boolean))];
    const internalId=`H-PNEU-${createHash('sha256').update(serial).digest('hex').slice(0,24)}`;
    const created=await client.query(`INSERT INTO logistics_tires
      (internal_id,brand,size,dot_serial,status,created_by,updated_by)
      VALUES ($1,$2,$3,$4,'historical',$5,$5) RETURNING *`,
    [internalId,brands.length===1?brands[0]:null,sizes.length===1?sizes[0]:null,serial,req.identity.id]);
    const [tire]=created.rows;
    ids.set(serial,tire.id);
    totals.tires++;
    await writeAudit(client,req,'tire.history_registered','tire',tire.id,null,tire,{source:fileName});
  }
  for(const row of candidates){
    const data={...row.data,occurredOn:row.day,sourceFile:fileName,issues:row.issues,formulas:row.formulas,
      signature:row.signature,amountObserved:row.sourceAmount};
    const {rows:[event]}=await client.query(`INSERT INTO logistics_tire_movements
      (tire_id,operation,occurred_at,created_by,historical_key,historical_asset_id,historical_data)
      VALUES ($1,'historical',$2::date::timestamp AT TIME ZONE 'Africa/Casablanca',$3,$4,$5,$6)
      ON CONFLICT (historical_key) DO NOTHING RETURNING id`,
    [row.serial?ids.get(row.serial)??null:null,row.day,req.identity.id,row.key,row.assetId,data]);
    if(!event)continue;
    totals.events++;
    await writeAudit(client,req,'tire.history_imported','tire_movement',event.id,null,null,{source:fileName,sheet:row.data.sheet,row:row.data.row});
  }
  return totals;
}
