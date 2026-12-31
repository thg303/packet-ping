import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

export const INVITATION_LIFETIME_SECONDS = 14 * 24 * 60 * 60;
export const DELEGATED_INVITATION_LIFETIME_SECONDS = 48 * 60 * 60;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{5,64}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const INVALID_URL_CHARACTERS = /[\s\u0000-\u001f\u007f-\u009f\\]/;
const HTTPS_URL_PATTERN = /^https:\/\/([^/?#]+)(?:[/?#][\s\S]*)?$/i;
const HOST_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV6_GROUP_PATTERN = /^[0-9A-Fa-f]{1,4}$/;

export function validateInvitationInput(input) {
  object(input, ['buildingKey', 'requestId', 'replace', 'apartmentKeys', 'organizerContact', 'privacyNoticeUrl'], 'input');
  if (input.replace !== undefined && typeof input.replace !== 'boolean') throw invalidInput('replace');

  let apartmentKeys = null;
  if (input.apartmentKeys !== undefined) {
    const apartmentInput = list(input.apartmentKeys, 1, 200, 'apartmentKeys');
    const seen = new Set();
    apartmentKeys = apartmentInput.map((value, index) => {
      const apartmentKey = key(value, `apartmentKeys[${index}]`);
      if (seen.has(apartmentKey)) throw invalidInput(`apartmentKeys[${index}]`);
      seen.add(apartmentKey);
      return apartmentKey;
    });
  }

  let privacyNoticeUrl = null;
  if (input.privacyNoticeUrl !== undefined) {
    privacyNoticeUrl = text(input.privacyNoticeUrl, 500, 'privacyNoticeUrl');
    if (!isValidHttpsUrl(privacyNoticeUrl)) throw invalidInput('privacyNoticeUrl');
  }
  const organizerContact = input.organizerContact === undefined
    ? null
    : text(input.organizerContact, 200, 'organizerContact');

  return {
    buildingKey: key(input.buildingKey, 'buildingKey'),
    requestId: key(input.requestId, 'requestId'),
    replace: input.replace ?? false,
    apartmentKeys,
    organizerContact,
    privacyNoticeUrl,
  };
}

export function classifyApartmentInvitation({
  apartment,
  requestExists,
  openInvitationExists,
  historyCount,
  replace,
}) {
  if (requestExists) return { kind: 'already_processed' };
  if (!apartment) return { kind: 'error', code: 'APARTMENT_NOT_FOUND' };
  if (apartment.status !== 'active') return { kind: 'error', code: 'APARTMENT_NOT_ACTIVE' };
  if (replace) {
    return !openInvitationExists && historyCount === 0
      ? { kind: 'error', code: 'INVITATION_NOT_FOUND' }
      : { kind: 'replace' };
  }
  if (openInvitationExists) return { kind: 'already_issued' };
  return { kind: 'issue' };
}

export function invitationWindow(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('Invalid clock reading');
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const expiresAt = new Date(createdAt.getTime() + INVITATION_LIFETIME_SECONDS * 1000);
  return { createdAt, expiresAt };
}

export function delegatedInvitationWindow(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError('Invalid clock reading');
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const expiresAt = new Date(createdAt.getTime() + DELEGATED_INVITATION_LIFETIME_SECONDS * 1000);
  return { createdAt, expiresAt };
}

export function canIssueDelegatedInvitation({ member, household }) {
  if (!member || !household) return false;
  if (member.status !== 'active' || household.status !== 'active') return false;
  if (member.householdId !== household.id) return false;
  return household.buildingId === member.buildingId;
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
    `Verteilung: ${details.buildingKey} / ${details.apartmentKey}`,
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

export function isValidHttpsUrl(value) {
  if (INVALID_URL_CHARACTERS.test(value)) return false;
  const match = HTTPS_URL_PATTERN.exec(value);
  if (!match || match[1].includes('@')) return false;
  return isValidAuthority(match[1]);
}

function isValidAuthority(authority) {
  if (authority.startsWith('[')) {
    const bracketEnd = authority.indexOf(']');
    if (bracketEnd < 0) return false;
    const remainder = authority.slice(bracketEnd + 1);
    if (remainder && (!remainder.startsWith(':') || !isValidPort(remainder.slice(1)))) return false;
    return isValidIpv6(authority.slice(1, bracketEnd));
  }
  const colon = authority.lastIndexOf(':');
  if (colon < 0) return isValidHostname(authority);
  return isValidHostname(authority.slice(0, colon)) && isValidPort(authority.slice(colon + 1));
}

function isValidHostname(host) {
  if (!host || host.length > 253) return false;
  if (/^[0-9.]+$/.test(host)) return isValidIpv4(host);
  return host.split('.').every((label) => HOST_LABEL_PATTERN.test(label));
}

function isValidIpv4(host) {
  return IPV4_PATTERN.test(host) && host.split('.').every((part) => Number(part) <= 255);
}

function isValidPort(port) {
  if (!/^\d+$/.test(port)) return false;
  const number = Number(port);
  return number >= 1 && number <= 65535;
}

function isValidIpv6(host) {
  if (!host || !/^[0-9A-Fa-f:.]+$/.test(host)) return false;
  const compressedAt = host.indexOf('::');
  if (compressedAt !== -1 && host.indexOf('::', compressedAt + 2) !== -1) return false;
  if (compressedAt === -1) return countIpv6Groups(host, true) === 8;
  const left = countIpv6Groups(host.slice(0, compressedAt), false);
  const right = countIpv6Groups(host.slice(compressedAt + 2), true);
  return left >= 0 && right >= 0 && left + right < 8;
}

function countIpv6Groups(part, allowIpv4) {
  if (part === '') return 0;
  const groups = part.split(':');
  let count = 0;
  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    if (group.includes('.')) {
      if (!allowIpv4 || index !== groups.length - 1 || !isValidIpv4(group)) return -1;
      count += 2;
    } else if (IPV6_GROUP_PATTERN.test(group)) {
      count += 1;
    } else {
      return -1;
    }
  }
  return count;
}
