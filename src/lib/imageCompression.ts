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

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Adaptive client-side compression per v3 Section 6:
 * - 'standard': max 1280px long edge, JPEG 0.82 (fast, low token cost)
 * - 'dense': max 2048px long edge, JPEG 0.88 + subtle contrast lift for dense kanji / low light
 */
export async function compressMenuImage(
  file: File,
  profile: CompressionProfile = 'standard',
): Promise<CompressedImage> {
  const maxDim = profile === 'dense' ? 2048 : 1280;
  const quality = profile === 'dense' ? 0.88 : 0.82;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not initialize canvas context for image compression');
  }

  if (profile === 'dense') {
    ctx.filter = 'contrast(1.12) brightness(1.06)';
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image compression failed'))),
      'image/jpeg',
      quality,
    );
  });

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
