import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { ensureAdmin } from '../server/auth.js';
import { createApp } from '../server/app.js';

const ADMIN_PASSWORD = 'Test-admin-password-123!';
let tempDir;
let db;
let server;
let base;
let outbox;
let adminCookie;
let failEmailSend = false;

async function request(method, route, { json, cookie = '', xrw = method !== 'GET' } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (xrw) headers['X-Requested-With'] = 'XMLHttpRequest';
  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const response = await fetch(`${base}${route}`, { method, headers, body, redirect: 'manual' });
  const text = await response.text();
  const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return {
    status: response.status,
    data,
    setCookies,
    location: response.headers.get('location'),
  };
}

function sessionCookie(response) {
  const value = response.setCookies.find((cookie) => cookie.startsWith('steal_session='));
  assert.ok(value, 'expected a session cookie');
  return value.split(';')[0];
}

async function registerAndVerify(email, name) {
  const registered = await request('POST', '/api/account/register', {
    json: { email, name, password: 'Strong-account-password-123!' },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.data));
  const verificationEmail = outbox.at(-1);
  assert.equal(verificationEmail.to, email);
  const token = new URL(verificationEmail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  assert.ok(token);
  const verified = await request('POST', '/api/account/verify-email', { json: { token } });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  const replay = await request('POST', '/api/account/verify-email', { json: { token } });
  assert.equal(replay.status, 400, 'verification token is single-use');
  return token;
}

async function login(email, password = 'Strong-account-password-123!') {
  const response = await request('POST', '/api/account/login', { json: { email, password } });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return sessionCookie(response);
}

before(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'steal-this-partners-'));
  const config = loadConfig({
    dbPath: path.join(tempDir, 'partners.db'),
    uploadDir: path.join(tempDir, 'uploads'),
    port: 0,
    adminUsername: 'admin',
    adminPassword: ADMIN_PASSWORD,
    autoSeed: false,
    trustProxy: false,
    cookieSecure: 'false',
    sessionDays: 7,
    nodeEnv: 'test',
    publicUrl: 'https://store.test',
    resendApiKey: 'test-resend-key',
    emailFrom: 'STEAL this <test@example.test>',
    emailReplyTo: 'stealthissupport@gmail.com',
    freeShippingThreshold: 0,
    shippingCost: 0,
  });
  db = openDatabase(config.dbPath);
  await ensureAdmin(db, config);
  const category = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run('Тест', new Date().toISOString());
  db.prepare(
    `INSERT INTO products
       (slug, name, price, description, material, category_id, in_stock, stock_status,
        is_popular, sizes, colors, colors_input, created_at, updated_at)
     VALUES ('partners-test', 'Partners test item', 100, '', '', ?, 1, 'in_stock', 0, '[]', '[]', '', ?, ?)`,
  ).run(Number(category.lastInsertRowid), new Date().toISOString(), new Date().toISOString());
  outbox = [];
  const app = createApp({
    db,
    config,
    sendEmail: async (_cfg, message) => {
      if (failEmailSend) throw new Error('Resend test delivery failure');
      outbox.push(message);
    },
  });
  server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.on('error', reject);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  const adminLogin = await request('POST', '/api/auth/login', {
    json: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  adminCookie = sessionCookie(adminLogin);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) db.close();
  if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
});

test('real account, partner discount, tier, commission, payout and refund lifecycle', async () => {
  const partnerEmail = 'partner@example.test';
  await registerAndVerify(partnerEmail, 'Partner Owner');
  const partnerCookie = await login(partnerEmail);
  const activation = await request('POST', '/api/account/partners/activate', { cookie: partnerCookie });
  assert.equal(activation.status, 201, JSON.stringify(activation.data));
  const partner = activation.data.partner;
  assert.match(partner.profile.partnerId, /^STP-[A-F0-9]{10}$/);
  assert.match(partner.profile.promoCode, /^STEAL[A-F0-9]{10}$/);

  const defaultSettings = await request('GET', '/api/admin/partners/settings', { cookie: adminCookie });
  assert.equal(defaultSettings.status, 200);
  const forbiddenSettings = await request('PUT', '/api/admin/partners/settings', {
    cookie: partnerCookie,
    json: { discountPercent: 99 },
  });
  assert.equal(forbiddenSettings.status, 401, 'customer sessions cannot access admin settings');
  const savedSettings = await request('PUT', '/api/admin/partners/settings', {
    cookie: adminCookie,
    json: {
      discountPercent: 5,
      starterMin: 1,
      starterMax: 1,
      starterPercent: 5,
      silverMin: 2,
      silverMax: 2,
      silverPercent: 7,
      goldMin: 3,
      goldPercent: 8,
      commissionHoldDays: 0,
      minPayoutAmount: 1,
    },
  });
  assert.equal(savedSettings.status, 200, JSON.stringify(savedSettings.data));

  const selfPromo = await request('POST', '/api/partners/promo/validate', {
    cookie: partnerCookie,
    json: { promoCode: partner.profile.promoCode },
  });
  assert.equal(selfPromo.status, 422, 'self-referrals are rejected');
  const guestPromo = await request('POST', '/api/partners/promo/validate', {
    json: { promoCode: partner.profile.promoCode },
  });
  assert.equal(guestPromo.status, 401, 'promo validation requires a signed-in verified account');

  const click = await request('GET', `/r/${partner.profile.partnerId}`);
  assert.equal(click.status, 302);
  assert.equal(click.location, '/');
  const referralCookie = click.setCookies.find((cookie) => cookie.startsWith('steal_referral='));
  assert.ok(referralCookie, 'referral link sets an opaque attribution cookie');

  const product = db.prepare("SELECT id FROM products WHERE slug = 'partners-test'").get();
  const orderIds = [];
  const orderFor = async (email, cookie, usePromo = true) => {
    const order = await request('POST', '/api/orders', {
      cookie,
      json: {
        customer: {
          name: email.split('@')[0],
          phone: `+1 202 555 ${String(orderIds.length + 100).slice(-4)}`,
          email,
          deliveryMethod: 'courier',
          paymentMethod: 'manager',
          city: 'New York',
          address: '1 Test Street',
          consent: true,
        },
        items: [{ productId: product.id, quantity: 1, price: 1 }],
        promoCode: usePromo ? partner.profile.promoCode : '',
        discountAmount: 99_999,
        commissionPercent: 100,
      },
    });
    assert.equal(order.status, 201, JSON.stringify(order.data));
    orderIds.push(order.data.order.id);
    return order.data.order;
  };

  const customerEmails = ['buyer-one@example.test', 'buyer-two@example.test', 'buyer-three@example.test'];
  const customerCookies = [];
  for (const [index, email] of customerEmails.entries()) {
    await registerAndVerify(email, `Buyer ${index + 1}`);
    customerCookies.push(await login(email));
  }

  const promoCheck = await request('POST', '/api/partners/promo/validate', {
    cookie: customerCookies[0],
    json: { promoCode: partner.profile.promoCode },
  });
  assert.equal(promoCheck.status, 200, JSON.stringify(promoCheck.data));
  assert.equal(promoCheck.data.discountPercent, 5);

  const commissionRates = [];
  for (const [index, email] of customerEmails.entries()) {
    const order = await orderFor(email, customerCookies[index]);
    assert.equal(order.subtotal, 100);
    assert.equal(order.discountAmount, 5);
    assert.equal(order.total, 95, 'discount is calculated by the server, not the client-sent price');
    const statusChange = await request('PATCH', `/api/admin/orders/${order.id}/status`, {
      cookie: adminCookie,
      json: { status: 'confirmed' },
    });
    assert.equal(statusChange.status, 200, JSON.stringify(statusChange.data));
    const commission = db.prepare('SELECT * FROM partner_commissions WHERE order_id = ?').get(order.id);
    assert.ok(commission);
    commissionRates.push(commission.commission_percent);
    assert.equal(commission.base_amount, 95);
    assert.equal(commission.amount, Math.round(95 * commission.commission_percent / 100));
    if (index === 0) {
      const repeatedConfirm = await request('PATCH', `/api/admin/orders/${order.id}/status`, {
        cookie: adminCookie,
        json: { status: 'confirmed' },
      });
      assert.equal(repeatedConfirm.status, 200);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM partner_commissions WHERE order_id = ?').get(order.id).count, 1);
    }
    const done = await request('PATCH', `/api/admin/orders/${order.id}/status`, {
      cookie: adminCookie,
      json: { status: 'done' },
    });
    assert.equal(done.status, 200);
  }
  assert.deepEqual(commissionRates, [5, 7, 8], 'tier rates step up on monthly confirmed order counts');

  const repeatedDiscount = await request('POST', '/api/partners/promo/validate', {
    cookie: customerCookies[0],
    json: { promoCode: partner.profile.promoCode },
  });
  assert.equal(repeatedDiscount.status, 422, 'discount is limited to the buyer first order');

  const dashboardResponse = await request('GET', '/api/account/partners', { cookie: partnerCookie });
  assert.equal(dashboardResponse.status, 200, JSON.stringify(dashboardResponse.data));
  const dashboard = dashboardResponse.data.partner;
  assert.equal(dashboard.tier.name, 'GOLD');
  assert.equal(dashboard.tier.percent, 8);
  assert.equal(dashboard.stats.clicks, 1);
  assert.equal(dashboard.stats.orders, 3);
  assert.equal(dashboard.stats.confirmedOrders, 3);
  assert.equal(dashboard.balance.available, 20);
  assert.equal(dashboard.balance.pending, 0);

  const payoutRequest = await request('POST', '/api/account/partners/payouts', {
    cookie: partnerCookie,
    json: { method: 'Bank transfer', details: 'Account ending 9876' },
  });
  assert.equal(payoutRequest.status, 201, JSON.stringify(payoutRequest.data));
  assert.equal(payoutRequest.data.payout.amount, 20);
  const listPayouts = await request('GET', '/api/admin/partner-payouts', { cookie: adminCookie });
  assert.equal(listPayouts.status, 200);
  assert.equal(listPayouts.data.payouts[0].details, 'Account ending 9876');
  const approve = await request('PATCH', `/api/admin/partner-payouts/${payoutRequest.data.payout.id}`, {
    cookie: adminCookie,
    json: { status: 'approved', note: 'Проверено' },
  });
  assert.equal(approve.status, 200, JSON.stringify(approve.data));
  const pay = await request('PATCH', `/api/admin/partner-payouts/${payoutRequest.data.payout.id}`, {
    cookie: adminCookie,
    json: { status: 'paid' },
  });
  assert.equal(pay.status, 200, JSON.stringify(pay.data));
  const afterPayment = await request('GET', '/api/account/partners', { cookie: partnerCookie });
  assert.equal(afterPayment.data.partner.balance.available, 0);
  assert.equal(afterPayment.data.partner.balance.paid, 20);

  const cancelAfterPayout = await request('PATCH', `/api/admin/orders/${orderIds[0]}/status`, {
    cookie: adminCookie,
    json: { status: 'cancelled' },
  });
  assert.equal(cancelAfterPayout.status, 200);
  assert.equal(
    db.prepare('SELECT status FROM partner_commissions WHERE order_id = ?').get(orderIds[0]).status,
    'reversed',
    'a returned/cancelled order after payout creates an auditable commission reversal',
  );
  assert.equal(
    db.prepare("SELECT amount FROM partner_ledger_entries WHERE commission_id = ? AND entry_type = 'commission_reversal'")
      .get(db.prepare('SELECT id FROM partner_commissions WHERE order_id = ?').get(orderIds[0]).id).amount,
    -5,
  );

  const adminList = await request('GET', '/api/admin/partners?q=partner%40example.test', { cookie: adminCookie });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.partners.length, 1);
  const blocked = await request('PATCH', `/api/admin/partners/${adminList.data.partners[0].id}/status`, {
    cookie: adminCookie,
    json: { status: 'blocked' },
  });
  assert.equal(blocked.status, 200);
  const blockedPromo = await request('POST', '/api/partners/promo/validate', {
    cookie: customerCookies[2],
    json: { promoCode: partner.profile.promoCode },
  });
  assert.equal(blockedPromo.status, 422);
});

test('account duplicate registration, reset tokens, and session revocation', async () => {
  const email = 'password-reset@example.test';
  await registerAndVerify(email, 'Reset User');
  const oldCookie = await login(email);
  const duplicate = await request('POST', '/api/account/register', {
    json: { email: email.toUpperCase(), name: 'Other User', password: 'Strong-account-password-123!' },
  });
  assert.equal(duplicate.status, 409);

  const forgot = await request('POST', '/api/account/forgot-password', { json: { email } });
  assert.equal(forgot.status, 200);
  const resetEmail = outbox.at(-1);
  const token = new URL(resetEmail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  const reset = await request('POST', '/api/account/reset-password', {
    json: { token, password: 'New-account-password-456!' },
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.data));
  const replay = await request('POST', '/api/account/reset-password', {
    json: { token, password: 'Another-account-password-789!' },
  });
  assert.equal(replay.status, 400);
  const oldSession = await request('GET', '/api/account/me', { cookie: oldCookie });
  assert.equal(oldSession.status, 401);
  const oldPassword = await request('POST', '/api/account/login', {
    json: { email, password: 'Strong-account-password-123!' },
  });
  assert.equal(oldPassword.status, 401);
  const newPassword = await request('POST', '/api/account/login', {
    json: { email, password: 'New-account-password-456!' },
  });
  assert.equal(newPassword.status, 200);
});

test('a pending account can recover from delivery failure and complete verification', async () => {
  const email = 'retry-verification@example.test';
  const usersBefore = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  failEmailSend = true;
  const register = await request('POST', '/api/account/register', {
    json: { email, name: 'Retry User', password: 'Strong-account-password-123!' },
  });
  assert.equal(register.status, 503);
  assert.equal(
    db.prepare('SELECT email_verified_at FROM users WHERE email = ?').get(email).email_verified_at,
    null,
    'failed delivery leaves a pending account that can be recovered',
  );

  const failedRetry = await request('POST', '/api/account/resend-verification', { json: { email } });
  assert.equal(failedRetry.status, 503, 'a failed provider response is not falsely reported as sent');

  failEmailSend = false;
  const resent = await request('POST', '/api/account/resend-verification', { json: { email } });
  assert.equal(resent.status, 200, JSON.stringify(resent.data));
  assert.equal(
    db.prepare('SELECT COUNT(*) AS count FROM users').get().count,
    usersBefore + 1,
    'resending confirmation reuses the pending account instead of creating duplicates',
  );
  const verificationEmail = outbox.at(-1);
  assert.equal(verificationEmail.to, email);
  const token = new URL(verificationEmail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  const verified = await request('POST', '/api/account/verify-email', { json: { token } });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  const loggedIn = await request('POST', '/api/account/login', {
    json: { email, password: 'Strong-account-password-123!' },
  });
  assert.equal(loggedIn.status, 200, 'the original registration can finish after retrying email verification');
});
