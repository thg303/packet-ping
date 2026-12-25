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

const { default: setContact } = await import('../tgcloud/tasks/operatorContact.js');
const { getOrganizerContact } = await import('../tgcloud/lib/store/operatorSettings.js');

test('operator configures a validated organizer contact without returning it', async () => {
  resetRuntimeDb({ operator_settings: [] });
  const contact = 'Organizer, organizer@example.test';

  const result = await setContact({ organizerContact: contact });

  assert.deepEqual(result, { configured: true });
  assert.equal(runtimeTable('operator_settings')[0].organizerContact, contact);
});

test('operator rejects empty or overlong organizer contact without changing the stored value', async () => {
  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });

  await assert.rejects(
    setContact({ organizerContact: '   ' }),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'organizerContact',
  );
  await assert.rejects(
    setContact({ organizerContact: 'c'.repeat(201) }),
    (error) => error.code === 'INVALID_INPUT' && error.field === 'organizerContact',
  );

  assert.equal(
    runtimeTable('operator_settings')[0].organizerContact,
    'Organizer, organizer@example.test',
  );
});

test('reads a null organizer contact when none is configured', async () => {
  resetRuntimeDb({ operator_settings: [] });
  assert.equal(await getOrganizerContact(), null);

  resetRuntimeDb({
    operator_settings: [{
      id: 1,
      organizerContact: 'Organizer, organizer@example.test',
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    }],
  });
  assert.equal(await getOrganizerContact(), 'Organizer, organizer@example.test');
});
