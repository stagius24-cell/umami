import type { Context } from 'hono';
import type { WorkerEnv, AppVariables } from '../env';

export async function checkRateLimit(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  scope: string,
  identifier: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<boolean> {
  const bucketKey = `${scope}:${identifier}`;
  const now = new Date();
  const nextReset = new Date(now.getTime() + windowSeconds * 1000).toISOString();

  const existing = await c.env.DB.prepare(
    'SELECT count, reset_at FROM rate_limit_buckets WHERE bucket_key = ?',
  )
    .bind(bucketKey)
    .first<{ count: number; reset_at: string }>();

  if (!existing || new Date(existing.reset_at).getTime() <= now.getTime()) {
    await c.env.DB.prepare(
      `INSERT INTO rate_limit_buckets (bucket_key, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
    )
      .bind(bucketKey, nextReset)
      .run();
    return true;
  }

  if (existing.count >= maxRequests) {
    return false;
  }

  await c.env.DB.prepare('UPDATE rate_limit_buckets SET count = count + 1 WHERE bucket_key = ?')
    .bind(bucketKey)
    .run();
  return true;
}
