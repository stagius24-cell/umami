import type { WorkerEnv } from '../env';
import type { ResearchBundle, ResearchSource, Restaurant } from '../../shared/types/domain';
import { getPlaceDetails } from './places';
import { runGroundedRestaurantResearch, ProviderNotConfiguredError } from './gemini';
import { wrapUntrustedData } from '../middleware/security';
import { deduplicateClaims } from '../../shared/engine/evidence';

export function buildNativeSearchQueries(restaurant: Restaurant): {
  language: string;
  queries: string[];
} {
  const baseName = restaurant.nativeName || restaurant.name;
  const branch = restaurant.branchLabel || restaurant.city || '';
  const target = [baseName, branch].filter(Boolean).join(' ').trim();
  const country = (restaurant.countryCode ?? 'JP').toUpperCase();

  if (country === 'JP') {
    return {
      language: 'ja',
      queries: [
        `${target} おすすめメニュー`,
        `${target} 人気メニュー`,
        `${target} 口コミ`,
        `${target} 名物`,
        `${target} 食べログ`,
      ],
    };
  }

  if (country === 'VN') {
    return {
      language: 'vi',
      queries: [`${target} món ngon nổi tiếng`, `${target} thực đơn nên thử`, `${target} đánh giá`],
    };
  }

  if (country === 'FR') {
    return { language: 'fr', queries: [`${target} spécialités menu`, `${target} avis plats recommandés`] };
  }

  if (country === 'KR') {
    return { language: 'ko', queries: [`${target} 추천 메뉴`, `${target} 맛집 후기`] };
  }

  if (country === 'TH') {
    return { language: 'th', queries: [`${target} เมนูแนะนำ`, `${target} รีวิว`] };
  }

  if (country === 'IT') {
    return { language: 'it', queries: [`${target} piatti tipici`, `${target} recensioni menu`] };
  }

  if (country === 'ES') {
    return { language: 'es', queries: [`${target} platos recomendados`, `${target} reseñas`] };
  }

  return {
    language: 'en',
    queries: [`${target} signature dishes`, `${target} most popular menu items reviews`],
  };
}

/**
 * Executes native-language restaurant research STRICTLY in request memory by default.
 * v3 Section 18: Raw Google Places review snippets and derived web research notes/citations
 * are NOT persisted in D1 until provider-specific TOS permissions are confirmed.
 */
export async function executeRestaurantResearch(
  env: WorkerEnv,
  userId: string,
  restaurant: Restaurant,
  options: { targetLanguage: 'en' | 'vi'; dishNamesHint?: string[] },
): Promise<ResearchBundle> {
  const fetchedAt = new Date().toISOString();
  const { language, queries } = buildNativeSearchQueries(restaurant);
  const sources: ResearchSource[] = [];
  let placesSampleSummary = '';
  let placesReviewSampleNote: string | null = null;

  if (restaurant.googlePlaceId) {
    try {
      const details = await getPlaceDetails(env, userId, restaurant.googlePlaceId, options.targetLanguage);
      if (details.googleMapsUri) {
        sources.push({
          sourceType: 'google_places',
          title: `Google Places — ${details.name}`,
          url: details.googleMapsUri,
          language: options.targetLanguage,
          snippet:
            details.rating !== null
              ? `Rating ${details.rating} (${details.userRatingCount ?? 0} total Google reviews; API returns at most a small non-representative sample).`
              : null,
          retrievedAt: fetchedAt,
        });
      }
      if (details.websiteUri) {
        sources.push({
          sourceType: 'official_site',
          title: `Official Website — ${details.name}`,
          url: details.websiteUri,
          language: null,
          snippet: null,
          retrievedAt: fetchedAt,
        });
      }
      if (details.reviewSample.length > 0) {
        placesReviewSampleNote = `Request-memory sample of ${details.reviewSample.length} Google Places review(s). NOT persisted and NOT representative of all diner reviews.`;
        placesSampleSummary = details.reviewSample
          .map((r, i) => `Review ${i + 1} (${r.rating ?? '?'}★): ${r.text.slice(0, 300)}`)
          .join('\n');
      } else {
        placesReviewSampleNote = 'Google Places returned no individual review snippets for this branch.';
      }
    } catch (err) {
      if (!(err instanceof ProviderNotConfiguredError)) {
        console.error(JSON.stringify({ message: 'places details failed during ephemeral research', err: err instanceof Error ? err.message : String(err) }));
      }
    }
  }

  const prompt = [
    'Research this EXACT restaurant branch using Google Search.',
    `Restaurant: ${restaurant.name}${restaurant.nativeName ? ` (${restaurant.nativeName})` : ''}`,
    `Branch / Address: ${restaurant.formattedAddress ?? restaurant.branchLabel ?? restaurant.city ?? 'Unknown — mark branchConfirmed=false if ambiguous'}`,
    'Native-language queries:',
    ...queries.map((q) => `- ${q}`),
    options.dishNamesHint && options.dishNamesHint.length > 0
      ? `Menu dishes currently scanned (check for exact dish matches):\n${wrapUntrustedData('menu_dishes', options.dishNamesHint.slice(0, 25).join(', '), 1200)}`
      : '',
    placesSampleSummary
      ? `Limited ephemeral Google Places review sample:\n${wrapUntrustedData('places_sample', placesSampleSummary, 2500)}`
      : '',
    `Respond in ${options.targetLanguage === 'vi' ? 'Vietnamese' : 'English'} for summaries while preserving original dish names.`,
  ]
    .filter(Boolean)
    .join('\n');

  const grounded = await runGroundedRestaurantResearch(env, userId, prompt);
  const allSources: ResearchSource[] = [
    ...sources,
    ...grounded.sources.map((s) => ({ ...s, language })),
  ];

  const dedupedClaims = deduplicateClaims(
    grounded.parsed.claims.map((c) => ({
      ...c,
      branchConfirmed: restaurant.verifiedBranch && c.branchConfirmed,
    })),
  );

  const finalConfidence =
    allSources.length === 0 && grounded.parsed.researchConfidence === 'high'
      ? 'low'
      : grounded.parsed.researchConfidence;

  return {
    restaurantId: restaurant.id,
    verifiedBranch: restaurant.verifiedBranch,
    language,
    queriesExecuted: [...new Set([...queries, ...grounded.queriesExecuted])],
    specialties: grounded.parsed.specialties,
    recommendedDishes: grounded.parsed.recommendedDishes,
    signatureDishes: grounded.parsed.signatureDishes,
    localSpecialties: grounded.parsed.localSpecialties,
    claims: dedupedClaims,
    valueObservations: grounded.parsed.valueObservations,
    portionObservations: grounded.parsed.portionObservations,
    placesReviewSampleNote,
    researchConfidence: finalConfidence,
    evidenceLimitations:
      grounded.parsed.evidenceLimitations ??
      (allSources.length === 0
        ? 'Insufficient public evidence retrieved for this exact branch.'
        : 'Research data is held transiently in request memory and not permanently stored in D1.'),
    searchSuggestionsHtml: grounded.searchSuggestionsHtml,
    fetchedAt,
    sources: allSources,
  };
}
