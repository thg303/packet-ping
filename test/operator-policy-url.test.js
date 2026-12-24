import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk/db') {
      return {
        url: new URL('./helpers/runtimeSdkDb.js', import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { default: setPolicyUrl } = await import('../tgcloud/tasks/operatorPolicyUrl.js');

test('operator configures a validated policy URL without returning it', async () => {
  resetRuntimeDb({ privacy_policy_settings: [] });
  const url = 'https://resident.example/policy/opaque-path';

  const result = await setPolicyUrl({ privacyPolicyUrl: url });

  assert.deepEqual(result, { configured: true });
  assert.equal(runtimeTable('privacy_policy_settings')[0].privacyPolicyUrl, url);
});

test('operator rejects non-HTTPS policy URLs without changing the configured URL', async () => {
  resetRuntimeDb({
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://resident.example/policy/current',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  await assert.rejects(
    setPolicyUrl({ privacyPolicyUrl: 'http://resident.example/policy/unsafe' }),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'privacyPolicyUrl',
  );

  assert.equal(
    runtimeTable('privacy_policy_settings')[0].privacyPolicyUrl,
    'https://resident.example/policy/current',
  );
});
