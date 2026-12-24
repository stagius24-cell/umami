import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import {
  createSession,
  destroySession,
  ensureUserDefaults,
  hashPassword,
  requireAuth,
  resolveAuthenticatedUser,
  verifyPassword,
} from '../middleware/auth';
import { checkRateLimit } from '../middleware/rateLimit';
import { deleteAllUserMedia } from '../services/media';

const registerSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(60),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
});

export const authRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

authRoutes.post('/register', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const ok = await checkRateLimit(c, 'auth_reg', ip, 12, 300);
  if (!ok) return c.json({ error: 'Too many requests. Please wait a moment.' }, 429);

  const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid registration details', issues: parsed.error.issues }, 400);
  }

  const email = parsed.data.email.toLowerCase();
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ error: 'An account with this email already exists' }, 409);
  }

  const userId = crypto.randomUUID();
  const { hashHex, saltHex } = await hashPassword(parsed.data.password);

  await c.env.DB.prepare(
    'INSERT INTO users (id, email, password_hash, password_salt, auth_provider, display_name) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(userId, email, hashHex, saltHex, 'local', parsed.data.displayName)
    .run();

  await ensureUserDefaults(c.env.DB, userId, parsed.data.displayName, c.env);
  await createSession(c, userId);

  return c.json(
    {
      user: {
        id: userId,
        email,
        displayName: parsed.data.displayName,
        authProvider: 'local',
        uiLanguage: 'en',
        preferredCurrency: 'USD',
        createdAt: new Date().toISOString(),
      },
    },
    201,
  );
});

authRoutes.post('/login', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') ?? 'local';
  const ok = await checkRateLimit(c, 'auth_login', ip, 20, 300);
  if (!ok) return c.json({ error: 'Too many login attempts. Please wait a moment.' }, 429);

  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: 'Invalid email or password format' }, 400);
  }

  const email = parsed.data.email.toLowerCase();
  const row = await c.env.DB.prepare(
    'SELECT id, email, password_hash, password_salt, auth_provider, display_name, ui_language, preferred_currency, created_at FROM users WHERE email = ?',
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      password_hash: string | null;
      password_salt: string | null;
      auth_provider: 'local' | 'cf_access';
      display_name: string;
      ui_language: 'en' | 'vi';
      preferred_currency: string;
      created_at: string;
    }>();

  if (!row || !row.password_hash || !row.password_salt) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  const valid = await verifyPassword(parsed.data.password, row.password_hash, row.password_salt);
  if (!valid) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  await ensureUserDefaults(c.env.DB, row.id, row.display_name, c.env);
  await createSession(c, row.id);

  return c.json({
    user: {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      authProvider: row.auth_provider,
      uiLanguage: row.ui_language,
      preferredCurrency: row.preferred_currency,
      createdAt: row.created_at,
    },
  });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const user = await resolveAuthenticatedUser(c);
  if (!user) return c.json({ user: null });
  return c.json({ user });
});

authRoutes.delete('/account', requireAuth, async (c) => {
  const user = c.get('user');
  // Delete all R2 media belonging to this user first
  try {
    await deleteAllUserMedia(c.env.MEDIA_BUCKET, user.id);
  } catch (err) {
    console.error(JSON.stringify({ message: 'r2 cleanup failed during account deletion', err: err instanceof Error ? err.message : String(err) }));
  }

  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  await destroySession(c);
  return c.json({ deleted: true });
});
