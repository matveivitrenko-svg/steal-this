import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { useDialog } from '../hooks/useDialog';
import { colorSwatch } from '../lib/colors';
import { cx } from '../lib/format';
import { ProductLightbox } from './ProductLightbox';
import { ZoomableImage, type ZoomableImageHandle } from './ZoomableImage';
import {
  isOrderableStockStatus,
  productStockStatus,
  STOCK_LABELS,
} from '../lib/stock';

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  axis: 'x' | 'y' | null;
}

export function ProductModal() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { products, loading, newestIds } = useStore();
  const { addItem, openCart } = useCart();
  const { formatPrice } = useCurrency();
  const { showToast } = useToast();

  const product = products.find((item) => item.slug === slug);
  const stockStatus = product ? productStockStatus(product) : null;
  const orderable = stockStatus !== null && isOrderableStockStatus(stockStatus);
  const backgroundLocation = (location.state as { backgroundLocation?: unknown } | null)
    ?.backgroundLocation;

  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const thumbsRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<ZoomableImageHandle>(null);
  const initializedFor = useRef<number | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [dragOffset, setDragOffset] = useState(0);
  const [loadedImageId, setLoadedImageId] = useState<number | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [sizeError, setSizeError] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [colorError, setColorError] = useState(false);

  const close = useCallback(() => {
    if (backgroundLocation) navigate(-1);
    else navigate('/catalog', { replace: true });
  }, [backgroundLocation, navigate]);

  useDialog(dialogRef, true, close);

  const galleryIndexes = useMemo(() => {
    const allIndexes = product ? product.images.map((_, imageIndex) => imageIndex) : [];
    if (!product || !selectedColor) return allIndexes;
    const matchingIndexes = allIndexes.filter(
      (imageIndex) => product.images[imageIndex].color === selectedColor,
    );
    if (matchingIndexes.length > 0) return matchingIndexes;
    // Legacy products with no photo-color metadata keep their shared gallery.
    // Never fall back to another mapped color's photos.
    return product.colors.length > 1 || product.images.some((image) => image.color) ? [] : allIndexes;
  }, [product, selectedColor]);
  const total = galleryIndexes.length;
  const activePosition = Math.max(0, galleryIndexes.indexOf(index));
  const activeImageIndex = galleryIndexes[activePosition];
  const active = product && activeImageIndex !== undefined ? product.images[activeImageIndex] : null;

  useEffect(() => {
    if (!product) return;
    if (initializedFor.current !== product.id) {
      initializedFor.current = product.id;
      const mainIndex = Math.max(
        0,
        product.images.findIndex((image) => image.isMain),
      );
      setIndex(mainIndex);
      setDirection('next');
      setDragOffset(0);
      setSelectedSize(product.sizes.length === 1 ? product.sizes[0] : null);
      setSizeError(false);
      setSelectedColor(product.colors.length === 1 ? product.colors[0] : null);
      setColorError(false);
    }
  }, [product]);

  useEffect(() => {
    if (galleryIndexes.length > 0 && !galleryIndexes.includes(index)) {
      setIndex(galleryIndexes[0]);
      setDragOffset(0);
    }
  }, [galleryIndexes, index]);

  const go = useCallback(
    (delta: number) => {
      if (!total) return;
      setDirection(delta > 0 ? 'next' : 'prev');
      const currentPosition = Math.max(0, galleryIndexes.indexOf(index));
      setIndex(galleryIndexes[(currentPosition + delta + total) % total]);
      setDragOffset(0);
    },
    [galleryIndexes, index, total],
  );

  useEffect(() => {
    if (!product || total === 0) return;
    const preloadIndexes = [
      galleryIndexes[(activePosition + 1) % total],
      galleryIndexes[(activePosition - 1 + total) % total],
    ];
    for (const preloadIndex of preloadIndexes) {
      const preload = new Image();
      preload.src = product.images[preloadIndex].url;
    }
  }, [activePosition, galleryIndexes, product, total]);

  useEffect(() => {
    const container = thumbsRef.current;
    if (!container) return;
    const thumbPosition = galleryIndexes.indexOf(index);
    const thumb = container.children[thumbPosition] as HTMLElement | undefined;
    if (!thumb) return;
    const left = thumb.offsetLeft - (container.clientWidth - thumb.clientWidth) / 2;
    container.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
  }, [galleryIndexes, index, product?.id]);

  const selectImage = (nextIndex: number) => {
    if (nextIndex === index) return;
    setDirection(nextIndex > index ? 'next' : 'prev');
    setIndex(nextIndex);
    setDragOffset(0);
  };

  const stepGallery = (delta: -1 | 1) => {
    if ((zoomRef.current?.getScale() ?? 1) > 1) {
      zoomRef.current?.panBy(delta * -72, 0);
    } else {
      go(delta);
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (total < 2) return;
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      axis: null,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.axis) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (drag.axis === 'x') {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // pointer capture may be unavailable in some browsers
        }
      }
    }
    if (drag.axis !== 'x') return;
    const atEdge = (activePosition === 0 && dx > 0) || (activePosition === total - 1 && dx < 0);
    setDragOffset(atEdge ? dx * 0.3 : dx);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const dx = event.clientX - drag.startX;
    const wasHorizontal = drag.axis === 'x';
    setDragOffset(0);
    if (!wasHorizontal || total < 2) return;
    const threshold = Math.min(90, Math.max(42, (stageRef.current?.clientWidth ?? 600) * 0.11));
    if (dx <= -threshold) go(1);
    else if (dx >= threshold) go(-1);
  };

  const cancelDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragOffset(0);
    }
  };

  const handleAdd = () => {
    if (!product || !orderable) return;
    if (product.colors.length > 0 && !selectedColor) {
      setColorError(true);
      const firstColor = dialogRef.current?.querySelector<HTMLButtonElement>('.pdp-color');
      firstColor?.focus();
      return;
    }
    if (selectedColor && galleryIndexes.length === 0) {
      setColorError(true);
      return;
    }
    if (product.sizes.length > 0 && !selectedSize) {
      setSizeError(true);
      const firstSize = dialogRef.current?.querySelector<HTMLButtonElement>('.pdp-size');
      firstSize?.focus();
      return;
    }
    addItem(
      product,
      product.sizes.length > 0 ? selectedSize : null,
      product.colors.length > 0 ? selectedColor : null,
      1,
      active?.id,
    );
    showToast('Товар добавлен в корзину', {
      variant: 'success',
      actionLabel: 'Открыть',
      onAction: openCart,
    });
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!product || lightboxOpen) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepGallery(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepGallery(-1);
    }
  };

  const dialogLabel = product ? undefined : loading ? 'Загрузка товара' : 'Товар не найден';

  return (
    <>
    <div
      className="pdp-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        className={cx('pdp', !product && 'pdp--message')}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        aria-labelledby={product ? 'pdp-title' : undefined}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        {!product ? (
          loading ? (
            <div className="pdp-message">
              <Loader2 size={30} className="spin" aria-hidden="true" />
              <h2>Загружаем товар…</h2>
              <p>Ещё пара секунд.</p>
            </div>
          ) : (
            <div className="pdp-message">
              <span className="pdp-message__star" aria-hidden="true">
                ✳
              </span>
              <h2>Товар не найден</h2>
              <p>Возможно, он уже продан или ссылка устарела. Загляните в каталог — там есть ещё хорошее.</p>
              <div className="pdp-message__actions">
                <button type="button" className="btn btn--dark" onClick={close}>
                  <ArrowLeft size={17} aria-hidden="true" />
                  В каталог
                </button>
              </div>
            </div>
          )
        ) : active ? (
          <>
            <div className="pdp__gallery">
              <div
                ref={stageRef}
                className="pdp-stage"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishDrag}
                onPointerCancel={cancelDrag}
              >
                <div
                  className="pdp-stage__bg"
                  style={{ backgroundImage: `url(${active.cardUrl})` }}
                  aria-hidden="true"
                />
                <div
                  className="pdp-slide"
                  style={
                    {
                      transform: `translate3d(${dragOffset}px, 0, 0)`,
                      transition: dragOffset === 0 ? 'transform .3s cubic-bezier(.22,.8,.3,1)' : 'none',
                    } as CSSProperties
                  }
                >
                  <div
                    key={active.id}
                    className={cx('pdp-slide__inner', `pdp-slide__inner--${direction}`)}
                  >
                    <ZoomableImage
                      key={active.id}
                      ref={zoomRef}
                      src={active.url}
                       alt={`${product.name} — фото ${activePosition + 1} из ${total}`}
                      viewportClassName="pdp-zoom-viewport"
                      imageClassName={cx(
                        'pdp-slide__img',
                        loadedImageId === active.id && 'is-loaded',
                      )}
                      onLoad={() => setLoadedImageId(active.id)}
                      onActivate={() => setLightboxOpen(true)}
                      onSwipe={go}
                    />
                  </div>
                </div>

                <div className="pdp-stage__top">
                  <span className="pdp-counter">
                    <b>{String(activePosition + 1).padStart(2, '0')}</b>
                    <span>/ {String(total).padStart(2, '0')}</span>
                  </span>
                  {newestIds.has(product.id) && <span className="badge badge--new">NEW</span>}
                </div>

                {total > 1 && (
                  <>
                    <button
                      type="button"
                      className="pdp-arrow pdp-arrow--prev"
                      aria-label="Предыдущее фото"
                      onClick={() => stepGallery(-1)}
                    >
                      <ChevronLeft size={24} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="pdp-arrow pdp-arrow--next"
                      aria-label="Следующее фото"
                      onClick={() => stepGallery(1)}
                    >
                      <ChevronRight size={24} aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>

              {total > 1 && (
                <div
                  ref={thumbsRef}
                  className="pdp-thumbs"
                  role="tablist"
                  aria-label="Все фотографии товара"
                >
                  {galleryIndexes.map((imageIndex, visibleIndex) => {
                    const image = product.images[imageIndex];
                    return (
                    <button
                      key={image.id}
                      type="button"
                      role="tab"
                      aria-selected={imageIndex === index}
                      aria-label={`Фото ${visibleIndex + 1} из ${total}${image.color ? `, цвет ${image.color}` : ''}`}
                      className={cx('pdp-thumb', imageIndex === index && 'is-active')}
                      onClick={() => selectImage(imageIndex)}
                    >
                      <img src={image.cardUrl} alt="" loading="lazy" draggable={false} />
                    </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pdp__info">
              <div className="pdp-meta">
                <span className="pdp-cat">{product.categoryName}</span>
                <span
                  className={cx(
                    'stock-note',
                    stockStatus === 'out_of_stock' && 'is-out',
                    stockStatus === 'on_order' && 'is-order',
                  )}
                >
                  <i aria-hidden="true" />
                  {stockStatus ? STOCK_LABELS[stockStatus] : STOCK_LABELS.in_stock}
                </span>
              </div>

              <h2 id="pdp-title" className="pdp-title">
                {product.name}
              </h2>
              <div className="pdp-price">{formatPrice(product.price)}</div>

              {product.colors.length > 0 && (
                <fieldset className={cx('pdp-sizes pdp-colors', colorError && 'has-error')}>
                  <legend>
                    <span>Цвет</span>
                    <em>{selectedColor ? selectedColor : orderable ? 'Выберите цвет' : 'Нет в наличии'}</em>
                  </legend>
                  <div className="pdp-colors__grid">
                    {product.colors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={cx('pdp-color', selectedColor === color && 'is-selected')}
                        aria-pressed={selectedColor === color}
                        disabled={!orderable}
                        onClick={() => {
                          setSelectedColor(color);
                          setColorError(false);
                          const matchingImageIndex = product.images.findIndex(
                            (image) => image.color === color,
                          );
                          const requiresColorImage =
                            product.colors.length > 1 || product.images.some((image) => image.color);
                          const genericImageIndex = requiresColorImage
                            ? -1
                            : product.images.findIndex((image) => !image.color);
                          const chosenImageIndex =
                            matchingImageIndex >= 0 ? matchingImageIndex : genericImageIndex;
                          if (chosenImageIndex >= 0) setIndex(chosenImageIndex);
                        }}
                      >
                        <i
                          className="pdp-color__dot"
                          style={{ backgroundColor: colorSwatch(color) }}
                          aria-hidden="true"
                        />
                        <span>{color}</span>
                      </button>
                    ))}
                  </div>
                  {colorError && (
                    <p className="pdp-sizes__error" role="alert">
                      {!selectedColor
                        ? 'Пожалуйста, выберите цвет'
                        : 'Для выбранного цвета пока нет фотографий'}
                    </p>
                  )}
                </fieldset>
              )}

              {product.sizes.length > 0 && (
                <fieldset className={cx('pdp-sizes', sizeError && 'has-error')}>
                  <legend>
                    <span>Размер</span>
                    <em>{selectedSize ? selectedSize : orderable ? 'Выберите размер' : 'Нет в наличии'}</em>
                  </legend>
                  <div className="pdp-sizes__grid">
                    {product.sizes.map((size) => (
                      <button
                        key={size}
                        type="button"
                        className={cx('pdp-size', selectedSize === size && 'is-selected')}
                        aria-pressed={selectedSize === size}
                        disabled={!orderable}
                        onClick={() => {
                          setSelectedSize(size);
                          setSizeError(false);
                        }}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                  {sizeError && (
                    <p className="pdp-sizes__error" role="alert">
                      Пожалуйста, выберите размер
                    </p>
                  )}
                </fieldset>
              )}

              {product.material?.trim() && (
                <section className="pdp-specs" aria-label="Характеристики товара">
                  <h3>Характеристики</h3>
                  <dl>
                    <div>
                      <dt>Материал</dt>
                      <dd>{product.material}</dd>
                    </div>
                  </dl>
                </section>
              )}

              <button
                type="button"
                className="btn btn--dark btn--lg pdp-add"
                onClick={handleAdd}
                disabled={!orderable}
              >
                {orderable ? (
                  <>
                    <ShoppingBag size={19} aria-hidden="true" />
                    <span>Добавить в корзину</span>
                    <span className="pdp-add__price">{formatPrice(product.price)}</span>
                  </>
                ) : (
                  'Нет в наличии'
                )}
              </button>
              {stockStatus === 'on_order' && (
                <p className="pdp-out-note pdp-order-note">
                  Под заказ: привезём и отправим в течение 1–14 дней.
                </p>
              )}
              {stockStatus === 'out_of_stock' && (
                <p className="pdp-out-note">
                  Эта вещь закончилась. Загляните в каталог — там есть ещё хорошее.
                </p>
              )}

              {product.description && (
                <div className="pdp-desc">
                  <h3>Описание</h3>
                  <p>{product.description}</p>
                </div>
              )}

              <ul className="pdp-benefits">
                <li>
                  <ShieldCheck size={20} aria-hidden="true" />
                  <div>
                    <b>Оригинал и реплики</b>
                    <span>Обе версии — проверяем качество перед отправкой</span>
                  </div>
                </li>
                <li>
                  <Truck size={20} aria-hidden="true" />
                  <div>
                    <b>Доставка по СНГ — 1–14 дней</b>
                    <span>Бесплатно в любую часть СНГ при покупке любого товара</span>
                  </div>
                </li>
                <li>
                  <RotateCcw size={20} aria-hidden="true" />
                  <div>
                    <b>Возврат и обмен — 1 месяц</b>
                    <span>В течение 1 месяца после покупки</span>
                  </div>
                </li>
              </ul>
            </div>

            <button
              type="button"
              className="pdp-close"
              aria-label="Закрыть карточку товара"
              onClick={close}
              data-autofocus
            >
              <X size={22} aria-hidden="true" />
            </button>

            <div className="pdp__mobile-bar">
              <button type="button" className="pdp-mobile-btn" onClick={close}>
                <ArrowLeft size={18} aria-hidden="true" />
                Назад
              </button>
              <button
                type="button"
                className="pdp-mobile-btn pdp-mobile-btn--buy"
                onClick={handleAdd}
                disabled={!orderable}
              >
                <ShoppingBag size={18} aria-hidden="true" />
                {orderable ? 'В корзину' : 'Нет в наличии'}
              </button>
              <button
                type="button"
                className="pdp-mobile-btn pdp-mobile-btn--round"
                aria-label="Закрыть карточку товара"
                onClick={close}
                data-autofocus
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <div className="pdp-message">
            <h2>У товара пока нет фотографий</h2>
            <p>Загляните в каталог — там есть другие интересные вещи.</p>
            <div className="pdp-message__actions">
              <button type="button" className="btn btn--dark" onClick={close} data-autofocus>
                <ArrowLeft size={17} aria-hidden="true" />
                В каталог
              </button>
            </div>
          </div>
        )}

        {!product && (
          <button
            type="button"
            className="pdp-close"
            aria-label="Закрыть окно"
            onClick={close}
            data-autofocus
          >
            <X size={22} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
    {lightboxOpen && product && active && (
      <ProductLightbox
        productName={product.name}
        images={galleryIndexes.map((imageIndex) => product.images[imageIndex])}
        index={activePosition}
        onNavigate={(visibleIndex) => {
          const imageIndex = galleryIndexes[visibleIndex];
          if (imageIndex !== undefined) selectImage(imageIndex);
        }}
        onClose={() => setLightboxOpen(false)}
      />
    )}
    </>
  );
}
