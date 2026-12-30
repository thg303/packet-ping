import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb } from './helpers/runtimeSdkDb.js';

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

const { default: showSettings } = await import('../tgcloud/tasks/operatorSettings.js');

test('returns the stored privacy URL, organizer contact, organizer username, and organizer id', async () => {
  resetRuntimeDb({
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      organizerTelegramUserId: 7001,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  assert.deepEqual(await showSettings(), {
    privacyPolicyUrl: 'https://example.test/privacy',
    organizerContact: 'Organizer, organizer@example.test',
    organizerTelegramUsername: 'Organizer_1',
    organizerTelegramUserId: 7001,
    supportGroupChatId: null,
  });
});

test('returns nulls when nothing is configured', async () => {
  resetRuntimeDb({ privacy_policy_settings: [], operator_settings: [] });

  assert.deepEqual(await showSettings(), {
    privacyPolicyUrl: null,
    organizerContact: null,
    organizerTelegramUsername: null,
    organizerTelegramUserId: null,
    supportGroupChatId: null,
  });
});
