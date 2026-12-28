import { validateRevokeInput } from '../domain/revoke.js';
import { asOperatorError } from '../domain/operator-error.js';
import { writeLog } from '../log.js';
import { revokeByAlias } from '../operator-revocation.js';

export async function revokeMemberFromInput(rawInput) {
  try {
    const input = validateRevokeInput(rawInput);
    const result = await revokeByAlias({ ...input, now: new Date() });
    writeLog('operator.revoke', { operation: 'revoke', outcome: result.outcome });
    return result;
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.revoke', {
      operation: 'revoke',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
