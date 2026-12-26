import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { schemaDdl } from './helpers/schemaDdl.js';

const {
  consumeInvitationStatement,
  pickUpPackageStatement,
} = await import('../tgcloud/lib/domain/concurrency.js');

const NOW = new Date('2026-06-01T12:00:00Z');
const LATER = new Date('2026-06-01T12:05:00Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

async function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(await schemaDdl());
  return db;
}

function runStatement(db, statement) {
  return db.prepare(statement.sql).run(statement.params);
}

test('concurrent invitation redemption has a single member winner', async () => {
  const db = await createDb();
  db.prepare(`
    INSERT INTO invitations
      (id, household_id, apartment_id, request_id, token_digest, purpose, expires_at)
    VALUES (1, 20, 5, 'bootstrap-1', 'digest', 'bootstrap', ${NOW_SECONDS + 3600})
  `).run();

  const first = runStatement(db, consumeInvitationStatement({
    invitationId: 1,
    now: NOW,
  }));
  const second = runStatement(db, consumeInvitationStatement({
    invitationId: 1,
    now: NOW,
  }));
  assert.equal(first.changes, 1);
  assert.equal(second.changes, 0);

  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO members
      (telegram_user_id, private_chat_id, household_id, building_id, status, language,
       joined_at, consumed_invitation_id)
    VALUES (?, ?, 20, 5, 'active', 'de', ?, 1)
  `);
  const firstMember = insertMember.run(701, 701, NOW_SECONDS);
  const secondMember = insertMember.run(702, 702, NOW_SECONDS);
  assert.equal(firstMember.changes, 1);
  assert.equal(secondMember.changes, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM members').get().count, 1);
  assert.equal(db.prepare('SELECT consumed_at FROM invitations WHERE id = 1').get().consumed_at, NOW_SECONDS);

  const repeated = runStatement(db, consumeInvitationStatement({
    invitationId: 1,
    now: LATER,
  }));
  assert.equal(repeated.changes, 0);
  db.close();
});

test('invitation consumption rejects expired, revoked, and already-consumed invitations', async () => {
  const db = await createDb();
  db.exec(`
    INSERT INTO invitations
      (id, household_id, apartment_id, request_id, token_digest, purpose, expires_at, consumed_at, revoked_at)
    VALUES
      (1, 20, 5, 'expired', 'expired', 'bootstrap', ${NOW_SECONDS}, NULL, NULL),
      (2, 20, 5, 'revoked', 'revoked', 'bootstrap', ${NOW_SECONDS + 3600}, NULL, ${NOW_SECONDS}),
      (3, 20, 5, 'consumed', 'consumed', 'bootstrap', ${NOW_SECONDS + 3600}, ${NOW_SECONDS}, NULL);
  `);
  for (const invitationId of [1, 2, 3]) {
    const result = runStatement(db, consumeInvitationStatement({ invitationId, now: NOW }));
    assert.equal(result.changes, 0, String(invitationId));
  }
  db.close();
});

test('apartment alias names are unique at the database level', async () => {
  const db = await createDb();
  const insertAlias = db.prepare(`
    INSERT INTO delivery_aliases
      (id, household_id, apartment_id, member_id, display_label, normalized_search_label, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  insertAlias.run(1, 10, 1, null, 'Müller', 'muller');
  assert.throws(
    () => insertAlias.run(2, 20, 1, null, 'MULLER', 'muller'),
    /UNIQUE/,
  );
  assert.doesNotThrow(() => insertAlias.run(3, 30, 2, null, 'Muller', 'muller'));
  db.close();
});

test('concurrent package pickup has one winner and repeated pickup is idempotent', async () => {
  const db = await createDb();
  db.exec(`
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id,
       recipient_alias_id, recipient_label, status, picked_up_at)
    VALUES
      (1, 5, 20, 30, 1, 'Ada', 'waiting', NULL),
      (2, 5, 20, 30, 1, 'Ada', 'waiting', NULL),
      (3, 5, 20, 30, 1, 'Ada', 'cancelled', NULL);
  `);

  const first = runStatement(db, pickUpPackageStatement({
    packageId: 1,
    buildingId: 5,
    householdId: 30,
    now: NOW,
  }));
  const second = runStatement(db, pickUpPackageStatement({
    packageId: 1,
    buildingId: 5,
    householdId: 30,
    now: LATER,
  }));
  assert.equal(first.changes, 1);
  assert.equal(second.changes, 0);
  const picked = db.prepare('SELECT status, picked_up_at FROM packages WHERE id = 1').get();
  assert.equal(picked.status, 'picked_up');
  assert.equal(picked.picked_up_at, NOW_SECONDS);

  for (const candidate of [
    { packageId: 2, buildingId: 5, householdId: 20 },
    { packageId: 2, buildingId: 6, householdId: 30 },
    { packageId: 2, buildingId: 5, householdId: 31 },
    { packageId: 3, buildingId: 5, householdId: 30 },
  ]) {
    const result = runStatement(db, pickUpPackageStatement({ ...candidate, now: NOW }));
    assert.equal(result.changes, 0, JSON.stringify(candidate));
  }
  assert.equal(db.prepare('SELECT status FROM packages WHERE id = 2').get().status, 'waiting');
  assert.equal(db.prepare('SELECT status FROM packages WHERE id = 3').get().status, 'cancelled');
  db.close();
});
