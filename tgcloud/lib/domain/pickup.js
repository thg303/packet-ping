import { isolateMixedDirection, translate } from './i18n.js';

const PICKUP_COMMAND = /^\/pickup(?:[ \t\r\n]+([\s\S]*))?$/;
const PICKUP_NOTE_COMMAND = /^note(?:[ \t\r\n]+([\s\S]*))?$/i;
const MAX_PICKUP_TEXT_LENGTH = 200;

export function parsePickupCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;

  const match = PICKUP_COMMAND.exec(message.text.trim());
  if (!match) return null;

  const base = { chatId: message.chat.id, telegramUserId: message.from.id };
  const text = match[1]?.trim() ?? '';
  if (!text) return { kind: 'show', ...base };
  if (text.toLowerCase() === 'clear') return { kind: 'clear_times', ...base };

  const noteMatch = PICKUP_NOTE_COMMAND.exec(text);
  if (noteMatch) {
    const note = noteMatch[1]?.trim() ?? '';
    if (!note) return { kind: 'invalid', ...base };
    if (note.toLowerCase() === 'clear') return { kind: 'clear_note', ...base };
    if (note.length > MAX_PICKUP_TEXT_LENGTH) return { kind: 'invalid', ...base };
    return { kind: 'set_note', text: note, ...base };
  }

  if (text.length > MAX_PICKUP_TEXT_LENGTH) return { kind: 'invalid', ...base };
  return { kind: 'set_times', text, ...base };
}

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
