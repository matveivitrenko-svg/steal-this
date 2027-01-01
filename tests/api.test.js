import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { loadConfig } from '../server/config.js';
import { migrate, openDatabase } from '../server/db.js';
import { createPasswordResetToken, ensureAdmin } from '../server/auth.js';
import { createApp } from '../server/app.js';

let ADMIN_PASSWORD = 'Test-password-123!';

let tmpDir;
let db;
let server;
let base;
let uploadDir;
let adminCookie = '';
let lastGeoIp = null;

const state = {
  shoes: null,
  clothes: null,
  accessories: null,
  product1: null,
  product2: null,
};

// ---------- helpers ----------

async function req(method, urlPath, options = {}) {
  const { json, form, cookie, xrw = false, rawBody, headers = {} } = options;
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (xrw) h['X-Requested-With'] = 'XMLHttpRequest';
  let body;
  if (json !== undefined) {
    h['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form !== undefined) {
    body = form;
  } else if (rawBody !== undefined) {
    if (!h['Content-Type']) h['Content-Type'] = 'application/json';
    body = rawBody;
  }
  const res = await fetch(base + urlPath, { method, headers: h, body });
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, headers: res.headers, data, setCookies };
}

const adminReq = (method, urlPath, options = {}) =>
  req(method, urlPath, { ...options, cookie: adminCookie, xrw: method !== 'GET' && method !== 'HEAD' });

function makeImage(width, height, color, format = 'png') {
  const pipeline = sharp({ create: { width, height, channels: 3, background: color } });
  if (format === 'jpeg') return pipeline.jpeg({ quality: 88 }).toBuffer();
  if (format === 'webp') return pipeline.webp().toBuffer();
  return pipeline.png().toBuffer();
}

function file(name, type, buffer) {
  return { name, type, buffer };
}

function buildProductForm(data, files) {
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  for (const item of files) {
    form.append('images', new Blob([item.buffer], { type: item.type }), item.name);
  }
  return form;
}

async function uploadFiles() {
  const entries = await fsp.readdir(uploadDir);
  return entries.filter((name) => name.endsWith('.webp')).sort();
}

async function fetchUpload(urlPath) {
  const res = await fetch(base + urlPath);
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
}

async function createProduct(payload, files) {
  return adminReq('POST', '/api/admin/products', {
    form: buildProductForm(payload, files),
  });
}

// ---------- lifecycle ----------

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'steal-this-api-'));
  uploadDir = path.join(tmpDir, 'uploads');
  const config = loadConfig({
    dbPath: path.join(tmpDir, 'test.db'),
    uploadDir,
    port: 0,
    adminUsername: 'admin',
    adminPassword: ADMIN_PASSWORD,
    autoSeed: false,
    trustProxy: false,
    cookieSecure: 'false',
    sessionDays: 7,
    nodeEnv: 'test',
  });
  db = openDatabase(config.dbPath);
  await ensureAdmin(db, config);
  const app = createApp({
    db,
    config,
    resolveCountry: async (ip) => {
      lastGeoIp = ip;
      throw new Error('test GeoIP outage');
    },
    exchangeRateService: {
      async getRates() {
        return {
          base: 'USD',
          rates: { USD: 1, EUR: 0.9 },
          updatedAt: 'test-rate-cache',
          stale: true,
        };
      },
    },
  });
  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.on('error', reject);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (db) db.close();
  if (tmpDir) await fsp.rm(tmpDir, { recursive: true, force: true });
});

// ---------- tests ----------

test('migration adds stock_status and preserves legacy in_stock values', () => {
  const legacy = new DatabaseSync(':memory:');
  try {
    legacy.exec(`
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        created_at TEXT NOT NULL
      );
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        price INTEGER NOT NULL CHECK (price >= 0),
        description TEXT NOT NULL DEFAULT '',
        material TEXT NOT NULL DEFAULT '' CHECK (length(material) <= 500),
        category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
        in_stock INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
        is_popular INTEGER NOT NULL DEFAULT 0 CHECK (is_popular IN (0, 1)),
        sizes TEXT NOT NULL DEFAULT '[]',
        colors TEXT NOT NULL DEFAULT '[]',
        colors_input TEXT NOT NULL DEFAULT '' CHECK (length(colors_input) <= 150),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE product_images (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        card_filename TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        is_main INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `);
    legacy.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run('Кроссовки', '2026-01-01');
    const insert = legacy.prepare(
      `INSERT INTO products (slug, name, price, category_id, in_stock, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const legacyProduct = insert.run('legacy-in-stock', 'В наличии', 10, 1, 1, '2026-01-01', '2026-01-01');
    legacy.prepare('UPDATE products SET colors_input = ? WHERE id = ?').run(
      'x'.repeat(150),
      Number(legacyProduct.lastInsertRowid),
    );
    legacy
      .prepare(
        `INSERT INTO product_images (product_id, filename, card_filename, width, height, position, is_main, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(Number(legacyProduct.lastInsertRowid), 'legacy.webp', 'legacy-card.webp', 300, 400, 0, 1, '2026-01-01');
    insert.run('legacy-out', 'Нет в наличии', 20, 1, 0, '2026-01-01', '2026-01-01');

    migrate(legacy);
    const rows = legacy
      .prepare('SELECT slug, in_stock, stock_status, material FROM products ORDER BY id ASC')
      .all()
      .map((row) => ({ ...row }));
    assert.deepEqual(rows, [
      { slug: 'legacy-in-stock', in_stock: 1, stock_status: 'in_stock', material: '' },
      { slug: 'legacy-out', in_stock: 0, stock_status: 'out_of_stock', material: '' },
    ]);
    assert.equal(
      legacy.prepare("SELECT COUNT(*) AS count FROM categories WHERE name = 'Обувь'").get().count,
      1,
    );
    assert.equal(
      legacy.prepare("SELECT COUNT(*) AS count FROM categories WHERE name = 'Кроссовки'").get().count,
      0,
    );
    const productsSchema = legacy
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'products'")
      .get().sql;
    assert.match(productsSchema, /colors_input\)\s*<=\s*300/);
    legacy
      .prepare('UPDATE products SET colors_input = ? WHERE slug = ?')
      .run('x'.repeat(300), 'legacy-in-stock');
    assert.equal(
      legacy.prepare('SELECT length(colors_input) AS length FROM products WHERE slug = ?').get('legacy-in-stock')
        .length,
      300,
    );
    assert.equal(legacy.prepare('SELECT COUNT(*) AS count FROM product_images').get().count, 1);
    assert.deepEqual(legacy.prepare('PRAGMA foreign_key_check').all(), []);

    // Repeated migration is safe.
    migrate(legacy);
  } finally {
    legacy.close();
  }
});

test('security-sensitive configuration rejects public data paths and unsafe production cookies', () => {
  const baseConfig = loadConfig();
  assert.throws(
    () =>
      loadConfig({
        dbPath: path.join(baseConfig.distDir, 'store.db'),
      }),
    /DATABASE_PATH.*вне dist/,
  );
  assert.throws(
    () =>
      loadConfig({
        uploadDir: path.join(baseConfig.distDir, 'uploads'),
      }),
    /UPLOAD_DIR.*вне dist/,
  );
  assert.throws(
    () =>
      loadConfig({
        nodeEnv: 'production',
        cookieSecure: 'false',
      }),
    /COOKIE_SECURE=false/,
  );
  assert.equal(loadConfig({ nodeEnv: 'production', cookieSecure: undefined }).cookieSecure, 'true');
});

test('health, storefront and security headers', async () => {
  const health = await req('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.ok(!Number.isNaN(Date.parse(health.data.time)));

  const store = await req('GET', '/api/storefront');
  assert.equal(store.status, 200);
  assert.deepEqual(store.data.products, []);
  assert.equal(store.data.categories.length, 8);
  assert.deepEqual(store.data.shipping, { freeFrom: 0, cost: 0 });
  assert.equal(store.headers.get('cache-control'), 'no-store');

  // Helmet security headers
  const csp = store.headers.get('content-security-policy');
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(!csp.includes("script-src 'self' 'unsafe-inline'"));
  assert.equal(store.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(store.headers.get('x-powered-by'), null);
  assert.equal(store.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  const missing = await req('GET', '/api/does-not-exist');
  assert.equal(missing.status, 404);
  assert.ok(missing.data.error);
});

test('GeoIP outage falls back safely without blocking storefront; forwarded IP is not trusted', async () => {
  const location = await req('GET', '/api/visitor-location', {
    headers: { 'X-Forwarded-For': '8.8.8.8', 'CF-IPCountry': 'US' },
  });
  assert.equal(location.status, 200);
  assert.deepEqual(location.data, { countryCode: null, currencyCode: 'EUR' });
  assert.notEqual(lastGeoIp, '8.8.8.8', 'client-provided forwarding headers do not override the socket IP');

  const rates = await req('GET', '/api/exchange-rates');
  assert.equal(rates.status, 200);
  assert.equal(rates.data.rates.EUR, 0.9);
  assert.equal(rates.data.stale, true);

  const store = await req('GET', '/api/storefront');
  assert.equal(store.status, 200);
  assert.equal(Array.isArray(store.data.products), true);
});

test('admin API is protected: auth, session hashing and CSRF header', async () => {
  assert.equal((await req('GET', '/api/admin/products')).status, 401);
  assert.equal((await req('GET', '/api/admin/categories')).status, 401);
  assert.equal((await req('GET', '/api/admin/orders')).status, 401);

  const me = await req('GET', '/api/auth/me');
  assert.equal(me.status, 200);
  assert.deepEqual(me.data, { user: null });
  assert.equal(me.headers.get('cache-control'), 'no-store');

  // Forged session token with a valid header is rejected.
  const forged = await req('POST', '/api/admin/categories', {
    json: { name: 'Взлом' },
    cookie: 'steal_session=deadbeef',
    xrw: true,
  });
  assert.equal(forged.status, 401);

  // Wrong password / missing credentials
  const wrong = await req('POST', '/api/auth/login', {
    json: { username: 'admin', password: 'wrong-password' },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.setCookies.length, 0);
  assert.ok(wrong.data.error);

  const empty = await req('POST', '/api/auth/login', { json: { username: '', password: '' } });
  assert.equal(empty.status, 422);
  assert.ok(empty.data.fields.username);

  const login = await req('POST', '/api/auth/login', {
    json: { username: 'ADMIN', password: ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  assert.deepEqual(login.data, { user: { username: 'admin' } });
  assert.equal(login.setCookies.length, 1);
  const setCookie = login.setCookies[0];
  assert.match(setCookie, /^steal_session=[a-f0-9]{64};/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Path=\//);
  adminCookie = setCookie.split(';')[0];

  // Only the SHA-256 hash of the session token is stored in the database.
  const token = adminCookie.split('=')[1];
  const sessionRow = db.prepare('SELECT token_hash FROM sessions').get();
  assert.notEqual(sessionRow.token_hash, token);
  assert.match(sessionRow.token_hash, /^[a-f0-9]{64}$/);

  // Passwords are stored as bcrypt hashes, never in plain text.
  const adminRow = db.prepare('SELECT password_hash FROM admins WHERE username = ?').get('admin');
  assert.match(adminRow.password_hash, /^\$2[aby]\$/);
  assert.ok(!adminRow.password_hash.includes(ADMIN_PASSWORD));

  const meAuth = await req('GET', '/api/auth/me', { cookie: adminCookie });
  assert.deepEqual(meAuth.data, { user: { username: 'admin' } });

  // State-changing admin requests without the custom header are rejected…
  const noHeader = await req('POST', '/api/admin/categories', {
    json: { name: 'Без заголовка' },
    cookie: adminCookie,
  });
  assert.equal(noHeader.status, 403);

  // …and the session is still valid with the header.
  const withHeader = await adminReq('GET', '/api/admin/products');
  assert.equal(withHeader.status, 200);
  assert.deepEqual(withHeader.data.products, []);
});

test('one-time password reset tokens are hashed, expire, and revoke sessions', async () => {
  const adminId = db.prepare('SELECT id FROM admins WHERE username = ?').get('admin').id;
  const { token } = createPasswordResetToken(db, adminId);
  const stored = db.prepare('SELECT token_hash FROM password_reset_tokens WHERE admin_id = ?').get(adminId);
  assert.notEqual(stored.token_hash, token);
  assert.match(stored.token_hash, /^[a-f0-9]{64}$/);

  const noCsrf = await req('POST', '/api/auth/reset-password', {
    json: { token, password: 'a-new-password-that-is-long-enough' },
  });
  assert.equal(noCsrf.status, 403);

  const weak = await req('POST', '/api/auth/reset-password', {
    json: { token, password: 'too-short' },
    xrw: true,
  });
  assert.equal(weak.status, 422);

  const oldCookie = adminCookie;
  const newPassword = 'A-new-unique-password-2026!';
  const reset = await req('POST', '/api/auth/reset-password', {
    json: { token, password: newPassword },
    xrw: true,
  });
  assert.equal(reset.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM password_reset_tokens').get().count, 0);
  assert.equal((await req('GET', '/api/admin/products', { cookie: oldCookie })).status, 401);

  const replay = await req('POST', '/api/auth/reset-password', {
    json: { token, password: 'Another-new-password-2026!' },
    xrw: true,
  });
  assert.equal(replay.status, 400);

  const oldLogin = await req('POST', '/api/auth/login', {
    json: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await req('POST', '/api/auth/login', {
    json: { username: 'admin', password: newPassword },
  });
  assert.equal(newLogin.status, 200);
  ADMIN_PASSWORD = newPassword;
  adminCookie = newLogin.setCookies[0].split(';')[0];

  const expired = createPasswordResetToken(db, adminId);
  db.prepare('UPDATE password_reset_tokens SET expires_at = ?').run(
    new Date(Date.now() - 1000).toISOString(),
  );
  const expiredAttempt = await req('POST', '/api/auth/reset-password', {
    json: { token: expired.token, password: 'Expired-reset-password-2026!' },
    xrw: true,
  });
  assert.equal(expiredAttempt.status, 400);
});

test('categories: create, rename, duplicates and validation', async () => {
  const initial = await adminReq('GET', '/api/admin/categories');
  assert.equal(initial.status, 200);
  const requiredNames = [
    'Обувь',
    'Головные уборы',
    'Верхняя одежда',
    'Нижняя одежда',
    'Носки',
    'Сумки',
  ];
  assert.ok(requiredNames.every((name) => initial.data.categories.some((category) => category.name === name)));
  assert.equal(initial.data.categories.some((category) => category.name === 'Кроссовки'), false);
  state.shoes = initial.data.categories.find((category) => category.name === 'Обувь');
  state.clothes = initial.data.categories.find((category) => category.name === 'Одежда');
  state.accessories = initial.data.categories.find((category) => category.name === 'Аксессуары');

  // Duplicate regardless of case (Cyrillic-aware)
  const dup = await adminReq('POST', '/api/admin/categories', { json: { name: 'обувь' } });
  assert.equal(dup.status, 409);
  assert.ok(dup.data.fields.name);

  const short = await adminReq('POST', '/api/admin/categories', { json: { name: 'A' } });
  assert.equal(short.status, 422);
  assert.ok(short.data.fields.name);

  const long = await adminReq('POST', '/api/admin/categories', { json: { name: 'Я'.repeat(41) } });
  assert.equal(long.status, 422);

  const missing = await adminReq('POST', '/api/admin/categories', { json: {} });
  assert.equal(missing.status, 422);

  const custom = await adminReq('POST', '/api/admin/categories', { json: { name: 'Тестовая категория' } });
  assert.equal(custom.status, 201);
  const rename = await adminReq('PUT', `/api/admin/categories/${custom.data.category.id}`, {
    json: { name: 'Тестовая категория новая' },
  });
  assert.equal(rename.status, 200);
  assert.equal(rename.data.category.name, 'Тестовая категория новая');

  const renameDup = await adminReq('PUT', `/api/admin/categories/${custom.data.category.id}`, {
    json: { name: 'ОБУВЬ' },
  });
  assert.equal(renameDup.status, 409);

  const renameMissing = await adminReq('PUT', '/api/admin/categories/99999', { json: { name: 'Нет' } });
  assert.equal(renameMissing.status, 404);

  const renameBadId = await adminReq('PUT', '/api/admin/categories/abc', { json: { name: 'Нет' } });
  assert.equal(renameBadId.status, 400);

  const list = await adminReq('GET', '/api/admin/categories');
  assert.equal(list.status, 200);
  assert.equal(list.data.categories.length, 9);

  const publicStore = await req('GET', '/api/storefront');
  assert.equal(publicStore.data.categories.length, 9);
  assert.equal((await adminReq('DELETE', `/api/admin/categories/${custom.data.category.id}`)).status, 200);
});

test('creating a product: upload, order, main photo selection and file storage', async () => {
  const green = await makeImage(240, 400, { r: 40, g: 170, b: 90 }, 'png'); // uploaded 1st → new:0
  const red = await makeImage(320, 300, { r: 200, g: 50, b: 40 }, 'jpeg'); // uploaded 2nd → new:1
  const blue = await makeImage(500, 500, { r: 40, g: 80, b: 200 }, 'webp'); // uploaded 3rd → new:2

  const payload = {
    name: '  Тестовый   Кроссовок  ',
    brand: '  Nike  ',
    authenticity: 'original',
    price: '100',
    description: 'Описание тестового товара.',
    material: '  100%   хлопок  ',
    categoryId: state.shoes.id,
    sizes: '41, 42, 41, 43',
    colors: 'Чёрный, Белый, чёрный, Красный',
    inStock: true,
    isPopular: true,
    // Deliberately different from upload order; green (new:0) is the main photo.
    imageOrder: ['new:2', 'new:0', 'new:1'],
    mainRef: 'new:0',
    imageColors: ['Белый', 'Чёрный', 'Красный'],
  };
  const files = [
    file('фото с пробелом.png', 'image/png', green),
    file('red.jpg', 'image/jpeg', red),
    file('blue.webp', 'image/webp', blue),
  ];

  const res = await createProduct(payload, files);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const product = res.data.product;
  state.product1 = product;

  assert.equal(product.name, 'Тестовый Кроссовок');
  assert.equal(product.brand, 'Nike');
  assert.equal(product.authenticity, 'original');
  assert.equal(product.price, 100);
  assert.equal(product.material, '100% хлопок');
  assert.equal(product.categoryId, state.shoes.id);
  assert.equal(product.categoryName, 'Обувь');
  assert.equal(product.inStock, true);
  assert.equal(product.stockStatus, 'in_stock');
  assert.equal(product.isPopular, true);
  assert.deepEqual(product.sizes, ['41', '42', '43']);
  assert.deepEqual(product.colors, ['Чёрный', 'Белый', 'Красный']);
  assert.match(product.slug, /^[a-z0-9-]+$/);
  assert.equal(product.images.length, 3);
  assert.deepEqual(product.images.map((image) => image.color), ['Белый', 'Чёрный', 'Красный']);

  // Image order follows imageOrder (blue, green, red) and the main photo is green.
  assert.deepEqual(
    product.images.map((image) => [image.width, image.height]),
    [
      [500, 500],
      [240, 400],
      [320, 300],
    ],
  );
  assert.deepEqual(
    product.images.map((image) => image.isMain),
    [false, true, false],
  );
  assert.equal(product.mainImage, product.images[1].cardUrl);
  assert.equal(product.mainImageFull, product.images[1].url);

  // Server-generated names only: UUID.webp / UUID-card.webp
  for (const image of product.images) {
    assert.match(image.url, /^\/uploads\/[0-9a-f-]{36}\.webp$/);
    assert.match(image.cardUrl, /^\/uploads\/[0-9a-f-]{36}-card\.webp$/);
  }

  // Six files on disk: full + card for each of the 3 photos.
  const filesOnDisk = await uploadFiles();
  assert.equal(filesOnDisk.length, 6);
  for (const name of filesOnDisk) {
    assert.match(name, /^[0-9a-f-]{36}(-card)?\.webp$/);
  }

  // Uploaded files are served as immutable WebP images with safe headers.
  for (const image of product.images) {
    for (const url of [image.url, image.cardUrl]) {
      const fileRes = await fetchUpload(url);
      assert.equal(fileRes.status, 200);
      assert.equal(fileRes.headers.get('content-type'), 'image/webp');
      assert.match(fileRes.headers.get('cache-control'), /immutable/);
      assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(fileRes.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(fileRes.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(fileRes.buffer.subarray(8, 12).toString('ascii'), 'WEBP');
      assert.ok(fileRes.buffer.length > 100);
    }
  }

  const publicStore = await req('GET', '/api/storefront');
  assert.equal(publicStore.data.products.length, 1);
  assert.equal(publicStore.data.products[0].mainImage, product.images[1].cardUrl);
  assert.equal(publicStore.data.products[0].images.length, 3);

  const bySlug = await req('GET', `/api/products/${product.slug}`);
  assert.equal(bySlug.status, 200);
  assert.equal(bySlug.data.product.id, product.id);
  assert.equal(bySlug.data.product.images.length, 3);

  const unknownSlug = await req('GET', '/api/products/no-such-product');
  assert.equal(unknownSlug.status, 404);

  // Static handler refuses directory and traversal tricks.
  const traversal = await fetch(`${base}/uploads/..%2f..%2fpackage.json`);
  assert.ok([400, 403, 404].includes(traversal.status));
  assert.ok(!(await traversal.text()).includes('steal-this-store'));
});

test('product creation validation: fields, MIME types, image references and limits', async () => {
  const png = await makeImage(200, 200, { r: 120, g: 120, b: 120 });
  const basePayload = {
    name: 'Валидный товар',
    price: 50,
    description: '',
    categoryId: state.shoes.id,
    sizes: '',
    colors: '',
    inStock: true,
    isPopular: false,
    imageOrder: ['new:0'],
    mainRef: 'new:0',
  };
  const filesBefore = await uploadFiles();

  // No files
  const noFiles = await adminReq('POST', '/api/admin/products', {
    form: buildProductForm(basePayload, []),
  });
  assert.equal(noFiles.status, 422);
  assert.ok(noFiles.data.fields.images);

  // No data field
  const noData = new FormData();
  noData.append('images', new Blob([png], { type: 'image/png' }), 'a.png');
  const noDataRes = await adminReq('POST', '/api/admin/products', { form: noData });
  assert.equal(noDataRes.status, 400);

  // Field validation
  const invalid = await createProduct(
    {
      name: 'A',
      brand: 'b'.repeat(61),
      authenticity: 'maybe',
      price: 0,
      description: 'x'.repeat(3001),
      material: 'x'.repeat(501),
      categoryId: 999999,
      sizes: Array.from({ length: 25 }, (_, i) => `S${i}`).join(','),
      colors: Array.from({ length: 17 }, (_, i) => `Цвет ${i}`).join(','),
      inStock: true,
      isPopular: false,
      imageOrder: ['new:0'],
      mainRef: 'new:0',
    },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(invalid.status, 422);
  for (const field of ['name', 'brand', 'authenticity', 'price', 'description', 'material', 'categoryId', 'sizes', 'colors']) {
    assert.ok(invalid.data.fields[field], `expected error for ${field}`);
  }

  // Price must be a whole number
  const fractional = await createProduct({ ...basePayload, price: 99.5 }, [
    file('ok.png', 'image/png', png),
  ]);
  assert.equal(fractional.status, 422);
  assert.ok(fractional.data.fields.price);

  // Stock status must be one of the three supported values.
  const badStockStatus = await createProduct(
    { ...basePayload, stockStatus: 'preorder' },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(badStockStatus.status, 422);
  assert.ok(badStockStatus.data.fields.stockStatus);

  // The full colors input is limited to 300 characters.
  const longColor = await createProduct(
    { ...basePayload, colors: 'x'.repeat(301) },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(longColor.status, 422);
  assert.ok(longColor.data.fields.colors);

  const missingColorPhoto = await createProduct(
    {
      ...basePayload,
      colors: 'Красный, Синий',
      imageColors: ['Красный'],
    },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(missingColorPhoto.status, 422);
  assert.ok(missingColorPhoto.data.fields.images);
  const noColorPhotos = await createProduct(
    { ...basePayload, colors: 'Красный, Синий' },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(noColorPhotos.status, 422);
  assert.ok(noColorPhotos.data.fields.images);

  // Unsupported declared MIME type
  const badMime = await createProduct(basePayload, [file('note.txt', 'text/plain', Buffer.from('hello'))]);
  assert.equal(badMime.status, 400);

  // Declared as an image, but the bytes are not an image
  const fakeImage = await createProduct(basePayload, [file('fake.png', 'image/png', Buffer.from('not an image'))]);
  assert.equal(fakeImage.status, 400);

  // Image with suspicious MIME but valid PNG bytes still goes through sharp validation by metadata
  const small = await makeImage(40, 40, { r: 10, g: 10, b: 10 });
  const tooSmall = await createProduct(basePayload, [file('tiny.png', 'image/png', small)]);
  assert.equal(tooSmall.status, 400);
  assert.match(tooSmall.data.error, /80×80/);

  // Image order / main reference mismatches
  const mismatch = await createProduct(
    { ...basePayload, imageOrder: ['new:0', 'new:1'] },
    [file('ok.png', 'image/png', png)],
  );
  assert.equal(mismatch.status, 422);
  assert.ok(mismatch.data.fields.images);

  const duplicateRef = await createProduct(
    { ...basePayload, imageOrder: ['new:0', 'new:0'], mainRef: 'new:0' },
    [file('a.png', 'image/png', png), file('b.png', 'image/png', png)],
  );
  assert.equal(duplicateRef.status, 422);

  const badMain = await createProduct({ ...basePayload, mainRef: 'new:1' }, [
    file('ok.png', 'image/png', png),
  ]);
  assert.equal(badMain.status, 422);
  assert.ok(badMain.data.fields.images);

  const existingOnCreate = await createProduct({ ...basePayload, imageOrder: ['existing:1'], mainRef: 'existing:1' }, [
    file('ok.png', 'image/png', png),
  ]);
  assert.equal(existingOnCreate.status, 400);

  const badRef = await createProduct({ ...basePayload, imageOrder: ['new:abc'], mainRef: 'new:abc' }, [
    file('ok.png', 'image/png', png),
  ]);
  assert.equal(badRef.status, 400);

  // More than 50 files in one request
  const fiftyOne = Array.from({ length: 51 }, (_, i) => file(`p${i}.png`, 'image/png', png));
  const tooMany = await createProduct(
    {
      ...basePayload,
      imageOrder: fiftyOne.map((_, i) => `new:${i}`),
    },
    fiftyOne,
  );
  assert.equal(tooMany.status, 400);

  const fifty = Array.from({ length: 50 }, (_, i) => file(`valid-${i}.png`, 'image/png', png));
  const atLimits = await createProduct(
    {
      ...basePayload,
      material: 'м'.repeat(500),
      colors: 'x'.repeat(300),
      imageOrder: fifty.map((_, i) => `new:${i}`),
    },
    fifty,
  );
  assert.equal(atLimits.status, 201, JSON.stringify(atLimits.data));
  assert.equal(atLimits.data.product.material.length, 500);
  assert.equal(atLimits.data.product.colors[0].length, 300);
  assert.equal(atLimits.data.product.images.length, 50);
  assert.equal((await adminReq('DELETE', `/api/admin/products/${atLimits.data.product.id}`)).status, 200);

  // Failed uploads must not leave files behind or create products.
  assert.deepEqual(await uploadFiles(), filesBefore);
  const store = await req('GET', '/api/storefront');
  assert.equal(store.data.products.length, 1);
});

test('editing a product: reorder, replace main photo, add and delete files', async () => {
  const p1 = state.product1;
  const [imgBlue, imgGreen, imgRed] = p1.images;
  const filesBefore = await uploadFiles();
  assert.equal(filesBefore.length, 6);

  const yellow = await makeImage(300, 300, { r: 230, g: 200, b: 40 }, 'png');
  const payload = {
    name: 'Тестовый Кроссовок 2',
    price: 80,
    description: 'Обновлённое описание.',
    material: 'Мягкий флис',
    categoryId: state.clothes.id,
    sizes: 'M, L',
    colors: 'Белый, Красный, белый',
    inStock: true,
    isPopular: false,
    // Keep red and blue, drop green (old main), add a new photo; red becomes main.
    imageOrder: [`existing:${imgRed.id}`, 'new:0', `existing:${imgBlue.id}`],
    mainRef: `existing:${imgRed.id}`,
    imageColors: ['Красный', 'Красный', 'Белый'],
  };

  const res = await adminReq('PUT', `/api/admin/products/${p1.id}`, {
    form: buildProductForm(payload, [file('yellow.png', 'image/png', yellow)]),
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  const updated = res.data.product;
  state.product1 = updated;

  assert.equal(updated.name, 'Тестовый Кроссовок 2');
  assert.equal(updated.price, 80);
  assert.equal(updated.material, 'Мягкий флис');
  assert.equal(updated.categoryId, state.clothes.id);
  assert.equal(updated.categoryName, 'Одежда');
  assert.deepEqual(updated.sizes, ['M', 'L']);
  assert.deepEqual(updated.colors, ['Белый', 'Красный']);
  assert.equal(updated.isPopular, false);
  assert.equal(updated.slug, p1.slug, 'slug stays stable after rename');

  assert.deepEqual(
    updated.images.map((image) => [image.width, image.height, image.isMain]),
    [
      [320, 300, true],
      [300, 300, false],
      [500, 500, false],
    ],
  );
  assert.equal(updated.images[0].id, imgRed.id);
  assert.equal(updated.images[2].id, imgBlue.id);
  assert.equal(typeof updated.images[1].id, 'number');
  assert.ok(![imgRed.id, imgBlue.id, imgGreen.id].includes(updated.images[1].id));
  assert.equal(updated.mainImage, imgRed.cardUrl);
  assert.equal(updated.images[0].url, imgRed.url);

  // Files: green's full + card were deleted, red/blue stay, new yellow added.
  const filesAfter = await uploadFiles();
  assert.equal(filesAfter.length, 6);
  assert.ok(!filesAfter.includes(path.basename(imgGreen.url)));
  assert.ok(!filesAfter.includes(path.basename(imgGreen.cardUrl)));
  assert.ok(filesAfter.includes(path.basename(imgBlue.url)));
  assert.ok(filesAfter.includes(path.basename(imgRed.cardUrl)));
  assert.equal((await fetchUpload(imgGreen.url)).status, 404);
  assert.equal((await fetchUpload(imgGreen.cardUrl)).status, 404);
  assert.equal((await fetchUpload(imgBlue.url)).status, 200);
  assert.equal((await fetchUpload(imgRed.cardUrl)).status, 200);
  const newImage = updated.images[1];
  assert.equal((await fetchUpload(newImage.url)).status, 200);

  // Public pages reflect the update
  const store = await req('GET', '/api/storefront');
  assert.equal(store.data.products[0].name, 'Тестовый Кроссовок 2');
  assert.equal(store.data.products[0].mainImage, imgRed.cardUrl);

  // Invalid edits do not change the product or its files
  const foreignRef = await adminReq('PUT', `/api/admin/products/${p1.id}`, {
    form: buildProductForm(
      { ...payload, imageOrder: ['existing:999999'], mainRef: 'existing:999999' },
      [],
    ),
  });
  assert.equal(foreignRef.status, 422);

  const duplicateExisting = await adminReq('PUT', `/api/admin/products/${p1.id}`, {
    form: buildProductForm(
      {
        ...payload,
        imageOrder: [`existing:${imgRed.id}`, `existing:${imgRed.id}`],
        mainRef: `existing:${imgRed.id}`,
      },
      [],
    ),
  });
  assert.equal(duplicateExisting.status, 422);

  const emptyOrder = await adminReq('PUT', `/api/admin/products/${p1.id}`, {
    form: buildProductForm({ ...payload, imageOrder: [], mainRef: '' }, []),
  });
  assert.equal(emptyOrder.status, 422);

  const unusedNewFile = await adminReq('PUT', `/api/admin/products/${p1.id}`, {
    form: buildProductForm(payload, [
      file('unused-1.png', 'image/png', yellow),
      file('unused-2.png', 'image/png', yellow),
    ]),
  });
  assert.equal(unusedNewFile.status, 422);

  const unknownProduct = await adminReq('PUT', '/api/admin/products/99999', {
    form: buildProductForm(payload, []),
  });
  assert.equal(unknownProduct.status, 404);

  const badId = await adminReq('PUT', '/api/admin/products/abc', {
    form: buildProductForm(payload, []),
  });
  assert.equal(badId.status, 400);

  assert.deepEqual(await uploadFiles(), filesAfter);
  const unchanged = await req('GET', `/api/products/${p1.slug}`);
  assert.equal(unchanged.data.product.name, 'Тестовый Кроссовок 2');
  assert.equal(unchanged.data.product.material, 'Мягкий флис');
  assert.equal(unchanged.data.product.images.length, 3);

  // Second product with the same name gets a unique slug; no sizes, cheaper price.
  const small = await makeImage(150, 150, { r: 0, g: 150, b: 160 });
  const second = await createProduct(
    {
      name: 'Тестовый Кроссовок 2',
      price: 20,
      description: 'Второй товар.',
      categoryId: state.shoes.id,
      sizes: '',
      stockStatus: 'on_order',
      isPopular: true,
      imageOrder: ['new:0'],
      mainRef: 'new:0',
    },
    [file('second.png', 'image/png', small)],
  );
  assert.equal(second.status, 201, JSON.stringify(second.data));
  state.product2 = second.data.product;
  assert.notEqual(state.product2.slug, p1.slug);
  assert.match(state.product2.slug, /^testovyy-krossovok-2(-\d+)?$/);
  assert.deepEqual(state.product2.sizes, []);
  assert.deepEqual(state.product2.colors, []);
  assert.equal(second.data.product.stockStatus, 'on_order');
  assert.equal(second.data.product.inStock, true);
  assert.equal((await uploadFiles()).length, 8);

  // Stock updates: new stockStatus field and legacy boolean inStock input.
  const out = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, { json: { inStock: false } });
  assert.equal(out.status, 200);
  assert.equal(out.data.product.inStock, false);
  assert.equal(out.data.product.stockStatus, 'out_of_stock');

  const back = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, { json: { inStock: true } });
  assert.equal(back.status, 200);
  assert.equal(back.data.product.inStock, true);
  assert.equal(back.data.product.stockStatus, 'in_stock');

  const onOrder = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, {
    json: { stockStatus: 'on_order' },
  });
  assert.equal(onOrder.status, 200);
  assert.equal(onOrder.data.product.stockStatus, 'on_order');
  assert.equal(onOrder.data.product.inStock, true);

  // stockStatus takes precedence when both fields are sent.
  const precedence = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, {
    json: { inStock: false, stockStatus: 'on_order' },
  });
  assert.equal(precedence.status, 200);
  assert.equal(precedence.data.product.stockStatus, 'on_order');
  assert.equal(precedence.data.product.inStock, true);

  const backToStock = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, {
    json: { stockStatus: 'in_stock' },
  });
  assert.equal(backToStock.status, 200);
  assert.equal(backToStock.data.product.stockStatus, 'in_stock');
  assert.equal(backToStock.data.product.inStock, true);

  const badStock = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, { json: { inStock: 'yes' } });
  assert.equal(badStock.status, 422);
  const badStockStatus = await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, {
    json: { stockStatus: 'preorder' },
  });
  assert.equal(badStockStatus.status, 422);
  const missingStock = await adminReq('PATCH', '/api/admin/products/99999/stock', {
    json: { stockStatus: 'on_order' },
  });
  assert.equal(missingStock.status, 404);

  // Categories that still contain products cannot be deleted.
  const busy = await adminReq('DELETE', `/api/admin/categories/${state.shoes.id}`);
  assert.equal(busy.status, 409);
  const missingCategory = await adminReq('DELETE', '/api/admin/categories/99999');
  assert.equal(missingCategory.status, 404);
});

test('orders: server-side pricing, free delivery and validation', async () => {
  const p1 = state.product1; // 80 $, sizes M/L
  const p2 = state.product2; // 20 $, no sizes

  const customer = {
    name: '  Иван   Петров ',
    phone: '+7 (700) 555-14-28',
    email: 'ivan@example.com',
    deliveryMethod: 'courier',
    paymentMethod: 'manager',
    city: 'Алматы',
    address: 'ул. Абая, 12, кв. 45',
    comment: 'Позвоните заранее.',
    consent: true,
  };

  // Order A: 2×80 + 1×20 = 180 $ → free delivery. Client-sent prices are ignored.
  // p2 is marked «Под заказ» and stays orderable.
  const orderA = await req('POST', '/api/orders', {
    json: {
      customer,
      items: [
        { productId: p1.id, size: 'M', color: 'Белый', imageId: p1.images[2].id, quantity: 2, price: 1 },
        { productId: p2.id, size: 'XL', quantity: 1, price: 1 },
      ],
      subtotal: 1,
      shipping: 999,
      total: 1,
    },
  });
  assert.equal(orderA.status, 201, JSON.stringify(orderA.data));
  assert.equal(orderA.data.order.number, 'ST-00001');
  assert.equal(orderA.data.order.subtotal, 180);
  assert.equal(orderA.data.order.shipping, 0);
  assert.equal(orderA.data.order.total, 180);
  assert.equal(orderA.data.order.paymentMethod, 'manager');
  assert.equal(orderA.data.order.status, 'new');

  // Order B: delivery is free, even for this smaller order; manager payment.
  const orderB = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, deliveryMethod: 'courier', paymentMethod: 'manager' },
      items: [
        { productId: p1.id, size: 'L', color: 'Красный', imageId: p1.images[0].id, quantity: 1 },
        { productId: p2.id, quantity: 1 },
      ],
    },
  });
  assert.equal(orderB.status, 201);
  assert.equal(orderB.data.order.number, 'ST-00002');
  assert.equal(orderB.data.order.subtotal, 100);
  assert.equal(orderB.data.order.shipping, 0);
  assert.equal(orderB.data.order.total, 100);
  assert.equal(orderB.data.order.paymentMethod, 'manager');

  // Order C: delivery is free for every order total.
  const orderC = await req('POST', '/api/orders', {
    json: {
      customer,
      items: [{ productId: p1.id, size: 'L', color: 'Белый', imageId: p1.images[2].id, quantity: 1 }],
    },
  });
  assert.equal(orderC.status, 201);
  assert.equal(orderC.data.order.number, 'ST-00003');
  assert.equal(orderC.data.order.subtotal, 80);
  assert.equal(orderC.data.order.shipping, 0);
  assert.equal(orderC.data.order.total, 80);

  // Order D: another low-subtotal order with free delivery.
  const orderD = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, paymentMethod: 'manager' },
      items: [{ productId: p1.id, size: 'M', color: 'Красный', imageId: p1.images[0].id, quantity: 1 }],
    },
  });
  assert.equal(orderD.status, 201);
  assert.equal(orderD.data.order.number, 'ST-00004');
  assert.equal(orderD.data.order.subtotal, 80);
  assert.equal(orderD.data.order.shipping, 0);
  assert.equal(orderD.data.order.total, 80);

  // Manager follow-up is the sole payment method for new orders.
  const orderE = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, paymentMethod: 'manager' },
      items: [{ productId: p2.id, size: 'неважно', color: 'неважно', quantity: 5 }],
    },
  });
  assert.equal(orderE.status, 201);
  assert.equal(orderE.data.order.number, 'ST-00005');
  assert.equal(orderE.data.order.subtotal, 100);
  assert.equal(orderE.data.order.shipping, 0);
  assert.equal(orderE.data.order.total, 100);
  assert.equal(orderE.data.order.paymentMethod, 'manager');

  const countOrders = () => db.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
  assert.equal(countOrders(), 5);
  const failuresBefore = countOrders();

  // --- validation failures: none of these may create an order ---

  const emptyCart = await req('POST', '/api/orders', { json: { customer, items: [] } });
  assert.equal(emptyCart.status, 422);
  assert.ok(emptyCart.data.fields.items);

  const emptyCustomer = await req('POST', '/api/orders', {
    json: { items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(emptyCustomer.status, 422);
  for (const field of ['name', 'phone', 'deliveryMethod', 'paymentMethod', 'consent']) {
    assert.ok(emptyCustomer.data.fields[field], `expected error for ${field}`);
  }

  const badEmail = await req('POST', '/api/orders', {
    json: { customer: { ...customer, email: 'not-an-email' }, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(badEmail.status, 422);
  assert.ok(badEmail.data.fields.email);

  const badPhone = await req('POST', '/api/orders', {
    json: { customer: { ...customer, phone: '123' }, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(badPhone.status, 422);
  assert.ok(badPhone.data.fields.phone);

  // Pickup is no longer offered: delivery is across the CIS only.
  const pickup = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, deliveryMethod: 'pickup' },
      items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }],
    },
  });
  assert.equal(pickup.status, 422);
  assert.ok(pickup.data.fields.deliveryMethod);

  // Card transfers and older methods are no longer accepted for new orders.
  for (const legacyPayment of ['transfer', 'card', 'crypto', 'instant', 'cash']) {
    const res = await req('POST', '/api/orders', {
      json: {
        customer: { ...customer, paymentMethod: legacyPayment },
        items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }],
      },
    });
    assert.equal(res.status, 422);
    assert.ok(res.data.fields.paymentMethod);
  }

  const noAddress = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, city: '', address: '' },
      items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }],
    },
  });
  assert.equal(noAddress.status, 422);
  assert.ok(noAddress.data.fields.city);
  assert.ok(noAddress.data.fields.address);

  const noConsent = await req('POST', '/api/orders', {
    json: { customer: { ...customer, consent: false }, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(noConsent.status, 422);
  assert.ok(noConsent.data.fields.consent);

  const longComment = await req('POST', '/api/orders', {
    json: {
      customer: { ...customer, comment: 'а'.repeat(501) },
      items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }],
    },
  });
  assert.equal(longComment.status, 422);
  assert.ok(longComment.data.fields.comment);

  const wrongSize = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'XXL', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(wrongSize.status, 422);
  assert.ok(wrongSize.data.fields['items.0.size']);

  const missingSize = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: null, color: 'Белый', quantity: 1 }] },
  });
  assert.equal(missingSize.status, 422);
  assert.ok(missingSize.data.fields['items.0.size']);

  const mismatchedImage = await req('POST', '/api/orders', {
    json: {
      customer,
      items: [{ productId: p1.id, size: 'M', color: 'Белый', imageId: p1.images[0].id, quantity: 1 }],
    },
  });
  assert.equal(mismatchedImage.status, 422);
  assert.ok(mismatchedImage.data.fields['items.0.imageId']);

  const missingVariantImage = await req('POST', '/api/orders', {
    json: {
      customer,
      items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }],
    },
  });
  assert.equal(missingVariantImage.status, 422);
  assert.ok(missingVariantImage.data.fields['items.0.imageId']);

  const wrongColor = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Зелёный', quantity: 1 }] },
  });
  assert.equal(wrongColor.status, 422);
  assert.ok(wrongColor.data.fields['items.0.color']);

  const missingColor = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: null, quantity: 1 }] },
  });
  assert.equal(missingColor.status, 422);
  assert.ok(missingColor.data.fields['items.0.color']);

  const zeroQty = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 0 }] },
  });
  assert.equal(zeroQty.status, 422);
  assert.ok(zeroQty.data.fields['items.0.quantity']);

  const tooManyQty = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 21 }] },
  });
  assert.equal(tooManyQty.status, 422);

  const fractionalQty = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1.5 }] },
  });
  assert.equal(fractionalQty.status, 422);

  const badProduct = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: 999999, size: 'M', quantity: 1 }] },
  });
  assert.equal(badProduct.status, 409);

  const badProductId = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: 'abc', quantity: 1 }] },
  });
  assert.equal(badProductId.status, 422);
  assert.ok(badProductId.data.fields['items.0.productId']);

  // Out-of-stock products cannot be ordered.
  await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, {
    json: { stockStatus: 'out_of_stock' },
  });
  const outOfStock = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }] },
  });
  assert.equal(outOfStock.status, 409);
  assert.match(outOfStock.data.error, /закончился/);
  await adminReq('PATCH', `/api/admin/products/${p1.id}/stock`, { json: { stockStatus: 'in_stock' } });

  // Malformed JSON body
  const malformed = await req('POST', '/api/orders', { rawBody: '{"customer": ' });
  assert.equal(malformed.status, 400);

  // Oversized JSON body (>100kb) is rejected
  const huge = await req('POST', '/api/orders', {
    json: { customer, items: [{ productId: p1.id, size: 'M', color: 'Белый', quantity: 1 }], padding: 'x'.repeat(120 * 1024) },
  });
  assert.equal(huge.status, 413);

  assert.equal(countOrders(), failuresBefore);
});

test('admin orders: listing, snapshots and status updates', async () => {
  const list = await adminReq('GET', '/api/admin/orders');
  assert.equal(list.status, 200);
  assert.equal(list.data.orders.length, 5);
  assert.deepEqual(
    list.data.orders.map((order) => order.number),
    ['ST-00005', 'ST-00004', 'ST-00003', 'ST-00002', 'ST-00001'],
  );

  const first = list.data.orders.find((order) => order.number === 'ST-00001');
  assert.equal(first.customerName, 'Иван Петров');
  assert.equal(first.phone, '+7 (700) 555-14-28');
  assert.equal(first.email, 'ivan@example.com');
  assert.equal(first.city, 'Алматы');
  assert.equal(first.address, 'ул. Абая, 12, кв. 45');
  assert.equal(first.comment, 'Позвоните заранее.');
  assert.equal(first.deliveryMethod, 'courier');
  assert.equal(first.paymentMethod, 'manager');
  assert.equal(first.status, 'new');
  assert.equal(first.items.length, 2);
  assert.deepEqual(
    first.items.map((item) => ({
      productName: item.productName,
      size: item.size,
      color: item.color,
      imageId: item.imageId,
      image: item.image,
      price: item.price,
      quantity: item.quantity,
    })),
    [
      { productName: state.product1.name, size: 'M', color: 'Белый', imageId: state.product1.images[2].id, image: state.product1.images[2].cardUrl, price: 80, quantity: 2 },
      { productName: state.product2.name, size: null, color: null, imageId: null, image: '', price: 20, quantity: 1 },
    ],
  );
  assert.ok(first.createdAt && !Number.isNaN(Date.parse(first.createdAt)));

  const cardOrder = list.data.orders.find((order) => order.number === 'ST-00002');
  assert.equal(cardOrder.paymentMethod, 'manager');

  const freeDelivery = list.data.orders.find((order) => order.number === 'ST-00004');
  assert.equal(freeDelivery.deliveryMethod, 'courier');
  assert.equal(freeDelivery.paymentMethod, 'manager');
  assert.equal(freeDelivery.city, 'Алматы');
  assert.equal(freeDelivery.subtotal, 80);
  assert.equal(freeDelivery.shipping, 0);
  assert.equal(freeDelivery.total, 80);
  assert.equal(freeDelivery.items[0].color, 'Красный');

  const transferOrder = list.data.orders.find((order) => order.number === 'ST-00005');
  assert.equal(transferOrder.paymentMethod, 'manager');
  assert.equal(transferOrder.items[0].size, null);
  assert.equal(transferOrder.items[0].color, null);

  // Status updates
  const id = first.id;
  for (const status of ['confirmed', 'shipped', 'done', 'cancelled', 'new']) {
    const res = await adminReq('PATCH', `/api/admin/orders/${id}/status`, { json: { status } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.order.status, status);
    assert.equal(res.data.order.number, 'ST-00001');
    assert.equal(res.data.order.items.length, 2);
  }

  const invalidStatus = await adminReq('PATCH', `/api/admin/orders/${id}/status`, { json: { status: 'archived' } });
  assert.equal(invalidStatus.status, 422);

  const missingStatus = await adminReq('PATCH', `/api/admin/orders/${id}/status`, { json: {} });
  assert.equal(missingStatus.status, 422);

  const missingOrder = await adminReq('PATCH', '/api/admin/orders/99999/status', { json: { status: 'done' } });
  assert.equal(missingOrder.status, 404);

  const badId = await adminReq('PATCH', '/api/admin/orders/abc/status', { json: { status: 'done' } });
  assert.equal(badId.status, 400);

  const confirmed = await adminReq('PATCH', `/api/admin/orders/${id}/status`, { json: { status: 'confirmed' } });
  assert.equal(confirmed.data.order.status, 'confirmed');
  const after = await adminReq('GET', '/api/admin/orders');
  assert.equal(after.data.orders.find((order) => order.id === id).status, 'confirmed');
});

test('deleting products cleans files, keeps order history; empty categories can be removed', async () => {
  const p1 = state.product1;
  const p2 = state.product2;
  const visibleP1Files = p1.images.flatMap((image) => [image.url, image.cardUrl]);
  const visibleP2Files = p2.images.flatMap((image) => [image.url, image.cardUrl]);

  const del1 = await adminReq('DELETE', `/api/admin/products/${p1.id}`);
  assert.equal(del1.status, 200);
  assert.deepEqual(del1.data, { ok: true });

  assert.equal((await adminReq('DELETE', `/api/admin/products/${p1.id}`)).status, 404);
  assert.equal((await adminReq('DELETE', '/api/admin/products/abc')).status, 400);

  const store = await req('GET', '/api/storefront');
  assert.deepEqual(
    store.data.products.map((product) => product.id),
    [p2.id],
  );
  assert.equal((await req('GET', `/api/products/${p1.slug}`)).status, 404);

  const retainedOrderImages = new Set([p1.images[0].cardUrl, p1.images[2].cardUrl]);
  for (const url of visibleP1Files) {
    assert.equal(
      (await fetchUpload(url)).status,
      retainedOrderImages.has(url) ? 200 : 404,
      `${url} should ${retainedOrderImages.has(url) ? 'remain for order history' : 'be removed'}`,
    );
  }
  for (const url of visibleP2Files) {
    assert.equal((await fetchUpload(url)).status, 200, `${url} should remain`);
  }
  assert.equal((await uploadFiles()).length, 4, 'card photos referenced by orders remain available');

  // Orders keep their historical item snapshots.
  const orders = await adminReq('GET', '/api/admin/orders');
  assert.equal(orders.data.orders.length, 5);
  const st1 = orders.data.orders.find((order) => order.number === 'ST-00001');
  assert.equal(st1.items[0].image, p1.images[2].cardUrl);
  assert.equal(st1.items[0].productId, p1.id);
  assert.equal(st1.items[0].productName, 'Тестовый Кроссовок 2');
  assert.equal(st1.items[0].color, 'Белый');
  assert.equal((await fetchUpload(st1.items[0].image)).status, 200);
  assert.equal(st1.items[0].price, 80);
  assert.equal(st1.total, 180);

  // Category that became empty can be deleted; busy one still cannot.
  assert.equal((await adminReq('DELETE', `/api/admin/categories/${state.clothes.id}`)).status, 200);
  assert.equal((await adminReq('DELETE', `/api/admin/categories/${state.accessories.id}`)).status, 200);
  assert.equal((await adminReq('DELETE', `/api/admin/categories/${state.shoes.id}`)).status, 409);

  const categories = await adminReq('GET', '/api/admin/categories');
  assert.deepEqual(
    categories.data.categories.map((category) => category.name),
    ['Верхняя одежда', 'Головные уборы', 'Нижняя одежда', 'Носки', 'Обувь', 'Сумки'],
  );
  assert.equal(categories.data.categories.find((category) => category.name === 'Обувь').productCount, 1);

  // Deleting the last product removes its files while preserving order photos.
  const del2 = await adminReq('DELETE', `/api/admin/products/${p2.id}`);
  assert.equal(del2.status, 200);
  for (const url of visibleP2Files) {
    assert.equal((await fetchUpload(url)).status, 404);
  }
  assert.equal((await uploadFiles()).length, 2, 'historical order photos remain available after product removal');
  assert.equal((await req('GET', '/api/storefront')).data.products.length, 0);
});

test('logout and server-side session expiry', async () => {
  // Logout requires the custom header; without it the session stays valid.
  const noHeader = await req('POST', '/api/auth/logout', { cookie: adminCookie });
  assert.equal(noHeader.status, 403);
  assert.equal((await req('GET', '/api/admin/products', { cookie: adminCookie })).status, 200);

  const logout = await req('POST', '/api/auth/logout', { cookie: adminCookie, xrw: true });
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.data, { ok: true });
  assert.ok(logout.setCookies.some((value) => /^steal_session=;/.test(value)));

  // The cookie value is now useless even if replayed by an attacker.
  assert.deepEqual((await req('GET', '/api/auth/me', { cookie: adminCookie })).data, { user: null });
  assert.equal((await req('GET', '/api/admin/products', { cookie: adminCookie })).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);

  // Expired sessions are rejected and cleaned up.
  const secondLogin = await req('POST', '/api/auth/login', {
    json: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(secondLogin.status, 200);
  const cookie2 = secondLogin.setCookies[0].split(';')[0];
  assert.equal((await req('GET', '/api/admin/products', { cookie: cookie2 })).status, 200);

  db.prepare('UPDATE sessions SET expires_at = ?').run(new Date(Date.now() - 1000).toISOString());
  assert.deepEqual((await req('GET', '/api/auth/me', { cookie: cookie2 })).data, { user: null });
  assert.equal((await req('GET', '/api/admin/products', { cookie: cookie2 })).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);
});

test('login rate limit kicks in after repeated failures', async () => {
  // Two more failures were already counted earlier in this file (wrong password + empty payload).
  let sawTooMany = false;
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const res = await req('POST', '/api/auth/login', {
      json: { username: 'admin', password: 'definitely-wrong' },
    });
    if (res.status === 429) {
      sawTooMany = true;
      assert.match(res.data.error, /Слишком много попыток/);
      break;
    }
    assert.equal(res.status, 401);
  }
  assert.equal(sawTooMany, true, 'expected 429 after repeated failed logins');

  // Even the correct password is blocked while the limit is active.
  const blocked = await req('POST', '/api/auth/login', {
    json: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(blocked.status, 429);
});
