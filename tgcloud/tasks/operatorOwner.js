import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateOwnerInput } from '../lib/domain/owner.js';
import { writeLog } from '../lib/log.js';
import { setOwnerTelegramUserId } from '../lib/store/operatorSettings.js';

export default async function operatorOwner(rawInput) {
  try {
    const input = validateOwnerInput(rawInput);
    await setOwnerTelegramUserId(input.ownerTelegramUserId);
    writeLog('operator.owner', { operation: 'set', outcome: 'configured' });
    return { configured: true };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.owner', {
      operation: 'set',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
