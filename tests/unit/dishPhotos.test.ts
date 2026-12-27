import { branchTitleMatches } from '@worker/services/dishPhotos';
import { isValidPlacePhotoForPlace } from '@worker/services/places';
import {
  PLACE_PHOTO_STRICT_MIN_CONFIDENCE,
  matchPlacePhotosRequestSchema,
  selectValidatedPlacePhotoMatches,
} from '@shared/placePhotoMatching';
import { expect, it } from 'vitest';
import { photoTerm, readPhoto } from '@shared/commonsPhotos';

const jpeg = {
  mime: 'image/jpeg',
  metadata: [{ name: 'Model', value: 'Canon EOS' }],
  thumburl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/05/Kalguksu-01.jpg/500px-Kalguksu-01.jpg',
  extmetadata: {
    LicenseUrl: { value: 'https://creativecommons.org/licenses/by/2.0' },
    LicenseShortName: { value: 'CC BY 2.0' },
    Artist: { value: '<a href="/wiki/Example">Test photographer</a>' },
  },
};
const read = (overrides: object, title = 'File:Kalguksu-01.jpg') =>
  readPhoto({ title, imageinfo: [{ ...jpeg, ...overrides }] });

it('matches exact normalized dish titles and keeps plain-text credit', () => {
  expect(read({})?.name).toBe(photoTerm('Kalguksu'));
  expect(read({})?.name).not.toBe(photoTerm('Seafood Kalguksu'));
  expect(read({})?.photo.author).toBe('Test photographer');
  expect(photoTerm('김치-찌개')).toBe('김치 찌개');
});

it('rejects foreign URLs, missing camera data, generated work, non-dish files, and unsupported licenses', () => {
  expect(read({ thumburl: jpeg.thumburl.replace('.org/', '.org.invalid/') })).toBeNull();
  expect(read({ metadata: [] })).toBeNull();
  expect(read({ extmetadata: { ...jpeg.extmetadata, Categories: { value: 'AI-generated images' } } })).toBeNull();
  expect(read({ extmetadata: { ...jpeg.extmetadata, LicenseUrl: { value: 'javascript:void(0)' } } })).toBeNull();
  expect(read({}, 'File:Ramen_shop_menu.jpg')).toBeNull();
  expect(read({}, 'File:Storefront_seoul.jpg')).toBeNull();
  expect(read({}, 'File:Instant_ramen_packaging.jpg')).toBeNull();
  expect(read({}, 'File:Restaurant_sign_neon.jpg')).toBeNull();
});

it('requires the exact branch and dish before any vision request', () => {
  const matches = (title: string) => branchTitleMatches(photoTerm(title), 'noodle house', 'seoul station', 'Kalguksu');
  expect(matches('Kalguksu at Noodle House Seoul Station')).toBe(true);
  expect(matches('Kalguksu at Noodle House')).toBe(false);
  expect(matches('Kalguksu at Noodle House Gangnam')).toBe(false);
  expect(matches('Mandu at Noodle House Seoul Station')).toBe(false);
});

it('keeps only high-confidence 1-to-1 Google Places dish photo matches', () => {
  const validIds = new Set(['d1', 'd2', 'd3']);
  const selected = selectValidatedPlacePhotoMatches(
    [
      { dishId: 'd1', photoIndex: 0, confidence: 0.79, reason: 'below threshold' },
      { dishId: 'd2', photoIndex: 1, confidence: 0.85, reason: 'clear ramen bowl' },
      { dishId: 'd3', photoIndex: 1, confidence: 0.94, reason: 'higher confidence duplicate photo' },
      { dishId: 'd3', photoIndex: 2, confidence: 0.88, reason: 'duplicate dish' },
      { dishId: 'd2', photoIndex: 2, confidence: 0.84, reason: 'gyoza plate' },
      { dishId: 'unknown', photoIndex: 3, confidence: 0.99, reason: 'invalid dish' },
      { dishId: 'd1', photoIndex: 5, confidence: 0.99, reason: 'out of range photo' },
    ],
    validIds,
    4,
  );

  expect(selected).toEqual([
    { dishId: 'd3', photoIndex: 1, confidence: 0.94, reason: 'higher confidence duplicate photo' },
    { dishId: 'd2', photoIndex: 2, confidence: 0.84, reason: 'gyoza plate' },
  ]);
  expect(selectValidatedPlacePhotoMatches([], validIds, 4)).toEqual([]);
  expect(selectValidatedPlacePhotoMatches([{ dishId: 'd1', photoIndex: 0, confidence: 0.95, reason: 'ok' }], validIds, 0)).toEqual([]);
});

it('rejects non-single-dish photoCategory matches even at high confidence and enforces strict threshold', () => {
  const validIds = new Set(['d1', 'd2', 'd3', 'd4']);
  const selected = selectValidatedPlacePhotoMatches(
    [
      { dishId: 'd1', photoIndex: 0, confidence: 0.95, reason: 'shop front', photoCategory: 'interior_or_exterior' },
      { dishId: 'd2', photoIndex: 1, confidence: 0.96, reason: 'menu board', photoCategory: 'menu_or_sign' },
      { dishId: 'd3', photoIndex: 2, confidence: 0.97, reason: 'table spread', photoCategory: 'multi_dish_spread' },
      { dishId: 'd1', photoIndex: 3, confidence: 0.84, reason: 'below strict', photoCategory: 'single_dish' },
      { dishId: 'd2', photoIndex: 4, confidence: 0.9, reason: 'clear bowl', photoCategory: 'single_dish' },
      { dishId: 'd4', photoIndex: 5, confidence: 0.88, reason: 'iced tea', photoCategory: 'drink' },
    ],
    validIds,
    6,
    PLACE_PHOTO_STRICT_MIN_CONFIDENCE,
  );

  expect(selected).toEqual([
    { dishId: 'd2', photoIndex: 4, confidence: 0.9, reason: 'clear bowl' },
    { dishId: 'd4', photoIndex: 5, confidence: 0.88, reason: 'iced tea' },
  ]);
});

it('accepts up to 30 enriched dishes and 10 photoNames in matchPlacePhotosRequestSchema', () => {
  const dishes = Array.from({ length: 30 }, (_, i) => ({
    id: `d-${i}`,
    originalName: `Dish ${i}`,
    translatedName: `Dish ${i}`,
    translatedDescription: 'Savory grilled dish with garlic butter.',
    confirmedIngredients: ['garlic', 'butter'],
  }));
  const photoNames = Array.from({ length: 10 }, (_, i) => `places/ChIJTestPlace123/photos/PhotoRef_${i}_abcdef`);
  const parsed = matchPlacePhotosRequestSchema.safeParse({ dishes, photoNames });
  expect(parsed.success).toBe(true);
});

it('rejects Places photo references belonging to a different branch', () => {
  const placeId = 'ChIJN1t_tDeuEmsRUsoyG83frY4';
  expect(isValidPlacePhotoForPlace(`places/${placeId}/photos/AbCdEf1234`, placeId)).toBe(true);
  expect(isValidPlacePhotoForPlace('places/OtherPlaceId999/photos/AbCdEf1234', placeId)).toBe(false);
  expect(isValidPlacePhotoForPlace(`places/${placeId}/photos/../evil`, placeId)).toBe(false);
});
