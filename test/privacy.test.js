import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { CONSENT_POLICY_VERSION } from '../tgcloud/lib/config.js';

test('privacy policy version matches the configured consent policy version', () => {
  const policy = readFileSync(new URL('../docs/privacy-policy-final.md', import.meta.url), 'utf8');
  assert.ok(policy.includes(`Richtlinienversion: \`${CONSENT_POLICY_VERSION}\``));
  assert.ok(policy.includes(`Der Bot verwendet derzeit die Richtlinienversion \`${CONSENT_POLICY_VERSION}\``));
});

test('privacy policy describes stored support conversations and 90-day deletion', () => {
  const policy = readFileSync(new URL('../docs/privacy-policy-final.md', import.meta.url), 'utf8');
  assert.doesNotMatch(policy, /Der Bot speichert keine Support-Nachrichteninhalte/);
  assert.match(policy, /Support-Nachrichten/);
  assert.match(policy, /90 Tage nach Schließung/);
});
