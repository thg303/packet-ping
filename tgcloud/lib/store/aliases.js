import db, { and, asc, eq, ne } from 'sdk/db';

import { deliveryAliases } from '../../schema.js';
import {
  ALIAS_VISIBILITY_PUBLISHED,
  ALIAS_VISIBILITY_UNPUBLISHED,
} from '../domain/aliases.js';

function aliasScope(aliasId, householdId) {
  return and(
    eq(deliveryAliases.id, aliasId),
    eq(deliveryAliases.householdId, householdId),
  );
}

export async function listHouseholdAliases(householdId) {
  return db.select().from(deliveryAliases)
    .where(eq(deliveryAliases.householdId, householdId))
    .orderBy(asc(deliveryAliases.id))
    .all();
}

export async function createAlias({ householdId, displayLabel, normalizedSearchLabel }) {
  const rows = await db.insert(deliveryAliases).values({
    householdId,
    displayLabel,
    normalizedSearchLabel,
    visibility: ALIAS_VISIBILITY_UNPUBLISHED,
  }).returning().run();
  return rows[0];
}

export async function updateAliasLabel({
  householdId,
  aliasId,
  displayLabel,
  normalizedSearchLabel,
}) {
  const rows = await db.update(deliveryAliases)
    .set({ displayLabel, normalizedSearchLabel })
    .where(aliasScope(aliasId, householdId))
    .returning().run();
  return rows[0] ?? null;
}

export async function updateAliasVisibility({ householdId, aliasId, visibility }) {
  if (visibility !== ALIAS_VISIBILITY_PUBLISHED && visibility !== ALIAS_VISIBILITY_UNPUBLISHED) {
    throw new TypeError('Invalid alias visibility');
  }
  const rows = await db.update(deliveryAliases)
    .set({ visibility })
    .where(and(
      aliasScope(aliasId, householdId),
      ne(deliveryAliases.visibility, visibility),
    ))
    .returning().run();
  if (rows.length > 0) return { alias: rows[0], changed: true };

  const existing = await db.select().from(deliveryAliases)
    .where(aliasScope(aliasId, householdId)).get();
  return existing ? { alias: existing, changed: false } : null;
}

export async function deleteAlias({ householdId, aliasId }) {
  const existing = await db.select().from(deliveryAliases)
    .where(aliasScope(aliasId, householdId)).get();
  if (!existing) return null;

  const result = await db.delete(deliveryAliases)
    .where(aliasScope(aliasId, householdId)).run();
  return result.rowsAffected > 0 ? existing : null;
}
