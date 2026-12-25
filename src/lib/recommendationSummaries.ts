import type {
  MealRatingRecord,
  ProfileWithPreferences,
  RankedDish,
} from '@shared/types/domain';

function ensurePeriod(text: string): string {
  const clean = text.trim();
  if (!clean) return '';
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

function joinNatural(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Generates varied, natural 1–2 sentence dish summaries across a batch of recommendations
 * using only verified menu fields, profile preferences, and past diary ratings (zero AI calls).
 * Never fabricates ingredients or repeats the same sentence template across adjacent cards.
 */
export function buildBatchRecommendationSummaries(
  items: RankedDish[],
  selectedProfiles: ProfileWithPreferences[],
  diaryEntries: MealRatingRecord[],
): Map<string, string> {
  const result = new Map<string, string>();
  const usedFirstSentences = new Set<string>();

  const dislikedSet = new Set(
    selectedProfiles.flatMap((p) => p.explicit.dislikedIngredients.map(normalize)).filter(Boolean),
  );
  const preferredProteins = new Set(
    selectedProfiles.flatMap((p) => p.explicit.preferredProteins.map(normalize)).filter(Boolean),
  );
  const preferredMethods = new Set(
    selectedProfiles.flatMap((p) => p.explicit.preferredCookingMethods.map(normalize)).filter(Boolean),
  );
  const preferredFlavors = new Set(
    selectedProfiles.flatMap((p) => p.explicit.flavorPreferences.map(normalize)).filter(Boolean),
  );
  const preferredTextures = new Set(
    selectedProfiles.flatMap((p) => p.explicit.texturePreferences.map(normalize)).filter(Boolean),
  );

  // Collect ingredients/tags from negative diary ratings
  const negativeDiaryTerms = new Set<string>();
  for (const entry of diaryEntries) {
    if (entry.rating <= 2) {
      for (const tag of entry.tags) {
        if (tag === 'too_fatty') negativeDiaryTerms.add('fatty');
        if (tag === 'too_oily') negativeDiaryTerms.add('oily');
        if (tag === 'too_salty') negativeDiaryTerms.add('salty');
        if (tag === 'too_sweet') negativeDiaryTerms.add('sweet');
        if (tag === 'too_spicy') negativeDiaryTerms.add('spicy');
        if (tag === 'too_fishy') negativeDiaryTerms.add('fishy');
      }
    }
  }

  items.forEach((item, index) => {
    const { dish } = item;
    const sentences: string[] = [];

    const confirmed = dish.confirmedIngredients.filter(Boolean).slice(0, 3);
    const flavors = dish.flavorAttributes.filter(Boolean).slice(0, 2);
    const textures = dish.textureAttributes.filter(Boolean).slice(0, 2);
    const method = dish.cookingMethod?.trim() || null;
    const protein = dish.protein?.trim() || null;

    // 1. Lead sentence — vary structure across dishes, prioritize real description or concrete attributes
    const desc = dish.translatedDescription?.trim();
    if (desc) {
      sentences.push(ensurePeriod(desc));
    } else if (confirmed.length > 0 && method) {
      const patterns = [
        `${method.charAt(0).toUpperCase() + method.slice(1)} with ${joinNatural(confirmed)}.`,
        `Combines ${joinNatural(confirmed)}, cooked ${method.toLowerCase()}.`,
        `Built around ${method.toLowerCase()} ${joinNatural(confirmed)}.`,
      ];
      sentences.push(patterns[index % patterns.length]);
    } else if (confirmed.length >= 2) {
      const patterns = [
        `Brings together ${joinNatural(confirmed)}.`,
        `Made with ${joinNatural(confirmed)}.`,
        `Pairs ${confirmed[0]} with ${joinNatural(confirmed.slice(1))}.`,
      ];
      sentences.push(patterns[index % patterns.length]);
    } else if (protein && (flavors.length > 0 || textures.length > 0)) {
      const notes = [...textures, ...flavors].slice(0, 2);
      const patterns = [
        `${protein.charAt(0).toUpperCase() + protein.slice(1)} leaning ${joinNatural(notes)}.`,
        `${joinNatural(notes).charAt(0).toUpperCase() + joinNatural(notes).slice(1)} ${protein.toLowerCase()}${method ? `, ${method.toLowerCase()}` : ''}.`,
        `Highlights ${notes.join(' and ')} notes over ${protein.toLowerCase()}.`,
      ];
      sentences.push(patterns[index % patterns.length]);
    } else if (flavors.length > 0 || textures.length > 0) {
      const notes = [...textures, ...flavors].slice(0, 2);
      const patterns = [
        `${joinNatural(notes).charAt(0).toUpperCase() + joinNatural(notes).slice(1)} notes stand out here.`,
        `Expect a ${joinNatural(notes)} bite${method ? ` from ${method.toLowerCase()} prep` : ''}.`,
        `${method ? `${method.charAt(0).toUpperCase() + method.slice(1)} for a ` : 'A '}${joinNatural(notes)} finish.`,
      ];
      sentences.push(patterns[index % patterns.length]);
    } else if (protein && method) {
      sentences.push(`${method.charAt(0).toUpperCase() + method.slice(1)} ${protein.toLowerCase()}.`);
    }

    // Deduplicate identical opening sentences across the batch
    if (sentences[0] && usedFirstSentences.has(sentences[0])) {
      sentences.shift();
    } else if (sentences[0]) {
      usedFirstSentences.add(sentences[0]);
    }

    // 2. Second sentence — only add when specific and meaningful (preference hit, diary link, potential dislike, or signature/local status)
    const matchedDislike = confirmed.find((ing) => dislikedSet.has(normalize(ing)));
    const matchedNegFlavor = flavors.find((f) => negativeDiaryTerms.has(normalize(f)));

    if (matchedDislike) {
      sentences.push(`Heads up: it includes ${matchedDislike}, which is on your dislike list.`);
    } else if (matchedNegFlavor) {
      sentences.push(`Worth noting if you still find ${matchedNegFlavor.toLowerCase()} dishes a bit much based on past ratings.`);
    } else {
      const pastSimilar = diaryEntries.find(
        (e) =>
          e.rating >= 4 &&
          (e.dishName.toLowerCase() === dish.translatedName.toLowerCase() ||
            (e.nativeDishName && e.nativeDishName === dish.originalName)),
      );
      if (pastSimilar) {
        sentences.push(`You rated this ${pastSimilar.rating}★ before.`);
      } else if (item.isLocalSpecialty) {
        sentences.push('A local specialty worth trying while you are here.');
      } else if (item.isSignature) {
        sentences.push('One of the house signatures diners call out most.');
      } else if (protein && preferredProteins.has(normalize(protein))) {
        const hitMethod = method && preferredMethods.has(normalize(method));
        sentences.push(
          hitMethod
            ? `Lines up with your taste for ${method.toLowerCase()} ${protein.toLowerCase()}.`
            : `Fits your preference for ${protein.toLowerCase()}.`,
        );
      } else {
        const hitTexture = textures.find((t) => preferredTextures.has(normalize(t)));
        const hitFlavor = flavors.find((f) => preferredFlavors.has(normalize(f)));
        if (hitTexture && hitFlavor) {
          sentences.push(`Hits the ${hitTexture.toLowerCase()}, ${hitFlavor.toLowerCase()} notes you usually pick.`);
        } else if (hitTexture) {
          sentences.push(`Brings the ${hitTexture.toLowerCase()} texture you tend to enjoy.`);
        } else if (hitFlavor) {
          sentences.push(`Leans into the ${hitFlavor.toLowerCase()} notes you favor.`);
        }
      }
    }

    if (sentences.length > 0) {
      result.set(dish.id, sentences.slice(0, 2).join(' '));
    }
  });

  return result;
}
