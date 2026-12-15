import { blob, index, integer, sql, table, text, uniqueIndex } from 'sdk/db';

const createdAt = () => integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`);

export const buildings = table('buildings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provisioningKey: text('provisioning_key').notNull(),
  status: text('status').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  provisioningKeyIdx: uniqueIndex('uidx_buildings_provisioning_key').on(t.provisioningKey),
}));

export const apartments = table('apartments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  provisioningKey: text('provisioning_key').notNull(),
  floor: text('floor').notNull(),
  addressLabel: text('address_label').notNull(),
  planBlob: blob('plan_blob'),
  planFileId: text('plan_file_id'),
  status: text('status').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_apartments_building_status').on(t.buildingId, t.status),
  buildingProvisioningIdx: uniqueIndex('uidx_apartments_building_provisioning')
    .on(t.buildingId, t.provisioningKey),
}));

export const households = table('households', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  apartmentId: integer('apartment_id').notNull(),
  mailboxKey: text('mailbox_key').notNull(),
  status: text('status').notNull(),
  disambiguator: text('disambiguator'),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_households_building_status').on(t.buildingId, t.status),
  apartmentIdx: index('idx_households_apartment').on(t.apartmentId),
  buildingMailboxIdx: uniqueIndex('uidx_households_building_mailbox').on(t.buildingId, t.mailboxKey),
}));

export const pickupPreferences = table('pickup_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  availabilityText: text('availability_text').notNull().default(''),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  householdIdx: uniqueIndex('uidx_pickup_preferences_household').on(t.householdId),
}));

export const deliveryAliases = table('delivery_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  displayLabel: text('display_label').notNull(),
  normalizedSearchLabel: text('normalized_search_label').notNull(),
  visibility: text('visibility').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  householdIdx: index('idx_delivery_aliases_household').on(t.householdId),
  normalizedLabelIdx: index('idx_delivery_aliases_normalized_label').on(t.normalizedSearchLabel),
}));

export const members = table('members', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id').notNull(),
  privateChatId: integer('private_chat_id').notNull(),
  householdId: integer('household_id').notNull(),
  buildingId: integer('building_id').notNull(),
  status: text('status').notNull(),
  language: text('language').notNull(),
  joinedAt: integer('joined_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  consumedInvitationId: integer('consumed_invitation_id'),
}, (t) => ({
  activeAccountIdx: uniqueIndex('uidx_members_active_account_building')
    .on(t.telegramUserId, t.buildingId)
    .where(sql`${t.status} = 'active'`),
  consumedInvitationIdx: uniqueIndex('uidx_members_consumed_invitation').on(t.consumedInvitationId),
}));

export const invitations = table('invitations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  requestId: text('request_id').notNull(),
  tokenDigest: text('token_digest').notNull(),
  purpose: text('purpose').notNull(),
  issuerMemberId: integer('issuer_member_id'),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  consumedAt: integer('consumed_at', { mode: 'timestamp' }),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  createdAt: createdAt(),
}, (t) => ({
  tokenDigestIdx: uniqueIndex('uidx_invitations_token_digest').on(t.tokenDigest),
  householdConsumedIdx: index('idx_invitations_household_consumed').on(t.householdId, t.consumedAt),
  householdRequestIdx: uniqueIndex('uidx_invitations_household_request').on(t.householdId, t.requestId),
  openBootstrapIdx: uniqueIndex('uidx_invitations_open_bootstrap').on(t.householdId)
    .where(sql`${t.purpose} = 'bootstrap' AND ${t.consumedAt} IS NULL AND ${t.revokedAt} IS NULL`),
}));

export const parcelReports = table('parcel_reports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  holdingHouseholdId: integer('holding_household_id').notNull(),
  recipientHouseholdId: integer('recipient_household_id').notNull(),
  createdByMemberId: integer('created_by_member_id').notNull(),
  count: integer('count').notNull().default(1),
  state: text('state').notNull(),
  createdAt: createdAt(),
  resolvedAt: integer('resolved_at', { mode: 'timestamp' }),
}, (t) => ({
  buildingStateIdx: index('idx_parcel_reports_building_state').on(t.buildingId, t.state),
  holdingHouseholdIdx: index('idx_parcel_reports_holding_household').on(t.holdingHouseholdId),
  recipientHouseholdIdx: index('idx_parcel_reports_recipient_household').on(t.recipientHouseholdId),
}));

export const reportMessages = table('report_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reportId: integer('report_id').notNull(),
  authorHouseholdId: integer('author_household_id').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  reportCreatedIdx: index('idx_report_messages_report_created').on(t.reportId, t.createdAt),
}));

export const notificationJobs = table('notification_jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reportId: integer('report_id').notNull(),
  eventType: text('event_type').notNull(),
  targetMemberId: integer('target_member_id').notNull(),
  state: text('state').notNull(),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp' }),
  deduplicationKey: text('deduplication_key').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  deduplicationKeyIdx: uniqueIndex('uidx_notification_jobs_deduplication_key').on(t.deduplicationKey),
  stateAttemptIdx: index('idx_notification_jobs_state_next_attempt').on(t.state, t.nextAttemptAt),
}));

export const securityLog = table('security_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  event: text('event').notNull(),
  subjectHash: text('subject_hash'),
  createdAt: createdAt(),
}, (t) => ({
  createdIdx: index('idx_security_log_created').on(t.createdAt),
}));
