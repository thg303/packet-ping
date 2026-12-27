import { resolveLanguage } from './i18n.js';

export function addressLabelSource(row) {
  return {
    addressLabel: typeof row?.addressLabel === 'string' ? row.addressLabel : '',
    addressLabels: row?.addressLabels ?? null,
  };
}

export function addressLabelFor(language, source) {
  if (typeof source === 'string') return source;
  if (!source || typeof source !== 'object') return '';
  const resolved = resolveLanguage(language);
  const localized = source.addressLabels?.[resolved];
  if (typeof localized === 'string' && localized.length > 0) return localized;
  return typeof source.addressLabel === 'string' ? source.addressLabel : '';
}
