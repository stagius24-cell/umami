import { branchTitleMatches } from '@worker/services/dishPhotos';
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
const read = (overrides: object) => readPhoto({ title: 'File:Kalguksu-01.jpg', imageinfo: [{ ...jpeg, ...overrides }] });

it('matches exact normalized dish titles and keeps plain-text credit', () => {
  expect(read({})?.name).toBe(photoTerm('Kalguksu'));
  expect(read({})?.name).not.toBe(photoTerm('Seafood Kalguksu'));
  expect(read({})?.photo.author).toBe('Test photographer');
  expect(photoTerm('김치-찌개')).toBe('김치 찌개');
});

it('rejects foreign URLs, missing camera data, generated work and unsupported licenses', () => {
  expect(read({ thumburl: jpeg.thumburl.replace('.org/', '.org.invalid/') })).toBeNull();
  expect(read({ metadata: [] })).toBeNull();
  expect(read({ extmetadata: { ...jpeg.extmetadata, Categories: { value: 'AI-generated images' } } })).toBeNull();
  expect(read({ extmetadata: { ...jpeg.extmetadata, LicenseUrl: { value: 'javascript:void(0)' } } })).toBeNull();
});

it('requires the exact branch and dish before any vision request', () => {
  const matches = (title: string) => branchTitleMatches(photoTerm(title), 'noodle house', 'seoul station', 'Kalguksu');
  expect(matches('Kalguksu at Noodle House Seoul Station')).toBe(true);
  expect(matches('Kalguksu at Noodle House')).toBe(false);
  expect(matches('Kalguksu at Noodle House Gangnam')).toBe(false);
  expect(matches('Mandu at Noodle House Seoul Station')).toBe(false);
});
