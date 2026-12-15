import db, { and, eq } from 'sdk/db';

import { apartments, buildings, households } from '../../schema.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { apartmentConflict, householdConflict } from '../domain/provisioning.js';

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

async function householdByKey(buildingId, mailboxKey) {
  return db.select().from(households).where(and(
    eq(households.buildingId, buildingId),
    eq(households.mailboxKey, mailboxKey),
  )).get();
}

async function preflight(input) {
  const building = await buildingByKey(input.buildingKey);
  if (!building) return;

  for (let apartmentIndex = 0; apartmentIndex < input.apartments.length; apartmentIndex += 1) {
    const apartmentInput = input.apartments[apartmentIndex];
    const apartment = await apartmentByKey(building.id, apartmentInput.key);
    if (apartment) {
      const field = apartmentConflict(apartmentInput, apartment, building.id);
      if (field) conflict(`apartments[${apartmentIndex}]`, field);
    }

    for (let householdIndex = 0; householdIndex < apartmentInput.households.length; householdIndex += 1) {
      const householdInput = apartmentInput.households[householdIndex];
      const household = await householdByKey(building.id, householdInput.mailboxKey);
      if (!household) continue;
      if (household.buildingId !== building.id) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'building_id');
      }
      if (apartment && household.apartmentId !== apartment.id) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'apartment_id');
      }
      const parent = apartment ?? await db.select().from(apartments)
        .where(eq(apartments.id, household.apartmentId)).get();
      if (!parent || parent.provisioningKey !== apartmentInput.key) {
        conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, 'apartment_id');
      }
    }
  }
}

export async function provision(input) {
  try {
    await preflight(input);
    const totals = {
      created: { buildings: 0, apartments: 0, households: 0 },
      existing: { buildings: 0, apartments: 0, households: 0 },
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

      for (let householdIndex = 0; householdIndex < apartmentInput.households.length; householdIndex += 1) {
        const householdInput = apartmentInput.households[householdIndex];
        const householdInsert = await db.insert(households).values({
          buildingId: building.id,
          apartmentId: apartment.id,
          mailboxKey: householdInput.mailboxKey,
          status: 'pending',
        }).onConflictDoNothing({ target: [households.buildingId, households.mailboxKey] }).run();
        totals[householdInsert.rowsAffected === 1 ? 'created' : 'existing'].households += 1;
        const household = await householdByKey(building.id, householdInput.mailboxKey);
        if (!household) throw new Error('Household insert did not produce a readable row');
        const householdField = householdConflict(householdInput, household, building.id, apartment.id);
        if (householdField) {
          conflict(`apartments[${apartmentIndex}].households[${householdIndex}]`, householdField);
        }
      }
    }

    return totals;
  } catch (error) {
    throw asOperatorError(error);
  }
}
