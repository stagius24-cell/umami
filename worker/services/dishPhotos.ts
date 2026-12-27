import { Buffer } from 'node:buffer';
import type { WorkerEnv } from '../env';
import type { DishPhoto, Restaurant } from '../../shared/types/domain';
import { validateImageMagicBytes } from './media';
import { ProviderNotConfiguredError, matchPlacePhotosToDishes, verifyDishPhoto } from './gemini';
import {
  fetchPlacePhotoMedia,
  getPlacePhotos,
  isValidPlacePhotoForPlace,
  type PlacePhotoMeta,
} from './places';
import type { MatchPhotoDishInput } from '../../shared/placePhotoMatching';
import { z } from 'zod';
import { photoTerm, commonsSearch } from '../../shared/commonsPhotos';

export function branchTitleMatches(name: string, venue: string, branch: string, dish: string) {
  const term = photoTerm(dish);
  if (!venue || !branch || venue === branch || !term) return false;
  return [`${venue} ${branch} ${term}`, `${term} ${venue} ${branch}`, `${term} at ${venue} ${branch}`].includes(name);
}

async function readBoundedBytes(response: Response, maxBytes = 512 * 1024): Promise<Uint8Array | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  const bytes = Buffer.concat(chunks);
  return size === bytes.length ? bytes : null;
}

function normalizePhotoMime(contentType: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const lower = contentType.toLowerCase().split(';')[0].trim();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  return null;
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
    if (!response.ok || response.headers.get('content-type') !== 'image/jpeg') continue;
    const bytes = await readBoundedBytes(response);
    if (bytes && validateImageMagicBytes(bytes, 'image/jpeg') &&
        await verifyDishPhoto(env, userId, dish, Buffer.from(bytes).toString('base64'))) matches.push({ dish, photo });
  }
  return matches;
}

export interface BranchPlacePhotoMatch {
  dishId: string;
  photoName: string;
  confidence: number;
  reason: string;
}

/**
 * Fetches up to 6 ephemeral Google Places branch thumbnails and runs a single batched
 * Gemini Flash-Lite vision pass to match obvious prepared dish photos to menu items.
 * Never persists Google photo bytes or metadata in D1/R2.
 */
export async function matchBranchPlacesPhotos(
  env: WorkerEnv,
  userId: string,
  restaurant: Restaurant,
  dishes: MatchPhotoDishInput[],
  existingPhotoNames?: string[],
): Promise<{
  photos: PlacePhotoMeta[];
  matches: BranchPlacePhotoMatch[];
  photosAnalyzed: number;
  totalBranchPhotos: number;
  reason?: 'no_google_place_id';
}> {
  if (!restaurant.googlePlaceId) {
    return { photos: [], matches: [], photosAnalyzed: 0, totalBranchPhotos: 0, reason: 'no_google_place_id' };
  }
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.trim().length < 8) {
    throw new ProviderNotConfiguredError(
      'GEMINI_API_KEY is not configured on this server. Add it to .dev.vars locally or via `wrangler secret put GEMINI_API_KEY` for production.',
    );
  }
  if (!env.GOOGLE_PLACES_API_KEY || env.GOOGLE_PLACES_API_KEY.trim().length < 8) {
    throw new ProviderNotConfiguredError(
      'GOOGLE_PLACES_API_KEY is not configured on this server. Add it to .dev.vars locally or via `wrangler secret put GOOGLE_PLACES_API_KEY` for production.',
    );
  }

  let photos: PlacePhotoMeta[] = [];
  let candidateNames: string[] = [];

  if (existingPhotoNames && existingPhotoNames.length > 0) {
    const validNames = existingPhotoNames.filter((name) =>
      isValidPlacePhotoForPlace(name, restaurant.googlePlaceId!),
    );
    candidateNames = Array.from(new Set(validNames)).slice(0, 10);
  } else {
    photos = await getPlacePhotos(env, userId, restaurant.googlePlaceId, 10);
    candidateNames = photos.slice(0, 10).map((p) => p.name);
  }

  if (candidateNames.length === 0) {
    return { photos, matches: [], photosAnalyzed: 0, totalBranchPhotos: 0 };
  }

  const loaded: Array<{ photoName: string; base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> = [];
  // Fetch in batches of 5 at 640px for sharper Vision inspection without extra Places photo cost.
  for (let i = 0; i < candidateNames.length; i += 5) {
    const slice = candidateNames.slice(i, i + 5);
    const settled = await Promise.allSettled(
      slice.map(async (photoName) => {
        const media = await fetchPlacePhotoMedia(env, userId, photoName, 640);
        const mimeType = normalizePhotoMime(media.contentType);
        if (!mimeType) return null;
        const response = new Response(media.body);
        const bytes = await readBoundedBytes(response, 512 * 1024);
        if (!bytes || !validateImageMagicBytes(bytes, mimeType)) return null;
        return {
          photoName,
          mimeType,
          base64: Buffer.from(bytes).toString('base64'),
        };
      }),
    );
    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value) {
        loaded.push(item.value);
      }
    }
  }

  if (loaded.length === 0) {
    return { photos, matches: [], photosAnalyzed: 0, totalBranchPhotos: candidateNames.length };
  }

  const rawMatches = await matchPlacePhotosToDishes(
    env,
    userId,
    dishes,
    loaded.map((item) => ({ base64: item.base64, mimeType: item.mimeType })),
  );

  const matches: BranchPlacePhotoMatch[] = rawMatches
    .map((match) => {
      const target = loaded[match.photoIndex];
      if (!target) return null;
      return {
        dishId: match.dishId,
        photoName: target.photoName,
        confidence: match.confidence,
        reason: match.reason,
      };
    })
    .filter((item): item is BranchPlacePhotoMatch => item !== null);

  return {
    photos,
    matches,
    photosAnalyzed: loaded.length,
    totalBranchPhotos: candidateNames.length,
  };
}
