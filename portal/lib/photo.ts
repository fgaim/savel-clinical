import sharp from 'sharp';
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from '@/lib/photo-types';

/** Profile photos, as on Savel: up to 1 MB in, a 128 px and a 24 px WebP out, centre-cropped. */
const LARGE = 128; // profile displays (user menu, settings)
const SMALL = 24; // compact displays (comments, lists)

export function photoProblem(file: File | null): string | null {
  if (!file || !(file instanceof File) || file.size === 0) return 'Choose a photo.';
  if (!PHOTO_TYPES.includes(file.type)) return 'Use a JPEG, PNG, WebP or GIF image.';
  if (file.size > PHOTO_MAX_BYTES) return 'The photo is larger than 1 MB.';
  return null;
}

export async function processPhoto(input: Buffer): Promise<{ large: Buffer; small: Buffer }> {
  // rotate() applies the EXIF orientation; re-encoding drops all metadata (location, camera).
  const img = () => sharp(input, { limitInputPixels: 40_000_000 }).rotate();
  const [large, small] = await Promise.all([
    img().resize(LARGE, LARGE, { fit: 'cover', position: 'centre' }).webp({ quality: 80 }).toBuffer(),
    img().resize(SMALL, SMALL, { fit: 'cover', position: 'centre' }).webp({ quality: 80 }).toBuffer(),
  ]);
  return { large, small };
}

/** Versioned, so a new photo is never served from a stale cache. */
export const photoUrl = (userId: string) => `/api/users/${userId}/photo?v=${Date.now()}`;
