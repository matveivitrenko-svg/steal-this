import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { ensureAdmin } from './auth.js';
import { ensureSeeded } from './seed.js';

const cfg = loadConfig();
const db = openDatabase(cfg.dbPath);

try {
  await ensureAdmin(db, cfg);
  const result = await ensureSeeded(db, cfg, { force: true });
  if (!result.seeded) {
    console.log(
      'База уже содержит товары или была заполнена ранее — сид пропущен. Данные не изменены.',
    );
  }
} catch (error) {
  console.error('Ошибка заполнения базы:', error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
