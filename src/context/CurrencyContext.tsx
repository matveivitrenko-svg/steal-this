import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  convertUsdAmount,
  currencyForCountry,
  formatCurrency,
  isCurrencyCode,
  isValidRateMap,
  roundDisplayPriceTo99,
  type CurrencyCode,
} from '../../shared/currency.js';

const PREFERENCE_KEY = 'steal_this_currency_v1';
const RATES_KEY = 'steal_this_exchange_rates_v1';

interface CurrencyPreference {
  currency: CurrencyCode;
  source: 'auto' | 'manual';
}

interface CachedRates {
  base: 'USD';
  rates: Record<string, number>;
  updatedAt: string | null;
  stale?: boolean;
}

interface VisitorLocation {
  countryCode: string | null;
}

interface CurrencyContextValue {
  currency: CurrencyCode;
  countryCode: string | null;
  rateAvailable: boolean;
  rateUpdatedAt: string | null;
  rateStale: boolean;
  setCurrency: (currency: CurrencyCode) => void;
  formatPrice: (usdAmount: number) => string;
  formatUsdPrice: (usdAmount: number) => string;
  toUsdAmount: (displayAmount: number) => number | null;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function readPreference(): CurrencyPreference | null {
  try {
    const raw = localStorage.getItem(PREFERENCE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const preference = value as Partial<CurrencyPreference>;
    if (!isCurrencyCode(preference.currency)) return null;
    if (preference.source !== 'auto' && preference.source !== 'manual') return null;
    return { currency: preference.currency, source: preference.source };
  } catch {
    return null;
  }
}

function readCachedRates(): CachedRates | null {
  try {
    const raw = localStorage.getItem(RATES_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const cached = value as Partial<CachedRates>;
    if (cached.base !== 'USD' || !isValidRateMap(cached.rates)) return null;
    return {
      base: 'USD',
      rates: cached.rates,
      updatedAt: typeof cached.updatedAt === 'string' ? cached.updatedAt : null,
      stale: true,
    };
  } catch {
    return null;
  }
}

function savePreference(preference: CurrencyPreference) {
  try {
    localStorage.setItem(PREFERENCE_KEY, JSON.stringify(preference));
  } catch {
    // The selection remains active in memory if storage is unavailable.
  }
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [storedPreference] = useState(readPreference);
  const hasPreference = useRef(Boolean(storedPreference));
  const [currency, setCurrencyState] = useState<CurrencyCode>(storedPreference?.currency ?? 'EUR');
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [cachedRates, setCachedRates] = useState<CachedRates>(() => (
    readCachedRates() ?? {
      base: 'USD',
      rates: { USD: 1 },
      updatedAt: null,
      stale: true,
    }
  ));
  const cachedRatesRef = useRef(cachedRates);

  useEffect(() => {
    let active = true;
    void fetch('/api/exchange-rates')
      .then(async (response) => {
        if (!response.ok) throw new Error('Exchange-rate service unavailable');
        return (await response.json()) as CachedRates;
      })
      .then((data) => {
        if (!active || data.base !== 'USD' || !isValidRateMap(data.rates)) return;
        const receivedStaleRates = Boolean(data.stale);
        const previousRates = cachedRatesRef.current;
        const rates = receivedStaleRates
          ? { ...data.rates, ...previousRates.rates, USD: 1 }
          : data.rates;
        const fresh: CachedRates = {
          base: 'USD',
          rates,
          updatedAt: data.updatedAt ?? previousRates.updatedAt,
          stale: receivedStaleRates,
        };
        cachedRatesRef.current = fresh;
        setCachedRates(fresh);
        try {
          localStorage.setItem(RATES_KEY, JSON.stringify(fresh));
        } catch {
          // In-memory rates are still used for this visit.
        }
      })
      .catch(() => {
        // Keep the most recent successful rates from localStorage; prices remain in USD otherwise.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (hasPreference.current) return;
    let active = true;
    void fetch('/api/visitor-location')
      .then(async (response) => {
        if (!response.ok) throw new Error('GeoIP service unavailable');
        return (await response.json()) as VisitorLocation;
      })
      .then((location) => {
        if (!active || hasPreference.current) return;
        const code = typeof location.countryCode === 'string' ? location.countryCode : null;
        const preference: CurrencyPreference = {
          currency: currencyForCountry(code),
          source: 'auto',
        };
        setCountryCode(code);
        hasPreference.current = true;
        setCurrencyState(preference.currency);
        savePreference(preference);
      })
      .catch(() => {
        if (!active || hasPreference.current) return;
        const preference: CurrencyPreference = { currency: 'EUR', source: 'auto' };
        hasPreference.current = true;
        setCurrencyState(preference.currency);
        savePreference(preference);
      });
    return () => {
      active = false;
    };
  }, []);

  const setCurrency = useCallback((nextCurrency: CurrencyCode) => {
    if (!isCurrencyCode(nextCurrency)) return;
    hasPreference.current = true;
    setCurrencyState(nextCurrency);
    savePreference({ currency: nextCurrency, source: 'manual' });
  }, []);

  const rate = cachedRates.rates[currency];
  const rateAvailable = currency === 'USD' || (Number.isFinite(rate) && rate > 0);

  const formatUsdPrice = useCallback((usdAmount: number) => formatCurrency(usdAmount, 'USD'), []);
  const formatPrice = useCallback((usdAmount: number) => {
    const converted = convertUsdAmount(usdAmount, currency, cachedRates.rates);
    if (converted === null) return formatCurrency(usdAmount, 'USD');
    if (currency === 'USD' || converted <= 0) return formatCurrency(converted, currency);
    return formatCurrency(roundDisplayPriceTo99(converted), currency, { fractionDigits: 2 });
  }, [currency, cachedRates.rates]);
  const toUsdAmount = useCallback((displayAmount: number) => {
    if (!Number.isFinite(displayAmount) || displayAmount < 0) return null;
    if (currency === 'USD') return displayAmount;
    const rate = cachedRates.rates[currency];
    return Number.isFinite(rate) && rate > 0 ? displayAmount / rate : null;
  }, [currency, cachedRates.rates]);

  const value = useMemo<CurrencyContextValue>(
    () => ({
      currency,
      countryCode,
      rateAvailable,
      rateUpdatedAt: cachedRates.updatedAt,
      rateStale: Boolean(cachedRates.stale),
      setCurrency,
      formatPrice,
      formatUsdPrice,
      toUsdAmount,
    }),
    [
      currency,
      countryCode,
      rateAvailable,
      cachedRates.updatedAt,
      cachedRates.stale,
      setCurrency,
      formatPrice,
      formatUsdPrice,
      toUsdAmount,
    ],
  );

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  const context = useContext(CurrencyContext);
  if (!context) throw new Error('useCurrency must be used within CurrencyProvider');
  return context;
}
