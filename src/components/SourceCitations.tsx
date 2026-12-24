import { ExternalLink, FlaskConical, Info } from 'lucide-react';
import type { ResearchBundle } from '@shared/types/domain';
import { useApp } from '@/context/AppContext';

export function SourceCitations({ research }: { research: ResearchBundle }) {
  const { t } = useApp();
  return (
    <div className="u-card space-y-3 p-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          {research.isDevFixture ? (
            <FlaskConical className="h-4 w-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
          ) : (
            <Info className="h-4 w-4" style={{ color: 'var(--primary)' }} aria-hidden="true" />
          )}
          <span>
            {research.isDevFixture ? t.modals.citationsDev : t.modals.citationsLive}
          </span>
        </div>
        <span
          className="rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--sage)',
            color: 'var(--ink)',
          }}
        >
          {t.modals.citationsConfidence}: {research.researchConfidence}
        </span>
      </div>

      {research.evidenceLimitations && (
        <p
          className="rounded-lg border px-2.5 py-2 leading-relaxed"
          style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
        >
          {research.evidenceLimitations}
        </p>
      )}

      {research.placesReviewSampleNote && (
        <p style={{ color: 'var(--ink-muted)' }}>{research.placesReviewSampleNote}</p>
      )}

      {research.signatureDishes.length > 0 && (
        <div>
          <span className="font-semibold">{t.modals.citationsSignatures}: </span>
          <span>{research.signatureDishes.join(' · ')}</span>
        </div>
      )}

      {research.queriesExecuted.length > 0 && (
        <div style={{ color: 'var(--ink-muted)' }}>
          <span className="font-semibold">{t.modals.citationsQueries} ({research.language}): </span>
          <span>{research.queriesExecuted.slice(0, 5).join(' · ')}</span>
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
    </div>
  );
}
