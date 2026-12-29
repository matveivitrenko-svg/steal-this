import { config } from './config.js';
import { openDatabase } from './db.js';
import { ensureAdmin } from './auth.js';
import { ensureSeeded } from './seed.js';
import { createApp } from './app.js';

const db = openDatabase(config.dbPath);

await ensureAdmin(db, config);
if (config.autoSeed) {
  try {
    await ensureSeeded(db, config);
  } catch (error) {
    console.error('[STEAL this.] Не удалось автоматически заполнить витрину демо-данными:', error.message);
  }
}

const app = createApp({ db, config });
const server = app.listen(config.port, () => {
  console.log(`\n  STEAL this. — сервер запущен`);
  console.log(`  Сайт:  http://localhost:${config.port}`);
  console.log(`  Админка: http://localhost:${config.port}/admin`);
  console.log(`  База данных: ${config.dbPath}\n`);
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
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`\nПолучен ${signal}, останавливаем сервер…`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 4000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
