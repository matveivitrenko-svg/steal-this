import type { CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, ShoppingBag } from 'lucide-react';
import type { Product } from '../types';
import { useCurrency } from '../context/CurrencyContext';
import { useCart } from '../context/CartContext';
import { colorSwatch } from '../lib/colors';
import { cx } from '../lib/format';
import { useToast } from '../context/ToastContext';
import {
  isOrderableStockStatus,
  productStockStatus,
  STOCK_LABELS,
} from '../lib/stock';

interface ProductCardProps {
  product: Product;
  isNew?: boolean;
  index?: number;
}

export function ProductCard({ product, isNew = false, index = 0 }: ProductCardProps) {
  const location = useLocation();
  const { formatPrice } = useCurrency();
  const { addItem, openCart } = useCart();
  const { showToast } = useToast();
  const stockStatus = productStockStatus(product);
  const orderable = isOrderableStockStatus(stockStatus);
  const canQuickAdd = product.sizes.length <= 1 && product.colors.length <= 1;
  const requiredOptions = [
    product.sizes.length > 1 ? 'размер' : null,
    product.colors.length > 1 ? 'цвет' : null,
  ].filter(Boolean);
  const productLocation = { backgroundLocation: location };

  const handleQuickAdd = () => {
    addItem(product, product.sizes[0] ?? null, product.colors[0] ?? null, 1);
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
            loading="lazy"
            decoding="async"
          />
          <div className="product-card__badges">
            {isNew && stockStatus === 'in_stock' && <span className="badge badge--new">NEW</span>}
            {stockStatus === 'on_order' && <span className="badge badge--order">Под заказ</span>}
            {stockStatus === 'out_of_stock' && <span className="badge badge--out">Нет в наличии</span>}
          </div>
          {product.colors.length > 0 && (
            <div
              className="product-card__colors"
              role="img"
              aria-label={`Доступные цвета: ${product.colors.join(', ')}`}
            >
              {product.colors.slice(0, 5).map((color) => (
                <i key={color} style={{ backgroundColor: colorSwatch(color) }} title={color} />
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
            <span
              className={cx(
                'stock-note',
                stockStatus === 'out_of_stock' && 'is-out',
                stockStatus === 'on_order' && 'is-order',
              )}
            >
              <i aria-hidden="true" />
              {STOCK_LABELS[stockStatus]}
            </span>
          </div>
          <h3 className="product-card__name">{product.name}</h3>
          <div className="product-card__price">{formatPrice(product.price)}</div>
        </div>
      </Link>
      {orderable &&
        (canQuickAdd ? (
          <button
            type="button"
            className="btn product-card__purchase product-card__purchase--quick"
            onClick={handleQuickAdd}
            aria-label={`Добавить «${product.name}» в корзину`}
          >
            <ShoppingBag size={18} aria-hidden="true" />
            <span>Добавить в корзину</span>
          </button>
        ) : (
          <Link
            to={`/product/${product.slug}`}
            state={productLocation}
            className="btn product-card__purchase product-card__purchase--options"
            aria-label={`Выбрать ${requiredOptions.join(' и ')} для товара «${product.name}»`}
          >
            <ShoppingBag size={18} aria-hidden="true" />
            <span>Выбрать {requiredOptions.join(' и ')}</span>
          </Link>
        ))}
    </article>
  );
}
