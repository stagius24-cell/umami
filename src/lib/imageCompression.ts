export interface CompressedImage {
  dataUrlOrBase64: string;
  mimeType: 'image/jpeg';
  sha256: string;
  width: number;
  height: number;
  byteSize: number;
  name: string;
}

export type CompressionProfile = 'standard' | 'dense';

const MAX_TARGET_BYTES = 3.5 * 1024 * 1024;

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageWithOrientation(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fall through to HTMLImageElement for Safari/older mobile decoders
      }
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function encodeCanvasJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image compression failed'))),
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Adaptive client-side compression per v3 Section 6 with iOS/Android safeguards:
 * - 'standard': max 1280px long edge, JPEG 0.82 (fast, low token cost)
 * - 'dense': max 2048px long edge, JPEG 0.88 + subtle contrast lift for dense kanji / low light
 */
export async function compressMenuImage(
  file: File,
  profile: CompressionProfile = 'standard',
): Promise<CompressedImage> {
  const maxDim = profile === 'dense' ? 2048 : 1280;
  const initialQuality = profile === 'dense' ? 0.88 : 0.82;

  const decoded = await decodeImageWithOrientation(file);
  const canvas = document.createElement('canvas');
  let blob: Blob;
  let width = 1;
  let height = 1;

  try {
    const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
    width = Math.max(1, Math.round(decoded.width * scale));
    height = Math.max(1, Math.round(decoded.height * scale));

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas context for image compression');
    }

    if (profile === 'dense' && 'filter' in ctx) {
      ctx.filter = 'contrast(1.12) brightness(1.06)';
    }
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const qualitySteps = [initialQuality, 0.76, 0.66, 0.56];
    blob = await encodeCanvasJpeg(canvas, qualitySteps[0]!);
    for (let i = 1; i < qualitySteps.length && blob.size > MAX_TARGET_BYTES; i++) {
      blob = await encodeCanvasJpeg(canvas, qualitySteps[i]!);
    }
  } finally {
    decoded.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }

  const arrayBuffer = await blob.arrayBuffer();
  const sha256 = await sha256Hex(arrayBuffer);

  const dataUrlOrBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read compressed image'));
    reader.readAsDataURL(blob);
  });

  return {
    dataUrlOrBase64,
    mimeType: 'image/jpeg',
    sha256,
    width,
    height,
    byteSize: blob.size,
    name: file.name,
  };
}
