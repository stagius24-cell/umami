import { z } from 'zod';
import type { DishPhoto } from './types/domain';

const pageSchema = z.object({
  title: z.string(),
  imageinfo: z.array(z.object({
    thumburl: z.string(),
    mime: z.literal('image/jpeg'),
    metadata: z.array(z.object({ name: z.string(), value: z.unknown() })),
    extmetadata: z.record(z.string(), z.object({ value: z.unknown() })),
  })),
});

export function photoTerm(text: string) {
  return text.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().toLowerCase();
}

// Only API-provided Commons JPEG thumbnails. Never accept a caller's URL.
export function readPhoto(raw: unknown) {
  const parsed = pageSchema.safeParse(raw);
  if (!parsed.success) return null;
  const info = parsed.data.imageinfo[0];
  if (!info || !info.metadata.some(m => m.name === 'Model' && typeof m.value === 'string' && m.value.trim())) return null;
  const meta = info.extmetadata;
  const field = (key: string) => String(meta[key]?.value ?? '');
  const title = parsed.data.title.replace(/^File:/, '');
  const filterText = [title, field('Categories'), field('ImageDescription'), field('Credit')].join(' ').replace(/[_-]+/g, ' ');
  if (!/\.jpe?g$/i.test(title) || field('Restrictions') ||
      /generated|midjourney|stable diffusion|illustration|rendering|synthetic|dall.e|\bAI\b|\b(menu|sign|signage|storefront|exterior|interior|building|street|facade|shop|logo|packaging|packet|bottle|supermarket|grocery|poster|banner|flag|map|statue|museum|uncooked|ingredients)\b/i.test(
        filterText)) return null;
  const src = info.thumburl.split('?')[0];
  if (!/^https:\/\/(thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/[a-f0-9]\/[a-f0-9]{2}\/[^/?#]+\/\d+px-[^/?#]+\.jpe?g$/i.test(src)) return null;
  const link = field('LicenseUrl');
  const license = field('LicenseShortName');
  if (!/^https:\/\/creativecommons\.org\/(licenses\/by(-sa)?\/[234]\.0|publicdomain\/zero\/1\.0)\/?$/.test(link) ||
      !/^CC (BY(-SA)? [234]\.0|0)$|^CC0$/.test(license)) return null;
  const author = (field('Attribution') || field('Artist')).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').trim();
  if (!author || author.length > 100 || /unknown|anonymous/i.test(author)) return null;
  const photo: DishPhoto = { src, author, license, link,
    source: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(title.replace(/ /g, '_')) };
  return { photo, name: photoTerm(title.replace(/\.jpe?g$/i, '')).replace(/(?: \d+)+$/, '') };
}

export async function commonsSearch(terms: string[], browserSignal?: AbortSignal) {
  const words = terms.map(photoTerm);
  if (words.some(w => w.length < 2 || w.length > 80 || !/\p{L}/u.test(w))) return [];
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', generator: 'search',
    gsrsearch: 'filetype:bitmap ' + words.map(w => `intitle:"${w}"`).join(' '),
    gsrnamespace: '6', gsrlimit: '8', prop: 'imageinfo', iiprop: 'url|extmetadata|metadata|mime',
    iiurlwidth: '500',
  });
  if (browserSignal) params.set('origin', '*');
  const timeout = AbortSignal.timeout(6000);
  const response = await fetch('https://commons.wikimedia.org/w/api.php?' + params, {
    redirect: 'error',
    ...(browserSignal ? { credentials: 'omit', referrerPolicy: 'no-referrer' } as const : {}),
    signal: browserSignal ? AbortSignal.any([browserSignal, timeout]) : timeout,
    headers: browserSignal ? undefined : { 'User-Agent': 'Umami/1.0 (https://github.com/stagius24-cell/umami)' },
  });
  if (!response.ok) throw new Error("Commons unavailable");
  const data = z.object({ query: z.object({ pages: z.array(z.unknown()) }).optional() }).parse(await response.json());
  return (data.query?.pages ?? []).map(readPhoto).filter(p => p !== null);
}

const COMMONS_ALIASES: Array<[RegExp, string]> = [
  [/sundubu|soondubu|순두부/i, 'sundubu jjigae'],
  [/doenjang|dinjang|된장\s*찌개/i, 'doenjang jjigae'],
  [/kimchi\s*(?:jjigae|jigae?|chige|stew)|김치\s*찌개/i, 'kimchi jjigae'],
  [/bibimbap|비빔밥/i, 'bibimbap'],
  [/bulgogi|불고기/i, 'bulgogi'],
  [/galbi\s*tang|갈비탕/i, 'galbitang'],
  [/^(?!.*(?:tang|탕|mandu|만두|jjim|찜)).*(?:galbi|갈비)/i, 'galbi'],
  [/samgyeopsal|삼겹살/i, 'samgyeopsal'],
  [/mul\s*naengmyeon|mol\s*naengmyeon|물냉면/i, 'mul naengmyeon'],
  [/naengmyeon|냉면/i, 'naengmyeon'],
  [/bokkeumbap|bokeumbap|볶음밥/i, 'bokkeumbap'],
  [/seolleongtang|설렁탕/i, 'seolleongtang'],
  [/yukgaejang|육개장/i, 'yukgaejang'],
  [/tteokbokki|떡볶이/i, 'tteokbokki'],
  [/kimchi\s*jeon|김치전/i, 'kimchi jeon'],
  [/pajeon|모듬전|파전/i, 'pajeon'],
  [/kalguksu|칼국수/i, 'kalguksu'],
  [/tonkatsu|donkatsu|돈까스|돈가스/i, 'tonkatsu'],
  [/ramen|ラーメン/i, 'ramen'],
  [/udon|うどん/i, 'udon'],
  [/soba|そば/i, 'soba'],
  [/gyoza|餃子/i, 'gyoza'],
  [/karaage|唐揚げ/i, 'karaage'],
  [/tempura|天ぷら/i, 'tempura'],
];

function matchesPartialTerm(fileName: string, term: string): boolean {
  if (term.length < 4 || fileName.length > term.length + 24) return false;
  if (/^[a-z0-9 ]+$/i.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(fileName);
  }
  return fileName.includes(term);
}

export async function findExample(original: string, translated: string, browserSignal?: AbortSignal) {
  const candidates = new Set<string>();
  const origTerm = photoTerm(original);
  const transTerm = photoTerm(translated);
  if (origTerm) candidates.add(origTerm);
  if (transTerm) candidates.add(transTerm);
  const combined = `${original} ${translated}`;
  for (const [pattern, alias] of COMMONS_ALIASES) {
    if (pattern.test(combined)) {
      candidates.add(alias);
      break;
    }
  }
  for (const name of candidates) {
    const results = await commonsSearch([name], browserSignal);
    const exact = results.find((p) => p.name === name);
    if (exact) return exact.photo;
    const partial = results.find((p) => matchesPartialTerm(p.name, name));
    if (partial) return partial.photo;
  }
  return null;
}
