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
    '<b>Your pickup info:</b>\n\n<b>Best times:</b>\nMon-Fri 18:00\n\n<b>Note:</b>\nRing twice\n\n<i>Neighbours holding a package for you see this.</i>',
  );
  assert.equal(
    formatPickupInfo('en', { times: null, note: '' }),
    '<b>Your pickup info:</b>\n\n<b>Best times:</b>\nNot set yet.\n\n<b>Note:</b>\nNo note yet.\n\n<i>Neighbours holding a package for you see this.</i>',
  );
});

test('escapes pickup values before inserting them into HTML text', () => {
  assert.equal(
    formatPickupInfo('en', { times: '<b>18:00</b> & later', note: 'Use <i>door</i>' }),
    '<b>Your pickup info:</b>\n\n<b>Best times:</b>\n&lt;b&gt;18:00&lt;/b&gt; &amp; later\n\n<b>Note:</b>\nUse &lt;i&gt;door&lt;/i&gt;\n\n<i>Neighbours holding a package for you see this.</i>',
  );
});

test('isolates mixed-direction pickup values in Arabic', () => {
  assert.equal(
    formatPickupInfo('ar', { times: 'Mo-Fr 18:00', note: 'Ring twice' }),
    '<b>معلومات الاستلام الخاصة بك:</b>\n\n<b>أفضل الأوقات:</b>\n\u2068Mo-Fr 18:00\u2069\n\n<b>ملاحظة:</b>\n\u2068Ring twice\u2069\n\n<i>الجيران الذين يحتفظون بطرودك يرون هذا.</i>',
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
