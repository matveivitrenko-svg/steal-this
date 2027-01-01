import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Save,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { Toggle } from '../../components/Toggle';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';
import { cx, formatPrice } from '../../lib/format';
import { productStockStatus, STOCK_OPTIONS } from '../../lib/stock';
import type { AuthenticityStatus, Product, StockStatus } from '../../types';

const STOCK_DESCRIPTIONS: Record<StockStatus, string> = {
  in_stock: 'Покупатели смогут добавить товар в корзину и оформить заказ.',
  on_order: 'Товар можно заказать — привезём и отправим в течение 1–14 дней.',
  out_of_stock: 'Товар останется в каталоге с пометкой «Нет в наличии», покупка недоступна.',
};

const MAX_IMAGES = 50;
const MAX_IMAGE_MB = 12;
const MAX_IMAGE_BYTES = MAX_IMAGE_MB * 1024 * 1024;
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const FORM_ERROR_LABELS: Record<string, string> = {
  name: 'Название',
  price: 'Цена',
  categoryId: 'Категория',
  brand: 'Бренд',
  authenticity: 'Оригинальность',
  description: 'Описание',
  material: 'Материал',
  colors: 'Цвета',
  sizes: 'Размеры',
  images: 'Фотографии',
};

interface GalleryItem {
  key: string;
  kind: 'existing' | 'new';
  ref: string;
  url: string;
  id?: number;
  newIndex?: number;
  file?: File;
  color: string | null;
}

const inputId = (name: string) => `product-${name}`;

export default function AdminProductForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const productId = isEdit ? Number(id) : null;
  const navigate = useNavigate();
  const {
    products,
    categories,
    loading: storeLoading,
    error: storeError,
    refreshStore,
  } = useStore();
  const { showToast } = useToast();

  usePageTitle(isEdit ? 'Редактирование товара · Админ-панель' : 'Новый товар · Админ-панель');
  const product = useMemo(
    () => (productId ? products.find((item) => item.id === productId) : undefined),
    [products, productId],
  );

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [authenticity, setAuthenticity] = useState<AuthenticityStatus>('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [material, setMaterial] = useState('');
  const [sizesText, setSizesText] = useState('');
  const [colorsText, setColorsText] = useState('');
  const [stockStatus, setStockStatus] = useState<StockStatus>('in_stock');
  const [isPopular, setIsPopular] = useState(false);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [mainRef, setMainRef] = useState('');
  const [initialized, setInitialized] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const nextKeyRef = useRef(0);
  const nextNewIndexRef = useRef(0);
  const refreshedRef = useRef(false);

  useEffect(() => {
    if (refreshedRef.current) return;
    refreshedRef.current = true;
    void refreshStore({ silent: true });
  }, [refreshStore]);

  useEffect(
    () => () => {
      for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
    },
    [],
  );

  // Initialise the form once when editing an existing product.
  useEffect(() => {
    if (initialized) return;
    if (isEdit) {
      if (!product) return;
      setName(product.name);
      setBrand(product.brand ?? '');
      setAuthenticity(product.authenticity ?? '');
      setPrice(String(product.price));
      setCategoryId(String(product.categoryId));
      setDescription(product.description);
      setMaterial(product.material ?? '');
      setSizesText(product.sizes.join(', '));
      setColorsText(product.colors.join(', '));
      setStockStatus(productStockStatus(product));
      setIsPopular(product.isPopular);
      const items: GalleryItem[] = product.images.map((image) => ({
        key: `existing-${image.id}`,
        kind: 'existing',
        ref: `existing:${image.id}`,
        id: image.id,
        url: image.cardUrl,
        color: image.color ?? null,
      }));
      setGallery(items);
      const main = items.find((item) => product.images.find((image) => image.id === item.id)?.isMain);
      setMainRef(main?.ref ?? items[0]?.ref ?? '');
      setInitialized(true);
    } else if (categories.length > 0) {
      setCategoryId(String(categories[0].id));
      setInitialized(true);
    }
  }, [initialized, isEdit, product, categories]);

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setFormError(null);
  };

  const clearImageError = () => {
    setImageError(null);
    setFieldErrors((prev) => {
      if (!prev.images) return prev;
      const next = { ...prev };
      delete next.images;
      return next;
    });
    setFormError(null);
  };

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    clearImageError();

    const remaining = MAX_IMAGES - gallery.length;
    if (remaining <= 0) {
      setImageError(`У товара может быть не более ${MAX_IMAGES} фотографий.`);
      return;
    }

    const errors: string[] = [];
    const accepted: File[] = [];
    for (const file of incoming) {
      if (!ACCEPTED_TYPES.includes(file.type)) {
        errors.push(`«${file.name}» — неподдерживаемый формат. Нужен JPG, PNG, WebP или AVIF.`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`«${file.name}» — пустой файл.`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        errors.push(`«${file.name}» больше ${MAX_IMAGE_MB} МБ.`);
        continue;
      }
      if (accepted.length >= remaining) {
        errors.push(`Можно добавить ещё не более ${remaining} фото.`);
        break;
      }
      accepted.push(file);
    }

    if (accepted.length > 0) {
      const added: GalleryItem[] = accepted.map((file) => {
        const url = URL.createObjectURL(file);
        objectUrlsRef.current.push(url);
        const newIndex = nextNewIndexRef.current++;
        return {
          key: `new-${nextKeyRef.current++}`,
          kind: 'new',
          ref: `new:${newIndex}`,
          newIndex,
          file,
          url,
          color: null,
        };
      });
      setGallery([...gallery, ...added]);
      if (!mainRef) setMainRef(added[0].ref);
    }

    if (errors.length > 0) setImageError(errors.join(' '));
  };

  const handleFileInput = (files: FileList | null) => {
    if (!files) return;
    addFiles(Array.from(files));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files?.length) addFiles(Array.from(event.dataTransfer.files));
  };

  const removeImage = (item: GalleryItem) => {
    if (item.kind === 'new' && item.url.startsWith('blob:')) {
      URL.revokeObjectURL(item.url);
      objectUrlsRef.current = objectUrlsRef.current.filter((url) => url !== item.url);
    }
    const next = gallery.filter((entry) => entry.key !== item.key);
    setGallery(next);
    if (mainRef === item.ref) setMainRef(next[0]?.ref ?? '');
    clearImageError();
  };

  const moveImage = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= gallery.length) return;
    const next = [...gallery];
    [next[index], next[target]] = [next[target], next[index]];
    setGallery(next);
  };

  const validate = () => {
    const errors: Record<string, string> = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) errors.name = 'Укажите название (минимум 2 символа).';
    else if (trimmedName.length > 120) errors.name = 'Не более 120 символов.';

    const normalizedBrand = brand.trim().replace(/\s+/g, ' ');
    if (normalizedBrand.length > 60) errors.brand = 'Не более 60 символов.';

    const priceNumber = Number(price);
    if (!price.trim() || !Number.isInteger(priceNumber) || priceNumber < 1) {
      errors.price = 'Укажите целую цену больше нуля.';
    } else if (priceNumber > 10_000_000) {
      errors.price = 'Слишком большая цена.';
    }

    const category = Number(categoryId);
    if (!Number.isInteger(category) || !categories.some((item) => item.id === category)) {
      errors.categoryId = 'Выберите категорию.';
    }

    if (description.trim().length > 3000) errors.description = 'Не более 3000 символов.';

    const normalizedMaterial = material.trim().replace(/\s+/g, ' ');
    if (material.length > 500) errors.material = 'Не более 500 символов.';

    const sizes = sizesText
      .split(',')
      .map((size) => size.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    if (sizes.length > 24) errors.sizes = 'Не более 24 размеров.';
    else if (sizes.some((size) => size.length > 16)) errors.sizes = 'Каждый размер — не длиннее 16 символов.';

    const rawColors = colorsText
      .split(',')
      .map((color) => color.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
    const colors = rawColors.filter(
      (color, index, list) =>
        list.findIndex((other) => other.toLocaleLowerCase('ru-RU') === color.toLocaleLowerCase('ru-RU')) ===
        index,
    );
    if (colorsText.length > 300) errors.colors = 'Не более 300 символов суммарно.';
    else if (colors.length > 16) errors.colors = 'Не более 16 цветов.';
    else if (colors.some((color) => color.length > 300)) errors.colors = 'Каждый цвет — не длиннее 300 символов.';

    const hasColorAssignments = colors.length > 1 || gallery.some((item) => item.color);
    const mediaErrors: string[] = [];
    if (hasColorAssignments && colors.some((color) => !gallery.some((item) => item.color === color))) {
      const missingColors = colors.filter((color) => !gallery.some((item) => item.color === color));
      mediaErrors.push(`Привяжите хотя бы одну фотографию к каждому цвету: ${missingColors.join(', ')}.`);
    }

    if (gallery.length === 0) {
      mediaErrors.push('Добавьте хотя бы одну фотографию товара.');
    } else if (!mainRef || !gallery.some((item) => item.ref === mainRef)) {
      mediaErrors.push('Выберите главное фото — оно показывается в каталоге.');
    }
    if (mediaErrors.length > 0) {
      errors.images = mediaErrors.join(' ');
    }
    setImageError(mediaErrors.length > 0 ? mediaErrors.join(' ') : null);

    setFieldErrors(errors);
    return {
      errors,
      priceNumber,
      brand: normalizedBrand,
      material: normalizedMaterial,
      sizes: Array.from(new Set(sizes)),
      colors,
    };
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const { errors, priceNumber, brand: normalizedBrand, material: normalizedMaterial, sizes, colors } = validate();
    if (Object.keys(errors).length > 0) {
      setFormError('Проверьте выделенные поля и исправьте ошибки.');
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('[aria-invalid="true"], .media-error')?.focus();
      });
      return;
    }

    const newItems = gallery
      .filter((item) => item.kind === 'new')
      .sort((a, b) => (a.newIndex ?? 0) - (b.newIndex ?? 0));
    const newIndexMap = new Map<number, number>();
    newItems.forEach((item, index) => {
      if (item.newIndex !== undefined) newIndexMap.set(item.newIndex, index);
    });

    const refToOrderRef = (item: GalleryItem) =>
      item.kind === 'existing' ? `existing:${item.id}` : `new:${newIndexMap.get(item.newIndex ?? -1)}`;

    const orderRefs = gallery
      .map((item) => {
        const mapped = refToOrderRef(item);
        return mapped.endsWith('undefined') ? null : mapped;
      })
      .filter((ref): ref is string => Boolean(ref));
    const mainItem = gallery.find((item) => item.ref === mainRef);
    if (!mainItem) {
      setFormError('Выберите главное фото.');
      return;
    }
    const mappedMain = refToOrderRef(mainItem);

    const data = {
      name: name.trim(),
      brand: normalizedBrand,
      authenticity,
      price: priceNumber,
      categoryId: Number(categoryId),
      description: description.trim(),
      material: normalizedMaterial,
      sizes,
      colors,
      stockStatus,
      inStock: stockStatus !== 'out_of_stock',
      isPopular,
      imageOrder: orderRefs,
      imageColors: gallery.map((item) => (colors.includes(item.color ?? '') ? item.color : null)),
      mainRef: mappedMain,
    };

    const formData = new FormData();
    formData.append('data', JSON.stringify(data));
    for (const item of newItems) {
      if (item.file) formData.append('images', item.file, item.file.name);
    }

    setSubmitting(true);
    try {
      await api<Product>(isEdit ? `/api/admin/products/${productId}` : '/api/admin/products', {
        method: isEdit ? 'PUT' : 'POST',
        body: formData,
      });
      await refreshStore({ silent: true });
      showToast(isEdit ? 'Изменения сохранены' : 'Товар добавлен в каталог', { variant: 'success' });
      navigate('/admin');
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        if (error.fields) {
          const { images, ...rest } = error.fields;
          setFieldErrors(rest);
          if (images) setImageError(images);
        }
      } else {
        setFormError('Не удалось сохранить товар. Попробуйте ещё раз.');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  if (isEdit && storeLoading && !product) {
    return (
      <div className="admin-loader admin-loader--inline">
        <Loader2 size={24} className="spin" aria-hidden="true" />
        <span>Загружаем товар…</span>
      </div>
    );
  }

  if (isEdit && !product) {
    return (
      <div className="admin-page">
        <div className="admin-empty admin-empty--card">
          <AlertCircle size={30} aria-hidden="true" />
          <h3>{storeError ? 'Не удалось загрузить товар' : 'Товар не найден'}</h3>
          <p>{storeError ?? 'Возможно, он был удалён. Вернитесь к списку товаров.'}</p>
          <Link to="/admin" className="btn btn--dark">
            <ArrowLeft size={17} aria-hidden="true" />
            К списку товаров
          </Link>
        </div>
      </div>
    );
  }

  if (!isEdit && !initialized && storeLoading) {
    return (
      <div className="admin-loader admin-loader--inline">
        <Loader2 size={24} className="spin" aria-hidden="true" />
        <span>Подготовка формы…</span>
      </div>
    );
  }

  const remainingSlots = MAX_IMAGES - gallery.length;
  const noCategories = categories.length === 0;
  const previewPrice = Number(price);
  const configuredColors = colorsText
    .split(',')
    .map((color) => color.trim().replace(/\s+/g, ' '))
    .filter((color, index, list) =>
      color && list.findIndex((other) => other.toLocaleLowerCase('ru-RU') === color.toLocaleLowerCase('ru-RU')) === index,
    );

  return (
    <div className="admin-page admin-page--form">
      <header className="admin-head">
        <div>
          <Link to="/admin" className="admin-back">
            <ArrowLeft size={16} aria-hidden="true" />
            Все товары
          </Link>
          <h1 className="admin-title admin-title--form">
            <span className="admin-title__nowrap">
              {isEdit ? 'Редактировать товар' : 'Новый товар'}
              <span className="admin-title__dot">.</span>
            </span>
          </h1>
          <p className="admin-subtitle">
            {isEdit
              ? 'Обновите информацию, фотографии, цвета и наличие — изменения сразу появятся на витрине.'
              : 'Заполните карточку и загрузите фотографии. Товар появится в каталоге сразу после сохранения.'}
          </p>
        </div>
      </header>

      {formError && (
        <div className="alert alert--error admin-form-alert" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div className="admin-form-alert__content">
            <p>{formError}</p>
            {(Object.entries(fieldErrors).length > 0 || imageError) && (
              <ul className="admin-form-alert__list">
                {Object.entries(fieldErrors).map(([field, message]) => (
                  <li key={field}>
                    <b>{FORM_ERROR_LABELS[field] ?? 'Поле'}:</b> {message}
                  </li>
                ))}
                {imageError && !fieldErrors.images && (
                  <li>
                    <b>{FORM_ERROR_LABELS.images}:</b> {imageError}
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      )}

      {noCategories && (
        <div className="alert alert--warning admin-form-alert" role="status">
          <AlertCircle size={18} aria-hidden="true" />
          <span>
            Сначала создайте хотя бы одну категорию.{' '}
            <Link to="/admin/categories">Перейти к категориям</Link>
          </span>
        </div>
      )}

      <form className="pform" onSubmit={handleSubmit} noValidate>
        <div className="pform__grid">
          <div className="pform__col">
            <section className="panel">
              <div className="panel__head">
                <h2>Основное</h2>
                <span>Шаг 1</span>
              </div>
              <div className="panel__body pform__fields">
                <label className={cx('field', fieldErrors.name && 'has-error')}>
                  <span className="field__label">Название товара *</span>
                  <input
                    id={inputId('name')}
                    className="input"
                    type="text"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Например, Nike Air Force 1 '07 White"
                    maxLength={140}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? 'product-name-error' : undefined}
                  />
                  {fieldErrors.name ? (
                    <span className="field__error" id="product-name-error">
                      {fieldErrors.name}
                    </span>
                  ) : (
                    <span className="field__hint">{name.trim().length} / 120 символов</span>
                  )}
                </label>

                <div className="pform__row">
                  <label className={cx('field', fieldErrors.price && 'has-error')}>
                    <span className="field__label">Цена, $ *</span>
                    <div className="price-input">
                      <input
                        id={inputId('price')}
                        className="input"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={10_000_000}
                        step={1}
                        value={price}
                        onChange={(event) => {
                          setPrice(event.target.value);
                          clearFieldError('price');
                        }}
                        placeholder="89"
                        aria-invalid={Boolean(fieldErrors.price)}
                        aria-describedby={fieldErrors.price ? 'product-price-error' : undefined}
                      />
                      <span>$</span>
                    </div>
                    {fieldErrors.price ? (
                      <span className="field__error" id="product-price-error">
                        {fieldErrors.price}
                      </span>
                    ) : (
                      <span className="field__hint">
                        {previewPrice > 0 && Number.isFinite(previewPrice)
                          ? `На витрине: ${formatPrice(previewPrice)}`
                          : 'Целое число долларов'}
                      </span>
                    )}
                  </label>

                  <label className={cx('field', fieldErrors.categoryId && 'has-error')}>
                    <span className="field__label">Категория *</span>
                    <select
                      id={inputId('category')}
                      className="input select"
                      value={categoryId}
                      onChange={(event) => {
                        setCategoryId(event.target.value);
                        clearFieldError('categoryId');
                      }}
                      disabled={noCategories}
                      aria-invalid={Boolean(fieldErrors.categoryId)}
                    >
                      {noCategories && <option value="">Нет категорий</option>}
                      {categories.map((category) => (
                        <option key={category.id} value={String(category.id)}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.categoryId ? (
                      <span className="field__error">{fieldErrors.categoryId}</span>
                    ) : (
                      <span className="field__hint">
                        <Link to="/admin/categories" className="field__link">
                          Управлять категориями
                        </Link>
                      </span>
                    )}
                  </label>
                </div>
                <div className="pform__row">
                  <label className={cx('field', fieldErrors.brand && 'has-error')}>
                    <span className="field__label">Бренд</span>
                    <input
                      id={inputId('brand')}
                      className="input"
                      type="text"
                      value={brand}
                      onChange={(event) => {
                        setBrand(event.target.value);
                        clearFieldError('brand');
                      }}
                      placeholder="Например, Nike"
                      maxLength={60}
                      aria-invalid={Boolean(fieldErrors.brand)}
                    />
                    {fieldErrors.brand ? (
                      <span className="field__error">{fieldErrors.brand}</span>
                    ) : (
                      <span className="field__hint">Укажите бренд для поиска и фильтра каталога.</span>
                    )}
                  </label>
                  <label className={cx('field', fieldErrors.authenticity && 'has-error')}>
                    <span className="field__label">Оригинальность</span>
                    <select
                      id={inputId('authenticity')}
                      className="input select"
                      value={authenticity}
                      onChange={(event) => {
                        setAuthenticity(event.target.value as AuthenticityStatus);
                        clearFieldError('authenticity');
                      }}
                      aria-invalid={Boolean(fieldErrors.authenticity)}
                    >
                      <option value="">Не указано</option>
                      <option value="original">Оригинал</option>
                      <option value="replica">Реплика</option>
                    </select>
                    {fieldErrors.authenticity ? (
                      <span className="field__error">{fieldErrors.authenticity}</span>
                    ) : (
                      <span className="field__hint">Показываем метку только после вашего подтверждения.</span>
                    )}
                  </label>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel__head">
                <h2>Описание</h2>
                <span>Шаг 2</span>
              </div>
              <div className="panel__body">
                <label className={cx('field', fieldErrors.description && 'has-error')}>
                  <span className="field__label">Текст для карточки товара</span>
                  <textarea
                    id={inputId('description')}
                    className="input textarea"
                    rows={6}
                    value={description}
                    onChange={(event) => {
                      setDescription(event.target.value);
                      clearFieldError('description');
                    }}
                    placeholder="Особенности модели, советы по уходу и размеру…"
                    maxLength={3100}
                    aria-invalid={Boolean(fieldErrors.description)}
                  />
                  <span className={cx('field__hint', description.length > 3000 && 'is-over')}>
                    {description.length} / 3000 символов
                  </span>
                  {fieldErrors.description && (
                    <span className="field__error">{fieldErrors.description}</span>
                  )}
                </label>
                <label className={cx('field', fieldErrors.material && 'has-error')}>
                  <span className="field__label">Материал</span>
                  <input
                    id={inputId('material')}
                    className="input"
                    type="text"
                    value={material}
                    onChange={(event) => {
                      setMaterial(event.target.value);
                      clearFieldError('material');
                    }}
                    placeholder="Например, 100% хлопок, полиэстер, флис"
                    maxLength={500}
                    aria-invalid={Boolean(fieldErrors.material)}
                    aria-describedby={fieldErrors.material ? 'product-material-error' : undefined}
                  />
                  {fieldErrors.material ? (
                    <span className="field__error" id="product-material-error">
                      {fieldErrors.material}
                    </span>
                  ) : (
                    <span className="field__hint">{material.length} / 500 символов</span>
                  )}
                </label>
              </div>
            </section>

            <section className="panel">
              <div className="panel__head">
                <h2>Цвета, размеры и наличие</h2>
                <span>Шаг 3</span>
              </div>
              <div className="panel__body pform__fields">
                <label className={cx('field', fieldErrors.colors && 'has-error')}>
                  <span className="field__label">Доступные цвета</span>
                  <input
                    id={inputId('colors')}
                    className="input"
                    type="text"
                    value={colorsText}
                    onChange={(event) => {
                      const nextText = event.target.value;
                      const nextColors = nextText
                        .split(',')
                        .map((color) => color.trim().replace(/\s+/g, ' '))
                        .filter(Boolean);
                      setColorsText(nextText);
                      setGallery((current) =>
                        current.map((item) => ({
                          ...item,
                          color: item.color && nextColors.includes(item.color) ? item.color : null,
                        })),
                      );
                      clearFieldError('colors');
                      clearImageError();
                    }}
                    placeholder="Белый, Чёрный, Красный"
                    maxLength={300}
                    aria-invalid={Boolean(fieldErrors.colors)}
                  />
                  {fieldErrors.colors ? (
                    <span className="field__error">{fieldErrors.colors}</span>
                  ) : (
                    <span className="field__hint">
                      {colorsText.length} / 300 символов. Через запятую; покупатель выберет цвет, а фото можно
                      связать с ним ниже.
                    </span>
                  )}
                </label>

                <label className={cx('field', fieldErrors.sizes && 'has-error')}>
                  <span className="field__label">Доступные размеры</span>
                  <input
                    id={inputId('sizes')}
                    className="input"
                    type="text"
                    value={sizesText}
                    onChange={(event) => {
                      setSizesText(event.target.value);
                      clearFieldError('sizes');
                    }}
                    placeholder="S, M, L, XL или 40, 41, 42, 43"
                    aria-invalid={Boolean(fieldErrors.sizes)}
                  />
                  {fieldErrors.sizes ? (
                    <span className="field__error">{fieldErrors.sizes}</span>
                  ) : (
                    <span className="field__hint">
                      Через запятую. Оставьте пустым, если у товара нет размеров (аксессуары).
                    </span>
                  )}
                </label>

                <div className="toggle-list">
                  <div className="toggle-row toggle-row--stock">
                    <div>
                      <b>Наличие</b>
                      <span id={inputId('stock-desc')}>{STOCK_DESCRIPTIONS[stockStatus]}</span>
                    </div>
                    <fieldset className="stock-choice" aria-describedby={inputId('stock-desc')}>
                      <legend className="sr-only">Статус наличия товара</legend>
                      {STOCK_OPTIONS.map((option) => {
                        const active = stockStatus === option.value;
                        return (
                          <label
                            key={option.value}
                            className={cx(
                              'stock-choice__option',
                              `stock-choice__option--${option.value}`,
                              active && 'is-active',
                            )}
                          >
                            <input
                              type="radio"
                              name="stockStatus"
                              value={option.value}
                              checked={active}
                              onChange={() => setStockStatus(option.value)}
                            />
                            <span className="stock-choice__dot" aria-hidden="true" />
                            <span className="stock-choice__label">{option.label}</span>
                            {active && (
                              <Check
                                className="stock-choice__check"
                                size={14}
                                strokeWidth={3}
                                aria-hidden="true"
                              />
                            )}
                          </label>
                        );
                      })}
                    </fieldset>
                  </div>
                  <div className="toggle-row">
                    <div>
                      <b>Популярное</b>
                      <span>Товар попадёт в подборку «Популярное» на главной странице.</span>
                    </div>
                    <Toggle
                      checked={isPopular}
                      onChange={setIsPopular}
                      label="Популярный товар"
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>

          <div className="pform__col pform__col--media">
            <section className="panel panel--media">
              <div className="panel__head">
                <h2>Фотографии</h2>
                <span className={cx('media-count', gallery.length >= MAX_IMAGES && 'is-full')}>
                  {gallery.length} / {MAX_IMAGES}
                </span>
              </div>
              <div className="panel__body">
                <div className="media-hint">
                  <Star size={16} aria-hidden="true" />
                  <p>
                    <b>Звезда</b> отмечает главное фото — только оно показывается в каталоге. Все
                    фотографии видны в карточке товара. Стрелками меняйте порядок.
                  </p>
                </div>

                <div
                  className={cx(
                    'media-drop',
                    dragActive && 'is-drag',
                    gallery.length >= MAX_IMAGES && 'is-full',
                    imageError && 'has-error',
                  )}
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (remainingSlots > 0) setDragActive(true);
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget === event.target) setDragActive(false);
                    else if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragActive(false);
                    }
                  }}
                  onDrop={handleDrop}
                >
                  <input
                    ref={fileInputRef}
                    id={inputId('images')}
                    className="sr-only"
                    type="file"
                    accept={ACCEPTED_TYPES.join(',')}
                    multiple
                    onChange={(event) => handleFileInput(event.target.files)}
                    disabled={remainingSlots <= 0 || submitting}
                    tabIndex={-1}
                  />
                  <UploadCloud size={26} strokeWidth={1.6} aria-hidden="true" />
                  <div className="media-drop__text">
                    <b>
                      {remainingSlots > 0
                        ? 'Перетащите фото сюда или выберите файлы'
                        : 'Загружен максимум фотографий'}
                    </b>
                    <span>
                      JPG, PNG, WebP или AVIF · до {MAX_IMAGE_MB} МБ · можно выбрать несколько
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={remainingSlots <= 0 || submitting}
                  >
                    <ImagePlus size={17} aria-hidden="true" />
                    Добавить фото
                  </button>
                </div>

                {imageError && (
                  <p className="media-error" role="alert" tabIndex={-1}>
                    <AlertCircle size={16} aria-hidden="true" />
                    {imageError}
                  </p>
                )}

                {gallery.length > 0 ? (
                  <ul className="media-grid" aria-label="Фотографии товара">
                    {gallery.map((item, index) => {
                      const isMain = item.ref === mainRef;
                      return (
                        <li
                          key={item.key}
                          className={cx('media-tile', isMain && 'is-main')}
                          data-testid="media-tile"
                        >
                          <div className="media-tile__img">
                            <img src={item.url} alt={`Фото ${index + 1}`} draggable={false} />
                            {isMain && (
                              <span className="media-tile__main">
                                <Star size={12} fill="currentColor" aria-hidden="true" />
                                Главное
                              </span>
                            )}
                            {item.kind === 'new' && (
                              <span className="media-tile__new">Новое</span>
                            )}
                            <span className="media-tile__num">{String(index + 1).padStart(2, '0')}</span>
                          </div>
                          <div className="media-tile__bar">
                            <button
                              type="button"
                              className={cx('media-tile__btn', isMain && 'is-active')}
                              onClick={() => setMainRef(item.ref)}
                              aria-label={
                                isMain
                                  ? `Фото ${index + 1} уже главное`
                                  : `Сделать фото ${index + 1} главным`
                              }
                              title={isMain ? 'Главное фото' : 'Сделать главным'}
                              aria-pressed={isMain}
                            >
                              <Star size={15} fill={isMain ? 'currentColor' : 'none'} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="media-tile__btn"
                              onClick={() => moveImage(index, -1)}
                              disabled={index === 0}
                              aria-label={`Переместить фото ${index + 1} влево`}
                              title="Левее"
                            >
                              <ChevronLeft size={17} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="media-tile__btn"
                              onClick={() => moveImage(index, 1)}
                              disabled={index === gallery.length - 1}
                              aria-label={`Переместить фото ${index + 1} вправо`}
                              title="Правее"
                            >
                              <ChevronRight size={17} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="media-tile__btn media-tile__btn--danger"
                              onClick={() => removeImage(item)}
                              aria-label={`Удалить фото ${index + 1}`}
                              title="Удалить"
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          </div>
                          {configuredColors.length > 0 && (
                            <label className="media-tile__color">
                              <span>Цвет фото</span>
                              <select
                                className="input"
                                value={configuredColors.includes(item.color ?? '') ? item.color ?? '' : ''}
                                onChange={(event) => {
                                  const color = event.target.value || null;
                                  setGallery((current) =>
                                    current.map((entry) =>
                                      entry.key === item.key ? { ...entry, color } : entry,
                                    ),
                                  );
                                  clearImageError();
                                }}
                                aria-label={`Цвет фотографии ${index + 1}`}
                              >
                                <option value="">Для всех цветов</option>
                                {configuredColors.map((color) => (
                                  <option key={color} value={color}>{color}</option>
                                ))}
                              </select>
                            </label>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="media-empty">
                    <ImagePlus size={26} strokeWidth={1.5} aria-hidden="true" />
                    <p>Фотографий пока нет. Добавьте хотя бы одну — без неё товар не сохранить.</p>
                  </div>
                )}

                <p className="media-foot">
                  Большие изображения автоматически сжимаются в WebP и оптимизируются для быстрой
                  загрузки на сайте.
                </p>
              </div>
            </section>

            <div className="pform__submit pform__submit--desktop">
              <Link to="/admin" className="btn btn--ghost btn--lg">
                <X size={18} aria-hidden="true" />
                Отмена
              </Link>
              <button
                type="submit"
                className="btn btn--dark btn--lg"
                disabled={submitting || noCategories}
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="spin" aria-hidden="true" />
                    Сохраняем…
                  </>
                ) : (
                  <>
                    <Save size={18} aria-hidden="true" />
                    {isEdit ? 'Сохранить изменения' : 'Добавить товар'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="pform__submit pform__submit--mobile">
          <Link to="/admin" className="btn btn--ghost btn--lg">
            Отмена
          </Link>
          <button type="submit" className="btn btn--dark btn--lg" disabled={submitting || noCategories}>
            {submitting ? (
              <>
                <Loader2 size={18} className="spin" aria-hidden="true" />
                Сохраняем…
              </>
            ) : (
              <>
                <Save size={18} aria-hidden="true" />
                {isEdit ? 'Сохранить' : 'Добавить товар'}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
