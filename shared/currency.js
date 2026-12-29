export const COUNTRY_CURRENCY = Object.freeze({
  DE: 'EUR',
  AT: 'EUR',
  FR: 'EUR',
  IT: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  PL: 'PLN',
  GB: 'GBP',
  US: 'USD',
  CA: 'CAD',
  CH: 'CHF',
  UA: 'UAH',
  CZ: 'CZK',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  JP: 'JPY',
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
});

export const CURRENCY_OPTIONS = Object.freeze([
  { code: 'EUR', label: 'EUR · Евро' },
  { code: 'PLN', label: 'PLN · Польский злотый' },
  { code: 'GBP', label: 'GBP · Британский фунт' },
  { code: 'USD', label: 'USD · Доллар США' },
  { code: 'CAD', label: 'CAD · Канадский доллар' },
  { code: 'CHF', label: 'CHF · Швейцарский франк' },
  { code: 'UAH', label: 'UAH · Украинская гривна' },
  { code: 'CZK', label: 'CZK · Чешская крона' },
  { code: 'SEK', label: 'SEK · Шведская крона' },
  { code: 'NOK', label: 'NOK · Норвежская крона' },
  { code: 'DKK', label: 'DKK · Датская крона' },
  { code: 'JPY', label: 'JPY · Японская иена' },
  { code: 'RUB', label: 'RUB · Российский рубль' },
  { code: 'BYN', label: 'BYN · Белорусский рубль' },
  { code: 'KZT', label: 'KZT · Казахстанский тенге' },
  { code: 'UZS', label: 'UZS · Узбекский сум' },
  { code: 'AMD', label: 'AMD · Армянский драм' },
  { code: 'AZN', label: 'AZN · Азербайджанский манат' },
  { code: 'KGS', label: 'KGS · Кыргызский сом' },
  { code: 'TJS', label: 'TJS · Таджикский сомони' },
  { code: 'MDL', label: 'MDL · Молдавский лей' },
  { code: 'TMT', label: 'TMT · Туркменский манат' },
  { code: 'GEL', label: 'GEL · Грузинский лари' },
]);

const CURRENCY_CODES = new Set(CURRENCY_OPTIONS.map(({ code }) => code));
const CURRENCY_LOCALES = Object.freeze({
  EUR: 'de-DE',
  PLN: 'pl-PL',
  GBP: 'en-GB',
  USD: 'ru-RU',
  CAD: 'ru-RU',
  CHF: 'de-CH',
  UAH: 'uk-UA',
  CZK: 'cs-CZ',
  SEK: 'sv-SE',
  NOK: 'nb-NO',
  DKK: 'da-DK',
  JPY: 'ru-RU',
  RUB: 'ru-RU',
  BYN: 'be-BY',
  KZT: 'kk-KZ',
  UZS: 'uz-UZ',
  AMD: 'hy-AM',
  AZN: 'az-AZ',
  KGS: 'ky-KG',
  TJS: 'tg-TJ',
  MDL: 'ro-MD',
  TMT: 'tk-TM',
  GEL: 'ka-GE',
});

export function isCurrencyCode(value) {
  return typeof value === 'string' && CURRENCY_CODES.has(value);
}

export function currencyForCountry(countryCode) {
  if (typeof countryCode !== 'string') return 'EUR';
  return COUNTRY_CURRENCY[countryCode.trim().toUpperCase()] ?? 'EUR';
}

export function formatCurrency(amount, currencyCode = 'USD', { fractionDigits } = {}) {
  const currency = isCurrencyCode(currencyCode) ? currencyCode : 'USD';
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const options = {
    style: 'currency',
    currency,
  };
  if (Number.isInteger(fractionDigits) && fractionDigits >= 0 && fractionDigits <= 20) {
    options.minimumFractionDigits = fractionDigits;
    options.maximumFractionDigits = fractionDigits;
  } else if (currency === 'USD') {
    // Product prices and checkout amounts are stored as whole USD amounts.
    options.minimumFractionDigits = 0;
    options.maximumFractionDigits = 0;
  }
  return new Intl.NumberFormat(CURRENCY_LOCALES[currency] ?? 'ru-RU', {
    ...options,
  })
    .format(safeAmount)
    .replace(/\s/g, '\u00a0');
}

export function roundDisplayPriceTo99(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.floor(amount) + 0.99;
}

export function convertUsdAmount(amount, currencyCode, rates) {
  if (!Number.isFinite(amount)) return null;
  if (currencyCode === 'USD') return amount;
  const rate = rates?.[currencyCode];
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return amount * rate;
}

export function isValidRateMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.USD !== 1) return false;
  return Object.values(value).every((rate) => Number.isFinite(rate) && rate > 0);
}
