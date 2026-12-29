import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  Clock,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';
import { cx, formatPrice } from '../../lib/format';
import {
  productStockStatus,
  STOCK_OPTIONS,
} from '../../lib/stock';
import type { Product, StockStatus } from '../../types';

const STOCK_SAVED_MESSAGES: Record<StockStatus, string> = {
  in_stock: 'Товар снова в наличии',
  on_order: 'Товар отмечен как «Под заказ»',
  out_of_stock: 'Товар отмечен как отсутствующий',
};

export default function AdminProducts() {
  usePageTitle('Товары · Админ-панель');
  const { products, categories, loading, error, refreshStore } = useStore();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    void refreshStore({ silent: true });
  }, [refreshStore]);

  const stats = useMemo(() => {
    let inStock = 0;
    let onOrder = 0;
    let outOfStock = 0;
    for (const product of products) {
      const status = productStockStatus(product);
      if (status === 'in_stock') inStock += 1;
      else if (status === 'on_order') onOrder += 1;
      else outOfStock += 1;
    }
    const totalValue = products.reduce((sum, product) => sum + product.price, 0);
    return { total: products.length, inStock, onOrder, outOfStock, totalValue };
  }, [products]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return products.filter((product) => {
      if (categoryFilter !== 'all' && String(product.categoryId) !== categoryFilter) return false;
      if (!needle) return true;
      return `${product.name} ${product.categoryName}`.toLowerCase().includes(needle);
    });
  }, [products, query, categoryFilter]);

  const hasFilters = Boolean(query.trim()) || categoryFilter !== 'all';

  const updateStock = async (product: Product, nextStatus: StockStatus) => {
    if (updatingId !== null || nextStatus === productStockStatus(product)) return;
    setUpdatingId(product.id);
    try {
      await api(`/api/admin/products/${product.id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ stockStatus: nextStatus }),
      });
      await refreshStore({ silent: true });
      showToast(STOCK_SAVED_MESSAGES[nextStatus], { variant: 'success' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось изменить наличие.', {
        variant: 'error',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/api/admin/products/${deleteTarget.id}`, { method: 'DELETE' });
      const name = deleteTarget.name;
      setDeleteTarget(null);
      await refreshStore({ silent: true });
      showToast(`Товар «${name}» удалён`, { variant: 'success' });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setDeleteTarget(null);
        await refreshStore({ silent: true });
        showToast('Товар уже был удалён', { variant: 'default' });
      } else {
        setDeleteError(err instanceof Error ? err.message : 'Не удалось удалить товар.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const cancelDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError(null);
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="admin-eyebrow">Каталог</p>
          <h1 className="admin-title">
            Товары <span className="admin-title__count">{products.length}</span>
          </h1>
          <p className="admin-subtitle">
            Управляйте витриной: наличие, цены, фотографии и описания.
          </p>
        </div>
        <Link to="/admin/products/new" className="btn btn--dark btn--lg">
          <Plus size={19} aria-hidden="true" />
          Добавить товар
        </Link>
      </header>

      <div className="admin-stats">
        <div className="stat-card">
          <span className="stat-card__icon">
            <Package size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Всего товаров</span>
          <b className="stat-card__value">{stats.total}</b>
          <span className="stat-card__hint">в {categories.length} категориях</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--green">
            <CheckCircle2 size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">В наличии</span>
          <b className="stat-card__value">{stats.inStock}</b>
          <span className="stat-card__hint">доступны к заказу</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--orange">
            <Clock size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Под заказ</span>
          <b className="stat-card__value">{stats.onOrder}</b>
          <span className="stat-card__hint">доступны к заказу</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--gray">
            <XCircle size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Нет в наличии</span>
          <b className="stat-card__value">{stats.outOfStock}</b>
          <span className="stat-card__hint">временно недоступны</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--orange">
            <Banknote size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Сумма витрины</span>
          <b className="stat-card__value stat-card__value--money">{formatPrice(stats.totalValue)}</b>
          <span className="stat-card__hint">если продать всё по разу</span>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-toolbar">
          <label className="search-field search-field--sm">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти товар по названию…"
              aria-label="Поиск товаров в админ-панели"
            />
            {query && (
              <button type="button" aria-label="Очистить поиск" onClick={() => setQuery('')}>
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </label>

          <label className="select-field select-field--admin">
            <span className="sr-only">Фильтр по категории</span>
            <select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Фильтр по категории"
            >
              <option value="all">Все категории</option>
              {categories.map((category) => (
                <option key={category.id} value={String(category.id)}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          {hasFilters && (
            <button
              type="button"
              className="admin-toolbar__reset"
              onClick={() => {
                setQuery('');
                setCategoryFilter('all');
              }}
            >
              Сбросить
            </button>
          )}
        </div>

        {error && products.length === 0 ? (
          <div className="admin-empty">
            <RefreshCw size={28} aria-hidden="true" />
            <h3>Не удалось загрузить товары</h3>
            <p>{error}</p>
            <button
              type="button"
              className="btn btn--dark"
              onClick={() => void refreshStore({ silent: false })}
            >
              Повторить
            </button>
          </div>
        ) : loading && products.length === 0 ? (
          <div className="admin-list-skeleton" aria-label="Загрузка товаров">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="admin-row-skeleton">
                <div className="skeleton admin-row-skeleton__img" />
                <div className="admin-row-skeleton__lines">
                  <div className="skeleton skeleton--line skeleton--title" />
                  <div className="skeleton skeleton--line skeleton--short" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="admin-empty">
            {hasFilters ? (
              <>
                <Search size={28} aria-hidden="true" />
                <h3>Ничего не найдено</h3>
                <p>Попробуйте изменить запрос или выбрать другую категорию.</p>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setQuery('');
                    setCategoryFilter('all');
                  }}
                >
                  Сбросить фильтры
                </button>
              </>
            ) : (
              <>
                <Package size={28} aria-hidden="true" />
                <h3>В каталоге пока нет товаров</h3>
                <p>Добавьте первую вещь — она сразу появится на витрине.</p>
                <Link to="/admin/products/new" className="btn btn--dark">
                  <Plus size={18} aria-hidden="true" />
                  Добавить товар
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="aproducts" data-testid="admin-products">
            {filtered.map((product) => (
              <div key={product.id} className="aproduct" data-testid="admin-product-row">
                <img
                  src={product.mainImage}
                  alt=""
                  width={64}
                  height={80}
                  className="aproduct__img"
                  loading="lazy"
                />
                <div className="aproduct__main">
                  <div className="aproduct__name">{product.name}</div>
                  <div className="aproduct__meta">
                    <span>{product.categoryName}</span>
                    <i aria-hidden="true">·</i>
                    <span>
                      {product.images.length}{' '}
                      {product.images.length === 1 ? 'фото' : product.images.length < 5 ? 'фото' : 'фото'}
                    </span>
                    {product.isPopular && <span className="tag tag--accent">Популярное</span>}
                    {product.sizes.length === 0 && <span className="tag">Без размеров</span>}
                  </div>
                </div>
                <div className="aproduct__price">{formatPrice(product.price)}</div>
                <div className="aproduct__stock">
                  {(() => {
                    const status = productStockStatus(product);
                    return (
                      <span className={cx('stock-select', `stock-select--${status}`)}>
                        <select
                          value={status}
                          onChange={(event) =>
                            void updateStock(product, event.target.value as StockStatus)
                          }
                          aria-label={`Наличие товара «${product.name}»`}
                          disabled={updatingId === product.id}
                        >
                          {STOCK_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={14} aria-hidden="true" />
                      </span>
                    );
                  })()}
                </div>
                <div className="aproduct__actions">
                  <Link
                    to={`/admin/products/${product.id}/edit`}
                    className="icon-button icon-button--bordered"
                    aria-label={`Редактировать товар «${product.name}»`}
                    title="Редактировать"
                  >
                    <Pencil size={17} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    className="icon-button icon-button--bordered icon-button--danger"
                    aria-label={`Удалить товар «${product.name}»`}
                    title="Удалить"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(product);
                    }}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить товар?"
        description={
          deleteTarget ? (
            <>
              Товар <b>«{deleteTarget.name}»</b> и все его фотографии ({deleteTarget.images.length} шт.)
              будут удалены без возможности восстановления.
            </>
          ) : null
        }
        confirmLabel="Удалить товар"
        cancelLabel="Оставить"
        danger
        loading={deleting}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onCancel={cancelDelete}
      />
    </div>
  );
}
