import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

export function validateProvisioningInput(input) {
  try {
    object(input, ['buildingKey', 'apartments'], 'input');
  } catch {
    throw invalidInput('input');
  }

  const buildingKey = key(input.buildingKey, 'buildingKey');
  const apartmentsInput = list(input.apartments, 1, 200, 'apartments');
  const apartmentKeys = new Set();
  const mailboxKeys = new Set();
  let householdCount = 0;

  const apartments = apartmentsInput.map((apartmentInput, apartmentIndex) => {
    const apartmentPath = `apartments[${apartmentIndex}]`;
    object(apartmentInput, ['key', 'floor', 'addressLabel', 'households'], apartmentPath);
    const apartmentKey = key(apartmentInput.key, `${apartmentPath}.key`);
    if (apartmentKeys.has(apartmentKey)) throw invalidInput(`${apartmentPath}.key`);
    apartmentKeys.add(apartmentKey);

    const householdsInput = list(apartmentInput.households, 0, 500, `${apartmentPath}.households`, true);
    householdCount += householdsInput.length;
    if (householdCount > 500) throw invalidInput(`${apartmentPath}.households`);

    const households = householdsInput.map((householdInput, householdIndex) => {
      const householdPath = `${apartmentPath}.households[${householdIndex}]`;
      object(householdInput, ['mailboxKey'], householdPath);
      const mailboxKey = key(householdInput.mailboxKey, `${householdPath}.mailboxKey`);
      if (mailboxKeys.has(mailboxKey)) throw invalidInput(`${householdPath}.mailboxKey`);
      mailboxKeys.add(mailboxKey);
      return { mailboxKey };
    });

    return {
      key: apartmentKey,
      floor: text(apartmentInput.floor, 32, `${apartmentPath}.floor`),
      addressLabel: text(apartmentInput.addressLabel, 160, `${apartmentPath}.addressLabel`),
      households,
    };
  });

  return { buildingKey, apartments };
}

export function apartmentConflict(input, row, buildingId) {
  if (row.buildingId !== buildingId) return 'building_id';
  if (row.floor !== text(input.floor, 32, 'floor')) return 'floor';
  if (row.addressLabel !== text(input.addressLabel, 160, 'addressLabel')) return 'address_label';
  return null;
}

export function householdConflict(input, row, buildingId, apartmentId) {
  if (row.buildingId !== buildingId) return 'building_id';
  if (row.apartmentId !== apartmentId) return 'apartment_id';
  return null;
}
