import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import type {
  ProfileWithPreferences,
  ResearchBundle,
  Restaurant,
} from '@shared/types/domain';
import { buildDirectionLinks } from '@shared/data/mapLinks';
import { rankResearchedDishes } from '@shared/engine/researchPersonalization';
import { api, type PlacePhotoMeta } from '@/lib/api';
import { MapProviderIcon } from '@/components/MapProviderIcon';

interface ResearchSummaryCardProps {
  restaurant: Restaurant;
  research: ResearchBundle | null;
  loading: boolean;
  error: string | null;
  profiles: ProfileWithPreferences[];
  placePhotos?: PlacePhotoMeta[];
  onRefresh: () => void;
  onRetry?: () => void;
  showNextStepHint?: boolean;
  compact?: boolean;
}

const CONFIDENCE_LABELS: Record<ResearchBundle['researchConfidence'], string> = {
  high: 'Strong picks',
  medium: 'Good picks',
  low: 'Early notes',
  insufficient: 'Limited info',
};

const SENTIMENT_META: Record<
  'praised' | 'mixed' | 'caution',
  { label: string; bg: string; color: string }
> = {
  praised: { label: 'Praised', bg: 'var(--sage)', color: 'var(--primary)' },
  mixed: { label: 'Mixed', bg: 'var(--muted)', color: 'var(--ink-muted)' },
  caution: { label: 'Caution', bg: 'var(--warning-bg)', color: 'var(--warning)' },
};

export function ResearchSummaryCard({
  restaurant,
  research,
  loading,
  error,
  profiles,
  placePhotos: initialPhotos = [],
  onRefresh,
  onRetry,
  showNextStepHint = false,
  compact = false,
}: ResearchSummaryCardProps) {
  const [showAllDishes, setShowAllDishes] = useState(false);
  const [showPhotos, setShowPhotos] = useState(false);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [fetchedPhotos, setFetchedPhotos] = useState<PlacePhotoMeta[]>([]);

  useEffect(() => {
    setShowAllDishes(false);
    setShowPhotos(false);
    setPhotosError(null);
    setFetchedPhotos([]);
    setPhotosLoading(false);
  }, [restaurant.id, research?.fetchedAt]);

  const effectivePhotos = initialPhotos.length > 0 ? initialPhotos : fetchedPhotos;
  const visibleResearch =
    research && research.restaurantId === restaurant.id ? research : null;

  const rankedDishes = useMemo(() => {
    if (!visibleResearch) return [];
    return rankResearchedDishes(visibleResearch, profiles, restaurant.primaryCuisine);
  }, [profiles, restaurant.primaryCuisine, visibleResearch]);

  const defaultLimit = 6;
  const displayedDishes = showAllDishes
    ? rankedDishes
    : rankedDishes.slice(0, defaultLimit);
  const hiddenCount = Math.max(0, rankedDishes.length - displayedDishes.length);

  const directionLinks = useMemo(
    () => buildDirectionLinks(restaurant),
    [restaurant],
  );

  const handleTogglePhotos = async () => {
    if (showPhotos) {
      setShowPhotos(false);
      return;
    }
    setShowPhotos(true);
    if (effectivePhotos.length > 0 || !restaurant.googlePlaceId || photosLoading) {
      return;
    }
    setPhotosLoading(true);
    setPhotosError(null);
    try {
      const res = await api.restaurants.getPhotos(restaurant.id);
      setFetchedPhotos(res.photos);
    } catch (err) {
      setPhotosError(
        err instanceof Error ? err.message : 'Could not load restaurant photos.',
      );
    } finally {
      setPhotosLoading(false);
    }
  };

  const locationLine = restaurant.city || restaurant.formattedAddress || null;
  const hasSourcesOrNotes = Boolean(
    visibleResearch &&
      (visibleResearch.sources.length > 0 ||
        visibleResearch.evidenceLimitations ||
        visibleResearch.placesReviewSampleNote),
  );

  return (
    <section
      className={
        compact
          ? 'space-y-3 border-t border-[var(--border)] pt-3 text-xs'
          : 'u-card space-y-3 p-3.5 text-xs'
      }
      aria-label={`Dish picks for ${restaurant.name}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <MapPin
              className="size-3.5 shrink-0"
              style={{ color: 'var(--primary)' }}
              aria-hidden="true"
            />
            <span className="truncate text-sm font-semibold">{restaurant.name}</span>
            {visibleResearch && (
              <span
                className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--sage)', color: 'var(--primary)' }}
              >
                {CONFIDENCE_LABELS[visibleResearch.researchConfidence]}
              </span>
            )}
          </div>
          {!compact && locationLine && (
            <p className="mt-0.5 truncate pl-5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {locationLine}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {restaurant.googlePlaceId && (
            <button
              type="button"
              onClick={() => void handleTogglePhotos()}
              disabled={photosLoading}
              aria-expanded={showPhotos}
              aria-label={showPhotos ? 'Hide restaurant photos' : 'Show restaurant photos'}
              title="Photos"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
              style={
                showPhotos
                  ? { backgroundColor: 'var(--sage)', color: 'var(--primary)', borderColor: 'var(--primary)' }
                  : undefined
              }
            >
              <ImageIcon className="size-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label={`Refresh research for ${restaurant.name}`}
            title="Refresh research"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)] disabled:opacity-50"
          >
            <RefreshCw
              className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          {!compact &&
            directionLinks.map((link) => (
              <a
                key={link.provider}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={link.label}
                title={link.label}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
              >
                <MapProviderIcon provider={link.provider} className="size-5" />
              </a>
            ))}
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="space-y-2.5 py-1" role="status" aria-live="polite">
          <p className="font-medium" style={{ color: 'var(--primary)' }}>
            Researching signature dishes &amp; reviews…
          </p>
          <div className="space-y-2" aria-hidden="true">
            <div className="h-4 w-3/4 rounded bg-[var(--muted)] motion-safe:animate-pulse" />
            <div className="h-3 w-full rounded bg-[var(--muted)] motion-safe:animate-pulse" />
            <div className="h-3 w-5/6 rounded bg-[var(--muted)] motion-safe:animate-pulse" />
          </div>
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5"
          style={{
            borderColor: 'var(--warning)',
            backgroundColor: 'var(--warning-bg)',
            color: 'var(--warning)',
          }}
        >
          <p className="min-w-0 flex-1 text-xs leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={onRetry ?? onRefresh}
            className="u-btn-secondary min-h-11 shrink-0 px-3 text-xs"
          >
            Try again
          </button>
        </div>
      )}

      {/* Inline Photos strip */}
      {showPhotos && restaurant.googlePlaceId && (
        <div className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
          {photosLoading && (
            <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              Loading photos…
            </p>
          )}
          {photosError && (
            <p
              className="rounded-lg border px-2.5 py-2 text-xs"
              style={{
                borderColor: 'var(--warning)',
                backgroundColor: 'var(--warning-bg)',
                color: 'var(--warning)',
              }}
            >
              {photosError}
            </p>
          )}
          {!photosLoading && !photosError && effectivePhotos.length === 0 && (
            <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              No photos available for this branch.
            </p>
          )}
          {effectivePhotos.length > 0 && (
            <div className="u-no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
              {effectivePhotos.map((photo) => {
                const attr = photo.authorAttributions[0];
                return (
                  <figure
                    key={photo.name}
                    className="w-36 shrink-0 overflow-hidden rounded-lg border"
                    style={{
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--elevated)',
                    }}
                  >
                    <img
                      src={photo.proxyUrl}
                      alt={restaurant.name}
                      loading="lazy"
                      className="h-24 w-36 object-cover"
                    />
                    {attr && (
                      <figcaption
                        className="truncate px-2 py-1 text-[10px]"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {attr.uri ? (
                          <a
                            href={attr.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2"
                          >
                            {attr.displayName}
                          </a>
                        ) : (
                          attr.displayName
                        )}
                      </figcaption>
                    )}
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Ranked dishes */}
      {visibleResearch && !loading && (
        <>
          {rankedDishes.length > 0 ? (
            <div className="space-y-1.5">
              <p className="font-semibold" style={{ color: 'var(--primary)' }}>
                Recommended dishes for you
              </p>
              <ul
                className="divide-y overflow-hidden rounded-xl border"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--canvas)',
                }}
              >
                {displayedDishes.map((dish) => {
                  const sentimentStyle = dish.sentimentLabel
                    ? SENTIMENT_META[dish.sentimentLabel]
                    : null;
                  const visibleMatches = dish.tasteMatches.slice(0, 2);
                  return (
                    <li
                      key={dish.name}
                      className="space-y-1 px-3 py-2.5"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-serif-display text-sm font-semibold leading-snug">
                          {dish.name}
                        </span>
                        {sentimentStyle && (
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: sentimentStyle.bg,
                              color: sentimentStyle.color,
                            }}
                          >
                            {sentimentStyle.label}
                          </span>
                        )}
                      </div>

                      {(dish.isSignature ||
                        dish.isLocalSpecialty ||
                        visibleMatches.length > 0) && (
                        <div className="flex flex-wrap gap-1">
                          {dish.isSignature && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: 'var(--sage)',
                                color: 'var(--primary)',
                              }}
                            >
                              Signature
                            </span>
                          )}
                          {!dish.isSignature && dish.isLocalSpecialty && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                backgroundColor: 'var(--sage)',
                                color: 'var(--primary)',
                              }}
                            >
                              Local specialty
                            </span>
                          )}
                          {visibleMatches.map((match) => (
                            <span
                              key={match}
                              className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-[10px] font-medium"
                              style={{ color: 'var(--ink-muted)' }}
                            >
                              {match}
                            </span>
                          ))}
                        </div>
                      )}

                      {dish.warnings.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {dish.warnings.map((w) => {
                            const isBlocked = w.level === 'blocked';
                            return (
                              <span
                                key={`${w.level}-${w.label}`}
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                style={{
                                  backgroundColor: isBlocked
                                    ? 'var(--danger-bg)'
                                    : 'var(--warning-bg)',
                                  color: isBlocked ? 'var(--danger)' : 'var(--warning)',
                                }}
                              >
                                {isBlocked ? (
                                  <Ban className="size-3 shrink-0" aria-hidden="true" />
                                ) : (
                                  <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                                )}
                                <span>{w.label}</span>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {dish.summary && (
                        <p
                          className="text-xs leading-relaxed"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {dish.summary}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>

              {rankedDishes.length > defaultLimit && (
                <button
                  type="button"
                  onClick={() => setShowAllDishes((prev) => !prev)}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-lg text-xs font-semibold transition-colors hover:bg-[var(--sage)]"
                  style={{ color: 'var(--primary)' }}
                >
                  {showAllDishes ? 'Show fewer dishes' : `Show ${hiddenCount} more dishes`}
                </button>
              )}
            </div>
          ) : (
            <div
              className="space-y-2 rounded-xl border px-3 py-3 text-xs leading-relaxed"
              style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
            >
              <p>
                No specific dishes came back from reviews for this branch yet. You can try researching again{restaurant.googlePlaceId ? ', check Photos,' : ''} or scan the menu below.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onRetry ?? onRefresh}
                  className="u-btn-secondary min-h-11 px-3 text-xs"
                >
                  Try again
                </button>
                {restaurant.googlePlaceId && (
                  <button
                    type="button"
                    onClick={() => void handleTogglePhotos()}
                    className="u-btn-secondary min-h-11 px-3 text-xs"
                  >
                    Photos
                  </button>
                )}
              </div>
            </div>
          )}

          {(visibleResearch.valueObservations || visibleResearch.portionObservations) && (
            <div
              className="space-y-1 border-t pt-2.5 text-xs leading-relaxed"
              style={{ borderColor: 'var(--border)', color: 'var(--ink-muted)' }}
            >
              <p className="font-semibold" style={{ color: 'var(--ink)' }}>
                Good to know
              </p>
              {visibleResearch.valueObservations && (
                <p>
                  <strong style={{ color: 'var(--ink)' }}>Value:</strong>{' '}
                  {visibleResearch.valueObservations}
                </p>
              )}
              {visibleResearch.portionObservations && (
                <p>
                  <strong style={{ color: 'var(--ink)' }}>Portions:</strong>{' '}
                  {visibleResearch.portionObservations}
                </p>
              )}
            </div>
          )}

          {hasSourcesOrNotes && (
            <details
              className="group border-t pt-2"
              style={{ borderColor: 'var(--border)' }}
            >
              <summary
                className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-medium [&::-webkit-details-marker]:hidden"
                style={{ color: 'var(--ink-muted)' }}
              >
                <ChevronRight
                  className="size-3.5 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-90"
                  aria-hidden="true"
                />
                <span>
                  Sources &amp; details
                  {visibleResearch.sources.length > 0
                    ? ` (${visibleResearch.sources.length})`
                    : ''}
                </span>
              </summary>
              <div className="space-y-2 pb-1 pl-5 text-xs" style={{ color: 'var(--ink-muted)' }}>
                {visibleResearch.sources.length > 0 && (
                  <ul className="space-y-1.5">
                    {visibleResearch.sources.map((src, i) => (
                      <li key={`${src.url}-${i}`}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2"
                          style={{ color: 'var(--primary)' }}
                        >
                          <span>{src.title}</span>
                          <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {visibleResearch.placesReviewSampleNote && (
                  <p className="text-[11px]">{visibleResearch.placesReviewSampleNote}</p>
                )}
                {visibleResearch.evidenceLimitations && (
                  <p className="text-[11px]">{visibleResearch.evidenceLimitations}</p>
                )}
              </div>
            </details>
          )}

          {showNextStepHint && rankedDishes.length > 0 && (
            <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              At the table? Take or upload a menu photo below to match exact dishes and prices.
            </p>
          )}
        </>
      )}
    </section>
  );
}
