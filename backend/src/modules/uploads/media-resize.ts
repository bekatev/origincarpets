import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import sharp from 'sharp';

/** Widths the storefront is allowed to request. Anything else serves the original. */
export const MEDIA_WIDTHS = [320, 640, 960, 1600] as const;
export type MediaWidth = (typeof MEDIA_WIDTHS)[number];

export type ResizedMedia = { path: string } | { buffer: Buffer };

const WEBP_QUALITY = 72;
const MAX_SHARP_JOBS = 2;

let activeJobs = 0;
const waiters: Array<() => void> = [];
const inflight = new Map<string, Promise<ResizedMedia | null>>();

export function parseMediaWidth(raw: string | undefined): MediaWidth | null {
  if (!raw) return null;
  const value = Number(raw);
  return (MEDIA_WIDTHS as readonly number[]).includes(value) ? (value as MediaWidth) : null;
}

function resizedPath(sourcePath: string, width: MediaWidth) {
  return join(dirname(sourcePath), '.resized', `${sourcePath.split('/').pop()}.w${width}.webp`);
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

/**
 * Returns a cached WebP for `sourcePath` at `width`, creating it on first request.
 * Returns null when the source cannot be decoded, so the caller can fall back to the original.
 */
export async function ensureResizedWebp(
  sourcePath: string,
  width: MediaWidth
): Promise<ResizedMedia | null> {
  const target = resizedPath(sourcePath, width);
  if (existsSync(target)) return { path: target };

  const pending = inflight.get(target);
  if (pending) return pending;

  const job = withSharpSlot(async (): Promise<ResizedMedia | null> => {
    if (existsSync(target)) return { path: target };
    try {
      const buffer = await sharp(sourcePath, { failOn: 'none' })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY, effort: 4 })
        .toBuffer();

      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, buffer);
        return { path: target };
      } catch {
        // Cache write failed (often a full disk). Still return the small image.
        return { buffer };
      }
    } catch {
      return null;
    }
  }).finally(() => {
    inflight.delete(target);
  });

  inflight.set(target, job);
  return job;
}
