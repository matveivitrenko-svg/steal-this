/**
 * Сквозной (E2E) тест витрины и админ-панели STEAL this.
 *
 * Запускает отдельный сервер на свободном порту с временной базой и папкой загрузок,
 * поэтому не затрагивает рабочие данные в data/steal.db. Требуется собранный dist/
 * (npm run test:e2e собирает проект автоматически) и установленный Chromium/Chrome/Edge.
 */
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'E2E-password-123!';

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error(`Проверка не пройдена: ${message}`);
  passed += 1;
  console.log(`  ok  ${message}`);
}

async function step(title, fn) {
  console.log(`\n== ${title}`);
  await fn();
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      'Не найден Chrome/Chromium/Edge. Установите браузер или задайте переменную окружения CHROME_PATH.',
    );
  }
  return found;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- Browser error tracking ----------

const consoleErrors = [];
const pageErrors = [];
const badResponses = [];

function instrument(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`[${label}] ${message.text()}`);
  });
  page.on('pageerror', (error) => pageErrors.push(`[${label}] ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 400) {
      badResponses.push({ label, status: response.status(), url: response.url() });
    }
  });
}

/** Runs a UI step during which 401/409/422 responses are expected and must not fail the run. */
async function tolerateHttpErrors(fn) {
  const c0 = consoleErrors.length;
  const b0 = badResponses.length;
  try {
    await fn();
    await sleep(150);
  } finally {
    const newConsole = consoleErrors.splice(c0);
    for (const entry of newConsole) {
      if (!/status of (401|409|422)\b/.test(entry)) consoleErrors.push(entry);
    }
    const newBad = badResponses.splice(b0);
    for (const entry of newBad) {
      if (![401, 409, 422].includes(entry.status)) badResponses.push(entry);
    }
  }
}

// ---------- Network helpers (Node side, no browser cookies) ----------

let base = '';

async function apiJson(pathname) {
  const response = await fetch(base + pathname);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, headers: response.headers };
}

async function fetchStatus(pathname) {
  const response = await fetch(base + pathname);
  await response.arrayBuffer();
  return response.status;
}

function classifyColor(r, g, b) {
  if (r > 150 && g > 130 && b < 110) return 'yellow';
  if (r > 150 && g < 120 && b < 120) return 'red';
  if (b > 140 && r < 120) return 'blue';
  if (g > 120 && r < 120) return 'green';
  return 'unknown';
}

async function imageColor(urlPath) {
  const response = await fetch(base + urlPath);
  if (response.status !== 200) return `http-${response.status}`;
  const buffer = Buffer.from(await response.arrayBuffer());
  const stats = await sharp(buffer).stats();
  const [r, g, b] = stats.channels.map((channel) => channel.mean);
  return classifyColor(r, g, b);
}

// ---------- Page helpers ----------

const normalize = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
const parsePrice = (text) => Number(String(text).replace(/\D/g, ''));

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  check(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    `${label}: нет горизонтального переполнения (${metrics.scrollWidth} <= ${metrics.clientWidth})`,
  );
}

async function readCards(page, selector = '[data-testid="product-card"]') {
  return page.$$eval(selector, (cards) =>
    cards.map((card) => ({
      href: card.getAttribute('href'),
      name: card.querySelector('.product-card__name')?.textContent?.trim() ?? '',
      category: card.querySelector('.product-card__cat')?.textContent?.trim() ?? '',
      price: card.querySelector('.product-card__price')?.textContent ?? '',
      images: Array.from(card.querySelectorAll('img')).map((img) => ({
        src: img.getAttribute('src') ?? '',
        width: img.naturalWidth,
      })),
    })),
  );
}

async function waitForCardCount(page, expected, selector = '[data-testid="product-card"]') {
  await page.waitForFunction(
    ({ selector: sel, count }) => document.querySelectorAll(sel).length === count,
    { selector, count: expected },
  );
}

async function pdpCounter(page) {
  const text = await page.locator('.pdp-counter').innerText();
  return text.replace(/\s+/g, '');
}

async function waitForCounter(page, expected) {
  await page.waitForFunction(
    (value) => (document.querySelector('.pdp-counter')?.textContent ?? '').replace(/\s+/g, '') === value,
    expected,
  );
}

async function waitForSlide(page, expectedSrc) {
  await page.waitForFunction(
    (src) => {
      const img = document.querySelector('.pdp-slide__img');
      return Boolean(img && img.complete && img.naturalWidth > 0 && img.classList.contains('is-loaded') && img.getAttribute('src') === src);
    },
    expectedSrc,
  );
}

const adminProductRow = (page, name) =>
  page.locator('[data-testid="admin-product-row"]').filter({ hasText: name });

const categoryRow = (page, name) =>
  page.locator('[data-testid="category-row"]').filter({ hasText: name });

async function loginAdmin(page) {
  await page.goto(`${base}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="username"]').fill(ADMIN_USERNAME);
  await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === '/admin');
  await page.locator('[data-testid="admin-product-row"]').first().waitFor();
}

async function swipe(page, selector, direction) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`Не найден элемент для свайпа: ${selector}`);
  const client = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const xStart = direction === 'left' ? box.x + box.width * 0.82 : box.x + box.width * 0.18;
  const xEnd = direction === 'left' ? box.x + box.width * 0.2 : box.x + box.width * 0.8;
  const point = (x) => [{ x, y, radiusX: 6, radiusY: 6, force: 1, id: 1 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(xStart) });
  const steps = 9;
  for (let index = 1; index <= steps; index += 1) {
    const x = xStart + ((xEnd - xStart) * index) / steps;
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x) });
    await sleep(16);
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

// ---------- Main ----------

let server = null;
let browser = null;
let tmpDir = null;
let activeBase = '';
let serverLogs = [];

async function stopServer() {
  if (!server) return;
  const child = server;
  server = null;
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already dead
      }
      resolve();
    }, 4000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill();
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

try {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    throw new Error('Нет собранного фронтенда (dist/index.html). Сначала выполните: npm run build');
  }

  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'steal-this-e2e-'));
  const assetDir = path.join(tmpDir, 'assets');
  await fsp.mkdir(assetDir, { recursive: true });

  const port = await getFreePort();
  base = `http://127.0.0.1:${port}`;
  activeBase = base;

  const env = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'development',
    DATABASE_PATH: path.join(tmpDir, 'e2e.db'),
    UPLOAD_DIR: path.join(tmpDir, 'uploads'),
    ADMIN_USERNAME,
    ADMIN_PASSWORD,
    AUTO_SEED: 'true',
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'false',
  };

  serverLogs = [];
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const remember = (chunk) => {
    serverLogs.push(String(chunk));
    if (serverLogs.length > 80) serverLogs = serverLogs.slice(-80);
  };
  server.stdout.on('data', remember);
  server.stderr.on('data', remember);

  const startedAt = Date.now();
  let healthy = false;
  while (Date.now() - startedAt < 45000) {
    if (server.exitCode !== null) {
      throw new Error(`Сервер завершился до старта (код ${server.exitCode}).\n${serverLogs.join('')}`);
    }
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) {
        healthy = true;
        break;
      }
    } catch {
      // not listening yet
    }
    await sleep(250);
  }
  if (!healthy) throw new Error(`Сервер не ответил на /api/health за 45 секунд.\n${serverLogs.join('')}`);
  console.log(`Сервер E2E запущен: ${base} (временная БД: ${path.join(tmpDir, 'e2e.db')})`);

  // ---------- Test image assets ----------
  const makeAsset = async (name, width, height, color) => {
    const filePath = path.join(assetDir, name);
    await sharp({ create: { width, height, channels: 3, background: color } }).png().toFile(filePath);
    return filePath;
  };
  const greenFile = await makeAsset('01-green.png', 300, 380, { r: 40, g: 170, b: 90 });
  const redFile = await makeAsset('02-red.png', 360, 450, { r: 220, g: 45, b: 35 });
  const blueFile = await makeAsset('03-blue.png', 420, 520, { r: 40, g: 80, b: 200 });
  const yellowFile = await makeAsset('04-yellow.png', 500, 600, { r: 230, g: 200, b: 40 });

  // ---------- Initial data ----------
  const initialStore = (await apiJson('/api/storefront')).data;
  const af1 = initialStore.products.find((product) => product.slug === 'nike-air-force-1-07-white');
  if (!af1) throw new Error('В демо-данных не найден товар Nike Air Force 1 \'07 White');
  const totalSeedProducts = initialStore.products.length;
  const inStockSeed = initialStore.products.filter((product) => product.stockStatus === 'in_stock');
  const onOrderSeed = initialStore.products.filter((product) => product.stockStatus === 'on_order');
  const clothesCategory = initialStore.categories.find((category) => category.name === 'Одежда');
  const shoesCategory = initialStore.categories.find((category) => category.name === 'Обувь');
  const mainImages = new Set(initialStore.products.map((product) => product.mainImage));

  check(af1.images.length === 9, 'стартовые данные: у Nike Air Force 1 ровно 9 фотографий');
  check(totalSeedProducts === 12, `стартовые данные: в каталоге ${totalSeedProducts} товаров`);

  browser = await chromium.launch({ executablePath: findChrome(), headless: true });

  const createUsdContext = async (options) => {
    const context = await browser.newContext(options);
    await context.addInitScript(() => {
      localStorage.setItem(
        'steal_this_currency_v1',
        JSON.stringify({ currency: 'USD', source: 'manual' }),
      );
    });
    return context;
  };

  await step('Render: SPA fallback и HTTP-кэширование', async () => {
    const indexResponse = await fetch(base);
    const indexHtml = await indexResponse.text();
    check(
      indexResponse.status === 200 &&
        indexHtml.includes('<div id="root"></div>') &&
        indexResponse.headers.get('cache-control')?.includes('no-cache'),
      'index.html доступен без долгого кэша для актуальной карты ресурсов',
    );

    const entryScript = indexHtml.match(/src="([^"]+\.js)"/)?.[1];
    check(Boolean(entryScript), 'production HTML указывает на собранный JS entry');
    const scriptResponse = await fetch(new URL(entryScript, base));
    check(
      scriptResponse.status === 200 &&
        scriptResponse.headers.get('cache-control')?.includes('immutable'),
      'хешированный JS-ресурс получает долгий immutable-кэш',
    );

    for (const route of ['/catalog', '/privacy', `/product/${af1.slug}`]) {
      const response = await fetch(`${base}${route}`);
      const body = await response.text();
      check(
        response.status === 200 &&
          body.includes('<div id="root"></div>') &&
          response.headers.get('cache-control')?.includes('no-cache'),
        `прямой заход на ${route} возвращает SPA shell без кэширования HTML`,
      );
    }

    const privateAdminRoute = await fetch(`${base}/admin/orders`, { redirect: 'manual' });
    check(
      privateAdminRoute.status === 302 &&
        privateAdminRoute.headers.get('location') === '/admin/login',
      'прямой неавторизованный запрос к админке перенаправляется на вход',
    );
    const databasePath = await fetch(`${base}/data/steal.db`);
    check(databasePath.status === 404, 'файл SQLite не опубликован через HTTP-статику');
  });

  await step('Автовыбор страны, ручная валюта и сохранение выбора', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    let visitorCountry = 'DE';
    await page.route('**/api/visitor-location', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          countryCode: visitorCountry,
          currencyCode: visitorCountry === 'DE' ? 'EUR' : 'USD',
        }),
      }),
    );
    await page.route('**/api/exchange-rates', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          base: 'USD',
          rates: { USD: 1, EUR: 0.9, PLN: 4 },
          updatedAt: 'test',
          stale: false,
        }),
      }),
    );

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('steal_this_currency_v1') ?? '{}').currency === 'EUR',
    );
    check(
      (await page.locator('[data-testid="currency-select"]').inputValue()) === 'EUR',
      'посетитель из Германии автоматически получает EUR',
    );
    check(
      /,99(?:\s|€)/.test((await page.locator('.product-card__price').first().textContent()) ?? ''),
      'цены каталога конвертируются в евро с окончанием ,99',
    );

    await page.locator('[data-testid="currency-select"]').selectOption('PLN');
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('steal_this_currency_v1') ?? '{}').source === 'manual',
    );
    check(
      /,99(?:\s|zł)/.test((await page.locator('.product-card__price').first().textContent()) ?? ''),
      'ручной выбор PLN меняет отображение цен на сумму с окончанием ,99',
    );

    visitorCountry = 'US';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    check(
      (await page.locator('[data-testid="currency-select"]').inputValue()) === 'PLN',
      'ручной выбор сохраняется при повторном посещении и не заменяется GeoIP',
    );
    await ctx.close();
  });

  // =====================================================================
  await step('Главная страница (desktop 1440px)', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'home-desktop');

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('.hero__title').waitFor();
    const heroText = normalize(await page.locator('.hero__title').innerText());
    check(
      heroText === 'LESS TALK. BETTER FINDS.',
      'hero содержит заголовок «LESS TALK. BETTER FINDS.»',
    );
    check(
      await page.locator('.hero').evaluate((hero) => hero.nextElementSibling?.id === 'popular'),
      'популярные товары расположены сразу после первого экрана',
    );
    check(normalize(await page.locator('.header').innerText()).includes('STEAL this.'), 'в шапке отображается логотип STEAL this.');
    const announceText = normalize(await page.locator('.announce').textContent());
    check(
      announceText.includes('Оригинал и реплики') &&
        announceText.includes('Бесплатная доставка по всему СНГ'),
      'в шапке указаны оригинал и реплики и бесплатная доставка по всему СНГ',
    );
    check(
      normalize(await page.locator('.marquee').innerText()).includes('БЕСПЛАТНАЯ ДОСТАВКА ПО ВСЕМУ СНГ'),
      'бегущая строка подчёркивает бесплатную доставку по всему СНГ',
    );
    const heroLeadText = normalize(await page.locator('.hero__description').innerText());
    check(
      heroLeadText.includes('Кроссовки, одежда и аксессуары') &&
        heroLeadText.includes('Оригинал и реплики'),
      'описание hero коротко рассказывает о товарах магазина',
    );
    const servicesText = normalize(await page.locator('.services').textContent());
    check(
      servicesText.includes('Доставка по СНГ — 1–14 дней') &&
        servicesText.includes('бесплатна при покупке любого товара') &&
        servicesText.includes('1 месяц на возврат и обмен'),
      'блок преимуществ указывает бесплатную доставку по СНГ и возврат с обменом 1 месяц',
    );
    check(
      announceText.includes('Доставка 1–14 дней') &&
        (await page.locator('.announce__link').getAttribute('href')) === 'https://t.me/steal1this' &&
        (await page.locator('.header__tg').getAttribute('href')) === 'https://t.me/steal1this',
      'в шапке указана доставка 1–14 дней и кликабельная ссылка на Telegram-канал @steal1this',
    );
    const footerText = normalize(await page.locator('.footer').innerText());
    check(
      footerText.includes('stealthissupport@gmail.com') &&
        footerText.includes('@steal1this') &&
        footerText.includes('Доставка в любую часть СНГ — 1–14 дней') &&
        footerText.includes('Бесплатно при покупке любого товара') &&
        footerText.includes('Возврат и обмен — 1 месяц'),
      'футер содержит email поддержки, Telegram-канал, доставку 1–14 дней и возврат 1 месяц',
    );
    check(
      (await page.locator('.footer a[href="mailto:stealthissupport@gmail.com"]').count()) >= 1 &&
        (await page.locator('.footer a[href="https://t.me/steal1this"]').count()) >= 1,
      'в футере кликабельны email поддержки и ссылка на Telegram-канал',
    );
    await page.waitForFunction(() => {
      const img = document.querySelector('.hero__img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    await page.locator('#new [data-testid="product-card"]').first().waitFor();
    await waitForCardCount(page, 4, '#new [data-testid="product-card"]');
    await waitForCardCount(page, 4, '#popular [data-testid="product-card"]');
    check(true, 'секции «Новинки» и «Популярное» показывают по 4 товара');
    check(
      (await page.locator('.hero__actions .hero__cta').count()) === 1 &&
        normalize(await page.locator('.hero__cta').innerText()) === 'СМОТРЕТЬ КАТАЛОГ',
      'в hero одна заметная кнопка «СМОТРЕТЬ КАТАЛОГ»',
    );
    check(
      await page.locator('.hero__stats, .hero__badge, .hero__stamp').count() === 0,
      'в hero нет лишней статистики и декоративных бейджей',
    );
    const onOrderHomeCount = Math.min(4, onOrderSeed.length);
    if (onOrderHomeCount > 0) {
      await waitForCardCount(page, onOrderHomeCount, '#on-order [data-testid="product-card"]');
    } else {
      await page.locator('#on-order .state-block').waitFor();
      check(
        normalize(await page.locator('#on-order').innerText()).includes('Сейчас всё в наличии'),
        'раздел «Под заказ» на главной показывает пустое состояние с ссылкой на менеджера',
      );
    }

    const homeCards = await readCards(page);
    check(
      homeCards.length === 8 + onOrderHomeCount,
      `на главной ${8 + onOrderHomeCount} карточек (4 новинки + 4 популярных + раздел «Под заказ»)`,
    );
    check(
      homeCards.every((card) => card.images.length === 1),
      'в каждой карточке на главной ровно одна фотография',
    );
    check(
      homeCards.every((card) => mainImages.has(card.images[0]?.src ?? '')),
      'все карточки на главной показывают главное фото товара',
    );
    await assertNoOverflow(page, 'главная desktop');

    // Переход в каталог по CTA из hero.
    await page.locator('.hero__actions a[href="/catalog"]').click();
    await page.waitForURL((url) => url.pathname === '/catalog');
    await waitForCardCount(page, totalSeedProducts);
    check(true, 'кнопка «Смотреть каталог» ведёт в /catalog');
    await ctx.close();
  });

  // =====================================================================
  await step('Каталог: поиск, категории, наличие, сортировка и URL-параметры', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'catalog-desktop');

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    await assertNoOverflow(page, 'каталог desktop');
    const catalogTitleHeights = await page.locator('.product-card__name').evaluateAll((titles) =>
      titles.map((title) => title.getBoundingClientRect().height),
    );
    check(
      Math.max(...catalogTitleHeights) - Math.min(...catalogTitleHeights) < 1,
      'названия товаров в каталоге занимают ровно две строки и выровнены',
    );

    const cards = await readCards(page);
    check(cards.length === totalSeedProducts, 'каталог показывает все стартовые товары');
    check(cards.every((card) => card.images.length === 1), 'в карточке каталога ровно ОДНА фотография');
    const catalogImageLoading = await page
      .locator('.product-grid--catalog .product-card__media img')
      .evaluateAll((images) =>
        images.slice(0, 2).map((image) => ({
          loading: image.loading,
          fetchPriority: image.fetchPriority,
        })),
      );
    check(
      catalogImageLoading[0]?.loading === 'eager' &&
        catalogImageLoading[0]?.fetchPriority === 'high' &&
        catalogImageLoading[1]?.loading === 'lazy',
      'первое фото каталога получает приоритет загрузки, остальные остаются отложенными',
    );
    check(
      cards.every((card) => mainImages.has(card.images[0]?.src ?? '')),
      'фото в карточках каталога совпадают с главными фото товаров',
    );
    const countLabel = normalize(await page.locator('[data-testid="catalog-count"]').innerText());
    check(countLabel === `Показано ${totalSeedProducts} из ${totalSeedProducts} товаров`, `счётчик каталога: «${countLabel}»`);

    // Поиск
    const search = page.locator('input[aria-label="Поиск по каталогу"]');
    await search.fill('Nike');
    await page.locator('.catalog-search__suggestions button').first().waitFor();
    check(await page.locator('.catalog-search__suggestions button').count() > 0, 'поиск показывает подсказки товаров по названию и бренду');
    await page.locator('.catalog-search__suggestions button').first().click();
    await page.waitForFunction(() => Boolean(new URLSearchParams(location.search).get('q')));
    check(await page.locator('.catalog-search__suggestions').count() === 0, 'выбор подсказки применяет запрос и закрывает список');
    await page.locator('.catalog-reset').click();
    await waitForCardCount(page, totalSeedProducts);

    const firstFavorite = page.locator('.product-card__favorite').first();
    await firstFavorite.click();
    check(await firstFavorite.getAttribute('aria-pressed') === 'true', 'товар добавляется в избранное');
    check(
      await page.evaluate(() => JSON.parse(localStorage.getItem('steal_this_favorites_v1') ?? '[]').length) === 1,
      'избранное сохраняется в браузере без требования регистрации',
    );
    await page.getByRole('button', { name: /Избранное/ }).click();
    await waitForCardCount(page, 1);
    check(await page.locator('.product-card__favorite[aria-pressed="true"]').count() === 1, 'фильтр показывает избранные товары');
    await page.locator('.catalog-reset').click();
    await waitForCardCount(page, totalSeedProducts);

    await search.fill(af1.name);
    await page.waitForFunction((name) => new URLSearchParams(location.search).get('q') === name, af1.name);
    await waitForCardCount(page, 1);
    const found = await readCards(page);
    check(found[0]?.name === af1.name, 'поиск по названию находит Nike Air Force 1');
    const countSearch = normalize(await page.locator('[data-testid="catalog-count"]').innerText());
    check(countSearch.startsWith('Показано 1 из'), 'счётчик после поиска показывает 1 товар');

    // Пустой результат поиска + сброс
    await search.fill('zzz-нет-такого-товара');
    await page.locator('.state-block--search').waitFor();
    check(
      normalize(await page.locator('.state-block--search').innerText()).includes('Ничего не нашлось'),
      'при пустом результате показывается блок «Ничего не нашлось»',
    );
    await page.locator('.state-block--search .btn').click();
    await waitForCardCount(page, totalSeedProducts);
    check(await search.inputValue() === '', 'кнопка сброса очищает поиск');

    // Категория
    await page
      .getByRole('button', { name: new RegExp(`^Одежда\\s*${clothesCategory.productCount}$`) })
      .click();
    await page.waitForFunction((id) => new URLSearchParams(location.search).get('cat') === id, String(clothesCategory.id));
    await waitForCardCount(page, clothesCategory.productCount);
    const clothesCards = await readCards(page);
    check(clothesCards.length === clothesCategory.productCount, 'фильтр «Одежда» оставляет товары только этой категории');
    check(clothesCards.every((card) => card.category === 'Одежда'), 'все найденные карточки относятся к категории «Одежда»');
    check(await page.locator('.category-chip.is-active').innerText().then(normalize).then((t) => t.startsWith('Одежда')), 'активна кнопка категории «Одежда»');

    // Сброс + наличие: «В наличии» и «Под заказ»
    await page.locator('.catalog-reset').click();
    await waitForCardCount(page, totalSeedProducts);

    const onOrderPill = page.locator('.filter-pill[data-stock="on_order"]');
    await onOrderPill.click();
    await page.waitForFunction(() => new URLSearchParams(location.search).get('stock') === 'on_order');
    await waitForCardCount(page, onOrderSeed.length);
    if (onOrderSeed.length === 0) await page.locator('.state-block--search').waitFor();
    check(
      (await readCards(page)).length === onOrderSeed.length,
      `фильтр «Под заказ» показывает товары со статусом «Под заказ» (${onOrderSeed.length})`,
    );
    check(await onOrderPill.getAttribute('aria-pressed') === 'true', 'кнопка «Под заказ» нажата');

    await page.locator('.filter-pill[data-stock="in_stock"]').click();
    await page.waitForFunction(() => new URLSearchParams(location.search).get('stock') === '1');
    await waitForCardCount(page, inStockSeed.length);
    const stockCards = await readCards(page);
    check(stockCards.length === inStockSeed.length, `фильтр «В наличии» скрывает отсутствующие товары (${inStockSeed.length})`);
    check(
      await page.locator('.filter-pill[data-stock="in_stock"]').getAttribute('aria-pressed') === 'true',
      'кнопка «В наличии» нажата',
    );

    // Сортировка по цене (с активным фильтром наличия)
    await page.locator('.catalog-toolbar select').selectOption('price_asc');
    await page.waitForFunction(() => new URLSearchParams(location.search).get('sort') === 'price_asc');
    await page.waitForFunction(() => {
      const prices = Array.from(document.querySelectorAll('.product-card__price')).map((el) =>
        Number((el.textContent ?? '').replace(/\D/g, '')),
      );
      return prices.length > 0 && prices.every((price, index) => index === 0 || prices[index - 1] <= price);
    });
    const ascPrices = (await readCards(page)).map((card) => parsePrice(card.price));
    check(
      ascPrices.every((price, index) => index === 0 || ascPrices[index - 1] <= price),
      `сортировка «Сначала дешевле»: ${ascPrices.slice(0, 4).join(', ')}…`,
    );
    const urlAsc = new URL(page.url());
    check(urlAsc.searchParams.get('stock') === '1' && urlAsc.searchParams.get('sort') === 'price_asc', 'фильтр и сортировка сохраняются в URL');

    // Прямой заход по URL с фильтрами
    await page.goto(`${base}/catalog?sort=price_desc&stock=1`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, inStockSeed.length);
    check(await page.locator('.catalog-toolbar select').inputValue() === 'price_desc', 'URL sort=price_desc применяется к селекту');
    check(
      await page.locator('.filter-pill[data-stock="in_stock"]').getAttribute('aria-pressed') === 'true',
      'URL stock=1 включает фильтр наличия',
    );
    const descPrices = (await readCards(page)).map((card) => parsePrice(card.price));
    check(
      descPrices.every((price, index) => index === 0 || descPrices[index - 1] >= price),
      `сортировка «Сначала дороже»: ${descPrices.slice(0, 4).join(', ')}…`,
    );

    const invalidStatusSlugs = cards.slice(0, 3).map((card) => card.href.split('/').at(-1));
    await page.route(`${base}/api/storefront`, async (route) => {
      const response = await route.fetch();
      const payload = await response.json();
      const emptyStatus = payload.products.find((product) => product.slug === invalidStatusSlugs[0]);
      const unknownStatus = payload.products.find((product) => product.slug === invalidStatusSlugs[1]);
      const legacyStatus = payload.products.find((product) => product.slug === invalidStatusSlugs[2]);
      emptyStatus.stockStatus = '';
      emptyStatus.inStock = false;
      unknownStatus.stockStatus = 'preorder';
      unknownStatus.inStock = true;
      legacyStatus.stockStatus = '';
      legacyStatus.inStock = true;
      await route.fulfill({ response, json: payload });
    });
    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    for (const slug of invalidStatusSlugs) {
      if (slug === invalidStatusSlugs[2]) continue;
      const card = page.locator(`[data-testid="product-card"][href="/product/${slug}"]`);
      const productArticle = card.locator('xpath=..');
      check(
        normalize(await card.locator('.badge--stock').innerText()).toLowerCase() === 'нет в наличии' &&
          (await card.locator('.badge--stock').count()) === 1 &&
          (await productArticle.locator('.product-card__purchase').count()) === 0,
        `пустой/неизвестный статус не создаёт пустую метку или ложное наличие (${slug})`,
      );
    }
    const legacyCard = page.locator(
      `[data-testid="product-card"][href="/product/${invalidStatusSlugs[2]}"]`,
    );
    const legacyArticle = legacyCard.locator('xpath=..');
    const legacyBadgeCount = await legacyCard.locator('.badge--stock').count();
    const legacyPurchaseCount = await legacyArticle.locator('.product-card__purchase').count();
    check(
      legacyBadgeCount === 0 && legacyPurchaseCount === 1,
      'пустой статус с legacy inStock=true не создаёт пустую метку и сохраняет покупку',
    );
    await page.unroute(`${base}/api/storefront`);
    await ctx.close();
  });

  // =====================================================================
  await step('Покупка из карточки товара и мобильные hit-targets', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'card-purchase-desktop');

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    const quickAdd = page.locator('.product-card__purchase--quick').first();
    await quickAdd.waitFor();
    const quickAddArticle = quickAdd.locator('xpath=..');
    const desktopTarget = await quickAdd.boundingBox();
    check(Boolean(desktopTarget && desktopTarget.height >= 52), 'кнопка покупки в карточке товара крупная на desktop');
    check(await quickAdd.isDisabled(), 'быстрое добавление заблокировано, пока не выбран обязательный размер');
    const inlineSize = quickAddArticle.locator('.product-card__variants select[aria-label^="Размер для"]');
    if (await inlineSize.count()) await inlineSize.selectOption({ index: 1 });
    const inlineColor = quickAddArticle.locator('.product-card__variants select[aria-label^="Цвет для"]');
    if (await inlineColor.count()) await inlineColor.selectOption({ index: 1 });
    const selectedSize = await inlineSize.count() ? await inlineSize.inputValue() : null;
    const selectedColor = await inlineColor.count()
      ? await inlineColor.inputValue()
      : await quickAddArticle.locator('.product-card__colors').getAttribute('aria-label').then((label) =>
          label?.replace('Доступные цвета: ', '').split(', ')[0] ?? null,
        );
    check(await quickAdd.isEnabled(), 'быстрое добавление становится доступным после выбора варианта');
    await quickAdd.click();
    await page.locator('.toast').filter({ hasText: 'Товар добавлен в корзину' }).last().waitFor();
    check(await page.locator('.header .cart-badge').innerText() === '1', 'быстрое добавление обновляет счётчик корзины');
    const storedCart = await page.evaluate(() => JSON.parse(localStorage.getItem('steal_this_cart_v2') ?? '[]'));
    check(
      storedCart.length === 1 &&
        storedCart[0].quantity === 1 &&
        storedCart[0].size === selectedSize &&
        storedCart[0].color === selectedColor,
      'быстрое добавление сохраняет одну позицию с выбранными размером и цветом',
    );

    for (const width of [375, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await assertNoOverflow(page, `корзина с бейджем ${width}px`);
      check(
        await page.locator('.cart-badge').evaluate((badge) => {
          const box = badge.getBoundingClientRect();
          const header = badge.closest('.header__cart').getBoundingClientRect();
          return box.left >= header.left && box.right <= header.right + 1;
        }),
        `счётчик корзины не обрезается при ширине ${width}px`,
      );
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const headerCart = await page.locator('.header__cart').boundingBox();
    check(Boolean(headerCart && headerCart.width >= 52 && headerCart.height >= 52), 'кнопка корзины увеличена на desktop');
    await page.locator('.header__cart').click();
    await page.locator('.cart-drawer').waitFor();
    await page.locator('.cart-item__remove').click();
    check(await page.locator('.header .cart-badge').count() === 0, 'удаление позиции из корзины работает после быстрого добавления');

    await page.setViewportSize({ width: 360, height: 800 });
    const mobileTarget = await page.locator('.product-card__purchase--quick').first().boundingBox();
    const mobileCart = await page.locator('.header__cart').boundingBox();
    check(Boolean(mobileTarget && mobileTarget.height >= 48), 'кнопка покупки в карточке имеет удобную высоту на mobile');
    check(Boolean(mobileCart && mobileCart.width >= 48 && mobileCart.height >= 48), 'кнопка корзины остаётся удобной на mobile');
    await assertNoOverflow(page, 'каталог с кнопками покупки на mobile');
    await ctx.close();
  });

  // =====================================================================
  await step('Карточка товара (desktop): 9 фото, стрелки, миниатюры, клавиатура', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'modal-desktop');

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    await page.locator(`[data-testid="product-card"][href="/product/${af1.slug}"]`).click();
    await page.locator('.pdp').waitFor();
    await page.waitForURL((url) => url.pathname === `/product/${af1.slug}`);
    check(true, 'клик по карточке открывает модальное окно товара и меняет URL');

    await page.locator('.pdp-thumb').first().waitFor();
    check(await page.locator('.pdp-thumb').count() === 9, 'в карточке товара 9 миниатюр');
    check(await page.locator('.product-grid--catalog').count() === 1, 'под модальным окном остаётся каталог');
    await waitForCounter(page, '01/09');
    await waitForSlide(page, af1.images[0].url);
    check(true, 'открывается главное фото (01 / 09)');
    check(normalize(await page.locator('.pdp-title').innerText()) === af1.name, 'название товара в карточке совпадает');
    check(normalize(await page.locator('.pdp-price').innerText()) === '89 $', 'цена товара отображается в карточке');
    await assertNoOverflow(page, 'модальное окно desktop');

    await page.locator('.pdp-arrow--next').click();
    await waitForCounter(page, '02/09');
    await waitForSlide(page, af1.images[1].url);
    check(true, 'стрелка «вперёд» переключает на фото 2');

    await page.locator('.pdp-thumb').nth(4).click();
    await waitForCounter(page, '05/09');
    await waitForSlide(page, af1.images[4].url);
    check(await page.locator('.pdp-thumb').nth(4).getAttribute('aria-selected') === 'true', 'клик по 5-й миниатюре открывает фото 5');
    check(await page.locator('.pdp-thumb.is-active').count() === 1, 'активна ровно одна миниатюра');

    await page.keyboard.press('ArrowLeft');
    await waitForCounter(page, '04/09');
    await waitForSlide(page, af1.images[3].url);
    check(true, 'клавиша ← переключает на предыдущее фото');

    const cardImageBox = await page.locator('.pdp-slide__img').boundingBox();
    if (!cardImageBox) throw new Error('Не удалось получить геометрию фото карточки товара.');
    await page.mouse.move(cardImageBox.x + cardImageBox.width / 2, cardImageBox.y + cardImageBox.height / 2);
    await page.mouse.wheel(0, -150);
    await page.waitForFunction(
      () => Number(document.querySelector('.pdp-zoom-viewport')?.getAttribute('data-zoom')) > 1.2,
    );
    check(true, 'колёсико зумит изображение прямо в карточке товара');
    await page.mouse.wheel(0, 250);
    await page.waitForFunction(() => document.querySelector('.pdp-zoom-viewport')?.getAttribute('data-zoom') === '1');

    await page.locator('.pdp-slide__img').click();
    const lightbox = page.locator('.product-lightbox');
    await lightbox.waitFor();
    check(
      await lightbox.locator('.product-lightbox__thumbs [role="tab"]').count() === 9,
      'лайтбокс содержит все 9 фото товара',
    );
    const zoomImage = lightbox.locator('.product-lightbox__image');
    const anchorBefore = await zoomImage.evaluate((image) => {
      const rect = image.getBoundingClientRect();
      return { x: rect.left + rect.width * 0.6, y: rect.top + rect.height * 0.4 };
    });
    await page.mouse.move(anchorBefore.x, anchorBefore.y);
    await page.mouse.wheel(0, -150);
    await page.waitForFunction(() => {
      const scale = Number(document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom'));
      return scale > 1.25 && scale <= 1.36;
    });
    const focalResult = await zoomImage.evaluate((image, anchor) => {
      const rect = image.getBoundingClientRect();
      const viewportElement = image.parentElement;
      if (!viewportElement) return { xError: Infinity, yError: Infinity, xCanOverflow: true, yCanOverflow: true };
      const viewport = viewportElement.getBoundingClientRect();
      const bounds = {
        left: Number.parseFloat(image.style.left),
        top: Number.parseFloat(image.style.top),
        width: Number.parseFloat(image.style.width),
        height: Number.parseFloat(image.style.height),
      };
      const scale = Number(viewportElement.getAttribute('data-zoom'));
      return {
        xError: Math.abs(rect.left + rect.width * 0.6 - anchor.x),
        yError: Math.abs(rect.top + rect.height * 0.4 - anchor.y),
        xCanOverflow: bounds.width * scale > viewport.width,
        yCanOverflow: bounds.height * scale > viewport.height,
      };
    }, anchorBefore);
    check(
      (!focalResult.xCanOverflow || focalResult.xError < 3) &&
        (!focalResult.yCanOverflow || focalResult.yError < 3),
      'колёсико приближает фото к курсору, сохраняя точку фокуса',
    );
    await page.waitForFunction(
      () => document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom') === '1.35',
    );
    const panPlan = await zoomImage.evaluate((image) => {
      const viewport = image.parentElement;
      if (!viewport) return null;
      const viewportRect = viewport.getBoundingClientRect();
      const transform = new DOMMatrixReadOnly(getComputedStyle(image).transform);
      const left = Number.parseFloat(image.style.left);
      const top = Number.parseFloat(image.style.top);
      const width = Number.parseFloat(image.style.width);
      const height = Number.parseFloat(image.style.height);
      const scale = Number(viewport.getAttribute('data-zoom'));
      const minX = Math.min(0, viewport.clientWidth - left - width * scale);
      const maxX = Math.max(0, -left);
      const minY = Math.min(0, viewport.clientHeight - top - height * scale);
      const maxY = Math.max(0, -top);
      const dx = maxX - transform.e > 15 ? 24 : transform.e - minX > 15 ? -24 : 0;
      const dy = maxY - transform.f > 15 ? 24 : transform.f - minY > 15 ? -24 : 0;
      const rect = image.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        dx,
        dy,
        translateX: transform.e,
        translateY: transform.f,
        viewportX: viewportRect.left,
        viewportY: viewportRect.top,
        viewportWidth: viewportRect.width,
        viewportHeight: viewportRect.height,
      };
    });
    if (!panPlan || (!panPlan.dx && !panPlan.dy)) {
      throw new Error('Не удалось подобрать направление для панорамирования фото.');
    }
    await page.mouse.move(panPlan.x, panPlan.y);
    await page.mouse.down();
    await page.mouse.move(panPlan.x + panPlan.dx, panPlan.y + panPlan.dy, { steps: 3 });
    await page.mouse.up();
    await page.waitForFunction(
      (before) => {
        const image = document.querySelector('.product-lightbox__image');
        if (!image) return false;
        const transform = new DOMMatrixReadOnly(getComputedStyle(image).transform);
        return Math.abs(transform.e - before.translateX) > 4 || Math.abs(transform.f - before.translateY) > 4;
      },
      panPlan,
    );
    const panBounds = await zoomImage.evaluate((image) => {
      const viewportElement = image.parentElement;
      if (!viewportElement) throw new Error('Не найден контейнер zoomable image.');
      const viewport = viewportElement.getBoundingClientRect();
      const rect = image.getBoundingClientRect();
      return { viewport, image: rect };
    });
    check(
      (panPlan.dx === 0 || (panBounds.image.left <= panBounds.viewport.left + 1 && panBounds.image.right >= panBounds.viewport.right - 1)) &&
        (panPlan.dy === 0 || (panBounds.image.top <= panBounds.viewport.top + 1 && panBounds.image.bottom >= panBounds.viewport.bottom - 1)),
      'перетаскивание панорамирует увеличенное фото, не выпуская его за края',
    );
    await lightbox.getByRole('button', { name: 'Сбросить масштаб' }).click();
    await page.waitForFunction(() => document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom') === '1');
    await lightbox.getByRole('button', { name: 'Увеличить фото' }).click();
    await page.waitForFunction(() => document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom') === '1.5');
    check(true, 'кнопка + плавно приближает фото');
    await lightbox.getByRole('button', { name: 'Сбросить масштаб' }).click();
    await page.waitForFunction(() => document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom') === '1');
    check(true, 'кнопка сброса плавно возвращает исходный масштаб');
    await lightbox.getByRole('button', { name: 'Следующее фото' }).click();
    check(
      normalize(await lightbox.locator('.product-lightbox__counter').innerText()) === '05 / 09',
      'в лайтбоксе можно переключать все фото',
    );
    await page.keyboard.press('Escape');
    await lightbox.waitFor({ state: 'detached' });
    check(
      (await page.locator('.pdp').count()) === 1,
      'Esc закрывает лайтбокс, не закрывая карточку товара',
    );

    await page.locator('.pdp-close').click();
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });
    await page.waitForURL((url) => url.pathname === '/catalog');
    check(true, 'кнопка закрытия возвращает в каталог');
    await ctx.close();
  });

  // =====================================================================
  let orderNumber = '';
  await step('Корзина и оформление заказа (desktop)', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'cart-desktop');
    const orderRequests = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/api/orders')) orderRequests.push(request);
    });

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts);
    await page.locator(`[data-testid="product-card"][href="/product/${af1.slug}"]`).click();
    await page.locator('.pdp').waitFor();
    await waitForCounter(page, '01/09');

    // У Air Force 1 один цвет — он выбирается автоматически
    check(await page.locator('.pdp-color').count() === 1, 'в карточке товара показан один доступный цвет');
    check(
      await page.locator('.pdp-color.is-selected').innerText().then(normalize) === 'Белый',
      'единственный доступный цвет «Белый» выбран автоматически',
    );
    check(
      await page.locator('.pdp-color.is-selected').evaluate((button) => getComputedStyle(button).color) !== 'rgb(255, 255, 255)',
      'текст выбранного цвета остаётся тёмным и читаемым',
    );
    check(
      await page.locator('.pdp-color__dot').first().evaluate((dot) => getComputedStyle(dot).backgroundColor) === 'rgb(244, 241, 234)',
      'кружок цвета показывает оттенок, указанный рядом',
    );

    // Без размера добавить нельзя
    await page.locator('.pdp-add').click();
    await page.locator('.pdp-sizes__error').waitFor();
    check(
      normalize(await page.locator('.pdp-sizes__error').innerText()) === 'Пожалуйста, выберите размер',
      'без выбранного размера показывается подсказка',
    );
    check(await page.locator('.header .cart-badge').count() === 0, 'товар не добавился в корзину без размера');

    await page.locator('.pdp-size:not(:disabled)').first().click();
    check(
      await page.locator('.pdp-size.is-selected').innerText() === '40',
      'выбран первый доступный размер (40)',
    );
    check(
      await page.locator('.pdp-size.is-selected').evaluate((button) => getComputedStyle(button).color) !== 'rgb(255, 255, 255)',
      'текст выбранного размера остаётся тёмным и читаемым',
    );
    await page.locator('.pdp-add').click();
    const toast = page.locator('.toast').filter({ hasText: 'Товар добавлен в корзину' });
    await toast.waitFor();
    check(await toast.isVisible(), 'после добавления показывается уведомление');
    await page.keyboard.press('Escape');
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });
    check(await page.locator('.header .cart-badge').innerText() === '1', 'счётчик корзины в шапке равен 1');

    await page.locator('.header__cart').click();
    await page.locator('.cart-drawer').waitFor();
    check(await page.locator('.cart-item').count() === 1, 'в корзине одна позиция');
    const itemText = normalize(await page.locator('.cart-item').innerText());
    check(
      itemText.includes(af1.name) && itemText.includes('Цвет: Белый') && itemText.includes('Размер: 40'),
      'в корзине верные товар, цвет и размер',
    );
    check(normalize(await page.locator('.cart-total').innerText()).includes('89 $'), 'стоимость корзины 89 $');
    check(
      normalize(await page.locator('.cart-total__note').innerText()).includes('Доставка: бесплатно'),
      'в итогах корзины доставка явно указана как бесплатная',
    );
    const shippingText = normalize(await page.locator('.cart-shipping').innerText());
    check(
      shippingText.includes('Бесплатная доставка в любую часть СНГ') &&
        shippingText.includes('при покупке любого товара'),
      'в корзине указана бесплатная доставка в любую часть СНГ при покупке любого товара',
    );
    check(await page.locator('.cart-shipping__bar').count() === 0, 'прогресс-полоска порога скрыта при бесплатной доставке');

    // Переход к оформлению
    await page.locator('.cart-drawer__submit').click();
    await page.locator('#checkout-form').waitFor();
    check(normalize(await page.locator('.cart-drawer__title').innerText()) === 'Оформление заказа', 'открывается шаг оформления заказа');
    check(
      (await page.locator('#checkout-form input[name="paymentMethod"]').count()) === 1,
      'в оформлении доступно только уточнение оплаты у менеджера',
    );
    const managerOptionText = normalize(await page.locator('[data-testid="payment-manager"]').innerText());
    check(
      managerOptionText.includes('Вариант оплаты уточнить у менеджера в Telegram') &&
        managerOptionText.includes('@steal_this_east'),
      'checkout предлагает уточнить вариант оплаты у менеджера',
    );
    check(await page.locator('[data-testid="bank-transfer-details"]').count() === 0, 'банковские реквизиты удалены из checkout');

    check(
      (await page.locator('[data-testid="payment-crypto"]').count()) === 0 &&
        (await page.locator('#checkout-form input[name="paymentMethod"][value="crypto"]').count()) === 0,
      'криптооплата и криптореквизиты отсутствуют в checkout',
    );

    const managerLink = page.locator('[data-testid="payment-manager-link"]');
    check(
      (await managerLink.getAttribute('href')) === 'https://t.me/steal_this_east' &&
        (await managerLink.getAttribute('target')) === '_blank',
      'ссылка на Telegram менеджера открывается отдельно и не выполняет оплату',
    );
    const summary = normalize(await page.locator('.checkout-summary').innerText());
    check(
      summary.includes('89 $') && summary.includes('Бесплатно'),
      'итог оформления: 89 $ и бесплатная доставка',
    );
    check((await page.locator('#checkout-form input[autocomplete="address-level2"]').count()) === 1, 'для доставки запрашиваются город и адрес');

    // Валидация пустой формы (без запроса на сервер)
    await page.locator('.cart-drawer__submit').click();
    await page.locator('.field__error').first().waitFor();
    const errorTexts = await page.locator('.field__error').allInnerTexts();
    check(
      errorTexts.some((text) => text.includes('Укажите имя и фамилию')) &&
        errorTexts.some((text) => text.includes('Укажите телефон')) &&
        errorTexts.some((text) => text.includes('Укажите город')) &&
        errorTexts.some((text) => text.includes('Укажите улицу')) &&
        errorTexts.some((text) => text.includes('Нужно согласие')),
      'пустая форма показывает ошибки обязательных полей',
    );

    await page.locator('#checkout-form input[autocomplete="name"]').fill('Иван Тестов');
    await page.locator('#checkout-form input[type="tel"]').fill('+7 700 555-14-28');
    await page.locator('#checkout-form input[type="email"]').fill('ivan.e2e@example.com');
    await page.locator('#checkout-form input[autocomplete="address-level2"]').fill('Алматы');
    await page.locator('#checkout-form input[autocomplete="street-address"]').fill('ул. Абая, 12');
    await page.locator('#checkout-form textarea').fill('Позвонить за час до доставки.');
    await page.locator('.checkbox__box').click();
    check(await page.locator('#checkout-form input[type="checkbox"]').isChecked(), 'галочка согласия на обработку данных устанавливается');

    await page.locator('.cart-drawer__submit').evaluate((button) => {
      button.click();
      button.click();
    });
    await page.locator('.cart-success').waitFor();
    const successText = normalize(await page.locator('.cart-success').innerText());
    const numberMatch = successText.match(/ST-\d{5}/);
    orderNumber = numberMatch ? numberMatch[0] : '';
    check(orderNumber === 'ST-00001', `заказ успешно оформлен, номер ${orderNumber}`);
    check(orderRequests.length === 1, 'двойное нажатие «Приобрести» отправляет ровно один заказ');
    const successManagerLink = page.locator('.cart-success .cart-success__pay-link');
    check(
      (await successManagerLink.count()) === 1 &&
        normalize(await successManagerLink.innerText()).includes(orderNumber) &&
        (await successManagerLink.getAttribute('href')) === 'https://t.me/steal_this_east',
      'после оформления показана ссылка менеджеру и номер заказа без автоматической оплаты',
    );
    const successSummary = normalize(await page.locator('.cart-success__summary').innerText());
    check(
      successSummary.includes('89 $') && successSummary.includes('Бесплатно'),
      'в подтверждении заказа верные суммы',
    );
    await page.waitForFunction(() => localStorage.getItem('steal_this_cart_v2') === '[]');
    check(true, 'корзина очищается после оформления');
    check(await page.locator('.header .cart-badge').count() === 0, 'счётчик корзины скрывается после оформления');

    await page.locator('.cart-success__btn').click();
    await page.locator('.cart-drawer').waitFor({ state: 'detached' });
    check(true, 'кнопка «Продолжить покупки» закрывает корзину');
    await ctx.close();
  });

  await step('Аккаунт: повторное письмо подтверждения и показ пароля', async () => {
    const ctx = await createUsdContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: 'ru-RU',
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'account-register');
    await page.addInitScript(() => {
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.endsWith('/api/account/register')) {
          return new Response(
            JSON.stringify({ error: 'Аккаунт создан, но письмо не отправлено. Повторите отправку подтверждения позже.' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.endsWith('/api/account/resend-verification')) {
          return new Response(
            JSON.stringify({ ok: true, message: 'Если аккаунт существует и не подтверждён, письмо отправлено.' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return realFetch(input, init);
      };
    });

    await page.goto(`${base}/account/register`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Создай свой профиль.' }).waitFor();
    const name = page.locator('input[autocomplete="name"]');
    const email = page.locator('input[autocomplete="email"]');
    const password = page.locator('input[autocomplete="new-password"]').first();
    await name.fill('Тестовый покупатель');
    await email.fill('retry@example.test');
    await password.fill('Strong-account-password-123!');
    check((await password.getAttribute('type')) === 'password', 'пароль регистрации по умолчанию скрыт');

    await page.getByRole('button', { name: 'Показать пароль' }).click();
    check((await password.getAttribute('type')) === 'text', 'глазок показывает введённый пароль');
    check((await password.inputValue()) === 'Strong-account-password-123!', 'показ пароля не изменяет его значение');
    await page.getByRole('button', { name: 'Скрыть пароль' }).click();
    check((await password.getAttribute('type')) === 'password', 'повторное нажатие снова скрывает пароль');

    await page.getByRole('button', { name: /Зарегистрироваться/ }).click();
    await page.getByRole('alert').waitFor();
    const resend = page.getByRole('button', { name: 'Отправить письмо подтверждения ещё раз' });
    check(await resend.isVisible(), 'при сбое отправки доступен повторный запрос письма');
    await resend.click();
    await page.getByRole('status').waitFor();
    check(
      normalize(await page.getByRole('status').innerText()).includes('письмо отправлено'),
      'после повторной отправки показывается понятное подтверждение',
    );
    await ctx.close();
  });

  // =====================================================================
  const adminState = { productId: null, productSlug: '', created: null, updated: null };
  await step('Админ-панель: защита, вход и список товаров', async () => {
    const ctx = await createUsdContext({ viewport: { width: 1440, height: 1000 }, locale: 'ru-RU' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'admin-desktop');
    adminState.ctx = ctx;
    adminState.page = page;

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL((url) => url.pathname === '/admin/login');
    await page.locator('.login__title').waitFor();
    check(normalize(await page.locator('.login__title').innerText()) === 'Вход для владельца', 'неавторизованный пользователь перенаправляется на страницу входа');

    await tolerateHttpErrors(async () => {
      await page.locator('input[name="username"]').fill(ADMIN_USERNAME);
      await page.locator('input[name="password"]').fill('wrong-password-000');
      await page.locator('button[type="submit"]').click();
      await page.locator('.login .alert--error').waitFor();
      check(
        normalize(await page.locator('.login .alert--error').innerText()).includes('Неверный логин или пароль'),
        'неверный пароль показывает сообщение об ошибке',
      );
      check(new URL(page.url()).pathname === '/admin/login', 'после ошибки пользователь остаётся на странице входа');
    });

    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => url.pathname === '/admin');
    await page.locator('[data-testid="admin-product-row"]').first().waitFor();
    check(await page.locator('[data-testid="admin-product-row"]').count() === totalSeedProducts, 'после входа открывается список товаров');
    const af1RowText = normalize(await adminProductRow(page, af1.name).innerText());
    check(af1RowText.includes('9 фото'), 'в списке товаров у Air Force 1 указано 9 фото');
    await assertNoOverflow(page, 'админка: товары desktop');
  });

  // =====================================================================
  await step('Админ-панель: категории (создание, переименование, дубликат, удаление)', async () => {
    const page = adminState.page;
    await page.locator('.admin__nav-link').filter({ hasText: 'Категории' }).click();
    await page.waitForURL((url) => url.pathname === '/admin/categories');
    await page.locator('[data-testid="category-row"]').first().waitFor();
    check(await page.locator('[data-testid="category-row"]').count() === initialStore.categories.length, 'открывается список категорий');

    const createInput = page.locator('.admin-cat-create input.input');
    const createButton = page.locator('.admin-cat-create button[type="submit"]');
    await createInput.fill('E2E Категория');
    await createButton.click();
    await categoryRow(page, 'E2E Категория').waitFor();
    check(await page.locator('[data-testid="category-row"]').count() === initialStore.categories.length + 1, 'новая категория создаётся');
    const storeAfterCategory = (await apiJson('/api/storefront')).data;
    check(storeAfterCategory.categories.some((category) => category.name === 'E2E Категория'), 'новая категория сразу появляется на витрине (API)');

    // Переименование
    await page.getByRole('button', { name: 'Переименовать категорию «E2E Категория»' }).click();
    const editInput = page.locator('.cat-row.is-editing input.input');
    await editInput.waitFor();
    check(await editInput.inputValue() === 'E2E Категория', 'кнопка редактирования открывает поле с текущим названием');
    await editInput.fill('E2E Категория 2');
    await page.locator('.cat-row.is-editing button').filter({ hasText: 'Сохранить' }).click();
    await categoryRow(page, 'E2E Категория 2').waitFor();
    check(await page.locator('.cat-row.is-editing').count() === 0, 'переименование категории сохраняется');

    // Дубликат
    await tolerateHttpErrors(async () => {
      await createInput.fill('Обувь');
      await createButton.click();
      await page.locator('.admin-cat-create .field__error').waitFor();
      check(
        normalize(await page.locator('.admin-cat-create .field__error').innerText()) === 'Такая категория уже есть.',
        'дубликат названия категории отклоняется с понятной ошибкой',
      );
      await createInput.fill('');
    });

    // Непустую категорию удалить нельзя — показываем объяснение
    await page.getByRole('button', { name: 'Удалить категорию «Обувь»' }).click();
    const busyDialog = page.locator('.confirm');
    await busyDialog.waitFor();
    const busyText = normalize(await busyDialog.innerText());
    check(busyText.includes('Удалить категорию?') && busyText.includes('Пока в ней есть товары'), 'непустая категория показывает объяснение вместо удаления');
    check(await busyDialog.locator('.confirm__actions .btn--danger').count() === 0, 'в диалоге для непустой категории нет красной кнопки удаления');
    await busyDialog.locator('.confirm__actions .btn').filter({ hasText: 'Понятно' }).click();
    await busyDialog.waitFor({ state: 'detached' });
    check(await categoryRow(page, 'Обувь').count() === 1, 'непустая категория остаётся на месте');

    // Пустую созданную категорию удаляем
    await page.getByRole('button', { name: 'Удалить категорию «E2E Категория 2»' }).click();
    const deleteDialog = page.locator('.confirm');
    await deleteDialog.waitFor();
    check(normalize(await deleteDialog.innerText()).includes('пуста'), 'пустая категория показывает предупреждение об удалении');
    await deleteDialog.locator('.confirm__actions .btn--danger').click();
    await deleteDialog.waitFor({ state: 'detached' });
    await page.waitForFunction(
      (expected) => document.querySelectorAll('[data-testid="category-row"]').length === expected,
      initialStore.categories.length,
    );
    const storeAfterDelete = (await apiJson('/api/storefront')).data;
    check(!storeAfterDelete.categories.some((category) => category.name.startsWith('E2E Категория')), 'пустая категория удалена с витрины');
  });

  // =====================================================================
  await step('Админ-панель: создание товара с 3 фото, выбор главного и порядок фото', async () => {
    const page = adminState.page;
    await page.locator('.admin__nav-link').filter({ hasText: 'Товары' }).click();
    await page.waitForURL((url) => url.pathname === '/admin');
    await page.locator('[data-testid="admin-product-row"]').first().waitFor();
    await page.locator('.admin-head > a.btn').click();
    await page.waitForURL((url) => url.pathname === '/admin/products/new');
    await page.locator('.pform__grid').waitFor();

    await page.locator('#product-name').fill('E2E Кроссовок');
    await page.locator('#product-brand').fill('Nike');
    await page.locator('#product-authenticity').selectOption('original');
    await page.locator('#product-price').fill('77');
    await page.locator('#product-category').selectOption({ label: 'Одежда' });
    await page.locator('#product-description').fill('Тестовое описание товара, созданного в E2E-проверке.');
    await page.locator('#product-material').fill('100% хлопок');
    await page.locator('#product-colors').fill('Красный, Синий');
    await page.locator('#product-sizes').fill('S, M, L');
    check(
      await page.locator('#product-material').getAttribute('maxlength') === '500' &&
        await page.locator('#product-colors').getAttribute('maxlength') === '300' &&
        normalize(await page.locator('.media-count').innerText()).endsWith('/ 50'),
      'форма показывает лимиты материала 500, цветов 300 и 50 фото',
    );
    const stockLabels = (await page.locator('.stock-choice__option').allInnerTexts()).map((text) =>
      text.replace(/\s+/g, ' ').trim(),
    );
    check(
      stockLabels.join('|') === 'В наличии|Под заказ|Нет в наличии',
      'в форме создания товара показаны все три статуса наличия',
    );
    check(
      await page.locator('input[name="stockStatus"][value="in_stock"]').isChecked(),
      'новый товар по умолчанию отмечен «В наличии»',
    );
    await page.locator('.stock-choice__option--on_order').click();
    check(
      await page.locator('input[name="stockStatus"][value="on_order"]').isChecked(),
      'при создании товара можно выбрать статус «Под заказ»',
    );
    check(
      normalize(await page.locator('#product-stock-desc').innerText()).includes('1–14 дней'),
      'для статуса «Под заказ» показывается пояснение о сроке 1–14 дней',
    );
    await page.locator('.stock-choice__option--in_stock').click();
    check(
      await page.locator('input[name="stockStatus"][value="in_stock"]').isChecked(),
      'в форме создания можно вернуть статус «В наличии»',
    );
    await page.getByRole('switch', { name: 'Популярный товар' }).click();
    check(await page.getByRole('switch', { name: 'Популярный товар' }).getAttribute('aria-checked') === 'true', 'переключатель «Популярное» включается');

    await page.locator('#product-images').setInputFiles([greenFile, redFile, blueFile]);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="media-tile"]').length === 3);
    check(await page.locator('[data-testid="media-tile"]').count() === 3, 'загружаются 3 фотографии');
    const mainIndex = () =>
      page.$$eval('[data-testid="media-tile"]', (tiles) => tiles.findIndex((tile) => tile.classList.contains('is-main')));
    check(await mainIndex() === 0, 'первое загруженное фото автоматически становится главным');

    await page.getByRole('button', { name: 'Сделать фото 2 главным' }).click();
    await page.waitForFunction(() => {
      const tiles = Array.from(document.querySelectorAll('[data-testid="media-tile"]'));
      return tiles[1]?.classList.contains('is-main');
    });
    check(await mainIndex() === 1, 'звезда на втором фото делает его главным');

    await page.getByRole('button', { name: 'Переместить фото 3 влево' }).click();
    await page.waitForFunction(() => {
      const tiles = Array.from(document.querySelectorAll('[data-testid="media-tile"]'));
      return tiles.length === 3 && tiles[2]?.classList.contains('is-main');
    });
    check(await mainIndex() === 2, 'перемещение фото меняет порядок, главное фото следует за своей фотографией');
    await page.locator('.pform__submit--desktop button[type="submit"]').click();
    await page.locator('.media-error').waitFor();
    const colorMappingError = normalize(await page.locator('.media-error').innerText());
    check(
      colorMappingError.includes('Привяжите хотя бы одну фотографию к каждому цвету') &&
        colorMappingError.includes('Красный') &&
        colorMappingError.includes('Синий'),
      'ошибка привязки фото показывает, каким цветам не назначен снимок',
    );
    check(
      normalize(await page.locator('.admin-form-alert__list').innerText()).includes('Фотографии:'),
      'сводка формы показывает подробности ошибки вместо общего сообщения',
    );
    await page.locator('.media-tile__color select').nth(0).selectOption({ label: 'Синий' });
    await page.locator('.media-tile__color select').nth(1).selectOption({ label: 'Синий' });
    await page.locator('.media-tile__color select').nth(2).selectOption({ label: 'Красный' });
    await page.locator('.media-error').waitFor({ state: 'detached' });

    await page.locator('.pform__submit--desktop button[type="submit"]').click();
    await page.waitForURL((url) => url.pathname === '/admin');
    const row = adminProductRow(page, 'E2E Кроссовок');
    await row.waitFor();
    const rowText = normalize(await row.innerText());
    check(rowText.includes('3 фото') && rowText.includes('77 $'), 'новый товар появился в списке админки с ценой и 3 фото');
    check(await page.locator('[data-testid="admin-product-row"]').count() === totalSeedProducts + 1, 'количество товаров увеличилось на 1');

    const store = (await apiJson('/api/storefront')).data;
    const created = store.products.find((product) => product.name === 'E2E Кроссовок');
    check(Boolean(created), 'новый товар появился в публичном API витрины');
    check(created.price === 77 && created.categoryName === 'Одежда', 'цена и категория сохранены верно');
    check(created.material === '100% хлопок', 'материал сохраняется в товаре и API');
    check(created.brand === 'Nike' && created.authenticity === 'original', 'бренд и подтверждённая оригинальность сохраняются в товаре');
    check(
      created.inStock === true && created.stockStatus === 'in_stock' && created.isPopular === true,
      'наличие и популярность сохранены',
    );
    check(JSON.stringify(created.colors) === JSON.stringify(['Красный', 'Синий']), 'цвета сохранены без дублей и в нужном порядке');
    check(JSON.stringify(created.sizes) === JSON.stringify(['S', 'M', 'L']), 'размеры сохранены без дублей и в нужном порядке');
    check(created.images.length === 3, 'в карточке товара 3 фотографии');
    check(
      JSON.stringify(created.images.map((image) => image.color)) === JSON.stringify(['Синий', 'Синий', 'Красный']),
      'цвет каждой фотографии сохраняется вместе с галереей',
    );
    check(created.images[2].isMain === true && created.images[2].cardUrl === created.mainImage, 'главным выбрано фото red (третье в галерее)');
    check(
      JSON.stringify(created.images.map((image) => [image.width, image.height])) === JSON.stringify([[300, 380], [420, 520], [360, 450]]),
      'порядок фото после перемещения: green → blue → red (по размерам)',
    );
    const colors = [];
    for (const image of created.images) colors.push(await imageColor(image.url));
    check(JSON.stringify(colors) === JSON.stringify(['green', 'blue', 'red']), 'цвета фотографий соответствуют порядку green → blue → red');
    check((await imageColor(created.mainImage)) === 'red', 'в каталоге используется card-версия главного (красного) фото');
    adminState.productId = created.id;
    adminState.productSlug = created.slug;
    adminState.created = created;

    // Витрина: одна фотография в каталоге, все три — в карточке
    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts + 1);
    const catalogCards = await readCards(page);
    const newCard = catalogCards.find((card) => card.href === `/product/${created.slug}`);
    check(Boolean(newCard) && newCard.name === 'E2E Кроссовок', 'новый товар виден в каталоге');
    check(newCard.images.length === 1 && newCard.images[0]?.src === created.mainImage, 'в каталоге у нового товара ровно одно главное фото');
    const newCardLocator = page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`);
    check(await newCardLocator.locator('.product-card__colors i').count() === 2, 'на карточке товара показаны 2 цветовые точки');
    check(await newCardLocator.locator('.badge--original').innerText() === 'ORIGINAL', 'карточка показывает метку только установленной оригинальности');
    await page.locator('.catalog-filter-panel').locator('summary').click();
    await page.locator('.catalog-filter-field select').nth(0).selectOption({ label: 'Nike' });
    await waitForCardCount(page, 1);
    check((await readCards(page))[0]?.name === 'E2E Кроссовок', 'фильтр по бренду оставляет подходящий товар');
    await page.locator('.catalog-filter-field select').nth(2).selectOption('original');
    await waitForCardCount(page, 1);
    check((await readCards(page))[0]?.name === 'E2E Кроссовок', 'фильтр качества показывает только подтверждённые оригиналы');
    await page.locator('.catalog-filter-field select').nth(1).selectOption('M');
    await waitForCardCount(page, 1);
    check((await readCards(page))[0]?.name === 'E2E Кроссовок', 'фильтр размера учитывает выбранные размеры товара');
    await page.locator('.catalog-filter-field input').nth(0).fill('70');
    await page.locator('.catalog-filter-field input').nth(1).fill('80');
    await waitForCardCount(page, 1);
    check((await readCards(page))[0]?.name === 'E2E Кроссовок', 'фильтр цены работает в выбранной валюте');
    await page.locator('.catalog-reset').click();
    await waitForCardCount(page, totalSeedProducts + 1);
    const createdArticle = newCardLocator.locator('xpath=..');
    const createdVariantSize = createdArticle.locator('.product-card__variants select[aria-label^="Размер для"]');
    const createdVariantColor = createdArticle.locator('.product-card__variants select[aria-label^="Цвет для"]');
    const createdQuickAdd = createdArticle.locator('.product-card__purchase--quick');
    check(await createdQuickAdd.isDisabled(), 'быстрое добавление нового товара ждёт выбора размера и цвета');
    await createdVariantSize.selectOption('M');
    await createdVariantColor.selectOption({ label: 'Синий' });
    check(await createdQuickAdd.isEnabled(), 'после выбора размера и цвета товар готов к быстрому добавлению');
    await createdQuickAdd.click();
    await page.locator('.toast').filter({ hasText: 'Товар добавлен в корзину' }).last().waitFor();
    const selectedVariantCart = await page.evaluate(() => JSON.parse(localStorage.getItem('steal_this_cart_v2') ?? '[]'));
    check(
      selectedVariantCart.length === 1 &&
        selectedVariantCart[0].size === 'M' &&
        selectedVariantCart[0].color === 'Синий',
      'быстрое добавление вариативного товара сохраняет именно выбранные размер и цвет',
    );
    await page.locator('.header__cart').click();
    await page.locator('.cart-item__remove').click();
    await page.locator('.cart-drawer__close').click();
    await newCardLocator.click();
    await page.locator('.pdp').waitFor();
    check(await page.locator('.pdp-thumb').count() === 3, 'в карточке нового товара доступны все 3 фото');
    await waitForCounter(page, '03/03');
    await waitForSlide(page, created.images[2].url);
    check(true, 'карточка открывается на главном фото (03 / 03)');
    await page.locator('.pdp-thumb').first().click();
    await waitForCounter(page, '01/03');
    await waitForSlide(page, created.images[0].url);
    check(true, 'миниатюра переключает на первое фото');
    check(
      normalize(await page.locator('.pdp-specs').innerText()).includes('100% хлопок'),
      'заполненный материал показан в характеристиках товара',
    );
    const pdpColorLabels = (await page.locator('.pdp-color').allInnerTexts()).map(normalize);
    check(JSON.stringify(pdpColorLabels) === JSON.stringify(['Красный', 'Синий']), 'в карточке товара доступны оба цвета');
    check(await page.locator('.pdp-color.is-selected').count() === 0, 'при нескольких цветах цвет не выбран автоматически');
    await page.locator('.pdp-add').click();
    await page.locator('.pdp-colors .pdp-sizes__error').waitFor();
    check(
      normalize(await page.locator('.pdp-colors .pdp-sizes__error').innerText()) === 'Пожалуйста, выберите цвет',
      'без выбора цвета показывается подсказка',
    );
    check(await page.locator('.header .cart-badge').count() === 0, 'товар не добавился в корзину без цвета');
    await page.locator('.pdp-color').filter({ hasText: 'Синий' }).click();
    check(await page.locator('.pdp-color.is-selected').innerText().then(normalize) === 'Синий', 'цвет «Синий» выбирается вручную');
    check(await page.locator('.pdp-thumb').count() === 2, 'при выборе цвета остаются только фото этого цвета');
    await waitForSlide(page, created.images[0].url);
    check(true, 'главное фото автоматически переключается на выбранный цвет');
    await page.locator('.pdp-thumb').nth(1).click();
    await waitForSlide(page, created.images[1].url);
    check(true, 'покупатель может переключать фотографии одного цвета');
    await page.locator('.pdp-color').filter({ hasText: 'Красный' }).click();
    check(await page.locator('.pdp-thumb').count() === 0, 'для одного фото красного варианта миниатюры скрыты');
    await waitForSlide(page, created.images[2].url);
    check(true, 'при смене цвета галерея обновляется и показывает его фото');
    await page.locator('.pdp-color').filter({ hasText: 'Синий' }).click();
    await waitForSlide(page, created.images[0].url);
    await page.locator('.pdp-size').filter({ hasText: /^S$/ }).click();
    await page.locator('.pdp-add').click();
    await page.locator('.toast').filter({ hasText: 'Товар добавлен в корзину' }).last().waitFor();
    const storedVariantCart = await page.evaluate(() => JSON.parse(localStorage.getItem('steal_this_cart_v2') ?? '[]'));
    check(
      storedVariantCart.length === 1 &&
        storedVariantCart[0].color === 'Синий' &&
        storedVariantCart[0].imageId === created.images[0].id &&
      storedVariantCart[0].image === created.images[0].cardUrl,
      'выбранные цвет и фото сохраняются в localStorage корзины',
    );
    await page.keyboard.press('Escape');
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });
    await page.locator('.header__cart').click();
    await page.locator('.cart-drawer').waitFor();
    check(
      (await page.locator('.cart-item img').getAttribute('src')) === created.images[0].cardUrl,
      'корзина отображает выбранное фото варианта',
    );
    await page.locator('.cart-item__remove').click();
    await page.locator('.cart-drawer__close').click();

    // Товар с флагом «Популярное» попадает в подборку на главной
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#popular [data-testid="product-card"]').first().waitFor();
    check(
      await page.locator(`#popular [data-testid="product-card"][href="/product/${created.slug}"]`).count() === 1,
      'товар с флагом «Популярное» попадает в подборку на главной',
    );
  });

  // =====================================================================
  await step('Админ-панель: редактирование товара, главное фото, удаление фото, наличие', async () => {
    const page = adminState.page;
    const created = adminState.created;
    await page.goto(`${base}/admin/products/${created.id}/edit`, { waitUntil: 'domcontentloaded' });
    await page.locator('.pform__grid').waitFor();
    await page.waitForFunction(() => document.querySelector('#product-name')?.value === 'E2E Кроссовок');
    const selectedCategory = await page
      .locator('#product-category')
      .evaluate((select) => select.options[select.selectedIndex]?.textContent?.trim());
    check(selectedCategory === 'Одежда', 'при редактировании выбрана категория товара «Одежда», а не первая из списка');
    check(await page.locator('#product-brand').inputValue() === 'Nike', 'при редактировании загружен бренд товара');
    check(await page.locator('#product-authenticity').inputValue() === 'original', 'при редактировании загружен статус оригинальности');
    check(await page.locator('#product-colors').inputValue() === 'Красный, Синий', 'в форме редактирования показаны текущие цвета товара');
    check(await page.locator('#product-material').inputValue() === '100% хлопок', 'в форме редактирования загружен материал товара');
    check(await page.locator('[data-testid="media-tile"]').count() === 3, 'в форме редактирования видны все 3 фото');
    const mainIndex = () =>
      page.$$eval('[data-testid="media-tile"]', (tiles) => tiles.findIndex((tile) => tile.classList.contains('is-main')));
    check(await mainIndex() === 2, 'в форме редактирования отмечено текущее главное фото');

    await page.locator('#product-name').fill('E2E Кроссовок Updated');
    await page.locator('#product-price').fill('88');
    await page.locator('#product-colors').fill('Синий, Зелёный');
    await page.locator('#product-images').setInputFiles(yellowFile);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="media-tile"]').length === 4);
    check(true, 'четвёртое фото добавляется к существующим');

    await page.getByRole('button', { name: 'Сделать фото 4 главным' }).click();
    await page.waitForFunction(() => {
      const tiles = Array.from(document.querySelectorAll('[data-testid="media-tile"]'));
      return tiles.length === 4 && tiles[3]?.classList.contains('is-main');
    });
    await page.getByRole('button', { name: 'Переместить фото 4 влево' }).click();
    await page.waitForFunction(() => {
      const tiles = Array.from(document.querySelectorAll('[data-testid="media-tile"]'));
      return tiles.length === 4 && tiles[2]?.classList.contains('is-main');
    });
    await page.getByRole('button', { name: 'Удалить фото 1' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="media-tile"]').length === 3);
    check(await mainIndex() === 1, 'после удаления первого фото главным остаётся новое жёлтое фото (позиция 2)');
    await page.locator('.media-tile__color select').nth(1).selectOption({ label: 'Зелёный' });

    await page.locator('.pform__submit--desktop button[type="submit"]').click();
    await page.waitForURL((url) => url.pathname === '/admin');
    const row = adminProductRow(page, 'E2E Кроссовок Updated');
    await row.waitFor();
    check(normalize(await row.innerText()).includes('88 $'), 'обновлённая цена отображается в списке товаров');

    const productRes = await apiJson(`/api/products/${created.slug}`);
    check(productRes.status === 200, 'slug товара остаётся стабильным после переименования');
    const updated = productRes.data.product;
    adminState.updated = updated;
    check(updated.name === 'E2E Кроссовок Updated' && updated.price === 88, 'новое название и цена сохранены');
    check(updated.material === '100% хлопок', 'материал не теряется при редактировании товара');
    check(updated.brand === 'Nike' && updated.authenticity === 'original', 'бренд и оригинальность не теряются при редактировании');
    check(JSON.stringify(updated.colors) === JSON.stringify(['Синий', 'Зелёный']), 'изменённые цвета сохранены');
    check(
      JSON.stringify(updated.images.map((image) => image.color)) === JSON.stringify(['Синий', 'Зелёный', null]),
      'привязки цветов к фото сохраняются после редактирования и перестановки',
    );
    check(updated.categoryName === 'Одежда', 'категория не изменилась');
    check(updated.images.length === 3, 'после редактирования у товара 3 фото');
    check(
      JSON.stringify(updated.images.map((image) => [image.width, image.height])) === JSON.stringify([[420, 520], [500, 600], [360, 450]]),
      'порядок фото после редактирования: blue → yellow → red',
    );
    check(updated.images[1].isMain === true, 'главным сохранено жёлтое фото');
    const colors = [];
    for (const image of updated.images) colors.push(await imageColor(image.url));
    check(JSON.stringify(colors) === JSON.stringify(['blue', 'yellow', 'red']), 'цвета фото после редактирования: blue → yellow → red');
    check(updated.mainImage === updated.images[1].cardUrl, 'главное фото товара — жёлтое');

    const oldGreenFull = created.images[0].url;
    const oldGreenCard = created.images[0].cardUrl;
    check((await fetchStatus(oldGreenFull)) === 404 && (await fetchStatus(oldGreenCard)) === 404, 'файлы удалённого зелёного фото удалены с диска');
    for (const image of updated.images) {
      check((await fetchStatus(image.url)) === 200 && (await fetchStatus(image.cardUrl)) === 200, `файлы актуального фото ${image.width}×${image.height} доступны`);
    }

    // Статус наличия: «Под заказ» доступен для покупки, «Нет в наличии» — нет.
    const stockSelect = () =>
      adminProductRow(page, 'E2E Кроссовок Updated').locator('select[aria-label^="Наличие товара"]');
    await stockSelect().selectOption('on_order');
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('[data-testid="admin-product-row"]')).find((el) =>
        el.textContent?.includes('E2E Кроссовок Updated'),
      );
      return row?.querySelector('select[aria-label^="Наличие товара"]')?.value === 'on_order';
    });
    let store = (await apiJson('/api/storefront')).data;
    let live = store.products.find((product) => product.id === created.id);
    check(
      live.stockStatus === 'on_order' && live.inStock === true,
      'статус «Под заказ» сохраняется и товар остаётся доступным к заказу',
    );

    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts + 1);
    const onOrderCard = page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`);
    await onOrderCard.waitFor();
    const onOrderText = normalize(await onOrderCard.innerText());
    check(onOrderText.toLowerCase().includes('под заказ'), 'в каталоге товар помечен «Под заказ»');
    check(
      (await onOrderCard.locator('.product-card__badges .badge--stock').count()) === 1 &&
        normalize(await onOrderCard.locator('.product-card__badges .badge--stock').innerText()).toLowerCase() === 'под заказ' &&
        (await onOrderCard.locator('.product-card__meta .stock-note').count()) === 0,
      'статус наличия отмечен одной меткой без повтора под категорией',
    );
    check(
      !(await onOrderCard.evaluate((el) => el.classList.contains('is-out'))),
      'карточка «Под заказ» не затемняется как отсутствующая',
    );
    await page.locator('.filter-pill[data-stock="on_order"]').click();
    await page.waitForFunction(() => new URLSearchParams(location.search).get('stock') === 'on_order');
    await waitForCardCount(page, onOrderSeed.length + 1);
    check(
      (await page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`).count()) === 1,
      'фильтр «Под заказ» показывает товар со статусом «Под заказ»',
    );

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    const onOrderHomeCard = page.locator(
      `#on-order [data-testid="product-card"][href="/product/${created.slug}"]`,
    );
    await onOrderHomeCard.waitFor();
    check(true, 'товар «Под заказ» появляется в одноимённом разделе на главной');
    await onOrderHomeCard.click();
    await page.locator('.pdp').waitFor();
    check(
      normalize(await page.locator('.pdp .stock-note').innerText()).toLowerCase().includes('под заказ'),
      'в карточке товара указан статус «Под заказ»',
    );
    check(await page.locator('.pdp-add').isEnabled(), 'товар «Под заказ» можно добавить в корзину');
    check(
      normalize(await page.locator('.pdp-order-note').innerText()).includes('1–14 дней'),
      'под кнопкой покупки показано пояснение о доставке под заказ',
    );
    await page.locator('.pdp-close').click();
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    const rowForOut = adminProductRow(page, 'E2E Кроссовок Updated');
    await rowForOut.waitFor();
    await rowForOut.locator('select[aria-label^="Наличие товара"]').selectOption('out_of_stock');
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('[data-testid="admin-product-row"]')).find((el) =>
        el.textContent?.includes('E2E Кроссовок Updated'),
      );
      return row?.querySelector('select[aria-label^="Наличие товара"]')?.value === 'out_of_stock';
    });
    store = (await apiJson('/api/storefront')).data;
    live = store.products.find((product) => product.id === created.id);
    check(
      live.stockStatus === 'out_of_stock' && live.inStock === false,
      'статус «Нет в наличии» снимает товар с продажи',
    );
    await page.goto(`${base}/catalog`, { waitUntil: 'domcontentloaded' });
    await waitForCardCount(page, totalSeedProducts + 1);
    await page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`).waitFor();
    const outText = normalize(await page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`).innerText());
    // CSS делает подписи заглавными, поэтому innerText приходит в верхнем регистре.
    check(outText.toLowerCase().includes('нет в наличии'), 'в каталоге товар помечен как отсутствующий');
    await page.locator(`[data-testid="product-card"][href="/product/${created.slug}"]`).click();
    await page.locator('.pdp').waitFor();
    check(await page.locator('.pdp-add').isDisabled(), 'товар «Нет в наличии» нельзя добавить в корзину');
    await page.locator('.pdp-close').click();
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });

    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    const rowAgain = adminProductRow(page, 'E2E Кроссовок Updated');
    await rowAgain.waitFor();
    await rowAgain.locator('select[aria-label^="Наличие товара"]').selectOption('in_stock');
    await page.waitForFunction(() => {
      const row = Array.from(document.querySelectorAll('[data-testid="admin-product-row"]')).find((el) =>
        el.textContent?.includes('E2E Кроссовок Updated'),
      );
      return row?.querySelector('select[aria-label^="Наличие товара"]')?.value === 'in_stock';
    });
    store = (await apiJson('/api/storefront')).data;
    live = store.products.find((product) => product.id === created.id);
    check(
      live.stockStatus === 'in_stock' && live.inStock === true,
      'возврат статуса «В наличии» снова открывает покупку',
    );
  });

  // =====================================================================
  await step('Админ-панель: заказы, смена статуса и выход', async () => {
    const page = adminState.page;
    await page.goto(`${base}/admin/orders`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="order-card"]').first().waitFor();
    check(await page.locator('[data-testid="order-card"]').count() === 1, 'оформленный заказ появился в админ-панели');
    const card = page.locator(`[data-testid="order-card"][data-order-number="${orderNumber}"]`);
    await card.waitFor();
    const cardText = normalize(await card.innerText());
    check(cardText.includes('Иван Тестов') && cardText.includes('+7 700 555-14-28'), 'в заказе верные имя и телефон покупателя');
    check(
      cardText.includes(af1.name) && cardText.includes('Цвет: Белый') && cardText.includes('Размер: 40'),
      'в заказе верные товар, цвет и размер',
    );
    check(
      cardText.includes('89 $') && cardText.includes('Бесплатно') && cardText.includes('Алматы'),
      'в заказе верные суммы (товары, доставка, итог) и город',
    );
    check(cardText.includes('По СНГ · 1–14 дней'), 'в заказе указана доставка по СНГ 1–14 дней');
    check(cardText.includes('Уточнение у менеджера в Telegram'), 'вариант оплаты менеджером показан в админке');
    check(await card.locator('.order-item__image').count() === 1, 'выбранная фотография варианта передана в заказ и показана в админке');
    check(normalize(await card.locator('.status-pill').innerText()) === 'Новый', 'новый заказ имеет статус «Новый»');

    await card.locator('select').selectOption('confirmed');
    await page.waitForFunction(
      (number) => {
        const el = document.querySelector(`[data-testid="order-card"][data-order-number="${number}"] .status-pill`);
        return el?.textContent?.trim() === 'Подтверждён';
      },
      orderNumber,
    );
    check(await card.locator('select').inputValue() === 'confirmed', 'статус заказа меняется на «Подтверждён»');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator(`[data-testid="order-card"][data-order-number="${orderNumber}"]`).waitFor();
    check(
      normalize(await page.locator(`[data-testid="order-card"][data-order-number="${orderNumber}"] .status-pill`).innerText()) === 'Подтверждён',
      'новый статус заказа сохраняется после перезагрузки',
    );

    await page.getByRole('tab', { name: /^Отменён/ }).click();
    await page.locator('.admin-empty').waitFor();
    check(normalize(await page.locator('.admin-empty').innerText()).includes('Заказы не найдены'), 'фильтр по статусу «Отменён» не показывает подтверждённый заказ');
    await page.getByRole('tab', { name: /^Все/ }).click();
    await page.locator('[data-testid="order-card"]').first().waitFor();
    await page.locator('input[aria-label="Поиск по заказам"]').fill(orderNumber);
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="order-card"]').length === 1);
    check(true, 'поиск по номеру заказа работает');
    await page.getByRole('button', { name: 'Очистить поиск' }).click();
    check(await page.locator('input[aria-label="Поиск по заказам"]').inputValue() === '', 'поиск по заказам очищается');

    await page.locator('.admin__logout').click();
    await page.waitForURL((url) => url.pathname === '/admin/login');
    await page.locator('.login__title').waitFor();
    await page.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
    await page.waitForURL((url) => url.pathname === '/admin/login');
    check(true, 'после выхода админ-раздел снова требует авторизацию');
  });

  // =====================================================================
  await step('Админ-панель: удаление товара и очистка файлов', async () => {
    const page = adminState.page;
    const updated = adminState.updated;
    await loginAdmin(page);
    const row = adminProductRow(page, 'E2E Кроссовок Updated');
    await row.waitFor();
    await page.getByRole('button', { name: 'Удалить товар «E2E Кроссовок Updated»' }).click();
    const dialog = page.locator('.confirm');
    await dialog.waitFor();
    const dialogText = normalize(await dialog.innerText());
    check(dialogText.includes('Удалить товар?') && dialogText.includes('3 шт.'), 'диалог удаления предупреждает об удалении всех 3 фото');
    await dialog.locator('.confirm__actions .btn--danger').filter({ hasText: 'Удалить товар' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.waitForFunction(
      (expected) => document.querySelectorAll('[data-testid="admin-product-row"]').length === expected,
      totalSeedProducts,
    );
    check(await adminProductRow(page, 'E2E Кроссовок Updated').count() === 0, 'товар исчезает из списка после удаления');

    check((await apiJson(`/api/products/${updated.slug}`)).status === 404, 'удалённый товар больше не доступен в API');
    const store = (await apiJson('/api/storefront')).data;
    check(!store.products.some((product) => product.id === updated.id), 'удалённый товар исчезает с витрины');
    for (const image of updated.images) {
      check(
        (await fetchStatus(image.url)) === 404 && (await fetchStatus(image.cardUrl)) === 404,
        `файлы удалённого товара (${image.width}×${image.height}) удалены`,
      );
    }
    await adminState.ctx.close();
    delete adminState.ctx;
    delete adminState.page;
  });

  // =====================================================================
  await step('Мобильная витрина 390×844: меню, карточка товара, свайп, корзина', async () => {
    const ctx = await createUsdContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: 'ru-RU',
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'mobile');

    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('.hero__title').waitFor();
    await assertNoOverflow(page, 'главная mobile');
    for (const width of [375, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await assertNoOverflow(page, `главная ${width}px`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    check(await page.locator('.header__menu-btn').isVisible(), 'на мобильном видна кнопка меню');
    check(
      (await page.locator('.header__tg').isVisible()) &&
        (await page.locator('.header__tg').getAttribute('href')) === 'https://t.me/steal1this',
      'на мобильном в шапке видна ссылка на Telegram-канал @steal1this',
    );
    await page.locator('.header__menu-btn').click();
    await page.locator('.mobile-menu').waitFor();
    check(await page.locator('.mobile-menu__link').count() === 4, 'мобильное меню содержит 4 раздела');
    const mobileMenuText = normalize(await page.locator('.mobile-menu').innerText());
    check(
      mobileMenuText.includes('stealthissupport@gmail.com') &&
        mobileMenuText.includes('@steal1this') &&
        (await page.locator('.mobile-menu a[href="https://t.me/steal1this"]').count()) === 1,
      'в мобильном меню указаны email поддержки и ссылка на Telegram-канал',
    );
    await assertNoOverflow(page, 'мобильное меню');
    await page.locator('.mobile-menu__close').click();
    await page.locator('.mobile-menu').waitFor({ state: 'detached' });

    await page.locator('.header__menu-btn').click();
    await page.locator('.mobile-menu__link').filter({ hasText: 'Каталог' }).click();
    await page.waitForURL((url) => url.pathname === '/catalog');
    await waitForCardCount(page, totalSeedProducts);
    await assertNoOverflow(page, 'каталог mobile');
    const mobileTitleHeights = await page.locator('.product-card__name').evaluateAll((titles) =>
      titles.map((title) => title.getBoundingClientRect().height),
    );
    check(
      Math.max(...mobileTitleHeights) - Math.min(...mobileTitleHeights) < 1,
      'названия товаров выровнены на мобильной сетке',
    );
    await page.locator('.catalog-filter-panel summary').click();
    check(
      await page.locator('.catalog-filter-panel__grid').evaluate((grid) =>
        getComputedStyle(grid).gridTemplateColumns.split(' ').length === 2 &&
        Array.from(grid.querySelectorAll('input, select')).every((field) => field.getBoundingClientRect().width >= 120),
      ),
      'мобильная панель фильтров показывает удобные двухколоночные поля',
    );
    await page.locator('.catalog-filter-panel summary').click();
    for (const width of [375, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await assertNoOverflow(page, `каталог ${width}px`);
      check(
        await page.locator('.product-card__badges .badge').first().evaluate((element) => {
          const badgeBox = element.getBoundingClientRect();
          const mediaBox = element.closest('.product-card__media').getBoundingClientRect();
          return badgeBox.left >= mediaBox.left && badgeBox.right <= mediaBox.right + 1;
        }),
        `бейдж товара помещается в карточку при ширине ${width}px`,
      );
      check(
        await page.locator('.product-card__media').first().evaluate((media) => {
          const image = media.querySelector('img');
          const style = getComputedStyle(media);
          return (
            getComputedStyle(image).mixBlendMode === 'multiply' &&
            style.backgroundColor === 'rgb(242, 236, 228)' &&
            image.complete &&
            image.naturalWidth > 0
          );
        }),
        `медиа использует тёплую подложку и загруженное фото с multiply при ${width}px`,
      );
      check(
        await page.locator('.catalog-quick-filters').evaluate((strip) => {
          const list = strip.querySelector('.catalog-quick-filters__list');
          return (
            getComputedStyle(strip).overflowX === 'auto' &&
            Array.from(list.querySelectorAll('button')).every(
              (button) => getComputedStyle(button).whiteSpace === 'nowrap',
            ) &&
            strip.getBoundingClientRect().right <= document.documentElement.clientWidth + 1
          );
        }),
        `длинные RU/EN-фильтры остаются в одну строку и скроллятся внутри полосы (${width}px)`,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });

    await page.locator(`[data-testid="product-card"][href="/product/${af1.slug}"]`).click();
    await page.locator('.pdp').waitFor();
    await waitForCounter(page, '01/09');
    await waitForSlide(page, af1.images[0].url);
    check(await page.locator('.pdp__mobile-bar').isVisible(), 'на мобильном видна нижняя панель карточки товара');
    const stickyPurchase = await page.locator('.pdp-mobile-btn--buy').boundingBox();
    check(Boolean(stickyPurchase && stickyPurchase.height >= 48), 'на мобильном есть крупная закреплённая кнопка покупки');
    const mobileCartButton = await page.locator('.header__cart').boundingBox();
    check(Boolean(mobileCartButton && mobileCartButton.width >= 48 && mobileCartButton.height >= 48), 'корзина в мобильной шапке имеет удобную область нажатия');
    const pdpBox = await page.locator('.pdp').boundingBox();
    check(Boolean(pdpBox) && pdpBox.x >= -1 && pdpBox.width <= 391, 'карточка товара занимает экран без горизонтального выхода');
    await assertNoOverflow(page, 'карточка товара mobile');

    // Свайп влево → следующее фото, свайп вправо → предыдущее
    await swipe(page, '.pdp-stage', 'left');
    await waitForCounter(page, '02/09');
    await waitForSlide(page, af1.images[1].url);
    check(true, 'свайп влево переключает на фото 2');
    await swipe(page, '.pdp-stage', 'right');
    await waitForCounter(page, '01/09');
    await waitForSlide(page, af1.images[0].url);
    check(true, 'свайп вправо возвращает на фото 1');

    await page.locator('.pdp-thumb').nth(5).click();
    await waitForCounter(page, '06/09');
    await waitForSlide(page, af1.images[5].url);
    check(true, 'нажатие на миниатюру на мобильном переключает фото');

    await page.locator('.pdp-slide__img').click();
    const lightbox = page.locator('.product-lightbox');
    await lightbox.waitFor();
    const lightboxViewport = lightbox.locator('.product-lightbox__viewport');
    await lightboxViewport.evaluate((element) => {
      const tap = (pointerId) => {
        const options = { bubbles: true, cancelable: true, pointerId, pointerType: 'touch', clientX: 120, clientY: 120 };
        element.dispatchEvent(new PointerEvent('pointerdown', options));
        element.dispatchEvent(new PointerEvent('pointerup', options));
      };
      tap(11);
      tap(12);
    });
    await page.waitForFunction(() => document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom') === '2');
    check(true, 'двойное касание на мобильном увеличивает фото');

    await lightboxViewport.evaluate((element) => {
      const send = (type, pointerId, clientX) => {
        element.dispatchEvent(new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: 'touch',
          clientX,
          clientY: 120,
        }));
      };
      send('pointerdown', 21, 100);
      send('pointerdown', 22, 120);
      send('pointermove', 22, 140);
      send('pointerup', 21, 100);
      send('pointerup', 22, 140);
    });
    await page.waitForFunction(
      () => Number(document.querySelector('.product-lightbox__viewport')?.getAttribute('data-zoom')) > 3.9,
    );
    check(true, 'щипок двумя пальцами увеличивает фото на мобильном');
    await lightbox.getByRole('button', { name: 'Закрыть просмотр фото' }).click();
    await lightbox.waitFor({ state: 'detached' });
    check((await page.locator('.pdp').count()) === 1, 'закрытие лайтбокса оставляет карточку товара открытой на мобильном');

    // Добавление в корзину и проверка, что уведомление не перекрывает нижнюю панель
    await page.locator('.pdp-size:not(:disabled)').first().click();
    await page.locator('.pdp-mobile-btn--buy').click();
    const toast = page.locator('.toast').filter({ hasText: 'Товар добавлен в корзину' });
    await toast.waitFor();
    const toastBox = await toast.boundingBox();
    const barBox = await page.locator('.pdp__mobile-bar').boundingBox();
    check(
      Boolean(toastBox && barBox) && toastBox.y + toastBox.height <= barBox.y + 1,
      'уведомление о добавлении в корзину не перекрывает нижнюю панель карточки',
    );
    await page.getByRole('button', { name: 'Закрыть карточку товара', exact: true }).last().click();
    await page.locator('.pdp-overlay').waitFor({ state: 'detached' });

    await page.locator('.header__cart').click();
    await page.locator('.cart-drawer').waitFor();
    const drawerBox = await page.locator('.cart-drawer').boundingBox();
    check(Boolean(drawerBox) && drawerBox.x >= -1 && drawerBox.width <= 391, 'корзина на мобильном помещается в экран');
    check(await page.locator('.cart-item').count() === 1, 'мобильная корзина содержит добавленный товар');
    await page.locator('.cart-drawer__submit').click();
    await page.locator('#checkout-form').waitFor();
    check(
      await page.locator('.cart-drawer__submit').isVisible() &&
        normalize(await page.locator('.cart-drawer__submit').innerText()).includes('Приобрести'),
      'финальная кнопка «Приобрести» видна на мобильном',
    );
    const mobilePurchase = await page.locator('.cart-drawer__submit').boundingBox();
    check(Boolean(mobilePurchase && mobilePurchase.height >= 58), 'кнопка «Приобрести» удобна для нажатия на mobile');
    await assertNoOverflow(page, 'оформление заказа mobile');
    await page.locator('.cart-drawer__close').click();
    await page.locator('.cart-drawer').waitFor({ state: 'detached' });
    await ctx.close();
  });

  // =====================================================================
  await step('Мобильная админ-панель 390×844: вход, товары, форма редактирования, заказы', async () => {
    const ctx = await createUsdContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: 'ru-RU',
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    instrument(page, 'admin-mobile');

    await loginAdmin(page);
    await assertNoOverflow(page, 'админка: товары mobile');
    const topbar = await page.evaluate(() => {
      const side = document.querySelector('.admin__side');
      const sideBox = side.getBoundingClientRect();
      const collect = (selector) =>
        Array.from(document.querySelectorAll(selector)).map((element) => {
          const box = element.getBoundingClientRect();
          const label = element.querySelector('span');
          return {
            left: box.left,
            right: box.right,
            width: box.width,
            height: box.height,
            labelDisplay: label ? getComputedStyle(label).display : null,
            hasIcon: Boolean(element.querySelector('svg')),
          };
        });
      return {
        sideLeft: sideBox.left,
        sideRight: sideBox.right,
        viewport: window.innerWidth,
        navLinks: collect('.admin__nav-link'),
        sideLinks: collect('.admin__side-link'),
      };
    });
    check(topbar.sideRight <= topbar.viewport + 0.5 && topbar.sideLeft >= -0.5, 'верхняя панель админки не выходит за экран');
    check(
      topbar.navLinks.length === 4 && topbar.navLinks.every((link) => link.width > 0 && link.right <= topbar.viewport + 0.5),
      'иконки разделов админки полностью видны в верхней панели',
    );
    check(
      topbar.sideLinks.length === 2 &&
        topbar.sideLinks.every(
          (link) => link.width >= 34 && link.width <= 40 && link.right <= topbar.viewport + 0.5 && link.labelDisplay === 'none' && link.hasIcon,
        ),
      'кнопки «Открыть сайт» и «Выйти» на мобильном показываются только иконками и не обрезаются',
    );

    await page.goto(`${base}/admin/products/${af1.id}/edit`, { waitUntil: 'domcontentloaded' });
    await page.locator('.pform__grid').waitFor();
    await page.waitForFunction((name) => document.querySelector('#product-name')?.value === name, af1.name);
    const selectedCategory = await page
      .locator('#product-category')
      .evaluate((select) => select.options[select.selectedIndex]?.textContent?.trim());
    check(selectedCategory === 'Обувь', 'мобильная форма редактирования показывает верную категорию товара');
    const formMetrics = await page.evaluate(() => {
      const title = document.querySelector('.admin-title');
      const titleBox = title.getBoundingClientRect();
      const bar = document.querySelector('.media-tile__bar');
      return {
        titleHeight: titleBox.height,
        titleRight: titleBox.right,
        viewport: window.innerWidth,
        barColumns: getComputedStyle(bar).gridTemplateColumns.split(' ').length,
        tiles: document.querySelectorAll('[data-testid="media-tile"]').length,
        stockOptions: document.querySelectorAll('input[name="stockStatus"]').length,
        stockStacked: (() => {
          const options = Array.from(document.querySelectorAll('.stock-choice__option'));
          return (
            options.length === 3 &&
            options[1].getBoundingClientRect().top > options[0].getBoundingClientRect().top &&
            options[2].getBoundingClientRect().top > options[1].getBoundingClientRect().top
          );
        })(),
      };
    });
    check(formMetrics.tiles === 9, 'мобильная форма редактирования показывает все 9 фото');
    check(
      formMetrics.stockOptions === 3 && formMetrics.stockStacked,
      'мобильная форма показывает все три статуса наличия отдельными кнопками',
    );
    check(formMetrics.titleHeight < 50 && formMetrics.titleRight <= formMetrics.viewport, 'заголовок формы помещается в одну строку');
    check(formMetrics.barColumns === 4, 'все 4 кнопки управления фото помещаются в ряд на мобильном');
    await assertNoOverflow(page, 'админка: редактирование mobile');

    await page.goto(`${base}/admin/orders`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="order-card"]').first().waitFor();
    await assertNoOverflow(page, 'админка: заказы mobile');
    await page.goto(`${base}/admin/categories`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="category-row"]').first().waitFor();
    await assertNoOverflow(page, 'админка: категории mobile');
    await ctx.close();
  });

  // =====================================================================
  if (consoleErrors.length || pageErrors.length || badResponses.length) {
    console.error('\nОшибки браузера:');
    for (const entry of consoleErrors) console.error('  console:', entry);
    for (const entry of pageErrors) console.error('  pageerror:', entry);
    for (const entry of badResponses) console.error(`  http ${entry.status}: [${entry.label}] ${entry.url}`);
  }
  check(consoleErrors.length === 0, 'нет ошибок в консоли браузера');
  check(pageErrors.length === 0, 'нет необработанных исключений на страницах');
  check(badResponses.length === 0, 'нет неожиданных HTTP-ответов 4xx/5xx');

  console.log(`\nE2E пройден: ${passed} проверок.`);
} catch (error) {
  console.error('\nE2E НЕ ПРОЙДЕН:', error?.stack || error);
  if (serverLogs.length) {
    console.error('\nПоследние строки журнала сервера:');
    console.error(serverLogs.join('').split(/\r?\n/).slice(-25).join('\n'));
  }
  process.exitCode = 1;
} finally {
  try {
    for (const ctx of browser?.contexts() ?? []) await ctx.close().catch(() => {});
    if (browser) await browser.close();
  } catch {
    // ignore browser shutdown errors
  }
  await stopServer();
  if (tmpDir) {
    try {
      await fsp.rm(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    } catch (error) {
      console.warn(`Не удалось удалить временную папку ${tmpDir}: ${error.message}`);
    }
  }
  if (activeBase && process.exitCode) {
    console.error(`Базовый URL упавшего запуска: ${activeBase}`);
  }
}
