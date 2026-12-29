import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/config.js';

const [, , command, ...args] = process.argv;
const options = new Map();
for (let index = 0; index < args.length; index += 1) {
  if (!args[index].startsWith('--')) throw new Error(`Unknown argument: ${args[index]}`);
  const key = args[index].slice(2);
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
  options.set(key, value);
  index += 1;
}

const workDir = path.resolve(config.rootDir, options.get('workdir') ?? 'data/image-upscale-work');
const inputDir = path.join(workDir, 'input');
const backupDir = path.join(workDir, 'originals');
const outputDir = path.join(workDir, 'output');
const releaseDir = path.join(workDir, 'release');
const manifestPath = path.join(workDir, 'manifest.json');
const ALLOWED_OUTPUT_EXTENSIONS = ['.webp', '.png', '.jpg', '.jpeg', '.avif'];
const LOW_RESOLUTION_EDGE = 1000;

function readCandidates() {
  const dbPath = path.resolve(config.rootDir, options.get('db') ?? path.relative(config.rootDir, config.dbPath));
  const uploadDir = path.resolve(config.rootDir, options.get('uploads') ?? path.relative(config.rootDir, config.uploadDir));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT p.slug, p.name, i.filename, i.card_filename, i.width, i.height,
                i.position, i.is_main
         FROM products p
         JOIN product_images i ON i.product_id = p.id
         ORDER BY p.id, i.position, i.id`,
      )
      .all();
    const candidates = rows.filter(
      (row) => Math.max(row.width, row.height) < LOW_RESOLUTION_EDGE,
    );
    return { dbPath, uploadDir, rows: candidates };
  } finally {
    db.close();
  }
}

async function ensureSafeBasename(filename) {
  if (!filename || path.basename(filename) !== filename) {
    throw new Error(`Unsafe image filename in catalog: ${filename}`);
  }
  return filename;
}

async function stage() {
  const { dbPath, uploadDir, rows } = readCandidates();
  if (!rows.length) {
    console.log(`No catalog photos below ${LOW_RESOLUTION_EDGE}px on the longest edge.`);
    return;
  }

  const existing = await fs.readdir(workDir).catch(() => []);
  if (existing.length) {
    throw new Error(`Work directory is not empty: ${workDir}. Choose a new --workdir; existing files were left untouched.`);
  }
  await Promise.all([
    fs.mkdir(inputDir, { recursive: true }),
    fs.mkdir(backupDir, { recursive: true }),
    fs.mkdir(outputDir, { recursive: true }),
  ]);

  const manifest = {
    createdAt: new Date().toISOString(),
    database: path.relative(config.rootDir, dbPath).replaceAll(path.sep, '/'),
    uploads: path.relative(config.rootDir, uploadDir).replaceAll(path.sep, '/'),
    workDirectory: path.relative(config.rootDir, workDir).replaceAll(path.sep, '/'),
    selection: `catalog images with longest edge < ${LOW_RESOLUTION_EDGE}px`,
    warning: 'Originals are backed up; no live image, database, or snapshot is modified by this staging step.',
    images: [],
  };

  for (const row of rows) {
    const filename = await ensureSafeBasename(row.filename);
    const cardFilename = await ensureSafeBasename(row.card_filename);
    const sourcePath = path.join(uploadDir, filename);
    const cardSourcePath = path.join(uploadDir, cardFilename);
    const sourceMetadata = await sharp(sourcePath).metadata();
    const cardMetadata = await sharp(cardSourcePath).metadata();
    if (!sourceMetadata.width || !sourceMetadata.height || !cardMetadata.width || !cardMetadata.height) {
      throw new Error(`Could not read full/card image pair for ${row.name}: ${filename}`);
    }
    await Promise.all([
      fs.copyFile(sourcePath, path.join(backupDir, filename)),
      fs.copyFile(cardSourcePath, path.join(backupDir, cardFilename)),
      fs.copyFile(sourcePath, path.join(inputDir, filename)),
    ]);
    manifest.images.push({
      product: row.name,
      slug: row.slug,
      position: row.position,
      isMain: Boolean(row.is_main),
      filename,
      cardFilename,
      source: { width: sourceMetadata.width, height: sourceMetadata.height, format: sourceMetadata.format },
      originalCard: { width: cardMetadata.width, height: cardMetadata.height, format: cardMetadata.format },
      suggestedMaximum: { width: 1600, height: 2000 },
    });
  }

  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Prepared ${manifest.images.length} images in ${workDir}`);
  console.log(`1. Originals + existing cards backed up to ${backupDir}`);
  console.log(`2. Run an external AI upscaler on ${inputDir}; save results in ${outputDir} using the original filename stem.`);
  console.log(`3. Validate and create path-compatible WebP files with: node scripts/stage-product-image-upscale.mjs verify --workdir "${path.relative(config.rootDir, workDir)}"`);
  console.log('The release directory is a review package only; nothing is copied back into data/uploads or the database.');
}

async function findUpscaled(filename) {
  const stem = path.parse(filename).name;
  for (const extension of ALLOWED_OUTPUT_EXTENSIONS) {
    const candidate = path.join(outputDir, `${stem}${extension}`);
    if (await fs.access(candidate).then(() => true, () => false)) return candidate;
  }
  throw new Error(`Missing upscaled output for ${filename}; expected ${stem} with one of ${ALLOWED_OUTPUT_EXTENSIONS.join(', ')}`);
}

async function verify() {
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  await fs.mkdir(releaseDir, { recursive: true });
  const release = [];
  const issues = [];

  for (const image of manifest.images) {
    try {
      const outputPath = await findUpscaled(image.filename);
      const outputMetadata = await sharp(outputPath).metadata();
      if (!outputMetadata.width || !outputMetadata.height) throw new Error('Output has no readable dimensions.');

      const originalRatio = image.source.width / image.source.height;
      const outputRatio = outputMetadata.width / outputMetadata.height;
      if (Math.abs(outputRatio / originalRatio - 1) > 0.005) {
        throw new Error(`Aspect ratio changed (${originalRatio.toFixed(4)} → ${outputRatio.toFixed(4)}); rejecting possible crop/distortion.`);
      }
      if (outputMetadata.width < image.source.width || outputMetadata.height < image.source.height) {
        throw new Error(`Output is smaller than source (${outputMetadata.width}×${outputMetadata.height}).`);
      }
      if (Math.max(outputMetadata.width, outputMetadata.height) <= Math.max(image.source.width, image.source.height)) {
        throw new Error('Output was not enlarged; no replacement was produced.');
      }

      const fullPath = path.join(releaseDir, image.filename);
      const cardPath = path.join(releaseDir, image.cardFilename);
      const full = await sharp(outputPath, { failOn: 'error' })
        .rotate()
        .resize({ width: 1600, height: 2000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 92, effort: 5 })
        .toFile(fullPath);
      const card = await sharp(fullPath, { failOn: 'error' })
        .resize({ width: 800, height: 1000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90, effort: 5 })
        .toFile(cardPath);
      release.push({
        product: image.product,
        slug: image.slug,
        position: image.position,
        filename: image.filename,
        cardFilename: image.cardFilename,
        source: image.source,
        aiOutput: { width: outputMetadata.width, height: outputMetadata.height, format: outputMetadata.format },
        release: {
          width: full.width,
          height: full.height,
          cardWidth: card.width,
          cardHeight: card.height,
        },
      });
    } catch (error) {
      issues.push({ product: image.product, filename: image.filename, error: error.message });
    }
  }

  const releaseManifest = {
    createdAt: new Date().toISOString(),
    sourceManifest: path.relative(config.rootDir, manifestPath).replaceAll(path.sep, '/'),
    reviewRequired: true,
    replacements: release,
    issues,
  };
  await fs.writeFile(path.join(releaseDir, 'manifest.json'), `${JSON.stringify(releaseManifest, null, 2)}\n`);
  console.log(`Verified ${release.length}/${manifest.images.length} outputs; ${issues.length} issue(s).`);
  console.log(`Review the path-compatible WebP files and dimensions in ${releaseDir}`);
  console.log('No live uploads, SQLite rows, seed snapshot, or private repository sync were changed.');
  if (issues.length) process.exitCode = 1;
}

try {
  if (!['stage', 'verify'].includes(command)) {
    throw new Error(
      'Usage: node scripts/stage-product-image-upscale.mjs <stage|verify> [--db PATH] [--uploads PATH] [--workdir PATH]',
    );
  }
  if (command === 'stage') await stage();
  else await verify();
} catch (error) {
  console.error(`[image upscale workflow] ${error.message}`);
  process.exitCode = 1;
}
