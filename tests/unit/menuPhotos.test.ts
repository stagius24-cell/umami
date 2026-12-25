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
