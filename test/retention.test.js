import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { schemaDdl } from './helpers/schemaDdl.js';
import {
  INVITATION_RETENTION_SECONDS,
  SECURITY_LOG_RETENTION_SECONDS,
  CONSENT_RETENTION_SECONDS,
  INACTIVE_RETENTION_SECONDS,
  SUPPORT_INACTIVE_SECONDS,
  SUPPORT_RETENTION_SECONDS,
  retentionCutoffs,
  retentionStatements,
} from '../tgcloud/lib/domain/retention.js';

const NOW = new Date('2026-06-01T00:00:00Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const DAY = 24 * 60 * 60;
const ago = (days) => NOW_SECONDS - days * DAY;

async function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(await schemaDdl());
  return db;
}

function applyRetention(db, now = NOW) {
  return retentionStatements(retentionCutoffs(now)).map((statement) => (
    db.prepare(statement.sql).run(statement.params ?? {})
  ));
}

function ids(db, table) {
  return db.prepare(`SELECT id FROM ${table} ORDER BY id`).all().map((row) => row.id);
}

function seedHouseholds(db) {
  db.exec(`
    INSERT INTO buildings (id, provisioning_key, status, created_at)
      VALUES (1, 'building-1', 'active', ${ago(100)});
    INSERT INTO apartments
      (id, building_id, provisioning_key, floor, address_label, status, created_at)
      VALUES (1, 1, 'apt-1', 'EG', 'Hauptstr. 1', 'active', ${ago(100)});
    INSERT INTO households (id, building_id, apartment_id, status, created_at) VALUES
      (1, 1, 1, 'active', ${ago(100)}),
      (2, 1, 1, 'active', ${ago(100)});
  `);
}

test('computes UTC retention cutoffs from the Unix epoch', () => {
  const now = new Date('2026-10-25T01:30:00.999Z');
  const nowSeconds = Math.floor(now.getTime() / 1000);
  assert.deepEqual(retentionCutoffs(now), {
    nowSeconds,
    invitationsBefore: nowSeconds - INVITATION_RETENTION_SECONDS,
    securityLogsBefore: nowSeconds - SECURITY_LOG_RETENTION_SECONDS,
    consentBefore: nowSeconds - CONSENT_RETENTION_SECONDS,
    inactiveBefore: nowSeconds - INACTIVE_RETENTION_SECONDS,
    supportInactiveBefore: nowSeconds - SUPPORT_INACTIVE_SECONDS,
    supportBefore: nowSeconds - SUPPORT_RETENTION_SECONDS,
  });
  assert.equal(INVITATION_RETENTION_SECONDS, 90 * 24 * 60 * 60);
  assert.equal(SECURITY_LOG_RETENTION_SECONDS, 90 * 24 * 60 * 60);
  assert.equal(CONSENT_RETENTION_SECONDS, 3 * 365 * 24 * 60 * 60);
  assert.equal(INACTIVE_RETENTION_SECONDS, 3 * 365 * 24 * 60 * 60);
  assert.equal(SUPPORT_INACTIVE_SECONDS, 7 * 24 * 60 * 60);
  assert.equal(SUPPORT_RETENTION_SECONDS, 90 * 24 * 60 * 60);
});

test('uses UTC arithmetic across a Europe/Berlin DST change', () => {
  const beforeDst = new Date('2026-03-29T00:59:59.999Z');
  const afterDst = new Date('2026-03-29T01:00:00.000Z');
  const first = retentionCutoffs(beforeDst);
  const second = retentionCutoffs(afterDst);
  assert.equal(second.invitationsBefore - first.invitationsBefore, 1);
  assert.equal(second.securityLogsBefore - first.securityLogsBefore, 1);
  assert.equal(second.consentBefore - first.consentBefore, 1);
  assert.equal(second.inactiveBefore - first.inactiveBefore, 1);
});

test('rejects an invalid clock reading', () => {
  assert.throws(() => retentionCutoffs(new Date('invalid')), /clock/);
  assert.throws(() => retentionCutoffs(null), /clock/);
});

test('declares the cleanup task on a UTC cron schedule', () => {
  const config = readFileSync(new URL('../tgcloud.jsonc', import.meta.url), 'utf8');
  assert.match(config, /"schedules"\s*:\s*\{/);
  const match = config.match(/"cleanup"\s*:\s*\{[^}]*"task"\s*:\s*"cleanup"[^}]*"cron"\s*:\s*"([^"]+)"/);
  assert.ok(match);
  assert.equal(match[1].trim().split(/\s+/).length, 5);
});

test('keeps picked-up and cancelled packages past 30 days so households have history', async () => {
  const db = await createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id,
       recipient_alias_id, recipient_label, status, created_at, picked_up_at, cancelled_at)
    VALUES
      (1, 1, 1, 2, 1, 'Ada', 'picked_up', ${ago(400)}, ${ago(365)}, NULL),
      (2, 1, 1, 2, 1, 'Ada', 'cancelled', ${ago(400)}, NULL, ${ago(365)}),
      (3, 1, 1, 2, 1, 'Ada', 'waiting', ${ago(100)}, NULL, NULL);
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'packages'), [1, 2, 3]);
  db.close();
});

test('deletes old invitations and redacted security logs after 90 days', async () => {
  const db = await createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO households (id, building_id, apartment_id, status, created_at) VALUES
      (3, 1, 1, 'inactive', ${ago(100)}),
      (4, 1, 1, 'active', ${ago(100)}),
      (5, 1, 1, 'active', ${ago(100)});
    INSERT INTO invitations
      (id, household_id, apartment_id, request_id, token_digest, purpose, expires_at,
       consumed_at, revoked_at, created_at)
    VALUES
      (1, 1, 1, 'r1', 'd1', 'bootstrap', ${ago(91)}, NULL, NULL, ${ago(100)}),
      (2, 2, 1, 'r2', 'd2', 'bootstrap', ${ago(89)}, NULL, NULL, ${ago(100)}),
      (3, 4, 1, 'r3', 'd3', 'bootstrap', ${NOW_SECONDS - INVITATION_RETENTION_SECONDS}, NULL, NULL, ${ago(100)}),
      (4, 1, 1, 'r4', 'd4', 'delegated', ${ago(78)}, ${ago(91)}, NULL, ${ago(92)}),
      (5, 1, 1, 'r5', 'd5', 'delegated', ${ago(78)}, ${ago(89)}, NULL, ${ago(92)}),
      (6, 1, 1, 'r6', 'd6', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, ${ago(91)}, ${ago(92)}),
      (7, 1, 1, 'r7', 'd7', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, ${ago(89)}, ${ago(90)}),
      (8, 5, 1, 'r8', 'd8', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (9, 3, 1, 'r9', 'd9', 'delegated', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (10, 3, 1, 'r10', 'd10', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)});
    INSERT INTO security_log (id, event, created_at) VALUES
      (1, 'old', ${ago(91)}),
      (2, 'recent', ${ago(89)}),
      (3, 'boundary', ${NOW_SECONDS - SECURITY_LOG_RETENTION_SECONDS});
    INSERT INTO consent_records (id, telegram_user_id, policy_version, consented_at) VALUES
      (1, NULL, 'v1', ${ago(200)}),
      (2, 42, 'v1', ${ago(200)});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'invitations'), [2, 5, 7, 8, 10]);
  assert.deepEqual(ids(db, 'security_log'), [2]);
  assert.deepEqual(ids(db, 'consent_records'), [1, 2]);
  assert.equal(
    db.prepare('SELECT telegram_user_id FROM consent_records WHERE id = 1').get().telegram_user_id,
    null,
  );
  db.close();
});

test('deletes unlinked consent records after 3 years and keeps linked or recent ones', async () => {
  const db = await createDb();
  db.exec(`
    INSERT INTO consent_records (id, telegram_user_id, policy_version, consented_at) VALUES
      (1, NULL, 'v1', ${ago(3 * 365 + 1)}),
      (2, NULL, 'v1', ${ago(3 * 365 - 1)}),
      (3, 42, 'v1', ${ago(3 * 365 + 1)}),
      (4, NULL, 'v1', ${NOW_SECONDS - CONSENT_RETENTION_SECONDS});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'consent_records'), [2, 3]);
  db.close();
});

test('sweeps orphans, stale aliases and deactivated-household invitations', async () => {
  const db = await createDb();
  db.exec(`
    INSERT INTO buildings (id, provisioning_key, status, created_at) VALUES
      (1, 'building-1', 'active', ${ago(100)});
    INSERT INTO apartments
      (id, building_id, provisioning_key, floor, address_label, status, created_at)
    VALUES
      (1, 1, 'apt-1', 'EG', 'Hauptstr. 1', 'active', ${ago(100)}),
      (2, 999, 'apt-2', 'EG', 'Hauptstr. 2', 'active', ${ago(100)});
    INSERT INTO households (id, building_id, apartment_id, status, created_at)
    VALUES
      (1, 1, 1, 'active', ${ago(100)}),
      (2, 1, 999, 'active', ${ago(100)}),
      (3, 999, 1, 'active', ${ago(100)}),
      (4, 1, 2, 'active', ${ago(100)}),
      (5, 1, 1, 'inactive', ${ago(50)});
    INSERT INTO members
      (id, telegram_user_id, private_chat_id, household_id, building_id, status,
       language, consumed_invitation_id, joined_at)
    VALUES
      (1, 101, 101, 1, 1, 'active', 'de', 1, ${ago(100)}),
      (2, 102, 102, 999, 1, 'active', 'de', NULL, ${ago(100)}),
      (3, 103, 103, 1, 999, 'active', 'de', NULL, ${ago(100)}),
      (4, 104, 104, 1, 1, 'active', 'de', NULL, ${ago(100)});
    INSERT INTO delivery_aliases
      (id, household_id, apartment_id, member_id, display_label, normalized_search_label, created_at)
    VALUES
      (1, 1, 1, NULL, 'Occupant', 'occupant', ${ago(10)}),
      (2, 1, 1, 1, 'Member', 'member', ${ago(10)}),
      (3, 2, 999, NULL, 'Orphan household', 'orphan household', ${ago(10)}),
      (4, 1, 1, 999, 'Missing member', 'missing member', ${ago(10)}),
      (5, 5, 1, NULL, 'Deactivated household', 'deactivated household', ${ago(10)}),
      (6, 1, 1, 3, 'Orphaned member', 'orphaned member', ${ago(10)});
    INSERT INTO pickup_preferences (id, household_id, updated_at) VALUES
      (1, 1, ${ago(10)}),
      (2, 999, ${ago(10)});
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id,
       recipient_alias_id, recipient_label, status, created_at, picked_up_at)
    VALUES
      (1, 1, 1, 1, 1, 'Occupant', 'waiting', ${ago(100)}, NULL),
      (2, 999, 1, 1, 1, 'Occupant', 'waiting', ${ago(10)}, NULL),
      (3, 1, 999, 1, 1, 'Occupant', 'waiting', ${ago(10)}, NULL),
      (4, 1, 1, 999, 1, 'Occupant', 'waiting', ${ago(10)}, NULL);
    INSERT INTO invitations
      (id, household_id, apartment_id, request_id, token_digest, purpose, expires_at,
       consumed_at, revoked_at, created_at)
    VALUES
      (1, 1, 1, 'r1', 'd1', 'bootstrap', ${ago(91)}, NULL, NULL, ${ago(100)}),
      (2, 999, 2, 'r2', 'd2', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (3, 5, 1, 'r3', 'd3', 'delegated', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)});
    INSERT INTO consent_records (id, telegram_user_id, policy_version, consented_at) VALUES
      (1, NULL, 'v1', ${ago(200)}),
      (2, 42, 'v1', ${ago(200)});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'apartments'), [1]);
  assert.deepEqual(ids(db, 'households'), [1, 5]);
  assert.deepEqual(ids(db, 'members'), [1, 4]);
  assert.deepEqual(ids(db, 'delivery_aliases'), [1, 2]);
  assert.deepEqual(ids(db, 'pickup_preferences'), [1]);
  assert.deepEqual(ids(db, 'packages'), [1]);
  assert.deepEqual(ids(db, 'invitations'), []);
  assert.deepEqual(ids(db, 'consent_records'), [1, 2]);
  assert.equal(
    db.prepare('SELECT consumed_invitation_id FROM members WHERE id = 1').get().consumed_invitation_id,
    null,
  );
  db.close();
});

test('deletes inactive households and emptied apartments after 3 years and keeps active, pending, recent and empty ones', async () => {
  const db = await createDb();
  db.exec(`
    INSERT INTO buildings (id, provisioning_key, status, created_at) VALUES
      (1, 'building-1', 'active', ${ago(3 * 365 + 10)});
    INSERT INTO apartments
      (id, building_id, provisioning_key, floor, address_label, status, created_at)
    VALUES
      (1, 1, 'apt-1', 'EG', 'Flat 1', 'active', ${ago(3 * 365 + 10)}),
      (2, 1, 'apt-2', 'EG', 'Flat 2', 'active', ${ago(3 * 365 + 10)}),
      (3, 1, 'apt-3', 'EG', 'Flat 3', 'active', ${ago(3 * 365 + 10)}),
      (4, 1, 'apt-4', 'EG', 'Flat 4', 'active', ${ago(3 * 365 + 10)}),
      (5, 1, 'apt-5', 'EG', 'Flat 5', 'active', ${ago(3 * 365 + 10)}),
      (6, 1, 'apt-6', 'EG', 'Flat 6', 'active', ${ago(3 * 365 + 10)});
    INSERT INTO households
      (id, building_id, apartment_id, status, inactive_at, created_at)
    VALUES
      (1, 1, 1, 'inactive', ${ago(3 * 365 + 5)}, ${ago(3 * 365 + 10)}),
      (2, 1, 2, 'inactive', ${ago(3 * 365 - 5)}, ${ago(3 * 365 + 10)}),
      (3, 1, 3, 'active', NULL, ${ago(100)}),
      (4, 1, 4, 'pending', NULL, ${ago(1)}),
      (5, 1, 5, 'inactive', ${NOW_SECONDS - INACTIVE_RETENTION_SECONDS}, ${ago(3 * 365 + 10)}),
      (6, 1, 6, 'pending', NULL, ${ago(1)});
    INSERT INTO invitations
      (id, household_id, apartment_id, request_id, token_digest, purpose, expires_at,
       consumed_at, revoked_at, created_at)
    VALUES
      (1, 4, 4, 'open-4', 'open-4', 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (2, 6, 6, 'expired-6', 'expired-6', 'bootstrap', ${ago(1)}, NULL, NULL, ${ago(2)});
    INSERT INTO pickup_preferences (id, household_id, updated_at) VALUES
      (1, 1, ${ago(3 * 365 + 5)}),
      (2, 2, ${ago(3 * 365 - 5)}),
      (3, 5, ${NOW_SECONDS - INACTIVE_RETENTION_SECONDS});
    INSERT INTO members
      (id, telegram_user_id, private_chat_id, household_id, building_id, status,
       language, joined_at)
    VALUES
      (1, 101, 101, 1, 1, 'revoked', 'de', ${ago(3 * 365 + 6)});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'households'), [2, 3, 4]);
  assert.deepEqual(ids(db, 'apartments'), [2, 3, 4, 6]);
  assert.deepEqual(ids(db, 'pickup_preferences'), [2]);
  assert.deepEqual(ids(db, 'members'), []);
  db.close();
});

test('deletes notification references for terminal and missing packages but keeps waiting ones', async () => {
  const db = await createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id,
       recipient_alias_id, recipient_label, status, created_at, picked_up_at, cancelled_at)
    VALUES
      (1, 1, 1, 2, 1, 'Ada', 'waiting', ${ago(5)}, NULL, NULL),
      (2, 1, 1, 2, 1, 'Ada', 'picked_up', ${ago(5)}, ${ago(1)}, NULL),
      (3, 1, 1, 2, 1, 'Ada', 'cancelled', ${ago(5)}, NULL, ${ago(1)});
    INSERT INTO package_notifications (id, package_id, chat_id, message_id, created_at) VALUES
      (1, 1, 20, 100, ${ago(5)}),
      (2, 2, 20, 101, ${ago(5)}),
      (3, 3, 20, 102, ${ago(5)}),
      (4, 999, 20, 103, ${ago(5)});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'package_notifications'), [1]);
  db.close();
});

test('closes inactive support threads and deletes closed ticket metadata after 90 days', async () => {
  const db = await createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO members
      (id, telegram_user_id, private_chat_id, household_id, building_id, status,
       language, joined_at)
    VALUES (1, 101, 101, 1, 1, 'active', 'de', ${ago(100)});
    INSERT INTO support_threads
      (id, member_id, household_id, building_id, telegram_user_id, private_chat_id,
       language, status, group_chat_id, group_message_id, created_at, updated_at,
       closed_at, closed_reason)
    VALUES
      (1, 1, 1, 1, 101, 101, 'de', 'open', -1001, 10, ${ago(10)}, ${ago(8)}, NULL, NULL),
      (2, 1, 1, 1, 101, 101, 'de', 'open', -1001, 11, ${ago(10)}, ${ago(1)}, NULL, NULL),
      (3, 1, 1, 1, 101, 101, 'de', 'closed', -1001, 12, ${ago(200)}, ${ago(100)}, ${ago(91)}, 'resident'),
      (4, 1, 1, 1, 101, 101, 'de', 'closed', -1001, 13, ${ago(200)}, ${ago(100)}, ${ago(89)}, 'resident'),
      (5, 999, 1, 1, 102, 102, 'de', 'open', -1001, 14, ${ago(2)}, ${ago(1)}, NULL, NULL);
    INSERT INTO support_group_messages
      (id, thread_id, group_chat_id, group_message_id, created_at)
    VALUES
      (1, 3, -1001, 12, ${ago(200)}),
      (2, 4, -1001, 13, ${ago(200)}),
      (3, 999, -1001, 15, ${ago(200)});
    INSERT INTO support_messages
      (id, thread_id, author_role, kind, text, photo_file_id, created_at)
    VALUES
      (1, 1, 'resident', 'text', 'Open thread message', NULL, ${ago(10)}),
      (2, 3, 'resident', 'text', 'Expired thread message', NULL, ${ago(200)}),
      (3, 4, 'organizer', 'photo', 'In-window closed message', 'file-4', ${ago(200)}),
      (4, 999, 'resident', 'text', 'Orphan message', NULL, ${ago(2)});
  `);

  applyRetention(db);

  const threads = db.prepare(`
    SELECT id, status, closed_reason FROM support_threads ORDER BY id
  `).all();
  assert.deepEqual(threads.map((row) => row.id), [1, 2, 4, 5]);
  assert.equal(threads.find((row) => row.id === 1).status, 'closed');
  assert.equal(threads.find((row) => row.id === 1).closed_reason, 'inactive');
  assert.equal(threads.find((row) => row.id === 2).status, 'open');
  assert.equal(threads.find((row) => row.id === 5).status, 'closed');
  assert.equal(threads.find((row) => row.id === 5).closed_reason, 'member_inactive');
  assert.deepEqual(ids(db, 'support_group_messages'), [2]);
  assert.deepEqual(ids(db, 'support_messages'), [1, 3]);
  db.close();
});
