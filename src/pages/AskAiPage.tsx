import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, Baby, ChefHat, ChevronDown, CircleHelp, Flame, Languages, MapPin, Scale, ScanLine, SlidersHorizontal, Star, Utensils } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/context/AppContext';

const promptIcons = [Utensils, Star, ChefHat, Scale, Baby, MapPin, Flame, Languages];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  model?: string;
  contextUsed?: string[];
}

export function AskAiPage() {
  const {
    t,
    profiles,
    selectedProfileIds,
    activeMenu,
    activeRestaurant,
    activeResearch,
    diaryEntries,
    setActiveTab,
  } = useApp();

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!input.current) return;
    input.current.style.height = 'auto';
    input.current.style.height = input.current.scrollHeight + 'px';
  }, [question]);

  useLayoutEffect(() => {
    const pane = thread.current;
    if (!pane || !messages.length) return;
    // For long answers keep the start of the reply in view.
    pane.scrollTop = latest.current?.offsetTop ?? pane.scrollHeight;
  }, [messages]);

  const lastCompositionEndRef = useRef(0);

  const selectedProfiles = useMemo(
    () => profiles.filter((p) => selectedProfileIds.includes(p.id)),
    [profiles, selectedProfileIds],
  );

  const recentMealsCount = useMemo(() => {
    const profileSet = new Set(selectedProfileIds);
    return Math.min(3, diaryEntries.filter((m) => profileSet.has(m.profileId)).length);
  }, [diaryEntries, selectedProfileIds]);

  const compactResearchSummary = useMemo(() => {
    if (!activeResearch) return null;
    const parts: string[] = [];
    if (activeResearch.signatureDishes.length > 0) {
      parts.push(`Signatures: ${activeResearch.signatureDishes.slice(0, 5).join(', ')}`);
    }
    if (activeResearch.localSpecialties.length > 0) {
      parts.push(`Local: ${activeResearch.localSpecialties.slice(0, 4).join(', ')}`);
    }
    if (activeResearch.claims.length > 0) {
      parts.push(
        `Notes: ${activeResearch.claims
          .slice(0, 4)
          .map((c) => `${c.dishName} (${c.summary})`)
          .join('; ')}`,
      );
    }
    return parts.length > 0 ? parts.join(' | ').slice(0, 1200) : null;
  }, [activeResearch]);

  const sendQuestion = async (raw: string) => {
    const q = raw.trim();
    if (!q || sending || selectedProfileIds.length === 0) return;

    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'user', text: q }]);
    setExpanded(false);
    setContextOpen(false);
    setQuestion('');
    setSending(true);
    try {
      const res = await api.ask({
        question: q,
        menuId: activeMenu?.id ?? null,
        restaurantId: activeRestaurant?.id ?? null,
        profileIds: selectedProfileIds,
        researchSummary: compactResearchSummary,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: res.answer,
          model: res.model,
          contextUsed: res.contextUsed,
        },
      ]);
    } catch (err) {
      const message =
        err instanceof ApiError && err.code === 'provider_not_configured'
          ? t.ask.unavailable
          : err instanceof Error
            ? err.message
            : t.ask.failed;
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'error', text: message }]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(question);
  };

  const starting = messages.length === 0;
  const profile = selectedProfiles.map(p => p.name).join(' + ') || t.ask.noProfile;
  const menu = activeMenu ? `${activeMenu.dishes.length} ${t.ask.dishesCount}` : t.ask.noMenu;
  const location = activeRestaurant?.name ?? activeMenu?.title;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={thread} className="relative -mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
        <header className="flex min-h-14 items-center justify-between gap-3">
          <h1 className="shrink-0 text-2xl font-semibold tracking-tight">{t.ask.title}</h1>
          <button type="button" aria-expanded={contextOpen} aria-controls="ask-context"
            onClick={() => setContextOpen(!contextOpen)}
            className="inline-flex min-h-11 min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--primary)]">
            <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t.ask.contextLabel}</span>
            <ChevronDown className={`size-4 shrink-0 ${contextOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </header>
        {location && !contextOpen && (
          <p className="flex items-center gap-1.5 pb-2 text-xs text-[var(--ink-muted)]">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{location}</span>
          </p>
        )}
        <section hidden={!contextOpen} id="ask-context" aria-label={t.ask.contextLabel}
          className="rounded-2xl bg-[var(--sage)] px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
          <p className="mb-1 text-xs font-semibold text-[var(--primary)]">{t.ask.subtitle}</p>
          <p>{profile} · {menu}</p>
          {activeRestaurant && <p>{activeRestaurant.name}</p>}
          {recentMealsCount > 0 && <p>{t.ask.recent} · {recentMealsCount}</p>}
          {compactResearchSummary && <p>{t.ask.research}</p>}
        </section>

        {starting && (
          <div className="flex flex-col items-center pb-4 pt-[clamp(0.5rem,6dvh,4rem)] text-center [@media(max-height:650px)]:pt-1">
            <svg viewBox="0 0 124 88" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" className="mb-3 h-20 text-[var(--primary)] [@media(max-height:650px)]:h-12">
              <circle cx="60" cy="44" r="42" fill="var(--sage)" stroke="none" />
              <path d="M52 44 99 9m-38 35 48-27" stroke="var(--accent)" strokeWidth="3" />
              <path d="M38 43q10-19 23 0m-15 0q6-10 13 0m-3 0q16-16 25 0m-14 0q6-6 10 0"/>
              <path d="M26 44h70Q92 70 70 74H52Q32 70 26 44Z" fill="var(--surface)" />
              <path d="M29 51h64M50 74v4h22v-4M42 29c-8-8 8-9 0-18m15 14c-7-7 7-10 0-17" />
              <path d="M16 25q0 7 7 7-7 0-7 7 0-7-7-7 7 0 7-7Zm89 27q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5Z" fill="var(--accent)" stroke="var(--accent)" />
              <path d="M55 60q6 7 12 0" />
            </svg>
            <h2 className="font-serif-display text-[22px] font-semibold tracking-tight">{t.ask.welcome}</h2>
            {!activeMenu && (
              <button type="button" onClick={() => setActiveTab('scan')}
                className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--primary)]">
                <ScanLine className="size-4" aria-hidden="true" />{t.ask.openScan}
              </button>
            )}
          </div>
        )}

        <section aria-label={t.ask.conversation} aria-live="polite" className="space-y-4 [overflow-wrap:anywhere]">
          {messages.map((msg, i) => (
            <div key={msg.id} ref={i === messages.length - 1 ? latest : undefined}>
              {msg.role === 'user' ? (
                <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-tr-sm bg-[var(--sage)] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
              ) : msg.role === 'error' ? (
                <p role="alert" className="border-l-2 border-[var(--warning)] pl-3 text-sm leading-relaxed text-[var(--warning)]">{msg.text}</p>
              ) : (
                <>
                  <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                  <details className="text-xs text-[var(--ink-muted)]">
                    <summary className="min-h-11 cursor-pointer py-3">{t.ask.details}</summary>
                    <p>{[msg.model, ...(msg.contextUsed ?? [])].filter(Boolean).join(' · ')}</p>
                  </details>
                </>
              )}
            </div>
          ))}
          {sending && <p className="text-sm text-[var(--ink-muted)] motion-safe:animate-pulse">{t.ask.thinking}</p>}
        </section>

        <section aria-label={t.ask.prompts} className="mx-auto max-w-md py-2">
          {!starting && (
            <button type="button" className="inline-flex min-h-11 items-center gap-2 text-xs font-semibold text-[var(--primary)]"
              onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
              <CircleHelp className="size-4" aria-hidden="true" />{t.ask.prompts}
            </button>
          )}
          {(starting || expanded) && (
            <div className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-3">
              {t.ask.quickPrompts.slice(0, expanded ? undefined : 3).map((prompt, i) => {
                const Icon = promptIcons[i];
                return (
                  <button key={prompt} type="button" disabled={sending || !selectedProfileIds.length}
                    onClick={() => void sendQuestion(prompt)}
                    className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-[13px] font-medium">
                    <Icon className="size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                    {prompt}
                    <ArrowUpRight className="ml-auto size-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
          {starting && (
            <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
              className="mx-auto flex min-h-11 items-center gap-1 text-xs font-semibold text-[var(--primary)]">
              {expanded ? t.ask.less : t.ask.more}
              <ChevronDown className={`size-4 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
        </section>
      </div>

      <form onSubmit={handleSubmit}
        className="my-2 flex shrink-0 items-end gap-1 rounded-[24px] border border-[var(--border-strong)] bg-[var(--elevated)] p-1 focus-within:ring-2 focus-within:ring-[var(--primary)]">
        <label htmlFor="ask-input" className="sr-only">{t.ask.placeholder}</label>
        <textarea
          ref={input}
          id="ask-input"
          rows={1}
          maxLength={600}
          className="min-h-11 max-h-[min(25dvh,8rem)] min-w-0 flex-1 resize-none bg-transparent py-2.5 pl-3 text-base leading-6 focus-visible:outline-none!"
          placeholder={t.ask.placeholder}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onCompositionEnd={() => {
            lastCompositionEndRef.current = Date.now();
          }}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              e.keyCode === 229 ||
              Date.now() - lastCompositionEndRef.current < 50
            ) {
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendQuestion(question);
            }
          }}
        />
        <button
          type="submit"
          disabled={sending || !question.trim() || !selectedProfileIds.length}
          aria-label={t.ask.send}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--primary)] text-[var(--primary-ink)] disabled:bg-[var(--sage)] disabled:text-[var(--primary)]"
        >
          <ArrowUp className="size-5" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
