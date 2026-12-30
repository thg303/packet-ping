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

const {
  listAdminBuildings,
} = await import('../tgcloud/lib/operator/overview.js');
const {
  readOperatorSettings,
} = await import('../tgcloud/lib/operator/settings.js');

test('overview lists buildings, apartments, and household statuses for admin pickers', async () => {
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [
      { id: 1, buildingId: 1, provisioningKey: 'apt-01', floor: '1', addressLabel: 'Flat 1', status: 'active' },
      { id: 2, buildingId: 1, provisioningKey: 'apt-02', floor: '2', addressLabel: 'Flat 2', status: 'active' },
    ],
    households: [
      { id: 10, buildingId: 1, apartmentId: 1, status: 'active' },
      { id: 11, buildingId: 1, apartmentId: 2, status: 'pending' },
    ],
  });

  assert.deepEqual(await listAdminBuildings(), [{
    id: 1,
    buildingKey: 'pilot-building',
    status: 'active',
    apartments: [
      {
        id: 1,
        apartmentKey: 'apt-01',
        floor: '1',
        addressLabel: 'Flat 1',
        status: 'active',
        households: [{ id: 10, status: 'active' }],
      },
      {
        id: 2,
        apartmentKey: 'apt-02',
        floor: '2',
        addressLabel: 'Flat 2',
        status: 'active',
        households: [{ id: 11, status: 'pending' }],
      },
    ],
  }]);
});

test('settings service reads all four stored operator values', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer',
      organizerTelegramUsername: 'Organizer_1',
      organizerTelegramUserId: 900,
      updatedAt: new Date('2026-12-28T12:00:00.000Z'),
    }],
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-12-28T12:00:00.000Z'),
    }],
    support_settings: [{
      id: 1,
      groupChatId: -1001,
      updatedAt: new Date('2026-12-28T12:00:00.000Z'),
    }],
  });

  assert.deepEqual(await readOperatorSettings(), {
    privacyPolicyUrl: 'https://example.test/privacy',
    organizerContact: 'Organizer',
    organizerTelegramUsername: 'Organizer_1',
    organizerTelegramUserId: 900,
    supportGroupChatId: -1001,
  });
});
