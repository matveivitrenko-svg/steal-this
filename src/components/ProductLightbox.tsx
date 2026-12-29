import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog';
import type { ProductImage } from '../types';

interface ProductLightboxProps {
  productName: string;
  images: ProductImage[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
}

interface PointerPosition {
  x: number;
  y: number;
}

interface PointerGesture {
  id: number;
  pointerType: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

export function ProductLightbox({
  productName,
  images,
  index,
  onNavigate,
  onClose,
}: ProductLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef(new Map<number, PointerPosition>());
  const gestureRef = useRef<PointerGesture | null>(null);
  const pinchRef = useRef<{ distance: number; zoom: number } | null>(null);
  const lastTapRef = useRef(0);
  const [zoom, setZoom] = useState(1);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const image = images[index];

  const close = useCallback(() => {
    pointersRef.current.clear();
    gestureRef.current = null;
    pinchRef.current = null;
    onClose();
  }, [onClose]);

  useDialog(dialogRef, true, close);

  const setZoomLevel = (next: number) => {
    const level = Math.min(4, Math.max(1, Math.round(next * 100) / 100));
    setZoom(level);
    if (level === 1) setOrigin({ x: 50, y: 50 });
  };

  const navigate = (delta: number) => {
    if (images.length < 2) return;
    setZoomLevel(1);
    lastTapRef.current = 0;
    onNavigate((index + delta + images.length) % images.length);
  };

  useEffect(() => {
    setZoomLevel(1);
    lastTapRef.current = 0;
  }, [index]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture may not be available in synthetic events or older browsers.
    }

    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size >= 2) {
      const [first, second] = Array.from(pointersRef.current.values());
      pinchRef.current = {
        distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
        zoom,
      };
      gestureRef.current = null;
      return;
    }

    gestureRef.current = {
      id: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = Array.from(pointersRef.current.values());

    if (points.length >= 2 && pinchRef.current) {
      const [first, second] = points;
      const rect = event.currentTarget.getBoundingClientRect();
      const midpointX = (first.x + second.x) / 2;
      const midpointY = (first.y + second.y) / 2;
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      setZoomLevel(pinchRef.current.zoom * (distance / pinchRef.current.distance));
      setOrigin({
        x: Math.min(100, Math.max(0, ((midpointX - rect.left) / rect.width) * 100)),
        y: Math.min(100, Math.max(0, ((midpointY - rect.top) / rect.height) * 100)),
      });
      return;
    }

    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId || zoom <= 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const scaleFactor = Math.max(0.25, zoom - 1);
    setOrigin({
      x: Math.min(100, Math.max(0, gesture.originX - ((event.clientX - gesture.startX) / rect.width / scaleFactor) * 100)),
      y: Math.min(100, Math.max(0, gesture.originY - ((event.clientY - gesture.startY) / rect.height / scaleFactor) * 100)),
    });
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerCount = pointersRef.current.size;
    const wasPinching = pointerCount > 1 || pinchRef.current !== null;
    pointersRef.current.delete(event.pointerId);
    if (wasPinching) {
      if (pointersRef.current.size < 2) pinchRef.current = null;
      gestureRef.current = null;
      return;
    }

    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    gestureRef.current = null;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    const moved = Math.hypot(deltaX, deltaY);

    if (moved >= 12) {
      if (zoom <= 1 && Math.abs(deltaX) > 54 && Math.abs(deltaX) > Math.abs(deltaY)) {
        navigate(deltaX < 0 ? 1 : -1);
      }
      return;
    }

    if (gesture.pointerType === 'touch') {
      const now = Date.now();
      if (now - lastTapRef.current < 320) {
        setZoomLevel(zoom > 1 ? 1 : 2);
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
      }
    } else if (gesture.pointerType === 'mouse') {
      setZoomLevel(zoom > 1 ? 1 : 2);
    }
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    gestureRef.current = null;
    pinchRef.current = null;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      navigate(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      navigate(-1);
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
          target.classList.contains('product-lightbox__dialog') ||
          target.classList.contains('product-lightbox__viewport')
        ) {
          close();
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
            onClick={close}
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
            onClick={() => navigate(-1)}
          >
            <ChevronLeft size={28} aria-hidden="true" />
          </button>
        )}

        <div
          className="product-lightbox__viewport"
          data-zoom={zoom}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handlePointerCancel}
        >
          <img
            className="product-lightbox__image"
            src={image.url}
            alt={`${productName} — фото ${index + 1} из ${images.length}`}
            draggable={false}
            style={{
              '--lightbox-scale': zoom,
              '--lightbox-origin-x': `${origin.x}%`,
              '--lightbox-origin-y': `${origin.y}%`,
            } as CSSProperties}
          />
        </div>

        {images.length > 1 && (
          <button
            type="button"
            className="product-lightbox__arrow product-lightbox__arrow--next"
            aria-label="Следующее фото"
            onClick={() => navigate(1)}
          >
            <ChevronRight size={28} aria-hidden="true" />
          </button>
        )}

        <div className="product-lightbox__controls" aria-label="Управление масштабом фото">
          <button
            type="button"
            aria-label="Уменьшить фото"
            title="Уменьшить"
            disabled={zoom <= 1}
            onClick={() => setZoomLevel(zoom - 0.5)}
          >
            <Minus size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Сбросить масштаб"
            title="Сбросить масштаб"
            onClick={() => setZoomLevel(1)}
          >
            <RotateCcw size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Увеличить фото"
            title="Увеличить"
            disabled={zoom >= 4}
            onClick={() => setZoomLevel(zoom + 0.5)}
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
                  setZoomLevel(1);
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
