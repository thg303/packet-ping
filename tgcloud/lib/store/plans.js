import db, { and, asc, eq, isNotNull } from 'sdk/db';

import { apartments, buildings, households, members, packages } from '../../schema.js';
import { OperatorError } from '../domain/operator-error.js';
import { authorizePlanAccess } from '../domain/plans.js';

function asBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

function sameBytes(left, right) {
  const a = asBytes(left);
  const b = asBytes(right);
  if (!a || !b || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

async function planTarget(buildingKey, apartmentKey) {
  const building = await db.select().from(buildings)
    .where(eq(buildings.provisioningKey, buildingKey)).get();
  if (!building) throw new OperatorError('BUILDING_NOT_FOUND', 'Building not found');

  const apartment = await db.select().from(apartments).where(and(
    eq(apartments.buildingId, building.id),
    eq(apartments.provisioningKey, apartmentKey),
  )).get();
  if (!apartment) throw new OperatorError('APARTMENT_NOT_FOUND', 'Apartment not found');
  if (apartment.status !== 'active') {
    throw new OperatorError('APARTMENT_INACTIVE', 'Apartment is not active');
  }
  return apartment;
}

export async function saveApartmentPlan({ buildingKey, apartmentKey, blob, fileId }) {
  const bytes = asBytes(blob);
  if (!bytes || bytes.length === 0) {
    throw new OperatorError('PLAN_UNAVAILABLE', 'Apartment plan is unavailable');
  }
  const apartment = await planTarget(buildingKey, apartmentKey);
  if (apartment.planFileId === fileId && sameBytes(apartment.planBlob, bytes)) {
    return { outcome: 'unchanged' };
  }
  const hadPlan = apartment.planBlob !== null && apartment.planBlob !== undefined;
  await db.update(apartments).set({
    planBlob: bytes,
    planFileId: fileId,
  }).where(eq(apartments.id, apartment.id)).run();
  return { outcome: hadPlan ? 'replaced' : 'stored' };
}

export async function setPlanFileId({ apartmentId, fileId }) {
  const updated = await db.update(apartments).set({ planFileId: fileId }).where(and(
    eq(apartments.id, apartmentId),
    isNotNull(apartments.planBlob),
  )).run();
  return updated.rowsAffected > 0;
}

export async function getPlanForPackage({ telegramUserId, member, packageId }) {
  const userId = Number.isSafeInteger(telegramUserId)
    ? telegramUserId
    : member?.telegramUserId;
  if (!Number.isSafeInteger(userId) || !Number.isSafeInteger(packageId) || packageId < 1) {
    return { kind: 'forbidden' };
  }

  let activeMember;
  if (member && Number.isSafeInteger(member.id)) {
    activeMember = await db.select().from(members).where(and(
      eq(members.id, member.id),
      eq(members.telegramUserId, userId),
      eq(members.status, 'active'),
    )).get();
  } else {
    activeMember = await db.select().from(members).where(and(
      eq(members.telegramUserId, userId),
      eq(members.status, 'active'),
    )).orderBy(asc(members.id)).limit(1).get();
  }
  if (!activeMember) return { kind: 'not_member' };

  const packageRow = await db.select().from(packages)
    .where(eq(packages.id, packageId)).get();
  if (!packageRow) return { kind: 'not_found' };

  const recipientHousehold = await db.select().from(households)
    .where(eq(households.id, packageRow.recipientHouseholdId)).get();
  const decision = authorizePlanAccess({
    member: activeMember,
    packageRow,
    recipientHousehold,
  });
  if (!decision.ok) return { kind: decision.reason };

  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, recipientHousehold.apartmentId)).get();
  if (!apartment || apartment.buildingId !== packageRow.buildingId) {
    return { kind: 'forbidden' };
  }
  const blob = asBytes(apartment.planBlob);
  if (!blob || blob.length === 0) return { kind: 'no_plan' };

  return {
    kind: 'ok',
    apartmentId: apartment.id,
    blob,
    fileId: typeof apartment.planFileId === 'string' && apartment.planFileId
      ? apartment.planFileId
      : null,
  };
}
