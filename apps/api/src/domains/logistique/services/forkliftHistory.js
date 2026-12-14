import { createHash } from 'node:crypto';
import XLSX from 'xlsx';
import { normalizeImportHeader } from './imports.js';
import { parseInterventionCost, defaultInterventionCostLimit } from './importQuality.js';
import { historyReference } from './nativeHistory.js';
import { writeAudit } from './audit.js';

const trim=value=>String(value??'').trim();
const key=value=>normalizeImportHeader(value);
const serialKey=value=>trim(value).toUpperCase().replace(/\s+/g,'');
const sha=value=>createHash('sha256').update(value).digest('hex');
const isSerial=value=>/^[A-Z0-9-]{5,100}$/.test(value)&&/\d/.test(value);
const internalNumber=value=>trim(value).match(/(?:N(?:°|O)?\s*\.?\s*|\/)(\d{1,4})(?:\b|$)/i)?.[1]
  ?? trim(value).match(/^\d{1,4}$/)?.[0]??null;
const cleanSite=value=>{
  const site=key(value);
  if(/\bport\b/.test(site))return'PORT';
  const code=site.match(/\bg\s*([1-5])\b/)?.[1];
  return code?`G${code}`:null;
};

function dateValue(value,date1904){
  if(typeof value==='number'){
    const d=XLSX.SSF.parse_date_code(value,{date1904});
    if(!d)return null;
    value=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
  }
  const raw=trim(value);
  const french=raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const day=french?`${french[3]}-${french[2].padStart(2,'0')}-${french[1].padStart(2,'0')}`:raw;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const d=new Date(day);
  return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===day?day:null;
}

export function parseForkliftWorkbook(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length>5*1024*1024||buffer[0]!==0x50||buffer[1]!==0x4b){
    throw new Error('Classeur XLSX de 5 Mo maximum attendu.');
  }
  const book=XLSX.read(buffer,{type:'buffer',cellDates:false,sheetRows:4001});
  const result=[];
  const menuName=book.SheetNames.find(name=>key(name)==='menu');
  const menu=book.Sheets[menuName];
  const metadata=[];
  if(menu?.['!ref']){
    const range=XLSX.utils.decode_range(menu['!ref']);
    for(let row=0;row<=range.e.r;row++){
      const value=c=>menu[XLSX.utils.encode_cell({r:row,c})]?.v;
      const type=trim(value(2)),site=cleanSite(value(3)),serial=serialKey(value(5));
      if(!type||!site||!isSerial(serial))continue;
      metadata.push({type,site,serial,number:internalNumber(type),driver:trim(value(4))});
    }
  }
  const summaryName=book.SheetNames.find(name=>key(name)==='chariots');
  const summary=book.Sheets[summaryName];
  if(summary?.['!ref']){
    const range=XLSX.utils.decode_range(summary['!ref']);
    for(let row=range.s.r;row<=range.e.r;row++){
      const value=c=>summary[XLSX.utils.encode_cell({r:row,c})]?.v;
      const type=trim(value(0)),site=cleanSite(value(2)),serial=serialKey(value(3));
      if(!type||!site||!isSerial(serial))continue;
      metadata.push({type,site,serial,number:internalNumber(value(4)),driver:trim(value(1))});
    }
  }
  for(const sheetName of book.SheetNames){
    const sheet=book.Sheets[sheetName];
    if(!sheet?.['!ref']||sheetName===menuName||sheetName===summaryName)continue;
    const bounds=XLSX.utils.decode_range(sheet['!ref']);
    const cell=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})];
    const value=(r,c)=>cell(r,c)?.v;
    const headings={type:'type',driver:'conducteur',site:'depot',serial:'ref',number:'n',date:'date',
      description:'etat du vehicule',hours:'compteur',cost:'montant'};
    let header=-1,columns={};
    for(let row=bounds.s.r;row<=Math.min(bounds.e.r,bounds.s.r+19);row++){
      const labels=new Map();
      for(let c=bounds.s.c;c<=Math.min(bounds.e.c,bounds.s.c+49);c++)labels.set(key(value(row,c)),c);
      columns=Object.fromEntries(Object.entries(headings).map(([name,label])=>[name,labels.get(label)]));
      if(['type','site','serial','date','description','cost'].every(name=>columns[name]!==undefined)){header=row;break;}
    }
    if(header<0)continue;
    if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>bounds.e.r)throw new Error('Une feuille dépasse 4 000 lignes.');
    const read=(r,field)=>columns[field]===undefined?undefined:value(r,columns[field]);
    const detail=header+1;
    const type=trim(read(detail,'type'));
    if(!type)continue;
    const operations=[];
    for(let row=detail;row<=bounds.e.r;row++){
      const description=trim(read(row,'description'));
      const rawCost=read(row,'cost');
      const rawDate=read(row,'date');
      if(!description&&!trim(rawDate)&&!trim(rawCost))continue;
      if(/^(?:date d acq|total\b)/.test(key(description)))continue;
      const day=dateValue(rawDate,Boolean(book.Workbook?.WBProps?.date1904));
      const hours=read(row,'hours');
      const formulas=['date','description','cost','hours'].filter(field=>columns[field]!==undefined&&cell(row,columns[field])?.f);
      const source={sheet:sheetName,row:row+1,description,rawCost:rawCost??null,rawDate:rawDate??null,hours:hours??null,formulas};
      operations.push({...source,day});
    }
    result.push({sheet:sheetName,row:detail+1,type,serial:serialKey(read(detail,'serial')),
      number:internalNumber(read(detail,'number'))??internalNumber(sheetName),sheetNumber:internalNumber(sheetName),
      site:cleanSite(read(detail,'site')),
      driver:trim(read(detail,'driver')),operations});
  }
  if(!result.length)throw new Error('Aucune fiche de chariot reconnue.');
  return {machines:result,metadata};
}

export function prepareForkliftPlan(book,{sites,category,assets,drivers,links,today,costLimit=defaultInterventionCostLimit,resolutions=new Map()}){
  const siteMap=new Map(sites.map(site=>[site.code.toUpperCase(),site.id]));
  const history=new Map(links.map(link=>[link.source_key,link.source_signature]));
  const plan=book.machines.map(machine=>{
    const model=key(machine.type).split(' ')[0];
    const serialMatch=book.metadata.filter(row=>isSerial(machine.serial)&&row.serial===machine.serial);
    const numberMatch=book.metadata.filter(row=>machine.number&&row.number===machine.number);
    const brandMatch=book.metadata.filter(row=>!machine.serial&&!machine.number&&model&&key(row.type).split(' ')[0]===model);
    const matches=[...new Set([...serialMatch,...numberMatch,...brandMatch])];
    const serials=[...new Set([...matches.map(row=>row.serial),isSerial(machine.serial)?machine.serial:null].filter(Boolean))];
    const serial=serials.length===1?serials[0]:null;
    const sitesCollected=[...new Set([machine.site,...matches.map(row=>row.site)].filter(Boolean))];
    const existing=assets.filter(row=>serial&&serialKey(row.serial_number)===serial);
    const resolution=serial?resolutions.get(serial):null;
    const resolvedSite=resolution&&sitesCollected.includes(resolution.resolved_site_code)?resolution.resolved_site_code:null;
    const reasons=[];
    if(!serials.length)reasons.push('Numéro de série absent ou incomplet');
    if(serials.length>1||machine.sheetNumber&&machine.number&&machine.sheetNumber!==machine.number
      ||matches.some(row=>row.number&&machine.number&&row.number!==machine.number))reasons.push('Identité contradictoire dans le classeur');
    if(machine.type.length>120)reasons.push('Libellé du chariot trop long');
    if(sitesCollected.length>1&&!resolvedSite)reasons.push('Sites contradictoires dans le classeur');
    const siteCode=resolvedSite??(sitesCollected.length===1?sitesCollected[0]:null);
    const siteId=siteMap.get(siteCode)??null;
    const fleetNumber=serial?`CHAR-${serial.length<=75?serial:sha(serial).slice(0,24)}`:null;
    if(!siteId&&sitesCollected.length<=1)reasons.push(siteCode?`Site ${siteCode} indisponible`:'Site à confirmer');
    if(!category)reasons.push('Catégorie chariot indisponible');
    if(existing.length>1||existing.length===1&&existing[0].category_id!==category)reasons.push('Actif natif ambigu ou incompatible');
    if(existing.length===1&&siteId&&existing[0].site_id!==siteId)reasons.push('Site différent dans le parc natif');
    if(!existing.length&&fleetNumber&&assets.some(row=>row.fleet_number===fleetNumber))reasons.push('Numéro de parc déjà utilisé');
    const driverName=key(machine.driver);
    const exactDrivers=drivers.filter(driver=>driverName.includes(' ')&&key(driver.full_name)===driverName);
    const candidate=exactDrivers.length===1?exactDrivers[0]:null;
    const driverIssue=driverName&&matches.some(row=>refDriverConflict(machine.driver,row.driver))
      ? 'Conducteurs différents selon les feuilles'
      : driverName&&!candidate?'Identité du conducteur à confirmer':null;
    const operations=machine.operations.map(operation=>{
      const sourceKey=`chariots:${machine.sheet}:${operation.row}`;
      const signature=sha(JSON.stringify([serial,siteCode,operation]));
      const isPreventive=/\bvidange\b/i.test(operation.description);
      const parsed=parseInterventionCost(operation.rawCost);
      const issues=[];
      if(!operation.description)issues.push('Travaux non renseignés');
      if(!operation.day||operation.day>today)issues.push('Date à vérifier');
      if(operation.formulas.length)issues.push('Cellule avec formule à vérifier');
      if(parsed.reason||parsed.amount>costLimit)issues.push('Coût à vérifier');
      if(history.has(sourceKey)&&history.get(sourceKey)!==signature)issues.push('Ligne source modifiée depuis la reprise');
      return {...operation,sourceKey,signature,reference:historyReference('CHAR',sourceKey),
        amount:parsed.amount,isPreventive,duplicate:history.has(sourceKey),issues};
    });
    return {...machine,serial,siteCode,siteId,category,sourceSites:sitesCollected,sourceSerials:serials,existingAssetId:existing[0]?.id??null,
      fleetNumber,reasons,operations,siteResolutionNote:resolvedSite?resolution.note:null,
      driverCandidate:driverIssue?null:candidate?.full_name??null,driverIssue};
  });
  for(const rows of Map.groupBy(plan.filter(machine=>machine.serial),machine=>machine.serial).values()){
    if(rows.length>1)for(const row of rows)row.reasons.push('Plusieurs fiches détaillées pour ce numéro de série');
  }
  return plan;
}

function refDriverConflict(left,right){return Boolean(key(left)&&key(right)&&key(left)!==key(right));}

export async function loadForkliftPlan(client,book){
  const {rows:sites}=await client.query('SELECT id,code FROM logistics_sites WHERE active=true AND deleted_at IS NULL');
  const {rows:[category]}=await client.query("SELECT id FROM logistics_asset_categories WHERE code='forklift' AND active=true AND deleted_at IS NULL");
  const {rows:assets}=await client.query('SELECT id,fleet_number,serial_number,category_id,site_id FROM logistics_assets WHERE deleted_at IS NULL');
  const {rows:drivers}=await client.query('SELECT full_name FROM logistics_drivers WHERE active=true AND deleted_at IS NULL');
  const {rows:links}=await client.query('SELECT source_key,source_signature FROM logistics_forklift_history_links');
  const {rows:resolutionRows}=await client.query('SELECT serial_number,resolved_site_code,note FROM logistics_forklift_contradiction_resolutions');
  const resolutions=new Map(resolutionRows.map(row=>[row.serial_number,row]));
  const {rows:[cfg]}=await client.query(`SELECT (NOW() AT TIME ZONE 'Africa/Casablanca')::date::text AS today,
    (SELECT value FROM logistics_module_settings WHERE key='imports.intervention_cost_review_threshold') AS cost_limit`);
  return prepareForkliftPlan(book,{sites,category:category?.id,assets,drivers,links,today:cfg.today,costLimit:cfg.cost_limit??defaultInterventionCostLimit,resolutions});
}

export async function applyForkliftPlan(client,req,plan,filename){
  const totals={assets:0,interventions:0};
  for(const machine of plan.filter(row=>!row.reasons.length)){
    let assetId=machine.existingAssetId;
    if(!assetId){
      const [brand,...type]=machine.type.split(/\s+/);
      const {rows:[asset]}=await client.query(`INSERT INTO logistics_assets
        (fleet_number,category_id,brand,model,serial_number,site_id,status,notes,created_by,updated_by)
        VALUES ($1,$2,$3,$4,$5,$6,'inventory_review',$7,$8,$8) RETURNING *`,
      [machine.fleetNumber,machine.category,brand,type.join(' ')||brand,machine.serial,machine.siteId,
        `Classeur chariots · ${machine.sheet}${machine.number?` · Chariot n° ${machine.number}`:''}`,req.identity.id]);
      assetId=asset.id;
      totals.assets++;
      await writeAudit(client,req,'forklift.history_asset_created','asset',assetId,null,asset,{filename,sheet:machine.sheet,row:machine.row});
    }
    for(const row of machine.operations.filter(entry=>!entry.duplicate&&!entry.issues.length)){
      const {rows:[intervention]}=await client.query(`INSERT INTO logistics_maintenance_interventions
        (reference,asset_id,maintenance_kind,category,issue_description,requester_user_id,reported_at,
         actual_end_at,actual_cost,status,origin,created_by,updated_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7::date::timestamp AT TIME ZONE 'Africa/Casablanca',
          $7::date::timestamp AT TIME ZONE 'Africa/Casablanca',$8,'closed','import',$6,$6) RETURNING id,reported_at`,
      [row.reference,assetId,row.isPreventive?'preventive':'corrective',row.isPreventive?'oil_change':'other',
        row.description,req.identity.id,row.day,row.amount]);
      await client.query('INSERT INTO logistics_forklift_history_links(source_key,source_signature,intervention_id) VALUES ($1,$2,$3)',
        [row.sourceKey,row.signature,intervention.id]);
      await client.query(`INSERT INTO logistics_intervention_status_history(intervention_id,to_status,changed_by,changed_at,reason)
        VALUES ($1,'closed',$2,$3,'Reprise du journal des chariots')`,[intervention.id,req.identity.id,intervention.reported_at]);
      await writeAudit(client,req,'forklift.history_intervention_created','intervention',intervention.id,null,null,
        {filename,sheet:row.sheet,row:row.row,assetId});
      totals.interventions++;
    }
  }
  return totals;
}
