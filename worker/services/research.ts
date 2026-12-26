import type { WorkerEnv } from '../env';
import type { ResearchBundle, ResearchSource, Restaurant } from '../../shared/types/domain';
import { getPlaceDetails } from './places';
import { runGroundedRestaurantResearch, ProviderNotConfiguredError } from './gemini';
import { wrapUntrustedData } from '../middleware/security';
import { deduplicateClaims } from '../../shared/engine/evidence';

export const COUNTRY_SEARCH_TEMPLATES: Record<
  string,
  { language: string; suffixTemplates: string[] }
> = {
  JP: {
    language: 'ja',
    suffixTemplates: ['おすすめメニュー', '人気メニュー', '口コミ', '名物', '食べログ'],
  },
  KR: {
    language: 'ko',
    suffixTemplates: ['추천 메뉴', '대표 메뉴', '후기', '메뉴 가격'],
  },
  VN: {
    language: 'vi',
    suffixTemplates: ['món ngon nổi tiếng', 'thực đơn nên thử', 'đánh giá'],
  },
  FR: {
    language: 'fr',
    suffixTemplates: ['spécialités menu', 'avis plats recommandés'],
  },
  TH: {
    language: 'th',
    suffixTemplates: ['เมนูแนะนำ', 'รีวิว'],
  },
  IT: {
    language: 'it',
    suffixTemplates: ['piatti tipici', 'recensioni menu'],
  },
  ES: {
    language: 'es',
    suffixTemplates: ['platos recomendados', 'reseñas'],
  },
};

function inferEffectiveCountry(restaurant: Restaurant): string {
  const addr = (restaurant.formattedAddress ?? '').toUpperCase();
  if (/\b(USA|UNITED STATES)\b/.test(addr) || /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.test(addr)) {
    return 'US';
  }
  if (/\b(SOUTH KOREA|REPUBLIC OF KOREA)\b/.test(addr) || /[가-힣]/.test(addr)) {
    return 'KR';
  }
  if (/\bJAPAN\b/.test(addr) || /[\u3040-\u30ff]/.test(addr)) {
    return 'JP';
  }
  return (restaurant.countryCode ?? 'US').toUpperCase();
}

export function buildNativeSearchQueries(restaurant: Restaurant): {
  language: string;
  queries: string[];
} {
  const baseName = restaurant.nativeName || restaurant.name;
  const branch = restaurant.branchLabel || restaurant.city || '';
  const target = [baseName, branch].filter(Boolean).join(' ').trim();
  const country = inferEffectiveCountry(restaurant);

  const template = COUNTRY_SEARCH_TEMPLATES[country];
  if (template) {
    return {
      language: template.language,
      queries: template.suffixTemplates.map((suffix) => `${target} ${suffix}`),
    };
  }

  return {
    language: 'en',
    queries: [`${target} signature dishes`, `${target} most popular menu items reviews`],
  };
}

/**
 * Executes native-language restaurant research STRICTLY in request memory by default.
 * Never requires a Google Place ID — works seamlessly with manual names, storefront photos,
 * Naver Map URLs, and KakaoMap URLs (e.g. South Korea).
 */
export async function executeRestaurantResearch(
  env: WorkerEnv,
  userId: string,
  restaurant: Restaurant,
  options: { targetLanguage: 'en' | 'vi'; dishNamesHint?: string[] },
): Promise<ResearchBundle> {
  const fetchedAt = new Date().toISOString();
  const country = inferEffectiveCountry(restaurant);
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
  } else {
    placesReviewSampleNote = 'No Google Place ID linked — research runs directly from confirmed branch identity and web grounding.';
  }

  const ecosystemHint =
    country === 'KR'
      ? 'Prioritize public Korean review/food sources such as Naver Place, KakaoMap, CatchTable, and Korean food blogs where indexed.'
      : country === 'JP'
        ? 'Prioritize public Japanese review/food sources such as Tabelog, Retty, Gurunavi, and Japanese food blogs where indexed.'
        : country === 'US'
          ? 'Prioritize public English review/food sources such as Yelp, Reddit, Tripadvisor, Eater, Infatuation, and local food blogs. Do NOT search Japanese sites like Tabelog.'
          : 'Prioritize well-known local review platforms, Reddit, Tripadvisor, and local food blogs matching the restaurant country.';

  const externalRef =
    restaurant.externalMapProvider && restaurant.externalMapUri
      ? `External map reference (identifier only, do not fetch directly): ${wrapUntrustedData('external_map_ref', `${restaurant.externalMapProvider}: ${restaurant.externalMapUri}`, 300)}`
      : '';

  const prompt = [
    'Research this EXACT restaurant branch using Google Search.',
    `Country: ${country}`,
    `Restaurant: ${restaurant.name}${restaurant.nativeName ? ` (${restaurant.nativeName})` : ''}`,
    `Branch / Address: ${restaurant.formattedAddress ?? restaurant.branchLabel ?? restaurant.city ?? 'Unknown — mark branchConfirmed=false if ambiguous'}`,
    ecosystemHint,
    externalRef,
    'Native-language queries:',
    ...queries.map((q) => `- ${q}`),
    options.dishNamesHint && options.dishNamesHint.length > 0
      ? `Menu dishes currently scanned (check for exact dish matches):\n${wrapUntrustedData('menu_dishes', options.dishNamesHint.slice(0, 25).join(', '), 1200)}`
      : '',
    placesSampleSummary
      ? `Limited ephemeral Google Places review sample:\n${wrapUntrustedData('places_sample', placesSampleSummary, 2500)}`
      : '',
    'Extract every concrete dish name praised or frequently mentioned in the web search results OR the Google Places review sample above into signatureDishes, recommendedDishes, specialties, and claims. Only set researchConfidence="insufficient" if neither source mentions any dishes or food details.',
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
