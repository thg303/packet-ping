import test from 'node:test';
import assert from 'node:assert/strict';

const { dedupeUpdate } = await import('../tgcloud/lib/domain/dedupe.js');

function createKv() {
  const entries = new Map();
  let addCalls = 0;
  let nowMs = 0;
  return {
    get addCalls() {
      return addCalls;
    },
    advance(seconds) {
      nowMs += seconds * 1000;
    },
    async add(key, value, options = {}) {
      addCalls += 1;
      const existing = entries.get(key);
      if (existing && existing.expiresAt > nowMs) return false;
      entries.set(key, {
        value,
        expiresAt: nowMs + (options.ttl ?? 0) * 1000,
      });
      return true;
    },
  };
}

test('duplicate update IDs are claimed once and released after the 24-hour window', async () => {
  const store = createKv();
  const first = await dedupeUpdate({ store, updateId: 7001 });
  const duplicate = await dedupeUpdate({ store, updateId: 7001 });

  assert.deepEqual(first, { duplicate: false, checked: true });
  assert.deepEqual(duplicate, { duplicate: true, checked: true });

  store.advance(24 * 60 * 60 - 1);
  assert.equal((await dedupeUpdate({ store, updateId: 7001 })).duplicate, true);

  store.advance(1);
  assert.equal((await dedupeUpdate({ store, updateId: 7001 })).duplicate, false);
});

test('different update IDs are tracked independently', async () => {
  const store = createKv();
  assert.equal((await dedupeUpdate({ store, updateId: 1 })).duplicate, false);
  assert.equal((await dedupeUpdate({ store, updateId: 2 })).duplicate, false);
  assert.equal((await dedupeUpdate({ store, updateId: 1 })).duplicate, true);
  assert.equal((await dedupeUpdate({ store, updateId: 2 })).duplicate, true);
});

test('missing or malformed update IDs skip de-duplication without touching the store', async () => {
  const store = createKv();
  for (const updateId of [undefined, null, '12', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(await dedupeUpdate({ store, updateId }), {
      duplicate: false,
      checked: false,
    });
  }
  assert.equal(store.addCalls, 0);
});

test('a repeated update cannot repeat a membership or package side effect', async () => {
  const store = createKv();
  let memberships = 0;
  let packages = 0;

  async function handleUpdate(updateId, effect) {
    if ((await dedupeUpdate({ store, updateId })).duplicate) return;
    effect();
  }

  await handleUpdate(9001, () => {
    memberships += 1;
    packages += 1;
  });
  await handleUpdate(9001, () => {
    memberships += 1;
    packages += 1;
  });

  assert.equal(memberships, 1);
  assert.equal(packages, 1);
});
