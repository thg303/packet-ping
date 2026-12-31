import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { resetRuntimeDb, runtimeTable } from './helpers/runtimeSdkDb.js';
import { resetRuntimeSdk } from './helpers/runtimeSdk.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'sdk') {
      return {
        url: new URL('./helpers/runtimeSdk.js', import.meta.url).href,
        shortCircuit: true,
      };
    }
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
  issueDelegatedInvitation,
  prepareInvitations,
  processInvitation,
} = await import('../tgcloud/lib/store/invitations.js');
const { default: operatorInvite } = await import('../tgcloud/tasks/operatorInvite.js');
const { issueInvitations } = await import('../tgcloud/lib/operator/invitations.js');

function apartmentTables(extraHouseholds = []) {
  return {
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments: [
      {
        id: 1,
        buildingId: 1,
        provisioningKey: 'apt-01',
        floor: '1',
        addressLabel: 'Example flat',
        status: 'active',
      },
      {
        id: 2,
        buildingId: 1,
        provisioningKey: 'apt-02',
        floor: '2',
        addressLabel: 'Second flat',
        status: 'active',
      },
    ],
    households: extraHouseholds,
    invitations: [],
    members: [],
  };
}

test('operator invitation fails closed when the organizer Telegram username is unset', async () => {
  resetRuntimeDb({
    ...apartmentTables(),
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });
  resetRuntimeSdk();

  await assert.rejects(
    operatorInvite({
      buildingKey: 'pilot-building',
      requestId: 'r1',
      replace: false,
      apartmentKeys: ['apt-01'],
    }),
    (error) => error.code === 'ORGANIZER_USERNAME_MISSING',
  );
  assert.equal(runtimeTable('invitations').length, 0);
  assert.equal(runtimeTable('households').length, 0);
});

test('operator invitation issues when the organizer Telegram username is configured', async () => {
  resetRuntimeDb({
    ...apartmentTables(),
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });
  resetRuntimeSdk();
  const output = [];
  const originalLog = console.log;
  console.log = (line) => output.push(line);
  let result;
  try {
    result = await operatorInvite({
      buildingKey: 'pilot-building',
      requestId: 'r1',
      replace: false,
      apartmentKeys: ['apt-01'],
    });
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(result, { outcomes: ['issued'] });
  assert.equal(runtimeTable('invitations').length, 1);
  assert.ok(output.some((line) => line.includes('PAKETPING_INVITATION_V1')));
});

test('operator invitation without apartmentKeys issues for every active apartment', async () => {
  resetRuntimeDb({
    ...apartmentTables(),
    apartments: [
      ...apartmentTables().apartments,
      {
        id: 3,
        buildingId: 1,
        provisioningKey: 'apt-inactive',
        floor: '3',
        addressLabel: 'Inactive flat',
        status: 'inactive',
      },
    ],
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });
  resetRuntimeSdk();

  const result = await issueInvitations({
    buildingKey: 'pilot-building',
    requestId: 'all-1',
    replace: false,
  });

  assert.deepEqual(result.outcomes, ['issued', 'issued']);
  assert.equal(result.printables.length, 2);
  assert.match(result.printables[0], /Verteilung: pilot-building \/ apt-01/);
  assert.match(result.printables[1], /Verteilung: pilot-building \/ apt-02/);
  assert.equal(runtimeTable('invitations').length, 2);
});

test('shared invitation service returns printables without printing to stdout', async () => {
  resetRuntimeDb({
    ...apartmentTables(),
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });
  resetRuntimeSdk();
  const printed = [];
  const originalLog = console.log;
  console.log = (line) => printed.push(line);
  let result;
  try {
    result = await issueInvitations({
      buildingKey: 'pilot-building',
      requestId: 'r-service',
      replace: false,
      apartmentKeys: ['apt-01'],
    });
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(result.outcomes, ['issued']);
  assert.equal(result.printables.length, 1);
  assert.match(result.printables[0], /PAKETPING_INVITATION_V1/);
  assert.match(result.printables[0], /https:\/\/t\.me\/paketping_test_bot\?start=/);
  assert.deepEqual(printed, []);
});

test('operator apartment invitation reserves a pending household and is idempotent', async () => {
  resetRuntimeDb(apartmentTables());
  resetRuntimeSdk();
  const input = {
    buildingKey: 'pilot-building',
    requestId: 'r1',
    replace: false,
    apartmentKeys: ['apt-01'],
  };

  const prepared = await prepareInvitations(input);
  assert.equal(prepared[0].action, 'issue');
  assert.equal(prepared[0].apartmentKey, 'apt-01');

  const first = await processInvitation(prepared[0], { requestId: 'r1', replace: false });
  assert.equal(first.kind, 'issued');
  assert.equal(first.token.length, 22);
  assert.equal(runtimeTable('households').length, 1);
  assert.equal(runtimeTable('households')[0].status, 'pending');
  assert.equal(runtimeTable('households')[0].apartmentId, 1);
  assert.equal(runtimeTable('invitations')[0].apartmentId, 1);
  assert.equal(runtimeTable('invitations')[0].purpose, 'bootstrap');

  const retry = await processInvitation(prepared[0], { requestId: 'r1', replace: false });
  assert.deepEqual(retry, { kind: 'already_processed' });
  assert.equal(runtimeTable('households').length, 1);
  assert.equal(runtimeTable('invitations').length, 1);

  const preparedSecond = await prepareInvitations({ ...input, requestId: 'r2' });
  assert.equal(preparedSecond[0].action, 'already_issued');
});

test('operator replacement revokes the open apartment invitation and its pending household', async () => {
  resetRuntimeDb(apartmentTables());
  resetRuntimeSdk();
  const preparedFirst = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r1',
    replace: false,
    apartmentKeys: ['apt-01'],
  });
  await processInvitation(preparedFirst[0], { requestId: 'r1', replace: false });

  const preparedReplace = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r2',
    replace: true,
    apartmentKeys: ['apt-01'],
  });
  assert.equal(preparedReplace[0].action, 'replace');
  const replaced = await processInvitation(preparedReplace[0], {
    requestId: 'r2',
    replace: true,
  });

  assert.equal(replaced.kind, 'replaced');
  const invitations = runtimeTable('invitations');
  assert.equal(invitations.length, 1);
  assert.equal(invitations[0].requestId, 'r2');
  assert.equal(invitations[0].revokedAt ?? null, null);
  const households = runtimeTable('households');
  assert.equal(households.length, 1);
  assert.equal(households[0].id, invitations[0].householdId);
});

test('a new apartment invitation after acceptance can create another household in the same apartment', async () => {
  resetRuntimeDb(apartmentTables());
  resetRuntimeSdk();
  const firstPrepare = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r1',
    replace: false,
    apartmentKeys: ['apt-01'],
  });
  await processInvitation(firstPrepare[0], { requestId: 'r1', replace: false });
  const firstInvitation = runtimeTable('invitations')[0];
  firstInvitation.consumedAt = new Date();
  runtimeTable('households')[0].status = 'active';

  const secondPrepare = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r2',
    replace: false,
    apartmentKeys: ['apt-01'],
  });
  assert.equal(secondPrepare[0].action, 'issue');
  const second = await processInvitation(secondPrepare[0], { requestId: 'r2', replace: false });
  assert.equal(second.kind, 'issued');
  assert.equal(runtimeTable('households').length, 2);
  assert.deepEqual(
    runtimeTable('households').map((household) => household.apartmentId),
    [1, 1],
  );
});

test('an expired open invitation does not block a new apartment invitation', async () => {
  resetRuntimeDb({
    ...apartmentTables([{
      id: 10,
      buildingId: 1,
      apartmentId: 1,
      status: 'pending',
    }]),
    invitations: [{
      id: 1,
      householdId: 10,
      apartmentId: 1,
      requestId: 'old',
      tokenDigest: 'old',
      purpose: 'bootstrap',
      expiresAt: new Date('2026-01-01T00:00:00Z'),
      consumedAt: null,
      revokedAt: null,
    }],
  });
  resetRuntimeSdk();
  const prepared = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'new',
    replace: false,
    apartmentKeys: ['apt-01'],
  });
  assert.equal(prepared[0].action, 'issue');
  const result = await processInvitation(prepared[0], { requestId: 'new', replace: false });
  assert.equal(result.kind, 'issued');
});

test('operator apartment invitations enforce the per-apartment household cap', async () => {
  const households = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    buildingId: 1,
    apartmentId: 1,
    status: 'active',
  }));
  resetRuntimeDb(apartmentTables(households));
  resetRuntimeSdk();
  const prepared = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r1',
    replace: false,
    apartmentKeys: ['apt-01'],
  });

  await assert.rejects(
    processInvitation(prepared[0], { requestId: 'r1', replace: false }),
    (error) => error.code === 'HOUSEHOLD_LIMIT_REACHED',
  );
  assert.equal(runtimeTable('households').length, 20);
});

test('operator apartment invitations enforce the building household cap', async () => {
  const apartments = Array.from({ length: 26 }, (_, index) => ({
    id: index + 1,
    buildingId: 1,
    provisioningKey: `apt-${index + 1}`,
    floor: '1',
    addressLabel: `Flat ${index + 1}`,
    status: 'active',
  }));
  const households = [];
  let id = 1;
  for (let apartmentId = 1; apartmentId <= 25; apartmentId += 1) {
    for (let count = 0; count < 20; count += 1) {
      households.push({
        id,
        buildingId: 1,
        apartmentId,
        status: 'active',
      });
      id += 1;
    }
  }
  resetRuntimeDb({
    buildings: [{ id: 1, provisioningKey: 'pilot-building', status: 'active' }],
    apartments,
    households,
    invitations: [],
    members: [],
  });
  resetRuntimeSdk();
  const prepared = await prepareInvitations({
    buildingKey: 'pilot-building',
    requestId: 'r1',
    replace: false,
    apartmentKeys: ['apt-26'],
  });

  await assert.rejects(
    processInvitation(prepared[0], { requestId: 'r1', replace: false }),
    (error) => error.code === 'HOUSEHOLD_LIMIT_REACHED',
  );
});

test('delegated invitation records its apartment for scoping', async () => {
  resetRuntimeDb({
    ...apartmentTables([{
      id: 10,
      buildingId: 1,
      apartmentId: 1,
      status: 'active',
    }]),
    members: [{
      id: 5,
      telegramUserId: 500,
      privateChatId: 500,
      householdId: 10,
      buildingId: 1,
      status: 'active',
      language: 'en',
      notificationsPausedAt: null,
    }],
  });
  resetRuntimeSdk();
  const member = runtimeTable('members')[0];
  const issued = await issueDelegatedInvitation({ member, now: new Date('2026-06-01T00:00:00Z') });
  assert.equal(issued.ok, true);
  assert.equal(runtimeTable('invitations')[0].purpose, 'delegated');
  assert.equal(runtimeTable('invitations')[0].apartmentId, 1);
});

function partialFailureTables() {
  const households = Array.from({ length: 20 }, (_, index) => ({
    id: index + 10,
    buildingId: 1,
    apartmentId: 2,
    status: 'active',
  }));
  return {
    ...apartmentTables(households),
    privacy_policy_settings: [{
      id: 1,
      privacyPolicyUrl: 'https://example.test/privacy',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      organizerTelegramUsername: 'Organizer_1',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  };
}

test('shared invitation service attaches partial printables when a later apartment fails', async () => {
  resetRuntimeDb(partialFailureTables());
  resetRuntimeSdk();

  await assert.rejects(
    issueInvitations({
      buildingKey: 'pilot-building',
      requestId: 'r-partial',
      replace: false,
      apartmentKeys: ['apt-01', 'apt-02'],
    }),
    (error) => {
      assert.equal(error.code, 'HOUSEHOLD_LIMIT_REACHED');
      assert.deepEqual(error.outcomes, ['issued']);
      assert.equal(error.printables.length, 1);
      assert.match(error.printables[0], /PAKETPING_INVITATION_V1/);
      return true;
    },
  );
  assert.equal(runtimeTable('invitations').length, 1);
});

test('operator invitation CLI prints partial printables before rethrowing', async () => {
  resetRuntimeDb(partialFailureTables());
  resetRuntimeSdk();
  const output = [];
  const originalLog = console.log;
  console.log = (line) => output.push(line);
  try {
    await assert.rejects(
      operatorInvite({
        buildingKey: 'pilot-building',
        requestId: 'r-cli-partial',
        replace: false,
        apartmentKeys: ['apt-01', 'apt-02'],
      }),
      (error) => error.code === 'HOUSEHOLD_LIMIT_REACHED',
    );
  } finally {
    console.log = originalLog;
  }

  assert.equal(runtimeTable('invitations').length, 1);
  assert.ok(output.some((line) => line.includes('PAKETPING_INVITATION_V1')));
});
