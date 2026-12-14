import { canonicalProviderName } from './providerNames.js';
import { writeAudit } from './audit.js';

const normalizeKey = value => String(value ?? '').trim().toLowerCase();
const providerKey = value => normalizeKey(canonicalProviderName(value));
export const invoiceKey = (provider, number) => JSON.stringify([providerKey(provider), normalizeKey(number)]);

export function canImportHistoricalInvoices(req) {
  const { permissions = [], data_scope: scope = {} } = req.moduleAccess ?? {};
  return permissions.includes('*') || (permissions.includes('invoices.create')
    && scope.allSites !== false && !Array.isArray(scope.departmentIds));
}

export function canImportHistoricalProviders(req) {
  const permissions=req.moduleAccess?.permissions??[];
  return permissions.includes('*')||permissions.includes('providers.create');
}

export async function resolveCurrentProvider(client,name) {
  const { rows }=await client.query('SELECT id,company_name FROM logistics_service_providers WHERE deleted_at IS NULL');
  return rows.filter(row=>providerKey(row.company_name)===providerKey(name));
}

export async function applyHistoricalProvider(client,req,row,action) {
  if(!canImportHistoricalProviders(req))throw new Error('Création de fournisseurs non autorisée.');
  if(action!=='create')throw new Error('Un fournisseur existant doit être ignoré.');
  if((await resolveCurrentProvider(client,row.companyName)).length)throw new Error('Raison sociale déjà présente.');
  const {rows:[provider]}=await client.query(`INSERT INTO logistics_service_providers
    (supplier_code,company_name,created_by,updated_by) VALUES ($1,$2,$3,$3) RETURNING *`,
  [row.supplierCode,row.companyName,req.identity.id]);
  await writeAudit(client,req,'provider.history_imported','provider',provider.id,null,provider);
  return provider.id;
}

export async function loadHistoricalInvoiceReferences(client) {
  const { rows: providers } = await client.query(`SELECT id,company_name FROM logistics_service_providers
    WHERE deleted_at IS NULL AND status='active'`);
  const { rows: invoices } = await client.query('SELECT id,provider_id,supplier_invoice_number FROM logistics_invoices');
  const byName = new Map();
  for (const row of providers) {
    const key = providerKey(row.company_name);
    const matches = byName.get(key) ?? [];
    matches.push(row.id);
    byName.set(key,matches);
  }
  const duplicates = new Map(invoices.map(row => [invoiceKey(row.provider_id,row.supplier_invoice_number),row.id]));
  return { byName, duplicates };
}

export function resolveHistoricalInvoice(row, refs, req) {
  if (!canImportHistoricalInvoices(req)) {
    return { errors:['Import de factures hors de votre périmètre.'],resolved:{},duplicateId:null };
  }
  const matches = refs.byName.get(providerKey(row.providerName)) ?? [];
  if (matches.length !== 1) {
    return { errors:[matches.length ? 'Plusieurs fournisseurs correspondent à cette raison sociale.' : 'Fournisseur inconnu ou inactif.'],
      resolved:{},duplicateId:null };
  }
  const [providerId] = matches;
  return { errors:[],resolved:{providerId},duplicateId:refs.duplicates.get(invoiceKey(providerId,row.invoiceNumber)) ?? null };
}

export async function applyHistoricalInvoice(client, req, row, action) {
  if (!canImportHistoricalInvoices(req)) throw new Error('Import de factures hors de votre périmètre.');
  if (action !== 'create') throw new Error('Un doublon de facture historique doit être ignoré.');
  const provider = await client.query(`SELECT id FROM logistics_service_providers
    WHERE id=$1 AND status='active' AND deleted_at IS NULL FOR SHARE`,[row.providerId]);
  if (!provider.rowCount) throw new Error('Le fournisseur est devenu inactif ou indisponible.');
  const { rows:[invoice] } = await client.query(`INSERT INTO logistics_invoices
    (supplier_invoice_number,provider_id,invoice_date,total_amount,status,external_order_reference,external_delivery_reference,
     created_by,updated_by)
    VALUES ($1,$2,$3,$4,'historical',$5,$6,$7,$7) RETURNING *`,
  [row.invoiceNumber,row.providerId,row.invoiceDate,row.totalAmount,row.orderReference,row.deliveryReference,req.identity.id]);
  await writeAudit(client,req,'invoice.history_imported','invoice',invoice.id,null,invoice);
  return invoice.id;
}
