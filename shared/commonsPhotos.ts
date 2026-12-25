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
  if (!/\.jpe?g$/i.test(title) || field('Restrictions') ||
      /generated|midjourney|stable diffusion|illustration|rendering|synthetic|dall.e|\bAI\b/i.test(
        [title, field('Categories'), field('ImageDescription'), field('Credit')].join(' '))) return null;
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

export async function findExample(original: string, translated: string, browserSignal?: AbortSignal) {
  for (const name of new Set([photoTerm(original), photoTerm(translated)])) {
    const match = (await commonsSearch([name], browserSignal)).find(p => p.name === name);
    if (match) return match.photo;
  }
  return null;
}
