const COMBINING_DIACRITICS = /[\u0300-\u036f]/g;
const ARABIC_DIACRITICS = /[\u064b-\u065f\u0670\u06d6-\u06ed]/g;

export function normalizeAliasLabel(label) {
  if (typeof label !== 'string') return '';
  return label
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(COMBINING_DIACRITICS, '')
    .replace(ARABIC_DIACRITICS, '')
    .replaceAll('\u0640', '')
    .replace(/\s+/g, ' ')
    .trim();
}
