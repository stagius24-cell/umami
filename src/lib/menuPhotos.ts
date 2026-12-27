import type { Dish } from '@shared/types/domain';
import type { CompressedImage } from './imageCompression';

// Decode one compressed page at a time, only when it contains a matched photo.
export async function cropMenuPhotos(pages: CompressedImage[], dishes: Dish[]) {
  const photos = new Map<string, string>();
  for (const [index, page] of pages.entries()) {
    const matches = dishes.filter(d => d.sourceImageRef === `page-${index + 1}` && d.imageRegion);
    if (!matches.length) continue;
    try {
      const image = new Image();
      image.src = page.dataUrlOrBase64;
      await image.decode();
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      for (const { id, imageRegion } of matches) {
        if (!imageRegion) continue;
        const [top, left, bottom, right] = imageRegion;
        const width = (right - left) * image.naturalWidth / 1000;
        const height = (bottom - top) * image.naturalHeight / 1000;
        if (width < 64 || height < 48) continue;
        const ratio = width / height;
        if (ratio < 0.35 || ratio > 2.8) continue;
        if (right - left > 850 && bottom - top > 850) continue;
        const scale = Math.min(1, 512 / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        ctx.drawImage(image, left * image.naturalWidth / 1000, top * image.naturalHeight / 1000,
          width, height, 0, 0, canvas.width, canvas.height);
        const thumbnail = canvas.toDataURL('image/jpeg', 0.85);
        if (thumbnail !== 'data:,') photos.set(id, thumbnail);
      }
    } catch {
      // A browser decode or canvas failure must not lose a completed scan.
    }
  }
  return photos;
}
