export function normalizeInventoryReference(value) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

export function inventoryBalance(openingQuantity, entries, exits) {
  return Number(openingQuantity || 0) + Number(entries || 0) - Number(exits || 0);
}

// Une ligne n'est un doublon que si les 8 champs qui la décrivent sont tous identiques
// à une autre ligne du même import : date, référence, type de mouvement, quantité,
// demandeur, matricule, opération, dépôt. Une correspondance partielle n'en est pas un.
function strictMovementKey(movement) {
  const field = value => String(value ?? '').trim().toLowerCase();
  return [movement.occurredOn ?? '', normalizeInventoryReference(movement.reference), movement.movementType,
    Number(movement.quantity), field(movement.requester), field(movement.vehicleRegistration),
    field(movement.operationLabel), field(movement.depot)].join('|');
}

export function partitionStrictDuplicates(movements) {
  const seen = new Map();
  const kept = [];
  const duplicates = [];
  for (const movement of movements) {
    const key = strictMovementKey(movement);
    if (seen.has(key)) duplicates.push(movement);
    else { seen.set(key, movement); kept.push(movement); }
  }
  return { kept, duplicates };
}

export function movementTotalsByReference(movements) {
  const totals = new Map();
  for (const movement of movements) {
    const reference = normalizeInventoryReference(movement.reference);
    const entry = totals.get(reference) ?? { entries: 0, exits: 0 };
    entry[movement.movementType === 'entry' ? 'entries' : 'exits'] += Number(movement.quantity);
    totals.set(reference, entry);
  }
  return totals;
}
