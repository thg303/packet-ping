import db from 'sdk/db';

import { asOperatorError } from '../lib/domain/operator-error.js';
import { writeLog } from '../lib/log.js';

const INTERNAL_TABLE_PREFIX = 'sqlite_';
const SETTINGS_TABLES = new Set([
  'privacy_policy_settings',
  'operator_settings',
  'support_settings',
]);

async function tableNames() {
  const rows = await db.all(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  return rows.map((row) => row.name);
}

export function filterWipeTables(names, keepSettings = false) {
  return names.filter((name) => (
    !name.startsWith(INTERNAL_TABLE_PREFIX)
    && !(keepSettings && SETTINGS_TABLES.has(name))
  ));
}

export default async function operatorWipe(rawInput = {}) {
  const keepSettings = rawInput?.keepSettings === true;
  try {
    const tables = filterWipeTables(await tableNames(), keepSettings);
    for (const name of tables) {
      const quoted = name.replaceAll('"', '""');
      await db.run(`DELETE FROM "${quoted}"`);
    }
    try {
      await db.run('DELETE FROM sqlite_sequence');
    } catch {}
    writeLog('operator.wipe', { operation: 'wipe', outcome: 'completed' });
    return { tables: tables.length };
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
