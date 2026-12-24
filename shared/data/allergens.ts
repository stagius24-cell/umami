export interface AllergenDefinition {
  code: string;
  labelEn: string;
  labelVi: string;
  labelJa: string;
  synonyms: string[];
  hiddenInJapaneseDishes?: string[];
}

export const CANONICAL_ALLERGENS: AllergenDefinition[] = [
  {
    code: 'shellfish',
    labelEn: 'Shellfish',
    labelVi: 'Hải sản có vỏ',
    labelJa: '甲殻類・貝類',
    synonyms: [
      'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'scallop', 'clam', 'mussel', 'oyster', 'squid', 'octopus', 'ebi', 'kani', 'hotate', 'ika', 'tako', 'asari', 'hamaguri',
      '海老', 'エビ', 'えび', '蟹', 'カニ', 'かに', '帆立', 'ホタテ', '蛤', 'あさり', '牡蠣', 'カキ', 'イカ', 'タコ', '甲殻類', '貝',
      'tôm', 'cua', 'ghẹ', 'sò', 'nghêu', 'ốc', 'hàu', 'mực', 'bạch tuộc',
    ],
  },
  {
    code: 'fish',
    labelEn: 'Fish',
    labelVi: 'Cá',
    labelJa: '魚',
    synonyms: [
      'fish', 'salmon', 'tuna', 'mackerel', 'sardine', 'cod', 'bonito', 'katsuobushi', 'dashi', 'anchovy', 'unagi', 'eel', 'saba', 'maguro', 'shake', 'sake', 'tai', 'hamachi', 'buri', 'iwashi', 'aji', 'nori-dashi', 'fish sauce', 'nuoc mam',
      '魚', '鮪', 'マグロ', '鮭', 'サーモン', '鯖', 'サバ', '鰻', 'ウナギ', '鰹', 'カツオ', 'かつお節', '出汁', 'だし', '煮干し', '魚介', '鯛', '鰤', 'ブリ',
      'cá', 'nước mắm', 'cá hồi', 'cá ngừ',
    ],
    hiddenInJapaneseDishes: ['ramen', 'udon', 'soba', 'miso soup', 'tamagoyaki', 'okonomiyaki', 'takoyaki', 'oden', 'nikujaga', 'chawanmushi', 'dashi', 'だし'],
  },
  {
    code: 'peanut',
    labelEn: 'Peanuts',
    labelVi: 'Đậu phộng / Lạc',
    labelJa: '落花生・ピーナッツ',
    synonyms: ['peanut', 'peanuts', 'groundnut', 'rakkasei', '落花生', 'ピーナッツ', 'đậu phộng', 'lạc'],
  },
  {
    code: 'tree_nut',
    labelEn: 'Tree Nuts',
    labelVi: 'Hạt cây',
    labelJa: 'ナッツ類',
    synonyms: ['tree nut', 'almond', 'walnut', 'cashew', 'pistachio', 'hazelnut', 'pecan', 'macadamia', 'chestnut', 'pine nut', 'アーモンド', 'くるみ', 'クルミ', 'カシューナッツ', 'ナッツ', 'hạt điều', 'ócho', 'hạnh nhân'],
  },
  {
    code: 'soy',
    labelEn: 'Soy',
    labelVi: 'Đậu nành',
    labelJa: '大豆',
    synonyms: ['soy', 'soya', 'soy sauce', 'shoyu', 'miso', 'tofu', 'edamame', 'natto', 'aburaage', 'soybean', 'tamari', '大豆', '醤油', 'しょうゆ', '味噌', 'みそ', '豆腐', '納豆', '枝豆', '油揚げ', 'đậu nành', 'đậu phụ', 'nước tương', 'xì dầu'],
    hiddenInJapaneseDishes: ['teriyaki', 'yakitori', 'ramen', 'udon', 'soba', 'gyoza', 'karaage', 'sukiyaki', 'tempura', 'donburi', 'tsuyu'],
  },
  {
    code: 'wheat_gluten',
    labelEn: 'Wheat / Gluten',
    labelVi: 'Lúa mì / Gluten',
    labelJa: '小麦・グルテン',
    synonyms: ['wheat', 'gluten', 'flour', 'noodle', 'ramen', 'udon', 'soba', 'panko', 'breadcrumbs', 'tempura', 'gyoza', 'dumpling', 'bread', 'pasta', 'soy sauce', 'shoyu', 'mugi', 'barley', '小麦', 'グルテン', '麺', 'ラーメン', 'うどん', 'パン粉', '天ぷら', '餃子', '醤油', 'lúa mì', 'bột mì', 'mì'],
    hiddenInJapaneseDishes: ['teriyaki', 'yakitori', 'karaage', 'soy sauce', 'miso', 'okonomiyaki', 'takoyaki', 'tonkatsu', 'katsu', 'curry'],
  },
  {
    code: 'egg',
    labelEn: 'Egg',
    labelVi: 'Trứng',
    labelJa: '卵',
    synonyms: ['egg', 'eggs', 'tamago', 'ajitama', 'onsen tamago', 'mayo', 'mayonnaise', 'kewpie', 'omelette', 'oyakodon', 'chawanmushi', '卵', '玉子', 'タマゴ', '味玉', '温玉', 'マヨネーズ', 'trứng'],
    hiddenInJapaneseDishes: ['tempura', 'tonkatsu', 'okonomiyaki', 'takoyaki', 'ramen', 'noodle', 'tartar', 'katsu'],
  },
  {
    code: 'dairy',
    labelEn: 'Dairy',
    labelVi: 'Sữa',
    labelJa: '乳製品',
    synonyms: ['dairy', 'milk', 'cheese', 'butter', 'cream', 'yogurt', 'whey', 'casein', '乳', '牛乳', 'チーズ', 'バター', 'クリーム', 'ヨーグルト', 'sữa', 'phô mai', 'bơ'],
  },
  {
    code: 'sesame',
    labelEn: 'Sesame',
    labelVi: 'Mè / Vừng',
    labelJa: 'ごま',
    synonyms: ['sesame', 'goma', 'tahini', 'rayu', 'sesame oil', 'ごま', '胡麻', 'ゴマ', 'ごま油', 'mè', 'vừng'],
  },
  {
    code: 'buckwheat',
    labelEn: 'Buckwheat (Soba)',
    labelVi: 'Kiều mạch (Soba)',
    labelJa: 'そば',
    synonyms: ['buckwheat', 'soba', 'そば', '蕎麦', 'ソバ', 'kiều mạch'],
  },
  {
    code: 'pork',
    labelEn: 'Pork',
    labelVi: 'Thịt heo / lợn',
    labelJa: '豚肉',
    synonyms: ['pork', 'bacon', 'ham', 'lard', 'chashu', 'tonkatsu', 'tonkotsu', 'buta', 'butabara', 'gyoza', 'pork belly', 'prosciutto', '豚', '豚肉', 'チャーシュー', 'とんかつ', '豚骨', 'ベーコン', 'ラード', 'thịt heo', 'thịt lợn', 'heo'],
    hiddenInJapaneseDishes: ['ramen', 'tonkotsu', 'gyoza', 'nikuman', 'butadon', 'katsudon', 'curry'],
  },
  {
    code: 'beef',
    labelEn: 'Beef',
    labelVi: 'Thịt bò',
    labelJa: '牛肉',
    synonyms: ['beef', 'steak', 'wagyu', 'gyudon', 'gyu', 'brisket', 'short rib', 'sukiyaki', '牛', '牛肉', '和牛', '牛丼', 'カルビ', 'ステーキ', 'thịt bò', 'bò'],
  },
  {
    code: 'alcohol',
    labelEn: 'Alcohol / Mirin',
    labelVi: 'Rượu / Mirin',
    labelJa: 'アルコール・みりん',
    synonyms: ['alcohol', 'sake', 'mirin', 'wine', 'beer', 'shochu', 'whisky', '酒', '日本酒', 'みりん', 'ビール', 'ワイン', 'アルコール', 'rượu'],
    hiddenInJapaneseDishes: ['teriyaki', 'sukiyaki', 'nikujaga', 'shogayaki', 'ramen', 'yakitori', 'tsuyu', 'ponzu'],
  },
  {
    code: 'coriander',
    labelEn: 'Cilantro / Coriander',
    labelVi: 'Ngò rí / Rau mùi',
    labelJa: 'パクチー',
    synonyms: ['cilantro', 'coriander', 'pakuchi', 'パクチー', '香菜', 'ngò rí', 'rau mùi'],
  },
  {
    code: 'mushroom',
    labelEn: 'Mushroom',
    labelVi: 'Nấm',
    labelJa: 'きのこ',
    synonyms: ['mushroom', 'shiitake', 'enoki', 'maitake', 'shimeji', 'eringi', 'matsutake', 'きのこ', '椎茸', 'しいたけ', 'えのき', '舞茸', 'しめじ', 'nấm'],
  },
];

export interface DietaryRule {
  code: string;
  labelEn: string;
  labelVi: string;
  blockedAllergens: string[];
  blockedTerms: string[];
}

export const DIETARY_RULES: DietaryRule[] = [
  {
    code: 'vegetarian',
    labelEn: 'Vegetarian',
    labelVi: 'Ăn chay',
    blockedAllergens: ['pork', 'beef', 'fish', 'shellfish'],
    blockedTerms: [
      'chicken', 'poultry', 'duck', 'lamb', 'turkey', 'meat', 'bacon', 'ham', 'sausage', 'gelatin', 'lard', 'dashi', 'bonito', 'katsuobushi', 'yakitori', 'karaage', 'tsukune', 'oyakodon', 'chashu', 'katsu',
      '鶏', '鳥', 'チキン', '焼き鳥', '唐揚げ', 'つくね', '鴨', '肉', '豚', '牛', '羊',
      'thịt gà', 'gà', 'thịt', 'vịt',
    ],
  },
  {
    code: 'vegan',
    labelEn: 'Vegan',
    labelVi: 'Thuần chay',
    blockedAllergens: ['pork', 'beef', 'fish', 'shellfish', 'egg', 'dairy'],
    blockedTerms: [
      'chicken', 'poultry', 'duck', 'lamb', 'meat', 'honey', 'gelatin', 'lard', 'dashi', 'bonito', 'katsuobushi', 'yakitori', 'karaage', 'tsukune', 'mayo', 'butter', 'cream', 'cheese',
      '鶏', '鳥', '肉', '豚', '牛', '卵', '乳', 'はちみつ', '蜂蜜',
      'thịt gà', 'gà', 'mật ong',
    ],
  },
  {
    code: 'pescatarian',
    labelEn: 'Pescatarian',
    labelVi: 'Ăn chay kèm hải sản',
    blockedAllergens: ['pork', 'beef'],
    blockedTerms: [
      'chicken', 'poultry', 'duck', 'lamb', 'turkey', 'meat', 'yakitori', 'karaage', 'tsukune', 'bacon', 'ham', 'sausage', 'chashu',
      '鶏', '鳥', 'チキン', '焼き鳥', '唐揚げ', 'つくね', '鴨', '豚', '牛', '肉',
      'thịt gà', 'gà', 'thịt heo', 'thịt bò',
    ],
  },
  {
    code: 'halal',
    labelEn: 'Halal',
    labelVi: 'Halal',
    blockedAllergens: ['pork', 'alcohol'],
    blockedTerms: ['lard', 'bacon', 'ham', 'mirin', 'sake', 'tonkotsu', 'chashu', '豚', '酒', 'みりん', 'ラード'],
  },
  {
    code: 'kosher',
    labelEn: 'Kosher',
    labelVi: 'Kosher',
    blockedAllergens: ['pork', 'shellfish'],
    blockedTerms: ['lard', 'bacon', 'ham', 'tonkotsu', 'chashu', '豚', '海老', '蟹', '貝'],
  },
  {
    code: 'gluten_free',
    labelEn: 'Gluten-Free',
    labelVi: 'Không Gluten',
    blockedAllergens: ['wheat_gluten'],
    blockedTerms: ['soy sauce', 'shoyu', 'teriyaki', 'ramen', 'udon', 'tempura', 'panko', 'gyoza', 'barley', 'wheat', '小麦', 'ラーメン', 'うどん', '醤油', '天ぷら'],
  },
  {
    code: 'dairy_free',
    labelEn: 'Dairy-Free',
    labelVi: 'Không sữa',
    blockedAllergens: ['dairy'],
    blockedTerms: ['milk', 'cheese', 'butter', 'cream', '牛乳', 'チーズ', 'バター'],
  },
  {
    code: 'nut_free',
    labelEn: 'Nut-Free',
    labelVi: 'Không hạt',
    blockedAllergens: ['peanut', 'tree_nut'],
    blockedTerms: ['peanut', 'almond', 'walnut', 'cashew', '落花生', 'ピーナッツ', 'ナッツ'],
  },
  {
    code: 'shellfish_free',
    labelEn: 'Shellfish-Free',
    labelVi: 'Không hải sản có vỏ',
    blockedAllergens: ['shellfish'],
    blockedTerms: [],
  },
];

export function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

export function findMatchingAllergenDefinition(term: string): AllergenDefinition | undefined {
  const norm = normalizeToken(term);
  return CANONICAL_ALLERGENS.find(
    (def) =>
      normalizeToken(def.code) === norm ||
      normalizeToken(def.labelEn) === norm ||
      normalizeToken(def.labelVi) === norm ||
      def.synonyms.some((syn) => normalizeToken(syn) === norm),
  );
}
