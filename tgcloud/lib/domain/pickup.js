import { isolateMixedDirection, translate } from './i18n.js';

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
    ? isolateMixedDirection(language, times)
    : translate(language, 'pickup_times_unset');
  const noteValue = note
    ? isolateMixedDirection(language, note)
    : translate(language, 'pickup_note_unset');
  return [
    translate(language, 'pickup_header'),
    '',
    translate(language, 'pickup_times_label'),
    timesValue,
    '',
    translate(language, 'pickup_note_label'),
    noteValue,
    '',
    translate(language, 'pickup_screen_footer'),
  ].join('\n');
}
