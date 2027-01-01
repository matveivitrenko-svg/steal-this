import { randomBytes, createHash } from 'node:crypto';
import { HttpError } from './errors.js';

const TIER_LABELS = {
  starter: 'STARTER',
  silver: 'SILVER',
  gold: 'GOLD',
};

const nowIso = () => new Date().toISOString();
const monthKey = (value) => String(value ?? '').slice(0, 7);
const hash = (value) => createHash('sha256').update(value).digest('hex');

export function getPartnerSettings(db) {
  const row = db.prepare('SELECT * FROM partner_settings WHERE id = 1').get();
  return {
    discountPercent: row.discount_percent,
    tiers: {
      starter: { min: row.starter_min, max: row.starter_max, percent: row.starter_percent },
      silver: { min: row.silver_min, max: row.silver_max, percent: row.silver_percent },
      gold: { min: row.gold_min, max: null, percent: row.gold_percent },
    },
    commissionHoldDays: row.commission_hold_days,
    minPayoutAmount: row.min_payout_amount,
    updatedAt: row.updated_at,
  };
}

export function validatePartnerSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const fields = {};
  const number = (key, fallback, min, max, integer = false) => {
    const value = Number(source[key] ?? fallback);
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
      fields[key] = `Введите число от ${min} до ${max}${integer ? ' без дробной части' : ''}.`;
    }
    return value;
  };
  const value = {
    discountPercent: number('discountPercent', 5, 0, 100),
    starterMin: number('starterMin', 1, 1, 1_000_000, true),
    starterMax: number('starterMax', 4, 1, 1_000_000, true),
    starterPercent: number('starterPercent', 5, 0, 100),
    silverMin: number('silverMin', 5, 1, 1_000_000, true),
    silverMax: number('silverMax', 9, 1, 1_000_000, true),
    silverPercent: number('silverPercent', 7, 0, 100),
    goldMin: number('goldMin', 10, 1, 1_000_000, true),
    goldPercent: number('goldPercent', 8, 0, 100),
    commissionHoldDays: number('commissionHoldDays', 30, 0, 365, true),
    minPayoutAmount: number('minPayoutAmount', 1, 1, 10_000_000, true),
  };
  if (value.starterMax < value.starterMin) fields.starterMax = 'Верхняя граница STARTER не может быть меньше нижней.';
  if (value.silverMin <= value.starterMax) fields.silverMin = 'SILVER должен начинаться после STARTER.';
  if (value.silverMax < value.silverMin) fields.silverMax = 'Верхняя граница SILVER не может быть меньше нижней.';
  if (value.goldMin <= value.silverMax) fields.goldMin = 'GOLD должен начинаться после SILVER.';
  return { value, fields };
}

export function persistPartnerSettings(db, value) {
  db.prepare(
    `UPDATE partner_settings SET
      discount_percent = ?, starter_min = ?, starter_max = ?, starter_percent = ?,
      silver_min = ?, silver_max = ?, silver_percent = ?, gold_min = ?, gold_percent = ?,
      commission_hold_days = ?, min_payout_amount = ?, updated_at = ?
     WHERE id = 1`,
  ).run(
    value.discountPercent,
    value.starterMin,
    value.starterMax,
    value.starterPercent,
    value.silverMin,
    value.silverMax,
    value.silverPercent,
    value.goldMin,
    value.goldPercent,
    value.commissionHoldDays,
    value.minPayoutAmount,
    nowIso(),
  );
  return getPartnerSettings(db);
}

function tierForCount(settings, count) {
  const tiers = settings.tiers;
  if (count >= tiers.gold.min) return { code: 'gold', name: TIER_LABELS.gold, percent: tiers.gold.percent };
  if (count >= tiers.silver.min) return { code: 'silver', name: TIER_LABELS.silver, percent: tiers.silver.percent };
  if (count >= tiers.starter.min) return { code: 'starter', name: TIER_LABELS.starter, percent: tiers.starter.percent };
  return { code: 'starter', name: TIER_LABELS.starter, percent: tiers.starter.percent };
}

export function countConfirmedOrdersThisMonth(db, profileId, at = nowIso()) {
  const month = monthKey(at);
  return db.prepare(
    `SELECT COUNT(*) AS count FROM orders
     WHERE partner_profile_id = ? AND confirmed_at IS NOT NULL
       AND substr(confirmed_at, 1, 7) = ?
       AND status IN ('confirmed', 'shipped', 'done')`,
  ).get(profileId, month).count;
}

export function currentPartnerTier(db, profileId, at = nowIso()) {
  return tierForCount(getPartnerSettings(db), countConfirmedOrdersThisMonth(db, profileId, at));
}

function uniqueCode(db, column, prefix) {
  const find = db.prepare(`SELECT 1 FROM partner_profiles WHERE ${column} = ?`);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `${prefix}${randomBytes(5).toString('hex').toUpperCase()}`;
    if (!find.get(code)) return code;
  }
  throw new HttpError(503, 'Не удалось создать уникальный код. Попробуйте ещё раз.');
}

export function activatePartner(db, userId) {
  const existing = db.prepare('SELECT * FROM partner_profiles WHERE user_id = ?').get(userId);
  if (existing) return existing;
  const user = db.prepare('SELECT id, email, email_verified_at, disabled_at FROM users WHERE id = ?').get(userId);
  if (!user || user.disabled_at) throw new HttpError(403, 'Аккаунт недоступен.');
  if (!user.email_verified_at) throw new HttpError(403, 'Сначала подтвердите электронную почту.');

  db.exec('BEGIN IMMEDIATE');
  try {
    const profile = db.prepare(
      `INSERT INTO partner_profiles (user_id, partner_code, promo_code, status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
    );
    const now = nowIso();
    let created;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const info = profile.run(
          userId,
          uniqueCode(db, 'partner_code', 'STP-'),
          uniqueCode(db, 'promo_code', 'STEAL'),
          now,
          now,
        );
        created = db.prepare('SELECT * FROM partner_profiles WHERE id = ?').get(Number(info.lastInsertRowid));
        break;
      } catch (error) {
        if (!String(error.message).includes('UNIQUE')) throw error;
      }
    }
    if (!created) throw new HttpError(503, 'Не удалось активировать партнёрский статус. Попробуйте ещё раз.');
    db.exec('COMMIT');
    return created;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

export function partnerReferralToken(req, db, cookieName) {
  const token = req.cookies?.[cookieName];
  if (!token) return null;
  const now = nowIso();
  const row = db.prepare(
    `SELECT v.partner_profile_id AS profileId, p.user_id AS userId, p.status
     FROM partner_referral_visits v
     JOIN partner_profiles p ON p.id = v.partner_profile_id
     WHERE v.token_hash = ? AND v.expires_at > ?`,
  ).get(hash(token), now);
  return row?.status === 'active' ? row : null;
}

export function createReferralVisit(db, profileId, ttlDays = 30) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + ttlDays * 86400_000);
  db.prepare('DELETE FROM partner_referral_visits WHERE expires_at <= ?').run(now.toISOString());
  db.prepare(
    'INSERT INTO partner_referral_visits (token_hash, partner_profile_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).run(hash(token), profileId, now.toISOString(), expires.toISOString());
  db.prepare('INSERT INTO partner_clicks (partner_profile_id, clicked_at) VALUES (?, ?)').run(profileId, now.toISOString());
  return { token, expiresAt: expires };
}

export function findPartnerByPromo(db, promoCode) {
  if (typeof promoCode !== 'string' || !promoCode.trim()) return null;
  return db.prepare(
    `SELECT p.*, u.email AS partner_email, u.phone AS partner_phone
     FROM partner_profiles p JOIN users u ON u.id = p.user_id
     WHERE p.promo_code = ? COLLATE NOCASE`,
  ).get(promoCode.trim());
}

export function validateFirstOrderDiscount(db, { user, partner, email, phone = '' }) {
  if (!user || !user.emailVerified) throw new HttpError(403, 'Для промокода войдите в аккаунт с подтверждённой почтой.');
  if (email.toLowerCase() !== user.email.toLowerCase()) {
    throw new HttpError(422, 'Для скидки укажите электронную почту вашего аккаунта.', { email: 'Email должен совпадать с подтверждённым адресом аккаунта.' });
  }
  if (partner.status !== 'active') throw new HttpError(422, 'Этот промокод сейчас недоступен.');
  if (partner.user_id === user.id || partner.partner_email.toLowerCase() === user.email.toLowerCase()) {
    throw new HttpError(422, 'Нельзя применить собственный партнёрский промокод.');
  }
  const phoneDigits = String(phone).replace(/\D/g, '');
  const partnerPhoneDigits = String(partner.partner_phone ?? '').replace(/\D/g, '');
  if (phoneDigits.length >= 10 && phoneDigits === partnerPhoneDigits) {
    throw new HttpError(422, 'Нельзя применить собственный партнёрский промокод.');
  }
  const previous = db.prepare(
    `SELECT 1 FROM orders
     WHERE (user_id = ? OR email = ? COLLATE NOCASE)
       AND (status IN ('confirmed', 'shipped', 'done') OR promo_code <> '')
     LIMIT 1`,
  ).get(user.id, user.email);
  if (previous) throw new HttpError(422, 'Скидка по партнёрскому промокоду доступна только для первого заказа.');
}

export function linkOrderToPartner(db, { orderId, partnerProfileId, promoCode, discountAmount, userId }) {
  db.prepare(
    `UPDATE orders SET partner_profile_id = ?, promo_code = ?, discount_amount = ?, user_id = COALESCE(?, user_id)
     WHERE id = ?`,
  ).run(partnerProfileId, promoCode ?? '', discountAmount, userId ?? null, orderId);
}

export function handleOrderStatusForPartner(db, orderId, status, now = nowIso()) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return;
  if (status === 'cancelled') {
    voidOrderCommission(db, orderId, now);
    return;
  }
  if (!order.partner_profile_id || !['confirmed', 'shipped', 'done'].includes(status)) return;

  db.prepare(
    `UPDATE orders SET confirmed_at = COALESCE(confirmed_at, ?),
       completed_at = CASE WHEN ? = 'done' THEN COALESCE(completed_at, ?) ELSE completed_at END
     WHERE id = ?`,
  ).run(now, status, now, orderId);
  const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const activePartner = db.prepare('SELECT 1 FROM partner_profiles WHERE id = ? AND status = ?')
    .get(updatedOrder.partner_profile_id, 'active');
  if (!activePartner) return;
  const existing = db.prepare('SELECT id FROM partner_commissions WHERE order_id = ?').get(orderId);
  if (!existing) {
    const tier = currentPartnerTier(db, order.partner_profile_id, updatedOrder.confirmed_at);
    const settings = getPartnerSettings(db);
    const baseAmount = Math.max(0, updatedOrder.subtotal - updatedOrder.discount_amount);
    const amount = Math.round(baseAmount * tier.percent / 100);
    const availableAt = status === 'done'
      ? new Date(new Date(updatedOrder.completed_at).getTime() + settings.commissionHoldDays * 86400_000).toISOString()
      : null;
    db.prepare(
      `INSERT INTO partner_commissions
        (partner_profile_id, order_id, base_amount, commission_percent, amount, status, available_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    ).run(order.partner_profile_id, orderId, baseAmount, tier.percent, amount, availableAt, now, now);
  } else if (status === 'done') {
    const settings = getPartnerSettings(db);
    const completedAt = updatedOrder.completed_at ?? now;
    const availableAt = new Date(new Date(completedAt).getTime() + settings.commissionHoldDays * 86400_000).toISOString();
    db.prepare(
      `UPDATE partner_commissions SET available_at = COALESCE(available_at, ?), updated_at = ?
       WHERE order_id = ? AND status = 'pending'`,
    ).run(availableAt, now, orderId);
  }
}

function voidOrderCommission(db, orderId, now) {
  const commission = db.prepare('SELECT * FROM partner_commissions WHERE order_id = ?').get(orderId);
  if (!commission || commission.status === 'void' || commission.status === 'reversed') return;
  if (commission.status === 'paid') {
    if (commission.amount > 0) {
      db.prepare(
        `INSERT OR IGNORE INTO partner_ledger_entries
          (partner_profile_id, commission_id, entry_type, amount, created_at)
         VALUES (?, ?, 'commission_reversal', ?, ?)`,
      ).run(commission.partner_profile_id, commission.id, -commission.amount, now);
    }
    db.prepare("UPDATE partner_commissions SET status = 'reversed', updated_at = ? WHERE id = ?").run(now, commission.id);
    return;
  }
  if (commission.status === 'available' && commission.amount > 0) {
    db.prepare(
      `INSERT OR IGNORE INTO partner_ledger_entries
        (partner_profile_id, commission_id, entry_type, amount, created_at)
       VALUES (?, ?, 'commission_reversal', ?, ?)`,
    ).run(commission.partner_profile_id, commission.id, -commission.amount, now);
    const associatedPayout = db.prepare(
      `SELECT pp.id FROM partner_payout_commissions pc
       JOIN partner_payouts pp ON pp.id = pc.payout_id
       WHERE pc.commission_id = ? AND pp.status IN ('requested', 'approved')`,
    ).get(commission.id);
    if (associatedPayout) {
      db.prepare(
        `UPDATE partner_payouts SET status = 'rejected', processed_at = ?, admin_note = 'Заказ отменён или возвращён; заявка пересчитана.'
         WHERE id = ?`,
      ).run(now, associatedPayout.id);
    }
  }
  db.prepare("UPDATE partner_commissions SET status = 'void', updated_at = ? WHERE id = ?").run(now, commission.id);
}

export function settlePartnerCommissions(db, now = nowIso()) {
  const pending = db.prepare(
    `SELECT c.* FROM partner_commissions c JOIN orders o ON o.id = c.order_id
     WHERE c.status = 'pending' AND o.status = 'done' AND c.available_at IS NOT NULL AND c.available_at <= ?`,
  ).all(now);
  const update = db.prepare("UPDATE partner_commissions SET status = 'available', updated_at = ? WHERE id = ? AND status = 'pending'");
  const ledger = db.prepare(
    `INSERT OR IGNORE INTO partner_ledger_entries
       (partner_profile_id, commission_id, entry_type, amount, created_at)
     VALUES (?, ?, 'commission_available', ?, ?)`,
  );
  for (const commission of pending) {
    update.run(now, commission.id);
    if (commission.amount > 0) ledger.run(commission.partner_profile_id, commission.id, commission.amount, now);
  }
}

export function partnerDashboard(db, profile, baseUrl, now = nowIso()) {
  settlePartnerCommissions(db, now);
  const settings = getPartnerSettings(db);
  const count = countConfirmedOrdersThisMonth(db, profile.id, now);
  const tier = tierForCount(settings, count);
  const nextTierCode = tier.code === 'starter' ? 'silver' : tier.code === 'silver' ? 'gold' : null;
  const nextTier = nextTierCode ? settings.tiers[nextTierCode] : null;
  const remaining = nextTier ? Math.max(0, nextTier.min - count) : 0;
  const sums = db.prepare(
    `SELECT
      COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0) AS pending,
      COALESCE(SUM(CASE WHEN status = 'available' THEN amount ELSE 0 END), 0) AS availableCommissions,
      COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS paidCommissions,
      COALESCE(SUM(CASE WHEN status IN ('pending', 'available', 'paid') THEN amount ELSE 0 END), 0) AS earned
     FROM partner_commissions WHERE partner_profile_id = ?`,
  ).get(profile.id);
  const ledger = db.prepare(
    `SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'commission_reversal' THEN amount ELSE 0 END), 0) AS reversals,
      COALESCE(SUM(CASE WHEN entry_type = 'payout_paid' THEN -amount ELSE 0 END), 0) AS paidOut
     FROM partner_ledger_entries WHERE partner_profile_id = ?`,
  ).get(profile.id);
  const reserved = db.prepare(
    `SELECT COALESCE(SUM(amount), 0) AS amount FROM partner_payouts
     WHERE partner_profile_id = ? AND status IN ('requested', 'approved')`,
  ).get(profile.id).amount;
  const balance = Math.max(0, sums.availableCommissions + ledger.reversals - ledger.paidOut - reserved);
  const orderStats = db.prepare(
    `SELECT COUNT(*) AS orders,
       SUM(CASE WHEN status IN ('confirmed', 'shipped', 'done') THEN 1 ELSE 0 END) AS confirmed,
       COUNT(DISTINCT lower(trim(email))) AS customers
     FROM orders WHERE partner_profile_id = ?`,
  ).get(profile.id);
  const history = db.prepare(
    `SELECT c.id, o.number AS orderNumber, c.base_amount AS baseAmount,
       c.commission_percent AS percent, c.amount, c.status, c.available_at AS availableAt, c.created_at AS createdAt
     FROM partner_commissions c JOIN orders o ON o.id = c.order_id
     WHERE c.partner_profile_id = ? ORDER BY c.created_at DESC`,
  ).all(profile.id);
  const payouts = db.prepare(
    `SELECT id, amount, payout_method AS method, status, admin_note AS adminNote,
       requested_at AS requestedAt, processed_at AS processedAt
     FROM partner_payouts WHERE partner_profile_id = ? ORDER BY requested_at DESC`,
  ).all(profile.id);
  const clickCount = db.prepare('SELECT COUNT(*) AS count FROM partner_clicks WHERE partner_profile_id = ?').get(profile.id).count;
  const reservedCommissionIds = db.prepare(
    `SELECT pc.commission_id FROM partner_payout_commissions pc
     JOIN partner_payouts p ON p.id = pc.payout_id
     WHERE p.status IN ('requested', 'approved')`,
  ).all().map((row) => row.commission_id);
  const payable = db.prepare(
    `SELECT id, amount FROM partner_commissions WHERE partner_profile_id = ? AND status = 'available'
     ORDER BY created_at ASC, id ASC`,
  ).all(profile.id).filter((row) => !reservedCommissionIds.includes(row.id));
  const usableCommissions = [];
  let usableAmount = 0;
  for (const commission of payable) {
    if (usableAmount + commission.amount > balance) continue;
    usableCommissions.push(commission.id);
    usableAmount += commission.amount;
  }
  return {
    profile: {
      partnerId: profile.partner_code,
      promoCode: profile.promo_code,
      status: profile.status,
      referralUrl: `${baseUrl}/r/${encodeURIComponent(profile.partner_code)}`,
      activatedAt: profile.created_at,
    },
    tier,
    monthlyConfirmedOrders: count,
    nextTier: nextTier ? { name: TIER_LABELS[nextTierCode], required: nextTier.min, remaining } : null,
    discountPercent: settings.discountPercent,
    stats: {
      clicks: clickCount,
      customers: orderStats.customers ?? 0,
      orders: orderStats.orders,
      confirmedOrders: orderStats.confirmed ?? 0,
    },
    balance: {
      pending: sums.pending,
      available: balance,
      paid: ledger.paidOut,
      earned: Math.max(0, sums.earned + ledger.reversals),
      payoutRequestAmount: usableAmount,
      payoutRequestCommissionIds: usableCommissions,
    },
    history,
    payouts,
  };
}

export function requestPartnerPayout(db, profile, { method, details }) {
  const payoutMethod = String(method ?? '').trim();
  const payoutDetails = String(details ?? '').trim();
  if (payoutMethod.length < 2 || payoutMethod.length > 40) {
    throw new HttpError(422, 'Укажите способ выплаты.', { method: 'От 2 до 40 символов.' });
  }
  if (payoutDetails.length < 5 || payoutDetails.length > 500) {
    throw new HttpError(422, 'Укажите реквизиты для ручной выплаты.', { details: 'От 5 до 500 символов.' });
  }
  settlePartnerCommissions(db);
  const dashboard = partnerDashboard(db, profile, '');
  const amount = dashboard.balance.payoutRequestAmount;
  if (amount < getPartnerSettings(db).minPayoutAmount) {
    throw new HttpError(422, `Доступно для выплаты не менее ${getPartnerSettings(db).minPayoutAmount} USD.`);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const currentProfile = db.prepare('SELECT * FROM partner_profiles WHERE id = ? AND status = ?').get(profile.id, 'active');
    if (!currentProfile) throw new HttpError(403, 'Партнёрский аккаунт заблокирован.');
    const current = partnerDashboard(db, currentProfile, '');
    const commissionIds = current.balance.payoutRequestCommissionIds;
    const payoutAmount = current.balance.payoutRequestAmount;
    if (payoutAmount < getPartnerSettings(db).minPayoutAmount || commissionIds.length === 0) {
      throw new HttpError(409, 'Доступный баланс изменился. Обновите страницу.');
    }
    const now = nowIso();
    const result = db.prepare(
      `INSERT INTO partner_payouts
        (partner_profile_id, amount, payout_method, payout_details, status, requested_at)
       VALUES (?, ?, ?, ?, 'requested', ?)`,
    ).run(profile.id, payoutAmount, payoutMethod, payoutDetails, now);
    const payoutId = Number(result.lastInsertRowid);
    const attach = db.prepare('INSERT INTO partner_payout_commissions (payout_id, commission_id) VALUES (?, ?)');
    for (const commissionId of commissionIds) attach.run(payoutId, commissionId);
    db.exec('COMMIT');
    return db.prepare('SELECT id, amount, status, requested_at AS requestedAt FROM partner_payouts WHERE id = ?').get(payoutId);
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

export function listAdminPartners(db, query = '') {
  const needle = `%${String(query).trim().replace(/[%_]/g, '\\$&')}%`;
  return db.prepare(
    `SELECT p.id, p.user_id AS userId, p.partner_code AS partnerId, p.promo_code AS promoCode,
       p.status, p.created_at AS activatedAt, u.email, u.full_name AS name,
       (SELECT COUNT(*) FROM partner_clicks c WHERE c.partner_profile_id = p.id) AS clicks,
       (SELECT COUNT(*) FROM orders o WHERE o.partner_profile_id = p.id) AS orders,
       (SELECT COUNT(*) FROM orders o WHERE o.partner_profile_id = p.id AND o.status IN ('confirmed','shipped','done')) AS confirmedOrders,
       (SELECT COALESCE(SUM(c.amount), 0) FROM partner_commissions c WHERE c.partner_profile_id = p.id AND c.status = 'pending') AS pendingCommissions,
       (SELECT COALESCE(SUM(c.amount), 0) FROM partner_commissions c WHERE c.partner_profile_id = p.id AND c.status = 'available') AS availableCommissions
     FROM partner_profiles p JOIN users u ON u.id = p.user_id
     WHERE (? = '%%' OR p.partner_code LIKE ? ESCAPE '\\' OR p.promo_code LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' OR u.full_name LIKE ? ESCAPE '\\')
     ORDER BY p.created_at DESC`,
  ).all(needle, needle, needle, needle, needle);
}

export function processPartnerPayout(db, payoutId, status, note = '') {
  if (!['approved', 'rejected', 'paid'].includes(status)) throw new HttpError(422, 'Некорректное действие по заявке.');
  const payout = db.prepare('SELECT * FROM partner_payouts WHERE id = ?').get(payoutId);
  if (!payout) throw new HttpError(404, 'Заявка на выплату не найдена.');
  if (payout.status === 'paid' || payout.status === 'rejected') throw new HttpError(409, 'Заявка уже закрыта.');
  if (status === 'paid' && payout.status !== 'approved') throw new HttpError(409, 'Перед отметкой выплаты одобрите заявку.');
  if (status === 'approved' && payout.status !== 'requested') throw new HttpError(409, 'Заявка не ожидает решения.');
  if (note.length > 500) throw new HttpError(422, 'Комментарий не должен превышать 500 символов.');

  const now = nowIso();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE partner_payouts SET status = ?, admin_note = ?, processed_at = ? WHERE id = ?')
      .run(status, note, now, payoutId);
    if (status === 'paid') {
      const commissions = db.prepare('SELECT commission_id FROM partner_payout_commissions WHERE payout_id = ?').all(payoutId);
      if (commissions.length === 0) throw new HttpError(409, 'У заявки не найдены зарезервированные начисления.');
      const updateCommission = db.prepare(
        `UPDATE partner_commissions SET status = 'paid', updated_at = ?
         WHERE id = ? AND status = 'available'`,
      );
      for (const { commission_id: commissionId } of commissions) {
        const changed = updateCommission.run(now, commissionId);
        if (changed.changes !== 1) throw new HttpError(409, 'Одно из начислений больше недоступно.');
      }
      db.prepare(
        `INSERT INTO partner_ledger_entries
          (partner_profile_id, payout_id, entry_type, amount, created_at)
         VALUES (?, ?, 'payout_paid', ?, ?)`,
      ).run(payout.partner_profile_id, payoutId, -payout.amount, now);
    }
    db.exec('COMMIT');
    return db.prepare('SELECT id, amount, status, admin_note AS adminNote, processed_at AS processedAt FROM partner_payouts WHERE id = ?').get(payoutId);
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  }
}

export function setPartnerStatus(db, profileId, status) {
  if (!['active', 'blocked'].includes(status)) throw new HttpError(422, 'Статус партнёра должен быть active или blocked.');
  const result = db.prepare('UPDATE partner_profiles SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), profileId);
  if (result.changes === 0) throw new HttpError(404, 'Партнёр не найден.');
}

export function getAdminPartnerDetails(db, profileId) {
  const profile = db.prepare(
    `SELECT p.*, p.user_id AS userId, p.partner_code AS partnerId, p.promo_code AS promoCode,
       p.created_at AS activatedAt, u.email, u.full_name AS name
     FROM partner_profiles p JOIN users u ON u.id = p.user_id WHERE p.id = ?`,
  ).get(profileId);
  if (!profile) throw new HttpError(404, 'Партнёр не найден.');
  const dashboard = partnerDashboard(db, profile, '');
  return {
    ...profile,
    ...dashboard,
    referralOrders: db.prepare(
      `SELECT id, number, customer_name AS customerName, email, subtotal, discount_amount AS discountAmount,
        total, status, created_at AS createdAt
       FROM orders WHERE partner_profile_id = ? ORDER BY created_at DESC`,
    ).all(profileId),
    payouts: db.prepare(
      `SELECT id, amount, payout_method AS method, payout_details AS details, status, admin_note AS adminNote,
         requested_at AS requestedAt, processed_at AS processedAt
       FROM partner_payouts WHERE partner_profile_id = ? ORDER BY requested_at DESC`,
    ).all(profileId),
  };
}
