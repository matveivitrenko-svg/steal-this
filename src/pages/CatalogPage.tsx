import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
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
import { useFavorites } from '../context/FavoritesContext';
import { useCurrency } from '../context/CurrencyContext';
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
  const { productIds: favoriteIds } = useFavorites();
  const { currency, toUsdAmount } = useCurrency();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchTimer = useRef<number | null>(null);

  const q = searchParams.get('q') ?? '';
  const catParam = searchParams.get('cat') ?? 'all';
  const sort = searchParams.get('sort') ?? 'new';
  const stockFilter = parseStockParam(searchParams.get('stock'));
  const brandFilter = searchParams.get('brand') ?? '';
  const sizeFilter = searchParams.get('size') ?? '';
  const qualityFilter = searchParams.get('quality') ?? '';
  const minPriceText = searchParams.get('min') ?? '';
  const maxPriceText = searchParams.get('max') ?? '';
  const favoritesOnly = searchParams.get('favorites') === '1';
  const [queryInput, setQueryInput] = useState(q);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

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
  const minPrice = minPriceText === '' ? null : toUsdAmount(Number(minPriceText));
  const maxPrice = maxPriceText === '' ? null : toUsdAmount(Number(maxPriceText));
  const brands = useMemo(
    () => [...new Set(products.map((product) => product.brand.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'ru')),
    [products],
  );
  const sizes = useMemo(
    () => [...new Set(products.flatMap((product) => product.sizes))].sort((a, b) => a.localeCompare(b, 'ru', { numeric: true })),
    [products],
  );
  const suggestions = useMemo(() => {
    const needle = queryInput.trim().toLocaleLowerCase('ru-RU');
    if (needle.length < 2) return [];
    return products
      .filter((product) => `${product.name} ${product.brand} ${product.categoryName}`.toLocaleLowerCase('ru-RU').includes(needle))
      .slice(0, 5);
  }, [products, queryInput]);
  const hasActiveFilters = Boolean(q.trim()) ||
    catParam !== 'all' ||
    Boolean(stockFilter) ||
    activeSort !== 'new' ||
    Boolean(brandFilter || sizeFilter || qualityFilter || minPriceText || maxPriceText || favoritesOnly);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = products.filter((product) => {
      if (catParam !== 'all' && String(product.categoryId) !== catParam) return false;
      if (stockFilter && productStockStatus(product) !== stockFilter) return false;
      if (brandFilter && product.brand !== brandFilter) return false;
      if (sizeFilter && !product.sizes.includes(sizeFilter)) return false;
      if (qualityFilter && product.authenticity !== qualityFilter) return false;
      if (minPrice !== null && product.price < minPrice) return false;
      if (maxPrice !== null && product.price > maxPrice) return false;
      if (favoritesOnly && !favoriteIds.includes(product.id)) return false;
      if (!needle) return true;
      return `${product.name} ${product.brand} ${product.categoryName} ${product.description}`
        .toLocaleLowerCase('ru-RU')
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
  }, [products, q, catParam, stockFilter, activeSort, brandFilter, sizeFilter, qualityFilter, minPrice, maxPrice, favoritesOnly, favoriteIds]);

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
              <div className="catalog-search">
                <label className="search-field">
                  <Search size={19} aria-hidden="true" />
                  <input
                    type="search"
                    value={queryInput}
                    onFocus={() => setSuggestionsOpen(true)}
                    onBlur={() => setSuggestionsOpen(false)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setSuggestionsOpen(false);
                    }}
                    onChange={(event) => handleQueryChange(event.target.value)}
                    placeholder="Найти кроссовки, худи, рюкзак…"
                    aria-label="Поиск по каталогу"
                    aria-expanded={suggestionsOpen && suggestions.length > 0}
                    aria-controls="catalog-search-suggestions"
                    autoComplete="off"
                  />
                  {queryInput && (
                    <button
                      type="button"
                      aria-label="Очистить поиск"
                      onClick={() => {
                        setQueryInput('');
                        setSuggestionsOpen(true);
                        if (searchTimer.current) window.clearTimeout(searchTimer.current);
                        patchParams({ q: null });
                      }}
                    >
                      <X size={17} aria-hidden="true" />
                    </button>
                  )}
                </label>
                {suggestionsOpen && suggestions.length > 0 && (
                  <div className="catalog-search__suggestions" id="catalog-search-suggestions" role="listbox" aria-label="Подсказки товаров">
                    {suggestions.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        role="option"
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => {
                          setQueryInput(product.name);
                          patchParams({ q: product.name });
                          setSuggestionsOpen(false);
                        }}
                      >
                        <span>{product.name}</span>
                        <small>{product.brand || product.categoryName}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="catalog-toolbar__controls">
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
          </div>

          <nav className="catalog-quick-filters" aria-label="Быстрые фильтры каталога">
            <div className="catalog-quick-filters__list">
              <button
                type="button"
                className={cx('category-chip', catParam === 'all' && !stockFilter && 'is-active')}
                aria-pressed={catParam === 'all' && !stockFilter}
                onClick={() => patchParams({ cat: null, stock: null })}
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
                    {filter.label}
                  </button>
                );
              })}
              <button
                type="button"
                className={cx('category-chip', favoritesOnly && 'is-active')}
                aria-pressed={favoritesOnly}
                onClick={() => patchParams({ favorites: favoritesOnly ? null : '1' })}
              >
                Избранное
                <span>{favoriteIds.length}</span>
              </button>
            </div>
          </nav>

          <details className="catalog-filter-panel">
            <summary><span>Фильтры</span><ChevronDown size={17} aria-hidden="true" /></summary>
            <div className="catalog-filter-panel__grid">
              <label className="catalog-filter-field">
                <span>Бренд</span>
                <select value={brandFilter} onChange={(event) => patchParams({ brand: event.target.value || null })}>
                  <option value="">Любой бренд</option>
                  {brands.map((brand) => <option key={brand} value={brand}>{brand}</option>)}
                </select>
              </label>
              <label className="catalog-filter-field">
                <span>Размер</span>
                <select value={sizeFilter} onChange={(event) => patchParams({ size: event.target.value || null })}>
                  <option value="">Любой размер</option>
                  {sizes.map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <label className="catalog-filter-field">
                <span>Качество</span>
                <select value={qualityFilter} onChange={(event) => patchParams({ quality: event.target.value || null })}>
                  <option value="">Не важно</option>
                  <option value="original">Оригинал</option>
                  <option value="replica">Реплика</option>
                </select>
              </label>
              <label className="catalog-filter-field">
                <span>Цена от ({currency})</span>
                <input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={minPriceText}
                  onChange={(event) => patchParams({ min: event.target.value || null })}
                  placeholder="Любая"
                  aria-label={`Минимальная цена в ${currency}`}
                />
              </label>
              <label className="catalog-filter-field">
                <span>Цена до ({currency})</span>
                <input
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={maxPriceText}
                  onChange={(event) => patchParams({ max: event.target.value || null })}
                  placeholder="Любая"
                  aria-label={`Максимальная цена в ${currency}`}
                />
              </label>
            </div>
          </details>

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
                  prioritizeImage={index === 0}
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
