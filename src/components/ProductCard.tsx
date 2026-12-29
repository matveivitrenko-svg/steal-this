import type { CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { Product } from '../types';
import { colorSwatch } from '../lib/colors';
import { cx, formatPrice } from '../lib/format';

interface ProductCardProps {
  product: Product;
  isNew?: boolean;
  index?: number;
}

export function ProductCard({ product, isNew = false, index = 0 }: ProductCardProps) {
  const location = useLocation();

  return (
    <Link
      to={`/product/${product.slug}`}
      state={{ backgroundLocation: location }}
      className={cx('product-card', !product.inStock && 'is-out')}
      aria-label={`${product.name} — ${formatPrice(product.price)}. Открыть подробную карточку товара`}
      style={{ '--card-index': index } as CSSProperties}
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
          {isNew && product.inStock && <span className="badge badge--new">NEW</span>}
          {!product.inStock && <span className="badge badge--out">Нет в наличии</span>}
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
          <span className={cx('stock-note', !product.inStock && 'is-out')}>
            <i aria-hidden="true" />
            {product.inStock ? 'В наличии' : 'Нет в наличии'}
          </span>
        </div>
        <h3 className="product-card__name">{product.name}</h3>
        <div className="product-card__price">{formatPrice(product.price)}</div>
      </div>
    </Link>
  );
}
