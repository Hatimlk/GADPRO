const canonicalBySpelling = new Map([
  ['FRISHTRANS', 'FRISH TRANS'],
  ['BERIF', 'BERIF'],
  ['BRIF', 'BERIF'],
  ['FREINFIX', 'FREIN FIX'],
  ['FREINFIXE', 'FREIN FIX'],
  ['MOKABIRTRANS', 'MOKABIR TRANS'],
  ['STEMOKABIRTRANSS', 'MOKABIR TRANS'],
]);

export function canonicalProviderName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  const spelling = name.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return canonicalBySpelling.get(spelling) ?? name;
}
