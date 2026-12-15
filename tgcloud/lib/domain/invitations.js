import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

export const INVITATION_LIFETIME_SECONDS = 14 * 24 * 60 * 60;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{5,64}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function validateInvitationInput(input) {
  object(input, ['buildingKey', 'requestId', 'replace', 'mailboxKeys', 'organizerContact', 'privacyNoticeUrl'], 'input');
  if (input.replace !== undefined && typeof input.replace !== 'boolean') throw invalidInput('replace');

  const mailboxInput = list(input.mailboxKeys, 1, 200, 'mailboxKeys');
  const seen = new Set();
  const mailboxKeys = mailboxInput.map((value, index) => {
    const mailboxKey = key(value, `mailboxKeys[${index}]`);
    if (seen.has(mailboxKey)) throw invalidInput(`mailboxKeys[${index}]`);
    seen.add(mailboxKey);
    return mailboxKey;
  });

  const privacyNoticeUrl = text(input.privacyNoticeUrl, 500, 'privacyNoticeUrl');
  let parsed;
  try {
    parsed = new URL(privacyNoticeUrl);
  } catch {
    throw invalidInput('privacyNoticeUrl');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw invalidInput('privacyNoticeUrl');
  }

  return {
    buildingKey: key(input.buildingKey, 'buildingKey'),
    requestId: key(input.requestId, 'requestId'),
    replace: input.replace ?? false,
    mailboxKeys,
    organizerContact: text(input.organizerContact, 200, 'organizerContact'),
    privacyNoticeUrl,
  };
}

export function classifyInvitation({ household, requestExists, historyCount, replace }) {
  if (requestExists) return { kind: 'already_processed' };
  if (!household) return { kind: 'error', code: 'HOUSEHOLD_NOT_FOUND' };
  if (household.status !== 'pending') return { kind: 'error', code: 'HOUSEHOLD_NOT_PENDING' };
  if (replace) {
    return historyCount === 0
      ? { kind: 'error', code: 'INVITATION_NOT_FOUND' }
      : { kind: 'replace' };
  }
  return historyCount === 0 ? { kind: 'issue' } : { kind: 'already_issued' };
}

export function invitationWindow(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('Invalid clock reading');
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const expiresAt = new Date(createdAt.getTime() + INVITATION_LIFETIME_SECONDS * 1000);
  return { createdAt, expiresAt };
}

export function buildDeepLink(botUsername, token) {
  if (!USERNAME_PATTERN.test(botUsername)) throw new TypeError('Invalid bot username');
  if (!TOKEN_PATTERN.test(token)) throw new TypeError('Invalid invitation token');
  return `https://t.me/${botUsername}?start=${token}`;
}

export function formatBerlinExpiry(date) {
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Berlin',
    timeZoneName: 'short',
  }).format(date);
}

export function formatPrintableInvitation(details) {
  const deepLink = buildDeepLink(details.botUsername, details.token);
  return [
    'PAKETPING_INVITATION_V1',
    `Verteilung: ${details.buildingKey} / ${details.apartmentKey} / ${details.mailboxKey}`,
    `Adresse: ${details.addressLabel}`,
    'PaketPing hilft Nachbar:innen dabei, entgegengenommene Pakete zu finden.',
    'Die Teilnahme ist freiwillig.',
    `Einladung: ${deepLink}`,
    `Gültig bis: ${formatBerlinExpiry(details.expiresAt)}`,
    `Kontakt: ${details.organizerContact}`,
    `Datenschutzhinweise: ${details.privacyNoticeUrl}`,
    'Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية',
    'END_PAKETPING_INVITATION_V1',
  ].join('\n');
}
