import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import { getNewestIds } from '../lib/format';
import type { Category, Product, ShippingConfig, StorefrontResponse } from '../types';

interface StoreContextValue {
  products: Product[];
  categories: Category[];
  shipping: ShippingConfig;
  newestIds: Set<number>;
  loading: boolean;
  error: string | null;
  refreshStore: (options?: { silent?: boolean }) => Promise<boolean>;
}

const DEFAULT_SHIPPING: ShippingConfig = { freeFrom: 100, cost: 10 };

const StoreContext = createContext<StoreContextValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [shipping, setShipping] = useState<ShippingConfig>(DEFAULT_SHIPPING);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent: boolean): Promise<boolean> => {
    if (!silent) setLoading(true);
    try {
      const data = await api<StorefrontResponse>('/api/storefront');
      setProducts(data.products);
      setCategories(data.categories);
      setShipping(data.shipping);
      setError(null);
      return true;
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить каталог.');
      }
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const refreshStore = useCallback(
    (options?: { silent?: boolean }) => load(options?.silent ?? true),
    [load],
  );

  const newestIds = useMemo(() => getNewestIds(products, 4), [products]);

  const value = useMemo<StoreContextValue>(
    () => ({
      products,
      categories,
      shipping,
      newestIds,
      loading,
      error,
      refreshStore,
    }),
    [products, categories, shipping, newestIds, loading, error, refreshStore],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
