import { cache } from 'sdk';

import { checkRateLimit } from './domain/ratelimit.js';

export async function checkActionRateLimit(action, subjectId) {
  return checkRateLimit({ store: cache, action, subjectId });
}
