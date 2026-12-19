import test from 'node:test';
import assert from 'node:assert/strict';

import { validateMemberAlias } from '../tgcloud/lib/domain/onboarding.js';

test('trims a valid member alias within the UI_SPEC bound', () => {
  assert.deepEqual(validateMemberAlias('  Ada  '), { ok: true, value: 'Ada' });
  assert.deepEqual(validateMemberAlias('x'.repeat(50)), { ok: true, value: 'x'.repeat(50) });
});

test('rejects empty and overlong member aliases with UI_SPEC error keys', () => {
  for (const value of ['', '   ', '\n\t', null, undefined, 42]) {
    assert.deepEqual(validateMemberAlias(value), { ok: false, errorKey: 'name_error_empty' });
  }
  assert.deepEqual(validateMemberAlias('x'.repeat(51)), {
    ok: false,
    errorKey: 'name_error_too_long',
  });
});
