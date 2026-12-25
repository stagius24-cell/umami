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

function isEnglishText(value: string): boolean {
  return Boolean(value.trim()) && !/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(value);
}

const DISH_NAME_DESCRIPTIONS: Array<[RegExp, string]> = [
  // Korean soups, stews & hot dishes
  [/된장\s*찌개|doen\s*jang|d[ie]n\s*jang/i, 'Savory Korean stew made with fermented soybean paste, typically served bubbling hot with tofu and vegetables.'],
  [/김치\s*찌개|kim\s*chi\s*(?:jjigae|jigae?|chige|stew)/i, 'Bold, tangy Korean stew simmered with aged kimchi in a spicy, savory broth.'],
  [/순두부|sun\s*du\s*bu|soon\s*du\s*bu|soft tofu stew/i, 'Silky, spicy soft-tofu stew typically served piping hot in a stone pot.'],
  [/부대\s*찌개|bu\s*dae\s*jjigae|army stew/i, 'Hearty Korean hot pot combining kimchi, broth, and savory meats with a rich, spicy finish.'],
  [/갈비\s*탕|gal\s*bi\s*tang|short rib soup/i, 'Clear, deeply savory beef short rib soup traditionally simmered low and slow until tender.'],
  [/설렁탕|seol\s*leong\s*tang|ox bone soup/i, 'Milky, slow-simmered beef bone broth known for its mild, comforting richness.'],
  [/육개장|yuk\s*gae\s*jang/i, 'Fiery, aromatic shredded beef soup layered with chili oil and savory broth.'],
  [/돼지\s*국밥|dwae\s*ji\s*guk\s*bap|pork soup/i, 'Comforting Korean pork and rice soup in a rich, savory bone broth.'],
  [/국밥|guk\s*bap/i, 'Warm Korean soup served with rice soaked directly into a savory broth.'],
  [/삼계탕|sam\s*gye\s*tang|ginseng chicken/i, 'Delicate Korean herbal chicken soup slow-simmered for a light, restorative broth.'],
  [/감자탕|gam\s*ja\s*tang|pork bone stew/i, 'Rich, peppery pork-bone stew typically simmered with potatoes and leafy greens.'],
  [/닭\s*도리탕|닭\s*볶음탕|dak\s*dori\s*tang|dak\s*bok\s*keum/i, 'Braised Korean chicken stew coated in a glossy, spicy-savory chili sauce.'],
  [/해장국|hae\s*jang\s*guk|hangover soup/i, 'Robust, savory Korean broth soup designed to be hearty and restorative.'],
  [/전골|jeon\s*gol|hot pot/i, 'Tabletop Korean hot pot simmered in savory broth and meant for sharing.'],
  // Korean BBQ & mains
  [/삼겹살|sam\s*gyeop\s*sal|pork belly/i, 'Thick-cut grilled pork belly with crisp, rendered edges and juicy, savory bite.'],
  [/목살|mok\s*sal|pork neck|pork shoulder/i, 'Meaty, marbled pork neck cut grilled for a balanced, juicy texture without excess fattiness.'],
  [/불고기|bul\s*go\s*gi/i, 'Thinly sliced marinated meat cooked until tender with a savory, lightly sweet glaze.'],
  [/제육|je\s*yuk|spicy pork/i, 'Stir-fried pork glazed in a punchy, sweet-spicy Korean chili sauce.'],
  [/오징어\s*볶음|o\s*jing\s*eo|spicy squid/i, 'Tender squid stir-fried in a vibrant, spicy-savory Korean chili paste glaze.'],
  [/갈비|gal\s*bi/i, 'Marinated grilled ribs known for smoky char and tender, savory-sweet meat.'],
  [/보쌈|bo\s*ssam/i, 'Tender boiled pork slices traditionally served with crisp wraps and savory condiments.'],
  [/돈까스|돈가스|don\s*katsu|ton\s*katsu|pork cutlet/i, 'Crispy panko-breaded pork cutlet fried golden and sliced for dipping.'],
  // Korean rice & noodles
  [/볶음밥|bok\s*k?eum\s*ba[bp]|fried rice/i, 'Savory pan-fried rice tossed over high heat for lightly toasted edges and rich aroma.'],
  [/비빔밥|bi\s*bim\s*ba[bp]/i, 'Mixed Korean rice bowl topped with seasoned vegetables and savory-spicy sauce.'],
  [/물\s*냉면|m[ou]l\s*naeng\s*myeon|cold noodle/i, 'Springy chilled buckwheat noodles served in a refreshing, tangy icy broth.'],
  [/비빔\s*냉면|bi\s*bim\s*naeng\s*myeon/i, 'Chewy chilled noodles tossed in a bright, sweet-spicy red chili sauce.'],
  [/냉면|naeng\s*myeon/i, 'Chilled Korean buckwheat noodles known for their snappy, refreshing bite.'],
  [/칼국수|kal\s*guk\s*su|knife[- ]?cut noodle/i, 'Hand-cut wheat noodles served steaming in a savory, comforting broth.'],
  [/떡볶이|tteok\s*bok\s*ki/i, 'Chewy rice cakes simmered in a bold, sweet-spicy gochujang sauce.'],
  [/모듬전|김치전|파전|pajeon|kimchi\s*jeon|jeon\b|pancake/i, 'Pan-fried savory Korean pancake with crispy golden edges.'],
  [/계란말이|gye\s*ran\s*mari|rolled omelette/i, 'Soft, savory rolled egg omelette sliced into bite-sized pieces.'],
  // Korean drinks
  [/소주|soju/i, 'Clean, crisp Korean distilled spirit traditionally served chilled.'],
  [/막걸리|mak\s*geol\s*li/i, 'Lightly sparkling, velvety Korean fermented rice wine.'],
  // Japanese staples
  [/ラーメン|らーめん|ramen/i, 'Springy wheat noodles served in a rich, aromatic savory broth.'],
  [/うどん|udon/i, 'Thick, chewy wheat noodles in a warm, comforting dashi-based broth.'],
  [/そば|蕎麦|soba/i, 'Earthy buckwheat noodles with a delicate, nutty finish.'],
  [/唐揚げ|からあげ|karaage/i, 'Juicy bite-sized fried chicken with a crisp, seasoned coating.'],
  [/天ぷら|てんぷら|tempura/i, 'Lightly battered and crisp-fried to keep the inside tender.'],
  [/カレー|curry/i, 'Rich, comforting curry sauce simmered with savory depth and gentle spice.'],
  [/餃子|ぎょうざ|gyoza/i, 'Thin-skinned dumplings seared crisp on one side with a juicy filling.'],
  [/丼|donburi|rice bowl/i, 'Savory toppings served warm over a bowl of steamed rice.'],
  [/焼き鳥|焼鳥|yakitori/i, 'Charcoal-grilled skewers with a smoky finish.'],
  [/刺身|さしみ|sashimi/i, 'Chilled, thinly sliced raw fish served to highlight its clean texture.'],
  [/寿司|すし|sushi/i, 'Seasoned vinegared rice paired with fresh seafood or savory toppings.'],
  [/味噌|miso/i, 'Deeply savory fermented soybean paste adding rich umami warmth.'],
  [/生姜焼き|しょうが焼き|shogayaki|ginger pork/i, 'Pan-seared sliced pork glazed in a fragrant soy and ginger sauce.'],
  [/チャーハン|炒飯|chahan/i, 'High-heat wok-fried rice with lightly toasted grains and savory seasoning.'],
];

const DISH_MODIFIERS: Array<[RegExp, string]> = [
  [/해물|hae\s*mul|seafood/i, 'Seafood-focused'],
  [/소고기|so\s*go\s*gi|beef/i, 'Beef'],
  [/돼지|dwae\s*ji|pork/i, 'Pork'],
  [/닭|chicken/i, 'Chicken'],
  [/김치|kim\s*chi/i, 'Kimchi'],
  [/버섯|mushroom/i, 'Mushroom'],
  [/치즈|cheese/i, 'Cheese'],
];

function describeDishFromName(originalName: string, translatedName: string): string | null {
  const combined = `${originalName} ${translatedName}`;
  for (const [pattern, description] of DISH_NAME_DESCRIPTIONS) {
    if (pattern.test(combined)) {
      const modifier = DISH_MODIFIERS.find(([m]) => m.test(combined))?.[1];
      if (modifier && !description.toLowerCase().includes(modifier.toLowerCase())) {
        return `${modifier} version — ${description.charAt(0).toLowerCase()}${description.slice(1)}`;
      }
      return description;
    }
  }
  return null;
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

    const confirmed = dish.confirmedIngredients.filter(isEnglishText).slice(0, 3);
    const flavors = dish.flavorAttributes.filter(isEnglishText).slice(0, 2);
    const textures = dish.textureAttributes.filter(isEnglishText).slice(0, 2);
    const methodRaw = dish.cookingMethod?.trim() || null;
    const method = methodRaw && isEnglishText(methodRaw) ? methodRaw : null;
    const proteinRaw = dish.protein?.trim() || null;
    const protein = proteinRaw && isEnglishText(proteinRaw) ? proteinRaw : null;

    // 1. Lead sentence — vary structure across dishes, prioritize real description or concrete attributes
    const descRaw = dish.translatedDescription?.trim();
    const desc = descRaw && isEnglishText(descRaw) ? descRaw : '';
    let usedNameFallback = false;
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
    } else {
      const fromName = describeDishFromName(dish.originalName, dish.translatedName);
      if (fromName) {
        sentences.push(fromName);
        usedNameFallback = true;
      }
    }

    // Deduplicate identical opening sentences across the batch (keep dish-name fallbacks rather than showing bare category)
    if (!usedNameFallback && sentences[0] && usedFirstSentences.has(sentences[0])) {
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
