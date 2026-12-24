import { invalidInput } from './operator-error.js';
import { object, text } from './operator-input.js';
import { isValidHttpsUrl } from './invitations.js';

export function validatePolicyUrlInput(input) {
  object(input, ['privacyPolicyUrl'], 'input');
  const privacyPolicyUrl = text(input.privacyPolicyUrl, 500, 'privacyPolicyUrl');
  if (!isValidHttpsUrl(privacyPolicyUrl)) throw invalidInput('privacyPolicyUrl');
  return { privacyPolicyUrl };
}
