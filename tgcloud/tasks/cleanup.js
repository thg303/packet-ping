import { writeLog } from '../lib/log.js';
import { runRetentionCleanup } from '../lib/store/cleanup.js';

export default async function cleanup() {
  try {
    const result = await runRetentionCleanup({ now: new Date() });
    writeLog('retention.cleanup', { operation: 'cleanup', outcome: 'completed' });
    return result;
  } catch (error) {
    writeLog('retention.cleanup', {
      operation: 'cleanup',
      outcome: 'failed',
      error_name: typeof error?.name === 'string' ? error.name : 'Error',
    });
    throw error;
  }
}
