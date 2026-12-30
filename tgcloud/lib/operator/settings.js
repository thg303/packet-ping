import { validateOperatorContactInput } from '../domain/operator-contact.js';
import { asOperatorError } from '../domain/operator-error.js';
import { validateOrganizerInput } from '../domain/organizer.js';
import { validatePolicyUrlInput } from '../domain/policy-url.js';
import { validateSupportGroupInput } from '../domain/support.js';
import { writeLog } from '../log.js';
import {
  getOrganizerContact,
  getOrganizerTelegramUsername,
  getOrganizerTelegramUserId,
  setOrganizerContact,
  setOrganizerSettings,
} from '../store/operatorSettings.js';
import { getPrivacyPolicyUrl, setPrivacyPolicyUrl } from '../store/policySettings.js';
import { getSupportGroupChatId, setSupportGroupChatId } from '../store/supportSettings.js';

export async function readOperatorSettings() {
  return {
    privacyPolicyUrl: await getPrivacyPolicyUrl(),
    organizerContact: await getOrganizerContact(),
    organizerTelegramUsername: await getOrganizerTelegramUsername(),
    organizerTelegramUserId: await getOrganizerTelegramUserId(),
    supportGroupChatId: await getSupportGroupChatId(),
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

export async function configureOrganizer(rawInput) {
  await runSettings('operator.organizer', 'set', async () => {
    const input = validateOrganizerInput(rawInput);
    await setOrganizerSettings(input);
  });
  return { configured: true };
}

export async function configureSupportGroup(rawInput) {
  await runSettings('operator.support_group', 'set', async () => {
    const input = validateSupportGroupInput(rawInput);
    await setSupportGroupChatId(input.supportGroupChatId);
  });
  return { configured: true };
}
