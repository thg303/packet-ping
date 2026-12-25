import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateOperatorContactInput } from '../lib/domain/operator-contact.js';
import { writeLog } from '../lib/log.js';
import { setOrganizerContact } from '../lib/store/operatorSettings.js';

export default async function operatorContact(rawInput) {
  try {
    const input = validateOperatorContactInput(rawInput);
    await setOrganizerContact(input.organizerContact);
    writeLog('operator.contact', { operation: 'set', outcome: 'configured' });
    return { configured: true };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.contact', {
      operation: 'set',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
