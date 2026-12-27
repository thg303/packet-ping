import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateProvisioningInput } from '../lib/domain/provisioning.js';
import { writeLog } from '../lib/log.js';
import { provision } from '../lib/store/provisioning.js';

export default async function operatorProvision(rawInput) {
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
