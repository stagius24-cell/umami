import type { Dish, NormalizedDishAttributes } from '../types/domain';
import { normalizeToken } from '../data/allergens';

const HIGH_RICHNESS_TERMS = ['fatty', 'rich', 'creamy', 'back fat', 'heavy', 'buttery', 'tonkotsu', 'lard', 'mayo', '背脂', 'こってり', '濃厚'];
const LOW_RICHNESS_TERMS = ['light', 'clean', 'fresh', 'steamed', 'raw', 'chilled', 'salad', 'さっぱり', 'あっさり'];
const HIGH_SPICE_TERMS = ['spicy', 'hot', 'chili', 'sichuan', 'mala', 'yuzu kosho', 'wasabi', '激辛', 'ピリ辛', '麻婆', '辛'];
const HIGH_SWEET_TERMS = ['sweet', 'teriyaki', 'caramel', 'honey', 'glaze', 'saikyo', '甘', '照り焼き'];
const HIGH_SALTY_TERMS = ['salty', 'soy-braised', 'pickled', 'salted', 'shio', '濃厚', '塩辛'];

function includesAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle));
}

interface CanonicalEntry {
  key: string;
  aliases: string[];
}

// Language-independent canonical dish keys & known aliases (v3 Section 11).
// Never merges uncertain dishes or propagates allergies across variants.
const CANONICAL_DISH_DICT: CanonicalEntry[] = [
  { key: 'beef_tongue', aliases: ['牛タン焼き', '牛タン塩焼き', '牛タン', 'grilled beef tongue', 'beef tongue', 'gyutan'] },
  { key: 'saikyo_black_cod', aliases: ['銀鱈の西京焼き', '銀鱈西京焼き', 'grilled black cod with saikyo miso', 'black cod saikyo miso'] },
  { key: 'tonkotsu_ramen', aliases: ['濃厚豚骨ラーメン', '豚骨ラーメン', 'tonkotsu ramen', 'tonkotsu pork ramen'] },
  { key: 'dashimaki_tamago', aliases: ['だし巻き玉子', '出汁巻き卵', 'dashi rolled omelette', 'dashimaki tamago'] },
  { key: 'yaki_onigiri', aliases: ['焼きおにぎり', 'grilled salmon rice balls', 'grilled rice balls', 'yaki onigiri'] },
  { key: 'tempura', aliases: ['天ぷら盛合せ', '天ぷら', 'tempura'] },
  { key: 'mapo_tofu', aliases: ['麻婆豆腐', 'mapo tofu'] },
  { key: 'edamame_ohitashi', aliases: ['釜揚げ枝豆', '枝豆', 'edamame'] },
  { key: 'yakitori_chicken', aliases: ['大山鶏の炭火塩焼き', '焼き鳥', 'yakitori', 'charcoal-grilled chicken'] },
  { key: 'sashimi_assortment', aliases: ['お刺身盛り合わせ', '刺身', 'sashimi assortment', 'sashimi'] },
  { key: 'kalguksu', aliases: ['칼국수', 'kalguksu', 'knife-cut noodles'] },
  { key: 'mandu', aliases: ['만두', 'mandu', 'korean dumplings'] },
  { key: 'samgyeopsal', aliases: ['삼겹살', 'samgyeopsal', 'grilled pork belly'] },
  { key: 'kimchi_jjigae', aliases: ['김치찌개', 'kimchi jjigae', 'kimchi stew'] },
  { key: 'bibimbap', aliases: ['비빔밥', 'bibimbap'] },
];

export function resolveCanonicalDish(
  originalName: string,
  translatedName: string,
): { canonicalDishKey: string | null; aliases: string[] } {
  const combined = normalizeToken(`${originalName} ${translatedName}`);
  for (const entry of CANONICAL_DISH_DICT) {
    if (entry.aliases.some((alias) => combined.includes(normalizeToken(alias)))) {
      return {
        canonicalDishKey: entry.key,
        aliases: [...new Set([originalName.trim(), translatedName.trim(), ...entry.aliases.slice(0, 3)])],
      };
    }
  }
  return {
    canonicalDishKey: null,
    aliases: [...new Set([originalName.trim(), translatedName.trim()].filter(Boolean))],
  };
}

export function normalizeCookingMethod(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const n = normalizeToken(raw);
  if (n.includes('charcoal') || n.includes('grill') || n.includes('yakitori') || n.includes('broil') || n.includes('roast') || n.includes('焼')) return 'grilled';
  if (n.includes('deep fri') || n.includes('tempura') || n.includes('karaage') || n.includes('katsu') || n.includes('fried') || n.includes('揚')) return 'fried';
  if (n.includes('pan fri') || n.includes('saute') || n.includes('stir') || n.includes('炒')) return 'pan-fried';
  if (n.includes('steam') || n.includes('蒸')) return 'steamed';
  if (n.includes('boil') || n.includes('simmer') || n.includes('ramen') || n.includes('soup') || n.includes('煮')) return 'boiled';
  if (n.includes('brais') || n.includes('stew')) return 'braised';
  if (n.includes('raw') || n.includes('sashimi') || n.includes('tartare') || n.includes('生')) return 'raw';
  return n;
}

export function normalizeProtein(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const n = normalizeToken(raw);
  if (['pork', 'chashu', 'bacon', 'tonkotsu', 'buta'].some((t) => n.includes(t)) || n.includes('豚')) return 'pork';
  if (['beef', 'wagyu', 'steak', 'gyu'].some((t) => n.includes(t)) || n.includes('牛')) return 'beef';
  if (['chicken', 'poultry', 'tori', 'duck'].some((t) => n.includes(t)) || n.includes('鶏') || n.includes('鳥')) return 'chicken';
  if (['shrimp', 'prawn', 'crab', 'lobster', 'scallop', 'squid', 'octopus', 'shellfish', 'oyster', 'clam'].some((t) => n.includes(t))) return 'shellfish';
  if (['fish', 'salmon', 'tuna', 'cod', 'mackerel', 'saba', 'eel', 'unagi', 'seafood'].some((t) => n.includes(t)) || n.includes('魚')) return 'fish';
  if (['tofu', 'edamame', 'soy', 'tempeh', 'bean'].some((t) => n.includes(t))) return 'tofu';
  if (['egg', 'tamago'].some((t) => n.includes(t)) || n.includes('卵') || n.includes('玉子')) return 'egg';
  return n;
}

export function normalizeDishCategory(raw: string | null | undefined, dishName = ''): string | undefined {
  const combined = normalizeToken(`${raw ?? ''} ${dishName}`);
  if (combined.includes('ramen') || combined.includes('ラーメン')) return 'ramen';
  if (combined.includes('udon') || combined.includes('soba') || combined.includes('noodle') || combined.includes('麺') || combined.includes('칼국수')) return 'noodles';
  if (/\b(drinks?|beverages?|tea|beer|sake|highball|soju|makgeolli|soda|juice|coffee)\b|음료|맥주|소주|녹차|홍차|보리차|ドリンク|お茶|ビール/.test(combined)) return 'drink';
  if (/\b(miso soup|soups?|broth|jjigae|tang|guk|gukbap)\b|汁|スープ|찌개|탕|국물|미역국|콩나물국|국밥/.test(combined)) return 'soup';
  if (combined.includes('sashimi') || combined.includes('sushi') || combined.includes('刺') || combined.includes('寿司')) return 'sushi_sashimi';
  if (combined.includes('grill') || combined.includes('yakitori') || combined.includes('炭火') || combined.includes('焼')) return 'grill';
  if (combined.includes('tempura') || combined.includes('fried') || combined.includes('天ぷら') || combined.includes('唐揚')) return 'fried';
  if (combined.includes('rice') || combined.includes('donburi') || combined.includes('onigiri') || combined.includes('丼')) return 'rice';
  if (combined.includes('small plate') || combined.includes('starter') || combined.includes('appetizer')) return 'small_plates';
  if (combined.includes('dessert') || combined.includes('sweet') || combined.includes('甘味')) return 'dessert';
  if (raw) return normalizeToken(raw);
  return undefined;
}

export function inferServingTemp(dish: Pick<Dish, 'originalName' | 'translatedName' | 'cookingMethod' | 'flavorAttributes'>): string {
  const text = normalizeToken(`${dish.originalName} ${dish.translatedName} ${dish.flavorAttributes.join(' ')}`);
  if (text.includes('raw') || text.includes('sashimi') || text.includes('cold') || text.includes('chilled') || text.includes('salad') || text.includes('冷')) {
    return 'cold';
  }
  return 'hot';
}

export function normalizeDishAttributes(dish: Dish, cuisine = 'japanese'): NormalizedDishAttributes {
  const confirmedIngredients = [...new Set(dish.confirmedIngredients.map(normalizeToken).filter(Boolean))];
  const inferredIngredients = [...new Set(dish.inferredIngredients.map(normalizeToken).filter(Boolean))];
  const text = normalizeToken(
    [
      dish.originalName,
      dish.translatedName,
      dish.originalDescription ?? '',
      dish.translatedDescription ?? '',
      ...confirmedIngredients,
      ...inferredIngredients,
      ...dish.flavorAttributes,
      ...dish.textureAttributes,
    ].join(' '),
  );

  const flavors = [...new Set(dish.flavorAttributes.map(normalizeToken).filter(Boolean))];
  const textures = [...new Set(dish.textureAttributes.map(normalizeToken).filter(Boolean))];
  const ingredients = [...new Set([...confirmedIngredients, ...inferredIngredients])];

  const richnessLevel: 'low' | 'medium' | 'high' = includesAny(text, HIGH_RICHNESS_TERMS)
    ? 'high'
    : includesAny(text, LOW_RICHNESS_TERMS)
      ? 'low'
      : 'medium';

  const spiceLevel: 'low' | 'medium' | 'high' = includesAny(text, HIGH_SPICE_TERMS)
    ? 'high'
    : 'low';

  const sweetnessLevel: 'low' | 'medium' | 'high' = includesAny(text, HIGH_SWEET_TERMS)
    ? 'high'
    : flavors.includes('savory') && !flavors.includes('sweet')
      ? 'low'
      : 'medium';

  const saltinessLevel: 'low' | 'medium' | 'high' = includesAny(text, HIGH_SALTY_TERMS)
    ? 'high'
    : flavors.includes('light') || flavors.includes('mild')
      ? 'low'
      : 'medium';

  if (richnessLevel === 'high' && !flavors.includes('rich')) flavors.push('rich');
  if (spiceLevel === 'high' && !flavors.includes('spicy')) flavors.push('spicy');

  return {
    cuisine: normalizeToken(cuisine),
    category: normalizeDishCategory(dish.menuCategory, `${dish.originalName} ${dish.translatedName}`),
    protein: normalizeProtein(dish.protein ?? dish.translatedName),
    cookingMethod: normalizeCookingMethod(dish.cookingMethod),
    ingredients,
    confirmedIngredients,
    inferredIngredients,
    flavors,
    textures,
    servingTemp: inferServingTemp(dish),
    spiceLevel,
    sweetnessLevel,
    saltinessLevel,
    richnessLevel,
    extractionConfidence: dish.extractionConfidence,
  };
}
