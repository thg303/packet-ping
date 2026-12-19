import db, { eq } from 'sdk/db';

import { packages } from '../schema.js';
import {
  authorizeMember,
  authorizePackageAccess,
} from './domain/auth.js';
import { findActiveMember } from './store/members.js';

function authError(reason) {
  return { ok: false, reason };
}

export async function requireMember(telegramUserId, { buildingId } = {}) {
  if (!Number.isSafeInteger(telegramUserId)) return authError('not_member');
  const member = await findActiveMember(telegramUserId);
  const decision = authorizeMember({ member, buildingId });
  if (!decision.ok) return decision;
  return { ok: true, member };
}

export async function requirePackageAccess(
  telegramUserId,
  packageId,
  { as = 'recipient' } = {},
) {
  if (!Number.isSafeInteger(packageId) || packageId < 1) return authError('not_found');
  const memberAuth = await requireMember(telegramUserId);
  if (!memberAuth.ok) return memberAuth;

  const packageRow = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  if (!packageRow) return authError('not_found');

  const decision = authorizePackageAccess({
    member: memberAuth.member,
    packageRow,
    as,
  });
  if (!decision.ok) return decision;
  return { ok: true, member: memberAuth.member, package: packageRow };
}
