import { kv } from 'sdk';
import db from 'sdk/db';

import { asOperatorError } from '../lib/domain/operator-error.js';
import { writeLog } from '../lib/log.js';

const INTERNAL_TABLE_PREFIX = 'sqlite_';

async function tableNames() {
  const rows = await db.all(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  return rows.map((row) => row.name);
}

async function clearStateKeys() {
  let deleted = 0;
  for (const prefix of ['awaiting:', 'onboarding:', 'search:', 'upd:']) {
    let cursor = null;
    do {
      const page = await kv.entries({
        prefix,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      for (const [key] of page.entries) {
        await kv.delete(key);
        deleted += 1;
      }
      cursor = page.cursor;
    } while (cursor);
  }
  return deleted;
}

export default async function operatorWipe() {
  try {
    const tables = (await tableNames()).filter((name) => !name.startsWith(INTERNAL_TABLE_PREFIX));
    for (const name of tables) {
      const quoted = name.replaceAll('"', '""');
      await db.run(`DELETE FROM "${quoted}"`);
    }
    try {
      await db.run('DELETE FROM sqlite_sequence');
    } catch {}
    const keys = await clearStateKeys();
    writeLog('operator.wipe', { operation: 'wipe', outcome: 'completed' });
    return { tables: tables.length, keys };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.wipe', {
      operation: 'wipe',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
