import test from 'node:test';
import assert from 'node:assert/strict';

import { matchAliases, validateSearchQuery } from '../tgcloud/lib/domain/search.js';

test('validates search text within the UI_SPEC 2 to 50 character bounds', () => {
  assert.deepEqual(validateSearchQuery('  Ada  '), { ok: true, value: 'Ada' });
  assert.deepEqual(validateSearchQuery('ab'), { ok: true, value: 'ab' });
  assert.deepEqual(validateSearchQuery('x'.repeat(50)), { ok: true, value: 'x'.repeat(50) });
  for (const value of ['', ' a ', 'a', '   ', null, undefined, 42]) {
    assert.deepEqual(validateSearchQuery(value), { ok: false, errorKey: 'search_too_short' });
  }
  assert.deepEqual(validateSearchQuery('x'.repeat(51)), {
    ok: false,
    errorKey: 'search_too_long',
  });
});

test('matches any part of normalized aliases, folds diacritics, caps at 5, and marks duplicate names', () => {
  const aliases = [
    { id: 1, displayLabel: 'Müller', normalizedSearchLabel: 'muller', flat: 'Flat 1' },
    { id: 2, displayLabel: 'Müller', normalizedSearchLabel: 'muller', flat: 'Flat 2' },
    { id: 3, displayLabel: 'Muster', normalizedSearchLabel: 'muster', flat: 'Flat 3' },
    { id: 4, displayLabel: 'Ada', normalizedSearchLabel: 'ada', flat: 'Flat 4' },
    { id: 5, displayLabel: 'Mia', normalizedSearchLabel: 'mia', flat: 'Flat 5' },
    { id: 6, displayLabel: 'Max', normalizedSearchLabel: 'max', flat: 'Flat 6' },
    { id: 7, displayLabel: 'Mo', normalizedSearchLabel: 'mo', flat: 'Flat 7' },
  ];
  const matches = matchAliases(aliases, 'Muller', { limit: 5 });
  assert.deepEqual(matches.map((item) => item.id), [1, 2]);
  assert.equal(matches[0].showFlat, true);
  assert.equal(matches[1].showFlat, true);

  const prefixMatches = matchAliases(aliases, 'Mu', { limit: 5 });
  assert.deepEqual(prefixMatches.map((item) => item.id), [1, 2, 3]);
  assert.equal(prefixMatches[2].showFlat, false);

  const cappedMatches = matchAliases([
    ...aliases,
    { id: 8, displayLabel: 'Milo', normalizedSearchLabel: 'milo', flat: 'Flat 8' },
  ], 'm', { limit: 5 });
  assert.equal(cappedMatches.length, 5);

  const fullName = [
    { id: 11, displayLabel: 'Al John Panic', normalizedSearchLabel: 'al john panic', flat: 'Flat 11' },
    { id: 12, displayLabel: 'Müller', normalizedSearchLabel: 'muller', flat: 'Flat 12' },
  ];
  assert.deepEqual(matchAliases(fullName, 'pani').map((item) => item.id), [11]);
  assert.deepEqual(matchAliases(fullName, 'ohn pan').map((item) => item.id), [11]);
  assert.deepEqual(matchAliases(fullName, 'ller').map((item) => item.id), [12]);
});

test('matches legacy stored normalization and folds Arabic diacritics', () => {
  const legacy = [
    { id: 9, displayLabel: 'Müller', normalizedSearchLabel: 'mueller', flat: 'Flat 9' },
    { id: 10, displayLabel: 'مُحَمَّد', normalizedSearchLabel: 'محمد', flat: 'Flat 10' },
  ];
  assert.deepEqual(matchAliases(legacy, 'Muller').map((item) => item.id), [9]);
  assert.deepEqual(matchAliases(legacy, 'محمد').map((item) => item.id), [10]);
});

test('returns no matches for empty or overlong queries', () => {
  const aliases = [{ id: 1, displayLabel: 'Ada', normalizedSearchLabel: 'ada', flat: 'Flat 1' }];
  assert.deepEqual(matchAliases(aliases, ''), []);
  assert.deepEqual(matchAliases(aliases, 'Ada'), aliases.map((alias) => ({ ...alias, showFlat: false })));
});
