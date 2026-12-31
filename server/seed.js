import fs from 'node:fs/promises';
import path from 'node:path';
import { saveSeedImage, deleteImageFiles } from './images.js';
import {
  isOrderableStockStatus,
  normalizeStockStatus,
  stockStatusFromInput,
  MAX_COLORS_FIELD_LENGTH,
} from './catalog.js';

const DAY = 24 * 60 * 60 * 1000;

const CATEGORIES = [
  'Обувь',
  'Одежда',
  'Аксессуары',
  'Головные уборы',
  'Верхняя одежда',
  'Нижняя одежда',
  'Носки',
  'Сумки',
];

export const PRODUCTS = [
  {
    slug: 'nike-air-force-1-07-white',
    name: "Nike Air Force 1 '07 White",
    price: 89,
    category: 'Обувь',
    inStock: true,
    isPopular: true,
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Белый'],
    daysAgo: 0.08,
    imageDir: 'af1-white',
    description:
      'Культовая модель, с которой началась история баскетбольной классики. Верх из натуральной кожи, перфорация на носке, амортизация Air в пятке и та самая аккуратная посадка.\n\nЧистый белый цвет, который работает с чем угодно: от широких джинсов до спортивных брюк. Каждая пара прошла проверку комплектности и качества перед публикацией.',
  },
  {
    slug: 'nike-air-max-1-university-red',
    name: 'Nike Air Max 1 University Red',
    price: 109,
    category: 'Обувь',
    inStock: true,
    isPopular: true,
    sizes: ['40', '41', '42', '43', '44'],
    colors: ['Красный', 'Чёрный', 'Белый'],
    daysAgo: 0.9,
    imageDir: 'air-max-red',
    description:
      'Первая Air Max в истории — в смелом красном цвете. Видимая амортизирующая вставка Air, сетчатый верх и замшевые накладки создают тот самый ретро-силуэт.\n\nМодель для тех, кто любит громкие акценты в спокойном гардеробе. В комплекте — фирменная коробка.',
  },
  {
    slug: 'nike-air-force-1-07-wheat',
    name: "Nike Air Force 1 '07 Wheat",
    price: 99,
    category: 'Обувь',
    inStock: true,
    isPopular: false,
    sizes: ['41', '42', '43', '44', '45'],
    colors: ['Пшеничный', 'Чёрный'],
    daysAgo: 1.8,
    imageDir: 'af1-wheat',
    description:
      'Тёплая интерпретация легендарных Air Force 1: верх цвета пшеницы, мягкая замша и контрастная подошва. Осенне-зимняя классика, которая отлично смотрится с карго, денимом и объёмными худи.\n\nПроверены, очищены и готовы к выходу.',
  },
  {
    slug: 'hudi-steal-this-essential',
    name: 'Худи STEAL this. Essential',
    price: 49,
    category: 'Одежда',
    inStock: true,
    isPopular: false,
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['Серый меланж', 'Чёрный'],
    daysAgo: 2.7,
    imageDir: 'hoodie-essential',
    description:
      'Базовое худи STEAL this. из плотного футера: мягкий начёс внутри, объёмный капюшон, широкие резинки и свободная посадка оверсайз. Серый меланж — цвет, который легко вписать в любой образ.\n\nУнисекс-крой. Если сомневаетесь между размерами — берите меньший для более аккуратной посадки.',
  },
  {
    slug: 'futbolka-steal-this-original',
    name: 'Футболка STEAL this. Original',
    price: 29,
    category: 'Одежда',
    inStock: true,
    isPopular: false,
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['Синий', 'Белый', 'Чёрный'],
    daysAgo: 4.6,
    imageDir: 'tee-original',
    description:
      'Футболка STEAL this. из плотного хлопка 240 г/м² с выразительным принтом в синем цвете. Прямой крой, плотная горловина и чуть удлинённая спинка.\n\nПринт нанесён методом шелкографии — не трескается и не выцветает после стирки.',
  },
  {
    slug: 'ryukzak-padded-navy',
    name: 'Рюкзак Padded Navy',
    price: 59,
    category: 'Аксессуары',
    inStock: true,
    isPopular: true,
    sizes: [],
    colors: ['Тёмно-синий', 'Чёрный'],
    daysAgo: 5.4,
    imageDir: 'backpack-padded',
    description:
      'Городской рюкзак из плотной водоотталкивающей ткани. Внутри — мягкий отсек для ноутбука до 15″, накладной карман и органайзер для мелочей. Спинка и лямки с мягкими вставками.\n\nЛаконичный тёмно-синий цвет и минимум деталей — рюкзак не спорит с одеждой и подходит и для офиса, и для поездок.',
  },
  {
    slug: 'kepka-classic-white',
    name: 'Кепка Classic White',
    price: 25,
    category: 'Аксессуары',
    inStock: true,
    isPopular: false,
    sizes: [],
    colors: ['Белый', 'Чёрный'],
    daysAgo: 6.2,
    imageDir: 'cap-classic',
    description:
      'Бейсболка классической шестипанельной формы из плотного хлопкового твила. Изогнутый козырёк, регулируемая застёжка и минималистичная вышивка сзади.\n\nБелый цвет — универсальное дополнение к любому летнему образу.',
  },
  {
    slug: 'karhu-fusion-2-0',
    name: 'Karhu Fusion 2.0',
    price: 119,
    category: 'Обувь',
    inStock: false,
    isPopular: false,
    sizes: ['40', '41', '42', '43', '44'],
    colors: ['Белый', 'Синий'],
    daysAgo: 7.2,
    imageDir: 'karhu-fusion',
    description:
      'Финская классика в яркой многослойной сборке: замша, сетка и нубук, фирменная амортизация и узнаваемая геометрия боковин. Модель для тех, кто устал от одинаковых кроссовок.\n\nВнимание: размеры выкуплены подчистую, поэтому пока недоступны к заказу.',
  },
  {
    slug: 'vans-old-skool-burgundy',
    name: 'Vans Old Skool Burgundy',
    price: 69,
    category: 'Обувь',
    inStock: true,
    isPopular: true,
    sizes: ['39', '40', '41', '42', '43', '44'],
    colors: ['Бордовый', 'Чёрный'],
    daysAgo: 9,
    imageDir: 'vans-old-skool',
    description:
      'Узнаваемый силуэт с боковой полосой и вафельной подошвой. Бордовый верх из плотной ткани и замши, усиленный мыс и мягкая стелька — модель, проверенная скейт-парками и годами.\n\nОтличный вариант на каждый день: легко чистится и сочетается почти со всем.',
  },
  {
    slug: 'ochki-midnight',
    name: 'Очки Midnight',
    price: 45,
    category: 'Аксессуары',
    inStock: true,
    isPopular: false,
    sizes: [],
    colors: ['Чёрный'],
    daysAgo: 10.5,
    imageDir: 'sunglasses-midnight',
    description:
      'Солнцезащитные очки в чёрной оправе с тонкими дужками и тёмными линзами категории 3. Защита от UVA/UVB лучей, лёгкая посадка и универсальная форма, подходящая большинству.\n\nВ комплекте — жёсткий футляр и салфетка из микрофибры.',
  },
  {
    slug: 'kozhanaia-kurtka-biker-black',
    name: 'Кожаная куртка Biker Black',
    price: 199,
    category: 'Одежда',
    inStock: false,
    isPopular: false,
    sizes: ['M', 'L', 'XL'],
    colors: ['Чёрный', 'Коричневый'],
    daysAgo: 12.4,
    imageDir: 'biker-jacket',
    description:
      'Кожаная куртка-бомбер в байкерском стиле: плотная натуральная кожа, асимметричная молния, лацканы и металлическая фурнитура. Со временем кожа становится мягче и приобретает благородную патину.\n\nПока недоступна к заказу — новая партия уже в пути.',
  },
  {
    slug: 'puma-rs-x-white',
    name: 'Puma RS-X White',
    price: 95,
    category: 'Обувь',
    inStock: true,
    isPopular: false,
    sizes: ['40', '41', '42', '43', '44'],
    colors: ['Белый', 'Чёрный'],
    daysAgo: 15,
    imageDir: 'puma-rsx',
    description:
      'Массивный ретро-футуризм: многослойный верх, толстая подошва с амортизацией RS и смелые цветовые блоки. Модель для тех, кто любит объёмные силуэты.\n\nБелый верх легко комбинируется с яркими акцентами.',
  },
];

export async function ensureSeeded(db, cfg, { force = false, logger = console } = {}) {
  const metaRow = db.prepare("SELECT value FROM meta WHERE key = 'seeded'").get();
  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;

  if (metaRow || productCount > 0) {
    if (!metaRow) {
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')").run();
    }
    return { seeded: false, products: productCount };
  }
  if (!cfg.autoSeed && !force) return { seeded: false, products: 0 };

  if (cfg.seedSource === 'snapshot' && cfg.snapshotDir) {
    const snapshotFile = path.join(cfg.snapshotDir, 'catalog.json');
    let snapshotRaw = null;
    try {
      snapshotRaw = await fs.readFile(snapshotFile, 'utf8');
    } catch {
      snapshotRaw = null;
    }
    if (snapshotRaw) {
      return seedFromSnapshot(db, cfg, JSON.parse(snapshotRaw), logger);
    }
  }

  const createdFiles = [];
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  try {
    db.exec('BEGIN IMMEDIATE');

    const insertCategory = db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)');
    for (const name of CATEGORIES) insertCategory.run(name, nowIso);
    const categoryIds = new Map(
      db.prepare('SELECT id, name FROM categories').all().map((row) => [row.name, row.id]),
    );

    const insertProduct = db.prepare(
      `INSERT INTO products
        (slug, name, price, description, category_id, in_stock, stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertImage = db.prepare(
      `INSERT INTO product_images
        (product_id, filename, card_filename, width, height, position, is_main, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const product of PRODUCTS) {
      const dir = path.join(cfg.seedDir, product.imageDir);
      let files = [];
      try {
        files = (await fs.readdir(dir)).filter((name) => /\.(jpe?g|png|webp)$/i.test(name)).sort();
      } catch {
        throw new Error(`Не найдена папка с фотографиями для сида: ${dir}`);
      }
      if (files.length === 0) throw new Error(`В папке нет фотографий: ${dir}`);

      const timestamp = new Date(now - product.daysAgo * DAY).toISOString();
      const categoryId = categoryIds.get(product.category);
      if (!categoryId) throw new Error(`Не найдена категория для сида: ${product.category}`);
      const stockStatus =
        normalizeStockStatus(product.stockStatus) ?? (product.inStock ? 'in_stock' : 'out_of_stock');

      const result = insertProduct.run(
        product.slug,
        product.name,
        product.price,
        product.description,
        categoryId,
        isOrderableStockStatus(stockStatus) ? 1 : 0,
        stockStatus,
        product.isPopular ? 1 : 0,
        JSON.stringify(product.sizes),
        JSON.stringify(product.colors ?? []),
        (product.colors ?? []).join(', '),
        timestamp,
        timestamp,
      );
      const productId = Number(result.lastInsertRowid);

      let position = 0;
      for (const file of files) {
        const saved = await saveSeedImage(path.join(dir, file), cfg.uploadDir);
        createdFiles.push(saved);
        insertImage.run(
          productId,
          saved.filename,
          saved.cardFilename,
          saved.width,
          saved.height,
          position,
          position === 0 ? 1 : 0,
          timestamp,
        );
        position += 1;
      }
    }

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')").run();
    db.exec('COMMIT');
    logger.log(`[STEAL this.] Витрина заполнена демо-данными: ${PRODUCTS.length} товаров.`);
    return { seeded: true, products: PRODUCTS.length };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    await deleteImageFiles(
      cfg.uploadDir,
      createdFiles.map((item) => ({ filename: item.filename, card_filename: item.cardFilename })),
    );
    throw error;
  }
}

async function seedFromSnapshot(db, cfg, snapshot, logger) {
  const categories = Array.isArray(snapshot?.categories) ? snapshot.categories : [];
  const products = Array.isArray(snapshot?.products) ? snapshot.products : [];
  const snapshotUploadsDir = path.join(cfg.snapshotDir, 'uploads');
  const copiedFiles = [];
  const nowIso = new Date().toISOString();

  await fs.mkdir(cfg.uploadDir, { recursive: true });

  try {
    db.exec('BEGIN IMMEDIATE');

    const insertCategory = db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)');
    for (const cat of categories) {
      const sourceName = typeof cat === 'string' ? cat : cat?.name;
      const name = sourceName === 'Кроссовки' ? 'Обувь' : sourceName;
      const createdAt = (typeof cat === 'object' && cat?.createdAt) || nowIso;
      if (name) insertCategory.run(name, createdAt);
    }
    const categoryIds = new Map(
      db.prepare('SELECT id, name FROM categories').all().map((row) => [row.name, row.id]),
    );

    const insertProduct = db.prepare(
      `INSERT INTO products
        (slug, name, price, description, category_id, in_stock, stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertImage = db.prepare(
      `INSERT INTO product_images
        (product_id, filename, card_filename, width, height, position, is_main, color, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const product of products) {
      const categoryName = product.category === 'Кроссовки' ? 'Обувь' : product.category;
      const categoryId = categoryIds.get(categoryName);
      if (!categoryId) throw new Error(`Не найдена категория в снимке: ${product.category}`);
      const createdAt = product.createdAt || nowIso;
      const updatedAt = product.updatedAt || createdAt;
      const stockStatus = stockStatusFromInput(product);
      const colors = Array.isArray(product.colors) ? product.colors : [];
      const colorsInput = colors.filter((color) => typeof color === 'string').join(', ');

      const result = insertProduct.run(
        product.slug,
        product.name,
        product.price,
        product.description ?? '',
        categoryId,
        isOrderableStockStatus(stockStatus) ? 1 : 0,
        stockStatus,
        product.isPopular ? 1 : 0,
        JSON.stringify(Array.isArray(product.sizes) ? product.sizes : []),
        JSON.stringify(colors),
        colorsInput.length <= MAX_COLORS_FIELD_LENGTH ? colorsInput : '',
        createdAt,
        updatedAt,
      );
      const productId = Number(result.lastInsertRowid);

      const images = Array.isArray(product.images) ? product.images : [];
      for (let index = 0; index < images.length; index += 1) {
        const img = images[index];
        const filename = path.basename(img.filename);
        const cardFilename = path.basename(img.cardFilename);
        await fs.copyFile(path.join(snapshotUploadsDir, filename), path.join(cfg.uploadDir, filename));
        if (cardFilename !== filename) {
          await fs.copyFile(
            path.join(snapshotUploadsDir, cardFilename),
            path.join(cfg.uploadDir, cardFilename),
          );
        }
        copiedFiles.push({ filename, card_filename: cardFilename });
        insertImage.run(
          productId,
          filename,
          cardFilename,
          img.width,
          img.height,
          typeof img.position === 'number' ? img.position : index,
          img.isMain ? 1 : 0,
          typeof img.color === 'string' ? img.color : null,
          img.createdAt || createdAt,
        );
      }
    }

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')").run();
    db.exec('COMMIT');
    logger.log(`[STEAL this.] Витрина восстановлена из снимка: ${products.length} товаров.`);
    return { seeded: true, products: products.length };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    await deleteImageFiles(cfg.uploadDir, copiedFiles);
    throw error;
  }
}
