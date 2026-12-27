import { htmlText, translate } from './i18n.js';

const MAX_PICKUP_TEXT_LENGTH = 200;

export function validatePickupTimes(raw) {
  if (typeof raw !== 'string') return { ok: false, errorKey: 'pickup_times_empty' };
  const value = raw.trim();
  if (!value) return { ok: false, errorKey: 'pickup_times_empty' };
  if (value.length > MAX_PICKUP_TEXT_LENGTH) return { ok: false, errorKey: 'pickup_too_long' };
  return { ok: true, value };
}

export function validatePickupNote(raw) {
  if (typeof raw !== 'string') return { ok: false, errorKey: 'pickup_note_empty' };
  const value = raw.trim();
  if (!value) return { ok: false, errorKey: 'pickup_note_empty' };
  if (value.length > MAX_PICKUP_TEXT_LENGTH) return { ok: false, errorKey: 'pickup_too_long' };
  return { ok: true, value };
}

export function formatPickupInfo(language, { times = null, note = null } = {}) {
  const timesValue = times
    ? htmlText(language, times)
    : translate(language, 'pickup_times_unset');
  const noteValue = note
    ? htmlText(language, note)
    : translate(language, 'pickup_note_unset');
  return [
    `<b>${translate(language, 'pickup_header')}</b>`,
    '',
    `<b>${translate(language, 'pickup_times_label')}</b>`,
    timesValue,
    '',
    `<b>${translate(language, 'pickup_note_label')}</b>`,
    noteValue,
    '',
    `<i>${translate(language, 'pickup_screen_footer')}</i>`,
  ].join('\n');
}
