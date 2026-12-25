import { expect, it } from 'vitest';
import { extractedDishSchema } from '../../shared/schemas/menu';

const dish = { originalName: 'うどん', translatedName: 'Udon', sourceImageRef: 'page-2' };

it('keeps normalized photo bounds including page edges', () => {
  const imageRegion = [0, 50, 800, 1000];
  expect(extractedDishSchema.parse({ ...dish, imageRegion })).toMatchObject({ ...dish, imageRegion });
});

it('drops unusable bounds without losing the dish', () => {
  for (const imageRegion of [
    undefined, null, [], [1, 2, 3], [0, 0, 1, 2, 3], [-1, 0, 1, 2],
    [0, 0, 1, 1001], [0, 1, 2, 1], [3, 0, 2, 1], [0, 0, 1.2, 3], 'invalid',
  ]) {
    expect(extractedDishSchema.parse({ ...dish, imageRegion })).toMatchObject({ ...dish, imageRegion: null });
  }
});

it('matches dish names conservatively across spelling and spacing variations', async () => {
  const { dishPhoto } = await import('../../src/lib/dishPhotos');
  expect(dishPhoto('명동 손칼국수')?.src).toBe('/dishes/kalguksu.webp');
  expect(dishPhoto('Kal-guksu')).toEqual(dishPhoto('칼국수'));
  expect(dishPhoto('김치 찌개')).toEqual(dishPhoto('Kimchi-jjigae'));
  expect(dishPhoto('Seafood Kalguksu')).toBeNull();
  expect(dishPhoto('Kimchi Jjigae flavored chips')).toBeNull();
});
