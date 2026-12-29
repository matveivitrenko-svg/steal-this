import { CURRENCY_OPTIONS } from '../shared/currency.js';

const RATE_URL = 'https://open.er-api.com/v6/latest/USD';
const RATE_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_TIMEOUT_MS = 2500;

export function createExchangeRateService({
  fetchImpl = fetch,
  now = Date.now,
  ttlMs = RATE_TTL_MS,
  timeoutMs = RATE_TIMEOUT_MS,
} = {}) {
  let cached = {
    base: 'USD',
    rates: { USD: 1 },
    updatedAt: null,
    fetchedAt: 0,
    stale: true,
  };
  let request = null;

  async function refresh() {
    const response = await fetchImpl(RATE_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Курсы валют недоступны (HTTP ${response.status}).`);

    const payload = await response.json();
    if (payload?.result !== 'success' || payload?.base_code !== 'USD') {
      throw new Error('Сервис курсов вернул некорректный ответ.');
    }

    const rates = { USD: 1 };
    for (const [code, rate] of Object.entries(payload.rates ?? {})) {
      if (/^[A-Z]{3}$/.test(code) && Number.isFinite(rate) && rate > 0) rates[code] = rate;
    }
    if (CURRENCY_OPTIONS.some(({ code }) => !Number.isFinite(rates[code]))) {
      throw new Error('Сервис курсов вернул неполный список валют.');
    }

    cached = {
      base: 'USD',
      rates,
      updatedAt: payload.time_last_update_utc || new Date(now()).toISOString(),
      fetchedAt: now(),
      stale: false,
    };
    return cached;
  }

  async function getRates() {
    if (cached.fetchedAt && now() - cached.fetchedAt < ttlMs) return cached;
    if (!request) {
      request = refresh()
        .catch(() => ({
          ...cached,
          stale: true,
        }))
        .finally(() => {
          request = null;
        });
    }
    return request;
  }

  return { getRates };
}
