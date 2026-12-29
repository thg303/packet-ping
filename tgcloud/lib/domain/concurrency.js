export const CONSUME_INVITATION_SQL = `UPDATE invitations
  SET consumed_at = :now
  WHERE id = :invitationId
    AND consumed_at IS NULL
    AND revoked_at IS NULL
    AND expires_at > :now`;

export const PICK_UP_PACKAGE_SQL = `UPDATE packages
  SET status = 'picked_up', picked_up_at = :now
  WHERE id = :packageId
    AND building_id = :buildingId
    AND recipient_household_id = :householdId
    AND status = 'waiting'`;

export const CANCEL_WAITING_PACKAGE_SQL = `UPDATE packages
  SET status = 'cancelled', cancelled_at = :now
  WHERE id = :packageId
    AND building_id = :buildingId
    AND holding_household_id = :householdId
    AND status = 'waiting'`;

export const REASSIGN_WAITING_PACKAGE_SQL = `UPDATE packages
  SET recipient_household_id = :recipientHouseholdId,
      recipient_alias_id = :recipientAliasId,
      recipient_label = :recipientLabel
  WHERE id = :packageId
    AND building_id = :buildingId
    AND holding_household_id = :householdId
    AND status = 'waiting'`;

function unixSeconds(now) {
  return Math.floor(now.getTime() / 1000);
}

export function consumeInvitationStatement({ invitationId, now }) {
  return {
    sql: CONSUME_INVITATION_SQL,
    params: {
      ':invitationId': invitationId,
      ':now': unixSeconds(now),
    },
  };
}

export function pickUpPackageStatement({ packageId, buildingId, householdId, now }) {
  return {
    sql: PICK_UP_PACKAGE_SQL,
    params: {
      ':packageId': packageId,
      ':buildingId': buildingId,
      ':householdId': householdId,
      ':now': unixSeconds(now),
    },
  };
}

export function cancelWaitingPackageStatement({ packageId, buildingId, householdId, now }) {
  return {
    sql: CANCEL_WAITING_PACKAGE_SQL,
    params: {
      ':packageId': packageId,
      ':buildingId': buildingId,
      ':householdId': householdId,
      ':now': unixSeconds(now),
    },
  };
}

export function reassignWaitingPackageStatement({
  packageId,
  buildingId,
  householdId,
  recipientHouseholdId,
  recipientAliasId,
  recipientLabel,
}) {
  return {
    sql: REASSIGN_WAITING_PACKAGE_SQL,
    params: {
      ':packageId': packageId,
      ':buildingId': buildingId,
      ':householdId': householdId,
      ':recipientHouseholdId': recipientHouseholdId,
      ':recipientAliasId': recipientAliasId,
      ':recipientLabel': recipientLabel,
    },
  };
}
