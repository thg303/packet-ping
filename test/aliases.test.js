import test from 'node:test';
import assert from 'node:assert/strict';

import { canRemoveAlias } from '../tgcloud/lib/domain/aliases.js';
import { normalizeAliasLabel } from '../tgcloud/lib/domain/normalize.js';

test('normalizes alias search labels for case, spaces, and German diacritics', () => {
  assert.equal(normalizeAliasLabel('  Familie   Müller '), 'familie muller');
  assert.equal(normalizeAliasLabel('ÄÖÜ'), 'aou');
  assert.equal(normalizeAliasLabel('Muller'), normalizeAliasLabel('Müller'));
  assert.equal(normalizeAliasLabel('Straße'), normalizeAliasLabel('STRASSE'));
  assert.equal(normalizeAliasLabel('José\tGarcía\n'), 'jose garcia');
  assert.equal(normalizeAliasLabel('   '), '');
  assert.equal(normalizeAliasLabel(null), '');
});

test('protects aliases backed by Telegram members from removal', () => {
  assert.equal(canRemoveAlias({ id: 1, memberId: null }), true);
  assert.equal(canRemoveAlias({ id: 2 }), true);
  assert.equal(canRemoveAlias({ id: 3, memberId: 4 }), false);
  assert.equal(canRemoveAlias(null), false);
});
