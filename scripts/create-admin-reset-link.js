import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { createPasswordResetToken } from '../server/auth.js';

const cfg = loadConfig();
const username = (process.argv[2] || cfg.adminUsername || 'admin').trim().toLowerCase();
const db = openDatabase(cfg.dbPath);

try {
  const admin = db.prepare('SELECT id FROM admins WHERE username = ?').get(username);
  if (!admin) {
    throw new Error(`Администратор «${username}» не найден.`);
  }
  const baseUrl = cfg.publicUrl || `http://localhost:${cfg.port}`;
  if (cfg.nodeEnv === 'production' && !baseUrl.startsWith('https://')) {
    throw new Error('Для production задайте PUBLIC_URL с HTTPS-публичным адресом приложения.');
  }
  const { token, expiresAt } = createPasswordResetToken(db, admin.id);
  console.log(
    `Одноразовая ссылка (действует до ${expiresAt}; передайте её владельцу по защищённому каналу):\n` +
      `${baseUrl}/admin/reset-password#token=${token}`,
  );
} finally {
  db.close();
}
