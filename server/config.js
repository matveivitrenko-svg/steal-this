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
  const maxImageMb = Number.isFinite(rawMaxMb) && rawMaxMb > 0 ? rawMaxMb : 12;

  return {
    rootDir,
    port: Number(process.env.PORT || 8787),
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
    sessionDays: Number(process.env.SESSION_DAYS || 7),
    maxImages: 12,
    maxImageMb,
    maxImageBytes: maxImageMb * 1024 * 1024,
    freeShippingThreshold: 100,
    shippingCost: 10,
    nodeEnv: process.env.NODE_ENV || 'development',
    githubDataToken: (process.env.GITHUB_DATA_TOKEN || '').trim(),
    githubDataRepo: (process.env.GITHUB_DATA_REPO || '').trim(),
    githubDataBranch: (process.env.GITHUB_DATA_BRANCH || 'main').trim() || 'main',
    githubDataRemoteUrl: (process.env.GITHUB_DATA_REMOTE_URL || '').trim(),
    githubApiUrl: (process.env.GITHUB_API_URL || 'https://api.github.com').trim(),
    ...overrides,
  };
}

export const config = loadConfig();
