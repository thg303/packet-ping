import { SUPPORTED_LANGUAGES } from './i18n.js';
import { invalidInput } from './operator-error.js';
import { key, list, object, text } from './operator-input.js';

function normalizeAddressLabels(value, path) {
  object(value, SUPPORTED_LANGUAGES, path);
  const labels = {};
  for (const language of SUPPORTED_LANGUAGES) {
    if (Object.hasOwn(value, language)) {
      labels[language] = text(value[language], 160, `${path}.${language}`);
    }
  }
  return labels;
}

export function validateProvisioningInput(input) {
  try {
    object(input, ['buildingKey', 'apartments'], 'input');
  } catch {
    throw invalidInput('input');
  }

  const buildingKey = key(input.buildingKey, 'buildingKey');
  const apartmentsInput = list(input.apartments, 1, 200, 'apartments');
  const apartmentKeys = new Set();

  const apartments = apartmentsInput.map((apartmentInput, apartmentIndex) => {
    const apartmentPath = `apartments[${apartmentIndex}]`;
    object(apartmentInput, ['key', 'floor', 'addressLabel', 'addressLabels'], apartmentPath);
    const apartmentKey = key(apartmentInput.key, `${apartmentPath}.key`);
    if (apartmentKeys.has(apartmentKey)) throw invalidInput(`${apartmentPath}.key`);
    apartmentKeys.add(apartmentKey);

    const apartment = {
      key: apartmentKey,
      floor: text(apartmentInput.floor, 32, `${apartmentPath}.floor`),
      addressLabel: text(apartmentInput.addressLabel, 160, `${apartmentPath}.addressLabel`),
    };
    if (apartmentInput.addressLabels !== undefined) {
      apartment.addressLabels = normalizeAddressLabels(
        apartmentInput.addressLabels,
        `${apartmentPath}.addressLabels`,
      );
    }
    return apartment;
  });

  return { buildingKey, apartments };
}

export function apartmentConflict(input, row, buildingId) {
  if (row.buildingId !== buildingId) return 'building_id';
  if (row.floor !== text(input.floor, 32, 'floor')) return 'floor';
  if (row.addressLabel !== text(input.addressLabel, 160, 'addressLabel')) return 'address_label';
  return null;
}
