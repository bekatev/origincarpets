'use client';

type OptimizedImgProps = {
  src: string;
  alt: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
  maxWidth?: number;
  /** Kept for call-site compatibility. */
  quality?: number;
  draggable?: boolean;
};

const MEDIA_WIDTHS = [320, 640, 960, 1600] as const;

function isProductMedia(src: string) {
  try {
    const path = src.startsWith('http://') || src.startsWith('https://') ? new URL(src).pathname : src.split('?')[0];
    return path.startsWith('/api/media/file/');
  } catch {
    return false;
  }
}

function withMediaWidth(src: string, width: number) {
  if (!isProductMedia(src)) return src;
  const hashless = src.split('#')[0];
  const join = hashless.includes('?') ? '&' : '?';
  return `${hashless}${join}w=${width}&v=2`;
}

function pickWidth(maxWidth?: number) {
  const requested = maxWidth && maxWidth > 0 ? maxWidth : 960;
  if (requested <= 320) return 320;
  if (requested <= 640) return 640;
  if (requested <= 1000) return 960;
  return 1600;
}

/**
 * Product photos are stored as multi-megabyte originals. The storefront asks the
 * API for a small WebP (`?w=`) so cards and galleries finish loading on a phone.
 */
export function OptimizedImg({
  src,
  alt,
  className = '',
  sizes,
  priority = false,
  maxWidth,
  draggable = false
}: OptimizedImgProps) {
  const width = pickWidth(maxWidth);
  const displaySrc = withMediaWidth(src, width);
  const srcSet = isProductMedia(src)
    ? MEDIA_WIDTHS.filter((candidate) => candidate <= width)
        .map((candidate) => `${withMediaWidth(src, candidate)} ${candidate}w`)
        .join(', ')
    : undefined;

  return (
    <img
      src={displaySrc}
      srcSet={srcSet}
      sizes={srcSet ? sizes || `${width}px` : undefined}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      draggable={draggable}
      className={className}
    />
  );
}
