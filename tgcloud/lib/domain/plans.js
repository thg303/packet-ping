import { authorizePackageAccess } from './auth.js';
import { invalidInput } from './operator-error.js';
import { key, object } from './operator-input.js';

const MAX_PLAN_PHOTO_WIDTH = 1280;
const MAX_PHOTO_SIZES = 10;
const MAX_FILE_ID_LENGTH = 512;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export const MAX_PLAN_BYTES = 10 * 1024 * 1024;

export function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

function fileId(value, path) {
  if (typeof value !== 'string') throw invalidInput(path);
  const trimmed = value.trim();
  if (trimmed.length < 1
    || trimmed.length > MAX_FILE_ID_LENGTH
    || /\s/.test(trimmed)
    || CONTROL_CHARACTERS.test(trimmed)) {
    throw invalidInput(path);
  }
  return trimmed;
}

function positiveInteger(value, path) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 100000) throw invalidInput(path);
  return value;
}

function fileSize(value, path) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 0) throw invalidInput(path);
  return value;
}

function readPhotoSize(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = typeof value.fileId === 'string' ? value.fileId : value.file_id;
  if (typeof id !== 'string' || !Number.isSafeInteger(value.width) || value.width < 1
    || !Number.isSafeInteger(value.height) || value.height < 1) {
    return null;
  }
  const size = value.fileSize ?? value.file_size ?? null;
  return {
    fileId: id,
    width: value.width,
    height: value.height,
    fileSize: Number.isSafeInteger(size) && size >= 0 ? size : null,
  };
}

export function selectPhotoSize(photoSizes) {
  if (!Array.isArray(photoSizes)) return null;
  const sizes = photoSizes.map(readPhotoSize).filter(Boolean);
  if (sizes.length === 0) return null;

  const downscaled = sizes.filter((size) => size.width <= MAX_PLAN_PHOTO_WIDTH);
  if (downscaled.length === 0) {
    return sizes.reduce((smallest, candidate) => (
      candidate.width < smallest.width
      || (candidate.width === smallest.width && candidate.height < smallest.height)
        ? candidate
        : smallest
    ));
  }
  return downscaled.reduce((largest, candidate) => (
    candidate.width > largest.width
    || (candidate.width === largest.width && candidate.height > largest.height)
      ? candidate
      : largest
  ));
}

export function selectPlanPhotoSize(photo, path = 'photo') {
  if (!Array.isArray(photo) || photo.length < 1 || photo.length > MAX_PHOTO_SIZES) {
    throw invalidInput(path);
  }
  const sizes = photo.map((item, index) => normalizePhotoItem(item, `${path}[${index}]`));
  return selectPhotoSize(sizes);
}

function normalizePhotoItem(item, path) {
  object(item, ['file_id', 'file_unique_id', 'width', 'height', 'file_size'], path);
  const normalized = {
    fileId: fileId(item.file_id, `${path}.file_id`),
    width: positiveInteger(item.width, `${path}.width`),
    height: positiveInteger(item.height, `${path}.height`),
    fileSize: fileSize(item.file_size, `${path}.file_size`),
  };
  if (item.file_unique_id !== undefined && typeof item.file_unique_id !== 'string') {
    throw invalidInput(`${path}.file_unique_id`);
  }
  return normalized;
}

export function validatePlanInput(input) {
  object(input, ['buildingKey', 'apartmentKey', 'photo', 'fileId'], 'input');
  const buildingKey = key(input.buildingKey, 'buildingKey');
  const apartmentKey = key(input.apartmentKey, 'apartmentKey');
  const hasPhoto = input.photo !== undefined;
  const hasFileId = input.fileId !== undefined;
  if (!hasPhoto && !hasFileId) throw invalidInput('photo');
  if (hasPhoto && hasFileId) throw invalidInput('fileId');

  if (hasFileId) {
    return {
      buildingKey,
      apartmentKey,
      selected: {
        fileId: fileId(input.fileId, 'fileId'),
        width: null,
        height: null,
        fileSize: null,
      },
    };
  }

  return { buildingKey, apartmentKey, selected: selectPlanPhotoSize(input.photo) };
}

export function authorizePlanAccess({ member, packageRow, recipientHousehold }) {
  const access = authorizePackageAccess({ member, packageRow, as: 'holder' });
  if (!access.ok) return access;
  if (packageRow.status !== 'waiting' && packageRow.status !== 'picked_up') {
    return { ok: false, reason: 'forbidden' };
  }
  if (!recipientHousehold
    || recipientHousehold.id !== packageRow.recipientHouseholdId
    || recipientHousehold.buildingId !== packageRow.buildingId) {
    return { ok: false, reason: 'forbidden' };
  }
  return { ok: true };
}
