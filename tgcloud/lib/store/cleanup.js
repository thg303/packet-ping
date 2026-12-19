import db from 'sdk/db';

import { retentionCutoffs, retentionStatements } from '../domain/retention.js';

export async function runRetentionCleanup({ now = new Date() } = {}) {
  const statements = retentionStatements(retentionCutoffs(now));
  const counts = {};
  for (const statement of statements) {
    const result = statement.params
      ? await db.run(statement.sql, statement.params)
      : await db.run(statement.sql);
    counts[statement.name] = result.rowsAffected;
  }
  return counts;
}
