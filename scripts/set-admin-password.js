import bcrypt from 'bcryptjs';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { ensureAdmin, destroyAllSessions, validatePassword } from '../server/auth.js';

const password = process.argv[2] || process.env.ADMIN_PASSWORD || '';
if (!validatePassword(password)) {
  console.error('Использование: npm run admin:password -- "новый пароль (минимум 12 символов)" [логин]');
  process.exit(1);
}

const cfg = loadConfig();
const username = (process.argv[3] || cfg.adminUsername || 'admin').trim().toLowerCase();
const db = openDatabase(cfg.dbPath);

try {
  await ensureAdmin(db, cfg);
  const existing = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
  const hash = await bcrypt.hash(password, 12);

  if (existing) {
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, existing.id);
    destroyAllSessions(db, existing.id);
    console.log(`Пароль администратора «${username}» обновлён. Все активные сессии завершены.`);
  } else {
    db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run(
      username,
      hash,
      new Date().toISOString(),
    );
    console.log(`Создан новый администратор «${username}».`);
  }
} finally {
  db.close();
}
