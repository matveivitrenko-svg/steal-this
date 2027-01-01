import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { hashToken, validatePassword } from './auth.js';

const BCRYPT_ROUNDS = 12;
export const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
export const ACCOUNT_RESET_TTL_MS = 60 * 60 * 1000;

export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function validateAccountInput(raw) {
  const fields = {};
  const email = normalizeEmail(raw?.email);
  const fullName = String(raw?.name ?? '').trim().replace(/\s+/g, ' ');
  const password = typeof raw?.password === 'string' ? raw.password : '';

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fields.email = 'Укажите корректный адрес электронной почты.';
  }
  if (fullName.length < 2 || fullName.length > 100) {
    fields.name = 'Имя должно содержать от 2 до 100 символов.';
  }
  if (!validatePassword(password)) {
    fields.password = 'Пароль должен содержать не менее 12 символов и не более 72 байт.';
  }
  return { email, fullName, password, fields };
}

export async function hashAccountPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyAccountPassword(password, hash) {
  return bcrypt.compare(String(password ?? ''), hash);
}

export function createAccountToken(db, userId, purpose, ttlMs) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();
  db.prepare('DELETE FROM account_tokens WHERE user_id = ? AND purpose = ?').run(userId, purpose);
  db.prepare(
    'INSERT INTO account_tokens (token_hash, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(hashToken(token), userId, purpose, expiresAt, now.toISOString());
  return { token, expiresAt };
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

export function accountActionEmail({ name, url, action }) {
  const safeName = escapeHtml(name || 'покупатель');
  const safeUrl = escapeHtml(url);
  const isVerify = action === 'verify';
  const title = isVerify ? 'Подтвердите email' : 'Сброс пароля';
  const explanation = isVerify
    ? 'Подтвердите адрес электронной почты, чтобы активировать аккаунт STEAL this.'
    : 'Мы получили запрос на сброс пароля аккаунта STEAL this.';
  const button = isVerify ? 'Подтвердить email' : 'Создать новый пароль';
  return {
    subject: `${title} · STEAL this`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:32px;color:#171715"><p style="font-size:12px;letter-spacing:3px;font-weight:bold">STEAL this.</p><h1 style="font-size:28px">${title}</h1><p>Привет, ${safeName}!</p><p>${explanation}</p><p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;padding:14px 20px;background:#171715;color:#fff;text-decoration:none;border-radius:4px">${button}</a></p><p style="font-size:13px;color:#666">Если кнопка не работает, откройте ссылку:<br><a href="${safeUrl}">${safeUrl}</a></p><p style="font-size:12px;color:#888">Если вы не отправляли этот запрос, просто проигнорируйте письмо.</p></div>`,
    text: `Привет, ${name || 'покупатель'}!\n\n${explanation}\n${url}\n\nЕсли вы не отправляли этот запрос, проигнорируйте письмо.`,
  };
}
