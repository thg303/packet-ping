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

const { default: operatorSupportGroup } = await import('../tgcloud/tasks/operatorSupportGroup.js');
const { getSupportGroupChatId } = await import('../tgcloud/lib/store/supportSettings.js');

test('operator configures and clears the support group chat id', async () => {
  resetRuntimeDb({ support_settings: [] });

  assert.deepEqual(await operatorSupportGroup({ supportGroupChatId: -100123 }), { configured: true });
  assert.equal(await getSupportGroupChatId(), -100123);
  assert.equal(runtimeTable('support_settings')[0].groupChatId, -100123);

  assert.deepEqual(await operatorSupportGroup({ supportGroupChatId: null }), { configured: true });
  assert.equal(await getSupportGroupChatId(), null);
});

test('operator rejects invalid support group chat ids', async () => {
  resetRuntimeDb({
    support_settings: [{ id: 1, groupChatId: -100123, updatedAt: new Date() }],
  });

  for (const supportGroupChatId of [0, 123, -1.5, '-100123', undefined]) {
    await assert.rejects(
      operatorSupportGroup({ supportGroupChatId }),
      (error) => error.code === 'INVALID_INPUT' && error.field === 'supportGroupChatId',
      String(supportGroupChatId),
    );
  }
  assert.equal(await getSupportGroupChatId(), -100123);
});
