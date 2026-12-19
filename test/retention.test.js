import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import {
  PACKAGE_RETENTION_SECONDS,
  INVITATION_RETENTION_SECONDS,
  SECURITY_LOG_RETENTION_SECONDS,
  retentionCutoffs,
  retentionStatements,
} from '../tgcloud/lib/domain/retention.js';

const NOW = new Date('2026-06-01T00:00:00Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const DAY = 24 * 60 * 60;
const ago = (days) => NOW_SECONDS - days * DAY;

function createDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE buildings (id INTEGER PRIMARY KEY, status TEXT, created_at INTEGER);
    CREATE TABLE apartments (
      id INTEGER PRIMARY KEY, building_id INTEGER, status TEXT, created_at INTEGER
    );
    CREATE TABLE households (
      id INTEGER PRIMARY KEY, building_id INTEGER, apartment_id INTEGER, status TEXT,
      created_at INTEGER
    );
    CREATE TABLE pickup_preferences (
      id INTEGER PRIMARY KEY, household_id INTEGER, updated_at INTEGER
    );
    CREATE TABLE delivery_aliases (
      id INTEGER PRIMARY KEY, household_id INTEGER, member_id INTEGER,
      display_label TEXT, created_at INTEGER
    );
    CREATE TABLE members (
      id INTEGER PRIMARY KEY, household_id INTEGER, building_id INTEGER, status TEXT,
      consumed_invitation_id INTEGER, joined_at INTEGER
    );
    CREATE TABLE consent_records (
      id INTEGER PRIMARY KEY, telegram_user_id INTEGER, policy_version TEXT,
      consented_at INTEGER
    );
    CREATE TABLE invitations (
      id INTEGER PRIMARY KEY, household_id INTEGER, purpose TEXT, expires_at INTEGER,
      consumed_at INTEGER, revoked_at INTEGER, created_at INTEGER
    );
    CREATE TABLE packages (
      id INTEGER PRIMARY KEY, building_id INTEGER, holding_household_id INTEGER,
      recipient_household_id INTEGER, status TEXT, created_at INTEGER,
      picked_up_at INTEGER, cancelled_at INTEGER
    );
    CREATE TABLE security_log (
      id INTEGER PRIMARY KEY, event TEXT, created_at INTEGER
    );
  `);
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
    INSERT INTO buildings (id, status, created_at) VALUES (1, 'active', ${ago(100)});
    INSERT INTO apartments (id, building_id, status, created_at)
      VALUES (1, 1, 'active', ${ago(100)});
    INSERT INTO households (id, building_id, apartment_id, status, created_at) VALUES
      (1, 1, 1, 'active', ${ago(100)}),
      (2, 1, 1, 'active', ${ago(100)});
  `);
}

test('computes UTC retention cutoffs from the Unix epoch', () => {
  const now = new Date('2026-10-25T01:30:00.999Z');
  const nowSeconds = Math.floor(now.getTime() / 1000);
  assert.deepEqual(retentionCutoffs(now), {
    packagesBefore: nowSeconds - PACKAGE_RETENTION_SECONDS,
    invitationsBefore: nowSeconds - INVITATION_RETENTION_SECONDS,
    securityLogsBefore: nowSeconds - SECURITY_LOG_RETENTION_SECONDS,
  });
  assert.equal(PACKAGE_RETENTION_SECONDS, 30 * 24 * 60 * 60);
  assert.equal(INVITATION_RETENTION_SECONDS, 90 * 24 * 60 * 60);
  assert.equal(SECURITY_LOG_RETENTION_SECONDS, 90 * 24 * 60 * 60);
});

test('uses UTC arithmetic across a Europe/Berlin DST change', () => {
  const beforeDst = new Date('2026-03-29T00:59:59.999Z');
  const afterDst = new Date('2026-03-29T01:00:00.000Z');
  const first = retentionCutoffs(beforeDst);
  const second = retentionCutoffs(afterDst);
  assert.equal(second.packagesBefore - first.packagesBefore, 1);
  assert.equal(second.invitationsBefore - first.invitationsBefore, 1);
  assert.equal(second.securityLogsBefore - first.securityLogsBefore, 1);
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

test('deletes picked-up and cancelled packages after 30 days but keeps waiting ones', () => {
  const db = createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id, status,
       created_at, picked_up_at, cancelled_at)
    VALUES
      (1, 1, 1, 2, 'picked_up', ${ago(40)}, ${ago(31)}, NULL),
      (2, 1, 1, 2, 'picked_up', ${ago(40)}, ${ago(29)}, NULL),
      (3, 1, 1, 2, 'cancelled', ${ago(40)}, NULL, ${ago(31)}),
      (4, 1, 1, 2, 'cancelled', ${ago(40)}, NULL, ${ago(29)}),
      (5, 1, 1, 2, 'waiting', ${ago(100)}, NULL, NULL),
      (6, 1, 1, 2, 'picked_up', ${ago(100)}, NULL, NULL),
      (7, 1, 1, 2, 'picked_up', ${ago(40)}, ${NOW_SECONDS - PACKAGE_RETENTION_SECONDS}, NULL),
      (8, 1, 1, 2, 'cancelled', ${ago(100)}, NULL, NULL),
      (9, 1, 1, 2, 'cancelled', ${ago(40)}, NULL, ${NOW_SECONDS - PACKAGE_RETENTION_SECONDS});
  `);

  applyRetention(db);

  assert.deepEqual(ids(db, 'packages'), [2, 4, 5, 6, 8]);
  db.close();
});

test('deletes old invitations and redacted security logs after 90 days', () => {
  const db = createDb();
  seedHouseholds(db);
  db.exec(`
    INSERT INTO households (id, building_id, apartment_id, status, created_at) VALUES
      (3, 1, 1, 'inactive', ${ago(100)});
    INSERT INTO invitations
      (id, household_id, purpose, expires_at, consumed_at, revoked_at, created_at)
    VALUES
      (1, 1, 'bootstrap', ${ago(91)}, NULL, NULL, ${ago(100)}),
      (2, 1, 'bootstrap', ${ago(89)}, NULL, NULL, ${ago(100)}),
      (3, 1, 'bootstrap', ${NOW_SECONDS - INVITATION_RETENTION_SECONDS}, NULL, NULL, ${ago(100)}),
      (4, 1, 'delegated', ${ago(78)}, ${ago(91)}, NULL, ${ago(92)}),
      (5, 1, 'delegated', ${ago(78)}, ${ago(89)}, NULL, ${ago(92)}),
      (6, 1, 'bootstrap', ${NOW_SECONDS + DAY}, NULL, ${ago(91)}, ${ago(92)}),
      (7, 1, 'bootstrap', ${NOW_SECONDS + DAY}, NULL, ${ago(89)}, ${ago(90)}),
      (8, 1, 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (9, 3, 'delegated', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (10, 3, 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)});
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

test('sweeps orphans, stale aliases and deactivated-household invitations', () => {
  const db = createDb();
  db.exec(`
    INSERT INTO buildings (id, status, created_at) VALUES
      (1, 'active', ${ago(100)});
    INSERT INTO apartments (id, building_id, status, created_at) VALUES
      (1, 1, 'active', ${ago(100)}),
      (2, 999, 'active', ${ago(100)});
    INSERT INTO households (id, building_id, apartment_id, status, created_at) VALUES
      (1, 1, 1, 'active', ${ago(100)}),
      (2, 1, 999, 'active', ${ago(100)}),
      (3, 999, 1, 'active', ${ago(100)}),
      (4, 1, 2, 'active', ${ago(100)}),
      (5, 1, 1, 'inactive', ${ago(50)});
    INSERT INTO members (id, household_id, building_id, status, consumed_invitation_id, joined_at)
    VALUES
      (1, 1, 1, 'active', 1, ${ago(100)}),
      (2, 999, 1, 'active', NULL, ${ago(100)}),
      (3, 1, 999, 'active', NULL, ${ago(100)}),
      (4, 1, 1, 'active', NULL, ${ago(100)});
    INSERT INTO delivery_aliases
      (id, household_id, member_id, display_label, created_at)
    VALUES
      (1, 1, NULL, 'Occupant', ${ago(10)}),
      (2, 1, 1, 'Member', ${ago(10)}),
      (3, 2, NULL, 'Orphan household', ${ago(10)}),
      (4, 1, 999, 'Missing member', ${ago(10)}),
      (5, 5, NULL, 'Deactivated household', ${ago(10)}),
      (6, 1, 3, 'Orphaned member', ${ago(10)});
    INSERT INTO pickup_preferences (id, household_id, updated_at) VALUES
      (1, 1, ${ago(10)}),
      (2, 999, ${ago(10)});
    INSERT INTO packages
      (id, building_id, holding_household_id, recipient_household_id, status,
       created_at, picked_up_at)
    VALUES
      (1, 1, 1, 1, 'waiting', ${ago(100)}, NULL),
      (2, 999, 1, 1, 'waiting', ${ago(10)}, NULL),
      (3, 1, 999, 1, 'waiting', ${ago(10)}, NULL),
      (4, 1, 1, 999, 'waiting', ${ago(10)}, NULL);
    INSERT INTO invitations
      (id, household_id, purpose, expires_at, consumed_at, revoked_at, created_at)
    VALUES
      (1, 1, 'bootstrap', ${ago(91)}, NULL, NULL, ${ago(100)}),
      (2, 999, 'bootstrap', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)}),
      (3, 5, 'delegated', ${NOW_SECONDS + DAY}, NULL, NULL, ${ago(1)});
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
