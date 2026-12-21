import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPickupInfo,
  validatePickupNote,
  validatePickupTimes,
} from '../tgcloud/lib/domain/pickup.js';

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
