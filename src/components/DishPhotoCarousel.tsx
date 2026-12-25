import { useRef, useState } from 'react';
import { ImagePlus, Info } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

export interface CarouselPhotoItem {
  src: string;
  alt: string;
  label: string;
  referrerPolicy?: 'no-referrer';
  onError?: () => void;
  author?: string;
  authorUri?: string | null;
  sourceUrl?: string | null;
  license?: string | null;
  licenseUrl?: string | null;
  extraCredits?: Array<{ displayName: string; uri: string | null }>;
}

interface DishPhotoCarouselProps {
  dishName: string;
  photos: CarouselPhotoItem[];
  identifyLabel?: string;
  onIdentify?: () => void;
}

export function DishPhotoCarousel({
  dishName,
  photos,
  identifyLabel,
  onIdentify,
}: DishPhotoCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  if (photos.length === 0) return null;

  const hasMultiple = photos.length > 1;
  const current = photos[Math.min(activeIndex, photos.length - 1)];
  const hasAnyCredit = photos.some(
    (p) => Boolean(p.author || p.license || p.sourceUrl || (p.extraCredits && p.extraCredits.length > 0)),
  );

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    const nextIdx = Math.round(el.scrollLeft / el.clientWidth);
    if (nextIdx !== activeIndex && nextIdx >= 0 && nextIdx < photos.length) {
      setActiveIndex(nextIdx);
    }
  };

  const scrollToSlide = (idx: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
    setActiveIndex(idx);
  };

  const renderAttributionList = () => (
    <div className="space-y-3 text-xs">
      {photos.map((photo, idx) => (
        <div
          key={`${photo.src}-${idx}`}
          className="space-y-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
        >
          <p className="font-semibold">
            {hasMultiple ? `${idx + 1}. ` : ''}
            {photo.label}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1" style={{ color: 'var(--ink-muted)' }}>
            {photo.author && (
              photo.sourceUrl ? (
                <a
                  href={photo.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-[var(--primary)]"
                >
                  © {photo.author}
                </a>
              ) : (
                <span>© {photo.author}</span>
              )
            )}
            {photo.license && (
              photo.licenseUrl ? (
                <a
                  href={photo.licenseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-[var(--primary)]"
                >
                  {photo.license}
                </a>
              ) : (
                <span>{photo.license}</span>
              )
            )}
            {photo.extraCredits?.map((c, ci) => (
              <span key={ci}>
                {c.uri ? (
                  <a
                    href={c.uri}
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-[var(--primary)]"
                  >
                    {c.displayName}
                  </a>
                ) : (
                  c.displayName
                )}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-1.5">
      {/* Full-width 16:9 swipeable photo carousel */}
      <div className="relative overflow-hidden rounded-xl bg-[var(--muted)]">
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="u-no-scrollbar flex aspect-video w-full snap-x snap-mandatory overflow-x-auto scroll-smooth"
        >
          {photos.map((photo, idx) => (
            <button
              key={`${photo.src}-${idx}`}
              type="button"
              onClick={() => {
                setActiveIndex(idx);
                setGalleryOpen(true);
              }}
              className="relative h-full w-full shrink-0 snap-center cursor-pointer"
              aria-label={`Expand ${photo.alt}`}
            >
              <img
                src={photo.src}
                alt={photo.alt}
                referrerPolicy={photo.referrerPolicy}
                onError={photo.onError}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>

        {/* Small Example photo / source badge */}
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
          {current.label}
        </span>

        {/* Image counter (hidden when only 1 image exists) */}
        {hasMultiple && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums backdrop-blur-xs">
            {activeIndex + 1}/{photos.length}
          </span>
        )}

        {/* Pagination dots (hidden when only 1 image exists) */}
        {hasMultiple && (
          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5">
            {photos.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Show image ${idx + 1} of ${photos.length}`}
                onClick={() => scrollToSlide(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === activeIndex ? 'w-3 bg-white' : 'w-1.5 bg-white/55'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {/* Compact Credits | Identify strip */}
      {(hasAnyCredit || onIdentify) && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-0.5 pb-1.5 text-xs">
          {hasAnyCredit ? (
            <button
              type="button"
              onClick={() => setCreditsOpen(true)}
              className="inline-flex min-h-9 items-center gap-1.5 text-[var(--ink-muted)] hover:text-[var(--primary)]"
            >
              <Info className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="underline">Credits</span>
            </button>
          ) : (
            <span />
          )}

          {onIdentify && identifyLabel && (
            <button
              type="button"
              onClick={onIdentify}
              className="inline-flex min-h-9 items-center gap-1.5 border-l border-[var(--border)] pl-3 font-medium text-[var(--ink-muted)] hover:text-[var(--primary)]"
            >
              <ImagePlus className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{identifyLabel}</span>
            </button>
          )}
        </div>
      )}

      {/* Per-image attribution dialog */}
      <ModalDialog
        open={creditsOpen}
        onClose={() => setCreditsOpen(false)}
        title="Photo credits"
        subtitle={dishName}
      >
        {renderAttributionList()}
      </ModalDialog>

      {/* Tap-to-expand gallery modal */}
      <ModalDialog
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        title={dishName}
        subtitle={hasMultiple ? `Image ${activeIndex + 1} of ${photos.length}` : current.label}
      >
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl bg-[var(--muted)]">
            <img
              src={current.src}
              alt={current.alt}
              referrerPolicy={current.referrerPolicy}
              onError={current.onError}
              className="max-h-[60dvh] w-full object-contain"
            />
          </div>
          {hasMultiple && (
            <div className="flex justify-center gap-2">
              {photos.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className="u-chip min-h-9 px-3 text-xs tabular-nums"
                  data-active={idx === activeIndex}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          )}
          {renderAttributionList()}
        </div>
      </ModalDialog>
    </div>
  );
}
