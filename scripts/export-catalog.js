/**
 * Экспортирует текущий публичный каталог (категории, товары и их WebP-фотографии)
 * из рабочей базы data/steal.db в папку seed-snapshot/, чтобы при деплое на облачный
 * хостинг (например, Render Free без постоянного диска) витрина автоматически
 * поднималась с актуальными товарами владельца.
 *
 * Пароли администраторов, сессии и заказы покупателей НЕ экспортируются.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import {
  isOrderableStockStatus,
  productStockStatus,
  readColors,
  readSizes,
} from '../server/catalog.js';

const snapshotDir = config.snapshotDir;
const snapshotUploadsDir = path.join(snapshotDir, 'uploads');

const db = openDatabase(config.dbPath);

try {
  const categories = db
    .prepare('SELECT id, name, created_at AS createdAt FROM categories ORDER BY id ASC')
    .all();

  const categoryById = new Map(categories.map((cat) => [cat.id, cat.name]));

  const productRows = db
    .prepare(
      `SELECT id, slug, name, price, description, category_id, in_stock, stock_status, is_popular,
              sizes, colors, created_at, updated_at
       FROM products ORDER BY id ASC`,
    )
    .all();

  const imageRows = db
    .prepare(
      `SELECT product_id, filename, card_filename, width, height, position, is_main, color, created_at
       FROM product_images ORDER BY product_id ASC, position ASC, id ASC`,
    )
    .all();

  const imagesByProduct = new Map();
  for (const img of imageRows) {
    const list = imagesByProduct.get(img.product_id) ?? [];
    list.push({
      filename: path.basename(img.filename),
      cardFilename: path.basename(img.card_filename),
      width: img.width,
      height: img.height,
      position: img.position,
      isMain: Boolean(img.is_main),
      color: img.color,
      createdAt: img.created_at,
    });
    imagesByProduct.set(img.product_id, list);
  }

  const products = productRows.map((row) => {
    const stockStatus = productStockStatus(row);
    return {
      slug: row.slug,
      name: row.name,
      price: row.price,
      description: row.description,
      category: categoryById.get(row.category_id),
      inStock: isOrderableStockStatus(stockStatus),
      stockStatus,
      isPopular: Boolean(row.is_popular),
      sizes: readSizes(row.sizes),
      colors: readColors(row.colors),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      images: imagesByProduct.get(row.id) ?? [],
    };
  });

  await fs.mkdir(snapshotUploadsDir, { recursive: true });

  const neededFiles = new Set();
  for (const product of products) {
    for (const img of product.images) {
      neededFiles.add(img.filename);
      neededFiles.add(img.cardFilename);
    }
  }

  const existingFiles = await fs.readdir(snapshotUploadsDir);
  for (const file of existingFiles) {
    if (!neededFiles.has(file)) {
      await fs.rm(path.join(snapshotUploadsDir, file), { force: true });
    }
  }

  for (const file of neededFiles) {
    const src = path.join(config.uploadDir, file);
    const dest = path.join(snapshotUploadsDir, file);
    await fs.copyFile(src, dest);
  }

  const payload = {
    exportedAt: new Date().toISOString(),
    categories: categories.map((cat) => ({ name: cat.name, createdAt: cat.createdAt })),
    products,
  };

  await fs.writeFile(
    path.join(snapshotDir, 'catalog.json'),
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf8',
  );

  console.log(
    `[STEAL this.] Снимок каталога сохранён в seed-snapshot/: ${categories.length} категорий, ${products.length} товаров, ${neededFiles.size} файлов изображений.`,
  );
} finally {
  db.close();
}
