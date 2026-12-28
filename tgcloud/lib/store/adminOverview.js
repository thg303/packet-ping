import db, { asc } from 'sdk/db';

import { apartments, buildings, households } from '../../schema.js';

export async function listBuildingsWithApartments() {
  const buildingRows = await db.select().from(buildings).orderBy(asc(buildings.id)).all();
  const apartmentRows = await db.select().from(apartments).orderBy(asc(apartments.id)).all();
  const householdRows = await db.select().from(households).orderBy(asc(households.id)).all();

  return buildingRows.map((building) => ({
    id: building.id,
    buildingKey: building.provisioningKey,
    status: building.status,
    apartments: apartmentRows
      .filter((apartment) => apartment.buildingId === building.id)
      .map((apartment) => ({
        id: apartment.id,
        apartmentKey: apartment.provisioningKey,
        floor: apartment.floor,
        addressLabel: apartment.addressLabel,
        status: apartment.status,
        households: householdRows
          .filter((household) => household.apartmentId === apartment.id)
          .map((household) => ({ id: household.id, status: household.status })),
      })),
  }));
}
