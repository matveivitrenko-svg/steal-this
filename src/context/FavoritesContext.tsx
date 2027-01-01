import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'steal_this_favorites_v1';

interface FavoritesContextValue {
  productIds: number[];
  has: (productId: number) => boolean;
  toggle: (productId: number) => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

function readFavorites(): number[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter((id): id is number => Number.isSafeInteger(id) && id > 0))]
      : [];
  } catch {
    return [];
  }
}

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [productIds, setProductIds] = useState<number[]>(readFavorites);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(productIds));
    } catch {
      // Favorites remain available in memory when browser storage is disabled.
    }
  }, [productIds]);

  const has = useCallback((productId: number) => productIds.includes(productId), [productIds]);
  const toggle = useCallback((productId: number) => {
    setProductIds((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    );
  }, []);

  const value = useMemo(() => ({ productIds, has, toggle }), [productIds, has, toggle]);
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const context = useContext(FavoritesContext);
  if (!context) throw new Error('useFavorites must be used within FavoritesProvider');
  return context;
}
