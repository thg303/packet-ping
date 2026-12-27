import db, { and, eq, isNotNull } from 'sdk/db';

import { apartments, buildings, households } from '../../schema.js';
import { requirePackageAccess } from '../auth.js';
import { addressLabelSource } from '../domain/address-label.js';
import { OperatorError } from '../domain/operator-error.js';
import { authorizePlanAccess, toBytes } from '../domain/plans.js';

function sameBytes(left, right) {
  const a = toBytes(left);
  const b = toBytes(right);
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
  const bytes = toBytes(blob);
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

function apartmentPlan(apartment) {
  const blob = toBytes(apartment?.planBlob);
  if (!blob || blob.length === 0) return null;
  return {
    apartmentId: apartment.id,
    blob,
    fileId: typeof apartment.planFileId === 'string' && apartment.planFileId
      ? apartment.planFileId
      : null,
  };
}

export async function getHoldingPlanForHousehold({ buildingId, householdId }) {
  const household = await db.select().from(households)
    .where(eq(households.id, householdId)).get();
  if (!household || household.buildingId !== buildingId || household.status !== 'active') {
    return null;
  }
  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, household.apartmentId)).get();
  if (!apartment || apartment.buildingId !== buildingId) return null;
  return apartmentPlan(apartment);
}

export async function getPlanForPackage({ telegramUserId, packageId }) {
  const access = await requirePackageAccess(telegramUserId, packageId, { as: 'recipient' });
  if (!access.ok) return { kind: access.reason };
  const { member: activeMember, package: packageRow } = access;

  const holdingHousehold = await db.select().from(households)
    .where(eq(households.id, packageRow.holdingHouseholdId)).get();
  const decision = authorizePlanAccess({
    member: activeMember,
    packageRow,
    holdingHousehold,
  });
  if (!decision.ok) return { kind: decision.reason };

  const apartment = await db.select().from(apartments)
    .where(eq(apartments.id, holdingHousehold.apartmentId)).get();
  if (!apartment || apartment.buildingId !== packageRow.buildingId) {
    return { kind: 'forbidden' };
  }
  const plan = apartmentPlan(apartment);
  if (!plan) return { kind: 'no_plan' };

  return { kind: 'ok', ...plan, addressLabel: addressLabelSource(apartment) };
}
