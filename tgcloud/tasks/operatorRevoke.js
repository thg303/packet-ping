import { asOperatorError } from '../lib/domain/operator-error.js';
import { validateRevokeInput } from '../lib/domain/revoke.js';
import { writeLog } from '../lib/log.js';
import { notifyMembersWithKey, notifyPackageCancelledMembers } from '../lib/notify.js';
import { revokeMember } from '../lib/store/revoke.js';

export default async function operatorRevoke(rawInput) {
  try {
    const input = validateRevokeInput(rawInput);
    const result = await revokeMember({ ...input, now: new Date() });
    if (result.memberNotifyMembers.length > 0) {
      await notifyMembersWithKey({
        members: result.memberNotifyMembers,
        key: 'member_revoked_notify',
        event: 'member_revoked_notify',
      });
    }
    if (result.aliasNotifyMembers.length > 0) {
      await notifyMembersWithKey({
        members: result.aliasNotifyMembers,
        key: 'alias_notify_removed',
        params: { label: result.aliasLabel },
        event: 'alias_notify_removed',
      });
    }
    if (result.cancellationNotifyMembers.length > 0) {
      await notifyPackageCancelledMembers(result.cancellationNotifyMembers);
    }
    const outcome = result.outcome === 'revoked' && result.householdDeactivated
      ? 'revoked_deactivated'
      : result.outcome;
    writeLog('operator.revoke', { operation: 'revoke', outcome });
    return { outcome, householdDeactivated: result.householdDeactivated };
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
