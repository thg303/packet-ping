import { invalidInput } from './operator-error.js';

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function object(value, allowed, path) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidInput(path);
  const allowedSet = new Set(allowed);
  for (const field of Object.keys(value)) {
    if (!allowedSet.has(field)) throw invalidInput(path === 'input' ? field : `${path}.${field}`);
  }
  return value;
}

export function key(value, path) {
  if (typeof value !== 'string' || !KEY_PATTERN.test(value)) throw invalidInput(path);
  return value;
}

export function text(value, max, path) {
  if (typeof value !== 'string') throw invalidInput(path);
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max || CONTROL_CHARACTERS.test(trimmed)) {
    throw invalidInput(path);
  }
  return trimmed;
}

export function list(value, min, max, path, optional = false) {
  if (value === undefined && optional) return [];
  if (!Array.isArray(value) || value.length < min || value.length > max) throw invalidInput(path);
  return value;
}
