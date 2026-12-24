import db, { eq } from 'sdk/db';

import { privacyPolicySettings } from '../../schema.js';

const POLICY_SETTING_ID = 1;

export async function getPrivacyPolicyUrl() {
  const row = await db.select({ privacyPolicyUrl: privacyPolicySettings.privacyPolicyUrl })
    .from(privacyPolicySettings)
    .where(eq(privacyPolicySettings.id, POLICY_SETTING_ID))
    .get();
  return typeof row?.privacyPolicyUrl === 'string' && row.privacyPolicyUrl.length > 0
    ? row.privacyPolicyUrl
    : null;
}

export async function setPrivacyPolicyUrl(privacyPolicyUrl, now = new Date()) {
  const updatedAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  await db.insert(privacyPolicySettings).values({
    id: POLICY_SETTING_ID,
    privacyPolicyUrl,
    updatedAt,
  }).onConflictDoUpdate({
    target: privacyPolicySettings.id,
    set: { privacyPolicyUrl, updatedAt },
  }).run();
}
