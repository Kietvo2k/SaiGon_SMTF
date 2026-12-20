// Chạy transaction Firestore có thử lại khi bị ABORTED (M1-HARDEN, tối đa 3 lần).
import type { Firestore, Transaction } from 'firebase-admin/firestore';

export function isTransactionAborted(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 10 || code === 'ABORTED' || code === 'aborted') return true;
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /\bABORTED\b|too much contention|transaction.*abort/i.test(message);
}

export async function runTransactionWithRetry<T>(
  db: Firestore,
  fn: (tx: Transaction) => Promise<T>,
  options: { attempts?: number; delayMs?: number } = {},
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const delayMs = options.delayMs ?? 25;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await db.runTransaction(fn);
    } catch (error) {
      lastError = error;
      if (!isTransactionAborted(error) || attempt === attempts) throw error;
      if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
