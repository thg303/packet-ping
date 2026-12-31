const MAX_CALLBACK_BYTES = 64;
const SIMPLE_CALLBACKS = new Set([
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
  'support:open',
  'support:new',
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
]);
const ID_CALLBACKS = new Set([
  'pkg:for',
  'pkg:picked',
  'pkg:plan',
  'pkg:held',
  'pkg:edit',
  'pkg:cancel',
  'pkg:cancelok',
  'pkg:reassign',
  'hh:edit',
  'hh:rm',
  'support:reply',
  'support:close',
  'support:list',
  'hist:received',
  'hist:held',
  'adm:sfield',
  'adm:bld',
  'adm:apt',
  'adm:al',
]);
const FLAG_CALLBACKS = new Map([
  ['onboarding:flat', { area: 'onboarding', action: 'flat', flag: 'confirm' }],
  ['onboarding:name', { area: 'onboarding', action: 'name', flag: 'back' }],
  ['times:note', { area: 'times', action: 'note', flag: 'rm' }],
  ['acct:delete', { area: 'acct', action: 'delete', flag: 'confirm' }],
]);
const CALLBACK_PATTERN = /^([a-z]+):([a-z]+)(?::([A-Za-z0-9_-]+))?$/;
const SUPPORT_VIEW_SUFFIX = /^([1-9][0-9]*)_([1-9][0-9]*)$/;

function parseId(token) {
  if (!/^[1-9][0-9]*$/.test(token)) return null;
  const id = Number(token);
  return Number.isSafeInteger(id) ? id : null;
}

export function parseCallbackData(data) {
  if (typeof data !== 'string' || data.length === 0 || data.length > MAX_CALLBACK_BYTES) return null;
  const match = CALLBACK_PATTERN.exec(data);
  if (!match) return null;

  const [, area, action, suffix] = match;
  const base = `${area}:${action}`;
  if (!suffix) {
    if (!SIMPLE_CALLBACKS.has(base)) return null;
    return { key: base, area, action };
  }

  if (base === 'support:view') {
    const view = SUPPORT_VIEW_SUFFIX.exec(suffix);
    if (!view) return null;
    const id = Number(view[1]);
    const page = Number(view[2]);
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(page)) return null;
    return { key: base, area, action, id, page };
  }

  if (ID_CALLBACKS.has(base)) {
    const id = parseId(suffix);
    return id === null ? null : { key: base, area, action, id };
  }

  const flag = FLAG_CALLBACKS.get(base);
  if (flag && flag.flag === suffix) {
    return { key: `${base}:${suffix}`, ...flag };
  }
  return null;
}

export function formatCallbackData(key, suffix) {
  const data = suffix === undefined ? key : `${key}:${suffix}`;
  if (!parseCallbackData(data)) throw new TypeError('Invalid callback data');
  return data;
}

export function formatSupportViewCallback(threadId, page) {
  return formatCallbackData('support:view', `${threadId}_${page}`);
}
