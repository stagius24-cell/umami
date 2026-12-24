export const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_BASE64_LENGTH = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 16;

export function stripDataUrlPrefix(input: string): string {
  const idx = input.indexOf(',');
  return input.startsWith('data:') && idx !== -1 ? input.slice(idx + 1) : input;
}

export function decodeBase64ToBytes(base64Input: string): Uint8Array {
  const clean = stripDataUrlPrefix(base64Input).replace(/\s+/g, '');
  if (!clean || clean.length > MAX_BASE64_LENGTH) {
    return new Uint8Array(0);
  }
  try {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return new Uint8Array(0);
  }
}

export function validateImageMagicBytes(bytes: Uint8Array, declaredMime: string): boolean {
  if (bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) return false;
  if (declaredMime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (declaredMime === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (declaredMime === 'image/webp') {
    return (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  return false;
}

export function mimeToExtension(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}

export async function storeUserImage(
  bucket: R2Bucket,
  userId: string,
  folder: 'menus' | 'meals',
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  if (!validateImageMagicBytes(bytes, mimeType)) {
    throw new Error('Invalid or oversized image payload');
  }
  const key = `users/${userId}/${folder}/${crypto.randomUUID()}.${mimeToExtension(mimeType)}`;
  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: mimeType,
    },
  });
  return key;
}

export async function deleteAllUserMedia(bucket: R2Bucket, userId: string): Promise<void> {
  const prefix = `users/${userId}/`;
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix, cursor, limit: 500 });
    if (listed.objects.length > 0) {
      await bucket.delete(listed.objects.map((o) => o.key));
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}
