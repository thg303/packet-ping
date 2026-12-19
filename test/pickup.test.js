import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPickupInfo,
  parsePickupCommand,
  validatePickupNote,
  validatePickupTimes,
} from '../tgcloud/lib/domain/pickup.js';

function message({ text = '/pickup', type = 'private', languageCode = 'de' } = {}) {
  return {
    chat: { id: 123, type },
    from: { id: 456, language_code: languageCode },
    text,
  };
}

test('parses bare pickup command as a show request', () => {
  const expected = { kind: 'show', chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parsePickupCommand(message()), expected);
  assert.deepEqual(parsePickupCommand(message({ text: '  /pickup   ' })), expected);
});

test('parses free-text pickup times verbatim apart from outer whitespace', () => {
  assert.deepEqual(
    parsePickupCommand(message({ text: '  /pickup   Mo-Fr 18:00-20:00\nSa 10:00  ' })),
    {
      kind: 'set_times',
      chatId: 123,
      telegramUserId: 456,
      text: 'Mo-Fr 18:00-20:00\nSa 10:00',
    },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup  Mo  10-12' })),
    { kind: 'set_times', chatId: 123, telegramUserId: 456, text: 'Mo  10-12' },
  );
});

test('parses explicit clear for pickup times but keeps similar free text', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup clear' })), { kind: 'clear_times', ...base });
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup CLEAR' })), { kind: 'clear_times', ...base });
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup clear please' })),
    { kind: 'set_times', text: 'clear please', ...base },
  );
});

test('parses pickup notes separately and supports removing the note', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup note  Please   ring twice  ' })),
    { kind: 'set_note', text: 'Please   ring twice', ...base },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup NOTE clear' })),
    { kind: 'clear_note', ...base },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: '/pickup note clear please' })),
    { kind: 'set_note', text: 'clear please', ...base },
  );
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup note' })), { kind: 'invalid', ...base });
  assert.deepEqual(parsePickupCommand(message({ text: '/pickup note   ' })), { kind: 'invalid', ...base });
});

test('enforces the UI_SPEC 200-character bound for times and note', () => {
  const base = { chatId: 123, telegramUserId: 456 };
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup ${'x'.repeat(200)}` })),
    { kind: 'set_times', text: 'x'.repeat(200), ...base },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup ${'x'.repeat(201)}` })),
    { kind: 'invalid', ...base },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup note ${'x'.repeat(200)}` })),
    { kind: 'set_note', text: 'x'.repeat(200), ...base },
  );
  assert.deepEqual(
    parsePickupCommand(message({ text: `/pickup note ${'x'.repeat(201)}` })),
    { kind: 'invalid', ...base },
  );
});

test('formats pickup info with UI_SPEC copy and fallbacks', () => {
  assert.equal(
    formatPickupInfo('en', { times: 'Mon-Fri 18:00', note: 'Ring twice' }),
    'Your pickup info:\n\nBest times:\nMon-Fri 18:00\n\nNote:\nRing twice\n\nNeighbours holding a package for you see this.',
  );
  assert.equal(
    formatPickupInfo('en', { times: null, note: '' }),
    'Your pickup info:\n\nBest times:\nNot set yet.\n\nNote:\nNo note yet.\n\nNeighbours holding a package for you see this.',
  );
});

test('isolates mixed-direction pickup values in Arabic', () => {
  assert.equal(
    formatPickupInfo('ar', { times: 'Mo-Fr 18:00', note: 'Ring twice' }),
    'معلومات الاستلام الخاصة بك:\n\nأفضل الأوقات:\n\u2068Mo-Fr 18:00\u2069\n\nملاحظة:\n\u2068Ring twice\u2069\n\nالجيران الذين يحتفظون بطرودك يرون هذا.',
  );
});

test('validates pickup times and notes with UI_SPEC bounds and error keys', () => {
  assert.deepEqual(validatePickupTimes('  Mon-Fri 18:00  '), { ok: true, value: 'Mon-Fri 18:00' });
  assert.deepEqual(validatePickupTimes('x'.repeat(200)), { ok: true, value: 'x'.repeat(200) });
  for (const value of ['', '   ', null, undefined, 42]) {
    assert.deepEqual(validatePickupTimes(value), { ok: false, errorKey: 'pickup_times_empty' });
  }
  assert.deepEqual(validatePickupTimes('x'.repeat(201)), { ok: false, errorKey: 'pickup_too_long' });

  assert.deepEqual(validatePickupNote('  Ring twice  '), { ok: true, value: 'Ring twice' });
  assert.deepEqual(validatePickupNote('x'.repeat(200)), { ok: true, value: 'x'.repeat(200) });
  for (const value of ['', '   ', null, undefined, 42]) {
    assert.deepEqual(validatePickupNote(value), { ok: false, errorKey: 'pickup_note_empty' });
  }
  assert.deepEqual(validatePickupNote('x'.repeat(201)), { ok: false, errorKey: 'pickup_too_long' });
});

test('ignores groups, bot-suffixed commands, unrelated commands, and malformed shapes', () => {
  for (const value of [
    message({ type: 'group' }),
    message({ type: 'supergroup' }),
    message({ text: '/pickup@example_bot' }),
    message({ text: '/language' }),
    undefined,
    null,
    { chat: { id: 123, type: 'private' }, from: { id: 456 }, text: 42 },
    { chat: { id: '123', type: 'private' }, from: { id: 456 }, text: '/pickup' },
    { chat: { id: 123, type: 'private' }, text: '/pickup' },
  ]) {
    assert.equal(parsePickupCommand(value), null);
  }
});
