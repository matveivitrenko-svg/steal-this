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
  requireAccount,
  getSessionUser,
  createUserSession,
  consumePasswordResetToken,
  validatePassword,
  PASSWORD_MIN_LENGTH,
  hashToken,
} from './auth.js';
import {
  ACCOUNT_RESET_TTL_MS,
  VERIFY_EMAIL_TTL_MS,
  accountActionEmail,
  createAccountToken,
  hashAccountPassword,
  normalizeEmail,
  validateAccountInput,
  verifyAccountPassword,
} from './accounts.js';
import { emailIsConfigured, sendTransactionalEmail } from './email.js';
import {
  activatePartner,
  createReferralVisit,
  findPartnerByPromo,
  getAdminPartnerDetails,
  getPartnerSettings,
  handleOrderStatusForPartner,
  listAdminPartners,
  partnerDashboard,
  partnerReferralToken,
  persistPartnerSettings,
  processPartnerPayout,
  requestPartnerPayout,
  setPartnerStatus,
  validateFirstOrderDiscount,
  validatePartnerSettings,
} from './partners.js';

const ORDER_STATUSES = ['new', 'confirmed', 'shipped', 'done', 'cancelled'];
const UPLOAD_MIME = /^image\/(jpeg|png|webp|avif)$/;
const REFERRAL_COOKIE = 'steal_referral';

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
    discountAmount: orderRow.discount_amount ?? 0,
    promoCode: orderRow.promo_code ?? '',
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
  sendEmail = sendTransactionalEmail,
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
      const mutatingMethod = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
      const referralClick = req.method === 'GET' && req.path.startsWith('/r/');
      if (mutatingMethod || referralClick) {
        res.on('finish', () => {
          if (res.statusCode < 200 || res.statusCode >= 400) return;
          if (
            !req.path.startsWith('/api/admin/') &&
            req.path !== '/api/orders' &&
            req.path !== '/api/auth/reset-password' &&
            !req.path.startsWith('/api/account/') &&
            !referralClick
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
  const accountRegisterLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Слишком много попыток регистрации. Попробуйте позже.' }),
  });
  const accountTokenLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Слишком много запросов. Попробуйте позже.' }),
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
  const accountOnly = requireAccount(db);

  // The in-memory limiter is per process; use a shared store if deploying multiple instances.
  app.use('/api', apiLimiter);
  app.use('/api/admin', adminWriteLimiter);

  // ---------- Partner referrals ----------

  app.get('/r/:code', (req, res) => {
    const profile = db.prepare(
      'SELECT id, partner_code FROM partner_profiles WHERE partner_code = ? COLLATE NOCASE AND status = ?',
    ).get(String(req.params.code ?? '').slice(0, 40), 'active');
    if (profile) {
      const visit = createReferralVisit(db, profile.id);
      res.cookie(REFERRAL_COOKIE, visit.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: cfg.cookieSecure === 'true' || Boolean(req.secure),
        path: '/',
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
    }
    res.redirect(302, '/');
  });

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

    const account = getSessionUser(db, req.cookies?.[SESSION_COOKIE]);
    if (account && customer.email && normalizeEmail(customer.email) !== normalizeEmail(account.email)) {
      throw new HttpError(422, 'Войдите с почтой аккаунта для оформления заказа.', {
        email: 'Укажите электронную почту, связанную с аккаунтом.',
      });
    }
    if (account && !customer.email) customer.email = account.email;

    const promoCode = String(payload.promoCode ?? '').trim().toUpperCase();
    let promoPartner = null;
    let discountAmount = 0;
    if (promoCode) {
      promoPartner = findPartnerByPromo(db, promoCode);
      if (!promoPartner) throw new HttpError(422, 'Промокод не найден или отключён.', { promoCode: 'Проверьте промокод.' });
      validateFirstOrderDiscount(db, {
        user: account,
        partner: promoPartner,
        email: normalizeEmail(customer.email),
        phone: customer.phone,
      });
      discountAmount = Math.round(
        parsed.reduce((sum, item) => sum + item.price * item.quantity, 0) *
          getPartnerSettings(db).discountPercent / 100,
      );
    }

    const referral = partnerReferralToken(req, db, REFERRAL_COOKIE);
    let referredPartner = promoPartner;
    if (!referredPartner && referral) {
      referredPartner = db.prepare(
        `SELECT p.*, u.email AS partner_email, u.phone AS partner_phone FROM partner_profiles p
         JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.status = 'active'`,
      ).get(referral.profileId);
      if (
        referredPartner &&
        ((account && referredPartner.user_id === account.id) ||
          normalizeEmail(referredPartner.partner_email) === normalizeEmail(customer.email) ||
          (String(customer.phone).replace(/\D/g, '').length >= 10 &&
            String(customer.phone).replace(/\D/g, '') === String(referredPartner.partner_phone ?? '').replace(/\D/g, '')))
      ) {
        referredPartner = null;
      }
    }

    const subtotal = parsed.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const shipping = subtotal - discountAmount >= cfg.freeShippingThreshold ? 0 : cfg.shippingCost;
    const total = subtotal - discountAmount + shipping;
    const nowIso = new Date().toISOString();

    let orderId;
    let number;
    try {
      db.exec('BEGIN IMMEDIATE');
      if (promoCode) {
        const currentPromoPartner = findPartnerByPromo(db, promoCode);
        if (!currentPromoPartner) throw new HttpError(422, 'Промокод не найден или отключён.', { promoCode: 'Проверьте промокод.' });
        validateFirstOrderDiscount(db, {
          user: getSessionUser(db, req.cookies?.[SESSION_COOKIE]),
          partner: currentPromoPartner,
          email: normalizeEmail(customer.email),
          phone: customer.phone,
        });
      }
      const tempNumber = `PENDING-${randomUUID()}`;
      const orderInfo = db
        .prepare(
          `INSERT INTO orders
            (number, customer_name, phone, email, city, address, comment, delivery_method, payment_method,
             subtotal, shipping, total, status, created_at, user_id, partner_profile_id, promo_code, discount_amount)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?)`,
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
          account?.id ?? null,
          referredPartner?.id ?? null,
          promoCode,
          discountAmount,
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
        discountAmount,
        promoCode,
        shipping,
        total,
        status: 'new',
        createdAt: nowIso,
      },
    });
  });

  // ---------- Customer accounts ----------

  const sendAccountToken = async (req, user, action, token) => {
    if (!emailIsConfigured(cfg)) throw new HttpError(503, 'Подтверждение почты временно недоступно: не настроена отправка писем.');
    const baseUrl = cfg.publicUrl || `${req.protocol}://${req.get('host')}`;
    const route = action === 'verify' ? '/account/verify-email' : '/account/reset-password';
    const url = `${baseUrl}${route}?token=${encodeURIComponent(token)}`;
    await sendEmail(cfg, { to: user.email, ...accountActionEmail({ name: user.full_name, url, action }) });
  };

  app.post('/api/account/register', accountRegisterLimiter, async (req, res) => {
    if (!emailIsConfigured(cfg)) throw new HttpError(503, 'Регистрация временно недоступна: не настроена отправка подтверждающих писем.');
    const { email, fullName, password, fields } = validateAccountInput(req.body);
    if (Object.keys(fields).length) throw new HttpError(422, 'Проверьте данные регистрации.', fields);
    if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) {
      throw new HttpError(409, 'Аккаунт с таким email уже существует.', { email: 'Войдите или восстановите пароль.' });
    }

    const now = new Date().toISOString();
    const passwordHash = await hashAccountPassword(password);
    let userId;
    try {
      const result = db.prepare(
        `INSERT INTO users (email, password_hash, full_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(email, passwordHash, fullName, now, now);
      userId = Number(result.lastInsertRowid);
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        throw new HttpError(409, 'Аккаунт с таким email уже существует.', { email: 'Войдите или восстановите пароль.' });
      }
      throw error;
    }
    const user = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(userId);
    const { token } = createAccountToken(db, userId, 'verify_email', VERIFY_EMAIL_TTL_MS);
    try {
      await sendAccountToken(req, user, 'verify', token);
    } catch (error) {
      console.error('[STEAL this.] Не удалось отправить письмо подтверждения:', error.message);
      throw new HttpError(503, 'Аккаунт создан, но письмо не отправлено. Повторите отправку подтверждения позже.');
    }
    res.status(201).json({ ok: true, message: 'Проверьте почту и перейдите по ссылке подтверждения.' });
  });

  app.post('/api/account/login', loginLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || email.length > 254 || !password || Buffer.byteLength(password, 'utf8') > 72) {
      throw new HttpError(422, 'Введите email и пароль.');
    }
    const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND disabled_at IS NULL').get(email);
    const valid = user ? await verifyAccountPassword(password, user.password_hash) : false;
    if (!valid) throw new HttpError(401, 'Неверный email или пароль.');
    const { token } = createUserSession(db, user.id, cfg);
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req, cfg, cfg.sessionDays * 24 * 60 * 60 * 1000));
    res.set('Cache-Control', 'no-store');
    res.json({
      user: {
        role: 'customer',
        id: user.id,
        email: user.email,
        name: user.full_name,
        emailVerified: Boolean(user.email_verified_at),
      },
    });
  });

  app.post('/api/account/verify-email', accountTokenLimiter, (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (token.length < 32 || token.length > 200) throw new HttpError(400, 'Ссылка подтверждения недействительна или устарела.');
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(
        `SELECT user_id FROM account_tokens WHERE token_hash = ? AND purpose = 'verify_email' AND expires_at > ?`,
      ).get(hashToken(token), now);
      if (!row) {
        db.prepare("DELETE FROM account_tokens WHERE expires_at <= ?").run(now);
        db.exec('COMMIT');
        throw new HttpError(400, 'Ссылка подтверждения недействительна или устарела.');
      }
      db.prepare('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?')
        .run(now, now, row.user_id);
      db.prepare("DELETE FROM account_tokens WHERE user_id = ? AND purpose = 'verify_email'").run(row.user_id);
      db.exec('COMMIT');
      res.json({ ok: true });
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  });

  app.post('/api/account/resend-verification', accountTokenLimiter, async (req, res) => {
    if (!emailIsConfigured(cfg)) throw new HttpError(503, 'Отправка писем временно недоступна.');
    const email = normalizeEmail(req.body?.email);
    const user = db.prepare(
      'SELECT id, email, full_name, email_verified_at FROM users WHERE email = ? COLLATE NOCASE AND disabled_at IS NULL',
    ).get(email);
    if (user && !user.email_verified_at) {
      const { token } = createAccountToken(db, user.id, 'verify_email', VERIFY_EMAIL_TTL_MS);
      try {
        await sendAccountToken(req, user, 'verify', token);
      } catch (error) {
        console.error('[STEAL this.] Ошибка повторной отправки подтверждения:', error.message);
        throw new HttpError(503, 'Не удалось отправить письмо. Проверьте почтовый адрес отправителя или попробуйте ещё раз позже.');
      }
    }
    res.json({ ok: true, message: 'Если аккаунт существует и не подтверждён, письмо отправлено.' });
  });

  app.post('/api/account/forgot-password', resetLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const user = db.prepare(
      'SELECT id, email, full_name FROM users WHERE email = ? COLLATE NOCASE AND disabled_at IS NULL',
    ).get(email);
    if (user && emailIsConfigured(cfg)) {
      const { token } = createAccountToken(db, user.id, 'reset_password', ACCOUNT_RESET_TTL_MS);
      try {
        await sendAccountToken(req, user, 'reset', token);
      } catch (error) {
        console.error('[STEAL this.] Ошибка отправки сброса пароля:', error.message);
      }
    }
    res.json({ ok: true, message: 'Если аккаунт с таким email существует, инструкция отправлена.' });
  });

  app.post('/api/account/reset-password', resetLimiter, async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!validatePassword(password)) {
      throw new HttpError(422, `Пароль должен содержать не менее ${PASSWORD_MIN_LENGTH} символов и не более 72 байт.`, {
        password: 'Выберите более длинный пароль.',
      });
    }
    if (token.length < 32 || token.length > 200) throw new HttpError(400, 'Ссылка недействительна или устарела.');
    const passwordHash = await hashAccountPassword(password);
    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare(
        `SELECT user_id FROM account_tokens WHERE token_hash = ? AND purpose = 'reset_password' AND expires_at > ?`,
      ).get(hashToken(token), now);
      if (!row) {
        db.prepare("DELETE FROM account_tokens WHERE expires_at <= ?").run(now);
        db.exec('COMMIT');
        throw new HttpError(400, 'Ссылка недействительна или устарела.');
      }
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, now, row.user_id);
      db.prepare("DELETE FROM account_tokens WHERE user_id = ? AND purpose = 'reset_password'").run(row.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
      db.exec('COMMIT');
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  });

  app.get('/api/account/me', accountOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: req.account });
  });

  app.put('/api/account/profile', accountOnly, (req, res) => {
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
    const phone = String(req.body?.phone ?? '').trim();
    const digits = phone.replace(/\D/g, '');
    const fields = {};
    if (name.length < 2 || name.length > 100) fields.name = 'Имя должно содержать от 2 до 100 символов.';
    if (phone && (digits.length < 10 || digits.length > 15 || !/^[+\d\s()\-]+$/.test(phone))) {
      fields.phone = 'Укажите корректный номер телефона.';
    }
    if (Object.keys(fields).length) throw new HttpError(422, 'Проверьте личные данные.', fields);
    db.prepare('UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?')
      .run(name, phone, new Date().toISOString(), req.account.id);
    res.json({ user: { ...req.account, name, phone } });
  });

  app.put('/api/account/password', accountOnly, async (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.account.id);
    if (!(await verifyAccountPassword(currentPassword, row.password_hash))) {
      throw new HttpError(422, 'Текущий пароль указан неверно.', { currentPassword: 'Проверьте текущий пароль.' });
    }
    if (!validatePassword(newPassword)) {
      throw new HttpError(422, `Пароль должен содержать не менее ${PASSWORD_MIN_LENGTH} символов и не более 72 байт.`, {
        newPassword: 'Выберите более длинный пароль.',
      });
    }
    const passwordHash = await hashAccountPassword(newPassword);
    const tokenHash = hashToken(req.cookies?.[SESSION_COOKIE] ?? '');
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(passwordHash, new Date().toISOString(), req.account.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(req.account.id, tokenHash);
    res.json({ ok: true });
  });

  app.get('/api/account/orders', accountOnly, (req, res) => {
    const rows = db.prepare(
      `SELECT * FROM orders WHERE user_id = ? OR email = ? COLLATE NOCASE
       ORDER BY datetime(created_at) DESC, id DESC`,
    ).all(req.account.id, req.account.email);
    res.set('Cache-Control', 'no-store');
    res.json({ orders: rows.map((row) => serializeOrder(db, row)) });
  });

  app.post('/api/partners/promo/validate', accountOnly, (req, res) => {
    const promoCode = String(req.body?.promoCode ?? '').trim();
    const partner = findPartnerByPromo(db, promoCode);
    if (!partner) throw new HttpError(422, 'Промокод не найден или отключён.', { promoCode: 'Проверьте промокод.' });
    validateFirstOrderDiscount(db, { user: req.account, partner, email: req.account.email, phone: req.account.phone });
    res.json({ promoCode: partner.promo_code, discountPercent: getPartnerSettings(db).discountPercent });
  });

  app.post('/api/account/partners/activate', accountOnly, (req, res) => {
    const profile = activatePartner(db, req.account.id);
    res.status(201).json({ partner: partnerDashboard(db, profile, cfg.publicUrl) });
  });

  app.get('/api/account/partners', accountOnly, (req, res) => {
    const profile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.account.id);
    if (!profile) throw new HttpError(404, 'Партнёрский статус ещё не активирован.');
    res.set('Cache-Control', 'no-store');
    res.json({ partner: partnerDashboard(db, profile, cfg.publicUrl) });
  });

  app.post('/api/account/partners/payouts', accountOnly, (req, res) => {
    const profile = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(req.account.id);
    if (!profile) throw new HttpError(404, 'Сначала активируйте партнёрский статус.');
    if (profile.status !== 'active') throw new HttpError(403, 'Партнёрский аккаунт заблокирован.');
    const payout = requestPartnerPayout(db, profile, { method: req.body?.method, details: req.body?.details });
    res.status(201).json({ payout });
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
    const account = admin ? null : getSessionUser(db, req.cookies?.[SESSION_COOKIE]);
    res.set('Cache-Control', 'no-store');
    res.json({
      user: admin
        ? { username: admin.username }
        : account
          ? { role: 'customer', ...account }
          : null,
    });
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
            (slug, name, brand, authenticity, price, description, material, category_id, in_stock, stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          slug,
          fields.name,
          fields.brand,
          fields.authenticity,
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
    if (data.brand === undefined) fields.brand = existing.brand ?? '';
    if (data.authenticity === undefined) fields.authenticity = existing.authenticity ?? '';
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
         SET name = ?, brand = ?, authenticity = ?, price = ?, description = ?, material = ?, category_id = ?, in_stock = ?, stock_status = ?, is_popular = ?,
             sizes = ?, colors = ?, colors_input = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        fields.name,
        fields.brand,
        fields.authenticity,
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

  // ---------- Admin: STEAL this Partners ----------

  app.get('/api/admin/partners/settings', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ settings: getPartnerSettings(db) });
  });

  app.put('/api/admin/partners/settings', adminOnly, (req, res) => {
    const { value, fields } = validatePartnerSettings(req.body);
    if (Object.keys(fields).length) throw new HttpError(422, 'Проверьте условия партнёрской программы.', fields);
    res.json({ settings: persistPartnerSettings(db, value) });
  });

  app.get('/api/admin/partners', adminOnly, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ partners: listAdminPartners(db, req.query.q ?? '') });
  });

  app.get('/api/admin/partners/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор партнёра.');
    res.set('Cache-Control', 'no-store');
    res.json({ partner: getAdminPartnerDetails(db, id) });
  });

  app.patch('/api/admin/partners/:id/status', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор партнёра.');
    setPartnerStatus(db, id, req.body?.status);
    res.json({ partner: getAdminPartnerDetails(db, id) });
  });

  app.get('/api/admin/partner-payouts', adminOnly, (req, res) => {
    const status = String(req.query.status ?? 'all');
    const where = status === 'all' ? '' : 'WHERE p.status = ?';
    const rows = db.prepare(
      `SELECT p.id, p.amount, p.payout_method AS method, p.payout_details AS details,
         p.status, p.admin_note AS adminNote, p.requested_at AS requestedAt,
         p.processed_at AS processedAt, pp.id AS partnerProfileId,
         pp.partner_code AS partnerId, pp.promo_code AS promoCode,
         u.email, u.full_name AS name
       FROM partner_payouts p
       JOIN partner_profiles pp ON pp.id = p.partner_profile_id
       JOIN users u ON u.id = pp.user_id
       ${where}
       ORDER BY p.requested_at DESC`,
    ).all(...(status === 'all' ? [] : [status]));
    res.set('Cache-Control', 'no-store');
    res.json({ payouts: rows });
  });

  app.patch('/api/admin/partner-payouts/:id', adminOnly, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Некорректный идентификатор заявки.');
    const status = req.body?.status;
    const note = String(req.body?.note ?? '').trim();
    const payout = processPartnerPayout(db, id, status, note);
    res.json({ payout });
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
    db.exec('BEGIN IMMEDIATE');
    try {
      const info = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(req.body.status, id);
      if (info.changes === 0) throw new HttpError(404, 'Заказ не найден.');
      handleOrderStatusForPartner(db, id, req.body.status);
      const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      db.exec('COMMIT');
      res.json({ order: serializeOrder(db, row) });
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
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
