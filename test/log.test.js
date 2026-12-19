import test from 'node:test';
import assert from 'node:assert/strict';

import { serializeLog, writeLog } from '../tgcloud/lib/log.js';

test('serializes only allowlisted string fields', () => {
  const line = serializeLog('welcome_previewed', {
    chat_type: 'private',
    language: 'de',
    outcome: 'preview',
    error_name: 'BotApiError',
    operation: 'create',
    token: 'secret-token',
    requestId: 'sensitive-request-id',
    alias: 'Synthetic Name',
    plan_file_id: 'synthetic-plan-reference',
    planBlob: 'synthetic-plan-bytes',
    text: '/start secret-token',
    update: { update_id: 1 },
    chat: { id: 123 },
    error: new Error('sensitive details'),
    language_code: 'de',
  });

  assert.deepEqual(JSON.parse(line), {
    event: 'welcome_previewed',
    chat_type: 'private',
    language: 'de',
    outcome: 'preview',
    error_name: 'BotApiError',
    operation: 'create',
  });
  assert.equal(line.includes('secret-token'), false);
  assert.equal(line.includes('sensitive-request-id'), false);
  assert.equal(line.includes('Synthetic Name'), false);
  assert.equal(line.includes('synthetic-plan-reference'), false);
  assert.equal(line.includes('synthetic-plan-bytes'), false);
  assert.equal(line.includes('sensitive details'), false);
});

test('writes one JSON line to the supplied console sink', () => {
  const lines = [];
  const sink = { info: (line) => lines.push(line) };
  writeLog('message_ignored', { chat_type: 'group', outcome: 'ignored' }, sink);
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), {
    event: 'message_ignored',
    chat_type: 'group',
    outcome: 'ignored',
  });
});
