import { configureOwner } from '../lib/operator/settings.js';
export default function operatorOwner(rawInput) {
  return configureOwner(rawInput);
}
