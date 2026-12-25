import { object, text } from './operator-input.js';

export function validateOperatorContactInput(input) {
  object(input, ['organizerContact'], 'input');
  return { organizerContact: text(input.organizerContact, 200, 'organizerContact') };
}
