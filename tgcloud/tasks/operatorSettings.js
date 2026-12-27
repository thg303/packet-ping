import { asOperatorError } from '../lib/domain/operator-error.js';
import { writeLog } from '../lib/log.js';
import {
  getOrganizerContact,
  getOrganizerTelegramUsername,
  getOwnerTelegramUserId,
} from '../lib/store/operatorSettings.js';
import { getPrivacyPolicyUrl } from '../lib/store/policySettings.js';

export default async function operatorSettings() {
  try {
    const settings = {
      privacyPolicyUrl: await getPrivacyPolicyUrl(),
      organizerContact: await getOrganizerContact(),
      organizerTelegramUsername: await getOrganizerTelegramUsername(),
      ownerTelegramUserId: await getOwnerTelegramUserId(),
    };
    writeLog('operator.settings', { operation: 'read', outcome: 'completed' });
    return settings;
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.settings', {
      operation: 'read',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
