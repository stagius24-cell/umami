import { ExternalLink, FlaskConical, Info } from 'lucide-react';
import type { ResearchBundle } from '@shared/types/domain';
import { useApp } from '@/context/AppContext';

export function SourceCitations({ research }: { research: ResearchBundle }) {
  const { t } = useApp();
  const hasDetails = Boolean(
    research.evidenceLimitations ||
      research.placesReviewSampleNote ||
      research.queriesExecuted.length > 0,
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
          <span>{research.isDevFixture ? 'Sample research' : 'Branch research'}</span>
        </div>
        <span
          className="rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--sage)',
            color: 'var(--primary)',
          }}
        >
          {research.researchConfidence} confidence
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
                <span style={{ color: 'var(--ink-muted)' }}>
                  ({c.isOfficialClaim ? 'official claim' : c.sourceType.replaceAll('_', ' ')})
                </span>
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
                  className="inline-flex items-center gap-1 underline underline-offset-2"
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

      {hasDetails && (
        <details className="border-t pt-2" style={{ borderColor: 'var(--border)' }}>
          <summary className="cursor-pointer list-none font-medium" style={{ color: 'var(--ink-muted)' }}>
            Research details
          </summary>
          <div className="mt-2 space-y-1.5" style={{ color: 'var(--ink-muted)' }}>
            {research.evidenceLimitations && <p>{research.evidenceLimitations}</p>}
            {research.placesReviewSampleNote && <p>{research.placesReviewSampleNote}</p>}
            {research.queriesExecuted.length > 0 && (
              <p>
                <span className="font-medium">Queries ({research.language}): </span>
                {research.queriesExecuted.slice(0, 5).join(' · ')}
              </p>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
