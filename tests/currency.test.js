import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COUNTRY_CURRENCY,
  CURRENCY_OPTIONS,
  convertUsdAmount,
  currencyForCountry,
  formatCurrency,
  isValidRateMap,
  roundDisplayPriceTo99,
} from '../shared/currency.js';
import { createExchangeRateService } from '../server/currency.js';
import { createCountryResolver } from '../server/geo.js';

test('country mapping covers the requested Europe and North America currencies', () => {
  for (const country of ['DE', 'AT', 'FR', 'IT', 'ES', 'NL']) {
    assert.equal(currencyForCountry(country), 'EUR', `${country} maps to EUR`);
  }
  assert.equal(currencyForCountry('US'), 'USD');
  assert.equal(currencyForCountry('PL'), 'PLN');
  assert.equal(currencyForCountry('GB'), 'GBP');
  assert.equal(currencyForCountry('CA'), 'CAD');
  assert.equal(currencyForCountry('CH'), 'CHF');
  assert.equal(currencyForCountry('UA'), 'UAH');
  assert.equal(currencyForCountry('CZ'), 'CZK');
  assert.equal(currencyForCountry('SE'), 'SEK');
  assert.equal(currencyForCountry('NO'), 'NOK');
  assert.equal(currencyForCountry('DK'), 'DKK');
  assert.equal(currencyForCountry('JP'), 'JPY');
  assert.equal(currencyForCountry('gb'), 'GBP');
  assert.equal(currencyForCountry('XX'), 'EUR');
  assert.equal(currencyForCountry(null), 'EUR');
});

test('CIS country mapping keeps ISO currencies distinct and all have a switcher option', () => {
  const expected = {
    RU: 'RUB',
    BY: 'BYN',
    KZ: 'KZT',
    UZ: 'UZS',
    AM: 'AMD',
    AZ: 'AZN',
    KG: 'KGS',
    TJ: 'TJS',
    MD: 'MDL',
    TM: 'TMT',
    GE: 'GEL',
    UA: 'UAH',
  };
  const options = new Set(CURRENCY_OPTIONS.map((option) => option.code));

  for (const [country, currency] of Object.entries(expected)) {
    assert.equal(currencyForCountry(country), currency, `${country} maps to ${currency}`);
    assert.ok(options.has(currency), `${currency} is selectable`);
  }
  assert.notEqual(currencyForCountry('RU'), currencyForCountry('BY'));
  assert.deepEqual(
    new Set(Object.values(COUNTRY_CURRENCY)),
    options,
    'every mapped currency is present in the selector',
  );
});

test('currency formatting uses ISO minor units and conversion stays separate from the USD amount', () => {
  const rates = { USD: 1, EUR: 0.9, PLN: 4, JPY: 150 };
  assert.equal(convertUsdAmount(10, 'EUR', rates), 9);
  assert.equal(convertUsdAmount(10, 'PLN', rates), 40);
  assert.equal(convertUsdAmount(10, 'CAD', rates), null);
  assert.equal(formatCurrency(10, 'USD'), '10\u00a0$');
  assert.match(formatCurrency(40, 'PLN'), /40.*zł/);
  assert.doesNotMatch(formatCurrency(1500.4, 'JPY'), /[.,]\d/);
  assert.equal(isValidRateMap(rates), true);
  assert.equal(isValidRateMap({ USD: 1, EUR: 0 }), false);
});

test('converted display prices end in .99 while zero and USD formatting stay unchanged', () => {
  assert.equal(roundDisplayPriceTo99(29.43), 29.99);
  assert.equal(roundDisplayPriceTo99(30.12), 30.99);
  assert.equal(roundDisplayPriceTo99(0), 0);
  assert.equal(roundDisplayPriceTo99(-1), 0);
  assert.equal(roundDisplayPriceTo99(Number.NaN), 0);

  assert.equal(formatCurrency(roundDisplayPriceTo99(29.43), 'EUR', { fractionDigits: 2 }), '29,99\u00a0€');
  assert.equal(formatCurrency(roundDisplayPriceTo99(30.12), 'JPY', { fractionDigits: 2 }), '30,99\u00a0¥');
  assert.equal(formatCurrency(0, 'JPY'), '0\u00a0¥');
  assert.equal(formatCurrency(29.43, 'USD'), '29\u00a0$');
});

test('server exchange-rate cache reuses fresh rates and retains last successful rates on outage', async () => {
  let now = 1000;
  let calls = 0;
  let fail = false;
  const service = createExchangeRateService({
    now: () => now,
    ttlMs: 100,
    fetchImpl: async () => {
      calls += 1;
      if (fail) throw new Error('offline');
      return new Response(
        JSON.stringify({
          result: 'success',
          base_code: 'USD',
          time_last_update_utc: '2026-12-29 00:00:00 UTC',
          rates: Object.fromEntries(
            CURRENCY_OPTIONS.filter(({ code }) => code !== 'USD').map(({ code }) => [
              code,
              code === 'EUR' ? 0.9 : code === 'PLN' ? 4 : 2,
            ]),
          ),
        }),
        { status: 200 },
      );
    },
  });

  const first = await service.getRates();
  assert.equal(first.rates.USD, 1);
  assert.equal(first.rates.PLN, 4);
  assert.equal(first.stale, false);
  assert.equal((await service.getRates()).rates.EUR, 0.9);
  assert.equal(calls, 1, 'fresh cache avoids another API request');

  now += 101;
  fail = true;
  const stale = await service.getRates();
  assert.equal(stale.rates.PLN, 4);
  assert.equal(stale.updatedAt, first.updatedAt);
  assert.equal(stale.stale, true);
});

test('GeoIP lookup uses the resolved client IP, caches results, and gracefully handles failures', async () => {
  let calls = 0;
  const resolver = createCountryResolver({
    fetchImpl: async (url) => {
      calls += 1;
      assert.match(url, /8\.8\.8\.8/);
      return new Response(JSON.stringify({ country_code: 'DE' }), { status: 200 });
    },
  });

  assert.equal(await resolver('127.0.0.1'), null, 'private addresses never leave the server');
  assert.equal(await resolver('8.8.8.8'), 'DE');
  assert.equal(await resolver('8.8.8.8'), 'DE');
  assert.equal(calls, 1);

  const unavailable = createCountryResolver({
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  assert.equal(await unavailable('198.51.100.5'), null);
});
