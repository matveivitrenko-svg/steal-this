import { CURRENCY_OPTIONS } from '../../shared/currency.js';
import { useCurrency } from '../context/CurrencyContext';
import { cx } from '../lib/format';

interface CurrencySwitcherProps {
  compact?: boolean;
}

export function CurrencySwitcher({ compact = false }: CurrencySwitcherProps) {
  const { currency, setCurrency, rateAvailable } = useCurrency();

  return (
    <label className={cx('currency-switcher', compact && 'currency-switcher--compact')}>
      <span className="currency-switcher__label">Валюта</span>
      <select
        aria-label="Валюта цен"
        data-testid="currency-select"
        value={currency}
        onChange={(event) => setCurrency(event.target.value as (typeof CURRENCY_OPTIONS)[number]['code'])}
      >
        {CURRENCY_OPTIONS.map((option) => (
          <option key={option.code} value={option.code}>
            {option.label}
          </option>
        ))}
      </select>
      {!rateAvailable && currency !== 'USD' && (
        <span className="currency-switcher__notice" role="status">
          Курс временно недоступен — цены показаны в USD
        </span>
      )}
    </label>
  );
}
