import { api } from 'sdk';

import { formatPrintableInvitation, validateInvitationInput } from '../domain/invitations.js';
import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { writeLog } from '../log.js';
import { prepareInvitations, processInvitation } from '../store/invitations.js';
import {
  getOrganizerContact,
  getOrganizerTelegramUsername,
} from '../store/operatorSettings.js';
import { getPrivacyPolicyUrl } from '../store/policySettings.js';

async function botUsername() {
  try {
    const me = await api.getMe();
    if (typeof me?.username !== 'string' || !/^[A-Za-z0-9_]{5,64}$/.test(me.username)) {
      throw new Error('Missing bot username');
    }
    return me.username;
  } catch {
    throw new OperatorError('BOT_USERNAME_UNAVAILABLE', 'Bot username is unavailable');
  }
}

export async function issueInvitations(rawInput) {
  let operation = 'issue';
  const outcomes = [];
  const printables = [];
  try {
    const input = validateInvitationInput(rawInput);
    operation = input.replace ? 'replace' : 'issue';
    const prepared = await prepareInvitations(input);
    const needsCredentials = prepared.some((item) => item.action === 'issue' || item.action === 'replace');
    const username = needsCredentials ? await botUsername() : null;
    let privacyNoticeUrl = input.privacyNoticeUrl;
    let organizerContact = input.organizerContact;
    if (needsCredentials) {
      privacyNoticeUrl ??= await getPrivacyPolicyUrl();
      organizerContact ??= await getOrganizerContact();
      const organizerTelegramUsername = await getOrganizerTelegramUsername();
      if (!privacyNoticeUrl) throw new OperatorError('PRIVACY_URL_MISSING', 'Privacy notice URL is not configured');
      if (!organizerContact) throw new OperatorError('ORGANIZER_CONTACT_MISSING', 'Organizer contact is not configured');
      if (!organizerTelegramUsername) {
        throw new OperatorError(
          'ORGANIZER_USERNAME_MISSING',
          'Organizer Telegram username is not configured',
        );
      }
    }
    for (const item of prepared) {
      const result = await processInvitation(item, {
        requestId: input.requestId,
        replace: input.replace,
      });
      if (result.token) {
        const printable = formatPrintableInvitation({
          ...item,
          buildingKey: input.buildingKey,
          organizerContact,
          privacyNoticeUrl,
          botUsername: username,
          token: result.token,
          expiresAt: result.invitation.expiresAt,
        });
        printables.push(printable);
      }
      outcomes.push(result.kind);
      writeLog('operator.invite', { operation, outcome: result.kind });
    }

    return { outcomes, printables };
  } catch (error) {
    const safeError = asOperatorError(error);
    safeError.outcomes = outcomes;
    safeError.printables = printables;
    writeLog('operator.invite', {
      operation,
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
