export type CurrencyCode =
  | 'EUR'
  | 'PLN'
  | 'GBP'
  | 'USD'
  | 'CAD'
  | 'CHF'
  | 'UAH'
  | 'CZK'
  | 'SEK'
  | 'NOK'
  | 'DKK'
  | 'JPY'
  | 'RUB'
  | 'BYN'
  | 'KZT'
  | 'UZS'
  | 'AMD'
  | 'AZN'
  | 'KGS'
  | 'TJS'
  | 'MDL'
  | 'TMT'
  | 'GEL';

export interface CurrencyOption {
  code: CurrencyCode;
  label: string;
}

export interface CurrencyFormatOptions {
  fractionDigits?: number;
}

export const COUNTRY_CURRENCY: Readonly<Record<string, CurrencyCode>>;
export const CURRENCY_OPTIONS: readonly CurrencyOption[];
export function isCurrencyCode(value: unknown): value is CurrencyCode;
export function currencyForCountry(countryCode: unknown): CurrencyCode;
export function formatCurrency(
  amount: number,
  currencyCode?: CurrencyCode,
  options?: CurrencyFormatOptions,
): string;
export function roundDisplayPriceTo99(amount: number): number;
export function convertUsdAmount(
  amount: number,
  currencyCode: CurrencyCode,
  rates: Record<string, number>,
): number | null;
export function isValidRateMap(value: unknown): value is Record<string, number>;
