const licenses = {
  sa3: ['CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  by: ['CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/'],
  zero: ['CC0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  sa2: ['CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/'],
  kogl: ['KOGL 1', 'https://www.kogl.or.kr/info/licenseType1.do'],
  kr: ['CC BY-SA 2.0 KR', 'https://creativecommons.org/licenses/by-sa/2.0/kr/'],
  sa4: ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
} as const;

// Wikimedia Commons photographs resized to WebP under the linked licenses.
const photos = {
  'kalguksu': ['Tmannya', '닭칼국수.jpg', licenses.sa3],
  'mandu': ['Chloe Lim', 'Jjin-mandu_3.jpg', licenses.by],
  'samgyeopsal': ['jinsoo jang', 'Samgyeopsal-gui.jpg', licenses.zero],
  'pajeon': ['bryan...', 'Haemul-pajeon_3.jpg', licenses.sa2],
  'kimchi-jjigae': ['한국농수산식품유통공사', 'Korean_stew_dish_-_Kimchi-jjigae_Kimchi_Stew_2019_(01).jpg', licenses.kogl],
  'bibimbap': ['Sous Chef', 'Dolsot-bibimbap.jpg', licenses.by],
  'galbitang': ['Beeniru', 'Galbitang_갈비탕_beeniru.jpg', licenses.sa3],
  'banchan': ['국립국어원', 'Banchan.jpg', licenses.kr],
  'boricha': ['국립국어원', 'Boricha_(barley_tea).jpg', licenses.kr],
  'tonkotsu': ['Kanko*', 'TonkotsuRamen.jpg', licenses.by],
  'tempura': ['Yaco*', 'Tempura_01.jpg', licenses.by],
  'tamagoyaki': ['極地狐', '鳥焼き居酒屋_(39394233682).jpg', licenses.by],
  'edamame': ['Tammy Green', 'Edamame_by_Zesmerelda_in_Chicago.jpg', licenses.sa2],
  'mapo': ['ZhengZhou', 'Chen_Mapo_Tofu.jpg', licenses.sa4],
  'sashimi': ['pelican', 'Sashimi_combo_(30122297838).jpg', licenses.sa2],
} as const;

const aliases: Record<keyof typeof photos, string[]> = {
  kalguksu: ['명동 손칼국수', '손칼국수', '칼국수', '닭칼국수', 'Kalguksu', 'Chicken Kalguksu'],
  mandu: ['수제 고기만두 (6개)', '고기만두', '찐만두', 'Steamed Mandu'],
  samgyeopsal: ['제주 흑돼지 삼겹살 구이', '삼겹살', '삼겹살구이', 'Samgyeopsal'],
  pajeon: ['해물파전', 'Haemul Pajeon'],
  'kimchi-jjigae': ['묵은지 김치찌개', '김치찌개', 'Kimchi Jjigae', 'Kimchi Stew'],
  bibimbap: ['전주 돌솥 비빔밥', '돌솥비빔밥', 'Dolsot Bibimbap', 'Hot Stone-Pot Bibimbap'],
  galbitang: ['갈비탕', 'Galbitang'],
  banchan: ['오늘의 계절 반찬', '반찬', 'Banchan'],
  boricha: ['시원한 보리차', '보리차', 'Boricha', 'Barley Tea'],
  tonkotsu: ['濃厚豚骨ラーメン（背脂増し）', '豚骨ラーメン', 'とんこつラーメン', 'Tonkotsu Ramen'],
  tempura: ['天使の海老と旬野菜の天ぷら盛合せ', '海老天ぷら', 'Shrimp Tempura', 'Prawn Tempura'],
  tamagoyaki: ['だし巻き玉子', '出汁巻き卵', '卵焼き', 'Tamagoyaki'],
  edamame: ['釜揚げ枝豆と季節のお浸し', '枝豆', 'Edamame'],
  mapo: ['ピリ辛麻婆豆腐土鍋', '麻婆豆腐', 'Mapo Tofu'],
  sashimi: ['本日のお刺身盛り合わせ', '刺身盛り合わせ', 'Sashimi Assortment'],
};

const normalize = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[\s-]+/g, '');
const byName = new Map<string, keyof typeof photos>();
for (const key of Object.keys(aliases) as (keyof typeof photos)[]) {
  for (const name of aliases[key]) byName.set(normalize(name), key);
}

export function dishPhoto(originalName: string) {
  // Avoid substring matches such as kimchi jjigae vs. kimchi jjigae flavored chips.
  const key = byName.get(normalize(originalName));
  if (!key) return null;
  const [author, file, [license, link]] = photos[key];
  return {
    src: `/dishes/${key}.webp`,
    source: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
    author, license, link,
  };
}
