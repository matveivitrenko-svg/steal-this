import { isIP } from 'node:net';

const GEO_URL = 'https://ipapi.co';
const GEO_TIMEOUT_MS = 1800;
const SUCCESS_TTL_MS = 24 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 5000;

function isPublicIp(ip) {
  if (isIP(ip) === 0) return false;
  const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (isIP(normalized) === 4) {
    const [a, b, c] = normalized.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 2) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  const lower = normalized.toLowerCase();
  return (
    lower !== '::' &&
    lower !== '::1' &&
    !lower.startsWith('fc') &&
    !lower.startsWith('fd') &&
    !lower.startsWith('fe80:') &&
    !lower.startsWith('ff') &&
    !lower.startsWith('2001:db8:')
  );
}

export function createCountryResolver({
  fetchImpl = fetch,
  now = Date.now,
  timeoutMs = GEO_TIMEOUT_MS,
  successTtlMs = SUCCESS_TTL_MS,
  failureTtlMs = FAILURE_TTL_MS,
} = {}) {
  const cache = new Map();

  return async function resolveCountry(ip) {
    if (!isPublicIp(String(ip ?? ''))) return null;

    const cached = cache.get(ip);
    if (cached && cached.expiresAt > now()) return cached.countryCode;

    let countryCode = null;
    try {
      const response = await fetchImpl(`${GEO_URL}/${encodeURIComponent(ip)}/json/`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) {
        const payload = await response.json();
        if (typeof payload?.country_code === 'string' && /^[A-Z]{2}$/.test(payload.country_code)) {
          countryCode = payload.country_code;
        }
      }
    } catch {
      // Location is best-effort: a GeoIP outage must never block the storefront.
    }

    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(ip, {
      countryCode,
      expiresAt: now() + (countryCode ? successTtlMs : failureTtlMs),
    });
    return countryCode;
  };
}
