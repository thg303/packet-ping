import { validateOperatorContactInput } from '../domain/operator-contact.js';
import { asOperatorError } from '../domain/operator-error.js';
import { validateOwnerInput } from '../domain/owner.js';
import { validatePolicyUrlInput } from '../domain/policy-url.js';
import { writeLog } from '../log.js';
import {
  getOrganizerContact,
  getOrganizerTelegramUsername,
  getOwnerTelegramUserId,
  setOrganizerContact,
  setOwnerSettings,
} from '../store/operatorSettings.js';
import { getPrivacyPolicyUrl, setPrivacyPolicyUrl } from '../store/policySettings.js';

export async function readOperatorSettings() {
  return {
    privacyPolicyUrl: await getPrivacyPolicyUrl(),
    organizerContact: await getOrganizerContact(),
    organizerTelegramUsername: await getOrganizerTelegramUsername(),
    ownerTelegramUserId: await getOwnerTelegramUserId(),
  };
}

async function runSettings(event, operation, work) {
  try {
    await work();
    writeLog(event, { operation, outcome: 'configured' });
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog(event, { operation, outcome: 'failed', error_name: safeError.code });
    throw safeError;
  }
}

export async function configureContact(rawInput) {
  await runSettings('operator.contact', 'set', async () => {
    const input = validateOperatorContactInput(rawInput);
    await setOrganizerContact(input.organizerContact);
  });
  return { configured: true };
}

export async function configurePolicyUrl(rawInput) {
  await runSettings('operator.policy_url', 'set', async () => {
    const input = validatePolicyUrlInput(rawInput);
    await setPrivacyPolicyUrl(input.privacyPolicyUrl);
  });
  return { configured: true };
}

export async function configureOwner(rawInput) {
  await runSettings('operator.owner', 'set', async () => {
    const input = validateOwnerInput(rawInput);
    await setOwnerSettings(input);
  });
  return { configured: true };
}
