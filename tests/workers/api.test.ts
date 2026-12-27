import { IncompleteMenuError, parseMenuOutput, routeMenuScan } from '@worker/services/gemini';
import { describe, it, expect } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import { reserveBudget, settleBudgetReservation, markReservationUncertain } from '@worker/services/usage';
import type { WorkerEnv } from '@worker/env';

const workerEnv = env as unknown as WorkerEnv;

let testIpCounter = 1;

async function registerAndGetCookie(email: string, displayName: string): Promise<{ cookie: string; userId: string }> {
  const res = await SELF.fetch('https://example.com/api/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': `198.51.100.${testIpCounter++}`,
    },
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

  it('evaluates family mode allergies independently and builds familyBundle with totals', async () => {
    const { cookie } = await registerAndGetCookie('family@example.com', 'Parent');
    const profList = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const parentId = profList.profiles[0].id;

    // Create child profile with strict shellfish allergy
    const childRes = await SELF.fetch('https://example.com/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'Mina', role: 'child', avatarColor: '#b35437' }),
    });
    expect(childRes.status).toBe(201);
    const { profile: child } = (await childRes.json()) as { profile: { id: string } };

    const prefRes = await SELF.fetch(`https://example.com/api/profiles/${child.id}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ allergies: ['shellfish'], spiceTolerance: 0 }),
    });
    expect(prefRes.status).toBe(200);

    const fixRes = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'en' }),
    });
    const { menu, research } = (await fixRes.json()) as {
      menu: { id: string; dishes: Array<{ id: string; possibleAllergens: string[]; confirmedIngredients: string[]; inferredIngredients: string[] }> };
      research: unknown;
    };

    const rankRes = await SELF.fetch('https://example.com/api/recommendations/rank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ menuId: menu.id, profileIds: [parentId, child.id], mode: 'family_match', research }),
    });
    expect(rankRes.status).toBe(200);
    const ranked = (await rankRes.json()) as {
      rankedDishes: Array<{
        dish: { possibleAllergens: string[]; originalName: string };
        restrictionStatus: string;
        perProfileRestrictions: Array<{ profileId: string; status: string }>;
      }>;
      familyBundle?: {
        perProfileTopPicks: unknown[];
        sharedNoConflictDishes: unknown[];
        childFriendlyDishes: unknown[];
        estimatedTotalLocal: number | null;
      };
    };

    expect(ranked.familyBundle).toBeDefined();
    expect(ranked.familyBundle!.perProfileTopPicks).toHaveLength(2);
    expect(Array.isArray(ranked.familyBundle!.sharedNoConflictDishes)).toBe(true);
    expect(Array.isArray(ranked.familyBundle!.childFriendlyDishes)).toBe(true);
    expect(ranked.familyBundle!.estimatedTotalLocal).not.toBeNull();

    // Any dish mentioning shrimp/shellfish must be blocked independently for the child & overall
    const shellfishDish = ranked.rankedDishes.find((r) =>
      r.dish.possibleAllergens.some((a) => a.toLowerCase().includes('shellfish') || a.toLowerCase().includes('shrimp')),
    );
    expect(shellfishDish).toBeDefined();
    expect(shellfishDish!.restrictionStatus).toBe('blocked');
    expect(shellfishDish!.perProfileRestrictions.find((p) => p.profileId === child.id)?.status).toBe('blocked');
  });

  it('supports user dish correction with re-normalization and immediate restriction impact', async () => {
    const { cookie } = await registerAndGetCookie('correct@example.com', 'Corrector');
    const profList = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profList.profiles[0].id;

    await SELF.fetch(`https://example.com/api/profiles/${profileId}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ allergies: ['peanut'] }),
    });

    const fixRes = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'en' }),
    });
    const { menu } = (await fixRes.json()) as {
      menu: { id: string; dishes: Array<{ id: string; originalName: string }> };
    };
    const target = menu.dishes.find((d) => d.originalName.includes('だしまき')) ?? menu.dishes[0];

    const patchRes = await SELF.fetch(`https://example.com/api/menus/dishes/${target.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        possibleAllergens: ['peanut'],
        confirmedIngredients: ['egg', 'peanut oil'],
        protein: 'egg',
      }),
    });
    expect(patchRes.status).toBe(200);
    const { dish: patched } = (await patchRes.json()) as { dish: { userCorrected: boolean; possibleAllergens: string[] } };
    expect(patched.userCorrected).toBe(true);
    expect(patched.possibleAllergens).toContain('peanut');

    const rankRes = await SELF.fetch('https://example.com/api/recommendations/rank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ menuId: menu.id, profileIds: [profileId], mode: 'best_match' }),
    });
    const ranked = (await rankRes.json()) as { rankedDishes: Array<{ dish: { id: string }; restrictionStatus: string }> };
    expect(ranked.rankedDishes.find((r) => r.dish.id === target.id)?.restrictionStatus).toBe('blocked');
  });

  it('excludes unverified branch research and falls back cleanly on sparse evidence', async () => {
    const { cookie } = await registerAndGetCookie('branch@example.com', 'BranchCheck');
    const profList = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profList.profiles[0].id;

    const fixRes = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'en' }),
    });
    const { menu, research } = (await fixRes.json()) as {
      menu: { id: string };
      research: Record<string, unknown> & { claims: Array<Record<string, unknown>> };
    };

    const unverifiedResearch = {
      ...research,
      verifiedBranch: false,
      claims: research.claims.map((c) => ({ ...c, branchConfirmed: false })),
    };

    const rankUnverified = (await (
      await SELF.fetch('https://example.com/api/recommendations/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          menuId: menu.id,
          profileIds: [profileId],
          mode: 'most_popular',
          research: unverifiedResearch,
        }),
      })
    ).json()) as { rankedDishes: Array<{ dishReviewScore: number | null; overallScore: number | null }> };

    expect(rankUnverified.rankedDishes.every((r) => r.dishReviewScore === null)).toBe(true);
    expect(rankUnverified.rankedDishes.every((r) => r.overallScore !== null)).toBe(true);
  });

  it('blocks cross-origin mutations, rejects malformed base64 & foreign restaurantId, and guards CSV export', async () => {
    const userA = await registerAndGetCookie('sec-a@example.com', 'SecA');
    const userB = await registerAndGetCookie('sec-b@example.com', 'SecB');

    // Cross-origin mutation guard
    const csrfRes = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: userA.cookie,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ dishName: 'Blocked' }),
    });
    expect(csrfRes.status).toBe(403);
    const csrfBody = (await csrfRes.json()) as { code: string };
    expect(csrfBody.code).toBe('csrf_origin_mismatch');

    // Create restaurant under User A
    const restA = (await (
      await SELF.fetch('https://example.com/api/restaurants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify({ name: 'Private Branch A', city: 'Tokyo' }),
      })
    ).json()) as { restaurant: { id: string } };

    const profB = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: userB.cookie } })
    ).json()) as { profiles: Array<{ id: string }> };

    // User B cannot attach User A's restaurantId to a scan or meal rating
    const dummySha = 'a'.repeat(64);
    const foreignScan = await SELF.fetch('https://example.com/api/menus/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        restaurantId: restA.restaurant.id,
        targetLanguage: 'en',
        images: [
          {
            dataUrlOrBase64: '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof',
            mimeType: 'image/jpeg',
            sha256: dummySha,
          },
        ],
      }),
    });
    expect(foreignScan.status).toBe(404);

    const foreignDiary = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        profileId: profB.profiles[0].id,
        restaurantId: restA.restaurant.id,
        dishName: 'Cross Tenant',
        rating: 4,
      }),
    });
    expect(foreignDiary.status).toBe(404);

    // Malformed base64 returns clean 400 (never 500)
    const badScan = await SELF.fetch('https://example.com/api/menus/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        targetLanguage: 'en',
        images: [{ dataUrlOrBase64: '%%%bad_base64_payload_%%%!', mimeType: 'image/jpeg', sha256: dummySha }],
      }),
    });
    expect(badScan.status).toBe(400);

    const badPhotoDiary = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        profileId: profB.profiles[0].id,
        dishName: '=CMD("calc")',
        rating: 3,
        photoBase64: '%%%bad%%%',
        photoMimeType: 'image/jpeg',
      }),
    });
    expect(badPhotoDiary.status).toBe(400);

    // CSV formula neutralization
    const formulaOk = await SELF.fetch('https://example.com/api/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({
        profileId: profB.profiles[0].id,
        dishName: '=SUM(A1:A2)',
        notes: '+1+1',
        rating: 5,
      }),
    });
    expect(formulaOk.status).toBe(201);

    const csvRes = await SELF.fetch('https://example.com/api/diary/export?format=csv', {
      headers: { Cookie: userB.cookie },
    });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain('"\'=SUM(A1:A2)"');
    expect(csvText).toContain('"\'+1+1"');
  });

  it('persists manual learned-taste overrides across rebuilds and cascades account deletion', async () => {
    const { cookie } = await registerAndGetCookie('override@example.com', 'OverrideUser');
    const profList = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profList.profiles[0].id;

    const overrideRes = await SELF.fetch(`https://example.com/api/profiles/${profileId}/learned`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        attributeType: 'flavor',
        attributeValue: 'umami',
        weight: 0.85,
        isOverridden: true,
      }),
    });
    expect(overrideRes.status).toBe(200);

    const rebuildRes = await SELF.fetch(`https://example.com/api/profiles/${profileId}/rebuild-taste`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(rebuildRes.status).toBe(200);
    const { profile } = (await rebuildRes.json()) as {
      profile: { learned: Array<{ attributeType: string; attributeValue: string; weight: number; isOverridden: boolean }> };
    };
    const umami = profile.learned.find((l) => l.attributeType === 'flavor' && l.attributeValue === 'umami');
    expect(umami?.isOverridden).toBe(true);
    expect(umami?.weight).toBe(0.85);

    // Account deletion removes user & invalidates session
    const delRes = await SELF.fetch('https://example.com/api/auth/account', {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(delRes.status).toBe(200);

    const meAfter = (await (
      await SELF.fetch('https://example.com/api/auth/me', { headers: { Cookie: cookie } })
    ).json()) as { user: null };
    expect(meAfter.user).toBeNull();
  });

  it('supports South Korea (KR) Naver Map URLs and grounded research without a Google Place ID', async () => {
    const { cookie } = await registerAndGetCookie('korea@example.com', 'KoreaUser');

    // Parse Naver Map URL locally without calling Google Places
    const parseRes = await SELF.fetch('https://example.com/api/restaurants/parse-maps-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ url: 'https://map.naver.com/p/search/명동교자/place/12345678' }),
    });
    expect(parseRes.status).toBe(200);
    const parseBody = (await parseRes.json()) as {
      parsed: { provider: string; countryHint: string; externalPlaceId: string; query: string };
      candidates: unknown[];
    };
    expect(parseBody.parsed.provider).toBe('naver_map');
    expect(parseBody.parsed.countryHint).toBe('KR');
    expect(parseBody.parsed.externalPlaceId).toBe('naver:12345678');
    expect(parseBody.candidates).toHaveLength(0);

    // Save KR restaurant with NO googlePlaceId
    const savePayload = {
      googlePlaceId: null,
      externalMapProvider: 'naver_map',
      externalPlaceId: 'naver:12345678',
      externalMapUri: 'https://naver.me/example',
      name: 'Myeongdong Kyoja',
      nativeName: '명동교자',
      city: 'Seoul',
      countryCode: 'KR',
      verifiedBranch: true,
    };
    const save1 = await SELF.fetch('https://example.com/api/restaurants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(savePayload),
    });
    expect(save1.status).toBe(201);
    const { restaurant: saved } = (await save1.json()) as {
      restaurant: { id: string; googlePlaceId: string | null; externalMapProvider: string; externalPlaceId: string; countryCode: string };
    };
    expect(saved.googlePlaceId).toBeNull();
    expect(saved.externalMapProvider).toBe('naver_map');
    expect(saved.externalPlaceId).toBe('naver:12345678');
    expect(saved.countryCode).toBe('KR');

    // Duplicate external_place_id deduplicates cleanly (200)
    const save2 = await SELF.fetch('https://example.com/api/restaurants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(savePayload),
    });
    expect(save2.status).toBe(200);
    const { restaurant: dup } = (await save2.json()) as { restaurant: { id: string } };
    expect(dup.id).toBe(saved.id);

    // Grounded research runs WITHOUT a Google Place ID (reaches Gemini -> 503 GEMINI_API_KEY, not Places)
    const resRes = await SELF.fetch(`https://example.com/api/restaurants/${saved.id}/research`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'en', dishNamesHint: ['칼국수'] }),
    });
    expect(resRes.status).toBe(503);
    const resBody = (await resRes.json()) as { code: string; error: string };
    expect(resBody.code).toBe('provider_not_configured');
    expect(resBody.error).toContain('GEMINI_API_KEY');
    expect(resBody.error).not.toContain('GOOGLE_PLACES_API_KEY');
  });

  it('builds family plannedMeal with unknown-price tracking while excluding child-allergic dishes', async () => {
    const { cookie } = await registerAndGetCookie('planner@example.com', 'Parent');
    const profilesBody = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const parentId = profilesBody.profiles[0].id;

    const childRes = (await (
      await SELF.fetch('https://example.com/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ name: 'Mina', role: 'child', avatarColor: '#b35437' }),
      })
    ).json()) as { profile: { id: string } };
    const childId = childRes.profile.id;

    await SELF.fetch(`https://example.com/api/profiles/${childId}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ allergies: ['shellfish'], strictlyAvoided: [] }),
    });

    const fixture = (await (
      await SELF.fetch('https://example.com/api/menus/dev-fixture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({}),
      })
    ).json()) as { menu: { id: string } };

    const rankRes = await SELF.fetch('https://example.com/api/recommendations/rank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        menuId: fixture.menu.id,
        profileIds: [parentId, childId],
        mode: 'family_match',
      }),
    });
    expect(rankRes.status).toBe(200);
    const rankBody = (await rankRes.json()) as {
      familyBundle?: {
        plannedMeal: {
          items: Array<{ dish: { dish: { originalName: string; possibleAllergens: string[] } }; course: string; priceUnknown: boolean }>;
          unknownPriceCount: number;
          courseCoverage: string[];
          note: string;
        };
      };
    };

    const pm = rankBody.familyBundle?.plannedMeal;
    expect(pm).toBeDefined();
    expect(pm!.items.length).toBeGreaterThan(0);
    expect(pm!.courseCoverage.length).toBeGreaterThan(0);
    expect(pm!.note.toLowerCase()).toContain('not a verified set menu');
    // No shellfish-allergen dish may appear in the shared planned meal
    expect(
      pm!.items.some((item) =>
        item.dish.dish.possibleAllergens.some((a) => a.toLowerCase().includes('shellfish')),
      ),
    ).toBe(false);
  });

  it('returns 409 with authoritative serverEntry on stale edit and reconciles cleanly when re-applied', async () => {
    const { cookie } = await registerAndGetCookie('conflict@example.com', 'ConflictUser');
    const profilesBody = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profilesBody.profiles[0].id;

    const createRes = (await (
      await SELF.fetch('https://example.com/api/diary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          profileId,
          dishName: 'Grilled Chicken Skewer',
          rating: 3,
          tags: [],
          mutationId: 'conflict-create-1',
        }),
      })
    ).json()) as { id: string; serverRevision: number };
    expect(createRes.serverRevision).toBe(1);

    // Device A updates revision 1 -> 2
    const upd1 = await SELF.fetch(`https://example.com/api/diary/${createRes.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        expectedRevision: 1,
        rating: 4,
        wouldOrderAgain: true,
        serviceOnlyIssue: false,
        tags: ['great_flavor'],
        notes: 'Server edit',
        mutationId: 'conflict-upd-1',
      }),
    });
    expect(upd1.status).toBe(200);
    const upd1Body = (await upd1.json()) as { serverRevision: number };
    expect(upd1Body.serverRevision).toBe(2);

    // Device B sends stale edit with expectedRevision: 1 -> 409 + authoritative rev 2 entry
    const staleRes = await SELF.fetch(`https://example.com/api/diary/${createRes.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        expectedRevision: 1,
        rating: 2,
        wouldOrderAgain: false,
        serviceOnlyIssue: false,
        tags: ['too_salty'],
        notes: 'Offline stale edit',
        mutationId: 'conflict-upd-stale',
      }),
    });
    expect(staleRes.status).toBe(409);
    const staleBody = (await staleRes.json()) as {
      code: string;
      serverRevision: number;
      serverEntry: { rating: number; notes: string };
    };
    expect(staleBody.code).toBe('revision_conflict');
    expect(staleBody.serverRevision).toBe(2);
    expect(staleBody.serverEntry.rating).toBe(4);
    expect(staleBody.serverEntry.notes).toBe('Server edit');

    // User chooses Apply My Edit -> replay with serverRevision: 2 -> 200 (rev 3)
    const reconcileRes = await SELF.fetch(`https://example.com/api/diary/${createRes.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        expectedRevision: staleBody.serverRevision,
        rating: 2,
        wouldOrderAgain: false,
        serviceOnlyIssue: false,
        tags: ['too_salty'],
        notes: 'Reconciled local edit',
        mutationId: 'conflict-upd-reconcile',
      }),
    });
    expect(reconcileRes.status).toBe(200);
    const reconcileBody = (await reconcileRes.json()) as { serverRevision: number; entry: { rating: number; notes: string } };
    expect(reconcileBody.serverRevision).toBe(3);
    expect(reconcileBody.entry.rating).toBe(2);
    expect(reconcileBody.entry.notes).toBe('Reconciled local edit');
  });

  it('loads kr_seoul dev fixture with Vietnamese translations, Naver Map link, KR research reload, and KRW ranking', async () => {
    const { cookie } = await registerAndGetCookie('kr-fixture@example.com', 'KrFixtureUser');
    const profilesBody = (await (
      await SELF.fetch('https://example.com/api/profiles', { headers: { Cookie: cookie } })
    ).json()) as { profiles: Array<{ id: string }> };
    const profileId = profilesBody.profiles[0].id;

    const createRes = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ targetLanguage: 'vi', preset: 'kr_seoul' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      menu: {
        id: string;
        detectedLanguage: string;
        currency: string;
        isDevFixture: boolean;
        dishes: Array<{ originalName: string; translatedName: string; currency: string }>;
      };
      restaurant: {
        countryCode: string;
        googlePlaceId: string | null;
        externalMapProvider: string;
        externalPlaceId: string;
      };
      research: { language: string; isDevFixture: boolean; queriesExecuted: string[] };
    };

    expect(created.restaurant.countryCode).toBe('KR');
    expect(created.restaurant.googlePlaceId).toBeNull();
    expect(created.restaurant.externalMapProvider).toBe('naver_map');
    expect(created.restaurant.externalPlaceId).toBe('naver:dev-fixture-kr');
    expect(created.menu.detectedLanguage).toBe('ko');
    expect(created.menu.currency).toBe('KRW');
    expect(created.menu.isDevFixture).toBe(true);
    expect(created.menu.dishes.some((d) => d.translatedName.includes('Mì cắt tay Kalguksu'))).toBe(true);
    expect(created.research.language).toBe('ko');
    expect(created.research.isDevFixture).toBe(true);

    // Reloading saved KR fixture restores Korean research bundle
    const reloadRes = await SELF.fetch(`https://example.com/api/menus/${created.menu.id}`, {
      headers: { Cookie: cookie },
    });
    expect(reloadRes.status).toBe(200);
    const reloaded = (await reloadRes.json()) as { research: { language: string; isDevFixture: boolean } };
    expect(reloaded.research.language).toBe('ko');
    expect(reloaded.research.isDevFixture).toBe(true);

    // Deterministic ranking formats KRW prices cleanly
    const rankRes = await SELF.fetch('https://example.com/api/recommendations/rank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        menuId: created.menu.id,
        profileIds: [profileId],
        mode: 'best_match',
      }),
    });
    expect(rankRes.status).toBe(200);
    const ranked = (await rankRes.json()) as {
      topRecommendations: Array<{ localPriceFormatted: string }>;
    };
    expect(ranked.topRecommendations.length).toBe(3);
    expect(ranked.topRecommendations.some((d) => d.localPriceFormatted.includes('₩'))).toBe(true);
  });
});

it('protects dish photo lookups by account and web research preference', async () => {
  const a = await registerAndGetCookie('photo-owner@example.com', 'Owner');
  const b = await registerAndGetCookie('photo-other@example.com', 'Other');
  const headers = { Cookie: a.cookie, 'Content-Type': 'application/json' };
  const fixture = await SELF.fetch('https://example.com/api/menus/dev-fixture', {
    method: 'POST', headers, body: JSON.stringify({ targetLanguage: 'en' }),
  });
  const data = await fixture.json() as { menu: { dishes: { id: string }[] } };
  const url = 'https://example.com/api/menus/dishes/' + data.menu.dishes[0].id + '/photo';
  expect((await SELF.fetch(url)).status).toBe(401);
  expect((await SELF.fetch(url, { headers: { Cookie: b.cookie } })).status).toBe(404);
  const updated = await SELF.fetch('https://example.com/api/settings', {
    method: 'PUT', headers, body: JSON.stringify({ enableRestaurantResearch: false }),
  });
  expect(updated.status).toBe(200);
  expect((await SELF.fetch(url, { headers })).status).toBe(403);
});

it('rejects truncated scans without saving partial dishes and preserves Japanese names', () => {
  const dish = { originalName: '塩そば', translatedName: 'Salt ramen', price: 750 };
  const output = JSON.stringify({ dishes: [dish, dish] });
  expect(() => parseMenuOutput(output.slice(0, -10))).toThrow(IncompleteMenuError);
  expect(() => parseMenuOutput('{"dishes":[]}')).toThrow(IncompleteMenuError);
  expect(parseMenuOutput(output).dishes[0]).toMatchObject(dish);
});

it('keeps the Japanese dish when a half-portion discount is returned as a negative price', () => {
  const menu = parseMenuOutput(JSON.stringify({ dishes: [
    { originalName: '塩そば', translatedName: 'Salt ramen', price: 750 },
    { originalName: '半麺', translatedName: 'Half noodles', price: -100 },
  ] }));
  expect(menu.dishes.map(d => d.price)).toEqual([750, null]);
});

describe('menu model routing', () => {
  const menu = (model: string, overallConfidence: number, refs = ['page-1']) => ({
    model,
    data: parseMenuOutput(JSON.stringify({ overallConfidence, dishes: refs.map(sourceImageRef => ({
      originalName: '塩そば', translatedName: 'Salt ramen', sourceImageRef,
    })) })),
  });

  it('stops at Lite for a complete scan and escalates for missing pages or low confidence', async () => {
    for (const [confidence, pages, expected] of [[0.55, 1, 'lite'], [0.54, 1, 'helium'], [0.99, 2, 'helium']] as const) {
      const refs = ['page-1', 'page-2'].slice(0, pages);
      const calls: string[] = [];
      const result = await routeMenuScan('lite', 'helium', refs, async model => {
        calls.push(model);
        return model === 'lite' ? menu(model, confidence) : menu(model, 0.9, refs);
      });
      expect(result.model).toBe(expected);
      expect(calls).toEqual(expected === 'lite' ? ['lite'] : ['lite', 'helium']);
    }
  });

  it('retries invalid output once and keeps valid Lite data if escalation fails', async () => {
    const recovered = await routeMenuScan('lite', 'helium', ['page-1'], async model => {
      if (model === 'lite') throw new IncompleteMenuError();
      return menu(model, 0.9);
    });
    expect(recovered.model).toBe('helium');
    const retained = await routeMenuScan('lite', 'helium', ['page-1'], async model => {
      if (model === 'helium') throw new Error('Unavailable');
      return menu(model, 0.4);
    });
    expect(retained.model).toBe('lite');
  });
});

it('guards POST /api/restaurants/:id/match-photos across auth, ownership, settings, KR Place-ID-less, spoofed photoNames, and unconfigured keys', async () => {
  const owner = await registerAndGetCookie('match-owner@example.com', 'MatchOwner');
  const other = await registerAndGetCookie('match-other@example.com', 'MatchOther');
  const headers = { Cookie: owner.cookie, 'Content-Type': 'application/json' };
  const sampleDish = { id: 'dish-1', originalName: '塩ラーメン', translatedName: 'Shio Ramen' };

  const krRes = await SELF.fetch('https://example.com/api/restaurants', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      googlePlaceId: null,
      externalMapProvider: 'naver_map',
      name: 'Seoul Kalguksu',
      countryCode: 'KR',
      verifiedBranch: true,
    }),
  });
  expect(krRes.status).toBe(201);
  const krId = ((await krRes.json()) as { restaurant: { id: string } }).restaurant.id;

  const gpId = 'ChIJN1t_tDeuEmsRUsoyG83frY4';
  const gpRes = await SELF.fetch('https://example.com/api/restaurants', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      googlePlaceId: gpId,
      externalMapProvider: 'google_maps',
      name: 'Tokyo Ramen Shop',
      countryCode: 'JP',
      verifiedBranch: true,
    }),
  });
  expect(gpRes.status).toBe(201);
  const restId = ((await gpRes.json()) as { restaurant: { id: string } }).restaurant.id;
  const matchUrl = `https://example.com/api/restaurants/${restId}/match-photos`;

  // Unauthenticated -> 401
  expect((await SELF.fetch(matchUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dishes: [sampleDish] }) })).status).toBe(401);

  // Foreign user -> 404
  expect((await SELF.fetch(matchUrl, { method: 'POST', headers: { Cookie: other.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ dishes: [sampleDish] }) })).status).toBe(404);

  // Place-ID-less KR branch -> 200 no_google_place_id
  const krMatch = await SELF.fetch(`https://example.com/api/restaurants/${krId}/match-photos`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dishes: [sampleDish] }),
  });
  expect(krMatch.status).toBe(200);
  expect(((await krMatch.json()) as { reason?: string }).reason).toBe('no_google_place_id');

  // Spoofed/mismatched photoNames belonging to another Google Place -> 400
  const spoofRes = await SELF.fetch(matchUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      dishes: [sampleDish],
      photoNames: ['places/OtherBranch999/photos/AbCdEf12345'],
    }),
  });
  expect(spoofRes.status).toBe(400);

  // Missing API keys -> 503 provider_not_configured
  const unconfiguredRes = await SELF.fetch(matchUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dishes: [sampleDish] }),
  });
  expect(unconfiguredRes.status).toBe(503);
  expect(((await unconfiguredRes.json()) as { code: string }).code).toBe('provider_not_configured');

  // Research disabled -> 403 research_disabled
  await SELF.fetch('https://example.com/api/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enableRestaurantResearch: false }),
  });
  const disabledRes = await SELF.fetch(matchUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dishes: [sampleDish] }),
  });
  expect(disabledRes.status).toBe(403);
  expect(((await disabledRes.json()) as { code: string }).code).toBe('research_disabled');
});

it('infers US country and city on POST /api/restaurants and auto-heals stale JP rows on re-confirm', async () => {
  const { cookie } = await registerAndGetCookie('us-infer@example.com', 'USInfer');
  const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
  const gpId = 'ChIJTestBoilingCrabSanJose';

  const createRes = await SELF.fetch('https://example.com/api/restaurants', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      googlePlaceId: gpId,
      externalMapProvider: 'google_maps',
      name: 'The Boiling Crab',
      formattedAddress: '1631 E Capitol Expy, San Jose, CA 95121, USA',
      countryCode: null,
      verifiedBranch: true,
    }),
  });
  expect(createRes.status).toBe(201);
  const created = (await createRes.json()) as {
    restaurant: { id: string; countryCode: string | null; city: string | null };
  };
  expect(created.restaurant.countryCode).toBe('US');
  expect(created.restaurant.city).toBe('San Jose');

  // Simulate legacy row saved with stale JP country_code and NULL city
  await workerEnv.DB.prepare(
    `UPDATE restaurants SET country_code = 'JP', city = NULL WHERE id = ?`,
  )
    .bind(created.restaurant.id)
    .run();

  const healRes = await SELF.fetch('https://example.com/api/restaurants', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      googlePlaceId: gpId,
      externalMapProvider: 'google_maps',
      name: 'The Boiling Crab',
      formattedAddress: '1631 E Capitol Expy, San Jose, CA 95121, USA',
      countryCode: null,
      verifiedBranch: true,
    }),
  });
  expect(healRes.status).toBe(200);
  const healed = (await healRes.json()) as {
    restaurant: { id: string; countryCode: string | null; city: string | null };
  };
  expect(healed.restaurant.countryCode).toBe('US');
  expect(healed.restaurant.city).toBe('San Jose');
});

