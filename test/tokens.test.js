import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

import { encodeBase64url, generateInvitationToken, sha256Hex } from '../tgcloud/lib/tokens.js';

test('encodes bytes as unpadded base64url', () => {
  assert.equal(encodeBase64url(new Uint8Array()), '');
  assert.equal(encodeBase64url(new Uint8Array([0])), 'AA');
  assert.equal(encodeBase64url(new Uint8Array([255, 255, 255])), '____');
  assert.equal(encodeBase64url(new TextEncoder().encode('hello')), 'aGVsbG8');
  assert.equal(encodeBase64url(new Uint8Array(16)), 'AAAAAAAAAAAAAAAAAAAAAA');
});

test('computes lowercase SHA-256 hex for UTF-8 text', async () => {
  assert.equal(
    await sha256Hex('abc', webcrypto),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('generates 16 bytes, a 22-character token, and its digest', async () => {
  const deterministicCrypto = {
    getRandomValues(bytes) {
      assert.equal(bytes.length, 16);
      bytes.fill(7);
      return bytes;
    },
    subtle: webcrypto.subtle,
  };

  const result = await generateInvitationToken(deterministicCrypto);
  assert.deepEqual(result, {
    token: 'BwcHBwcHBwcHBwcHBwcHBw',
    digest: '53479c57115bd14b55343fbce239d9533e132aa8ab47799d6e2077acf76fd41f',
  });
});

test('rejects non-byte input to the encoder', () => {
  assert.throws(() => encodeBase64url('not bytes'), TypeError);
});
