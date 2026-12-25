import React, { useEffect, useState } from 'react';
import { Camera, Star } from 'lucide-react';
import type { Dish, FeedbackTagCode, MealRatingRecord, Restaurant } from '@shared/types/domain';
import { compressMenuImage } from '@/lib/imageCompression';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from './ModalDialog';

const ALL_TAGS: Array<{ group: string; codes: FeedbackTagCode[] }> = [
  { group: 'Highlights', codes: ['great_flavor', 'perfect_texture', 'would_order_again'] },
  {
    group: 'Taste & Texture',
    codes: ['too_fatty', 'too_oily', 'too_salty', 'too_sweet', 'too_spicy', 'too_fishy', 'too_bland', 'too_chewy'],
  },
  { group: 'Value & Service (isolated from taste)', codes: ['excellent_value', 'too_expensive', 'service_issue'] },
];

interface MealRatingModalProps {
  open: boolean;
  onClose: () => void;
  dish?: Dish | null;
  restaurant?: Restaurant | null;
  editingEntry?: MealRatingRecord | null;
}

export function MealRatingModal({ open, onClose, dish, restaurant, editingEntry }: MealRatingModalProps) {
  const {
    profiles,
    selectedProfileIds,
    t,
    submitMealCreate,
    submitMealUpdate,
    showToast,
  } = useApp();

  const inferCountry = (curr: string): string => {
    switch (curr.toUpperCase()) {
      case 'KRW': return 'KR';
      case 'JPY': return 'JP';
      case 'VND': return 'VN';
      case 'THB': return 'TH';
      case 'USD': return 'US';
      default: return '';
    }
  };

  const inferCuisine = (curr: string, text: string): string => {
    if (restaurant?.primaryCuisine) return restaurant.primaryCuisine;
    if (dish?.normalizedAttributes?.cuisine && dish.normalizedAttributes.cuisine !== 'other') {
      return dish.normalizedAttributes.cuisine;
    }
    if (/[\uac00-\ud7af]/.test(text) || curr.toUpperCase() === 'KRW') return 'korean';
    if (/[\u3040-\u30ff]/.test(text) || curr.toUpperCase() === 'JPY') return 'japanese';
    if (curr.toUpperCase() === 'VND') return 'vietnamese';
    if (curr.toUpperCase() === 'THB') return 'thai';
    return 'other';
  };

  const [profileId, setProfileId] = useState(selectedProfileIds[0] ?? profiles[0]?.id ?? '');
  const [dishName, setDishName] = useState('');
  const [nativeDishName, setNativeDishName] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [rating, setRating] = useState(4);
  const [wouldOrderAgain, setWouldOrderAgain] = useState(true);
  const [serviceOnlyIssue, setServiceOnlyIssue] = useState(false);
  const [tags, setTags] = useState<FeedbackTagCode[]>([]);
  const [notes, setNotes] = useState('');
  const [photoBase64, setPhotoBase64] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPhotoBase64(undefined);
    if (editingEntry) {
      setProfileId(editingEntry.profileId);
      setDishName(editingEntry.dishName);
      setNativeDishName(editingEntry.nativeDishName ?? '');
      setRestaurantName(editingEntry.restaurantName ?? '');
      setCity(editingEntry.city ?? '');
      setCountryCode(editingEntry.countryCode ?? '');
      setPrice(editingEntry.price === null ? '' : String(editingEntry.price));
      setCurrency(editingEntry.currency);
      setRating(editingEntry.rating);
      setWouldOrderAgain(editingEntry.wouldOrderAgain);
      setServiceOnlyIssue(editingEntry.serviceOnlyIssue);
      setTags(editingEntry.tags);
      setNotes(editingEntry.notes ?? '');
    } else if (dish) {
      setProfileId(selectedProfileIds[0] ?? profiles[0]?.id ?? '');
      setDishName(dish.translatedName);
      setNativeDishName(dish.originalName);
      setRestaurantName(restaurant?.name ?? '');
      setCity(restaurant?.city ?? '');
      setCountryCode(restaurant?.countryCode ?? inferCountry(dish.currency));
      setPrice(dish.price === null ? '' : String(dish.price));
      setCurrency(dish.currency);
      setRating(4);
      setWouldOrderAgain(false);
      setServiceOnlyIssue(false);
      setTags([]);
      setNotes('');
    } else {
      setProfileId(selectedProfileIds[0] ?? profiles[0]?.id ?? '');
      setDishName('');
      setNativeDishName('');
      setRestaurantName(restaurant?.name ?? '');
      setCity(restaurant?.city ?? '');
      setCountryCode(restaurant?.countryCode ?? '');
      setPrice('');
      setCurrency('USD');
      setRating(4);
      setWouldOrderAgain(false);
      setServiceOnlyIssue(false);
      setTags([]);
      setNotes('');
    }
  }, [open, dish, restaurant, editingEntry, profiles, selectedProfileIds]);

  const toggleTag = (code: FeedbackTagCode) => {
    setTags((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  };

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressMenuImage(file, 'standard');
      setPhotoBase64(compressed.dataUrlOrBase64);
    } catch {
      showToast('Could not process meal photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editingEntry) {
        await submitMealUpdate(editingEntry.id, {
          expectedRevision: editingEntry.serverRevision,
          rating,
          wouldOrderAgain,
          serviceOnlyIssue,
          tags,
          notes: notes.trim() || null,
        });
        showToast('Meal rating updated & taste memory recalculated.');
      } else {
        const resolvedCountry = countryCode.trim().toUpperCase() || restaurant?.countryCode || inferCountry(currency) || null;
        const resolvedCuisine = inferCuisine(currency, `${dishName} ${nativeDishName}`);
        const res = await submitMealCreate({
          profileId,
          restaurantId: restaurant?.id ?? null,
          dishId: dish?.id ?? null,
          canonicalDishKey: dish?.canonicalDishKey ?? null,
          dishName: dishName.trim(),
          nativeDishName: nativeDishName.trim() || null,
          restaurantName: restaurantName.trim() || null,
          cuisine: resolvedCuisine,
          city: city.trim() || null,
          countryCode: resolvedCountry,
          price: price.trim() === '' ? null : Number(price),
          currency,
          notes: notes.trim() || null,
          photoBase64,
          photoMimeType: photoBase64 ? 'image/jpeg' : undefined,
          rating,
          wouldOrderAgain,
          serviceOnlyIssue,
          tags,
        });
        if (!res.offline) {
          showToast('Saved! Taste memory updated deterministically (0 AI calls).');
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save rating.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingEntry ? 'Edit Meal Rating' : 'Rate This Meal'}
      subtitle="Zero AI calls — updates your bounded v3.0 taste memory immediately."
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="u-btn-secondary">
            {t.common.cancel}
          </button>
          <button type="submit" form="meal-rating-form" disabled={saving} className="u-btn-primary">
            {saving ? 'Saving…' : editingEntry ? 'Update Rating' : 'Save Rating'}
          </button>
        </div>
      }
    >
      <form id="meal-rating-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border px-3 py-2 text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--danger-bg)', color: 'var(--danger)' }}
          >
            {error}
          </div>
        )}

        {!editingEntry && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="rate-dish-name" className="block text-xs font-semibold">
                Dish name <span aria-hidden="true">*</span>
              </label>
              <input
                id="rate-dish-name"
                type="text"
                required
                className="u-input"
                value={dishName}
                onChange={(e) => setDishName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rate-profile" className="block text-xs font-semibold">
                Profile
              </label>
              <select
                id="rate-profile"
                className="u-input"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold">Rating (1–5)</legend>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                aria-label={`${n} star${n > 1 ? 's' : ''}`}
                aria-pressed={rating === n}
                className="flex h-11 w-11 items-center justify-center rounded-lg border transition-colors"
                style={{
                  borderColor: n <= rating ? 'var(--accent)' : 'var(--border-strong)',
                  backgroundColor: n <= rating ? 'var(--accent-soft)' : 'var(--elevated)',
                  color: n <= rating ? 'var(--accent)' : 'var(--ink-muted)',
                }}
              >
                <Star className="h-5 w-5" fill={n <= rating ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
            ))}
            <span className="ml-2 text-sm font-semibold tabular-nums">{rating} / 5</span>
          </div>
        </fieldset>

        <div className="flex flex-col gap-2.5">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              checked={wouldOrderAgain}
              onChange={(e) => setWouldOrderAgain(e.target.checked)}
              className="h-5 w-5"
            />
            <span>Would order again</span>
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              checked={serviceOnlyIssue}
              onChange={(e) => setServiceOnlyIssue(e.target.checked)}
              className="h-5 w-5"
            />
            <span>Service-only complaint (do not adjust food taste)</span>
          </label>
        </div>

        <div className="space-y-2.5">
          {ALL_TAGS.map((g) => (
            <fieldset key={g.group} className="space-y-1.5">
              <legend className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                {g.group}
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {g.codes.map((code) => {
                  const active = tags.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleTag(code)}
                      className="u-chip px-2.5 py-1 text-xs"
                      data-active={active}
                    >
                      {t.tags[code]}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>

        {!editingEntry && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="rate-rest" className="block text-xs font-semibold">
                Restaurant
              </label>
              <input
                id="rate-rest"
                type="text"
                className="u-input"
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rate-city" className="block text-xs font-semibold">
                City
              </label>
              <input
                id="rate-city"
                type="text"
                className="u-input"
                placeholder="e.g. Seoul, San Jose, Tokyo"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="rate-country" className="block text-xs font-semibold">
                Country code
              </label>
              <input
                id="rate-country"
                type="text"
                maxLength={2}
                className="u-input uppercase"
                placeholder="e.g. KR, US, JP"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
              />
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="rate-notes" className="block text-xs font-semibold">
            Personal notes
          </label>
          <textarea
            id="rate-notes"
            rows={2}
            className="u-input"
            placeholder="Broth was rich, would ask for less oil next time…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {!editingEntry && (
          <div className="flex items-center gap-3">
            <label className="u-btn-secondary cursor-pointer">
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>{photoBase64 ? 'Change Photo' : 'Add Meal Photo'}</span>
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handlePhoto} />
            </label>
            {photoBase64 && (
              <img src={photoBase64} alt="Meal preview" className="h-11 w-11 rounded-lg object-cover border" />
            )}
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
