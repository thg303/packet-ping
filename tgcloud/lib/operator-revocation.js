import {
  notifyMembersWithKey,
  notifyPackageCancelledMembers,
  removeWaitingPackageNotifications,
} from './notify.js';
import { revokeMember } from './store/revoke.js';

export async function revokeByAlias({
  buildingKey,
  apartmentKey,
  normalizedAlias,
  telegramUserId = null,
  now = new Date(),
}) {
  const result = await revokeMember({
    buildingKey,
    apartmentKey,
    normalizedAlias,
    telegramUserId,
    now,
  });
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
  for (const packageId of result.cancelledPackageIds ?? []) {
    await removeWaitingPackageNotifications(packageId);
  }
  if (result.cancellationNotifyMembers.length > 0) {
    await notifyPackageCancelledMembers(result.cancellationNotifyMembers);
  }
  const outcome = result.outcome === 'revoked' && result.householdDeactivated
    ? 'revoked_deactivated'
    : result.outcome;
  return { outcome, householdDeactivated: result.householdDeactivated };
}
