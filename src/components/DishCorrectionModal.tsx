import React, { useEffect, useState } from 'react';
import type { Dish } from '@shared/types/domain';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { ModalDialog } from './ModalDialog';

interface DishCorrectionModalProps {
  open: boolean;
  onClose: () => void;
  dish: Dish | null;
  onSaved: (updated: Dish) => void;
  identifyLabel?: string;
  onIdentify?: () => void;
}

const joinArr = (a: string[]) => a.join(', ');
const splitArr = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function DishCorrectionModal({
  open,
  onClose,
  dish,
  onSaved,
  identifyLabel,
  onIdentify,
}: DishCorrectionModalProps) {
  const { t, showToast } = useApp();
  const [originalName, setOriginalName] = useState('');
  const [translatedName, setTranslatedName] = useState('');
  const [price, setPrice] = useState('');
  const [menuCategory, setMenuCategory] = useState('');
  const [portionInfo, setPortionInfo] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [inferred, setInferred] = useState('');
  const [allergens, setAllergens] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && dish) {
      setOriginalName(dish.originalName);
      setTranslatedName(dish.translatedName);
      setPrice(dish.price === null ? '' : String(dish.price));
      setMenuCategory(dish.menuCategory ?? '');
      setPortionInfo(dish.portionInfo ?? '');
      setConfirmed(joinArr(dish.confirmedIngredients));
      setInferred(joinArr(dish.inferredIngredients));
      setAllergens(joinArr(dish.possibleAllergens));
    }
  }, [open, dish]);

  if (!dish) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { dish: updated } = await api.menus.updateDish(dish.id, {
        originalName: originalName.trim(),
        translatedName: translatedName.trim(),
        price: price.trim() === '' ? null : Number(price),
        menuCategory: menuCategory.trim() || null,
        portionInfo: portionInfo.trim() || null,
        confirmedIngredients: splitArr(confirmed),
        inferredIngredients: splitArr(inferred),
        possibleAllergens: splitArr(allergens),
      });
      showToast('Dish updated & ranking refreshed.');
      onSaved(updated);
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update dish.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={t.modals.dishEditTitle}
      subtitle={t.modals.dishEditSubtitle}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="u-btn-secondary">
            {t.common.cancel}
          </button>
          <button type="submit" form="dish-edit-form" disabled={saving} className="u-btn-primary">
            {saving ? t.modals.saving : t.modals.saveCorrection}
          </button>
        </div>
      }
    >
      <form id="dish-edit-form" onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="edit-orig" className="block text-xs font-semibold">
            {t.modals.originalName}
          </label>
          <input
            id="edit-orig"
            type="text"
            required
            className="u-input"
            value={originalName}
            onChange={(e) => setOriginalName(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-trans" className="block text-xs font-semibold">
            {t.modals.translatedName}
          </label>
          <input
            id="edit-trans"
            type="text"
            required
            className="u-input"
            value={translatedName}
            onChange={(e) => setTranslatedName(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="edit-price" className="block text-xs font-semibold">
              Price ({dish.currency}, blank if unknown)
            </label>
            <input
              id="edit-price"
              type="number"
              min={0}
              step="any"
              className="u-input tabular-nums"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-cat" className="block text-xs font-semibold">
              Category
            </label>
            <input
              id="edit-cat"
              type="text"
              className="u-input"
              value={menuCategory}
              onChange={(e) => setMenuCategory(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-portion" className="block text-xs font-semibold">
            Portion info
          </label>
          <input
            id="edit-portion"
            type="text"
            className="u-input"
            value={portionInfo}
            onChange={(e) => setPortionInfo(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-conf" className="block text-xs font-semibold">
            Confirmed ingredients (printed on menu)
          </label>
          <input
            id="edit-conf"
            type="text"
            className="u-input"
            value={confirmed}
            onChange={(e) => setConfirmed(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-inf" className="block text-xs font-semibold">
            Inferred ingredients (verify with staff)
          </label>
          <input
            id="edit-inf"
            type="text"
            className="u-input"
            value={inferred}
            onChange={(e) => setInferred(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="edit-alg" className="block text-xs font-semibold">
            Possible allergens
          </label>
          <input
            id="edit-alg"
            type="text"
            className="u-input"
            placeholder="shellfish, fish, soy, wheat_gluten"
            value={allergens}
            onChange={(e) => setAllergens(e.target.value)}
          />
        </div>
        {identifyLabel && onIdentify && (
          <div className="border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onIdentify();
              }}
              className="u-btn-secondary w-full justify-center text-xs"
            >
              {identifyLabel}
            </button>
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
