import type { ApiUsageSummary } from '../../shared/types/domain';
import type { WorkerEnv } from '../env';
import { getUserSettings } from './db';

// Verified December 2026 token pricing (USD per 1M tokens)
const MODEL_PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  'gemini-3.5-flash-lite': { inputPerM: 0.3, outputPerM: 2.5 },
  'gemini-helium': { inputPerM: 1.5, outputPerM: 7.5 },
  'gemini-4-neon': { inputPerM: 3.0, outputPerM: 15.0 },
  'gemini-4-carbon': { inputPerM: 4.0, outputPerM: 20.0 },
};

const SEARCH_GROUNDING_COST_PER_QUERY = 14.0 / 1000; // $14 per 1,000 queries after free tier

export function estimateGeminiCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  thoughtTokens = 0,
  searchQueries = 0,
): number {
  const rate = MODEL_PRICING[model] ?? { inputPerM: 1.5, outputPerM: 7.5 };
  const cost =
    (inputTokens / 1_000_000) * rate.inputPerM +
    ((outputTokens + thoughtTokens) / 1_000_000) * rate.outputPerM +
    searchQueries * SEARCH_GROUNDING_COST_PER_QUERY;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Conservative upper-bound reservation before executing a paid Gemini request. */
export function estimateMaxGeminiReservationUsd(
  model: string,
  estimatedInputTokens: number,
  maxOutputTokens: number,
  maxSearchQueries = 0,
): number {
  // Include 1.25x safety margin on tokens for multimodal/thinking variance.
  return Math.max(
    0.001,
    estimateGeminiCostUsd(
      model,
      Math.ceil(estimatedInputTokens * 1.25),
      Math.ceil(maxOutputTokens * 1.25),
      0,
      maxSearchQueries,
    ),
  );
}

export function estimatePlacesCostUsd(sku: 'search_pro' | 'details_atmosphere'): number {
  return sku === 'search_pro' ? 0.032 : 0.04;
}

export interface BudgetScope {
  key: string;
  limitUsd: number;
}

export interface BudgetReservation {
  reservationId: string;
  userId: string;
  reservedUsd: number;
  scopes: BudgetScope[];
}

function getDateScopes(now = new Date()): { dayKey: string; monthKey: string } {
  const iso = now.toISOString();
  return {
    dayKey: iso.slice(0, 10),
    monthKey: iso.slice(0, 7),
  };
}

function buildScopes(
  userId: string,
  userDailyLimit: number,
  userMonthlyLimit: number,
  globalDailyLimit: number,
  globalMonthlyLimit: number,
): BudgetScope[] {
  const { dayKey, monthKey } = getDateScopes();
  return [
    { key: `user:${userId}:day:${dayKey}`, limitUsd: userDailyLimit },
    { key: `user:${userId}:month:${monthKey}`, limitUsd: userMonthlyLimit },
    { key: `global:day:${dayKey}`, limitUsd: globalDailyLimit },
    { key: `global:month:${monthKey}`, limitUsd: globalMonthlyLimit },
  ];
}

export async function reserveBudget(
  env: WorkerEnv,
  params: {
    userId: string;
    provider: 'gemini' | 'google_places';
    endpoint: string;
    model?: string | null;
    reservedCostUsd: number;
  },
): Promise<{ allowed: true; reservation: BudgetReservation } | { allowed: false; reason: string }> {
  const db = env.DB;
  const settings = await getUserSettings(db, params.userId, env);
  const globalDaily = Number(env.GLOBAL_DAILY_BUDGET_USD || '5.00');
  const globalMonthly = Number(env.GLOBAL_MONTHLY_BUDGET_USD || '50.00');
  const amount = Math.round(Math.max(0.0001, params.reservedCostUsd) * 1_000_000) / 1_000_000;
  const scopes = buildScopes(
    params.userId,
    settings.dailyBudgetUsd,
    settings.monthlyBudgetUsd,
    globalDaily,
    globalMonthly,
  );
  const now = new Date().toISOString();

  // Ensure scope rows exist with current limit_usd before conditional atomic reservation
  await db.batch(
    scopes.map((s) =>
      db
        .prepare(
          `INSERT INTO budget_ledger (scope_key, reserved_usd, settled_usd, limit_usd, updated_at)
           VALUES (?, 0, 0, ?, ?)
           ON CONFLICT(scope_key) DO UPDATE SET limit_usd = excluded.limit_usd`,
        )
        .bind(s.key, s.limitUsd, now),
    ),
  );

  // Atomically reserve each scope with a conditional SQL guard; roll back on first exhausted scope.
  const acquired: BudgetScope[] = [];
  for (const scope of scopes) {
    const res = await db
      .prepare(
        `UPDATE budget_ledger
         SET reserved_usd = ROUND(reserved_usd + ?, 6), updated_at = ?
         WHERE scope_key = ? AND (settled_usd + reserved_usd + ?) <= limit_usd + 1e-9`,
      )
      .bind(amount, now, scope.key, amount)
      .run();

    if ((res.meta?.changes ?? 0) !== 1) {
      if (acquired.length > 0) {
        await db.batch(
          acquired.map((prev) =>
            db
              .prepare(
                'UPDATE budget_ledger SET reserved_usd = MAX(0, ROUND(reserved_usd - ?, 6)), updated_at = ? WHERE scope_key = ?',
              )
              .bind(amount, now, prev.key),
          ),
        );
      }
      const label = scope.key.startsWith('global:')
        ? scope.key.includes(':day:')
          ? 'Global daily'
          : 'Global monthly'
        : scope.key.includes(':day:')
          ? 'Daily'
          : 'Monthly';
      return {
        allowed: false,
        reason: `${label} API spending cap reached (limit $${scope.limitUsd.toFixed(2)}). Reservation rejected before calling ${params.provider}.`,
      };
    }
    acquired.push(scope);
  }

  const reservationId = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO api_usage (
        id, reservation_id, user_id, provider, endpoint, model, reserved_cost_usd, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved')`,
    )
    .bind(
      crypto.randomUUID(),
      reservationId,
      params.userId,
      params.provider,
      params.endpoint,
      params.model ?? null,
      amount,
    )
    .run();

  return {
    allowed: true,
    reservation: {
      reservationId,
      userId: params.userId,
      reservedUsd: amount,
      scopes: acquired,
    },
  };
}

export async function settleBudgetReservation(
  db: D1Database,
  reservation: BudgetReservation,
  actuals: {
    actualCostUsd: number;
    inputTokens?: number;
    outputTokens?: number;
    thoughtTokens?: number;
    searchQueries?: number;
    latencyMs: number;
    status?: 'settled' | 'error';
  },
): Promise<void> {
  const now = new Date().toISOString();
  const settled = Math.round(Math.max(0, actuals.actualCostUsd) * 1_000_000) / 1_000_000;

  await db.batch([
    ...reservation.scopes.map((scope) =>
      db
        .prepare(
          `UPDATE budget_ledger
           SET reserved_usd = MAX(0, ROUND(reserved_usd - ?, 6)),
               settled_usd = ROUND(settled_usd + ?, 6),
               updated_at = ?
           WHERE scope_key = ?`,
        )
        .bind(reservation.reservedUsd, settled, now, scope.key),
    ),
    db
      .prepare(
        `UPDATE api_usage
         SET input_tokens = ?, output_tokens = ?, thought_tokens = ?, search_queries = ?,
             actual_cost_usd = ?, latency_ms = ?, status = ?, settled_at = ?
         WHERE reservation_id = ?`,
      )
      .bind(
        actuals.inputTokens ?? 0,
        actuals.outputTokens ?? 0,
        actuals.thoughtTokens ?? 0,
        actuals.searchQueries ?? 0,
        settled,
        Math.max(0, Math.round(actuals.latencyMs)),
        actuals.status ?? 'settled',
        now,
        reservation.reservationId,
      ),
  ]);
}

/**
 * Retains the reserved balance for uncertain outcomes (timeout, AbortError, 5xx)
 * so retries cannot bypass budget caps before billing settles.
 */
export async function markReservationUncertain(
  db: D1Database,
  reservation: BudgetReservation,
  latencyMs: number,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .prepare(
      `UPDATE api_usage
       SET status = 'uncertain', latency_ms = ?, settled_at = ?
       WHERE reservation_id = ?`,
    )
    .bind(Math.max(0, Math.round(latencyMs)), now, reservation.reservationId)
    .run();
}

/** Releases a reservation cleanly when a request aborts strictly before leaving the Worker. */
export async function releaseBudgetReservation(
  db: D1Database,
  reservation: BudgetReservation,
): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([
    ...reservation.scopes.map((scope) =>
      db
        .prepare(
          `UPDATE budget_ledger
           SET reserved_usd = MAX(0, ROUND(reserved_usd - ?, 6)), updated_at = ?
           WHERE scope_key = ?`,
        )
        .bind(reservation.reservedUsd, now, scope.key),
    ),
    db
      .prepare(
        `UPDATE api_usage
         SET status = 'released', actual_cost_usd = 0, settled_at = ?
         WHERE reservation_id = ?`,
      )
      .bind(now, reservation.reservationId),
  ]);
}

export async function getUsageSummary(env: WorkerEnv, userId: string): Promise<ApiUsageSummary> {
  const db = env.DB;
  const settings = await getUserSettings(db, userId, env);
  const { dayKey, monthKey } = getDateScopes();
  const monthStart = `${monthKey}-01T00:00:00.000Z`;

  const [dayLedger, monthLedger, byProviderRes, recentRes] = await Promise.all([
    db
      .prepare('SELECT reserved_usd, settled_usd FROM budget_ledger WHERE scope_key = ?')
      .bind(`user:${userId}:day:${dayKey}`)
      .first<{ reserved_usd: number; settled_usd: number }>(),
    db
      .prepare('SELECT reserved_usd, settled_usd FROM budget_ledger WHERE scope_key = ?')
      .bind(`user:${userId}:month:${monthKey}`)
      .first<{ reserved_usd: number; settled_usd: number }>(),
    db
      .prepare(
        `SELECT provider, COUNT(*) AS calls,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                COALESCE(SUM(search_queries), 0) AS search_queries,
                COALESCE(SUM(COALESCE(actual_cost_usd, 0)), 0) AS settled_usd,
                COALESCE(SUM(CASE WHEN status IN ('reserved', 'uncertain') THEN reserved_cost_usd ELSE 0 END), 0) AS reserved_usd
         FROM api_usage WHERE user_id = ? AND created_at >= ?
         GROUP BY provider`,
      )
      .bind(userId, monthStart)
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT id, reservation_id, provider, endpoint, model, input_tokens, output_tokens,
                search_queries, reserved_cost_usd, actual_cost_usd, latency_ms, status, created_at
         FROM api_usage WHERE user_id = ?
         ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(userId)
      .all<Record<string, unknown>>(),
  ]);

  const dailySettledUsd = Number(dayLedger?.settled_usd ?? 0);
  const dailyReservedUsd = Number(dayLedger?.reserved_usd ?? 0);
  const monthlySettledUsd = Number(monthLedger?.settled_usd ?? 0);
  const monthlyReservedUsd = Number(monthLedger?.reserved_usd ?? 0);

  return {
    dailySettledUsd,
    dailyReservedUsd,
    monthlySettledUsd,
    monthlyReservedUsd,
    dailyBudgetUsd: settings.dailyBudgetUsd,
    monthlyBudgetUsd: settings.monthlyBudgetUsd,
    dailyRemainingUsd: Math.max(0, settings.dailyBudgetUsd - dailySettledUsd - dailyReservedUsd),
    monthlyRemainingUsd: Math.max(0, settings.monthlyBudgetUsd - monthlySettledUsd - monthlyReservedUsd),
    byProvider: (byProviderRes.results ?? []).map((r) => ({
      provider: String(r.provider),
      calls: Number(r.calls),
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      searchQueries: Number(r.search_queries),
      settledUsd: Number(r.settled_usd),
      reservedUsd: Number(r.reserved_usd),
    })),
    recentLogs: (recentRes.results ?? []).map((r) => ({
      id: String(r.id),
      reservationId: String(r.reservation_id),
      provider: String(r.provider),
      endpoint: String(r.endpoint),
      model: r.model ? String(r.model) : null,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      searchQueries: Number(r.search_queries),
      reservedCostUsd: Number(r.reserved_cost_usd),
      actualCostUsd: r.actual_cost_usd === null ? null : Number(r.actual_cost_usd),
      latencyMs: Number(r.latency_ms),
      status: String(r.status),
      createdAt: String(r.created_at),
    })),
  };
}
