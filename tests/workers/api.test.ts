import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { reserveBudget, settleBudgetReservation, markReservationUncertain } from '@worker/services/usage';
import type { WorkerEnv } from '@worker/env';

const workerEnv = env as unknown as WorkerEnv;

async function registerAndGetCookie(email: string, displayName: string): Promise<{ cookie: string; userId: string }> {
  const res = await SELF.fetch('https://example.com/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'strongpassword123', displayName }),
  });
  expect(res.status).toBe(201);
  const setCookie = res.headers.get('Set-Cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  const data = (await res.json()) as { user: { id: string } };
  return { cookie, userId: data.user.id };
}

describe('Umami v3 Worker + D1 integration', () => {
  it('enforces auth, cross-user isolation, and returns 503 provider_not_configured without live API keys', async () => {
    const unauth = await SELF.fetch('https://example.com/api/profiles');
    expect(unauth.status).toBe(401);

    const userA = await registerAndGetCookie('alice@example.com', 'Alice');
    const userB = await registerAndGetCookie('bob@example.com', 'Bob');

    const profResA = await SELF.fetch('https://example.com/api/profiles', {
      headers: { Cookie: userA.cookie },
    });
    const { profiles: profilesA } = (await profResA.json()) as { profiles: Array<{ id: string }> };
    expect(profilesA.length).toBeGreaterThanOrEqual(1);

    // Bob MUST NOT be able to read Alice's profile
    const crossRead = await SELF.fetch(`https://example.com/api/profiles/${profilesA[0].id}`, {
      headers: { Cookie: userB.cookie },
    });
    expect(crossRead.status).toBe(404);

    // Missing GEMINI_API_KEY must return 503 provider_not_configured (never mock AI)
    const askRes = await SELF.fetch('https://example.com/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ question: 'What should I order?' }),
    });
    expect(askRes.status).toBe(503);
    const askErr = (await askRes.json()) as { code: string };
    expect(askErr.code).toBe('provider_not_configured');
  });

  it('supports dev-fixture -> rank -> idempotent rating (too_fatty) -> rank shift -> conflict 409 -> delete reversal', async () => {
    const { cookie } = await registerAndGetCookie('taste@example.com', 'Taster');

    const profData = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profData.profiles[0].id;

    // Load clearly labeled Tokyo Izakaya dev fixture
    const fixRes = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'en' }),
    });
    expect(fixRes.status).toBe(201);
    const { menu, research } = (await fixRes.json()) as {
      menu: { id: string; isDevFixture: boolean; dishes: Array<{ id: string; originalName: string }> };
      research: unknown;
    };
    expect(menu.isDevFixture).toBe(true);
    const ramen = menu.dishes.find((d) => d.originalName.includes('豚骨ラーメン'))!;

    // Baseline rank
    const rank1 = (await (
      await SELF.fetch('https://example.com/api/recommendations/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ menuId: menu.id, profileIds: [profileId], mode: 'best_match', research }),
      })
    ).json()) as { rankedDishes: Array<{ dish: { id: string }; personalTasteScore: number }> };
    const baselineRamenTaste = rank1.rankedDishes.find((d) => d.dish.id === ramen.id)!.personalTasteScore;

    // Create 2★ rating tagged too_fatty with mutationId
    const mutationId = 'mut-ramen-001';
    const createRes = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        mutationId,
        profileId,
        dishId: ramen.id,
        dishName: 'Rich Tonkotsu Pork Ramen',
        nativeDishName: ramen.originalName,
        rating: 2,
        tags: ['too_fatty'],
        wouldOrderAgain: false,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; serverRevision: number };
    expect(created.serverRevision).toBe(1);

    // Retry same mutationId -> idempotent replay, must NOT double-count!
    const replayRes = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        mutationId,
        profileId,
        dishId: ramen.id,
        dishName: 'Rich Tonkotsu Pork Ramen',
        rating: 2,
        tags: ['too_fatty'],
      }),
    });
    expect(replayRes.status).toBe(200);
    const replayData = (await replayRes.json()) as { idempotentReplay: boolean };
    expect(replayData.idempotentReplay).toBe(true);

    // Verify measurable drop in Tonkotsu taste score with ZERO AI calls
    const rank2 = (await (
      await SELF.fetch('https://example.com/api/recommendations/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ menuId: menu.id, profileIds: [profileId], mode: 'best_match', research }),
      })
    ).json()) as { rankedDishes: Array<{ dish: { id: string }; personalTasteScore: number }> };
    const afterRamenTaste = rank2.rankedDishes.find((d) => d.dish.id === ramen.id)!.personalTasteScore;
    expect(afterRamenTaste).toBeLessThan(baselineRamenTaste);

    // Verify pork preference was NOT penalized!
    const profAfter = (await (
      await SELF.fetch(`https://example.com/api/profiles/${profileId}`, { headers: { Cookie: cookie } })
    ).json()) as { profile: { learned: Array<{ attributeType: string; attributeValue: string; weight: number }> } };
    expect(profAfter.profile.learned.find((l) => l.attributeType === 'richness' && l.attributeValue === 'high')?.weight).toBe(-0.333);
    expect(profAfter.profile.learned.find((l) => l.attributeType === 'protein' && l.attributeValue === 'pork')).toBeUndefined();

    // Edit with valid revision succeeds (rev 1 -> 2), stale rev returns 409 Conflict
    const editOk = await SELF.fetch(`https://example.com/api/diary/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ expectedRevision: 1, rating: 4, tags: ['great_flavor'], wouldOrderAgain: true }),
    });
    expect(editOk.status).toBe(200);

    const staleEdit = await SELF.fetch(`https://example.com/api/diary/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ expectedRevision: 1, rating: 1, tags: ['too_salty'] }),
    });
    expect(staleEdit.status).toBe(409);

    // Delete reverses learned preferences cleanly back to baseline!
    const delRes = await SELF.fetch(`https://example.com/api/diary/${created.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ expectedRevision: 2 }),
    });
    expect(delRes.status).toBe(200);

    const profReverted = (await (
      await SELF.fetch(`https://example.com/api/profiles/${profileId}`, { headers: { Cookie: cookie } })
    ).json()) as { profile: { learned: unknown[]; totalMealsRated: number } };
    expect(profReverted.profile.learned).toHaveLength(0);
    expect(profReverted.profile.totalMealsRated).toBe(0);
  });

  it('enforces atomic budget reservations, settlement, uncertain retention, and cap exhaustion', async () => {
    const { cookie, userId } = await registerAndGetCookie('budget@example.com', 'BudgetUser');

    // Set tight $0.10 daily budget
    await SELF.fetch('https://example.com/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ dailyBudgetUsd: 0.1, monthlyBudgetUsd: 1.0 }),
    });

    const r1 = await reserveBudget(workerEnv, {
      userId,
      provider: 'gemini',
      endpoint: 'menus/scan',
      model: 'gemini-helium',
      reservedCostUsd: 0.06,
    });
    expect(r1.allowed).toBe(true);

    // Second reservation ($0.06) exceeds $0.10 while first is still held -> MUST REJECT
    const r2 = await reserveBudget(workerEnv, {
      userId,
      provider: 'gemini',
      endpoint: 'restaurants/research',
      model: 'gemini-helium',
      reservedCostUsd: 0.06,
    });
    expect(r2.allowed).toBe(false);

    // Settle first call at lower actual cost ($0.02) -> frees $0.04 headroom
    if (r1.allowed) {
      await settleBudgetReservation(workerEnv.DB, r1.reservation, {
        actualCostUsd: 0.02,
        inputTokens: 1000,
        outputTokens: 500,
        latencyMs: 320,
        status: 'settled',
      });
    }

    // Now $0.06 fits within remaining $0.08!
    const r3 = await reserveBudget(workerEnv, {
      userId,
      provider: 'gemini',
      endpoint: 'ask',
      model: 'gemini-helium',
      reservedCostUsd: 0.06,
    });
    expect(r3.allowed).toBe(true);

    // Mark uncertain on timeout -> reservation MUST remain held so retries cannot overspend
    if (r3.allowed) {
      await markReservationUncertain(workerEnv.DB, r3.reservation, 25000);
    }

    const r4 = await reserveBudget(workerEnv, {
      userId,
      provider: 'gemini',
      endpoint: 'ask',
      model: 'gemini-helium',
      reservedCostUsd: 0.03,
    });
    expect(r4.allowed).toBe(false);
  });
});
