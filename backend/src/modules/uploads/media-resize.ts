import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import sharp from 'sharp';

/** Widths the storefront is allowed to request. Anything else serves the original. */
export const MEDIA_WIDTHS = [320, 640, 960, 1600] as const;
export type MediaWidth = (typeof MEDIA_WIDTHS)[number];
export type MediaFormat = 'avif' | 'webp';

export type ResizedMedia = { path: string; format: MediaFormat } | { buffer: Buffer; format: MediaFormat };

const AVIF_QUALITY = 45;
const WEBP_QUALITY = 58;
const MAX_SHARP_JOBS = 2;

let activeJobs = 0;
const waiters: Array<() => void> = [];
const inflight = new Map<string, Promise<ResizedMedia | null>>();

export function parseMediaWidth(raw: string | undefined): MediaWidth | null {
  if (!raw) return null;
  const value = Number(raw);
  return (MEDIA_WIDTHS as readonly number[]).includes(value) ? (value as MediaWidth) : null;
}

export function pickMediaFormat(accept: string | undefined): MediaFormat {
  return accept?.includes('image/avif') ? 'avif' : 'webp';
}

function resizedPath(sourcePath: string, width: MediaWidth, format: MediaFormat) {
  return join(dirname(sourcePath), 'resized', `${sourcePath.split('/').pop()}.w${width}.${format}`);
}

async function withSharpSlot<T>(work: () => Promise<T>): Promise<T> {
  if (activeJobs >= MAX_SHARP_JOBS) {
    await new Promise<void>((resolve) => waiters.push(resolve));
  }
  activeJobs += 1;
  try {
    return await work();
  } finally {
    activeJobs -= 1;
    waiters.shift()?.();
  }
}

async function encode(sourcePath: string, width: MediaWidth, format: MediaFormat) {
  const image = sharp(sourcePath, { failOn: 'none' }).rotate().resize({ width, withoutEnlargement: true });
  if (format === 'avif') {
    return image.avif({ quality: AVIF_QUALITY, effort: 2 }).toBuffer();
  }
  return image.webp({ quality: WEBP_QUALITY, effort: 4 }).toBuffer();
}

/**
 * Returns a cached resized image for `sourcePath` at `width`, creating it on first request.
 * Returns null when the source cannot be decoded, so the caller can fall back to the original.
 */
export async function ensureResizedImage(
  sourcePath: string,
  width: MediaWidth,
  format: MediaFormat
): Promise<ResizedMedia | null> {
  const target = resizedPath(sourcePath, width, format);
  if (existsSync(target)) return { path: target, format };

  const pending = inflight.get(target);
  if (pending) return pending;

  const job = withSharpSlot(async (): Promise<ResizedMedia | null> => {
    if (existsSync(target)) return { path: target, format };
    try {
      const buffer = await encode(sourcePath, width, format);
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, buffer);
        return { path: target, format };
      } catch {
        // Cache write failed (often a full disk). Still return the small image.
        return { buffer, format };
      }
    } catch {
      if (format !== 'avif') return null;
      try {
        const buffer = await encode(sourcePath, width, 'webp');
        const webpPath = resizedPath(sourcePath, width, 'webp');
        try {
          await mkdir(dirname(webpPath), { recursive: true });
          await writeFile(webpPath, buffer);
          return { path: webpPath, format: 'webp' };
        } catch {
          return { buffer, format: 'webp' };
        }
      } catch {
        return null;
      }
    }
  }).finally(() => {
    inflight.delete(target);
  });

  inflight.set(target, job);
  return job;
}
