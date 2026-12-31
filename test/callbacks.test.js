import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatCallbackData,
  formatSupportViewCallback,
  parseCallbackData,
} from '../tgcloud/lib/domain/callbacks.js';

test('parses simple UI_SPEC callbacks', () => {
  for (const key of [
    'consent:yes',
    'menu:main',
    'hist:open',
    'pkg:new',
    'pkg:home',
    'pkg:mine',
    'pkg:planback',
    'hh:open',
    'hh:add',
    'hh:invite',
    'hh:edit',
    'hh:remove',
    'times:open',
    'times:edit',
    'times:note',
    'acct:open',
    'acct:pause',
    'acct:resume',
    'acct:delete',
    'legal:open',
  ]) {
    const [area, action] = key.split(':');
    assert.deepEqual(parseCallbackData(key), { key, area, action }, key);
  }
  for (const key of [
    'adm:home',
    'adm:close',
    'adm:cancel',
    'adm:back',
    'adm:settings',
    'adm:provision',
    'adm:invite',
    'adm:plan',
    'adm:revoke',
    'adm:alias',
    'adm:provadd',
    'adm:provreview',
    'adm:provconfirm',
    'adm:provdiscard',
    'adm:provkeep',
    'adm:invdone',
    'adm:invissue',
    'adm:invreplace',
    'adm:revconfirm',
    'adm:aliaslist',
    'adm:aliascreate',
    'adm:aliasrename',
    'adm:aliasdelete',
    'adm:aliasconfirm',
  ]) {
    assert.equal(parseCallbackData(key)?.key, key, key);
  }
});

test('parses callbacks carrying a numeric id', () => {
  assert.deepEqual(parseCallbackData('pkg:for:42'), {
    key: 'pkg:for',
    area: 'pkg',
    action: 'for',
    id: 42,
  });
  assert.deepEqual(parseCallbackData('pkg:picked:7'), {
    key: 'pkg:picked',
    area: 'pkg',
    action: 'picked',
    id: 7,
  });
  assert.deepEqual(parseCallbackData('pkg:plan:7'), {
    key: 'pkg:plan',
    area: 'pkg',
    action: 'plan',
    id: 7,
  });
  assert.deepEqual(parseCallbackData('hh:edit:12'), {
    key: 'hh:edit',
    area: 'hh',
    action: 'edit',
    id: 12,
  });
  assert.deepEqual(parseCallbackData('hh:rm:3'), {
    key: 'hh:rm',
    area: 'hh',
    action: 'rm',
    id: 3,
  });
  assert.deepEqual(parseCallbackData('hist:received:2'), {
    key: 'hist:received',
    area: 'hist',
    action: 'received',
    id: 2,
  });
  assert.deepEqual(parseCallbackData('hist:held:1'), {
    key: 'hist:held',
    area: 'hist',
    action: 'held',
    id: 1,
  });
  for (const [data, key, action] of [
    ['pkg:held:1', 'pkg:held', 'held'],
    ['pkg:edit:7', 'pkg:edit', 'edit'],
    ['pkg:cancel:7', 'pkg:cancel', 'cancel'],
    ['pkg:cancelok:7', 'pkg:cancelok', 'cancelok'],
    ['pkg:reassign:42', 'pkg:reassign', 'reassign'],
  ]) {
    assert.deepEqual(parseCallbackData(data), {
      key, area: 'pkg', action, id: Number(data.split(':')[2]),
    });
  }
  for (const key of ['adm:sfield', 'adm:bld', 'adm:apt', 'adm:al']) {
    assert.deepEqual(parseCallbackData(`${key}:12`), {
      key,
      area: 'adm',
      action: key.slice(4),
      id: 12,
    });
  }
});

test('parses callbacks carrying a keyword suffix', () => {
  assert.deepEqual(parseCallbackData('onboarding:flat:confirm'), {
    key: 'onboarding:flat:confirm',
    area: 'onboarding',
    action: 'flat',
    flag: 'confirm',
  });
  assert.deepEqual(parseCallbackData('onboarding:name:back'), {
    key: 'onboarding:name:back',
    area: 'onboarding',
    action: 'name',
    flag: 'back',
  });
  assert.deepEqual(parseCallbackData('times:note:rm'), {
    key: 'times:note:rm',
    area: 'times',
    action: 'note',
    flag: 'rm',
  });
  assert.deepEqual(parseCallbackData('acct:delete:confirm'), {
    key: 'acct:delete:confirm',
    area: 'acct',
    action: 'delete',
    flag: 'confirm',
  });
});

test('rejects unknown, malformed, overlong, and non-string callback data', () => {
  for (const value of [
    '',
    'consent:no',
    'onboarding:flat:rm',
    'pkg:for:0',
    'pkg:for:abc',
    'pkg:for:-1',
    'pkg:for:999999999999999999999',
    'pkg:held:0',
    'pkg:edit:abc',
    'pkg:cancel:-1',
    'pkg:cancelok:',
    'pkg:reassign:',
    'pkg:for:1:2',
    'hh:rm',
    'times:note:',
    'legal:open:extra',
    'Consent:yes',
    'a'.repeat(65),
    null,
    undefined,
    42,
  ]) {
    assert.equal(parseCallbackData(value), null, String(value));
  }
});

test('formats callback data only for valid keys', () => {
  assert.equal(formatCallbackData('consent:yes'), 'consent:yes');
  assert.equal(formatCallbackData('pkg:for', 42), 'pkg:for:42');
  assert.equal(formatCallbackData('onboarding:flat:confirm'), 'onboarding:flat:confirm');
  assert.throws(() => formatCallbackData('pkg:for', 'abc'), TypeError);
  assert.throws(() => formatCallbackData('unknown:thing'), TypeError);
});

test('parses support list and transcript callbacks', () => {
  assert.deepEqual(parseCallbackData('support:list:2'), {
    key: 'support:list',
    area: 'support',
    action: 'list',
    id: 2,
  });
  assert.deepEqual(parseCallbackData('support:view:7_3'), {
    key: 'support:view',
    area: 'support',
    action: 'view',
    id: 7,
    page: 3,
  });
  assert.equal(formatCallbackData('support:view', '7_3'), 'support:view:7_3');
  assert.equal(formatSupportViewCallback(7, 3), 'support:view:7_3');
  assert.equal(parseCallbackData('support:view:7'), null);
  assert.equal(parseCallbackData('support:view:7_0'), null);
  assert.equal(parseCallbackData('support:view:0_1'), null);
});
