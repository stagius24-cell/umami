import type { MealRatingRecord } from '@shared/types/domain';
import { ApiError, api, type CreateMealPayload, type UpdateMealPayload } from './api';

const DB_NAME = 'umami-offline-v3';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_QUEUE = 'mutationQueue';

export type QueuedMutation =
  | {
      mutationId: string;
      kind: 'create';
      payload: CreateMealPayload;
      createdAt: string;
      attempts: number;
      nextRetryAt?: number;
    }
  | {
      mutationId: string;
      kind: 'update';
      id: string;
      payload: UpdateMealPayload;
      createdAt: string;
      attempts: number;
      nextRetryAt?: number;
    }
  | {
      mutationId: string;
      kind: 'delete';
      id: string;
      expectedRevision?: number;
      createdAt: string;
      attempts: number;
      nextRetryAt?: number;
    };

export interface SyncConflict {
  mutation: QueuedMutation;
  serverRevision: number;
  serverEntry?: MealRatingRecord;
  message: string;
}

export function computeBackoffDelayMs(attempts: number): number {
  const safeAttempts = Math.max(0, Math.min(attempts, 8));
  return Math.min(300_000, 2000 * Math.pow(2, safeAttempts));
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'mutationId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in private browsing or restricted contexts
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    const res = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function enqueueMutation(mutation: QueuedMutation): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(mutation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listPendingMutations(): Promise<QueuedMutation[]> {
  try {
    const db = await openDb();
    const items = await new Promise<QueuedMutation[]>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedMutation[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeMutation(mutationId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(mutationId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export interface QueueProcessorDeps {
  create: (payload: CreateMealPayload & { mutationId: string }) => Promise<unknown>;
  update: (id: string, payload: UpdateMealPayload & { mutationId: string }) => Promise<unknown>;
  remove: (id: string, opts: { mutationId: string; expectedRevision?: number }) => Promise<unknown>;
  removeFromQueue: (mutationId: string) => Promise<void>;
  updateInQueue: (mutation: QueuedMutation) => Promise<void>;
  now?: () => number;
}

export async function processMutationQueue(
  pending: QueuedMutation[],
  deps: QueueProcessorDeps,
  opts?: { force?: boolean },
): Promise<{
  synced: number;
  conflicts: SyncConflict[];
  remaining: number;
}> {
  const nowFn = deps.now ?? (() => Date.now());
  const now = nowFn();
  let synced = 0;
  let remaining = pending.length;
  const conflicts: SyncConflict[] = [];

  for (const mut of pending) {
    if (!opts?.force && mut.nextRetryAt && mut.nextRetryAt > now) {
      continue;
    }
    try {
      if (mut.kind === 'create') {
        await deps.create({ ...mut.payload, mutationId: mut.mutationId });
      } else if (mut.kind === 'update') {
        await deps.update(mut.id, { ...mut.payload, mutationId: mut.mutationId });
      } else {
        await deps.remove(mut.id, {
          mutationId: mut.mutationId,
          expectedRevision: mut.expectedRevision,
        });
      }
      await deps.removeFromQueue(mut.mutationId);
      synced += 1;
      remaining -= 1;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        conflicts.push({
          mutation: mut,
          serverRevision: Number(err.details?.serverRevision ?? 0),
          serverEntry: err.details?.serverEntry as MealRatingRecord | undefined,
          message: err.message,
        });
        await deps.removeFromQueue(mut.mutationId);
        remaining -= 1;
      } else if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 408 &&
        err.status !== 429
      ) {
        // Non-retryable client error; remove to prevent permanent queue blockage.
        await deps.removeFromQueue(mut.mutationId);
        remaining -= 1;
      } else {
        // Network/offline/5xx/429: keep queued with exponential backoff (capped at 5 min).
        const nextAttempts = mut.attempts + 1;
        await deps.updateInQueue({
          ...mut,
          attempts: nextAttempts,
          nextRetryAt: nowFn() + computeBackoffDelayMs(nextAttempts),
        });
        break;
      }
    }
  }

  return { synced, conflicts, remaining: Math.max(0, remaining) };
}

export async function flushMutationQueue(opts?: { force?: boolean }): Promise<{
  synced: number;
  conflicts: SyncConflict[];
  remaining: number;
}> {
  const pending = await listPendingMutations();
  return processMutationQueue(
    pending,
    {
      create: (payload) => api.diary.create(payload),
      update: (id, payload) => api.diary.update(id, payload),
      remove: (id, reqOpts) => api.diary.remove(id, reqOpts),
      removeFromQueue: removeMutation,
      updateInQueue: enqueueMutation,
    },
    opts,
  );
}
