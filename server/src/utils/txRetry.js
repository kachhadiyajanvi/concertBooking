import mongoose from 'mongoose';

function isTransientTxError(err) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function') {
    if (err.hasErrorLabel('TransientTransactionError')) return true;
    if (err.hasErrorLabel('UnknownTransactionCommitResult')) return true;
  }
  // WriteConflict (112) and LockTimeout (24) occur legitimately under heavy seat contention
  return err.code === 112 || err.code === 24;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs a callback inside a MongoDB ACID transaction with automatic jittered retry
 * on transient write conflicts (e.g., 50 buyers hitting the exact same seat at once).
 */
export async function withTransaction(fn, { maxRetries = 8, baseDelayMs = 12 } = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(
        async () => {
          result = await fn(session);
        },
        {
          readConcern: { level: 'majority' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        }
      );
      return result;
    } catch (err) {
      if (isTransientTxError(err) && attempt < maxRetries) {
        const jitter = Math.random() * baseDelayMs * Math.pow(1.6, Math.min(attempt, 5));
        await sleep(baseDelayMs + jitter);
        continue;
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }
}
