import type { Context, Next } from 'hono';

export async function securityHeaders(c: Context, next: Next): Promise<void> {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  if (new URL(c.req.url).protocol === 'https:') {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // Avoid overriding asset headers awkwardly; apply CSP cleanly for API responses.
  if (c.req.path.startsWith('/api/')) {
    c.header('Cache-Control', 'no-store');
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function sameOriginMutationGuard(c: Context, next: Next): Promise<Response | void> {
  if (MUTATING_METHODS.has(c.req.method.toUpperCase())) {
    const origin = c.req.header('Origin');
    if (origin && origin !== new URL(c.req.url).origin) {
      return c.json({ error: 'Cross-origin request blocked', code: 'csrf_origin_mismatch' }, 403);
    }
  }
  await next();
}

export function sanitizeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips delimiter lookalikes and wraps untrusted external text (menu OCR text,
 * web search snippets, user notes) before placing it inside an AI prompt.
 */
export function wrapUntrustedData(label: string, content: string, maxLength = 4000): string {
  const safeTag = label.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleaned = content
    .replaceAll(`</${safeTag}>`, `[/${safeTag}]`)
    .replaceAll(`<${safeTag}>`, `[${safeTag}]`)
    .slice(0, maxLength);
  return `<${safeTag}>\n${cleaned}\n</${safeTag}>`;
}

export function csvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection (=, +, -, @)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export async function sha256Hex(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes =
    typeof input === 'string'
      ? new TextEncoder().encode(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
