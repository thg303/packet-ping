import { api } from 'sdk';

import { asOperatorError, OperatorError } from '../domain/operator-error.js';
import { MAX_PLAN_BYTES, toBytes, validatePlanInput } from '../domain/plans.js';
import { writeLog } from '../log.js';
import { saveApartmentPlan } from '../store/plans.js';

export async function storePlanFromInput(rawInput) {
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
    writeLog('operator.plan', { operation: 'store', outcome: result.outcome });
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
