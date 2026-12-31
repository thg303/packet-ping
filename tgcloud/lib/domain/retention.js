const DAY_SECONDS = 24 * 60 * 60;

export const INVITATION_RETENTION_SECONDS = 90 * DAY_SECONDS;
export const SECURITY_LOG_RETENTION_SECONDS = 90 * DAY_SECONDS;
export const CONSENT_RETENTION_SECONDS = 3 * 365 * DAY_SECONDS;
export const INACTIVE_RETENTION_SECONDS = CONSENT_RETENTION_SECONDS;
export const SUPPORT_INACTIVE_SECONDS = 7 * DAY_SECONDS;
export const SUPPORT_RETENTION_SECONDS = 90 * DAY_SECONDS;

export function retentionCutoffs(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError('Invalid clock reading');
  }
  const nowSeconds = Math.floor(now.getTime() / 1000);
  return {
    nowSeconds,
    invitationsBefore: nowSeconds - INVITATION_RETENTION_SECONDS,
    securityLogsBefore: nowSeconds - SECURITY_LOG_RETENTION_SECONDS,
    consentBefore: nowSeconds - CONSENT_RETENTION_SECONDS,
    inactiveBefore: nowSeconds - INACTIVE_RETENTION_SECONDS,
    supportInactiveBefore: nowSeconds - SUPPORT_INACTIVE_SECONDS,
    supportBefore: nowSeconds - SUPPORT_RETENTION_SECONDS,
  };
}

export function retentionStatements(cutoffs) {
  return [
    {
      name: 'orphanApartments',
      sql: `DELETE FROM apartments
        WHERE NOT EXISTS (
          SELECT 1 FROM buildings WHERE buildings.id = apartments.building_id
        )`,
    },
    {
      name: 'orphanHouseholds',
      sql: `DELETE FROM households
        WHERE NOT EXISTS (
          SELECT 1 FROM buildings WHERE buildings.id = households.building_id
        ) OR NOT EXISTS (
          SELECT 1 FROM apartments WHERE apartments.id = households.apartment_id
        )`,
    },
    {
      // An apartment is dropped only when every household is inactive and the
      // most recent deactivation is past the window; empty apartments are kept.
      name: 'expiredInactiveApartments',
      sql: `DELETE FROM apartments
        WHERE NOT EXISTS (
          SELECT 1 FROM households
          WHERE households.apartment_id = apartments.id
            AND households.status IN ('active', 'pending')
        ) AND NOT EXISTS (
          SELECT 1 FROM households
          WHERE households.apartment_id = apartments.id
            AND (households.inactive_at IS NULL OR households.inactive_at > :inactiveBefore)
        ) AND EXISTS (
          SELECT 1 FROM households
          WHERE households.apartment_id = apartments.id
        )`,
      params: { ':inactiveBefore': cutoffs.inactiveBefore },
    },
    {
      name: 'expiredInactiveHouseholds',
      sql: `DELETE FROM households
        WHERE status = 'inactive' AND inactive_at <= :inactiveBefore`,
      params: { ':inactiveBefore': cutoffs.inactiveBefore },
    },
    {
      name: 'abandonedPendingInvitations',
      sql: `DELETE FROM invitations
        WHERE purpose = 'bootstrap'
          AND EXISTS (
            SELECT 1 FROM households
            WHERE households.id = invitations.household_id
              AND households.status = 'pending'
          )
          AND (
            invitations.consumed_at IS NOT NULL
            OR invitations.revoked_at IS NOT NULL
            OR invitations.expires_at <= :nowSeconds
          )`,
      params: { ':nowSeconds': cutoffs.nowSeconds },
    },
    {
      name: 'abandonedPendingHouseholds',
      sql: `DELETE FROM households
        WHERE status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM invitations
            WHERE invitations.household_id = households.id
              AND invitations.consumed_at IS NULL
              AND invitations.revoked_at IS NULL
              AND invitations.expires_at > :nowSeconds
          )
          AND NOT EXISTS (
            SELECT 1 FROM members WHERE members.household_id = households.id
          )`,
      params: { ':nowSeconds': cutoffs.nowSeconds },
    },
    {
      name: 'orphanMembers',
      sql: `DELETE FROM members
        WHERE NOT EXISTS (
          SELECT 1 FROM households WHERE households.id = members.household_id
        ) OR NOT EXISTS (
          SELECT 1 FROM buildings WHERE buildings.id = members.building_id
        )`,
    },
    {
      name: 'staleAliases',
      sql: `DELETE FROM delivery_aliases
        WHERE NOT EXISTS (
          SELECT 1 FROM households
          WHERE households.id = delivery_aliases.household_id
            AND households.status = 'active'
        ) OR (
          delivery_aliases.member_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM members
            WHERE members.id = delivery_aliases.member_id
              AND members.household_id = delivery_aliases.household_id
              AND members.status = 'active'
          )
        )`,
    },
    {
      name: 'orphanPickupPreferences',
      sql: `DELETE FROM pickup_preferences
        WHERE NOT EXISTS (
          SELECT 1 FROM households WHERE households.id = pickup_preferences.household_id
        )`,
    },
    {
      name: 'orphanPackages',
      sql: `DELETE FROM packages
        WHERE NOT EXISTS (
          SELECT 1 FROM buildings WHERE buildings.id = packages.building_id
        ) OR NOT EXISTS (
          SELECT 1 FROM households WHERE households.id = packages.holding_household_id
        ) OR NOT EXISTS (
          SELECT 1 FROM households WHERE households.id = packages.recipient_household_id
        )`,
    },
    {
      name: 'orphanPackageNotifications',
      sql: `DELETE FROM package_notifications
        WHERE NOT EXISTS (
          SELECT 1 FROM packages
          WHERE packages.id = package_notifications.package_id
            AND packages.status = 'waiting'
        )`,
    },
    {
      name: 'staleInvitations',
      sql: `DELETE FROM invitations
        WHERE NOT EXISTS (
          SELECT 1 FROM households WHERE households.id = invitations.household_id
        ) OR (
          invitations.purpose = 'delegated'
          AND NOT EXISTS (
            SELECT 1 FROM households
            WHERE households.id = invitations.household_id
              AND households.status = 'active'
          )
        ) OR MIN(
          invitations.expires_at,
          COALESCE(invitations.consumed_at, invitations.expires_at),
          COALESCE(invitations.revoked_at, invitations.expires_at)
        ) <= :invitationsBefore`,
      params: { ':invitationsBefore': cutoffs.invitationsBefore },
    },
    {
      name: 'clearedMemberInvitationLinks',
      sql: `UPDATE members
        SET consumed_invitation_id = NULL
        WHERE consumed_invitation_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM invitations WHERE invitations.id = members.consumed_invitation_id
          )`,
    },
    {
      name: 'expiredSecurityLogs',
      sql: `DELETE FROM security_log WHERE created_at <= :securityLogsBefore`,
      params: { ':securityLogsBefore': cutoffs.securityLogsBefore },
    },
    {
      // Measured from consented_at: no unlink timestamp exists to count "after unlink" from.
      name: 'expiredConsentRecords',
      sql: `DELETE FROM consent_records
        WHERE telegram_user_id IS NULL AND consented_at <= :consentBefore`,
      params: { ':consentBefore': cutoffs.consentBefore },
    },
    {
      name: 'closedInactiveSupportThreads',
      sql: `UPDATE support_threads
        SET status = 'closed', closed_at = :nowSeconds, updated_at = :nowSeconds,
            closed_reason = 'inactive'
        WHERE status = 'open' AND updated_at <= :supportInactiveBefore`,
      params: {
        ':nowSeconds': cutoffs.nowSeconds,
        ':supportInactiveBefore': cutoffs.supportInactiveBefore,
      },
    },
    {
      name: 'closedMemberlessSupportThreads',
      sql: `UPDATE support_threads
        SET status = 'closed', closed_at = :nowSeconds, updated_at = :nowSeconds,
            closed_reason = 'member_inactive'
        WHERE status = 'open'
          AND NOT EXISTS (
            SELECT 1 FROM members
            WHERE members.id = support_threads.member_id
              AND members.status = 'active'
          )`,
      params: { ':nowSeconds': cutoffs.nowSeconds },
    },
    {
      name: 'expiredSupportMessages',
      sql: `DELETE FROM support_messages
        WHERE NOT EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_messages.thread_id
        ) OR EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_messages.thread_id
            AND support_threads.status = 'closed'
            AND support_threads.closed_at IS NOT NULL
            AND support_threads.closed_at <= :supportBefore
        )`,
      params: { ':supportBefore': cutoffs.supportBefore },
    },
    {
      name: 'expiredSupportGroupMessages',
      sql: `DELETE FROM support_group_messages
        WHERE NOT EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_group_messages.thread_id
        ) OR EXISTS (
          SELECT 1 FROM support_threads
          WHERE support_threads.id = support_group_messages.thread_id
            AND support_threads.status = 'closed'
            AND support_threads.closed_at IS NOT NULL
            AND support_threads.closed_at <= :supportBefore
        )`,
      params: { ':supportBefore': cutoffs.supportBefore },
    },
    {
      name: 'expiredSupportThreads',
      sql: `DELETE FROM support_threads
        WHERE status = 'closed'
          AND closed_at IS NOT NULL
          AND closed_at <= :supportBefore`,
      params: { ':supportBefore': cutoffs.supportBefore },
    },
    {
      name: 'expiredState',
      sql: `DELETE FROM state_entries WHERE expires_at <= :nowSeconds`,
      params: { ':nowSeconds': cutoffs.nowSeconds },
    },
  ];
}
