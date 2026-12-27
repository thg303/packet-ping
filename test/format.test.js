import test from 'node:test';
import assert from 'node:assert/strict';

import { formatHistoryTime, formatReceivedTime } from '../tgcloud/lib/domain/format.js';

test('formats received time in Europe/Berlin with weekday and HH:MM', () => {
  assert.equal(formatReceivedTime('en', new Date('2026-01-05T17:05:00Z')), 'Mon 18:05');
  assert.equal(formatReceivedTime('en', new Date('2026-07-05T17:05:00Z')), 'Sun 19:05');
  const german = formatReceivedTime('de', new Date('2026-01-05T17:05:00Z'));
  assert.ok(german.startsWith('Mo'));
  assert.ok(german.endsWith(' 18:05'));
  for (const language of ['de', 'en', 'ru', 'uk', 'tr', 'ar']) {
    const formatted = formatReceivedTime(language, new Date('2026-01-05T17:05:00Z'));
    assert.match(formatted, /^\S+ \d{2}:\d{2}$/, language);
    assert.ok(formatted.endsWith(' 18:05'), language);
  }
});

test('formats history times as a full Europe/Berlin date and HH:MM', () => {
  assert.equal(formatHistoryTime('en', new Date('2026-01-05T17:05:00Z')), '05.01.2026 18:05');
  assert.equal(formatHistoryTime('de', new Date('2026-07-05T17:05:00Z')), '05.07.2026 19:05');
});
