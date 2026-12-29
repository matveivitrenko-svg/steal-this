import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as tar from 'tar';

const execFileAsync = promisify(execFile);

const DB_FILE = 'steal.db';
const API_VERSION = '2022-11-28';
const FETCH_TIMEOUT_MS = 60_000;
const GIT_TIMEOUT_MS = 90_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Durable storage for hosts with an ephemeral filesystem (e.g. Render free web services).
 *
 * When GITHUB_DATA_TOKEN and GITHUB_DATA_REPO are set:
 *  - on startup the latest snapshot (SQLite DB + uploads) is restored from a private GitHub repo;
 *  - after every successful API mutation the snapshot is committed and pushed back to that repo.
 *
 * The private repo holds only `steal.db` and `uploads/*`, so store data (including customer
 * orders) never lands in the public storefront repository. Requires the `git` binary.
 */

export function durableSettings(cfg) {
  const token = String(cfg.githubDataToken ?? '').trim();
  const repo = String(cfg.githubDataRepo ?? '').trim();
  const branch = String(cfg.githubDataBranch ?? 'main').trim() || 'main';
  if (!token || !repo) {
    return { enabled: false, token: '', repo: '', branch };
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    const error = new Error('GITHUB_DATA_REPO должен быть в формате «владелец/репозиторий».');
    error.nonRetryable = true;
    throw error;
  }
  return { enabled: true, token, repo, branch };
}

function listFilesSync(root) {
  const result = [];
  if (!fs.existsSync(root)) return result;
  const stack = [''];
  while (stack.length > 0) {
    const relDir = stack.pop();
    const dir = relDir ? path.join(root, relDir) : root;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        stack.push(rel);
      } else if (entry.isFile()) {
        result.push(rel);
      }
    }
  }
  return result.sort();
}

function encodeRepo(repo) {
  return repo
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function encodeBranch(branch) {
  return branch
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function createGitHubClient(cfg, settings) {
  const apiUrl = String(cfg.githubApiUrl || 'https://api.github.com').replace(/\/+$/, '');
  const repoPath = encodeRepo(settings.repo);

  async function request(method, route, { allow404 = false, allow409 = false, raw = false } = {}) {
    let response;
    try {
      response = await fetch(`${apiUrl}${route}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${settings.token}`,
          'User-Agent': 'steal-this-store',
          'X-GitHub-Api-Version': API_VERSION,
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (error) {
      const wrapped = new Error(`GitHub API недоступен: ${error?.message || error}`);
      wrapped.retryable = true;
      throw wrapped;
    }

    if ((allow404 && response.status === 404) || (allow409 && response.status === 409)) {
      await response.arrayBuffer().catch(() => {});
      return null;
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let detail = text;
      try {
        const parsed = JSON.parse(text);
        detail = parsed?.message || text;
      } catch {
        // plain text response
      }
      const error = new Error(
        `GitHub API ${method} ${route}: HTTP ${response.status}${detail ? ` — ${String(detail).slice(0, 240)}` : ''}`,
      );
      error.status = response.status;
      error.retryable = response.status >= 500 || response.status === 429;
      if (response.status === 401) error.retryable = false;
      if (response.status === 403 && /rate limit/i.test(String(detail))) {
        error.retryable = true;
      } else if (response.status === 403) {
        error.retryable = false;
      }
      throw error;
    }
    if (raw) return response;
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  return { request, repoPath };
}

async function withRetries(label, attempts, logger, fn) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (error?.nonRetryable || error?.retryable === false || attempt === attempts) break;
      const delay = Math.min(1000 * 2 ** (attempt - 1), 8000);
      logger.warn?.(
        `[STEAL this.] ${label}: попытка ${attempt}/${attempts} не удалась (${error.message}). Повтор через ${Math.round(delay / 1000)} с…`,
      );
      await sleep(delay);
    }
  }
  throw lastError;
}

async function readBranchHead(client, settings) {
  const ref = await client.request(
    'GET',
    `/repos/${client.repoPath}/git/ref/heads/${encodeBranch(settings.branch)}`,
    // Empty GitHub repositories answer 409 ("Git Repository is empty") on the refs endpoint.
    { allow404: true, allow409: true },
  );
  return ref?.object?.sha || null;
}

/**
 * Restores DB + uploads from GitHub before the database is opened.
 * If cloud storage is not configured, or the data repository is still empty, does nothing.
 */
export async function restoreDurableData(cfg, { logger = console } = {}) {
  const settings = durableSettings(cfg);
  if (!settings.enabled) return { enabled: false, restored: false };

  const client = createGitHubClient(cfg, settings);

  await withRetries('Проверка доступа к репозиторию данных', 3, logger, async () => {
    const repoInfo = await client.request('GET', `/repos/${client.repoPath}`, { allow404: true });
    if (!repoInfo) {
      const error = new Error(
        `Репозиторий данных «${settings.repo}» не найден или токен не имеет к нему доступа.`,
      );
      error.nonRetryable = true;
      throw error;
    }
    return repoInfo;
  });

  const headSha = await withRetries('Чтение ветки данных', 3, logger, () =>
    readBranchHead(client, settings),
  );
  if (!headSha) {
    logger.log(
      `[STEAL this.] Облачное хранилище ${settings.repo}@${settings.branch} пустое — создаю первичную копию после запуска.`,
    );
    return { enabled: true, restored: false, empty: true };
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'steal-restore-'));
  try {
    const extractDir = path.join(tmpRoot, 'files');
    const archivePath = path.join(tmpRoot, 'data.tar.gz');
    await fsp.mkdir(extractDir, { recursive: true });

    await withRetries('Загрузка резервной копии из GitHub', 5, logger, async () => {
      await fsp.rm(extractDir, { recursive: true, force: true });
      await fsp.mkdir(extractDir, { recursive: true });
      const response = await client.request(
        'GET',
        `/repos/${client.repoPath}/tarball/${encodeURIComponent(headSha)}`,
        { raw: true },
      );
      const archiveBuffer = Buffer.from(await response.arrayBuffer());
      await fsp.writeFile(archivePath, archiveBuffer);
      try {
        await tar.x({
          file: archivePath,
          cwd: extractDir,
          strip: 1,
          strict: true,
          preservePaths: false,
        });
      } catch (error) {
        error.message = `Не удалось распаковать архив данных: ${error.message}`;
        error.nonRetryable = false;
        throw error;
      }
    });

    const extractedDb = path.join(extractDir, DB_FILE);
    if (!fs.existsSync(extractedDb)) {
      // A freshly initialized repository may contain only a README (no data yet).
      logger.log(
        `[STEAL this.] В облачном хранилище ${settings.repo}@${settings.branch} ещё нет данных — создаю первичную копию после запуска.`,
      );
      return { enabled: true, restored: false, empty: true };
    }

    const header = Buffer.alloc(16);
    const handle = await fsp.open(extractedDb, 'r');
    try {
      await handle.read(header, 0, 16, 0);
    } finally {
      await handle.close();
    }
    if (!header.equals(Buffer.from('SQLite format 3\0', 'utf8'))) {
      const error = new Error('Файл базы данных в облачном архиве повреждён.');
      error.nonRetryable = true;
      throw error;
    }

    const extractedUploads = path.join(extractDir, 'uploads');
    const uploadFiles = fs.existsSync(extractedUploads) ? listFilesSync(extractedUploads) : [];

    await fsp.mkdir(path.dirname(cfg.dbPath), { recursive: true });
    await fsp.rm(`${cfg.dbPath}-wal`, { force: true });
    await fsp.rm(`${cfg.dbPath}-shm`, { force: true });
    await fsp.copyFile(extractedDb, cfg.dbPath);

    await fsp.mkdir(cfg.uploadDir, { recursive: true });
    for (const entry of await fsp.readdir(cfg.uploadDir)) {
      await fsp.rm(path.join(cfg.uploadDir, entry), { recursive: true, force: true });
    }
    if (fs.existsSync(extractedUploads)) {
      for (const entry of await fsp.readdir(extractedUploads)) {
        await fsp.cp(path.join(extractedUploads, entry), path.join(cfg.uploadDir, entry), {
          recursive: true,
        });
      }
    }

    logger.log(
      `[STEAL this.] Данные восстановлены из GitHub ${settings.repo}@${settings.branch}: база и ${uploadFiles.length} фото (коммит ${headSha.slice(0, 7)}).`,
    );
    return {
      enabled: true,
      restored: true,
      commit: headSha,
      uploadFiles: uploadFiles.length,
    };
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}

function gitEnv(settings) {
  const basic = Buffer.from(`x-access-token:${settings.token}`, 'utf8').toString('base64');
  return {
    ...process.env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
    GIT_TERMINAL_PROMPT: '0',
  };
}

async function runGit(args, { cwd, settings, allowFailure = false, timeout = GIT_TIMEOUT_MS }) {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      env: gitEnv(settings),
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout, stderr };
  } catch (error) {
    const stdout = String(error?.stdout ?? '');
    const stderr = String(error?.stderr ?? '');
    if (allowFailure) return { ok: false, stdout, stderr, message: error?.message || String(error) };
    const detail = String(stderr || stdout || error?.message || error)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    const wrapped = new Error(`git ${args[0]} не выполнен: ${detail}`);
    wrapped.retryable = true;
    throw wrapped;
  }
}

/**
 * Creates the background synchronizer. Every successful mutation calls notify();
 * writes are coalesced, snapshotted with VACUUM INTO and pushed as a single git commit.
 */
export function createDurableSync({ cfg, db, logger = console }) {
  const settings = durableSettings(cfg);
  if (!settings.enabled) {
    return {
      enabled: false,
      notify() {},
      async flush() {},
      stop() {},
      status: () => ({ enabled: false }),
    };
  }

  const remoteUrl = String(cfg.githubDataRemoteUrl || `https://github.com/${settings.repo}.git`).trim();
  let running = null;
  let pending = false;
  let stopped = false;
  let retryTimer = null;
  let retryDelay = 2000;
  let lastSyncedAt = null;
  let lastCommit = null;
  let lastError = null;
  let firstSync = true;

  const status = () => ({
    enabled: true,
    repo: settings.repo,
    branch: settings.branch,
    pending,
    syncing: Boolean(running),
    lastSyncedAt,
    lastCommit,
    lastError,
  });

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, 30000);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!stopped) {
        pending = true;
        void run();
      }
    }, delay);
    retryTimer.unref?.();
  }

  async function syncOnce() {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'steal-sync-'));
    try {
      const workDir = path.join(tmpRoot, 'repo');
      const clone = await runGit(
        [
          '-c',
          'core.autocrlf=false',
          'clone',
          '--depth',
          '1',
          '--branch',
          settings.branch,
          '--single-branch',
          remoteUrl,
          workDir,
        ],
        { cwd: tmpRoot, settings, allowFailure: true },
      );

      if (!clone.ok) {
        // Empty repository or the data branch does not exist yet: start a fresh local history.
        await fsp.rm(workDir, { recursive: true, force: true });
        await fsp.mkdir(workDir, { recursive: true });
        await runGit(['init', '-q', '-b', settings.branch], { cwd: workDir, settings });
        await runGit(['remote', 'add', 'origin', remoteUrl], { cwd: workDir, settings });
      }

      // Replace the worktree with the current local state (the README, if any, is removed too).
      for (const entry of await fsp.readdir(workDir)) {
        if (entry === '.git') continue;
        await fsp.rm(path.join(workDir, entry), { recursive: true, force: true });
      }

      db.exec(`VACUUM INTO '${path.join(workDir, DB_FILE).replace(/'/g, "''")}'`);
      await fsp.mkdir(path.join(workDir, 'uploads'), { recursive: true });
      if (fs.existsSync(cfg.uploadDir)) {
        await fsp.cp(cfg.uploadDir, path.join(workDir, 'uploads'), { recursive: true });
      }
      const files = 1 + listFilesSync(path.join(workDir, 'uploads')).length;

      await runGit(['-c', 'core.autocrlf=false', 'add', '-A'], { cwd: workDir, settings });
      const statusResult = await runGit(['status', '--porcelain'], { cwd: workDir, settings });
      if (!statusResult.stdout.trim()) {
        const head = await runGit(['rev-parse', 'HEAD'], { cwd: workDir, settings });
        return { changed: false, commit: head.stdout.trim(), files };
      }

      const commitMessage = `Sync STEAL this. data (${new Date().toISOString()})`;
      await runGit(
        [
          '-c',
          'user.name=STEAL this. store',
          '-c',
          'user.email=store@steal-this.local',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '-q',
          '-m',
          commitMessage,
        ],
        { cwd: workDir, settings },
      );

      const push = await runGit(
        ['push', '-q', 'origin', `HEAD:refs/heads/${settings.branch}`],
        { cwd: workDir, settings, allowFailure: true },
      );
      if (!push.ok) {
        const detail = String(push.stderr || push.stdout || push.message || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300);
        const error = new Error(`git push не выполнен: ${detail}`);
        error.retryable = true;
        throw error;
      }

      const head = await runGit(['rev-parse', 'HEAD'], { cwd: workDir, settings });
      return { changed: true, commit: head.stdout.trim(), files };
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  function run() {
    if (stopped) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      try {
        while (pending && !stopped) {
          pending = false;
          try {
            const result = await syncOnce();
            retryDelay = 2000;
            lastError = null;
            lastSyncedAt = new Date().toISOString();
            lastCommit = result.commit;
            if (result.changed) {
              logger.log(
                `[STEAL this.] Данные сохранены в облачное хранилище ${settings.repo}@${settings.branch} (коммит ${result.commit.slice(0, 7)}, файлов: ${result.files}).`,
              );
            } else if (firstSync) {
              logger.log(
                `[STEAL this.] Облачное хранилище актуально (${settings.repo}@${settings.branch}, коммит ${result.commit.slice(0, 7)}).`,
              );
            }
            firstSync = false;
          } catch (error) {
            lastError = error?.message || String(error);
            pending = true;
            logger.error(
              `[STEAL this.] Не удалось сохранить данные в облачное хранилище: ${lastError}`,
            );
            scheduleRetry();
            break;
          }
        }
      } finally {
        running = null;
        if (pending && !stopped && !retryTimer) {
          void run();
        }
      }
    })();
    return running;
  }

  function notify() {
    if (stopped) return;
    pending = true;
    if (retryTimer) return;
    if (!running) void run();
  }

  async function flush() {
    if (stopped) return;
    if (running) await running;
    if (pending && retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (pending && !stopped) {
      await run();
    } else if (running) {
      await running;
    }
  }

  function stop() {
    stopped = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  return { enabled: true, notify, flush, stop, status };
}
