import { config } from './config.js';
import { openDatabase } from './db.js';
import { ensureAdmin } from './auth.js';
import { ensureSeeded } from './seed.js';
import { createApp } from './app.js';
import { createDurableSync, restoreDurableData } from './durable.js';

try {
  await restoreDurableData(config);
} catch (error) {
  console.error(
    '[STEAL this.] Не удалось восстановить данные из облачного хранилища:',
    error.message,
  );
  console.error(
    '[STEAL this.] Сервер остановлен, чтобы не перезаписать резервную копию пустой базой. Проверьте GITHUB_DATA_TOKEN, GITHUB_DATA_REPO и GITHUB_DATA_BRANCH.',
  );
  process.exit(1);
}

const db = openDatabase(config.dbPath);

await ensureAdmin(db, config);
if (config.autoSeed) {
  try {
    await ensureSeeded(db, config);
  } catch (error) {
    console.error('[STEAL this.] Не удалось автоматически заполнить витрину демо-данными:', error.message);
  }
}

const durable = createDurableSync({ cfg: config, db });
if (durable.enabled) {
  // Persist the initial snapshot (or check that restored data is already in sync)
  // before accepting traffic.
  durable.notify();
  await durable.flush();
}

const app = createApp({
  db,
  config,
  onDataChanged: () => durable.notify(),
  getPersistenceStatus: () => durable.status(),
});
const server = app.listen(config.port, () => {
  console.log(`\n  STEAL this. — сервер запущен`);
  console.log(`  Сайт:  http://localhost:${config.port}`);
  console.log(`  Админка: http://localhost:${config.port}/admin`);
  console.log(`  База данных: ${config.dbPath}`);
  if (durable.enabled) {
    const info = durable.status();
    console.log(`  Облачное хранилище: ${info.repo}@${info.branch}`);
  }
  console.log('');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Порт ${config.port} уже занят. Укажите другой порт в переменной PORT (файл .env).`);
  } else {
    console.error('Ошибка сервера:', error);
  }
  process.exit(1);
});

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\nПолучен ${signal}, останавливаем сервер…`);
  const forceExit = setTimeout(() => process.exit(0), 15000);
  forceExit.unref();

  await new Promise((resolve) => {
    server.close(() => resolve());
    setTimeout(resolve, 2000).unref();
  });
  try {
    await durable.flush();
  } catch (error) {
    console.error('[STEAL this.] Не удалось завершить синхронизацию:', error.message);
  }
  durable.stop();
  try {
    db.close();
  } catch {
    // ignore
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
