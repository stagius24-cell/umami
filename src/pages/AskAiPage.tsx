import React, { useMemo, useRef, useState } from 'react';
import { MessageCircle, Send, Sparkles, UtensilsCrossed } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useApp } from '@/context/AppContext';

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
          ? `${err.message} Menu scanning fixtures, deterministic ranking, and taste memory work offline with zero AI calls.`
          : err instanceof Error
            ? err.message
            : 'Could not reach Ask AI.';
      setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: 'error', text: message }]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(question);
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="space-y-1">
        <h1 className="font-serif-display text-2xl font-semibold tracking-tight">{t.ask.title}</h1>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
          {t.ask.subtitle}
        </p>
      </header>

      <section
        aria-label={t.ask.contextLabel}
        className="u-card flex flex-wrap items-center gap-2 p-3 text-xs"
      >
        <span className="font-semibold" style={{ color: 'var(--primary)' }}>
          {t.ask.contextLabel}:
        </span>
        <span className="rounded-full border px-2 py-0.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--sage)' }}>
          {selectedProfiles.map((p) => p.name).join(' + ') || t.ask.noProfile}
        </span>
        <span className="rounded-full border px-2 py-0.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}>
          {activeMenu ? `${activeMenu.dishes.length} ${t.ask.dishesCount}` : t.ask.noMenu}
        </span>
        <span className="rounded-full border px-2 py-0.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}>
          {activeRestaurant ? activeRestaurant.name : t.ask.noBranch}
        </span>
        <span className="rounded-full border px-2 py-0.5 tabular-nums" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--elevated)' }}>
          Top {recentMealsCount}
        </span>
        {!activeMenu && (
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className="ml-auto inline-flex min-h-11 items-center gap-1 px-2 font-semibold underline underline-offset-2"
            style={{ color: 'var(--primary)' }}
          >
            <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.ask.openScan}</span>
          </button>
        )}
      </section>

      <section aria-label="Quick prompts" className="u-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {t.ask.quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={sending}
            onClick={() => void sendQuestion(prompt)}
            className="u-chip shrink-0 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>{prompt}</span>
          </button>
        ))}
      </section>

      <section aria-label="Conversation" className="min-h-[240px] space-y-3" aria-live="polite">
        {messages.length === 0 ? (
          <div className="u-card flex flex-col items-center gap-2 px-4 py-10 text-center">
            <MessageCircle className="h-7 w-7" style={{ color: 'var(--primary)' }} aria-hidden="true" />
            <p className="max-w-xs text-sm" style={{ color: 'var(--ink-muted)' }}>
              Tap a quick prompt above or ask about flavor trade-offs, kids’ options, or how to order politely in Japanese.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div
                    className="max-w-[85%] rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                    style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-ink)' }}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            }
            if (msg.role === 'error') {
              return (
                <div
                  key={msg.id}
                  role="alert"
                  className="rounded-xl border px-3.5 py-3 text-xs leading-relaxed"
                  style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                >
                  {msg.text}
                </div>
              );
            }
            return (
              <div key={msg.id} className="u-card-elevated space-y-2 px-3.5 py-3">
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {msg.model && <span>Model: {msg.model}</span>}
                  {msg.contextUsed && msg.contextUsed.length > 0 && (
                    <span>Used: {msg.contextUsed.join(', ')}</span>
                  )}
                </div>
              </div>
            );
          })
        )}
        {sending && (
          <div className="u-card px-3.5 py-3 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Thinking with compact context…
          </div>
        )}
      </section>

      <form onSubmit={handleSubmit} className="u-card sticky bottom-20 z-10 flex items-end gap-2 p-2.5 shadow-sm">
        <label htmlFor="ask-input" className="sr-only">
          Ask Umami
        </label>
        <textarea
          id="ask-input"
          rows={2}
          maxLength={600}
          className="u-input min-h-[48px] flex-1 resize-none"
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
          disabled={sending || !question.trim()}
          aria-label={t.ask.send}
          className="u-btn-primary h-12 shrink-0 px-4"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span>{t.ask.send}</span>
        </button>
      </form>
    </div>
  );
}
