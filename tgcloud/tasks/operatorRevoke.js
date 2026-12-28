import { revokeMemberFromInput } from '../lib/operator/revocation.js';
export default function operatorRevoke(rawInput) {
  return revokeMemberFromInput(rawInput);
}
