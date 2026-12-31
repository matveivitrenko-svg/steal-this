import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/db.js';
import { createDurableSync, restoreDurableData } from '../server/durable.js';

const silentLogger = { log() {}, warn() {}, error() {} };

function makeGitRunner(emptyConfigPath) {
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: emptyConfigPath,
    GIT_TERMINAL_PROMPT: '0',
  };
  return (args, cwd) =>
    execFileSync('git', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
}

function readCategories(dbPath) {
  const cloneDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return cloneDb
      .prepare('SELECT name FROM categories ORDER BY id')
      .all()
      .map((row) => row.name);
  } finally {
    cloneDb.close();
  }
}

test('durable sync commits the database and uploads to a git remote and skips unchanged data', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) {
    t.skip('git is not installed');
    return;
  }

  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'steal-durable-'));
  const emptyConfigPath = path.join(tmp, 'empty.gitconfig');
  await fsp.writeFile(emptyConfigPath, '');
  const git = makeGitRunner(emptyConfigPath);
  const bare = path.join(tmp, 'remote.git');
  const seed = path.join(tmp, 'seed');
  const dataDir = path.join(tmp, 'data');
  const uploadDir = path.join(dataDir, 'uploads');
  await fsp.mkdir(uploadDir, { recursive: true });

  let db;
  let durable;
  try {
    git(['init', '--bare', '--initial-branch=main', bare], tmp);
    git(['init', '--initial-branch=main', seed], tmp);
    await fsp.writeFile(path.join(seed, 'README.md'), '# data\n');
    git(['add', 'README.md'], seed);
    git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'init'], seed);
    git(['remote', 'add', 'origin', bare], seed);
    git(['push', '-q', 'origin', 'HEAD:refs/heads/main'], seed);

    const cfg = {
      dbPath: path.join(dataDir, 'steal.db'),
      uploadDir,
      githubDataToken: 'test-token',
      githubDataRepo: 'local/test-data',
      githubDataBranch: 'main',
      githubDataRemoteUrl: bare,
    };
    db = openDatabase(cfg.dbPath);
    const now = new Date().toISOString();
    db.prepare('UPDATE categories SET created_at = ? WHERE name = ?').run(now, 'Обувь');
    await fsp.writeFile(path.join(uploadDir, 'photo.webp'), Buffer.from('webp-bytes-1'));

    durable = createDurableSync({ cfg, db, logger: silentLogger });
    durable.notify();
    await durable.flush();
    assert.equal(durable.status().lastError, null);
    const firstCommit = durable.status().lastCommit;
    assert.match(firstCommit, /^[0-9a-f]{40}$/);

    const verify = path.join(tmp, 'verify');
    git(['clone', '-q', bare, verify], tmp);
    assert.equal(fs.existsSync(path.join(verify, 'README.md')), false);
    assert.equal(fs.existsSync(path.join(verify, 'steal.db')), true);
    assert.equal(fs.readFileSync(path.join(verify, 'uploads', 'photo.webp'), 'utf8'), 'webp-bytes-1');
    assert.deepEqual(readCategories(path.join(verify, 'steal.db')), [
      'Обувь',
      'Одежда',
      'Аксессуары',
      'Головные уборы',
      'Верхняя одежда',
      'Нижняя одежда',
      'Носки',
      'Сумки',
    ]);

    durable.notify();
    await durable.flush();
    assert.equal(durable.status().lastCommit, firstCommit, 'unchanged data must not create a commit');

    db.prepare('UPDATE categories SET name = ? WHERE name = ?').run('Изменённая обувь', 'Обувь');
    await fsp.writeFile(path.join(uploadDir, 'photo-2.webp'), Buffer.from('webp-bytes-2'));
    durable.notify();
    await durable.flush();
    assert.equal(durable.status().lastError, null);
    assert.notEqual(durable.status().lastCommit, firstCommit);

    const verify2 = path.join(tmp, 'verify-2');
    git(['clone', '-q', bare, verify2], tmp);
    assert.equal(fs.readFileSync(path.join(verify2, 'uploads', 'photo-2.webp'), 'utf8'), 'webp-bytes-2');
    assert.deepEqual(readCategories(path.join(verify2, 'steal.db')), [
      'Изменённая обувь',
      'Одежда',
      'Аксессуары',
      'Головные уборы',
      'Верхняя одежда',
      'Нижняя одежда',
      'Носки',
      'Сумки',
    ]);
  } finally {
    durable?.stop();
    db?.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('durable sync is disabled when GitHub data storage is not configured', () => {
  const sync = createDurableSync({ cfg: { dbPath: ':memory:', uploadDir: '' }, db: null });
  assert.equal(sync.enabled, false);
  assert.deepEqual(sync.status(), { enabled: false });
  assert.doesNotThrow(() => sync.notify());
  sync.stop();
});

test('GitHub 401 stops startup restoration without retrying bad credentials', async () => {
  let requests = 0;
  const server = createServer((_req, res) => {
    requests += 1;
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ message: 'Bad credentials' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    await assert.rejects(
      restoreDurableData({
        githubDataToken: 'invalid-test-token',
        githubDataRepo: 'owner/private-data',
        githubDataBranch: 'main',
        githubApiUrl: `http://127.0.0.1:${address.port}`,
      }, { logger: silentLogger }),
      /HTTP 401/,
    );
    assert.equal(requests, 1, 'non-retryable authorization errors are surfaced immediately');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
