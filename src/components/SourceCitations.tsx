import { ChevronRight, ExternalLink, FlaskConical, Info } from 'lucide-react';
import type { ResearchBundle } from '@shared/types/domain';
import { useApp } from '@/context/AppContext';

const CONFIDENCE_TEXT: Record<ResearchBundle['researchConfidence'], string> = {
  high: 'Strong picks',
  medium: 'Good picks',
  low: 'Early notes',
  insufficient: 'Limited info',
};

export function SourceCitations({ research }: { research: ResearchBundle }) {
  const { t } = useApp();
  const hasNotes = Boolean(
    research.evidenceLimitations || research.placesReviewSampleNote,
  );
  return (
    <div className="u-card space-y-2.5 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          {research.isDevFixture ? (
            <FlaskConical className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          ) : (
            <Info className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden="true" />
          )}
          <span>{research.isDevFixture ? 'Sample research' : 'Sources & notes'}</span>
        </div>
        <span
          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--sage)',
            color: 'var(--primary)',
          }}
        >
          {CONFIDENCE_TEXT[research.researchConfidence]}
        </span>
      </div>

      {research.signatureDishes.length > 0 && (
        <div>
          <span className="font-semibold">{t.modals.citationsSignatures}: </span>
          <span>{research.signatureDishes.join(' · ')}</span>
        </div>
      )}

      {research.claims.length > 0 && (
        <ul className="space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
          {research.claims.slice(0, 6).map((c, idx) => (
            <li key={`${c.dishName}-${idx}`} className="flex flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">{c.dishName}</span>
                {c.isOfficialClaim && (
                  <span style={{ color: 'var(--ink-muted)' }}>(official claim)</span>
                )}
              </div>
              <span style={{ color: 'var(--ink-muted)' }}>{c.summary}</span>
            </li>
          ))}
        </ul>
      )}

      {research.sources.length > 0 && (
        <div className="space-y-1 border-t pt-2" style={{ borderColor: 'var(--border)' }}>
          <p className="font-semibold">{t.modals.citationsSources}</p>
          <ul className="space-y-1">
            {research.sources.map((src, i) => (
              <li key={`${src.url}-${i}`}>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2"
                  style={{ color: 'var(--primary)' }}
                >
                  <span>{src.title}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasNotes && (
        <details className="group border-t pt-1" style={{ borderColor: 'var(--border)' }}>
          <summary
            className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden"
            style={{ color: 'var(--ink-muted)' }}
          >
            <ChevronRight
              className="size-3.5 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-90"
              aria-hidden="true"
            />
            <span>About these notes</span>
          </summary>
          <div className="space-y-1.5 pb-1 pl-5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
            {research.placesReviewSampleNote && <p>{research.placesReviewSampleNote}</p>}
            {research.evidenceLimitations && <p>{research.evidenceLimitations}</p>}
          </div>
        </details>
      )}
    </div>
  );
}
