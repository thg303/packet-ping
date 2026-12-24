import { asOperatorError } from '../lib/domain/operator-error.js';
import { validatePolicyUrlInput } from '../lib/domain/policy-url.js';
import { writeLog } from '../lib/log.js';
import { setPrivacyPolicyUrl } from '../lib/store/policySettings.js';

export default async function operatorPolicyUrl(rawInput) {
  try {
    const input = validatePolicyUrlInput(rawInput);
    await setPrivacyPolicyUrl(input.privacyPolicyUrl);
    writeLog('operator.policy_url', { operation: 'set', outcome: 'configured' });
    return { configured: true };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.policy_url', {
      operation: 'set',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
