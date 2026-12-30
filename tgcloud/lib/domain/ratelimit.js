export const RATE_LIMITS = Object.freeze({
  redeem: Object.freeze({ limit: 10, windowSeconds: 900 }),
  search: Object.freeze({ limit: 20, windowSeconds: 60 }),
  packageCreate: Object.freeze({ limit: 10, windowSeconds: 600 }),
  packagePickup: Object.freeze({ limit: 30, windowSeconds: 60 }),
  packageManage: Object.freeze({ limit: 20, windowSeconds: 60 }),
  support: Object.freeze({ limit: 10, windowSeconds: 600 }),
});

export function rateLimitKey(action, subjectId) {
  return `rl:${action}:${subjectId}`;
}

export async function checkRateLimit({ store, action, subjectId }) {
  const policy = RATE_LIMITS[action];
  if (!policy) return { allowed: false };
  const count = await store.incr(rateLimitKey(action, subjectId), 1, {
    ttl: policy.windowSeconds,
  });
  return { allowed: count <= policy.limit };
}
