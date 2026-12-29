import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Search,
  SearchX,
  X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { cx, formatCount } from '../lib/format';
import { productStockStatus, STOCK_LABELS } from '../lib/stock';
import type { StockStatus } from '../types';

type StockFilter = StockStatus | null;

const STOCK_FILTERS: Array<{ value: StockStatus; param: string; label: string }> = [
  { value: 'in_stock', param: '1', label: STOCK_LABELS.in_stock },
  { value: 'on_order', param: 'on_order', label: STOCK_LABELS.on_order },
  { value: 'out_of_stock', param: 'out_of_stock', label: STOCK_LABELS.out_of_stock },
];

function parseStockParam(value: string | null): StockFilter {
  if (value === '1' || value === 'in_stock') return 'in_stock';
  if (value === 'on_order' || value === 'out_of_stock') return value;
  return null;
}

const SORT_OPTIONS = [
  { value: 'new', label: 'Сначала новые' },
  { value: 'popular', label: 'Сначала популярные' },
  { value: 'price_asc', label: 'Сначала дешевле' },
  { value: 'price_desc', label: 'Сначала дороже' },
];

function CatalogSkeleton() {
  return (
    <div className="product-card product-card--skeleton" aria-hidden="true">
      <div className="product-card__media skeleton" />
      <div className="product-card__info">
        <div className="skeleton skeleton--line skeleton--short" />
        <div className="skeleton skeleton--line skeleton--title" />
        <div className="skeleton skeleton--line skeleton--price" />
      </div>
    </div>
  );
}

export default function CatalogPage() {
  usePageTitle('Каталог');
  const { products, categories, loading, error, refreshStore, newestIds } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchTimer = useRef<number | null>(null);

  const q = searchParams.get('q') ?? '';
  const catParam = searchParams.get('cat') ?? 'all';
  const sort = searchParams.get('sort') ?? 'new';
  const stockFilter = parseStockParam(searchParams.get('stock'));
  const [queryInput, setQueryInput] = useState(q);

  useEffect(() => {
    setQueryInput(q);
  }, [q]);

  useEffect(
    () => () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current);
    },
    [],
  );

  const patchParams = useCallback(
    (patch: Record<string, string | null>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === '' || value === 'all' || value === '0') next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleQueryChange = (value: string) => {
    setQueryInput(value);
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      patchParams({ q: value || null });
    }, 160);
  };

  const resetFilters = () => {
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    setQueryInput('');
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const activeSort = SORT_OPTIONS.some((option) => option.value === sort) ? sort : 'new';
  const hasActiveFilters = Boolean(q.trim()) || catParam !== 'all' || Boolean(stockFilter) || activeSort !== 'new';

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = products.filter((product) => {
      if (catParam !== 'all' && String(product.categoryId) !== catParam) return false;
      if (stockFilter && productStockStatus(product) !== stockFilter) return false;
      if (!needle) return true;
      return `${product.name} ${product.categoryName} ${product.description}`
        .toLowerCase()
        .includes(needle);
    });

    return list.sort((a, b) => {
      const byNew = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (activeSort === 'price_asc') return a.price - b.price || byNew;
      if (activeSort === 'price_desc') return b.price - a.price || byNew;
      if (activeSort === 'popular') {
        return Number(b.isPopular) - Number(a.isPopular) || byNew;
      }
      return byNew;
    });
  }, [products, q, catParam, stockFilter, activeSort]);

  const shownLabel =
    loading || error
      ? 'Загружаем витрину…'
      : `Показано ${filtered.length} из ${formatCount(products.length, ['товар', 'товара', 'товаров'])}`;

  return (
    <div className="site">
      <Header />
      <main className="catalog-page">
        <div className="container">
          <nav className="breadcrumbs" aria-label="Хлебные крошки">
            <Link to="/">Главная</Link>
            <ChevronRight size={14} aria-hidden="true" />
            <span>Каталог</span>
          </nav>

          <header className="catalog-head">
            <div>
              <p className="eyebrow">
                <span>Витрина</span>
                {loading ? 'Загрузка' : formatCount(products.length, ['вещь', 'вещи', 'вещей'])}
              </p>
              <h1 className="catalog-head__title">
                Каталог<span className="text-accent">.</span>
              </h1>
            </div>
            <p className="catalog-head__note">
              Вещи, отобранные вручную: оригинал и реплики. Нажмите на карточку, чтобы открыть все
              фотографии и подробности.
            </p>
          </header>

          <div className="catalog-toolbar">
            <div className="catalog-toolbar__row">
              <label className="search-field">
                <Search size={19} aria-hidden="true" />
                <input
                  type="search"
                  value={queryInput}
                  onChange={(event) => handleQueryChange(event.target.value)}
                  placeholder="Найти кроссовки, худи, рюкзак…"
                  aria-label="Поиск по каталогу"
                  autoComplete="off"
                />
                {queryInput && (
                  <button
                    type="button"
                    aria-label="Очистить поиск"
                    onClick={() => {
                      setQueryInput('');
                      if (searchTimer.current) window.clearTimeout(searchTimer.current);
                      patchParams({ q: null });
                    }}
                  >
                    <X size={17} aria-hidden="true" />
                  </button>
                )}
              </label>

              <div className="catalog-toolbar__controls">
                <div className="stock-filters" role="group" aria-label="Фильтр по наличию">
                  {STOCK_FILTERS.map((filter) => {
                    const active = stockFilter === filter.value;
                    return (
                      <button
                        key={filter.value}
                        type="button"
                        className={cx('filter-pill', active && 'is-active')}
                        aria-pressed={active}
                        data-stock={filter.value}
                        onClick={() => patchParams({ stock: active ? null : filter.param })}
                      >
                        <span className="filter-pill__check" aria-hidden="true">
                          {active && <Check size={13} strokeWidth={3} />}
                        </span>
                        {filter.label}
                      </button>
                    );
                  })}
                </div>

                <label className="select-field">
                  <span className="sr-only">Сортировка товаров</span>
                  <select
                    value={activeSort}
                    onChange={(event) => patchParams({ sort: event.target.value === 'new' ? null : event.target.value })}
                  >
                    {SORT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} aria-hidden="true" />
                </label>
              </div>
            </div>

            <div className="category-chips" role="group" aria-label="Фильтр по категориям">
              <button
                type="button"
                className={cx('category-chip', catParam === 'all' && 'is-active')}
                aria-pressed={catParam === 'all'}
                onClick={() => patchParams({ cat: null })}
              >
                Все
                <span>{products.length}</span>
              </button>
              {categories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className={cx('category-chip', catParam === String(category.id) && 'is-active')}
                  aria-pressed={catParam === String(category.id)}
                  onClick={() => patchParams({ cat: String(category.id) })}
                >
                  {category.name}
                  <span>{category.productCount}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="catalog-meta">
            <span aria-live="polite" data-testid="catalog-count">
              {shownLabel}
            </span>
            {hasActiveFilters && (
              <button type="button" className="catalog-reset" onClick={resetFilters}>
                <X size={15} aria-hidden="true" />
                Сбросить фильтры
              </button>
            )}
          </div>

          {error && products.length === 0 ? (
            <div className="state-block">
              <h3>Не удалось загрузить каталог</h3>
              <p>{error}</p>
              <button
                type="button"
                className="btn btn--dark"
                onClick={() => void refreshStore({ silent: false })}
              >
                <RefreshCw size={17} aria-hidden="true" />
                Попробовать снова
              </button>
            </div>
          ) : loading ? (
            <div className="product-grid product-grid--catalog" aria-label="Загрузка товаров">
              {[0, 1, 2, 3, 4, 5].map((item) => (
                <CatalogSkeleton key={item} />
              ))}
            </div>
          ) : filtered.length > 0 ? (
            <div className="product-grid product-grid--catalog">
              {filtered.map((product, index) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  isNew={newestIds.has(product.id)}
                  index={index}
                />
              ))}
            </div>
          ) : (
            <div className="state-block state-block--search">
              <span className="state-block__icon" aria-hidden="true">
                <SearchX size={30} strokeWidth={1.6} />
              </span>
              <h3>Ничего не нашлось</h3>
              <p>
                Попробуйте изменить запрос или сбросить фильтры — возможно, нужная вещь ждёт в
                другой категории.
              </p>
              <button type="button" className="btn btn--dark" onClick={resetFilters}>
                Сбросить фильтры
              </button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
