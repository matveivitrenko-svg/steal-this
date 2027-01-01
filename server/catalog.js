import { HttpError } from './errors.js';

export const STOCK_STATUSES = ['in_stock', 'on_order', 'out_of_stock'];
export const AUTHENTICITY_STATUSES = ['', 'original', 'replica'];
export const MAX_MATERIAL_LENGTH = 500;
export const MAX_COLORS_FIELD_LENGTH = 300;

export function normalizeStockStatus(value) {
  return STOCK_STATUSES.includes(value) ? value : null;
}

export function isOrderableStockStatus(status) {
  return status !== 'out_of_stock';
}

export function productStockStatus(row) {
  return normalizeStockStatus(row?.stock_status) ?? (row?.in_stock ? 'in_stock' : 'out_of_stock');
}

export function stockStatusFromInput(raw) {
  if (raw?.stockStatus !== undefined && raw?.stockStatus !== null && raw?.stockStatus !== '') {
    return normalizeStockStatus(raw.stockStatus);
  }
  return raw?.inStock ? 'in_stock' : 'out_of_stock';
}

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugify(input) {
  const base = String(input || '')
    .toLowerCase()
    .split('')
    .map((char) => (char in TRANSLIT ? TRANSLIT[char] : char))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/g, '');
  return base || 'product';
}

export function uniqueSlug(db, name, excludeId = null) {
  const base = slugify(name);
  let candidate = base;
  let suffix = 2;
  const stmt = excludeId
    ? db.prepare('SELECT id FROM products WHERE slug = ? AND id <> ?')
    : db.prepare('SELECT id FROM products WHERE slug = ?');
  while (suffix < 1000) {
    const exists = excludeId ? stmt.get(candidate, excludeId) : stmt.get(candidate);
    if (!exists) return candidate;
    candidate = `${base}-${suffix++}`;
  }
  return `${base}-${Date.now()}`;
}

export function parseSizes(value) {
  let arr = [];
  if (Array.isArray(value)) arr = value;
  else if (typeof value === 'string' && value.trim()) arr = value.split(',');

  const result = [];
  for (const raw of arr) {
    if (typeof raw !== 'string' && typeof raw !== 'number') continue;
    const size = String(raw).trim().replace(/\s+/g, ' ');
    if (!size) continue;
    if (size.length > 16) {
      throw new HttpError(400, 'Название размера не должно быть длиннее 16 символов.', {
        sizes: 'Слишком длинное значение размера.',
      });
    }
    if (!result.includes(size)) result.push(size);
  }
  if (result.length > 24) {
    throw new HttpError(400, 'Укажите не более 24 размеров.', { sizes: 'Слишком много размеров.' });
  }
  return result;
}

export function readSizes(text) {
  try {
    const value = JSON.parse(text || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function parseColors(value) {
  let arr = [];
  if (Array.isArray(value)) {
    arr = value;
    const rawLength = value
      .filter((item) => typeof item === 'string' || typeof item === 'number')
      .map((item) => String(item))
      .join(', ').length;
    if (rawLength > MAX_COLORS_FIELD_LENGTH) {
      throw new HttpError(400, `Поле цветов не должно превышать ${MAX_COLORS_FIELD_LENGTH} символов.`, {
        colors: `Не более ${MAX_COLORS_FIELD_LENGTH} символов.`,
      });
    }
  } else if (typeof value === 'string' && value.trim()) {
    if (value.length > MAX_COLORS_FIELD_LENGTH) {
      throw new HttpError(400, `Поле цветов не должно превышать ${MAX_COLORS_FIELD_LENGTH} символов.`, {
        colors: `Не более ${MAX_COLORS_FIELD_LENGTH} символов.`,
      });
    }
    arr = value.split(',');
  }

  const result = [];
  const seen = new Set();
  for (const raw of arr) {
    if (typeof raw !== 'string' && typeof raw !== 'number') continue;
    const color = String(raw).trim().replace(/\s+/g, ' ');
    if (!color) continue;
    if (color.length > MAX_COLORS_FIELD_LENGTH) {
      throw new HttpError(400, `Название цвета не должно быть длиннее ${MAX_COLORS_FIELD_LENGTH} символов.`, {
        colors: `Слишком длинное значение цвета (максимум ${MAX_COLORS_FIELD_LENGTH}).`,
      });
    }
    const key = color.toLocaleLowerCase('ru-RU');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(color);
  }
  if (result.length > 16) {
    throw new HttpError(400, 'Укажите не более 16 цветов.', { colors: 'Слишком много цветов.' });
  }
  return result;
}

export function readColors(text) {
  try {
    const value = JSON.parse(text || '[]');
    return Array.isArray(value)
      ? value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
      : [];
  } catch {
    return [];
  }
}

function mapImages(rows) {
  return rows.map((img) => ({
    id: img.id,
    url: `/uploads/${img.filename}`,
    cardUrl: `/uploads/${img.card_filename}`,
    width: img.width,
    height: img.height,
    isMain: Boolean(img.is_main),
    color: typeof img.color === 'string' ? img.color : null,
  }));
}

export function serializeProduct(productRow, categoryName, imageRows) {
  const images = mapImages(imageRows);
  const main = images.find((img) => img.isMain) ?? images[0];
  const stockStatus = productStockStatus(productRow);
  return {
    id: productRow.id,
    slug: productRow.slug,
    name: productRow.name,
    brand: typeof productRow.brand === 'string' ? productRow.brand : '',
    authenticity: AUTHENTICITY_STATUSES.includes(productRow.authenticity) ? productRow.authenticity : '',
    price: productRow.price,
    description: productRow.description,
    material: typeof productRow.material === 'string' ? productRow.material : '',
    categoryId: productRow.category_id,
    categoryName,
    inStock: isOrderableStockStatus(stockStatus),
    stockStatus,
    isPopular: Boolean(productRow.is_popular),
    sizes: readSizes(productRow.sizes),
    colors: readColors(productRow.colors),
    createdAt: productRow.created_at,
    updatedAt: productRow.updated_at,
    images,
    mainImage: main?.cardUrl ?? '',
    mainImageFull: main?.url ?? '',
  };
}

export function listProducts(db) {
  const products = db
    .prepare(
      `SELECT p.*, c.name AS category_name
       FROM products p
       JOIN categories c ON c.id = p.category_id
       ORDER BY datetime(p.created_at) DESC, p.id DESC`,
    )
    .all();
  const images = db
    .prepare('SELECT * FROM product_images ORDER BY product_id ASC, position ASC, id ASC')
    .all();
  const byProduct = new Map();
  for (const image of images) {
    if (!byProduct.has(image.product_id)) byProduct.set(image.product_id, []);
    byProduct.get(image.product_id).push(image);
  }
  return products.map((row) => serializeProduct(row, row.category_name, byProduct.get(row.id) ?? []));
}

export function getProductById(db, id) {
  const row = db
    .prepare(
      `SELECT p.*, c.name AS category_name
       FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.id = ?`,
    )
    .get(id);
  if (!row) return null;
  const imageRows = db
    .prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY position ASC, id ASC')
    .all(id);
  return serializeProduct(row, row.category_name, imageRows);
}

export function getProductBySlug(db, slug) {
  const row = db
    .prepare(
      `SELECT p.*, c.name AS category_name
       FROM products p JOIN categories c ON c.id = p.category_id
       WHERE p.slug = ?`,
    )
    .get(slug);
  if (!row) return null;
  return getProductById(db, row.id);
}

export function listCategories(db) {
  return db
    .prepare(
      `SELECT c.id, c.name, c.created_at AS createdAt,
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS productCount
       FROM categories c
       ORDER BY c.name COLLATE NOCASE ASC, c.id ASC`,
    )
    .all();
}

export function findCategoryByName(db, name, excludeId = null) {
  const needle = name.toLocaleLowerCase('ru-RU').trim();
  const rows = excludeId
    ? db.prepare('SELECT id, name FROM categories WHERE id <> ?').all(excludeId)
    : db.prepare('SELECT id, name FROM categories').all();
  return rows.find((row) => row.name.toLocaleLowerCase('ru-RU').trim() === needle) ?? null;
}

export function validateCategoryName(raw) {
  const name = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 40) {
    throw new HttpError(422, 'Название категории должно быть от 2 до 40 символов.', {
      name: 'Введите от 2 до 40 символов.',
    });
  }
  return name;
}

export function validateProductInput(db, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpError(400, 'Некорректные данные товара.');
  }
  const fields = {};

  const name = typeof raw.name === 'string' ? raw.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 120) {
    fields.name = 'Название должно быть от 2 до 120 символов.';
  }

  const brand = typeof raw.brand === 'string' ? raw.brand.trim().replace(/\s+/g, ' ') : '';
  if (brand.length > 60) fields.brand = 'Бренд не должен превышать 60 символов.';
  const authenticity = typeof raw.authenticity === 'string' ? raw.authenticity : '';
  if (!AUTHENTICITY_STATUSES.includes(authenticity)) {
    fields.authenticity = 'Выберите «Оригинал», «Реплика» или оставьте значение пустым.';
  }

  const price = Number(raw.price);
  if (!Number.isInteger(price) || price < 1 || price > 10_000_000) {
    fields.price = 'Укажите целую цену от 1 до 10 000 000 $.';
  }

  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  if (description.length > 3000) {
    fields.description = 'Описание не должно превышать 3000 символов.';
  }

  const rawMaterial = typeof raw.material === 'string' ? raw.material : '';
  const material = rawMaterial.trim().replace(/\s+/g, ' ');
  if (rawMaterial.length > MAX_MATERIAL_LENGTH) {
    fields.material = `Материал не должен превышать ${MAX_MATERIAL_LENGTH} символов.`;
  }

  const categoryId = Number(raw.categoryId);
  const category = Number.isInteger(categoryId)
    ? db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)
    : null;
  if (!category) fields.categoryId = 'Выберите категорию.';

  let sizes = [];
  try {
    sizes = parseSizes(raw.sizes ?? []);
  } catch (error) {
    fields.sizes = error.message;
  }

  let colors = [];
  try {
    colors = parseColors(raw.colors ?? []);
  } catch (error) {
    fields.colors = error.message;
  }

  const stockStatus = stockStatusFromInput(raw);
  if (!stockStatus) {
    fields.stockStatus = 'Выберите статус: «В наличии», «Под заказ» или «Нет в наличии».';
  }

  if (Object.keys(fields).length > 0) {
    throw new HttpError(422, 'Проверьте правильность заполнения полей.', fields);
  }

  return {
    name,
    brand,
    authenticity,
    price,
    description,
    material,
    categoryId,
    stockStatus,
    inStock: isOrderableStockStatus(stockStatus),
    isPopular: Boolean(raw.isPopular),
    sizes,
    colors,
    colorsInput: colors.join(', '),
  };
}

export function parseImageRef(ref, label) {
  if (typeof ref !== 'string' || !/^(existing|new):\d+$/.test(ref)) {
    throw new HttpError(400, `Некорректная ссылка на изображение (${label}).`);
  }
  const [kind, rawIndex] = ref.split(':');
  const index = Number(rawIndex);
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new HttpError(400, `Некорректная ссылка на изображение (${label}).`);
  }
  return { kind, index, ref };
}
