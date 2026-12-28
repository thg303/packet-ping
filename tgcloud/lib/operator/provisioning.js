import { asOperatorError } from '../domain/operator-error.js';
import { validateProvisioningInput } from '../domain/provisioning.js';
import { writeLog } from '../log.js';
import { provision } from '../store/provisioning.js';

export async function provisionFromInput(rawInput) {
  try {
    const input = validateProvisioningInput(rawInput);
    const result = await provision(input);
    const changed = result.created.buildings
      + result.created.apartments
      + result.updated.apartments;
    writeLog('operator.provision', {
      operation: 'create',
      outcome: changed === 0 ? 'unchanged' : 'completed',
    });
    return result;
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.provision', {
      operation: 'create',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
