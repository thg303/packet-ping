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
  addressLabels: text('address_labels', { mode: 'json' }),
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
  mailboxKey: text('mailbox_key').notNull().deprecated('removed in ADR-0027'),
  status: text('status').notNull(),
  disambiguator: text('disambiguator'),
  inactiveAt: integer('inactive_at', { mode: 'timestamp' }),
  createdAt: createdAt(),
}, (t) => ({
  buildingStatusIdx: index('idx_households_building_status').on(t.buildingId, t.status),
  apartmentIdx: index('idx_households_apartment').on(t.apartmentId),
  buildingMailboxIdx: uniqueIndex('uidx_households_building_mailbox').on(t.buildingId, t.mailboxKey)
    .deprecated('removed in ADR-0027'),
}));

export const pickupPreferences = table('pickup_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  timesText: text('times_text'),
  noteText: text('note_text'),
  availabilityText: text('availability_text').deprecated('replaced by times_text and note_text (ADR-0024)'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  householdIdx: uniqueIndex('uidx_pickup_preferences_household').on(t.householdId),
}));

export const stateEntries = table('state_entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  key: text('state_key').notNull(),
  value: text('value', { mode: 'json' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  keyIdx: uniqueIndex('uidx_state_entries_key').on(t.key),
  expiresIdx: index('idx_state_entries_expires').on(t.expiresAt),
}));

export const privacyPolicySettings = table('privacy_policy_settings', {
  id: integer('id').primaryKey(),
  privacyPolicyUrl: text('privacy_policy_url').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const operatorSettings = table('operator_settings', {
  id: integer('id').primaryKey(),
  organizerContact: text('organizer_contact').notNull(),
  organizerTelegramUsername: text('organizer_telegram_username'),
  organizerTelegramUserId: integer('organizer_telegram_user_id'),
  ownerTelegramUserId: integer('owner_telegram_user_id').deprecated('renamed to organizer_telegram_user_id (ADR-0036)'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const supportSettings = table('support_settings', {
  id: integer('id').primaryKey(),
  groupChatId: integer('group_chat_id'),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export const supportThreads = table('support_threads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  memberId: integer('member_id').notNull(),
  householdId: integer('household_id').notNull(),
  buildingId: integer('building_id').notNull(),
  telegramUserId: integer('telegram_user_id').notNull(),
  privateChatId: integer('private_chat_id').notNull(),
  language: text('language').notNull(),
  status: text('status').notNull(),
  groupChatId: integer('group_chat_id').notNull(),
  groupMessageId: integer('group_message_id'),
  groupThreadId: integer('group_thread_id'),
  createdAt: createdAt(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  closedAt: integer('closed_at', { mode: 'timestamp' }),
  closedReason: text('closed_reason'),
}, (t) => ({
  statusIdx: index('idx_support_threads_status').on(t.status),
  memberIdx: index('idx_support_threads_member').on(t.memberId),
  topicIdx: index('idx_support_threads_topic').on(t.groupChatId, t.groupThreadId),
}));

export const supportGroupMessages = table('support_group_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  threadId: integer('thread_id').notNull(),
  groupChatId: integer('group_chat_id').notNull(),
  groupMessageId: integer('group_message_id').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  threadIdx: index('idx_support_group_messages_thread').on(t.threadId),
  messageIdx: uniqueIndex('uidx_support_group_messages_message')
    .on(t.groupChatId, t.groupMessageId),
}));

export const supportMessages = table('support_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  threadId: integer('thread_id').notNull(),
  authorRole: text('author_role').notNull(),
  kind: text('kind').notNull(),
  text: text('text'),
  photoFileId: text('photo_file_id'),
  createdAt: createdAt(),
}, (t) => ({
  threadIdx: index('idx_support_messages_thread').on(t.threadId, t.id),
}));

export const provisioningDrafts = table('provisioning_drafts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id').notNull(),
  buildingKey: text('building_key').notNull(),
  apartments: text('apartments', { mode: 'json' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (t) => ({
  telegramUserIdx: uniqueIndex('uidx_provisioning_drafts_telegram_user').on(t.telegramUserId),
}));

export const deliveryAliases = table('delivery_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  apartmentId: integer('apartment_id').notNull(),
  memberId: integer('member_id'),
  displayLabel: text('display_label').notNull(),
  normalizedSearchLabel: text('normalized_search_label').notNull(),
  visibility: text('visibility').deprecated('aliases are auto-published (ADR-0024)'),
  createdAt: createdAt(),
}, (t) => ({
  householdIdx: index('idx_delivery_aliases_household').on(t.householdId),
  normalizedLabelIdx: index('idx_delivery_aliases_normalized_label').on(t.normalizedSearchLabel),
  apartmentLabelIdx: uniqueIndex('uidx_delivery_aliases_apartment_label')
    .on(t.apartmentId, t.normalizedSearchLabel),
  memberAliasIdx: uniqueIndex('uidx_delivery_aliases_member').on(t.memberId)
    .where(sql`${t.memberId} IS NOT NULL`),
}));

export const members = table('members', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id').notNull(),
  privateChatId: integer('private_chat_id').notNull(),
  householdId: integer('household_id').notNull(),
  buildingId: integer('building_id').notNull(),
  status: text('status').notNull(),
  language: text('language').notNull(),
  notificationsPausedAt: integer('notifications_paused_at', { mode: 'timestamp' }),
  joinedAt: integer('joined_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  revokedAt: integer('revoked_at', { mode: 'timestamp' }),
  consumedInvitationId: integer('consumed_invitation_id'),
}, (t) => ({
  activeAccountIdx: uniqueIndex('uidx_members_active_account_building')
    .on(t.telegramUserId, t.buildingId)
    .where(sql`${t.status} = 'active'`),
  consumedInvitationIdx: uniqueIndex('uidx_members_consumed_invitation').on(t.consumedInvitationId),
}));

export const consentRecords = table('consent_records', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id'),
  policyVersion: text('policy_version').notNull(),
  consentedAt: integer('consented_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (t) => ({
  telegramUserIdx: index('idx_consent_records_telegram_user').on(t.telegramUserId),
}));

export const invitations = table('invitations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  householdId: integer('household_id').notNull(),
  apartmentId: integer('apartment_id').notNull(),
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
  apartmentRequestIdx: uniqueIndex('uidx_invitations_apartment_request').on(t.apartmentId, t.requestId),
  openBootstrapIdx: uniqueIndex('uidx_invitations_open_bootstrap').on(t.householdId)
    .where(sql`${t.purpose} = 'bootstrap' AND ${t.consumedAt} IS NULL AND ${t.revokedAt} IS NULL`),
}));

export const packages = table('packages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  buildingId: integer('building_id').notNull(),
  holdingHouseholdId: integer('holding_household_id').notNull(),
  recipientHouseholdId: integer('recipient_household_id').notNull(),
  recipientAliasId: integer('recipient_alias_id').notNull(),
  recipientLabel: text('recipient_label').notNull(),
  status: text('status').notNull(),
  createdAt: createdAt(),
  pickedUpAt: integer('picked_up_at', { mode: 'timestamp' }),
  cancelledAt: integer('cancelled_at', { mode: 'timestamp' }),
}, (t) => ({
  buildingStatusIdx: index('idx_packages_building_status').on(t.buildingId, t.status),
  holdingHouseholdIdx: index('idx_packages_holding_household').on(t.holdingHouseholdId),
  recipientHouseholdIdx: index('idx_packages_recipient_household').on(t.recipientHouseholdId),
}));

export const packageNotifications = table('package_notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  packageId: integer('package_id').notNull(),
  chatId: integer('chat_id').notNull(),
  messageId: integer('message_id').notNull(),
  createdAt: createdAt(),
}, (t) => ({
  packageIdx: index('idx_package_notifications_package').on(t.packageId),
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
}).deprecated('replaced by packages (ADR-0024)');

export const reportMessages = table('report_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  reportId: integer('report_id').notNull(),
  authorHouseholdId: integer('author_household_id').notNull(),
  body: text('body').notNull(),
  createdAt: createdAt(),
}).deprecated('simple packages have no report message thread (ADR-0024)');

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
}).deprecated('notifications are sent directly without jobs (ADR-0024)');

export const securityLog = table('security_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  event: text('event').notNull(),
  subjectHash: text('subject_hash'),
  createdAt: createdAt(),
}, (t) => ({
  createdIdx: index('idx_security_log_created').on(t.createdAt),
}));
