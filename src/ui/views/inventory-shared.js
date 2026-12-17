/** Shared inventory view helpers. */
import { ROLL_STATUS } from '../../domain/inventory.js';

export function rollStatus(roll) {
  if (roll.transit) return { label: 'Transit', tone: 'info' };
  return ROLL_STATUS[roll.status] ?? { label: roll.status, tone: 'muted' };
}
