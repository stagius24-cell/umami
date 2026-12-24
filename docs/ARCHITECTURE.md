# Architecture — Umami

## High-Level Topology

```text
[Mobile Browser / Installed PWA]
  React 19 + TypeScript + Vite + Tailwind v4 + IndexedDB + Service Worker
          │
          │ HTTPS / Same-Origin JSON & Multipart API (`/api/*`)
          ▼
[Cloudflare Worker — Hono (`worker/index.ts`)]
  ├── Static Assets (`run_worker_first: ["/api/*"]`, SPA fallback)
  ├── Middleware: Security Headers, Auth (CF Access JWT or PBKDF2 Session Cookie), Rate Limiter
  ├── Pure Shared Engines (`shared/engine/*`): Normalization, Restrictions, Ranking, Taste Learning
  ├── Services:
  │     ├── D1 Database (`DB`) — persistent user data + TTL-bounded external metadata cache
  │     ├── R2 Storage (`MEDIA_BUCKET`) — optional user-scoped menu & meal photos
  │     ├── Gemini Interactions API v1 (`@google/genai`) — menu OCR, NL onboarding, Search grounding, Ask AI
  │     └── Google Places API (New) v1 — lightweight discovery + on-demand Place Details
  └── Structured JSON Observability (Workers Logs + Traces)
```

## Key Architectural Decisions
1. **Single-Origin Full-Stack Worker**: `@cloudflare/vite-plugin` bundles the React client into Workers Static Assets and runs `worker/index.ts` for `/api/*`. Zero CORS exposure, zero separate backend deployment.
2. **Isomorphic Pure Engines (`shared/`)**: Schema validation (`zod` v4), dish normalization, strict allergy checks, recommendation scoring, and taste learning live in `shared/` so they run identically in Workers, Node unit tests, and client-side offline previews.
3. **Zero-SSRF Google Maps URL Parsing**: User-pasted Google Maps URLs are parsed locally with strict allowlisted hostnames (`google.com`, `www.google.com`, `maps.google.com`, `maps.app.goo.gl`) to extract query text, `@lat,lng`, or `place_id`. No arbitrary server-side fetching is ever performed.
4. **Prompt-Injection Defense**: Menu text, dish descriptions, and retrieved web snippets are wrapped in explicit untrusted-data delimiters inside prompts (`<untrusted_menu_data>...</untrusted_menu_data>`) with system instructions prohibiting instruction execution from external text. All AI outputs pass strict Zod schema validation before persistence.
5. **External Data Separation & TTL**: Only `google_place_id` and user-confirmed restaurant identity are stored permanently. Provider details (`provider_expires_at`, 24h TTL) and grounded research records (`expires_at`, 7d TTL) carry expiration timestamps and can be purged on refresh or account deletion.
6. **Authentication Strategy**:
   - **Cloudflare Access** (when `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set): verifies `Cf-Access-Jwt-Assertion` RS256 signature against team JWKS certificates, checking `aud`, `exp`, and `iss`. Note that Static Assets Workers do not populate `ctx.access`, so header verification is used directly.
   - **First-Party Auth**: PBKDF2-SHA256 (100,000 iterations, 16-byte random salt) + random 32-byte session tokens stored hashed (SHA-256) in `user_sessions`, delivered via `HttpOnly; SameSite=Lax; Path=/` cookie. Comparisons use `crypto.subtle.timingSafeEqual` on SHA-256 hashes.
