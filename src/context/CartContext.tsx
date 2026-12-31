import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { CartItem, Product } from '../types';

const STORAGE_KEY = 'steal_this_cart_v2';
export const MAX_ITEM_QUANTITY = 20;

interface CartContextValue {
  items: CartItem[];
  count: number;
  subtotal: number;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  addItem: (
    product: Product,
    size: string | null,
    color?: string | null,
    quantity?: number,
    imageId?: number | null,
  ) => void;
  updateQuantity: (key: string, quantity: number) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function readStoredCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CartItem => {
      if (!item || typeof item !== 'object') return false;
      const value = item as Record<string, unknown>;
      return (
        typeof value.key === 'string' &&
        typeof value.productId === 'number' &&
        typeof value.slug === 'string' &&
        typeof value.name === 'string' &&
        typeof value.price === 'number' &&
        typeof value.image === 'string' &&
        (value.imageId === undefined || value.imageId === null || typeof value.imageId === 'number') &&
        (value.size === null || typeof value.size === 'string') &&
        (value.color === null || typeof value.color === 'string') &&
        typeof value.quantity === 'number' &&
        value.quantity >= 1
      );
    });
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(readStoredCart);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // localStorage can be unavailable in private mode — the cart still works in memory
    }
  }, [items]);

  const openCart = useCallback(() => setIsOpen(true), []);
  const closeCart = useCallback(() => setIsOpen(false), []);

  const addItem = useCallback(
    (
      product: Product,
      size: string | null,
      color: string | null = null,
      quantity = 1,
      selectedImageId?: number | null,
    ) => {
      const hasColorAssignments = product.images.some((image) => image.color);
      const requiresColorImage = product.colors.length > 1 || hasColorAssignments;
      const requestedImage = product.images.find((image) => image.id === selectedImageId);
      const requestedImageMatchesColor =
        requestedImage &&
        (!color
          ? !requestedImage.color
          : requiresColorImage
            ? requestedImage.color === color
            : !requestedImage.color || requestedImage.color === color);
      const selectedImage =
        (requestedImageMatchesColor ? requestedImage : undefined) ??
        (color ? product.images.find((image) => image.color === color) : undefined) ??
        (!requiresColorImage ? product.images.find((image) => image.isMain) ?? product.images[0] : undefined);
      if (color && requiresColorImage && !selectedImage) return;
      const imageId = selectedImage?.id ?? null;
      const key = `${product.id}:${size ?? ''}:${color ?? ''}:${imageId ?? ''}`;
      setItems((prev) => {
        const existing = prev.find((item) => item.key === key);
        if (existing) {
          return prev.map((item) =>
            item.key === key
              ? { ...item, quantity: Math.min(MAX_ITEM_QUANTITY, item.quantity + quantity) }
              : item,
          );
        }
        return [
          ...prev,
          {
            key,
            productId: product.id,
            slug: product.slug,
            name: product.name,
            price: product.price,
            image: selectedImage?.cardUrl ?? product.mainImage,
            imageId,
            size,
            color,
            quantity: Math.min(MAX_ITEM_QUANTITY, Math.max(1, quantity)),
          },
        ];
      });
    },
    [],
  );

  const updateQuantity = useCallback((key: string, quantity: number) => {
    setItems((prev) => {
      if (quantity <= 0) return prev.filter((item) => item.key !== key);
      return prev.map((item) =>
        item.key === key
          ? { ...item, quantity: Math.min(MAX_ITEM_QUANTITY, Math.max(1, Math.floor(quantity))) }
          : item,
      );
    });
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const count = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);
  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      count,
      subtotal,
      isOpen,
      openCart,
      closeCart,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [items, count, subtotal, isOpen, openCart, closeCart, addItem, updateQuantity, removeItem, clearCart],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
