import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HttpError } from './errors.js';
import { createExchangeRateService } from './currency.js';
import { createCountryResolver } from './geo.js';
import { currencyForCountry } from '../shared/currency.js';
import { saveUploadedImages, deleteImageFiles } from './images.js';
import {
  listProducts,
  getProductById,
  getProductBySlug,
  listCategories,
  findCategoryByName,
  validateCategoryName,
  validateProductInput,
  readColors,
  parseImageRef,
  uniqueSlug,
  normalizeStockStatus,
  productStockStatus,
  isOrderableStockStatus,
} from './catalog.js';
import {
  SESSION_COOKIE,
  verifyCredentials,
  createSession,
  destroySession,
  getSessionAdmin,
  sessionCookieOptions,
  clearSessionCookie,
  requireAdmin,
  consumePasswordResetToken,
  validatePassword,
  PASSWORD_MIN_LENGTH,
} from './auth.js';

const ORDER_STATUSES = ['new', 'confirmed', 'shipped', 'done', 'cancelled'];
const UPLOAD_MIME = /^image\/(jpeg|png|webp|avif)$/;

function parseJsonField(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'Некорректные данные формы.');
  try {
    return JSON.parse(value);
  } catch {
    throw new HttpError(400, 'Некорректные данные формы.');
  }
}

function boundedMemoryStorage(maxTotalBytes) {
  return {
    _handleFile(req, file, callback) {
      const chunks = [];
      let size = 0;
      let finished = false;
      file.stream.on('data', (chunk) => {
        if (finished) return;
        size += chunk.length;
        req.uploadedImageBytes = (req.uploadedImageBytes ?? 0) + chunk.length;
        if (req.uploadedImageBytes > maxTotalBytes) {
          finished = true;
          chunks.length = 0;
          callback(new HttpError(413, 'Суммарный размер фотографий в одном запросе превышен (максимум 120 МБ).'));
          return;
        }
        chunks.push(chunk);
      });
      file.stream.on('error', (error) => {
        if (finished) return;
        finished = true;
        callback(error);
      });
      file.stream.on('end', () => {
        if (finished) return;
        finished = true;
        callback(null, { buffer: Buffer.concat(chunks, size), size });
      });
    },
    _removeFile(_req, file, callback) {
      delete file.buffer;
      callback(null);
    },
  };
}

function parseImageOrder(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(422, 'Добавьте хотя бы одну фотографию товара.', {
      images: 'Нужно хотя бы одно фото.',
    });
  }
  return raw.map((ref, index) => parseImageRef(ref, `порядок фото #${index + 1}`));
}

function parseImageColors(raw, order, colors, existingImages = []) {
  const provided = raw !== undefined;
  if (provided && (!Array.isArray(raw) || raw.length !== order.length)) {
    throw new HttpError(422, 'Цвета фотографий не совпадают с их порядком.', {
      images: 'Обновите привязку цветов к фотографиям.',
    });
  }
  const existingById = new Map(existingImages.map((image) => [image.id, image.color ?? null]));
  const imageColors = order.map((ref, index) => {
    const color = provided
      ? raw[index]
      : ref.kind === 'existing' && colors.includes(existingById.get(ref.index))
        ? existingById.get(ref.index)
        : null;
    if (color !== null && (typeof color !== 'string' || !colors.includes(color))) {
      throw new HttpError(422, 'Фотографии можно привязать только к доступным цветам товара.', {
        colors: 'Выберите доступный цвет или общий вариант для каждой фотографии.',
      });
    }
    return color;
  });
  if ((colors.length > 1 || imageColors.some(Boolean)) && colors.some((color) => !imageColors.includes(color))) {
    throw new HttpError(422, 'Привяжите к каждому цвету хотя бы одну фотографию.', {
      images: 'Для каждого цвета нужна хотя бы одна фотография.',
    });
  }
  return imageColors;
}

function filesWithoutOrderReferences(db, images) {
  const referenced = new Set(
    db
      .prepare("SELECT image_url FROM order_items WHERE image_url <> ''")
      .all()
      .map((row) => path.basename(row.image_url)),
  );
  return images.map((image) => ({
    filename: referenced.has(path.basename(image.filename ?? '')) ? null : image.filename,
    card_filename: referenced.has(path.basename(image.card_filename ?? ''))
      ? null
      : image.card_filename,
  }));
}

function serializeOrder(db, orderRow) {
  const items = db
    .prepare(
      `SELECT id, product_id AS productId, product_name AS productName, size, color,
              image_id AS imageId, image_url AS image, price, quantity
       FROM order_items WHERE order_id = ? ORDER BY id ASC`,
    )
    .all(orderRow.id);
  return {
    id: orderRow.id,
    number: orderRow.number,
    customerName: orderRow.customer_name,
    phone: orderRow.phone,
    email: orderRow.email,
    city: orderRow.city,
    address: orderRow.address,
    comment: orderRow.comment,
    deliveryMethod: orderRow.delivery_method,
    paymentMethod: orderRow.payment_method,
    subtotal: orderRow.subtotal,
    shipping: orderRow.shipping,
    total: orderRow.total,
    status: orderRow.status,
    createdAt: orderRow.created_at,
    items,
  };
}

function validateOrderRequest(raw, cfg) {
  const body = raw && typeof raw === 'object' ? raw : {};
  const customer = body.customer && typeof body.customer === 'object' ? body.customer : {};
  const fields = {};

  const name = String(customer.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 100) fields.name = 'Укажите имя и фамилию (от 2 до 100 символов).';

  const phone = String(customer.phone ?? '').trim();
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15 || !/^[+\d\s()\-]+$/.test(phone)) {
    fields.phone = 'Укажите корректный номер телефона.';
  }

  const email = String(customer.email ?? '').trim();
  if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    fields.email = 'Проверьте адрес электронной почты.';
  }

  const deliveryMethod = customer.deliveryMethod === 'courier' ? 'courier' : null;
  if (!deliveryMethod) fields.deliveryMethod = 'Выберите способ доставки.';

  const paymentMethod = customer.paymentMethod === 'manager' ? 'manager' : null;
  if (!paymentMethod) fields.paymentMethod = 'Выберите способ оплаты.';

  const city = String(customer.city ?? '').trim();
  const address = String(customer.address ?? '').trim();
  if (city.length < 2 || city.length > 100) fields.city = 'Укажите город.';
  if (address.length < 4 || address.length > 250) fields.address = 'Укажите улицу, дом и квартиру.';

  const comment = String(customer.comment ?? '').trim();
  if (comment.length > 500) fields.comment = 'Комментарий не должен превышать 500 символов.';

  if (customer.consent !== true) fields.consent = 'Нужно согласие на обработку персональных данных.';

  if (Object.keys(fields).length > 0) {
    throw new HttpError(422, 'Проверьте данные заказа.', fields);
  }

  return { name, phone, email, deliveryMethod, paymentMethod, city, address, comment };
}

export function createApp({
  db,
  config: cfg,
  onDataChanged,
  getPersistenceStatus,
  resolveCountry = createCountryResolver(),
  exchangeRateService = createExchangeRateService(),
}) {
  const app = express();
  if (cfg.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const cspDirectives = {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    fontSrc: ["'self'", 'data:'],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'"],
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    connectSrc: ["'self'"],
    mediaSrc: ["'self'"],
  };
  const httpsOnly = cfg.cookieSecure === 'true' || cfg.nodeEnv === 'production';
  if (httpsOnly) cspDirectives.upgradeInsecureRequests = [];

  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: cspDirectives },
      crossOriginEmbedderPolicy: false,
      // COOP is ignored by browsers over plain HTTP on non-localhost hosts (e.g. http://stealthiseast).
      crossOriginOpenerPolicy: httpsOnly ? undefined : false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
      strictTransportSecurity: httpsOnly ? undefined : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  if (typeof onDataChanged === 'function') {
    app.use((req, res, next) => {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        res.on('finish', () => {
          if (res.statusCode < 200 || res.statusCode >= 400) return;
          if (
            !req.path.startsWith('/api/admin/') &&
            req.path !== '/api/orders' &&
            req.path !== '/api/auth/reset-password'
          ) return;
          try {
            onDataChanged(req);
          } catch (error) {
            console.error('[STEAL this.] Ошибка запуска синхронизации данных:', error.message);
          }
        });
      }
      next();
    });
  }

  const upload = multer({
    storage: boundedMemoryStorage(cfg.maxUploadBytes),
    limits: {
      fileSize: cfg.maxImageBytes,
      files: cfg.maxImages,
      fields: 10,
      fieldSize: 256 * 1024,
      parts: cfg.maxImages + 10,
    },
    fileFilter: (req, file, cb) => {
      if (!UPLOAD_MIME.test(file.mimetype)) {
        cb(
          new HttpError(
            400,
            `Формат файла «${file.originalname}» не поддерживается. Загрузите JPG, PNG, WebP или AVIF.`,
          ),
        );
        return;
      }
      cb(null, true);
    },
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res) => {
      if (cfg.nodeEnv !== 'test') {
        console.warn(JSON.stringify({ event: 'auth.login.rate_limited', ip: req.ip, at: new Date().toISOString() }));
      }
      res.status(429).json({ error: 'Слишком много попыток входа. Попробуйте снова через 15 минут.' });
    },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Слишком много запросов. Попробуйте через минуту.' }),
  });
  const adminWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    handler: (_req, res) => res.status(429).json({ error: 'Слишком много изменений. Попробуйте позже.' }),
  });
  const resetLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Слишком много попыток. Попробуйте позже.' }),
  });

  const orderLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).json({ error: 'Слишком много заказов подряд. Попробуйте немного позже.' }),
  });

  const adminOnly = requireAdmin(db, cfg);

  // The in-memory limiter is per process; use a shared store if deploying multiple instances.
  app.use('/api', apiLimiter);
  app.use('/api/admin', adminWriteLimiter);

  // ---------- Public API ----------

  app.get('/api/visitor-location', async (req, res) => {
    let countryCode = null;
    try {
      countryCode = await resolveCountry(req.ip);
    } catch {
      // GeoIP is best-effort and must not affect storefront availability.
    }
    res.set('Cache-Control', 'private, max-age=900');
    res.json({
      countryCode: typeof countryCode === 'string' ? countryCode : null,
      currencyCode: currencyForCountry(countryCode),
    });
  });

  app.get('/api/exchange-rates', async (_req, res) => {
    const rates = await exchangeRateService.getRates();
    res.set('Cache-Control', 'private, max-age=900');
    res.json(rates);
  });

  app.get('/api/health', (req, res) => {
    const payload = { ok: true, time: new Date().toISOString() };
    if (typeof getPersistenceStatus === 'function') {
      const info = getPersistenceStatus();
      if (info) {
        payload.persistence = {
          enabled: Boolean(info.enabled),
          pending: Boolean(info.pending),
          syncing: Boolean(info.syncing),
          synced: Boolean(info.lastSyncedAt),
          lastSyncedAt: info.lastSyncedAt ?? null,
          lastCommit: info.lastCommit ?? null,
          hasError: Boolean(info.lastError),
        };
      }
    }
    res.json(payload);
  });

  app.get('/api/storefront', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      products: listProducts(db),
      categories: listCategories(db),
      shipping: {
        freeFrom: cfg.freeShippingThreshold,
        cost: cfg.shippingCost,
      },
    });
  });

  app.get('/api/products/:slug', (req, res) => {
    const product = getProductBySlug(db, req.params.slug);
    if (!product) throw new HttpError(404, 'Товар не найден.');
    res.json({ product });
  });

  app.post('/api/orders', orderLimiter, (req, res) => {
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const customer = validateOrderRequest(payload, cfg);
    const rawItems = payload.items;

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new HttpError(422, 'Корзина пуста.', { items: 'Добавьте хотя бы один товар.' });
    }
    if (rawItems.length > 50) {
      throw new HttpError(422, 'Слишком много позиций в одном заказе.');
    }

    const getProduct = db.prepare('SELECT * FROM products WHERE id = ?');
    const parsed = [];
    const itemFields = {};

    rawItems.forEach((raw, index) => {
      const productId = Number(raw?.productId);
      const quantity = Number(raw?.quantity);
      if (!Number.isInteger(productId) || productId <= 0) {
        itemFields[`items.${index}.productId`] = 'Некорректный товар.';
        return;
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        itemFields[`items.${index}.quantity`] = 'Количество должно быть от 1 до 20.';
        return;
      }
      const product = getProduct.get(productId);
      if (!product) {
        throw new HttpError(409, 'Один из товаров больше не существует. Обновите корзину и попробуйте снова.');
      }
      if (!isOrderableStockStatus(productStockStatus(product))) {
        throw new HttpError(
          409,
          `Товар «${product.name}» закончился. Удалите его из корзины, чтобы продолжить оформление.`,
        );
      }
      let sizes = [];
      try {
        sizes = JSON.parse(product.sizes || '[]');
      } catch {
        sizes = [];
      }
      let size = raw.size === null || raw.size === undefined || raw.size === '' ? null : String(raw.size).trim();
      if (sizes.length > 0) {
        if (!size || !sizes.includes(size)) {
          itemFields[`items.${index}.size`] = 'Выберите доступный размер.';
          return;
        }
      } else {
        size = null;
      }
      const colors = readColors(product.colors);
      let color =
        raw.color === null || raw.color === undefined || raw.color === '' ? null : String(raw.color).trim();
      if (colors.length > 0) {
        if (!color || !colors.includes(color)) {
          itemFields[`items.${index}.color`] = 'Выберите доступный цвет.';
          return;
        }
      } else {
        color = null;
      }
      const imageId =
        raw.imageId === null || raw.imageId === undefined || raw.imageId === ''
          ? null
          : Number(raw.imageId);
      const hasColorAssignments = Boolean(
        db.prepare('SELECT 1 FROM product_images WHERE product_id = ? AND color IS NOT NULL LIMIT 1').get(productId),
      );
      const requiresColorImage = colors.length > 1 || hasColorAssignments;
      let imageUrl = '';
      if (requiresColorImage && imageId === null) {
        itemFields[`items.${index}.imageId`] = 'Выберите фотографию выбранного цвета.';
        return;
      }
      if (imageId !== null) {
        if (!Number.isSafeInteger(imageId) || imageId <= 0) {
          itemFields[`items.${index}.imageId`] = 'Выберите фотографию товара.';
          return;
        }
        const selectedImage = db
          .prepare('SELECT id, card_filename, color FROM product_images WHERE id = ? AND product_id = ?')
          .get(imageId, productId);
        if (
          !selectedImage ||
          (requiresColorImage
            ? selectedImage.color !== color
            : Boolean(selectedImage.color && selectedImage.color !== color))
        ) {
          itemFields[`items.${index}.imageId`] = 'Фотография не соответствует выбранному товару или цвету.';
          return;
        }
        imageUrl = `/uploads/${selectedImage.card_filename}`;
      }
      parsed.push({
        productId,
        productName: product.name,
        size,
        color,
        imageId,
        imageUrl,
        price: product.price,
        quantity,
      });
    });

    if (Object.keys(itemFields).length > 0) {
      throw new HttpError(422, 'Проверьте состав заказа.', itemFields);
    }

    const subtotal = parsed.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const shipping = subtotal >= cfg.freeShippingThreshold ? 0 : cfg.shippingCost;
    const total = subtotal + shipping;
    const nowIso = new Date().toISOString();

    let orderId;
    let number;
    try {
      db.exec('BEGIN IMMEDIATE');
      const tempNumber = `PENDING-${randomUUID()}`;
      const orderInfo = db
        .prepare(
          `INSERT INTO orders
            (number, customer_name, phone, email, city, address, comment, delivery_method, payment_method,
             subtotal, shipping, total, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
        )
        .run(
          tempNumber,
          customer.name,
          customer.phone,
          customer.email,
          customer.city,
          customer.address,
          customer.comment,
          customer.deliveryMethod,
          customer.paymentMethod,
          subtotal,
          shipping,
          total,
          nowIso,
        );
      orderId = Number(orderInfo.lastInsertRowid);
      number = `ST-${String(orderId).padStart(5, '0')}`;
      db.prepare('UPDATE orders SET number = ? WHERE id = ?').run(number, orderId);
      const insertItem = db.prepare(
        `INSERT INTO order_items
          (order_id, product_id, product_name, size, color, image_id, image_url, price, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of parsed) {
        insertItem.run(
          orderId,
          item.productId,
          item.productName,
          item.size,
          item.color,
          item.imageId,
          item.imageUrl,
          item.price,
          item.quantity,
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw error;
    }

    res.status(201).json({
      order: {
        id: orderId,
        number,
        paymentMethod: customer.paymentMethod,
        subtotal,
        shipping,
        total,
        status: 'new',
        createdAt: nowIso,
      },
    });
  });

  // ---------- Authentication ----------

  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || username.length > 100 || !password || Buffer.byteLength(password, 'utf8') > 72) {
      throw new HttpError(422, 'Введите логин и пароль.', { username: 'Введите логин и пароль.' });
    }
    const admin = await verifyCredentials(db, username, password);
    if (!admin) {
      if (cfg.nodeEnv !== 'test') {
        console.warn(JSON.stringify({ event: 'auth.login.failed', ip: req.ip, at: new Date().toISOString() }));
      }
      throw new HttpError(401, 'Неверный логин или пароль.');
    }
    const { token } = createSession(db, admin.id, cfg);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req, cfg, cfg.sessionDays * 24 * 60 * 60 * 1000));
    res.json({ user: { username: admin.username } });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
      throw new HttpError(403, 'Запрос отклонён.');
    }
    destroySession(db, req.cookies?.[SESSION_COOKIE]);
    clearSessionCookie(res, req, cfg);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const admin = getSessionAdmin(db, req.cookies?.[SESSION_COOKIE]);
    res.set('Cache-Control', 'no-store');
    res.json({ user: admin ? { username: admin.username } : null });
  });

  app.post('/api/auth/reset-password', resetLimiter, async (req, res) => {
    if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
      throw new HttpError(403, 'Запрос отклонён.');
    }
    const { token, password } = req.body ?? {};
    if (!validatePassword(password)) {
      throw new HttpError(
        422,
        `Новый пароль должен содержать не менее ${PASSWORD_MIN_LENGTH} символов и не более 72 байт.`,
        { password: 'Выберите более длинный пароль.' },
      );
    }
    if (!(await consumePasswordResetToken(db, token, password))) {
      throw new HttpError(400, 'Ссылка недействительна или срок её действия истёк. Запросите новую ссылку.');
    }
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // ---------- Admin: products ----------

  app.get('/api/admin/products', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ products: listProducts(db) });
  });

  app.post('/api/admin/products', adminOnly, upload.array('images', cfg.maxImages), async (req, res) => {
    const data = parseJsonField(req.body?.data);
    const fields = validateProductInput(db, data);
    const files = Array.isArray(req.files) ? req.files : [];

    if (files.length === 0) {
      throw new HttpError(422, 'Добавьте хотя бы одну фотографию товара.', {
        images: 'Нужно хотя бы одно фото.',
      });
    }
    const order = parseImageOrder(data.imageOrder);
    if (order.some((ref) => ref.kind !== 'new')) {
      throw new HttpError(400, 'Некорректный список фотографий для нового товара.');
    }
    if (order.length !== files.length) {
      throw new HttpError(422, 'Количество фотографий не совпадает с данными формы.', {
        images: 'Обновите страницу и попробуйте снова.',
      });
    }
    const seen = new Set();
    for (const ref of order) {
      if (ref.index >= files.length || seen.has(ref.index)) {
        throw new HttpError(422, 'Некорректный порядок фотографий.', { images: 'Обновите страницу и попробуйте снова.' });
      }
      seen.add(ref.index);
    }
    const mainRef = parseImageRef(data.mainRef ?? order[0].ref, 'главное фото');
    if (mainRef.kind !== 'new' || !seen.has(mainRef.index)) {
      throw new HttpError(422, 'Выберите главную фотографию из загруженных файлов.', {
        images: 'Главное фото не найдено среди загруженных.',
      });
    }
    const imageColors = parseImageColors(data.imageColors, order, fields.colors);

    const saved = await saveUploadedImages(files, cfg.uploadDir);
    const now = new Date().toISOString();
    let productId;
    try {
      db.exec('BEGIN IMMEDIATE');
      const slug = uniqueSlug(db, fields.name);
      const info = db
        .prepare(
          `INSERT INTO products
            (slug, name, price, description, material, category_id, in_stock, stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          slug,
          fields.name,
          fields.price,
          fields.description,
          fields.material,
          fields.categoryId,
          fields.inStock ? 1 : 0,
          fields.stockStatus,
          fields.isPopular ? 1 : 0,
          JSON.stringify(fields.sizes),
          JSON.stringify(fields.colors),
          fields.colorsInput,
          now,
          now,
        );
      productId = Number(info.lastInsertRowid);
      const insertImage = db.prepare(
        `INSERT INTO product_images
          (product_id, filename, card_filename, width, height, position, is_main, color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      order.forEach((ref, position) => {
        const image = saved[ref.index];
        insertImage.run(
          productId,
          image.filename,
          image.cardFilename,
          image.width,
          image.height,
          position,
          ref.ref === mainRef.ref ? 1 : 0,
          imageColors[position],
          now,
        );
      });
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      await deleteImageFiles(
        cfg.uploadDir,
        saved.map((item) => ({ filename: item.filename, card_filename: item.cardFilename })),
      );
      throw error;
    }

    res.status(201).json({ product: getProductById(db, productId) });
  });

  app.put('/api/admin/products/:id', adminOnly, upload.array('images', cfg.maxImages), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор товара.');
    const existing = getProductById(db, id);
    if (!existing) throw new HttpError(404, 'Товар не найден.');

    const data = parseJsonField(req.body?.data);
    const fields = validateProductInput(db, data);
    if (data.material === undefined) fields.material = existing.material ?? '';
    const files = Array.isArray(req.files) ? req.files : [];
    const order = parseImageOrder(data.imageOrder);
    if (order.length > cfg.maxImages) {
      throw new HttpError(422, `У товара может быть не более ${cfg.maxImages} фотографий.`, {
        images: `Максимум ${cfg.maxImages} фото.`,
      });
    }

    const existingIds = new Set(existing.images.map((image) => image.id));
    const keptExisting = new Set();
    const usedNew = new Set();
    for (const ref of order) {
      if (ref.kind === 'existing') {
        if (!existingIds.has(ref.index) || keptExisting.has(ref.index)) {
          throw new HttpError(422, 'Фотография не принадлежит этому товару или указана дважды.', {
            images: 'Обновите страницу и попробуйте снова.',
          });
        }
        keptExisting.add(ref.index);
      } else {
        if (ref.index >= files.length || usedNew.has(ref.index)) {
          throw new HttpError(422, 'Некорректный список новых фотографий.', {
            images: 'Обновите страницу и попробуйте снова.',
          });
        }
        usedNew.add(ref.index);
      }
    }
    if (usedNew.size !== files.length) {
      throw new HttpError(422, 'Не все загруженные фотографии добавлены к товару.', {
        images: 'Обновите страницу и попробуйте снова.',
      });
    }
    const orderRefs = new Set(order.map((ref) => ref.ref));
    const mainRef = parseImageRef(data.mainRef ?? order[0].ref, 'главное фото');
    if (!orderRefs.has(mainRef.ref)) {
      throw new HttpError(422, 'Главная фотография должна входить в состав фотографий товара.', {
        images: 'Выберите главное фото из списка.',
      });
    }
    const imageColors = parseImageColors(data.imageColors, order, fields.colors, existing.images);

    const saved = files.length > 0 ? await saveUploadedImages(files, cfg.uploadDir) : [];
    const toRemove = existing.images.filter((image) => !keptExisting.has(image.id));
    // Serialized images expose URLs, while deleteImageFiles expects raw filename columns.
    const toRemoveFiles = toRemove.map((image) => ({
      filename: path.basename(image.url),
      card_filename: path.basename(image.cardUrl),
    }));
    const now = new Date().toISOString();

    try {
      db.exec('BEGIN IMMEDIATE');
      db.prepare(
        `UPDATE products
         SET name = ?, price = ?, description = ?, material = ?, category_id = ?, in_stock = ?, stock_status = ?, is_popular = ?,
             sizes = ?, colors = ?, colors_input = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        fields.name,
        fields.price,
        fields.description,
        fields.material,
        fields.categoryId,
        fields.inStock ? 1 : 0,
        fields.stockStatus,
        fields.isPopular ? 1 : 0,
        JSON.stringify(fields.sizes),
        JSON.stringify(fields.colors),
        fields.colorsInput,
        now,
        id,
      );
      const deleteImage = db.prepare('DELETE FROM product_images WHERE id = ? AND product_id = ?');
      for (const image of toRemove) deleteImage.run(image.id, id);

      const updateImage = db.prepare(
        'UPDATE product_images SET position = ?, is_main = ?, color = ? WHERE id = ? AND product_id = ?',
      );
      const insertImage = db.prepare(
        `INSERT INTO product_images
          (product_id, filename, card_filename, width, height, position, is_main, color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      order.forEach((ref, position) => {
        const isMain = ref.ref === mainRef.ref ? 1 : 0;
        if (ref.kind === 'existing') {
          updateImage.run(position, isMain, imageColors[position], ref.index, id);
        } else {
          const image = saved[ref.index];
          insertImage.run(
            id,
            image.filename,
            image.cardFilename,
            image.width,
            image.height,
            position,
            isMain,
            imageColors[position],
            now,
          );
        }
      });
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      await deleteImageFiles(
        cfg.uploadDir,
        saved.map((item) => ({ filename: item.filename, card_filename: item.cardFilename })),
      );
      throw error;
    }

    await deleteImageFiles(cfg.uploadDir, filesWithoutOrderReferences(db, toRemoveFiles));
    res.json({ product: getProductById(db, id) });
  });

  app.patch('/api/admin/products/:id/stock', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор товара.');

    let stockStatus = null;
    if (req.body?.stockStatus !== undefined) {
      stockStatus = normalizeStockStatus(req.body.stockStatus);
      if (!stockStatus) {
        throw new HttpError(422, 'Статус наличия должен быть: in_stock, on_order или out_of_stock.');
      }
    } else if (typeof req.body?.inStock === 'boolean') {
      stockStatus = req.body.inStock ? 'in_stock' : 'out_of_stock';
    } else {
      throw new HttpError(422, 'Укажите stockStatus или логическое поле inStock.');
    }

    const info = db
      .prepare('UPDATE products SET in_stock = ?, stock_status = ?, updated_at = ? WHERE id = ?')
      .run(isOrderableStockStatus(stockStatus) ? 1 : 0, stockStatus, new Date().toISOString(), id);
    if (info.changes === 0) throw new HttpError(404, 'Товар не найден.');
    res.json({ product: getProductById(db, id) });
  });

  app.delete('/api/admin/products/:id', adminOnly, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор товара.');
    const existing = getProductById(db, id);
    if (!existing) throw new HttpError(404, 'Товар не найден.');

    const images = db.prepare('SELECT filename, card_filename FROM product_images WHERE product_id = ?').all(id);
    const result = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (result.changes === 0) throw new HttpError(404, 'Товар не найден.');
    await deleteImageFiles(cfg.uploadDir, filesWithoutOrderReferences(db, images));
    res.json({ ok: true });
  });

  // ---------- Admin: categories ----------

  app.get('/api/admin/categories', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ categories: listCategories(db) });
  });

  app.post('/api/admin/categories', adminOnly, (req, res) => {
    const name = validateCategoryName(req.body?.name);
    if (findCategoryByName(db, name)) {
      throw new HttpError(409, 'Категория с таким названием уже существует.', {
        name: 'Такая категория уже есть.',
      });
    }
    const info = db
      .prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)')
      .run(name, new Date().toISOString());
    const category = listCategories(db).find((item) => item.id === Number(info.lastInsertRowid));
    res.status(201).json({ category });
  });

  app.put('/api/admin/categories/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор категории.');
    const current = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
    if (!current) throw new HttpError(404, 'Категория не найдена.');
    const name = validateCategoryName(req.body?.name);
    if (findCategoryByName(db, name, id)) {
      throw new HttpError(409, 'Категория с таким названием уже существует.', {
        name: 'Такая категория уже есть.',
      });
    }
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    res.json({ category: listCategories(db).find((item) => item.id === id) });
  });

  app.delete('/api/admin/categories/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор категории.');
    const category = db
      .prepare(
        `SELECT c.id, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
         FROM categories c WHERE c.id = ?`,
      )
      .get(id);
    if (!category) throw new HttpError(404, 'Категория не найдена.');
    if (category.product_count > 0) {
      throw new HttpError(
        409,
        `В категории ещё ${category.product_count} товар(ов). Сначала перенесите или удалите их.`,
      );
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ---------- Admin: orders ----------

  app.get('/api/admin/orders', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const rows = db.prepare('SELECT * FROM orders ORDER BY datetime(created_at) DESC, id DESC').all();
    res.json({ orders: rows.map((row) => serializeOrder(db, row)) });
  });

  app.patch('/api/admin/orders/:id/status', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор заказа.');
    if (!ORDER_STATUSES.includes(req.body?.status)) {
      throw new HttpError(422, 'Некорректный статус заказа.');
    }
    const info = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(req.body.status, id);
    if (info.changes === 0) throw new HttpError(404, 'Заказ не найден.');
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    res.json({ order: serializeOrder(db, row) });
  });

  // ---------- Uploads & SPA ----------

  app.use(
    '/uploads',
    express.static(cfg.uploadDir, {
      index: false,
      maxAge: '365d',
      immutable: true,
      fallthrough: true,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      },
    }),
  );
  app.use('/uploads', (req, res) => {
    res.status(404).json({ error: 'Файл не найден.' });
  });

  const indexHtmlPath = path.join(cfg.distDir, 'index.html');
  const hasBuild = fs.existsSync(indexHtmlPath);
  if (hasBuild) {
    app.use(
      express.static(cfg.distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
      if (path.extname(req.path)) return next();
      if (
        (req.path === '/admin' || req.path.startsWith('/admin/')) &&
        !['/admin/login', '/admin/reset-password'].includes(req.path) &&
        !getSessionAdmin(db, req.cookies?.[SESSION_COOKIE])
      ) {
        return res.redirect(302, '/admin/login');
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.get('/', (req, res) => {
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send('STEAL this. API работает. Для фронтенда запустите npm run dev или соберите проект командой npm run build.');
    });
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Метод API не найден.' });
  });

  app.use((req, res) => {
    res.status(404).json({ error: 'Страница не найдена.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `Файл слишком большой. Максимальный размер одного фото — ${cfg.maxImageMb} МБ.`,
        });
      }
      if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: `Можно загрузить не более ${cfg.maxImages} фотографий за раз.` });
      }
      return res.status(400).json({ error: 'Ошибка загрузки файлов.' });
    }
    if (error instanceof HttpError) {
      const body = { error: error.message };
      if (error.fields) body.fields = error.fields;
      return res.status(error.status).json(body);
    }
    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Некорректный JSON в теле запроса.' });
    }
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Слишком большой запрос.' });
    }
    console.error('[STEAL this.] Необработанная ошибка:', error);
    return res.status(500).json({ error: 'Внутренняя ошибка сервера. Попробуйте ещё раз.' });
  });

  return app;
}
