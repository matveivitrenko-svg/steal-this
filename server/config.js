import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const toBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

export function loadConfig(overrides = {}) {
  const rawMaxMb = Number(process.env.MAX_IMAGE_MB || 12);
  const maxImageMb = Number.isFinite(rawMaxMb) ? Math.min(12, Math.max(1, rawMaxMb)) : 12;
  const parsedPort = Number(process.env.PORT || 8787);
  const parsedSessionDays = Number(process.env.SESSION_DAYS || 7);

  const loaded = {
    rootDir,
    port: parsedPort,
    dbPath: path.resolve(rootDir, process.env.DATABASE_PATH || 'data/steal.db'),
    uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || 'data/uploads'),
    distDir: path.join(rootDir, 'dist'),
    seedDir: path.join(rootDir, 'seed-src', 'products'),
    snapshotDir: path.join(rootDir, 'seed-snapshot'),
    seedSource: String(process.env.SEED_SOURCE || 'demo').trim().toLowerCase(),
    adminUsername: (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase(),
    adminPassword: process.env.ADMIN_PASSWORD || '',
    autoSeed: !['0', 'false', 'no', 'off'].includes(String(process.env.AUTO_SEED ?? 'true').toLowerCase()),
    trustProxy: toBool(process.env.TRUST_PROXY, false),
    cookieSecure: process.env.COOKIE_SECURE,
    sessionDays: parsedSessionDays,
    maxImages: 50,
    maxImageMb,
    maxImageBytes: maxImageMb * 1024 * 1024,
    maxUploadBytes: 120 * 1024 * 1024,
    freeShippingThreshold: 0,
    shippingCost: 0,
    nodeEnv: process.env.NODE_ENV || 'development',
    githubDataToken: (process.env.GITHUB_DATA_TOKEN || '').trim(),
    githubDataRepo: (process.env.GITHUB_DATA_REPO || '').trim(),
    githubDataBranch: (process.env.GITHUB_DATA_BRANCH || 'main').trim() || 'main',
    githubDataRemoteUrl: (process.env.GITHUB_DATA_REMOTE_URL || '').trim(),
    githubApiUrl: (process.env.GITHUB_API_URL || 'https://api.github.com').trim(),
    publicUrl: (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
    emailFrom: (process.env.EMAIL_FROM || '').trim(),
    emailReplyTo: (process.env.EMAIL_REPLY_TO || 'stealthissupport@gmail.com').trim(),
    ...overrides,
  };
  const isWithin = (candidate, parent) => {
    const relative = path.relative(parent, candidate);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
  };
  if (loaded.dbPath !== ':memory:' && isWithin(path.resolve(loaded.dbPath), path.resolve(loaded.distDir))) {
    throw new Error('DATABASE_PATH должен находиться вне dist/ (публичной папки статики).');
  }
  if (isWithin(path.resolve(loaded.uploadDir), path.resolve(loaded.distDir))) {
    throw new Error('UPLOAD_DIR должен находиться вне dist/ (публичной папки статики).');
  }
  const minPort = loaded.nodeEnv === 'test' ? 0 : 1;
  if (!Number.isInteger(loaded.port) || loaded.port < minPort || loaded.port > 65535) {
    throw new Error(`PORT должен быть целым числом от ${minPort} до 65535.`);
  }
  if (!Number.isInteger(loaded.sessionDays) || loaded.sessionDays < 1 || loaded.sessionDays > 30) {
    throw new Error('SESSION_DAYS должен быть целым числом от 1 до 30.');
  }
  if (!loaded.adminUsername || loaded.adminUsername.length > 64 || /[\u0000-\u001f\u007f]/.test(loaded.adminUsername)) {
    throw new Error('ADMIN_USERNAME должен содержать от 1 до 64 символов без управляющих символов.');
  }
  if (loaded.nodeEnv === 'production' && String(loaded.cookieSecure).toLowerCase() === 'false') {
    throw new Error('COOKIE_SECURE=false запрещён в production.');
  }
  if (loaded.nodeEnv === 'production' && !loaded.cookieSecure) loaded.cookieSecure = 'true';
  return loaded;
}

export const config = loadConfig();
