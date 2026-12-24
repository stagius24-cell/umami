import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';

export function AuthScreen() {
  const { setUser, refreshAll, t } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `${mode === 'login' ? t.auth.signIn : t.auth.createAccount} — ${t.brand}`;
  }, [mode, t.auth.createAccount, t.auth.signIn, t.brand]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await api.auth.register({ email: email.trim(), password, displayName: displayName.trim() })
          : await api.auth.login({ email: email.trim(), password });
      setUser(res.user);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      className="flex min-h-dvh items-center justify-center px-4 py-8"
      style={{ backgroundColor: 'var(--canvas)', color: 'var(--ink)' }}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div
            className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl font-serif-display text-3xl font-bold"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-ink)' }}
            aria-hidden="true"
          >
            旨
          </div>
          <h1 className="font-serif-display text-3xl font-semibold">{t.brand}</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
            {t.auth.subtitle}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="u-card-elevated space-y-4 p-5" aria-labelledby="auth-heading">
          <h2 id="auth-heading" className="font-serif-display text-xl font-semibold">
            {mode === 'login' ? t.auth.signIn : t.auth.createAccount}
          </h2>

          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="rounded-lg border px-3 py-2.5 text-sm"
              style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-sm font-medium">
                {t.auth.displayName} <span aria-hidden="true">*</span>
              </label>
              <input
                id="auth-name"
                name="displayName"
                type="text"
                required
                maxLength={60}
                autoComplete="name"
                enterKeyHint="next"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="u-input"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-sm font-medium">
              {t.auth.email} <span aria-hidden="true">*</span>
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="u-input"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-sm font-medium">
              {t.auth.password} <span aria-hidden="true">*</span>
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              aria-describedby={mode === 'register' ? 'auth-pw-hint' : undefined}
              enterKeyHint="done"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="u-input"
            />
            {mode === 'register' && (
              <p id="auth-pw-hint" className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                {t.auth.passwordHint}
              </p>
            )}
          </div>

          <button type="submit" disabled={submitting} className="u-btn-primary w-full">
            {submitting ? t.auth.submitting : mode === 'login' ? t.auth.signIn : t.auth.createAccount}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            className="u-btn-secondary w-full"
          >
            {mode === 'login' ? t.auth.switchToRegister : t.auth.switchToLogin}
          </button>
        </form>

        <p className="flex items-start justify-center gap-1.5 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.auth.privacyNote}</span>
        </p>
      </div>
    </main>
  );
}
