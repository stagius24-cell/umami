import { Buffer } from 'node:buffer';
import type { WorkerEnv } from '../env';
import type { DishPhoto, Restaurant } from '../../shared/types/domain';
import { validateImageMagicBytes } from './media';
import { verifyDishPhoto } from './gemini';
import { z } from 'zod';
import { photoTerm, commonsSearch } from '../../shared/commonsPhotos';

export function branchTitleMatches(name: string, venue: string, branch: string, dish: string) {
  const term = photoTerm(dish);
  if (!venue || !branch || venue === branch || !term) return false;
  return [`${venue} ${branch} ${term}`, `${term} ${venue} ${branch}`, `${term} at ${venue} ${branch}`].includes(name);
}

// Branch evidence comes from the source title. Vision checks food appearance only.
export async function branchPhotos(env: WorkerEnv, userId: string, restaurant: Restaurant, hints: unknown) {
  const matches: Array<{ dish: string; photo: DishPhoto }> = [];
  const names = z.array(z.string().min(2).max(200)).max(20).safeParse(hints);
  if (!restaurant.verifiedBranch || !restaurant.branchLabel || !names.success || !names.data.length) return matches;
  const venue = photoTerm(restaurant.nativeName || restaurant.name);
  const branch = photoTerm(restaurant.branchLabel);
  if (!venue || !branch || venue === branch) return matches;
  const candidates = await commonsSearch([venue, branch]);
  let checks = 0;
  for (const { name, photo } of candidates) {
    const dish = names.data.find(d => branchTitleMatches(name, venue, branch, d));
    if (!dish || matches.some(m => m.dish === dish)) continue;
    if (++checks > 3) break;
    const response = await fetch(photo.src, { redirect: 'error', signal: AbortSignal.timeout(4000) });
    if (!response.ok || !response.body || response.headers.get('content-type') !== 'image/jpeg') continue;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 512 * 1024) { await reader.cancel(); break; }
      chunks.push(part.value);
    }
    const bytes = Buffer.concat(chunks);
    if (size === bytes.length && validateImageMagicBytes(bytes, 'image/jpeg') &&
        await verifyDishPhoto(env, userId, dish, bytes.toString('base64'))) matches.push({ dish, photo });
  }
  return matches;
}
