import type { Product, StockStatus } from '../types';

export const STOCK_STATUSES: StockStatus[] = ['in_stock', 'on_order', 'out_of_stock'];

export const STOCK_LABELS: Record<StockStatus, string> = {
  in_stock: 'В наличии',
  on_order: 'Под заказ',
  out_of_stock: 'Нет в наличии',
};

export const STOCK_OPTIONS = STOCK_STATUSES.map((value) => ({
  value,
  label: STOCK_LABELS[value],
}));

export function normalizeStockStatus(value: unknown): StockStatus | null {
  return STOCK_STATUSES.includes(value as StockStatus) ? (value as StockStatus) : null;
}

export function productStockStatus(product: Pick<Product, 'stockStatus' | 'inStock'>): StockStatus {
  const explicitStatus = normalizeStockStatus(product.stockStatus);
  if (explicitStatus) return explicitStatus;

  // Keep compatibility with legacy responses that omitted the status, but fail
  // closed for unknown non-empty values and non-boolean availability flags.
  if (typeof product.stockStatus === 'string' && product.stockStatus.trim()) {
    return 'out_of_stock';
  }
  return product.inStock === true ? 'in_stock' : 'out_of_stock';
}

export function isOrderableStockStatus(status: StockStatus): boolean {
  return status !== 'out_of_stock';
}
