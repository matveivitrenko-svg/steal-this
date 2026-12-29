import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'steal_session';
const BCRYPT_ROUNDS = 12;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function ensureAdmin(db, cfg) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  if (count > 0) return;

  const username = (cfg.adminUsername || 'admin').trim().toLowerCase();
  let password = cfg.adminPassword;
  let generated = false;
  if (!password) {
    password = randomBytes(12).toString('base64url');
    generated = true;
  }
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run(
    username,
    hash,
    new Date().toISOString(),
  );

  if (generated) {
    console.log(
      `\n[STEAL this.] Создан администратор «${username}». Одноразовый пароль: ${password}\n` +
        'Смените его командой: npm run admin:password -- "новый надёжный пароль"\n',
    );
  } else {
    console.log(`[STEAL this.] Администратор «${username}» создан из переменных окружения.`);
  }
}

export function verifyCredentials(db, username, password) {
  const login = String(username ?? '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM admins WHERE username = ?').get(login);
  if (!row) return null;
  return bcrypt.compareSync(String(password ?? ''), row.password_hash) ? row : null;
}

export function createSession(db, adminId, cfg) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + cfg.sessionDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(hashToken(token), adminId, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export function getSessionAdmin(db, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, a.id AS admin_id, a.username
       FROM sessions s JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { adminId: row.admin_id, username: row.username, expiresAt: row.expires_at };
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function destroyAllSessions(db, adminId) {
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId);
}

export function sessionCookieOptions(req, cfg, maxAgeMs) {
  let secure = Boolean(req.secure);
  if (cfg.cookieSecure === 'true') secure = true;
  if (cfg.cookieSecure === 'false') secure = false;
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function clearSessionCookie(res, req, cfg) {
  const { maxAge, ...options } = sessionCookieOptions(req, cfg, 0);
  res.clearCookie(SESSION_COOKIE, options);
}

export function requireAdmin(db, cfg) {
  return (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (req.get('X-Requested-With') !== 'XMLHttpRequest') {
        return res.status(403).json({ error: 'Запрос отклонён: отсутствует обязательный заголовок.' });
      }
    }
    const admin = getSessionAdmin(db, req.cookies?.[SESSION_COOKIE]);
    if (!admin) {
      return res.status(401).json({ error: 'Требуется авторизация администратора.' });
    }
    req.admin = admin;
    next();
  };
}
