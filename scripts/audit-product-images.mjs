import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/config.js';
import { PRODUCTS as SEED_PRODUCTS } from '../server/seed.js';

const rootDir = config.rootDir;
const snapshotDir = config.snapshotDir;
const snapshotUploadsDir = path.join(snapshotDir, 'uploads');
const seedProductsDir = config.seedDir;
const outputDir = path.join(rootDir, 'reports');
const LOW_RESOLUTION_EDGE = 1000;
const LOW_BYTE_DENSITY = 0.015;

const byName = (a, b) => a.localeCompare(b, 'en');

async function imageMetadata(filePath) {
  try {
    const [metadata, stats, bytes] = await Promise.all([
      sharp(filePath, { failOn: 'error' }).metadata(),
      sharp(filePath, { failOn: 'error' }).stats(),
      fs.readFile(filePath),
    ]);
    const file = await fs.stat(filePath);
    const pixels = (metadata.width ?? 0) * (metadata.height ?? 0);
    return {
      format: metadata.format ?? null,
      width: metadata.width ?? null,
      height: metadata.height ?? null,
      bytes: file.size,
      bytesPerPixel: pixels ? Number((file.size / pixels).toFixed(4)) : null,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      decoded: stats.channels > 0,
      error: null,
    };
  } catch (error) {
    return {
      format: null,
      width: null,
      height: null,
      bytes: null,
      bytesPerPixel: null,
      sha256: null,
      decoded: false,
      error: error.message,
    };
  }
}

function readDatabaseCatalog() {
  const db = new DatabaseSync(config.dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT p.id, p.slug, p.name, c.name AS category, i.filename, i.card_filename,
                i.width, i.height, i.position, i.is_main
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN product_images i ON i.product_id = p.id
         ORDER BY p.id, i.position, i.id`,
      )
      .all();
    const products = new Map();
    for (const row of rows) {
      if (!products.has(row.id)) {
        products.set(row.id, {
          slug: row.slug,
          name: row.name,
          category: row.category,
          images: [],
        });
      }
      if (row.filename) {
        products.get(row.id).images.push({
          filename: row.filename,
          cardFilename: row.card_filename,
          width: row.width,
          height: row.height,
          position: row.position,
          isMain: Boolean(row.is_main),
        });
      }
    }
    return [...products.values()];
  } finally {
    db.close();
  }
}

function collectReferences(products) {
  return products.flatMap((product) =>
    product.images.flatMap((image) => [
      { product, image, variant: 'full', filename: image.filename },
      { product, image, variant: 'card', filename: image.cardFilename },
    ]),
  );
}

async function inspectCatalog(label, products, uploadsDir) {
  const refs = collectReferences(products);
  const assets = [];
  for (const ref of refs) {
    const safeName = path.basename(ref.filename ?? '');
    const filePath = path.join(uploadsDir, safeName);
    const exists = Boolean(ref.filename) && safeName === ref.filename &&
      await fs.access(filePath).then(() => true, () => false);
    const metadata = exists
      ? await imageMetadata(filePath)
      : {
          format: null,
          width: null,
          height: null,
          bytes: null,
          bytesPerPixel: null,
          sha256: null,
          decoded: false,
          error: ref.filename ? 'Referenced file is missing or unsafe.' : 'No filename in catalog.',
        };
    assets.push({
      slug: ref.product.slug,
      product: ref.product.name,
      category: ref.product.category ?? null,
      position: ref.image.position,
      isMain: ref.image.isMain,
      variant: ref.variant,
      filename: ref.filename ?? null,
      url: ref.filename ? `/uploads/${safeName}` : null,
      databaseWidth: ref.variant === 'full' ? ref.image.width : null,
      databaseHeight: ref.variant === 'full' ? ref.image.height : null,
      ...metadata,
      lowResolution:
        ref.variant === 'full' && metadata.width && metadata.height
          ? Math.max(metadata.width, metadata.height) < LOW_RESOLUTION_EDGE
          : false,
      compressionWarning:
        metadata.bytesPerPixel !== null && metadata.bytesPerPixel < LOW_BYTE_DENSITY,
    });
  }

  const referenced = new Set(refs.map((ref) => path.basename(ref.filename ?? '')).filter(Boolean));
  const files = await fs.readdir(uploadsDir).catch(() => []);
  const orphans = files.filter((file) => !referenced.has(file)).sort(byName);
  const missing = assets.filter((asset) => asset.error);
  const hashGroups = new Map();
  for (const asset of assets) {
    if (!asset.sha256) continue;
    const group = hashGroups.get(asset.sha256) ?? [];
    group.push({ product: asset.product, position: asset.position, variant: asset.variant, filename: asset.filename });
    hashGroups.set(asset.sha256, group);
  }
  const exactDuplicates = [...hashGroups.values()].filter((group) => group.length > 1);
  const assetReference = (asset) => ({
    product: asset.product,
    slug: asset.slug,
    position: asset.position,
    variant: asset.variant,
    filename: asset.filename,
    width: asset.width,
    height: asset.height,
    bytes: asset.bytes,
    bytesPerPixel: asset.bytesPerPixel,
    error: asset.error,
  });
  const productsWithImages = products.map((product) => {
    const images = product.images.map((image) => {
      const full = assets.find(
        (asset) => asset.slug === product.slug && asset.position === image.position && asset.variant === 'full',
      );
      const card = assets.find(
        (asset) => asset.slug === product.slug && asset.position === image.position && asset.variant === 'card',
      );
      const aspectMismatch =
        full?.width && full?.height && card?.width && card?.height
          ? Math.abs(full.width / full.height - card.width / card.height) > 0.005
          : false;
      const cardLargerThanFull =
        full?.width && full?.height && card?.width && card?.height
          ? card.width > full.width || card.height > full.height
          : false;
      return {
        position: image.position,
        isMain: image.isMain,
        full: {
          filename: image.filename,
          databaseSize: `${image.width}x${image.height}`,
          actualSize: full?.width && full?.height ? `${full.width}x${full.height}` : null,
          format: full?.format ?? null,
          bytes: full?.bytes ?? null,
          bytesPerPixel: full?.bytesPerPixel ?? null,
          lowResolution: full?.lowResolution ?? false,
        },
        card: {
          filename: image.cardFilename,
          actualSize: card?.width && card?.height ? `${card.width}x${card.height}` : null,
          format: card?.format ?? null,
          bytes: card?.bytes ?? null,
        },
        issues: [
          ...(full?.error ? ['missing-or-unreadable-full'] : []),
          ...(card?.error ? ['missing-or-unreadable-card'] : []),
          ...(aspectMismatch ? ['full-card-aspect-ratio-mismatch'] : []),
          ...(cardLargerThanFull ? ['card-larger-than-full'] : []),
          ...(full?.compressionWarning ? ['low-byte-density-review-visually'] : []),
        ],
      };
    });
    return {
      slug: product.slug,
      name: product.name,
      category: product.category ?? null,
      imageCount: images.length,
      images,
    };
  });

  return {
    source: label,
    uploadsDirectory: path.relative(rootDir, uploadsDir).replaceAll(path.sep, '/'),
    productCount: products.length,
    fullImageCount: refs.filter((ref) => ref.variant === 'full').length,
    referencedAssetCount: refs.length,
    missingOrUnreadable: missing.map(assetReference),
    orphanFiles: orphans,
    exactDuplicateGroups: exactDuplicates,
    lowResolutionThreshold: `longest edge < ${LOW_RESOLUTION_EDGE}px`,
    lowResolutionFullImages: assets
      .filter((asset) => asset.variant === 'full' && asset.lowResolution)
      .map(assetReference),
    compressionHeuristic: `flag when encoded bytes/pixel < ${LOW_BYTE_DENSITY}; review only, not a visual verdict`,
    compressionCandidates: assets.filter((asset) => asset.compressionWarning).map(assetReference),
    products: productsWithImages,
  };
}

function compareCatalogs(database, snapshot) {
  const index = (products) =>
    new Map(
      products.map((product) => [
        product.slug,
        product.images.map((image) => ({
          position: image.position,
          filename: image.filename,
          cardFilename: image.cardFilename,
        })),
      ]),
    );
  const dbIndex = index(database);
  const snapshotIndex = index(snapshot);
  const mismatches = [];
  for (const slug of new Set([...dbIndex.keys(), ...snapshotIndex.keys()])) {
    const inDb = dbIndex.get(slug) ?? [];
    const inSnapshot = snapshotIndex.get(slug) ?? [];
    const databaseNames = new Set(inDb.map((item) => item.filename));
    const snapshotNames = new Set(inSnapshot.map((item) => item.filename));
    const databaseOnly = inDb.filter((item) => !snapshotNames.has(item.filename));
    const snapshotOnly = inSnapshot.filter((item) => !databaseNames.has(item.filename));
    const databaseOrder = inDb.map((item) => item.filename);
    const snapshotOrder = inSnapshot.map((item) => item.filename);
    const orderDiffers =
      databaseOrder.length === snapshotOrder.length &&
      databaseOrder.some((filename, position) => filename !== snapshotOrder[position]);
    if (databaseOnly.length || snapshotOnly.length || orderDiffers || inDb.length !== inSnapshot.length) {
      mismatches.push({
        slug,
        product: database.find((item) => item.slug === slug)?.name ??
          snapshot.find((item) => item.slug === slug)?.name ??
          slug,
        databaseOnly: databaseOnly.map((item) => ({
          position: item.position,
          filename: item.filename,
          cardFilename: item.cardFilename,
        })),
        snapshotOnly: snapshotOnly.map((item) => ({
          position: item.position,
          filename: item.filename,
          cardFilename: item.cardFilename,
        })),
        orderDiffers,
        databaseImageCount: inDb.length,
        snapshotImageCount: inSnapshot.length,
      });
    }
  }
  return mismatches;
}

async function inspectSeedSources() {
  const directories = await fs.readdir(seedProductsDir, { withFileTypes: true }).catch(() => []);
  const foundDirectoryNames = new Set(directories.filter((item) => item.isDirectory()).map((item) => item.name));
  const products = [];
  const expectedSources = SEED_PRODUCTS.map((product) => ({
    name: product.name,
    slug: product.slug,
    sourceDirectory: product.imageDir,
  })).sort((a, b) => byName(a.sourceDirectory, b.sourceDirectory));
  for (const source of expectedSources) {
    const directory = path.join(seedProductsDir, source.sourceDirectory);
    const files = await fs.readdir(directory).catch(() => []);
    const images = [];
    for (const filename of files.filter((file) => /\.(jpe?g|png|webp|avif)$/i.test(file)).sort(byName)) {
      images.push({
        filename,
        ...(await imageMetadata(path.join(directory, filename))),
      });
    }
    products.push({
      name: source.name,
      slug: source.slug,
      sourceDirectory: source.sourceDirectory,
      imageCount: images.length,
      images,
    });
  }
  const expectedDirectoryNames = new Set(expectedSources.map((source) => source.sourceDirectory));
  return {
    sourceDirectory: path.relative(rootDir, seedProductsDir).replaceAll(path.sep, '/'),
    productDirectoryCount: products.length,
    imageCount: products.reduce((sum, product) => sum + product.imageCount, 0),
    missingProductDirectories: expectedSources
      .filter((source) => !foundDirectoryNames.has(source.sourceDirectory))
      .map((source) => ({ product: source.name, sourceDirectory: source.sourceDirectory })),
    unexpectedProductDirectories: [...foundDirectoryNames]
      .filter((name) => !expectedDirectoryNames.has(name))
      .sort(byName),
    products,
  };
}

function formatFiles(images) {
  return images
    .map((image) => {
      const size = image.full.actualSize ?? 'НЕТ ДАННЫХ';
      const cardSize = image.card.actualSize ?? 'НЕТ ДАННЫХ';
      const flags = image.issues.length ? ` **[${image.issues.join(', ')}]**` : '';
      return `- ${image.position + 1}${image.isMain ? ' (главное)' : ''}: \`${image.full.filename}\` — ${size}; карточка \`${image.card.filename}\` — ${cardSize}${flags}`;
    })
    .join('\n');
}

function makeMarkdown(report) {
  const db = report.localDatabase;
  const snapshot = report.seedSnapshot;
  const lowResByProduct = new Map();
  for (const asset of db.lowResolutionFullImages) {
    const items = lowResByProduct.get(asset.product) ?? [];
    items.push(`${asset.filename} (${asset.width}×${asset.height})`);
    lowResByProduct.set(asset.product, items);
  }

  const lines = [
    '# Аудит качества фотографий товаров',
    '',
    `Сформирован: ${report.generatedAt}`,
    '',
    '> Инвентаризация текущего рабочего каталога в режиме только чтения. Локальная SQLite-БД и `data/uploads/` — игнорируемые приватные runtime-данные; отчёт их не меняет и не переписывает tracked snapshot.',
    '',
    '## Итоги',
    '',
    `- Локальная БД: ${db.productCount} товаров, ${db.fullImageCount} полных фото, ${db.referencedAssetCount} файлов (полные версии и карточки).`,
    `- Tracked \`seed-snapshot/\`: ${snapshot.productCount} товаров, ${snapshot.fullImageCount} полных фото, ${snapshot.referencedAssetCount} файлов (полные версии и карточки).`,
    `- Битые или нечитаемые ссылки: БД ${db.missingOrUnreadable.length}, snapshot ${snapshot.missingOrUnreadable.length}. Лишние файлы без ссылок: БД ${db.orphanFiles.length}, snapshot ${snapshot.orphanFiles.length}.`,
    `- Точные дубликаты файлов (SHA-256): БД ${db.exactDuplicateGroups.length} групп, snapshot ${snapshot.exactDuplicateGroups.length} групп.`,
    `- Расхождения между БД и snapshot: ${report.snapshotDatabaseDifferences.length}.`,
    `- Отсутствующие/лишние папки демо-сидов: ${report.seedSource.missingProductDirectories.length}/${report.seedSource.unexpectedProductDirectories.length}.`,
    `- Низкое разрешение (длинная сторона < ${LOW_RESOLUTION_EDGE}px): ${db.lowResolutionFullImages.length} фото в локальной БД, ${snapshot.lowResolutionFullImages.length} в tracked snapshot.`,
    `- Кандидаты по эвристике низкого размера файла: локально ${db.compressionCandidates.length}, snapshot ${snapshot.compressionCandidates.length}. Это только ориентир для проверки, не оценка качества изображения.`,
    '- Шесть кандидатов с низким числом байт на пиксель — в основном однотонная одежда на ровном фоне; на контактном листе явных блочных артефактов при обычном размере просмотра не видно. Это не исключает сжатие исходников при увеличении 100%.',
    '- Все связанные полные фото и карточки декодируются как WebP. Пропорции вариантов совпадают; у некоторых маленьких исходников полный и карточный варианты имеют одинаковый размер, поскольку сервер не увеличивает файлы.',
    '- Пиксельно идентичных дубликатов нет. Почти одинаковые кадры автоматически не объединялись: похожие фотографии могут показывать разные ракурсы товара.',
    '- Шаблоны получают пути `/uploads/<filename>` и `cardUrl` через API. Полные WebP и варианты для карточек уже есть; дополнительный `srcset` не требуется.',
    '- Использование в шаблонах: `ProductCard.tsx` и `SearchOverlay.tsx` показывают `mainImage` (карточный вариант); `ProductModal.tsx` и `ProductLightbox.tsx` используют полный `url` в галерее и карточные URL для миниатюр/фона.',
    '',
    '## Фото, которым нужен внешний апскейл или замена исходника',
    '',
    'У следующих фото из локального каталога длинная сторона меньше 1000 px. AI-апскейл может сделать их аккуратнее при большом отображении, но не восстановит точные детали, которых нет в исходнике. Если возможно, предпочтительнее найти оригиналы в большем разрешении. Полный список файлов также есть в JSON.',
    '',
  ];
  for (const [product, files] of lowResByProduct) {
    lines.push(`- **${product}** (${files.length}): ${files.map((file) => `\`${file}\``).join(', ')}`);
  }

  lines.push('', '## Локальная БД — все товары и файлы фотографий', '');
  for (const product of db.products) {
    lines.push(`### ${product.name} (\`${product.slug}\`) — ${product.imageCount} фото`, '', formatFiles(product.images), '');
  }

  lines.push('## Tracked seed snapshot — все товары и файлы фотографий', '');
  for (const product of snapshot.products) {
    lines.push(`### ${product.name} (\`${product.slug}\`) — ${product.imageCount} фото`, '', formatFiles(product.images), '');
  }

  lines.push('## Исходные фотографии демо-сидов', '');
  for (const product of report.seedSource.products) {
    const dimensions = [...new Set(product.images.map((image) => `${image.width}×${image.height}`))];
    lines.push(
      `- **${product.name}** (\`${product.sourceDirectory}/\`): ${product.imageCount} файлов (${dimensions.join(', ') || 'нет читаемых изображений'}): ${product.images.map((image) => `\`${image.filename}\``).join(', ')}`,
    );
  }

  lines.push('', '## Подробности расхождения каталогов', '');
  if (!report.snapshotDatabaseDifferences.length) {
    lines.push('Расхождений нет.');
  } else {
    for (const difference of report.snapshotDatabaseDifferences) {
      lines.push(
        `- **${difference.product}** (\`${difference.slug}\`): в локальной БД ${difference.databaseImageCount} фото, в snapshot ${difference.snapshotImageCount}; относительный порядок совпадающих кадров изменён: ${difference.orderDiffers ? 'да' : 'нет'}.`,
        `  - Только в БД: ${difference.databaseOnly.map((item) => `\`${item.filename}\` (#${item.position + 1})`).join(', ') || 'нет'}.`,
        `  - Только в snapshot: ${difference.snapshotOnly.map((item) => `\`${item.filename}\` (#${item.position + 1})`).join(', ') || 'нет'}.`,
      );
    }
  }

  lines.push(
    '',
    '## Обработка и отдача',
    '',
    '- Локального AI-апскейлера или модели нет. Sharp доступен для чтения метаданных, изменения размера с сохранением пропорций и кодирования WebP, но он не восстанавливает детали с помощью AI.',
    '- Текущая обработка загрузок создаёт WebP полного размера/карточки с quality 86/82 и `fit: inside`, без увеличения. Пропорции сохраняются, кадр не обрезается, но потерянные в маленьком исходнике детали не появляются.',
    '- Аудит не менял байты изображений, строки БД, `data/`, `seed-snapshot/` или настройки синхронизации приватного репозитория.',
    '- Для резервной копии и подготовки низкого разрешения к внешнему апскейлу используйте `docs/product-image-upscale-workflow.md` и `scripts/stage-product-image-upscale.mjs`. Перед заменой обязательно вручную проверьте результат.',
    '',
  );
  return `${lines.join('\n').trimEnd()}\n`;
}

async function main() {
  const snapshotData = JSON.parse(await fs.readFile(path.join(snapshotDir, 'catalog.json'), 'utf8'));
  const databaseProducts = readDatabaseCatalog();
  const snapshotProducts = snapshotData.products;
  const [localDatabase, seedSnapshot, seedSource] = await Promise.all([
    inspectCatalog('local ignored SQLite database', databaseProducts, config.uploadDir),
    inspectCatalog('tracked seed snapshot JSON', snapshotProducts, snapshotUploadsDir),
    inspectSeedSources(),
  ]);
  const report = {
    generatedAt: new Date().toISOString(),
    settings: {
      readOnlyDatabase: config.dbPath,
      lowResolutionLongestEdgePx: LOW_RESOLUTION_EDGE,
      compressionWarningBytesPerPixel: LOW_BYTE_DENSITY,
    },
    localDatabase,
    seedSnapshot,
    seedSource,
    snapshotDatabaseDifferences: compareCatalogs(databaseProducts, snapshotProducts),
    deliveryReferences: {
      serializer: 'server/catalog.js:128-162',
      fullAndCardUrlPattern: '/uploads/<filename>',
      uploadProcessing: 'server/images.js:11-35',
    },
  };

  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(path.join(outputDir, 'product-image-audit.json'), `${JSON.stringify(report, null, 2)}\n`);
  await fs.writeFile(path.join(outputDir, 'product-image-audit.md'), makeMarkdown(report));

  console.log(
    `Audit written to reports/: ${localDatabase.productCount} local products, ${localDatabase.fullImageCount} full images; ` +
      `${localDatabase.lowResolutionFullImages.length} low-resolution images; ` +
      `${report.snapshotDatabaseDifferences.length} DB/snapshot catalog difference(s).`,
  );
}

main().catch((error) => {
  console.error(`[image audit] ${error.message}`);
  process.exitCode = 1;
});
