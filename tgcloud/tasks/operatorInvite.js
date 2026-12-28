import { issueInvitations } from '../lib/operator/invitations.js';

export default async function operatorInvite(rawInput) {
  try {
    const result = await issueInvitations(rawInput);
    for (const printable of result.printables) console.log(printable);
    return { outcomes: result.outcomes };
  } catch (error) {
    for (const printable of error?.printables ?? []) console.log(printable);
    throw error;
  }
}
