const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const textEncoder = new TextEncoder();

export function encodeBase64url(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected Uint8Array');

  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const hasB = index + 1 < bytes.length;
    const hasC = index + 2 < bytes.length;
    const b = hasB ? bytes[index + 1] : 0;
    const c = hasC ? bytes[index + 2] : 0;
    const value = (a << 16) | (b << 8) | c;

    output += BASE64URL[(value >>> 18) & 63];
    output += BASE64URL[(value >>> 12) & 63];
    if (hasB) output += BASE64URL[(value >>> 6) & 63];
    if (hasC) output += BASE64URL[value & 63];
  }
  return output;
}

export async function sha256Hex(value, cryptoImpl = globalThis.crypto) {
  const bytes = typeof value === 'string' ? textEncoder.encode(value) : value;
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected text or Uint8Array');

  const digest = await cryptoImpl.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function generateInvitationToken(cryptoImpl = globalThis.crypto) {
  const bytes = cryptoImpl.getRandomValues(new Uint8Array(16));
  const token = encodeBase64url(bytes);
  if (token.length !== 22) throw new Error('Unexpected invitation token length');

  const digest = await sha256Hex(token, cryptoImpl);
  return { token, digest };
}
