import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { WorkerEnv, AppVariables } from '../env';
import type { CurrencyCode, UiLanguage, UserAccount } from '../../shared/types/domain';
import { constantTimeEqual, randomHex, sha256Hex } from './security';

const SESSION_COOKIE_NAME = 'umami_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function hashPassword(password: string, saltHex?: string): Promise<{ hashHex: string; saltHex: string }> {
  const salt = saltHex ?? randomHex(16);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return { hashHex: bytesToHex(new Uint8Array(bits)), saltHex: salt };
}

export async function verifyPassword(password: string, storedHashHex: string, saltHex: string): Promise<boolean> {
  const { hashHex } = await hashPassword(password, saltHex);
  return constantTimeEqual(hashHex, storedHashHex);
}

function decodeBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface AccessJwtPayload {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  sub?: string;
}

async function verifyCloudflareAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string,
): Promise<AccessJwtPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0]))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1]))) as AccessJwtPayload;
    if (header.alg !== 'RS256' || !header.kid) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < nowSec) return null;

    const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    if (!audList.includes(expectedAud)) return null;

    const normalizedDomain = teamDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    const certUrl = `https://${normalizedDomain}/cdn-cgi/access/certs`;
    const certsRes = await fetch(certUrl, { signal: AbortSignal.timeout(5000) });
    if (!certsRes.ok) return null;
    const certsData = (await certsRes.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
    const jwk = certsData.keys?.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigValid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!sigValid) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function createSession(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  userId: string,
): Promise<string> {
  const rawToken = randomHex(32);
  const secret = c.env.SESSION_SECRET ?? '';
  const tokenHash = await sha256Hex(`${rawToken}:${secret}`);
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

  await c.env.DB.prepare(
    'INSERT INTO user_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
  )
    .bind(sessionId, userId, tokenHash, expiresAt)
    .run();

  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });

  return rawToken;
}

export async function destroySession(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
): Promise<void> {
  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (rawToken) {
    const tokenHash = await sha256Hex(`${rawToken}:${c.env.SESSION_SECRET ?? ''}`);
    await c.env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  auth_provider: 'local' | 'cf_access';
  ui_language: UiLanguage;
  preferred_currency: CurrencyCode;
  created_at: string;
}

function mapUserRow(row: UserRow): UserAccount {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    authProvider: row.auth_provider,
    uiLanguage: row.ui_language,
    preferredCurrency: row.preferred_currency,
    createdAt: row.created_at,
  };
}

export function buildDefaultExplicitJson() {
  return JSON.stringify({
    favoriteCuisines: [],
    favoriteDishes: [],
    preferredProteins: [],
    preferredVegetables: [],
    preferredCookingMethods: [],
    flavorPreferences: [],
    texturePreferences: [],
    spiceTolerance: 2,
    sweetnessTolerance: 3,
    saltinessTolerance: 3,
    richnessTolerance: 3,
    budgetMin: null,
    budgetMax: null,
    budgetCurrency: 'JPY',
    adventurousness: 3,
    dislikedIngredients: [],
    strictlyAvoided: [],
    allergies: [],
    dietaryRestrictions: [],
    rawOnboardingText: null,
  });
}

export async function ensureUserDefaults(
  db: D1Database,
  userId: string,
  displayName: string,
  env: WorkerEnv,
): Promise<void> {
  const existingProfile = await db
    .prepare('SELECT id FROM profiles WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first<{ id: string }>();

  if (!existingProfile) {
    const profileId = crypto.randomUUID();
    await db.batch([
      db
        .prepare(
          'INSERT INTO profiles (id, user_id, name, role, avatar_color, is_default) VALUES (?, ?, ?, ?, ?, 1)',
        )
        .bind(profileId, userId, displayName || 'Me', 'primary', '#284638'),
      db
        .prepare(
          `INSERT INTO preferences (
            id, profile_id, kind, attribute_type, attribute_value, source, value_json
          ) VALUES (?, ?, 'explicit', 'profile', 'explicit', 'explicit', ?)`,
        )
        .bind(crypto.randomUUID(), profileId, buildDefaultExplicitJson()),
    ]);
  }

  const userRow = await db
    .prepare('SELECT settings_json FROM users WHERE id = ?')
    .bind(userId)
    .first<{ settings_json: string | null }>();

  if (!userRow?.settings_json || userRow.settings_json === '{}') {
    const defaults = {
      uiLanguage: 'en',
      translationLanguage: 'en',
      displayCurrency: 'USD',
      theme: 'system',
      enableRestaurantResearch: true,
      storeMenuImagesR2: false,
      weights: { taste: 0.5, reviews: 0.25, popularity: 0.15, value: 0.1 },
      dailyBudgetUsd: Number(env.DEFAULT_DAILY_BUDGET_USD || '0.75'),
      monthlyBudgetUsd: Number(env.DEFAULT_MONTHLY_BUDGET_USD || '8.00'),
    };
    await db
      .prepare('UPDATE users SET settings_json = ? WHERE id = ?')
      .bind(JSON.stringify(defaults), userId)
      .run();
  }
}

export async function resolveAuthenticatedUser(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
): Promise<UserAccount | null> {
  const cfJwt = c.req.header('Cf-Access-Jwt-Assertion');
  if (cfJwt && c.env.CF_ACCESS_TEAM_DOMAIN && c.env.CF_ACCESS_AUD) {
    const payload = await verifyCloudflareAccessJwt(
      cfJwt,
      c.env.CF_ACCESS_TEAM_DOMAIN,
      c.env.CF_ACCESS_AUD,
    );
    if (payload?.email) {
      let row = await c.env.DB.prepare(
        'SELECT id, email, display_name, auth_provider, ui_language, preferred_currency, created_at FROM users WHERE email = ?',
      )
        .bind(payload.email)
        .first<UserRow>();
      if (!row) {
        const userId = crypto.randomUUID();
        const displayName = payload.email.split('@')[0] || 'Traveler';
        await c.env.DB.prepare(
          'INSERT INTO users (id, email, auth_provider, display_name) VALUES (?, ?, ?, ?)',
        )
          .bind(userId, payload.email, 'cf_access', displayName)
          .run();
        await ensureUserDefaults(c.env.DB, userId, displayName, c.env);
        row = await c.env.DB.prepare(
          'SELECT id, email, display_name, auth_provider, ui_language, preferred_currency, created_at FROM users WHERE id = ?',
        )
          .bind(userId)
          .first<UserRow>();
      }
      if (row) return mapUserRow(row);
    }
  }

  const rawToken = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawToken) return null;

  const tokenHash = await sha256Hex(`${rawToken}:${c.env.SESSION_SECRET ?? ''}`);
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.auth_provider, u.ui_language, u.preferred_currency, u.created_at, s.expires_at
     FROM user_sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<UserRow & { expires_at: string }>();

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await c.env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }

  return mapUserRow(row);
}

export async function requireAuth(
  c: Context<{ Bindings: WorkerEnv; Variables: AppVariables }>,
  next: Next,
): Promise<Response | void> {
  const user = await resolveAuthenticatedUser(c);
  if (!user) {
    return c.json({ error: 'Authentication required', code: 'unauthorized' }, 401);
  }
  c.set('user', user);
  await next();
}
