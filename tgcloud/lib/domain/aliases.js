import { translate, translations } from './i18n.js';

export const ALIAS_VISIBILITY_PUBLISHED = 'published';
export const ALIAS_VISIBILITY_UNPUBLISHED = 'unpublished';
const MAX_ALIAS_LABEL_LENGTH = 80;
const ALIAS_COMMAND = /^\/alias(?:[ \t\r\n]+([\s\S]+))?$/;
const ID_TOKEN = /^#?([1-9][0-9]*)$/;
const EDIT_ARGS = /^(#?[1-9][0-9]*)(?:[ \t\r\n]+([\s\S]+))?$/;

export function cleanAliasLabel(raw) {
  if (typeof raw !== 'string') return null;
  const label = raw.replace(/\s+/g, ' ').trim();
  if (!label || label.length > MAX_ALIAS_LABEL_LENGTH) return null;
  return label;
}

function parseId(token) {
  if (typeof token !== 'string') return null;
  const match = ID_TOKEN.exec(token);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

export function parseAliasCommand(message) {
  if (message?.chat?.type !== 'private' || typeof message?.text !== 'string') return null;
  if (!Number.isSafeInteger(message.chat.id) || !Number.isSafeInteger(message.from?.id)) return null;

  const trimmed = message.text.trim();
  const base = { chatId: message.chat.id, telegramUserId: message.from.id };
  if (trimmed === '/aliases' || trimmed === '/alias') return { kind: 'list', ...base };

  const match = ALIAS_COMMAND.exec(trimmed);
  if (!match) return null;
  const rest = match[1]?.trim() ?? '';
  if (!rest) return { kind: 'list', ...base };

  const actionEnd = rest.search(/\s/);
  const action = (actionEnd < 0 ? rest : rest.slice(0, actionEnd)).toLowerCase();
  const args = actionEnd < 0 ? '' : rest.slice(actionEnd).trim();

  if (action === 'add') {
    const label = cleanAliasLabel(args);
    return label ? { kind: 'add', label, ...base } : { kind: 'invalid', ...base };
  }
  if (action === 'edit') {
    const edit = EDIT_ARGS.exec(args);
    const id = edit ? parseId(edit[1]) : null;
    const label = edit ? cleanAliasLabel(edit[2]) : null;
    return id !== null && label
      ? { kind: 'edit', id, label, ...base }
      : { kind: 'invalid', ...base };
  }
  if (action === 'remove' || action === 'publish' || action === 'unpublish') {
    const id = parseId(args);
    return id !== null ? { kind: action, id, ...base } : { kind: 'invalid', ...base };
  }
  return { kind: 'usage', ...base };
}

export function formatAliasList(language, aliases) {
  if (!Array.isArray(aliases) || aliases.length === 0) {
    return translate(language, 'alias_list_empty');
  }
  const lines = aliases.map((alias) => translate(language, 'alias_list_item', translations, {
    id: alias.id,
    label: alias.displayLabel,
    visibility: translate(
      language,
      alias.visibility === ALIAS_VISIBILITY_PUBLISHED ? 'visibility_published' : 'visibility_unpublished',
    ),
  }));
  return `${translate(language, 'alias_list_header')}\n${lines.join('\n')}`;
}
