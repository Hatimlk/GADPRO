import crypto from 'node:crypto';
import { extname } from 'node:path';
import * as XLSX from 'xlsx';
import { canonicalProviderName } from './providerNames.js';

export const maximumImportBytes = 5 * 1024 * 1024;
export const maximumImportRows = 1000;

const field = (label, aliases = [], required = false) => ({ label, aliases, ...(required ? { required: true } : {}) });

export const importDefinitions = {
  assets: { label: 'Parc', fields: {
    fleetNumber: field('N° parc',['numero parc','n parc','fleet number','fleet_number'],true), registrationNumber: field('Immatriculation',['registration','matricule']), categoryCode: field('Code catégorie',['categorie','category','category code'],true), brand: field('Marque',['brand'],true), model: field('Modèle',['modele','model'],true), serialNumber: field('N° série',['numero serie','serial number']), vin: field('VIN',['chassis']), manufactureYear: field('Année',['annee','year']), acquisitionDate: field('Date acquisition',['acquisition date']), purchaseCost: field('Coût achat',['cout achat','purchase cost']), siteCode: field('Code site',['site','agence','branch'],true), departmentCode: field('Code service',['service','department']), currentMileage: field('Kilométrage',['kilometrage','mileage']), currentOperatingHours: field('Heures',['operating hours','hours']), fuelType: field('Carburant',['fuel type','type carburant']), status: field('Statut',['status']), notes: field('Notes',['commentaire']),
  }},
  fuel: { label: 'Carburant', fields: {
    fleetNumber: field('N° parc',['numero parc','n parc','fleet number','fleet_number'],true), occurredAt: field('Date et heure',['date','occurred at'],true), fuelType: field('Carburant',['fuel type','type carburant'],true), quantity: field('Quantité',['quantite','litres','quantity'],true), unitPrice: field('Prix unitaire',['unit price','prix litre'],true), meterType: field('Type compteur',['meter type','compteur'],true), meterReading: field('Valeur compteur',['meter reading','kilometrage','heures'],true), driverEmployeeId: field('Matricule conducteur',['conducteur','driver']), stationCode: field('Code station',['station']), receiptReference: field('Référence reçu',['recu','receipt']), notes: field('Notes',['commentaire']),
  }},
  spare_parts: { label: 'Pièces de rechange', fields: {
    sku: field('SKU',['reference','référence','code'],true), name: field('Désignation',['designation','nom','name'],true), category: field('Catégorie',['categorie','category']), unit: field('Unité',['unite','unit']), minimumQuantity: field('Stock minimum',['minimum','min stock']), reorderQuantity: field('Quantité réapprovisionnement',['reorder quantity','quantite reappro']), location: field('Emplacement',['location']), preferredProviderCode: field('Code fournisseur',['fournisseur','supplier code']), status: field('Statut',['status']), notes: field('Notes',['commentaire']),
  }},
  drivers: { label: 'Conducteurs', fields: {
    employeeIdentifier: field('Matricule conducteur',['matricule','employee id','identifiant'],true), fullName: field('Nom complet',['nom','conducteur','full name'],true), employeeStatus: field('Statut',['status']), professionalPhone: field('Téléphone professionnel',['telephone','phone']), professionalEmail: field('E-mail professionnel',['email','e mail']), licenseExpiryDate: field('Expiration permis',['date expiration permis','license expiry']), licenseCategories: field('Catégories permis',['categories permis','license categories']), notes: field('Notes',['commentaire']),
  }},
  providers: { label: 'Prestataires', fields: {
    supplierCode: field('Code fournisseur',['code prestataire','supplier code'],true), companyName: field('Raison sociale',['societe','prestataire','company name'],true), contactName: field('Contact principal',['contact']), phone: field('Téléphone',['telephone']), email: field('E-mail',['email']), address: field('Adresse',['address']), contractReference: field('Référence contrat',['contrat','contract reference']), contractStartsAt: field('Début contrat',['date debut contrat','contract start']), contractEndsAt: field('Fin contrat',['date fin contrat','contract end']), paymentTerms: field('Conditions de paiement',['paiement','payment terms']), status: field('Statut',['status']), specialtyCodes: field('Codes spécialités',['specialites','specialty codes']), notes: field('Notes',['commentaire']),
  }},
  historical_invoices: { label: 'Factures historiques', fields: {
    invoiceNumber: field('N° facture',['facture n','numero facture','n facture'],true),
    providerName: field('Fournisseur',['prestataire','raison sociale'],true),
    invoiceDate: field('Date',['date facture'],true),
    totalAmount: field('Montant',['montant total','montant ttc','total ttc','total'],true),
    orderReference: field('N° BC',['numero bc','bon de commande','n bon de commande']),
    deliveryReference: field('N° BL',['n bl','numero bl','bon de livraison']),
  }},
  historical_providers: { label: 'Fournisseurs du classeur de facturation', fields: {
    supplierCode: field('Code fournisseur',['code prestataire'],true),
    companyName: field('Raison sociale',['fournisseur'],true),
  }},
  maintenance_history: { label: 'Historique de maintenance', fields: {
    reference: field('Référence intervention',['reference','numero intervention'],true), fleetNumber: field('N° parc',['numero parc','fleet number'],true), maintenanceKind: field('Nature maintenance',['nature','maintenance kind']), category: field('Catégorie intervention',['categorie','type intervention'],true), issueDescription: field('Description',['description panne','operation'],true), priority: field('Priorité',['priorite']), providerCode: field('Code prestataire',['prestataire','supplier code']), reportedAt: field('Date déclaration',['date','reported at'],true), plannedStartAt: field('Début planifié',['planned start']), plannedEndAt: field('Fin planifiée',['planned end']), actualStartAt: field('Début réel',['actual start']), actualEndAt: field('Fin réelle',['actual end']), mileage: field('Kilométrage',['kilometrage','mileage']), operatingHours: field('Heures',['operating hours']), estimatedCost: field('Coût estimé',['cout estime','estimated cost']), actualCost: field('Coût réel',['cout reel','actual cost']), downtimeHours: field('Immobilisation heures',['downtime','heures immobilisation']), status: field('Statut',['status'],true), notes: field('Notes',['commentaire']),
  }},
};

export function normalizeImportHeader(value) { return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim(); }
export function suggestImportMapping(type,headers) { const definition=importDefinitions[type];if(!definition)return{};const normalized=new Map(headers.map(header=>[normalizeImportHeader(header),header]));const mapping={};for(const[key,target]of Object.entries(definition.fields)){for(const candidate of [target.label,key,...(target.aliases||[])]){const match=normalized.get(normalizeImportHeader(candidate));if(match){mapping[key]=match;break;}}}return mapping; }
export function validateImportMapping(type,headers,mapping) { const definition=importDefinitions[type];const errors=[];if(!definition)return['Type d’import inconnu.'];const headerSet=new Set(headers);for(const[key,value]of Object.entries(mapping||{})){if(!definition.fields[key])errors.push(`Champ cible inconnu : ${key}.`);else if(!headerSet.has(value))errors.push(`Colonne source introuvable : ${value}.`);}for(const[key,target]of Object.entries(definition.fields))if(target.required&&!mapping?.[key])errors.push(`Colonne obligatoire non associée : ${target.label}.`);return errors; }

const blank=value=>value===undefined||value===null||String(value).trim()==='';
const text=value=>blank(value)?null:String(value).trim();
const number=value=>{if(blank(value))return null;const parsed=Number(String(value).replace(/\s/g,'').replace(',','.'));return Number.isFinite(parsed)?parsed:NaN;};
const date=(value,dateTime=false)=>{if(blank(value))return null;if(value instanceof Date&&!Number.isNaN(value.valueOf()))return dateTime?value.toISOString():value.toISOString().slice(0,10);const parsed=new Date(value);if(Number.isNaN(parsed.valueOf()))return'INVALID';return dateTime?parsed.toISOString():parsed.toISOString().slice(0,10);};
const list=value=>blank(value)?[]:[...new Set(String(value).split(/[;,|]/).map(item=>item.trim().toLowerCase()).filter(Boolean))];
const unsafe=value=>typeof value==='string'&&/^[=+\-@]/.test(value.trim());

function invoiceDate(value) {
  if (value instanceof Date) return date(value);
  if (typeof value === 'number') {
    const parsed = (XLSX.SSF ?? XLSX.default.SSF).parse_date_code(value);
    if (!parsed) return 'INVALID';
    value = `${parsed.y}-${String(parsed.m).padStart(2,'0')}-${String(parsed.d).padStart(2,'0')}`;
  }
  if (blank(value)) return null;
  const french = String(value).trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const normalized = french ? `${french[3]}-${french[2].padStart(2,'0')}-${french[1].padStart(2,'0')}` : String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) && date(normalized) === normalized ? normalized : 'INVALID';
}

function invoiceAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) / 100 : NaN;
  const raw = String(value ?? '').trim().replace(/\s*DH$/iu,'').trim();
  if (!raw) return null;
  return /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(raw) ? number(raw) : NaN;
}

export function normalizeImportRow(type,raw,mapping) {
  const mapped={};const unsafeFields=[];for(const[key,header]of Object.entries(mapping)){const value=raw[header];if(unsafe(value))unsafeFields.push(key);mapped[key]=value;}
  let normalized;
  if(type==='historical_providers')return {
    normalized:{supplierCode:text(mapped.supplierCode),companyName:canonicalProviderName(mapped.companyName)||null},unsafeFields,
  };
  if(type==='historical_invoices')return {
    normalized:{
      invoiceNumber:text(mapped.invoiceNumber),providerName:canonicalProviderName(mapped.providerName)||null,
      invoiceDate:invoiceDate(mapped.invoiceDate),totalAmount:invoiceAmount(mapped.totalAmount),
      orderReference:text(mapped.orderReference),deliveryReference:text(mapped.deliveryReference),
    },unsafeFields,
  };
  if(type==='assets')normalized={fleetNumber:text(mapped.fleetNumber),registrationNumber:text(mapped.registrationNumber),categoryCode:text(mapped.categoryCode),brand:text(mapped.brand),model:text(mapped.model),serialNumber:text(mapped.serialNumber),vin:text(mapped.vin),manufactureYear:number(mapped.manufactureYear),acquisitionDate:date(mapped.acquisitionDate),purchaseCost:number(mapped.purchaseCost),siteCode:text(mapped.siteCode),departmentCode:text(mapped.departmentCode),currentMileage:number(mapped.currentMileage)??0,currentOperatingHours:number(mapped.currentOperatingHours)??0,fuelType:text(mapped.fuelType)?.toLowerCase()||null,status:text(mapped.status)?.toLowerCase()||'available',notes:text(mapped.notes)};
  else if(type==='fuel')normalized={fleetNumber:text(mapped.fleetNumber),occurredAt:date(mapped.occurredAt,true),fuelType:text(mapped.fuelType)?.toLowerCase()||null,quantity:number(mapped.quantity),unitPrice:number(mapped.unitPrice),meterType:text(mapped.meterType)?.toLowerCase()||null,meterReading:number(mapped.meterReading),driverEmployeeId:text(mapped.driverEmployeeId),stationCode:text(mapped.stationCode),receiptReference:text(mapped.receiptReference),notes:text(mapped.notes)};
  else if(type==='spare_parts')normalized={sku:text(mapped.sku),name:text(mapped.name),category:text(mapped.category),unit:text(mapped.unit)?.toLowerCase()||'piece',minimumQuantity:number(mapped.minimumQuantity)??0,reorderQuantity:number(mapped.reorderQuantity)??0,location:text(mapped.location),preferredProviderCode:text(mapped.preferredProviderCode),status:text(mapped.status)?.toLowerCase()||'active',notes:text(mapped.notes)};
  else if(type==='drivers')normalized={employeeIdentifier:text(mapped.employeeIdentifier),fullName:text(mapped.fullName),employeeStatus:text(mapped.employeeStatus)?.toLowerCase()||'active',professionalPhone:text(mapped.professionalPhone),professionalEmail:text(mapped.professionalEmail)?.toLowerCase()||null,licenseExpiryDate:date(mapped.licenseExpiryDate),licenseCategories:list(mapped.licenseCategories),notes:text(mapped.notes)};
  else if(type==='providers')normalized={supplierCode:text(mapped.supplierCode),companyName:canonicalProviderName(mapped.companyName)||null,contactName:text(mapped.contactName),phone:text(mapped.phone),email:text(mapped.email)?.toLowerCase()||null,address:text(mapped.address),contractReference:text(mapped.contractReference),contractStartsAt:date(mapped.contractStartsAt),contractEndsAt:date(mapped.contractEndsAt),paymentTerms:text(mapped.paymentTerms),status:text(mapped.status)?.toLowerCase()||'active',specialtyCodes:list(mapped.specialtyCodes),notes:text(mapped.notes)};
  else normalized={reference:text(mapped.reference),fleetNumber:text(mapped.fleetNumber),maintenanceKind:text(mapped.maintenanceKind)?.toLowerCase()||'corrective',category:text(mapped.category)?.toLowerCase()||null,issueDescription:text(mapped.issueDescription),priority:text(mapped.priority)?.toLowerCase()||'normal',providerCode:text(mapped.providerCode),reportedAt:date(mapped.reportedAt,true),plannedStartAt:date(mapped.plannedStartAt,true),plannedEndAt:date(mapped.plannedEndAt,true),actualStartAt:date(mapped.actualStartAt,true),actualEndAt:date(mapped.actualEndAt,true),mileage:number(mapped.mileage),operatingHours:number(mapped.operatingHours),estimatedCost:number(mapped.estimatedCost),actualCost:number(mapped.actualCost),downtimeHours:number(mapped.downtimeHours),status:text(mapped.status)?.toLowerCase()||null,notes:text(mapped.notes)};
  return { normalized, unsafeFields };
}

export function validateNormalizedImportRow(type,row) {
  const errors=[];const required=Object.entries(importDefinitions[type]?.fields||{}).filter(([,target])=>target.required).map(([key])=>key);for(const key of required)if(blank(row[key]))errors.push(`${importDefinitions[type].fields[key].label} est obligatoire.`);
  const nonNegative=(key,label)=>{if(row[key]!==null&&(!Number.isFinite(row[key])||row[key]<0))errors.push(`${label} doit être un nombre positif ou nul.`);};
  if(type==='historical_invoices'){
    const today=new Intl.DateTimeFormat('fr-CA',{timeZone:'Africa/Casablanca',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(row.invoiceDate==='INVALID'||row.invoiceDate&&row.invoiceDate>today)errors.push('Date de facture à revoir.');
    nonNegative('totalAmount','Le montant');
    if(row.totalAmount>=1e12)errors.push('Montant de facture hors plage.');
    if([row.invoiceNumber,row.orderReference,row.deliveryReference].some(value=>value?.length>120)
      ||row.providerName?.length>200)errors.push('Référence ou raison sociale trop longue.');
  }
  if(type==='historical_providers'&&(row.supplierCode?.length>80||row.companyName?.length>200)){
    errors.push('Code fournisseur ou raison sociale trop longue.');
  }
  if(type==='assets'){if(row.manufactureYear!==null&&(!Number.isInteger(row.manufactureYear)||row.manufactureYear<1900||row.manufactureYear>2200))errors.push('Année invalide.');for(const[key,label]of[['purchaseCost','Coût achat'],['currentMileage','Kilométrage'],['currentOperatingHours','Heures']])nonNegative(key,label);if(row.acquisitionDate==='INVALID')errors.push('Date d’acquisition invalide.');if(row.fuelType&&!['diesel','gasoline','electric','hybrid','lpg','other'].includes(row.fuelType))errors.push('Type de carburant invalide.');if(!['available','in_operation','under_maintenance','immobilized','out_of_service','sold','decommissioned'].includes(row.status))errors.push('Statut d’actif invalide.');}
  if(type==='fuel'){if(row.occurredAt==='INVALID')errors.push('Date de carburant invalide.');if(!['diesel','gasoline','electric','lpg','other'].includes(row.fuelType))errors.push('Type de carburant invalide.');if(!['odometer','hours'].includes(row.meterType))errors.push('Type de compteur invalide.');for(const[key,label]of[['quantity','Quantité'],['unitPrice','Prix unitaire']])if(!Number.isFinite(row[key])||row[key]<=0)errors.push(`${label} doit être strictement positif.`);nonNegative('meterReading','Valeur compteur');}
  if(type==='spare_parts'){if(!['piece','liter','kg','meter','set'].includes(row.unit))errors.push('Unité invalide.');if(!['active','inactive','obsolete'].includes(row.status))errors.push('Statut de pièce invalide.');nonNegative('minimumQuantity','Stock minimum');nonNegative('reorderQuantity','Quantité de réapprovisionnement');}
  if(type==='drivers'){if(String(row.employeeIdentifier||'').length>80||String(row.fullName||'').length>200||String(row.professionalPhone||'').length>40||String(row.professionalEmail||'').length>255||String(row.notes||'').length>5000)errors.push('Une valeur conducteur dépasse la longueur autorisée.');if(!['active','suspended','inactive','departed'].includes(row.employeeStatus))errors.push('Statut de conducteur invalide.');if(row.professionalEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.professionalEmail))errors.push('E-mail professionnel invalide.');if(row.licenseExpiryDate==='INVALID')errors.push('Date d’expiration du permis invalide.');if(row.licenseCategories.length>20||row.licenseCategories.some(value=>value.length>20))errors.push('Catégories de permis invalides ou trop nombreuses.');}
  if(type==='providers'){if(String(row.supplierCode||'').length>80||String(row.companyName||'').length>200||String(row.contactName||'').length>200||String(row.phone||'').length>40||String(row.email||'').length>255||String(row.address||'').length>2000||String(row.contractReference||'').length>120||String(row.paymentTerms||'').length>255||String(row.notes||'').length>5000)errors.push('Une valeur prestataire dépasse la longueur autorisée.');if(row.specialtyCodes.length>20)errors.push('Maximum 20 spécialités par prestataire.');if(!['active','suspended','inactive'].includes(row.status))errors.push('Statut de prestataire invalide.');if(row.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))errors.push('E-mail prestataire invalide.');if(row.contractStartsAt==='INVALID'||row.contractEndsAt==='INVALID')errors.push('Date de contrat invalide.');if(row.contractStartsAt&&row.contractEndsAt&&row.contractEndsAt<row.contractStartsAt)errors.push('La fin du contrat précède son début.');}
  if(type==='maintenance_history'){if(String(row.reference||'').length>40||String(row.issueDescription||'').length>10000||String(row.notes||'').length>5000)errors.push('Référence, description ou notes d’intervention trop longues.');if(!['corrective','preventive'].includes(row.maintenanceKind))errors.push('Nature de maintenance invalide.');if(!['mechanical','electrical','tire','bodywork','oil_change','inspection','breakdown','preventive_service','other'].includes(row.category))errors.push('Catégorie d’intervention invalide.');if(!['low','normal','high','critical'].includes(row.priority))errors.push('Priorité invalide.');if(!['requested','validated','planned','in_progress','completed','invoiced','closed','rejected','cancelled','waiting_parts','waiting_quote'].includes(row.status))errors.push('Statut d’intervention invalide.');for(const key of ['reportedAt','plannedStartAt','plannedEndAt','actualStartAt','actualEndAt'])if(row[key]==='INVALID')errors.push('Date d’intervention invalide.');if(row.plannedStartAt&&row.plannedEndAt&&row.plannedEndAt<row.plannedStartAt)errors.push('La fin planifiée précède le début.');if(row.actualStartAt&&row.actualEndAt&&row.actualEndAt<row.actualStartAt)errors.push('La fin réelle précède le début.');for(const[key,label]of[['mileage','Kilométrage'],['operatingHours','Heures'],['estimatedCost','Coût estimé'],['actualCost','Coût réel'],['downtimeHours','Immobilisation']])nonNegative(key,label);}
  return errors;
}

export function importMappingHash(mapping){const ordered=Object.fromEntries(Object.entries(mapping).sort(([a],[b])=>a.localeCompare(b)));return crypto.createHash('sha256').update(JSON.stringify(ordered)).digest('hex');}
export function importFileHash(buffer){return crypto.createHash('sha256').update(buffer).digest('hex');}

export function parseHistoricalInvoiceFile(file) {
  const extension=extname(String(file?.originalname||'')).toLowerCase();
  if(extension!=='.xlsx')return parseImportFile(file);
  if(!Buffer.isBuffer(file.buffer)||file.buffer.length>maximumImportBytes) {
    throw Object.assign(new Error('Le fichier dépasse 5 Mo ou est invalide.'),{code:'IMPORT_TOO_LARGE'});
  }
  if(file.buffer[0]!==0x50||file.buffer[1]!==0x4b) throw Object.assign(new Error('Signature XLSX invalide.'),{code:'IMPORT_SIGNATURE'});
  const workbook=XLSX.read(file.buffer,{type:'buffer',cellDates:true,sheetRows:10001});
  const headers=templateHeaders('historical_invoices');
  const definition=importDefinitions.historical_invoices.fields;
  const rows=[];
  for(const name of workbook.SheetNames){
    const sheet=workbook.Sheets[name];
    if(!sheet?.['!ref'])continue;
    const range=XLSX.utils.decode_range(sheet['!ref']);
    const cell=(r,c)=>sheet[XLSX.utils.encode_cell({r,c})];
    let mappedColumns=null;
    let heading=-1;
    const lastColumn=Math.min(range.e.c,range.s.c+99);
    for(let r=range.s.r;r<=Math.min(range.e.r,range.s.r+39);r++){
      const columns=new Map();
      for(let c=range.s.c;c<=lastColumn;c++){
        const header=String(cell(r,c)?.v??'').trim();
        if(header)columns.set(header,c);
      }
      const mapping=suggestImportMapping('historical_invoices',[...columns.keys()]);
      if(Object.entries(definition).some(([key,field])=>field.required&&!mapping[key]))continue;
      mappedColumns=Object.entries(definition).map(([key,field])=>[key,field.label,columns.get(mapping[key])]);
      heading=r;
      break;
    }
    if(!mappedColumns)continue;
    if(sheet['!fullref']&&XLSX.utils.decode_range(sheet['!fullref']).e.r>range.e.r) {
      throw Object.assign(new Error('La feuille dépasse 10 000 lignes.'),{code:'IMPORT_TOO_MANY_ROWS'});
    }
    for(let r=heading+1;r<=range.e.r;r++){
      const cells=mappedColumns.map(([key,label,c])=>[key,label,c===undefined?null:cell(r,c)]);
      if(!cells.some(([, ,entry])=>!blank(entry?.v)))continue;
      const data=Object.fromEntries(cells.map(([key,label,entry])=>[label,
        ['invoiceNumber','orderReference','deliveryReference'].includes(key)&&entry?.t==='n'
          ? entry.w??String(entry.v) : entry?.v??'',
      ]));
      data['Feuille source']=name;
      data['Ligne source']=r+1;
      const formulaFields=cells.filter(([, ,entry])=>Boolean(entry?.f)).map(([key])=>key);
      rows.push({rowNumber:rows.length+2,data,hasFormula:formulaFields.length>0,formulaFields,
        hasUnsafeCell:cells.some(([, ,entry])=>unsafe(entry?.v))});
      if(rows.length>maximumImportRows)throw Object.assign(new Error(`Maximum ${maximumImportRows} lignes par import.`),{code:'IMPORT_TOO_MANY_ROWS'});
    }
  }
  if(!rows.length)throw Object.assign(new Error('Aucune feuille de factures reconnue.'),{code:'IMPORT_HEADERS'});
  return {headers,rows};
}

export function parseHistoricalProviderFile(file) {
  const headers=templateHeaders('historical_providers');
  const invoices=parseHistoricalInvoiceFile(file);
  const mapping=suggestImportMapping('historical_invoices',invoices.headers);
  const suppliers=new Map();
  for(const row of invoices.rows){
    const rawName=row.data[mapping.providerName];
    const name=canonicalProviderName(rawName);
    if(!name||blank(row.data[mapping.invoiceNumber])||unsafe(rawName)||row.hasUnsafeCell)continue;
    const key=name.toLowerCase();
    if(!suppliers.has(key)){
      const code=`HIST-F-${crypto.createHash('sha256').update(key).digest('hex').slice(0,24)}`;
      suppliers.set(key,{rowNumber:suppliers.size+2,data:{
        [headers[0]]:code,[headers[1]]:name,'Feuille source':row.data['Feuille source'],
        'Ligne source':row.data['Ligne source'],
      },hasFormula:row.formulaFields?row.formulaFields.includes('providerName'):row.hasFormula,hasUnsafeCell:false});
    }
  }
  if(!suppliers.size)throw Object.assign(new Error('Aucun fournisseur identifié dans le fichier.'),{code:'IMPORT_EMPTY'});
  return {headers,rows:[...suppliers.values()]};
}

export function parseImportFile(file){const extension=extname(String(file?.originalname||'')).toLowerCase();if(!['.csv','.xlsx'].includes(extension))throw Object.assign(new Error('Seuls les fichiers CSV et XLSX sont acceptés.'),{code:'IMPORT_FILE_TYPE'});if(!Buffer.isBuffer(file?.buffer)||!file.buffer.length)throw Object.assign(new Error('Le fichier est vide.'),{code:'IMPORT_EMPTY'});if(file.buffer.length>maximumImportBytes)throw Object.assign(new Error('Le fichier dépasse 5 Mo.'),{code:'IMPORT_TOO_LARGE'});if(extension==='.xlsx'&&!(file.buffer[0]===0x50&&file.buffer[1]===0x4b))throw Object.assign(new Error('Signature XLSX invalide.'),{code:'IMPORT_SIGNATURE'});if(extension==='.csv'&&file.buffer.includes(0))throw Object.assign(new Error('Contenu CSV invalide.'),{code:'IMPORT_SIGNATURE'});const workbook=XLSX.read(file.buffer,{type:'buffer',cellDates:true,sheets:0});const sheet=workbook.Sheets[workbook.SheetNames[0]];if(!sheet)throw Object.assign(new Error('Aucune feuille lisible.'),{code:'IMPORT_EMPTY'});const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:true,blankrows:false});if(matrix.length<2)throw Object.assign(new Error('Le fichier doit contenir un en-tête et au moins une ligne.'),{code:'IMPORT_EMPTY'});if(matrix.length-1>maximumImportRows)throw Object.assign(new Error(`Maximum ${maximumImportRows} lignes par import.`),{code:'IMPORT_TOO_MANY_ROWS'});const headers=matrix[0].map(value=>String(value).trim());if(headers.length>100||headers.some(value=>!value)||new Set(headers).size!==headers.length)throw Object.assign(new Error('Les en-têtes doivent être uniques et non vides.'),{code:'IMPORT_HEADERS'});const formulaRows=new Set();for(const[address,cell]of Object.entries(sheet)){if(address[0]==='!'||!cell?.f)continue;const decoded=XLSX.utils.decode_cell(address);if(decoded.r>0)formulaRows.add(decoded.r+1);}const rows=matrix.slice(1).map((values,index)=>({rowNumber:index+2,data:Object.fromEntries(headers.map((header,column)=>[header,values[column]??''])),hasFormula:formulaRows.has(index+2),hasUnsafeCell:values.some(unsafe)}));return{headers,rows};}
export function templateHeaders(type){const definition=importDefinitions[type];return definition?Object.values(definition.fields).map(target=>target.label):[];}
