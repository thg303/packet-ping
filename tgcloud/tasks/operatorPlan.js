import { api } from 'sdk';

import { asOperatorError, OperatorError } from '../lib/domain/operator-error.js';
import { MAX_PLAN_BYTES, validatePlanInput } from '../lib/domain/plans.js';
import { writeLog } from '../lib/log.js';
import { saveApartmentPlan } from '../lib/store/plans.js';

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

export default async function operatorPlan(rawInput) {
  try {
    const input = validatePlanInput(rawInput);

    let downloaded;
    try {
      downloaded = await api.getFileContent(input.selected.fileId);
    } catch {
      throw new OperatorError('PLAN_UNAVAILABLE', 'Apartment plan could not be downloaded');
    }
    const bytes = toBytes(downloaded);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_PLAN_BYTES) {
      throw new OperatorError('PLAN_UNAVAILABLE', 'Apartment plan could not be stored');
    }

    const result = await saveApartmentPlan({
      buildingKey: input.buildingKey,
      apartmentKey: input.apartmentKey,
      blob: bytes,
      fileId: input.selected.fileId,
    });
    writeLog('operator.plan', {
      operation: 'store',
      outcome: result.outcome,
    });
    return result;
  } catch (error) {
    const safeError = asOperatorError(error);
    writeLog('operator.plan', {
      operation: 'store',
      outcome: 'failed',
      error_name: safeError.code,
    });
    throw safeError;
  }
}
