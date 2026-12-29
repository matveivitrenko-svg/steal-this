import {
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog';
import type { ProductImage } from '../types';
import { ZoomableImage, type ZoomableImageHandle } from './ZoomableImage';

interface ProductLightboxProps {
  productName: string;
  images: ProductImage[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
}

export function ProductLightbox({
  productName,
  images,
  index,
  onNavigate,
  onClose,
}: ProductLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<ZoomableImageHandle>(null);
  const image = images[index];

  useDialog(dialogRef, true, onClose);

  const navigate = (delta: number) => {
    if (images.length < 2) return;
    zoomRef.current?.reset();
    onNavigate((index + delta + images.length) % images.length);
  };

  const step = (delta: -1 | 1) => {
    if ((zoomRef.current?.getScale() ?? 1) > 1) {
      zoomRef.current?.panBy(delta * -72, 0);
    } else {
      navigate(delta);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      step(-1);
    }
  };

  if (!image) return null;

  return createPortal(
    <div
      className="product-lightbox"
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (
          target === event.currentTarget ||
          target.classList.contains('product-lightbox__dialog')
        ) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="product-lightbox__dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Просмотр фотографий товара «${productName}»`}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <div className="product-lightbox__top">
          <span className="product-lightbox__counter">
            {String(index + 1).padStart(2, '0')} / {String(images.length).padStart(2, '0')}
          </span>
          <span className="product-lightbox__title">{productName}</span>
          <button
            type="button"
            className="product-lightbox__close"
            aria-label="Закрыть просмотр фото"
            onClick={onClose}
            data-autofocus
          >
            <X size={23} aria-hidden="true" />
          </button>
        </div>

        {images.length > 1 && (
          <button
            type="button"
            className="product-lightbox__arrow product-lightbox__arrow--prev"
            aria-label="Предыдущее фото"
            onClick={() => step(-1)}
          >
            <ChevronLeft size={28} aria-hidden="true" />
          </button>
        )}

        <ZoomableImage
          key={image.id}
          ref={zoomRef}
          viewportClassName="product-lightbox__viewport"
          imageClassName="product-lightbox__image"
          src={image.url}
          alt={`${productName} — фото ${index + 1} из ${images.length}`}
          onSwipe={navigate}
          onBackgroundClick={onClose}
        />

        {images.length > 1 && (
          <button
            type="button"
            className="product-lightbox__arrow product-lightbox__arrow--next"
            aria-label="Следующее фото"
            onClick={() => step(1)}
          >
            <ChevronRight size={28} aria-hidden="true" />
          </button>
        )}

        <div className="product-lightbox__controls" aria-label="Управление масштабом фото">
          <button
            type="button"
            aria-label="Уменьшить фото"
            title="Уменьшить"
            onClick={() => zoomRef.current?.zoomOut()}
          >
            <Minus size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Сбросить масштаб"
            title="Сбросить масштаб"
            onClick={() => zoomRef.current?.reset()}
          >
            <RotateCcw size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Увеличить фото"
            title="Увеличить"
            onClick={() => zoomRef.current?.zoomIn()}
          >
            <Plus size={19} aria-hidden="true" />
          </button>
        </div>

        {images.length > 1 && (
          <div className="product-lightbox__thumbs" role="tablist" aria-label="Все фотографии товара">
            {images.map((item, imageIndex) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={imageIndex === index}
                aria-label={`Фото ${imageIndex + 1} из ${images.length}`}
                className={imageIndex === index ? 'is-active' : ''}
                onClick={() => {
                  zoomRef.current?.reset();
                  onNavigate(imageIndex);
                }}
              >
                <img src={item.cardUrl} alt="" loading="lazy" draggable={false} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
