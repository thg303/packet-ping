import db, { and, eq } from 'sdk/db';

import { apartments, buildings } from '../../schema.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { apartmentConflict } from '../domain/provisioning.js';

function conflict(path, field) {
  const location = `${path}.${field}`;
  throw new OperatorError('PROVISIONING_CONFLICT', `Provisioning conflict at ${location}`, location);
}

async function buildingByKey(provisioningKey) {
  return db.select().from(buildings).where(eq(buildings.provisioningKey, provisioningKey)).get();
}

async function apartmentByKey(buildingId, provisioningKey) {
  return db.select().from(apartments).where(and(
    eq(apartments.buildingId, buildingId),
    eq(apartments.provisioningKey, provisioningKey),
  )).get();
}

async function preflight(input) {
  const building = await buildingByKey(input.buildingKey);
  if (!building) return;

  for (let apartmentIndex = 0; apartmentIndex < input.apartments.length; apartmentIndex += 1) {
    const apartmentInput = input.apartments[apartmentIndex];
    const apartment = await apartmentByKey(building.id, apartmentInput.key);
    if (!apartment) continue;
    const field = apartmentConflict(apartmentInput, apartment, building.id);
    if (field) conflict(`apartments[${apartmentIndex}]`, field);
  }
}

export async function provision(input) {
  try {
    await preflight(input);
    const totals = {
      created: { buildings: 0, apartments: 0 },
      existing: { buildings: 0, apartments: 0 },
    };

    const buildingInsert = await db.insert(buildings).values({
      provisioningKey: input.buildingKey,
      status: 'active',
    }).onConflictDoNothing({ target: buildings.provisioningKey }).run();
    totals[buildingInsert.rowsAffected === 1 ? 'created' : 'existing'].buildings += 1;
    const building = await buildingByKey(input.buildingKey);
    if (!building) throw new Error('Building insert did not produce a readable row');

    for (let apartmentIndex = 0; apartmentIndex < input.apartments.length; apartmentIndex += 1) {
      const apartmentInput = input.apartments[apartmentIndex];
      const apartmentInsert = await db.insert(apartments).values({
        buildingId: building.id,
        provisioningKey: apartmentInput.key,
        floor: apartmentInput.floor,
        addressLabel: apartmentInput.addressLabel,
        status: 'active',
      }).onConflictDoNothing({ target: [apartments.buildingId, apartments.provisioningKey] }).run();
      totals[apartmentInsert.rowsAffected === 1 ? 'created' : 'existing'].apartments += 1;
      const apartment = await apartmentByKey(building.id, apartmentInput.key);
      if (!apartment) throw new Error('Apartment insert did not produce a readable row');
      const apartmentField = apartmentConflict(apartmentInput, apartment, building.id);
      if (apartmentField) conflict(`apartments[${apartmentIndex}]`, apartmentField);
    }

    return totals;
  } catch (error) {
    throw asOperatorError(error);
  }
}
