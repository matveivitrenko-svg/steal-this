import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

interface Point {
  x: number;
  y: number;
}

interface Transform {
  scale: number;
  x: number;
  y: number;
}

interface ImageBounds {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

interface PointerInfo extends Point {
  pointerType: string;
  startX: number;
  startY: number;
  previousX: number;
  previousY: number;
  previousTime: number;
  velocityX: number;
  velocityY: number;
  moved: boolean;
}

interface PinchInfo {
  distance: number;
  scale: number;
  imagePoint: Point;
}

export interface ZoomableImageHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
  panBy: (x: number, y: number) => void;
  getScale: () => number;
}

interface ZoomableImageProps {
  src: string;
  alt: string;
  imageClassName?: string;
  viewportClassName?: string;
  onLoad?: () => void;
  onActivate?: () => void;
  onBackgroundClick?: () => void;
  onSwipe?: (direction: -1 | 1) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const SCALE_STEP = 0.5;
const ZOOM_DURATION = 190;
const TOUCH_DOUBLE_TAP_MS = 320;

const distanceBetween = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const ZoomableImage = forwardRef<ZoomableImageHandle, ZoomableImageProps>(
  function ZoomableImage(
    {
      src,
      alt,
      imageClassName,
      viewportClassName,
      onLoad,
      onActivate,
      onBackgroundClick,
      onSwipe,
    },
    forwardedRef,
  ) {
    const viewportRef = useRef<HTMLDivElement>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const boundsRef = useRef<ImageBounds | null>(null);
    const transformRef = useRef<Transform>({ scale: 1, x: 0, y: 0 });
    const pointersRef = useRef(new Map<number, PointerInfo>());
    const pinchRef = useRef<PinchInfo | null>(null);
    const lastTapRef = useRef(0);
    const suppressClickRef = useRef(false);
    const drawFrameRef = useRef<number | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const inertiaFrameRef = useRef<number | null>(null);
    const onSwipeRef = useRef(onSwipe);
    const onActivateRef = useRef(onActivate);
    const onBackgroundClickRef = useRef(onBackgroundClick);
    const onLoadRef = useRef(onLoad);
    const loadedSourceRef = useRef('');

    onSwipeRef.current = onSwipe;
    onActivateRef.current = onActivate;
    onBackgroundClickRef.current = onBackgroundClick;
    onLoadRef.current = onLoad;

    const writeTransform = useCallback((transform: Transform) => {
      const applied = {
        ...transform,
        scale: Math.round(transform.scale * 100) / 100,
      };
      transformRef.current = applied;
      const image = imageRef.current;
      const viewport = viewportRef.current;
      if (!image || !viewport) return;

      image.style.transform =
        `translate3d(${applied.x}px, ${applied.y}px, 0) scale(${applied.scale})`;
      viewport.dataset.zoom = String(applied.scale);
    }, []);

    const scheduleDraw = useCallback(() => {
      if (drawFrameRef.current !== null) return;
      drawFrameRef.current = window.requestAnimationFrame(() => {
        drawFrameRef.current = null;
        writeTransform(transformRef.current);
      });
    }, [writeTransform]);

    const queueTransform = useCallback(
      (transform: Transform) => {
        transformRef.current = transform;
        scheduleDraw();
      },
      [scheduleDraw],
    );

    const cancelMotion = useCallback(() => {
      if (animationFrameRef.current !== null) {
        window.cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      if (inertiaFrameRef.current !== null) {
        window.cancelAnimationFrame(inertiaFrameRef.current);
        inertiaFrameRef.current = null;
      }
    }, []);

    const constrain = useCallback((transform: Transform): Transform => {
      const bounds = boundsRef.current;
      if (!bounds || transform.scale <= MIN_SCALE) {
        return { scale: MIN_SCALE, x: 0, y: 0 };
      }

      const minX = Math.min(0, bounds.viewportWidth - bounds.left - bounds.width * transform.scale);
      const maxX = Math.max(0, -bounds.left);
      const minY = Math.min(0, bounds.viewportHeight - bounds.top - bounds.height * transform.scale);
      const maxY = Math.max(0, -bounds.top);
      return {
        scale: clamp(transform.scale, MIN_SCALE, MAX_SCALE),
        x: clamp(transform.x, minX, maxX),
        y: clamp(transform.y, minY, maxY),
      };
    }, []);

    const animateTo = useCallback(
      (target: Transform, duration = ZOOM_DURATION) => {
        cancelMotion();
        const from = { ...transformRef.current };
        const to = constrain(target);
        const startedAt = performance.now();

        const tick = (now: number) => {
          const progress = clamp((now - startedAt) / duration, 0, 1);
          const eased = 1 - (1 - progress) ** 3;
          writeTransform({
            scale: from.scale + (to.scale - from.scale) * eased,
            x: from.x + (to.x - from.x) * eased,
            y: from.y + (to.y - from.y) * eased,
          });
          if (progress < 1) {
            animationFrameRef.current = window.requestAnimationFrame(tick);
          } else {
            animationFrameRef.current = null;
            writeTransform(to);
          }
        };

        animationFrameRef.current = window.requestAnimationFrame(tick);
      },
      [cancelMotion, constrain, writeTransform],
    );

    const zoomAt = useCallback(
      (nextScale: number, point?: Point) => {
        const bounds = boundsRef.current;
        if (!bounds) return;
        const current = transformRef.current;
        const scale = clamp(nextScale, MIN_SCALE, MAX_SCALE);
        if (scale === MIN_SCALE) {
          animateTo({ scale: MIN_SCALE, x: 0, y: 0 });
          return;
        }

        const anchor = point ?? {
          x: bounds.viewportWidth / 2,
          y: bounds.viewportHeight / 2,
        };
        const imagePoint = {
          x: (anchor.x - bounds.left - current.x) / current.scale,
          y: (anchor.y - bounds.top - current.y) / current.scale,
        };
        animateTo({
          scale,
          x: anchor.x - bounds.left - imagePoint.x * scale,
          y: anchor.y - bounds.top - imagePoint.y * scale,
        });
      },
      [animateTo],
    );

    const reset = useCallback(() => {
      lastTapRef.current = 0;
      animateTo({ scale: MIN_SCALE, x: 0, y: 0 });
    }, [animateTo]);

    const zoomIn = useCallback(() => {
      zoomAt(transformRef.current.scale + SCALE_STEP);
    }, [zoomAt]);

    const zoomOut = useCallback(() => {
      zoomAt(transformRef.current.scale - SCALE_STEP);
    }, [zoomAt]);

    const panBy = useCallback(
      (x: number, y: number) => {
        const current = transformRef.current;
        if (current.scale <= MIN_SCALE) return;
        animateTo({ ...current, x: current.x + x, y: current.y + y }, 150);
      },
      [animateTo],
    );

    useImperativeHandle(
      forwardedRef,
      () => ({
        zoomIn,
        zoomOut,
        reset,
        panBy,
        getScale: () => transformRef.current.scale,
      }),
      [panBy, reset, zoomIn, zoomOut],
    );

    const measureImage = useCallback(() => {
      const viewport = viewportRef.current;
      const image = imageRef.current;
      if (!viewport || !image || !image.naturalWidth || !image.naturalHeight) return;

      const viewportWidth = viewport.clientWidth;
      const viewportHeight = viewport.clientHeight;
      if (!viewportWidth || !viewportHeight) return;
      const fit = Math.min(
        viewportWidth / image.naturalWidth,
        viewportHeight / image.naturalHeight,
      );
      const width = image.naturalWidth * fit;
      const height = image.naturalHeight * fit;
      const left = (viewportWidth - width) / 2;
      const top = (viewportHeight - height) / 2;

      image.style.width = `${width}px`;
      image.style.height = `${height}px`;
      image.style.left = `${left}px`;
      image.style.top = `${top}px`;
      boundsRef.current = { left, top, width, height, viewportWidth, viewportHeight };
      writeTransform(constrain(transformRef.current));
      if (loadedSourceRef.current !== src) {
        loadedSourceRef.current = src;
        onLoadRef.current?.();
      }
    }, [constrain, src, writeTransform]);

    useEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const observer = new ResizeObserver(measureImage);
      observer.observe(viewport);
      measureImage();
      return () => observer.disconnect();
    }, [measureImage, src]);

    useEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const handleWheel = (event: WheelEvent) => {
        event.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const scale = transformRef.current.scale * Math.exp(-event.deltaY * 0.002);
        zoomAt(scale, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      };
      viewport.addEventListener('wheel', handleWheel, { passive: false });
      return () => viewport.removeEventListener('wheel', handleWheel);
    }, [zoomAt]);

    useEffect(
      () => () => {
        cancelMotion();
        if (drawFrameRef.current !== null) window.cancelAnimationFrame(drawFrameRef.current);
      },
      [cancelMotion],
    );

    const pointFromEvent = (event: { clientX: number; clientY: number }): Point => {
      const rect = viewportRef.current?.getBoundingClientRect();
      return rect
        ? { x: event.clientX - rect.left, y: event.clientY - rect.top }
        : { x: 0, y: 0 };
    };

    const startInertia = (velocityX: number, velocityY: number) => {
      if (Math.hypot(velocityX, velocityY) < 0.8) return;
      let vx = velocityX;
      let vy = velocityY;
      const tick = () => {
        const current = transformRef.current;
        const next = constrain({
          ...current,
          x: current.x + vx,
          y: current.y + vy,
        });
        if (next.x === current.x) vx = 0;
        if (next.y === current.y) vy = 0;
        writeTransform(next);
        vx *= 0.9;
        vy *= 0.9;
        if (Math.hypot(vx, vy) > 0.15) {
          inertiaFrameRef.current = window.requestAnimationFrame(tick);
        } else {
          inertiaFrameRef.current = null;
        }
      };
      inertiaFrameRef.current = window.requestAnimationFrame(tick);
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      suppressClickRef.current = false;
      cancelMotion();

      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional in synthetic events and older browsers.
      }

      const point = pointFromEvent(event);
      const now = event.timeStamp;
      pointersRef.current.set(event.pointerId, {
        ...point,
        pointerType: event.pointerType,
        startX: point.x,
        startY: point.y,
        previousX: point.x,
        previousY: point.y,
        previousTime: now,
        velocityX: 0,
        velocityY: 0,
        moved: false,
      });
      if (pointersRef.current.size >= 2) {
        const [first, second] = Array.from(pointersRef.current.values());
        const midpoint = {
          x: (first.x + second.x) / 2,
          y: (first.y + second.y) / 2,
        };
        const current = transformRef.current;
        const bounds = boundsRef.current;
        if (bounds) {
          pinchRef.current = {
            distance: Math.max(1, distanceBetween(first, second)),
            scale: current.scale,
            imagePoint: {
              x: (midpoint.x - bounds.left - current.x) / current.scale,
              y: (midpoint.y - bounds.top - current.y) / current.scale,
            },
          };
        }
      }
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      const pointer = pointersRef.current.get(event.pointerId);
      if (!pointer) return;
      const point = pointFromEvent(event);
      const now = event.timeStamp;
      pointer.x = point.x;
      pointer.y = point.y;

      const pointers = Array.from(pointersRef.current.values());
      const bounds = boundsRef.current;
      if (pointers.length >= 2 && pinchRef.current && bounds) {
        const [first, second] = pointers;
        const midpoint = {
          x: (first.x + second.x) / 2,
          y: (first.y + second.y) / 2,
        };
        const scale = clamp(
          pinchRef.current.scale *
            (distanceBetween(first, second) / pinchRef.current.distance),
          MIN_SCALE,
          MAX_SCALE,
        );
        const target =
          scale <= MIN_SCALE
            ? { scale: MIN_SCALE, x: 0, y: 0 }
            : {
                scale,
                x: midpoint.x - bounds.left - pinchRef.current.imagePoint.x * scale,
                y: midpoint.y - bounds.top - pinchRef.current.imagePoint.y * scale,
              };
        queueTransform(constrain(target));
        first.moved = true;
        second.moved = true;
        suppressClickRef.current = true;
        return;
      }

      const dx = point.x - pointer.previousX;
      const dy = point.y - pointer.previousY;
      const dt = Math.max(1, now - pointer.previousTime);
      if (Math.hypot(point.x - pointer.startX, point.y - pointer.startY) >= 6) {
        pointer.moved = true;
        suppressClickRef.current = true;
      }

      if (transformRef.current.scale > MIN_SCALE && pointer.moved) {
        const current = transformRef.current;
        queueTransform(
          constrain({
            ...current,
            x: current.x + dx,
            y: current.y + dy,
          }),
        );
        pointer.velocityX = (dx / dt) * 16;
        pointer.velocityY = (dy / dt) * 16;
      }

      pointer.previousX = point.x;
      pointer.previousY = point.y;
      pointer.previousTime = now;
    };

    const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      const pointer = pointersRef.current.get(event.pointerId);
      if (!pointer) return;
      const point = pointFromEvent(event);
      pointersRef.current.delete(event.pointerId);

      if (pinchRef.current) {
        if (pointersRef.current.size < 2) pinchRef.current = null;
        suppressClickRef.current = true;
        return;
      }

      if (pointer.moved) {
        if (
          transformRef.current.scale <= MIN_SCALE &&
          Math.abs(point.x - pointer.startX) >= 54 &&
          Math.abs(point.x - pointer.startX) > Math.abs(point.y - pointer.startY)
        ) {
          onSwipeRef.current?.(point.x < pointer.startX ? 1 : -1);
        } else if (transformRef.current.scale > MIN_SCALE) {
          startInertia(pointer.velocityX, pointer.velocityY);
        }
        return;
      }

      if (pointer.pointerType === 'touch') {
        const now = Date.now();
        if (now - lastTapRef.current < TOUCH_DOUBLE_TAP_MS) {
          if (transformRef.current.scale > MIN_SCALE) {
            reset();
          } else {
            zoomAt(2, point);
          }
          lastTapRef.current = 0;
        } else {
          lastTapRef.current = now;
        }
      }
    };

    const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
      event.stopPropagation();
      pointersRef.current.delete(event.pointerId);
      pinchRef.current = null;
    };

    const handleDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (transformRef.current.scale > MIN_SCALE) reset();
      else zoomAt(2, pointFromEvent(event));
    };

    const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
      event.stopPropagation();
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      if (onActivateRef.current) onActivateRef.current();
      else if (event.target === viewportRef.current) onBackgroundClickRef.current?.();
    };

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        if (!onActivateRef.current) return;
        event.preventDefault();
        onActivateRef.current();
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomIn();
      } else if (event.key === '-') {
        event.preventDefault();
        zoomOut();
      } else if (event.key === '0') {
        event.preventDefault();
        reset();
      } else if (
        transformRef.current.scale > MIN_SCALE &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
      ) {
        event.preventDefault();
        event.stopPropagation();
        const distance = event.shiftKey ? 100 : 40;
        const current = transformRef.current;
        const next = {
          ...current,
          x: current.x + (event.key === 'ArrowLeft' ? distance : event.key === 'ArrowRight' ? -distance : 0),
          y: current.y + (event.key === 'ArrowUp' ? distance : event.key === 'ArrowDown' ? -distance : 0),
        };
        queueTransform(constrain(next));
      }
    };

    return (
      <div
        ref={viewportRef}
        className={viewportClassName}
        data-zoom="1"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
        onDoubleClick={handleDoubleClick}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role={onActivate ? 'button' : 'group'}
        tabIndex={0}
        aria-label={onActivate ? `Открыть фото крупно: ${alt}` : alt}
      >
        <img
          ref={imageRef}
          src={src}
          alt={alt}
          className={imageClassName}
          draggable={false}
          style={{ transformOrigin: '0 0' } as CSSProperties}
          onLoad={measureImage}
          onDragStart={(event) => event.preventDefault()}
        />
      </div>
    );
  },
);
