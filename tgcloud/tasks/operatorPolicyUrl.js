import { configurePolicyUrl } from '../lib/operator/settings.js';
export default function operatorPolicyUrl(rawInput) {
  return configurePolicyUrl(rawInput);
}
