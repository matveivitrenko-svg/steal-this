import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'steal_session';
const BCRYPT_ROUNDS = 12;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('base64url'), BCRYPT_ROUNDS);

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function ensureAdmin(db, cfg) {
  const count = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  if (count > 0) return;

  const username = (cfg.adminUsername || 'admin').trim().toLowerCase();
  const password = cfg.adminPassword;
  if (!validatePassword(password)) {
    throw new Error('Перед первым запуском задайте ADMIN_PASSWORD длиной не менее 12 символов (максимум 72 байта).');
  }
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  db.prepare('INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)').run(
    username,
    hash,
    new Date().toISOString(),
  );

  console.log(`[STEAL this.] Администратор «${username}» создан; пароль сохранён только как bcrypt-хэш.`);
}

export function validatePassword(password) {
  if (typeof password !== 'string') return false;
  const bytes = Buffer.byteLength(password, 'utf8');
  return password.length >= PASSWORD_MIN_LENGTH && bytes <= PASSWORD_MAX_BYTES;
}

export async function verifyCredentials(db, username, password) {
  const login = String(username ?? '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM admins WHERE username = ?').get(login);
  const valid = await bcrypt.compare(String(password ?? ''), row?.password_hash ?? DUMMY_PASSWORD_HASH);
  return row && valid ? row : null;
}

export function createPasswordResetToken(db, adminId) {
  const admin = db.prepare('SELECT id FROM admins WHERE id = ?').get(adminId);
  if (!admin) throw new Error('Администратор не найден.');

  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MS).toISOString();
  db.prepare('DELETE FROM password_reset_tokens WHERE admin_id = ?').run(adminId);
  db.prepare(
    'INSERT INTO password_reset_tokens (token_hash, admin_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(hashToken(token), adminId, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export async function consumePasswordResetToken(db, token, password) {
  if (typeof token !== 'string' || token.length < 32 || !validatePassword(password)) return false;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const tokenHash = hashToken(token);
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare('SELECT admin_id FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?')
      .get(tokenHash, now);
    if (!row) {
      db.prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ?').run(now);
      db.exec('COMMIT');
      return false;
    }
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(passwordHash, row.admin_id);
    db.prepare('DELETE FROM password_reset_tokens WHERE admin_id = ?').run(row.admin_id);
    db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(row.admin_id);
    db.exec('COMMIT');
    return true;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw error;
  }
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

export function createUserSession(db, userId, cfg) {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + cfg.sessionDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, admin_id, user_id, expires_at, created_at) VALUES (?, NULL, ?, ?, ?)',
  ).run(hashToken(token), userId, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export function getSessionAdmin(db, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, a.id AS admin_id, a.username
       FROM sessions s JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ? AND s.admin_id IS NOT NULL AND s.user_id IS NULL`,
    )
    .get(tokenHash);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { adminId: row.admin_id, username: row.username, expiresAt: row.expires_at };
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.email, u.full_name, u.phone, u.email_verified_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.user_id IS NOT NULL AND s.admin_id IS NULL AND u.disabled_at IS NULL`,
    )
    .get(tokenHash);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.full_name,
    phone: row.phone,
    emailVerified: Boolean(row.email_verified_at),
    expiresAt: row.expires_at,
  };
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

export function requireAccount(db) {
  return (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-Requested-With') !== 'XMLHttpRequest') {
      return res.status(403).json({ error: 'Запрос отклонён: отсутствует обязательный заголовок.' });
    }
    const user = getSessionUser(db, req.cookies?.[SESSION_COOKIE]);
    if (!user) return res.status(401).json({ error: 'Войдите в аккаунт.' });
    req.account = user;
    next();
  };
}
