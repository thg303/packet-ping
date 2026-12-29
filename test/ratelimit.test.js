import test from 'node:test';
import assert from 'node:assert/strict';

const { RATE_LIMITS, checkRateLimit, rateLimitKey } = await import(
  '../tgcloud/lib/domain/ratelimit.js'
);

function createCache() {
  const counters = new Map();
  const calls = [];
  return {
    counters,
    calls,
    async incr(key, delta = 1, options = {}) {
      calls.push({ key, delta, options });
      const current = counters.get(key) ?? 0;
      const next = current + delta;
      counters.set(key, next);
      return next;
    },
  };
}

function consume(store, action, subjectId, times) {
  const results = [];
  for (let index = 0; index < times; index += 1) {
    results.push(checkRateLimit({ store, action, subjectId }));
  }
  return Promise.all(results);
}

test('defines limits for redemption, alias search, and package operations', () => {
  for (const action of ['redeem', 'search', 'packageCreate', 'packagePickup', 'packageManage']) {
    const policy = RATE_LIMITS[action];
    assert.ok(Number.isSafeInteger(policy.limit) && policy.limit > 0, action);
    assert.ok(Number.isSafeInteger(policy.windowSeconds) && policy.windowSeconds > 0, action);
    const key = rateLimitKey(action, 42);
    assert.match(key, /^[A-Za-z0-9_.:/-]{1,128}$/);
  }
});

test('allows up to the limit and rejects further attempts in the window', async () => {
  const store = createCache();
  const limit = RATE_LIMITS.search.limit;
  const results = await consume(store, 'search', 101, limit + 2);

  assert.equal(results.slice(0, limit).every((result) => result.allowed), true);
  assert.equal(results[limit].allowed, false);
  assert.equal(results[limit + 1].allowed, false);
  assert.equal(store.calls[0].key, 'rl:search:101');
  assert.deepEqual(store.calls[0].options, { ttl: RATE_LIMITS.search.windowSeconds });
  assert.equal(store.calls.every((call) => call.delta === 1), true);
});

test('tracks actions and subjects independently', async () => {
  const store = createCache();
  for (let index = 0; index < RATE_LIMITS.redeem.limit; index += 1) {
    await checkRateLimit({ store, action: 'redeem', subjectId: 7 });
  }
  assert.equal((await checkRateLimit({ store, action: 'redeem', subjectId: 7 })).allowed, false);
  assert.equal((await checkRateLimit({ store, action: 'redeem', subjectId: 8 })).allowed, true);
  assert.equal((await checkRateLimit({ store, action: 'search', subjectId: 7 })).allowed, true);
  assert.equal((await checkRateLimit({ store, action: 'packageCreate', subjectId: 7 })).allowed, true);
  assert.equal((await checkRateLimit({ store, action: 'packagePickup', subjectId: 7 })).allowed, true);
  assert.equal((await checkRateLimit({ store, action: 'packageManage', subjectId: 7 })).allowed, true);
});
