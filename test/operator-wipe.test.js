import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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

const { filterWipeTables } = await import('../tgcloud/tasks/operatorWipe.js');

test('wipes every application table by default', () => {
  const names = [
    'buildings',
    'members',
    'privacy_policy_settings',
    'operator_settings',
    'support_settings',
    'sqlite_sequence',
  ];
  assert.deepEqual(
    filterWipeTables(names),
    ['buildings', 'members', 'privacy_policy_settings', 'operator_settings', 'support_settings'],
  );
});

test('keeps settings tables when keepSettings is set', () => {
  const names = [
    'buildings',
    'members',
    'privacy_policy_settings',
    'operator_settings',
    'support_settings',
    'sqlite_sequence',
  ];
  assert.deepEqual(
    filterWipeTables(names, true),
    ['buildings', 'members'],
  );
});
