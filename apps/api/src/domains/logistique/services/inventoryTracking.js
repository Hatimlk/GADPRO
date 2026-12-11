export function normalizeInventoryReference(value) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

export function inventoryBalance(openingQuantity, entries, exits) {
  return Number(openingQuantity || 0) + Number(entries || 0) - Number(exits || 0);
}

// Confirmed duplicate pairs in the G5 workbook. Identical issues elsewhere may be legitimate.
const g5DuplicateRows = [[417, 418, 'blcl', 35], [932, 933, 'brh15w40', 5]];

export function removeG5DuplicateMovements(sourceName, movements) {
  if (sourceName.toLowerCase() !== 'g5-2025-de-suivi-stock.xlsx') return movements;
  const omitted = new Set();
  for (const [firstRow, duplicateRow, reference, quantity] of g5DuplicateRows) {
    const matches = movement => movement.movementType === 'exit' && movement.quantity === quantity
      && normalizeInventoryReference(movement.reference) === reference;
    const first = movements.find(movement => movement.sourceRow === firstRow && matches(movement));
    const duplicate = movements.find(movement => movement.sourceRow === duplicateRow && matches(movement));
    if (first && duplicate && ['occurredOn', 'requester', 'vehicleRegistration', 'operationLabel', 'depot'].every(field => first[field] === duplicate[field])) {
      omitted.add(duplicate);
    }
  }
  return movements.filter(movement => !omitted.has(movement));
}
