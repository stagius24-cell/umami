import type { UserAccount } from '../shared/types/domain';

// Extends the Wrangler-generated `Env` interface (worker-configuration.d.ts)
// with optional runtime secrets injected via `.dev.vars` or `wrangler secret put`.
export interface WorkerEnv extends Env {
  GEMINI_API_KEY?: string;
  GOOGLE_PLACES_API_KEY?: string;
  SESSION_SECRET?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
}

export interface AppVariables {
  user: UserAccount;
  requestId: string;
}
