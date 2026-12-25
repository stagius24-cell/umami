import { useEffect, useState, type FormEvent } from 'react';
import {
  CalendarCheck,
  Clock,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { Reservation, ResearchBundle, Restaurant } from '@shared/types/domain';
import { buildDirectionLinks } from '@shared/data/mapLinks';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from '@/components/ModalDialog';
import { MapProviderIcon } from '@/components/MapProviderIcon';
import { SourceCitations } from '@/components/SourceCitations';

function defaultDateTimeLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatReservationTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ReservationsPage() {
  const {
    profiles,
    selectedProfileIds,
    settings,
    providers,
    refreshRestaurants,
    showToast,
  } = useApp();

  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [researchingId, setResearchingId] = useState<string | null>(null);
  const [researchByResId, setResearchByResId] = useState<Record<string, ResearchBundle>>({});
  const [researchErrorByResId, setResearchErrorByResId] = useState<Record<string, string>>({});

  // Form state
  const [restaurantName, setRestaurantName] = useState('');
  const [nativeName, setNativeName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('JP');
  const [reservationAt, setReservationAt] = useState(defaultDateTimeLocal());
  const [partySize, setPartySize] = useState(2);
  const [confirmationCode, setConfirmationCode] = useState('');
  const [notes, setNotes] = useState('');

  const selectedProfiles = profiles.filter((p) => selectedProfileIds.includes(p.id));

  const loadReservations = async () => {
    setLoading(true);
    try {
      const res = await api.reservations.list();
      setReservations(res.reservations);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load reservations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReservations();
  }, []);

  const resetForm = () => {
    setRestaurantName('');
    setNativeName('');
    setAddress('');
    setCity('');
    setCountryCode('JP');
    setReservationAt(defaultDateTimeLocal());
    setPartySize(2);
    setConfirmationCode('');
    setNotes('');
  };

  const runResearchForReservation = async (res: Reservation, linkedRestaurant?: Restaurant | null) => {
    const restId = linkedRestaurant?.id ?? res.restaurantId;
    if (!restId) {
      setResearchErrorByResId((prev) => ({
        ...prev,
        [res.id]: 'No linked restaurant record found for research.',
      }));
      return;
    }

    if (!settings.enableRestaurantResearch) {
      setResearchErrorByResId((prev) => ({
        ...prev,
        [res.id]: 'Restaurant research is disabled in Preferences & Privacy.',
      }));
      return;
    }

    if (providers && !providers.geminiConfigured) {
      setResearchErrorByResId((prev) => ({
        ...prev,
        [res.id]: 'Gemini API is not configured for live research yet.',
      }));
      return;
    }

    setResearchingId(res.id);
    setResearchErrorByResId((prev) => {
      const next = { ...prev };
      delete next[res.id];
      return next;
    });

    try {
      const result = await api.restaurants.research(restId, {
        targetLanguage: 'en',
      });
      setResearchByResId((prev) => ({ ...prev, [res.id]: result.research }));
      showToast(`Found dish picks for ${res.restaurantName}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Research failed.';
      setResearchErrorByResId((prev) => ({ ...prev, [res.id]: msg }));
    } finally {
      setResearchingId(null);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!restaurantName.trim()) {
      showToast('Please enter a restaurant name.');
      return;
    }

    setSaving(true);
    try {
      const { reservation, restaurant } = await api.reservations.create({
        restaurantName: restaurantName.trim(),
        nativeName: nativeName.trim() || null,
        address: address.trim() || null,
        city: city.trim() || null,
        countryCode,
        reservationAt: new Date(reservationAt).toISOString(),
        partySize,
        confirmationCode: confirmationCode.trim() || null,
        notes: notes.trim() || null,
      });

      setReservations((prev) =>
        [...prev, reservation].sort((a, b) => a.reservationAt.localeCompare(b.reservationAt)),
      );
      await refreshRestaurants();
      setAddOpen(false);
      resetForm();
      showToast(`Saved reservation for ${reservation.restaurantName}.`);

      // Automatically research dishes for this reservation
      void runResearchForReservation(reservation, restaurant);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save reservation.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.reservations.remove(id);
      setReservations((prev) => prev.filter((r) => r.id !== id));
      showToast('Reservation removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete reservation.');
    }
  };

  const tasteSummary =
    selectedProfiles.length > 0
      ? selectedProfiles
          .flatMap((p) => [
            ...p.explicit.favoriteCuisines.slice(0, 2),
            ...p.explicit.preferredProteins.slice(0, 2),
          ])
          .filter(Boolean)
          .slice(0, 4)
          .join(', ')
      : '';

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h1 className="u-title">Reservations</h1>
          <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
            Save bookings and research dishes matched to your taste.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="u-btn-primary shrink-0 px-3 text-xs"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add</span>
        </button>
      </header>

      {loading ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
          Loading reservations…
        </p>
      ) : reservations.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-10 text-center">
          <CalendarCheck className="h-8 w-8 text-[var(--primary)]" aria-hidden="true" />
          <h2 className="u-display mt-3">No reservations yet</h2>
          <p className="mt-1 max-w-xs text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
            Add a restaurant booking with its name and address to save it and research signature dishes tailored to your taste profile.
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="u-btn-primary mt-4 px-4 text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add reservation</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {reservations.map((res) => {
            const research = researchByResId[res.id];
            const resErr = researchErrorByResId[res.id];
            const isResearching = researchingId === res.id;
            const links = buildDirectionLinks({
              name: res.restaurantName,
              nativeName: res.nativeName,
              formattedAddress: res.address,
              city: res.city,
              countryCode: res.countryCode,
            });

            return (
              <article
                key={res.id}
                className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold leading-snug">{res.restaurantName}</h2>
                    {res.nativeName && (
                      <p className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                        {res.nativeName}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                        {formatReservationTime(res.reservationAt)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                        {res.partySize}
                      </span>
                    </div>
                    {(res.address || res.city) && (
                      <p className="mt-1 flex items-start gap-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{[res.address, res.city, res.countryCode].filter(Boolean).join(' · ')}</span>
                      </p>
                    )}
                    {res.confirmationCode && (
                      <p className="mt-1 text-[11px] font-medium tabular-nums" style={{ color: 'var(--primary)' }}>
                        Confirmation: {res.confirmationCode}
                      </p>
                    )}
                    {res.notes && (() => {
                      const cleanedNotes = res.notes
                        .split(/\n/)
                        .map((line) => line.trim())
                        .filter((line) => line && line.toLowerCase() !== 'status: confirmed reservation')
                        .join('\n');
                      if (!cleanedNotes) return null;
                      return (
                        <p className="mt-1 whitespace-pre-line text-xs italic" style={{ color: 'var(--ink-muted)' }}>
                          {cleanedNotes}
                        </p>
                      );
                    })()}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDelete(res.id)}
                    aria-label={`Delete reservation for ${res.restaurantName}`}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
                  <button
                    type="button"
                    disabled={isResearching}
                    onClick={() => void runResearchForReservation(res)}
                    className="u-btn-primary min-h-11 shrink-0 px-3 text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isResearching
                        ? 'Researching…'
                        : research
                          ? 'Refresh picks'
                          : 'Research dishes'}
                    </span>
                  </button>
                  {links.map((link) => (
                    <a
                      key={link.provider}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={link.label}
                      title={link.label}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--canvas)] transition-colors hover:bg-[var(--sage)]"
                    >
                      <MapProviderIcon provider={link.provider} className="h-5 w-5" />
                    </a>
                  ))}
                </div>

                {resErr && (
                  <p
                    className="rounded-lg border px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                  >
                    {resErr}
                  </p>
                )}

                {research && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--primary)]">
                        Recommended dishes {tasteSummary ? `for ${tasteSummary}` : ''}
                      </span>
                      <span className="rounded-full bg-[var(--sage)] px-2 py-0.5 text-[11px] font-medium capitalize text-[var(--primary)]">
                        {research.researchConfidence} confidence
                      </span>
                    </div>

                    {research.signatureDishes.length > 0 && (
                      <div>
                        <p className="font-semibold">Signature dishes</p>
                        <ul className="mt-1 space-y-1" style={{ color: 'var(--ink-muted)' }}>
                          {research.signatureDishes.slice(0, 5).map((d, i) => (
                            <li key={i}>• {d}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {research.recommendedDishes.length > 0 && (
                      <div>
                        <p className="font-semibold">Frequently recommended</p>
                        <ul className="mt-1 space-y-1" style={{ color: 'var(--ink-muted)' }}>
                          {research.recommendedDishes.slice(0, 5).map((d, i) => (
                            <li key={i}>• {d}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {research.valueObservations && (
                      <div>
                        <p className="font-semibold">Good to know</p>
                        <p className="mt-1" style={{ color: 'var(--ink-muted)' }}>
                          {research.valueObservations}
                        </p>
                      </div>
                    )}

                    {research.sources.length > 0 && (
                      <div className="pt-1">
                        <SourceCitations research={research} />
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ModalDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add reservation"
        subtitle="Saved to D1 and researched for dishes matching your taste"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="res-name" className="block font-medium">
              Restaurant name *
            </label>
            <input
              id="res-name"
              required
              className="u-input text-sm"
              placeholder="e.g., Sukiyabashi Jiro"
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="res-native" className="block font-medium">
              Native name (optional)
            </label>
            <input
              id="res-native"
              className="u-input text-sm"
              placeholder="e.g., すきやばし次郎"
              value={nativeName}
              onChange={(e) => setNativeName(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="res-address" className="block font-medium">
              Address
            </label>
            <input
              id="res-address"
              className="u-input text-sm"
              placeholder="Street, district, or landmark"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="res-city" className="block font-medium">
                City
              </label>
              <input
                id="res-city"
                className="u-input text-sm"
                placeholder="Tokyo"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="res-country" className="block font-medium">
                Country
              </label>
              <select
                id="res-country"
                className="u-input text-sm"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
              >
                <option value="JP">Japan (JP)</option>
                <option value="KR">South Korea (KR)</option>
                <option value="US">United States (US)</option>
                <option value="VN">Vietnam (VN)</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_90px] gap-2">
            <div className="space-y-1">
              <label htmlFor="res-datetime" className="block font-medium">
                Date & time *
              </label>
              <input
                id="res-datetime"
                type="datetime-local"
                required
                className="u-input text-sm"
                value={reservationAt}
                onChange={(e) => setReservationAt(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="res-party" className="block font-medium">
                Guests
              </label>
              <input
                id="res-party"
                type="number"
                min={1}
                max={50}
                className="u-input text-sm tabular-nums"
                value={partySize}
                onChange={(e) => setPartySize(Number(e.target.value) || 2)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="res-conf" className="block font-medium">
              Confirmation code (optional)
            </label>
            <input
              id="res-conf"
              className="u-input text-sm"
              placeholder="e.g., ABC-1234"
              value={confirmationCode}
              onChange={(e) => setConfirmationCode(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="res-notes" className="block font-medium">
              Notes (optional)
            </label>
            <textarea
              id="res-notes"
              rows={2}
              className="u-input text-sm"
              placeholder="Seating request, dietary note, etc."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="u-btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="u-btn-primary text-xs">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save & Research'}</span>
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
