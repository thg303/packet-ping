import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateRevokeInput } from '../lib/domain/revoke.js';
import { writeLog } from '../lib/log.js';
import { revokeByAlias } from '../lib/operator-revocation.js';

export default async function operatorRevoke(rawInput) {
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
