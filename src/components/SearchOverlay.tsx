import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useCurrency } from '../context/CurrencyContext';
import { useDialog } from '../hooks/useDialog';

interface SearchOverlayProps {
  open: boolean;
  onClose: () => void;
}

const QUICK_QUERIES = ['Air Force 1', 'Худи', 'Vans', 'Рюкзак', 'Кепка'];

export function SearchOverlay({ open, onClose }: SearchOverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const { products, categories } = useStore();
  const { formatPrice } = useCurrency();
  const navigate = useNavigate();
  const location = useLocation();

  useDialog(panelRef, open, onClose);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const term = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!term) return [];
    return products
      .filter((product) =>
        `${product.name} ${product.categoryName} ${product.description}`.toLowerCase().includes(term),
      )
      .slice(0, 5);
  }, [products, term]);

  if (!open) return null;

  const goToCatalog = (value: string) => {
    const next = value.trim();
    onClose();
    navigate(next ? `/catalog?q=${encodeURIComponent(next)}` : '/catalog');
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    goToCatalog(query);
  };

  return createPortal(
    <div
      className="search-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="search-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Поиск по каталогу"
        tabIndex={-1}
      >
        <div className="container search-panel__inner">
          <form className="search-panel__form" onSubmit={handleSubmit} role="search">
            <Search size={26} strokeWidth={1.8} className="search-panel__icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Что ищем? Например, Air Force 1"
              aria-label="Поисковый запрос"
              autoComplete="off"
              data-autofocus
            />
            {query && (
              <button
                type="button"
                className="search-panel__clear"
                aria-label="Очистить запрос"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="search-panel__close" onClick={onClose}>
              <span>Закрыть</span>
              <X size={20} aria-hidden="true" />
            </button>
          </form>

          <div className="search-panel__body">
            {term ? (
              matches.length > 0 ? (
                <>
                  <p className="search-panel__label">
                    Найдено {matches.length} {matches.length === 1 ? 'товар' : 'товаров'}
                  </p>
                  <div className="search-results">
                    {matches.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        className="search-result"
                        onClick={() => {
                          onClose();
                          navigate(`/product/${product.slug}`, {
                            state: { backgroundLocation: location },
                          });
                        }}
                      >
                        <img src={product.mainImage} alt="" width={56} height={70} />
                        <span className="search-result__info">
                          <span className="search-result__cat">{product.categoryName}</span>
                          <span className="search-result__name">{product.name}</span>
                          <span className="search-result__price">{formatPrice(product.price)}</span>
                        </span>
                        <ArrowUpRight size={20} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn--dark search-panel__all"
                    onClick={() => goToCatalog(query)}
                  >
                    Показать все результаты в каталоге
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </button>
                </>
              ) : (
                <div className="search-empty">
                  <p className="search-empty__title">Ничего не нашли по запросу «{query.trim()}»</p>
                  <p className="search-empty__text">
                    Попробуйте изменить запрос или выберите один из популярных вариантов ниже.
                  </p>
                  <div className="search-chips">
                    {QUICK_QUERIES.map((item) => (
                      <button key={item} type="button" onClick={() => setQuery(item)}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="search-suggest">
                <div>
                  <p className="search-panel__label">Популярные запросы</p>
                  <div className="search-chips">
                    {QUICK_QUERIES.map((item) => (
                      <button key={item} type="button" onClick={() => goToCatalog(item)}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="search-panel__label">Категории</p>
                  <div className="search-chips">
                    {categories.map((category) => (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(`/catalog?cat=${category.id}`);
                        }}
                      >
                        {category.name}
                        <span>{category.productCount}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/catalog');
                      }}
                    >
                      Все товары
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
