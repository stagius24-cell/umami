import { useEffect, useRef, useState } from 'react';
import type { Dish, DishPhoto } from '@shared/types/domain';
import { ApiError, apiRequest } from './api';

type Target = Pick<Dish, 'id' | 'originalName' | 'translatedName'>;
const keyFor = ({ id, originalName, translatedName }: Target) =>
  JSON.stringify([id, originalName, translatedName]);

async function lookup(dish: Target, signal: AbortSignal) {
  try {
    const path = `/api/menus/dishes/${encodeURIComponent(dish.id)}/photo`;
    return (await apiRequest<{ photo: DishPhoto | null }>(path, { signal })).photo;
  } catch (err) {
    // Never bypass disabled research, rate limits, ownership or provider rejections.
    if (!(err instanceof ApiError) || err.code !== 'photo_transport_error' || signal.aborted) return null;
    const { findExample } = await import('@shared/commonsPhotos');
    return findExample(dish.originalName, dish.translatedName, signal);
  }
}

// Deduplicate repeated rankings, but invalidate a corrected dish name.
export function useDishPhotos(dishes: Target[], menuId?: string) {
  const [results, setResults] = useState(new Map<string, DishPhoto>());
  const [failed, setFailed] = useState(new Set<string>());
  const requested = useRef(new Set<string>());
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    requested.current.clear();
    setResults(new Map());
    setFailed(new Set());
    const next = new AbortController();
    controller.current = next;
    return () => next.abort();
  }, [menuId]);

  useEffect(() => {
    const signal = controller.current?.signal;
    if (!menuId || !signal) return;
    for (const dish of dishes) {
      const key = keyFor(dish);
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      void lookup(dish, signal).then(photo => {
        if (photo && !signal.aborted) setResults(prev => new Map(prev).set(key, photo));
      }).catch(() => { /* Keep the bundled fallback if Commons is unreachable. */ });
    }
  }, [dishes, menuId]);
  return {
    get: (dish: Target) => results.get(keyFor(dish)),
    failed,
    onFailure: (src: string) => setFailed(prev => new Set(prev).add(src)),
  };
}
