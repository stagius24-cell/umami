import { useEffect, useState } from 'react';
import { AlertTriangle, Minus, Plus } from 'lucide-react';
import type { Dish, ProfileWithPreferences } from '@shared/types/domain';
import {
  buildWaiterPhrases,
  resolveWaiterLanguage,
  translateRestrictionForWaiter,
} from '@shared/data/orderingPhrases';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from './ModalDialog';

const LANG_OPTIONS = [
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'en', label: 'English' },
] as const;

interface WaiterCardModalProps {
  open: boolean;
  onClose: () => void;
  dish: Dish | null;
  menuLanguage: string | null;
  countryCode?: string | null;
  selectedProfiles: ProfileWithPreferences[];
}

export function WaiterCardModal({
  open,
  onClose,
  dish,
  menuLanguage,
  countryCode,
  selectedProfiles,
}: WaiterCardModalProps) {
  const { t } = useApp();
  const [qty, setQty] = useState(1);
  const resolvedDefault = resolveWaiterLanguage({
    menuLanguage,
    dishOriginalName: dish?.originalName,
    countryCode,
  });
  const [selectedLang, setSelectedLang] = useState(resolvedDefault);

  useEffect(() => {
    setSelectedLang(
      resolveWaiterLanguage({
        menuLanguage,
        dishOriginalName: dish?.originalName,
        countryCode,
      }),
    );
    setQty(1);
  }, [dish?.id, dish?.originalName, menuLanguage, countryCode]);

  if (!dish) return null;

  const phrases = buildWaiterPhrases(selectedLang);

  const restrictions = [
    ...new Set(
      selectedProfiles.flatMap((p) => [
        ...p.explicit.allergies,
        ...p.explicit.strictlyAvoided,
      ]),
    ),
  ];
  const translatedRestrictions = restrictions.map((r) => translateRestrictionForWaiter(r, selectedLang));

  const availableLangs = LANG_OPTIONS.filter(
    (opt) => opt.code === 'en' || opt.code === resolvedDefault,
  );

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t.modals.waiterTitle}
      subtitle={`${t.modals.waiterSubtitleLead} ${phrases.languageName} ${t.modals.waiterSubtitleTail}`}
    >
      <div className="space-y-3">
        {availableLangs.length > 1 && (
          <div className="u-no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Ordering card language">
            {availableLangs.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setSelectedLang(opt.code)}
                className="u-chip px-3 text-xs"
                data-active={selectedLang === opt.code}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="u-waiter-sheet space-y-5 rounded-xl p-5">
          <p className="text-base font-medium leading-relaxed">{phrases.greeting}</p>

          <div className="border-y border-neutral-300 py-4 text-center">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600">
              {phrases.orderLead}
            </p>
            <p
              className="font-serif-display font-bold leading-snug"
              style={{ fontSize: 'clamp(1.75rem, 5vw, 2.4rem)' }}
            >
              {dish.originalName}
            </p>
            <p className="mt-2 text-sm text-neutral-700">{dish.translatedName}</p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg bg-neutral-100 p-3">
            <span className="text-lg font-bold">{phrases.quantityLabel(qty)}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label={t.modals.decreaseQty}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-neutral-400 bg-white text-neutral-900"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-6 text-center text-lg font-bold tabular-nums">{qty}</span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(5, q + 1))}
                aria-label={t.modals.increaseQty}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-neutral-400 bg-white text-neutral-900"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {translatedRestrictions.length > 0 && (
            <div className="u-waiter-allergy space-y-2 rounded-lg p-3.5">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{phrases.noAllergenLine(translatedRestrictions)}</span>
              </div>
              <p className="text-sm font-medium">{phrases.confirmBrothLine}</p>
            </div>
          )}

          <p className="pt-1 text-center text-lg font-semibold">{phrases.thankYou}</p>
        </div>
      </div>
    </ModalDialog>
  );
}
