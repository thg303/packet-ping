import { validateOperatorAliasInput } from '../domain/operator-alias.js';
import { asOperatorError } from '../domain/operator-error.js';
import { writeLog } from '../log.js';
import { notifyMembersWithKey } from '../notify.js';
import { revokeByAlias } from '../operator-revocation.js';
import { findActiveUnpausedMembers } from '../store/members.js';
import {
  createOperatorAlias,
  deleteOperatorAlias,
  listOperatorAliases,
  updateOperatorAlias,
} from '../store/operatorAliases.js';

async function notifyAliasMembers(householdId, key, label) {
  const members = await findActiveUnpausedMembers(householdId);
  if (members.length === 0) return;
  await notifyMembersWithKey({
    members,
    key,
    params: { label },
    event: key,
  });
}

export async function runAliasAction(rawInput) {
  let operation = 'unknown';
  try {
    const input = validateOperatorAliasInput(rawInput);
    operation = input.action;

    if (operation === 'list') {
      const aliases = await listOperatorAliases();
      writeLog('operator.alias', { operation, outcome: 'completed' });
      return { aliases };
    }

    if (operation === 'create') {
      const result = await createOperatorAlias({
        buildingKey: input.buildingKey,
        apartmentKey: input.apartmentKey,
        householdId: input.householdId,
        displayLabel: input.alias,
        normalizedSearchLabel: input.normalizedAlias,
      });
      await notifyAliasMembers(result.householdId, 'alias_notify_added', result.alias.alias);
      writeLog('operator.alias', { operation, outcome: 'created' });
      return { outcome: 'created', alias: result.alias };
    }

    if (operation === 'update') {
      const result = await updateOperatorAlias({
        buildingKey: input.buildingKey,
        apartmentKey: input.apartmentKey,
        normalizedAlias: input.normalizedAlias,
        displayLabel: input.newAlias,
        normalizedSearchLabel: input.normalizedNewAlias,
      });
      await notifyAliasMembers(result.householdId, 'alias_notify_updated', result.alias.alias);
      writeLog('operator.alias', { operation, outcome: 'updated' });
      return { outcome: 'updated', alias: result.alias };
    }

    const deleted = await deleteOperatorAlias({
      buildingKey: input.buildingKey,
      apartmentKey: input.apartmentKey,
      normalizedAlias: input.normalizedAlias,
    });
    if (deleted.kind === 'member_alias') {
      const outcome = await revokeByAlias({
        buildingKey: input.buildingKey,
        apartmentKey: input.apartmentKey,
        normalizedAlias: input.normalizedAlias,
        now: new Date(),
      });
      writeLog('operator.alias', { operation, outcome: outcome.outcome });
      return outcome;
    }

    await notifyAliasMembers(deleted.householdId, 'alias_notify_removed', deleted.aliasLabel);
    writeLog('operator.alias', { operation, outcome: 'alias_removed' });
    return { outcome: 'alias_removed', householdDeactivated: false };
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.alias', {
      operation,
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}

export async function listAliases() {
  const result = await runAliasAction({ action: 'list' });
  return result.aliases;
}
