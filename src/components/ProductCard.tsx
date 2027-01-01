import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Heart, ShoppingBag, Truck } from 'lucide-react';
import type { Product } from '../types';
import { useCurrency } from '../context/CurrencyContext';
import { useCart } from '../context/CartContext';
import { colorSwatch } from '../lib/colors';
import { cx } from '../lib/format';
import { useToast } from '../context/ToastContext';
import { useFavorites } from '../context/FavoritesContext';
import {
  isOrderableStockStatus,
  productStockStatus,
  STOCK_LABELS,
} from '../lib/stock';

interface ProductCardProps {
  product: Product;
  isNew?: boolean;
  index?: number;
  prioritizeImage?: boolean;
}

export function ProductCard({
  product,
  isNew = false,
  index = 0,
  prioritizeImage = false,
}: ProductCardProps) {
  const location = useLocation();
  const { formatPrice } = useCurrency();
  const { addItem, openCart } = useCart();
  const { showToast } = useToast();
  const { has, toggle } = useFavorites();
  const stockStatus = productStockStatus(product);
  const orderable = isOrderableStockStatus(stockStatus);
  const [selectedSize, setSelectedSize] = useState(product.sizes.length === 1 ? product.sizes[0] : '');
  const [selectedColor, setSelectedColor] = useState(product.colors.length === 1 ? product.colors[0] : '');
  const needsVariants = product.sizes.length > 1 || product.colors.length > 1;
  const requiredOptions = [
    product.sizes.length > 1 ? 'размер' : null,
    product.colors.length > 1 ? 'цвет' : null,
  ].filter(Boolean);
  const productLocation = { backgroundLocation: location };

  useEffect(() => {
    setSelectedSize(product.sizes.length === 1 ? product.sizes[0] : '');
    setSelectedColor(product.colors.length === 1 ? product.colors[0] : '');
  }, [product.id, product.sizes, product.colors]);

  const handleQuickAdd = () => {
    if (product.sizes.length > 1 && !selectedSize) return;
    if (product.colors.length > 1 && !selectedColor) return;
    const size = product.sizes.length > 1 ? selectedSize : product.sizes[0] ?? null;
    const color = product.colors.length > 1 ? selectedColor : product.colors[0] ?? null;
    addItem(product, size, color, 1);
    showToast('Товар добавлен в корзину', {
      variant: 'success',
      actionLabel: 'Открыть',
      onAction: openCart,
    });
  };

  return (
    <article
      className={cx('product-card', !orderable && 'is-out', stockStatus === 'on_order' && 'is-on-order')}
      style={{ '--card-index': index } as CSSProperties}
    >
      <Link
        to={`/product/${product.slug}`}
        state={productLocation}
        className="product-card__link"
        aria-label={`${product.name} — ${formatPrice(product.price)}. ${STOCK_LABELS[stockStatus]}. Открыть подробную карточку товара`}
        data-testid="product-card"
      >
        <div className="product-card__media">
          <img
            src={product.mainImage}
            alt={`${product.name} — главное фото`}
            width={800}
            height={1000}
            loading={prioritizeImage ? 'eager' : 'lazy'}
            fetchPriority={prioritizeImage ? 'high' : 'auto'}
            decoding="async"
          />
          <div className="product-card__badges">
            {isNew && stockStatus === 'in_stock' && <span className="badge badge--new">NEW</span>}
            {stockStatus !== 'in_stock' && (
              <span
                className={cx(
                  'badge',
                  'badge--stock',
                  stockStatus === 'on_order' && 'is-order',
                  stockStatus === 'out_of_stock' && 'is-out',
                )}
              >
                {STOCK_LABELS[stockStatus]}
              </span>
            )}
            {product.authenticity && (
              <span className={`badge badge--authenticity badge--${product.authenticity}`}>
                {product.authenticity === 'original' ? 'ORIGINAL' : 'REPLICA'}
              </span>
            )}
          </div>
          {product.colors.length > 0 && (
            <div
              className="product-card__colors"
              role="img"
              aria-label={`Доступные цвета: ${product.colors.join(', ')}`}
            >
              {product.colors.slice(0, 5).map((color) => (
                <i key={color} style={{ background: colorSwatch(color) }} title={color} />
              ))}
              {product.colors.length > 5 && (
                <span className="product-card__colors-more">+{product.colors.length - 5}</span>
              )}
            </div>
          )}
          <span className="product-card__arrow" aria-hidden="true">
            <ArrowUpRight size={20} strokeWidth={2} />
          </span>
        </div>
        <div className="product-card__info">
          <div className="product-card__meta">
            <span className="product-card__cat">{product.categoryName}</span>
            {product.brand && <span className="product-card__brand">{product.brand}</span>}
          </div>
          <h3 className="product-card__name">{product.name}</h3>
          <div className="product-card__price">{formatPrice(product.price)}</div>
          <p className="product-card__delivery">
            <Truck size={14} aria-hidden="true" />
            {stockStatus === 'on_order' ? 'Под заказ · 1–14 дней' : 'Доставка 1–14 дней'}
          </p>
        </div>
      </Link>
      <button
        type="button"
        className={`product-card__favorite${has(product.id) ? ' is-active' : ''}`}
        aria-label={has(product.id) ? `Убрать «${product.name}» из избранного` : `Добавить «${product.name}» в избранное`}
        aria-pressed={has(product.id)}
        onClick={() => toggle(product.id)}
      >
        <Heart size={19} aria-hidden="true" />
      </button>
      {orderable &&
        <>
          {needsVariants && (
            <div className="product-card__variants">
              {product.sizes.length > 1 && (
                <label>
                  <span className="sr-only">Размер для «{product.name}»</span>
                  <select
                    value={selectedSize}
                    onChange={(event) => setSelectedSize(event.target.value)}
                    aria-label={`Размер для «${product.name}»`}
                  >
                    <option value="">Размер</option>
                    {product.sizes.map((size) => <option key={size} value={size}>{size}</option>)}
                  </select>
                </label>
              )}
              {product.colors.length > 1 && (
                <label>
                  <span className="sr-only">Цвет для «{product.name}»</span>
                  <select
                    value={selectedColor}
                    onChange={(event) => setSelectedColor(event.target.value)}
                    aria-label={`Цвет для «${product.name}»`}
                  >
                    <option value="">Цвет</option>
                    {product.colors.map((color) => <option key={color} value={color}>{color}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}
          <button
            type="button"
            className="btn product-card__purchase product-card__purchase--quick"
            onClick={handleQuickAdd}
            disabled={
              !orderable ||
              (product.sizes.length > 1 && !selectedSize) ||
              (product.colors.length > 1 && !selectedColor)
            }
            aria-label={needsVariants
              ? `Выберите ${requiredOptions.join(' и ')} и добавьте «${product.name}» в корзину`
              : `Добавить «${product.name}» в корзину`}
          >
            <ShoppingBag size={18} aria-hidden="true" />
            <span>{needsVariants && (!selectedSize && product.sizes.length > 1 || !selectedColor && product.colors.length > 1)
              ? `Выберите ${requiredOptions.join(' и ')}`
              : 'Добавить в корзину'}</span>
          </button>
        </>}
    </article>
  );
}
