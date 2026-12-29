import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './errors.js';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'heif']);
const MAX_INPUT_PIXELS = 60_000_000;

async function processIntoWebp(input, uploadDir) {
  const id = randomUUID();
  const filename = `${id}.webp`;
  const cardFilename = `${id}-card.webp`;
  const fullPath = path.join(uploadDir, filename);
  const cardPath = path.join(uploadDir, cardFilename);

  try {
    const pipeline = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
    const [full, card] = await Promise.all([
      pipeline
        .clone()
        .resize({ width: 1600, height: 2000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 86, effort: 4 })
        .toFile(fullPath),
      pipeline
        .clone()
        .resize({ width: 800, height: 1000, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82, effort: 4 })
        .toFile(cardPath),
    ]);
    return { filename, cardFilename, width: full.width, height: full.height };
  } catch (error) {
    await Promise.allSettled([fs.unlink(fullPath), fs.unlink(cardPath)]);
    throw error;
  }
}

export async function saveUploadedImages(files, uploadDir) {
  await fs.mkdir(uploadDir, { recursive: true });
  const saved = [];

  try {
    for (const file of files) {
      if (!ALLOWED_MIME.has(file.mimetype)) {
        throw new HttpError(
          400,
          `Формат файла «${file.originalname}» не поддерживается. Загрузите JPG, PNG, WebP или AVIF.`,
        );
      }

      let meta;
      try {
        meta = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
      } catch {
        throw new HttpError(400, `Не удалось прочитать изображение «${file.originalname}».`);
      }
      if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
        throw new HttpError(400, `Формат файла «${file.originalname}» не поддерживается.`);
      }
      if (!meta.width || !meta.height || meta.width < 80 || meta.height < 80) {
        throw new HttpError(400, `Изображение «${file.originalname}» слишком маленькое (минимум 80×80 px).`);
      }

      try {
        saved.push(await processIntoWebp(file.buffer, uploadDir));
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(400, `Не удалось обработать изображение «${file.originalname}».`);
      }
    }
    return saved;
  } catch (error) {
    await deleteImageFiles(
      uploadDir,
      saved.map((item) => ({ filename: item.filename, card_filename: item.cardFilename })),
    );
    throw error;
  }
}

export async function saveSeedImage(filePath, uploadDir) {
  await fs.mkdir(uploadDir, { recursive: true });
  return processIntoWebp(filePath, uploadDir);
}

export async function deleteImageFiles(uploadDir, images) {
  const names = images
    .flatMap((image) => [image.filename, image.card_filename])
    .filter(Boolean)
    .map((name) => path.basename(name));
  await Promise.allSettled(names.map((name) => fs.unlink(path.join(uploadDir, name))));
}
