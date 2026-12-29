import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bitcoin,
  Check,
  Copy,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react';
import { MAX_ITEM_QUANTITY, useCart } from '../context/CartContext';
import { useCurrency } from '../context/CurrencyContext';
import { useStore } from '../context/StoreContext';
import { useDialog } from '../hooks/useDialog';
import { api, ApiError } from '../lib/api';
import {
  TELEGRAM_MANAGER_LABEL,
  TELEGRAM_MANAGER_URL,
} from '../lib/contacts';
import { cx, formatCount } from '../lib/format';
import type { DeliveryMethod, OrderReceipt, PaymentMethod } from '../types';

type Step = 'cart' | 'checkout' | 'success';

const CRYPTO_WALLETS = [
  {
    id: 'bep20',
    network: 'Bep20',
    address: '0xb6426dd2bbe0d73b0709732b0e1e93674a451365',
  },
  {
    id: 'trc20',
    network: 'TRC20',
    address: 'TLVu7ZbNJJrsRxQmjF9hQhmaKBWrjbsVaw',
  },
  {
    id: 'erc20',
    network: 'Erc20',
    address: '0xb6426dd2bbe0d73b0709732b0e1e93674a451365',
  },
] as const;

interface CheckoutForm {
  name: string;
  phone: string;
  email: string;
  deliveryMethod: DeliveryMethod;
  city: string;
  address: string;
  comment: string;
  paymentMethod: PaymentMethod;
  consent: boolean;
}

const EMPTY_FORM: CheckoutForm = {
  name: '',
  phone: '',
  email: '',
  deliveryMethod: 'courier',
  city: '',
  address: '',
  comment: '',
  paymentMethod: 'crypto',
  consent: false,
};

export function CartDrawer() {
  const {
    items,
    count,
    subtotal,
    isOpen,
    closeCart,
    updateQuantity,
    removeItem,
    clearCart,
  } = useCart();
  const { shipping, refreshStore } = useStore();
  const { formatPrice, formatUsdPrice } = useCurrency();
  const navigate = useNavigate();

  const drawerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>('cart');
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [copiedWallet, setCopiedWallet] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const handleClose = useCallback(() => {
    if (submitting) return;
    closeCart();
    setStep('cart');
    setErrors({});
    setSubmitError(null);
  }, [submitting, closeCart]);

  useDialog(drawerRef, isOpen, handleClose);

  useEffect(() => {
    if (isOpen) void refreshStore({ silent: true });
  }, [isOpen, refreshStore]);

  useEffect(() => {
    if (isOpen && step === 'cart' && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [step, isOpen]);

  if (!isOpen) return null;

  const freeFrom = shipping.freeFrom;
  const remaining = Math.max(0, freeFrom - subtotal);
  const progress = Math.min(100, Math.round((subtotal / freeFrom) * 100));
  const shippingCost = subtotal >= freeFrom ? 0 : shipping.cost;
  const total = subtotal + shippingCost;
  const cryptoTotal = receipt?.total ?? total;

  const updateField = <K extends keyof CheckoutForm>(key: K, value: CheckoutForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSubmitError(null);
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key as string];
        return next;
      });
    }
  };

  const goToCheckout = () => {
    if (items.length === 0) return;
    setStep('checkout');
    setSubmitError(null);
    setErrors({});
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  const goToCart = () => {
    setStep('cart');
    setSubmitError(null);
    setErrors({});
  };

  const copyAddress = async (walletId: string, address: string) => {
    const fallbackCopy = () => {
      const textarea = document.createElement('textarea');
      textarea.value = address;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    };

    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(address);
          copied = true;
        } catch {
          copied = fallbackCopy();
        }
      } else {
        copied = fallbackCopy();
      }
      if (!copied) throw new Error('copy failed');
      setCopiedWallet(walletId);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedWallet(null), 2000);
    } catch {
      setCopiedWallet(null);
    }
  };

  const cryptoWallets = (
    <div className="crypto-wallets" data-testid="crypto-wallets">
      {CRYPTO_WALLETS.map((wallet) => (
        <div key={wallet.id} className="crypto-wallet" data-testid={`wallet-${wallet.id}`}>
          <span className="crypto-wallet__net">{wallet.network}</span>
          <code className="crypto-wallet__address">{wallet.address}</code>
          <button
            type="button"
            className="crypto-wallet__copy"
            onClick={() => void copyAddress(wallet.id, wallet.address)}
            aria-label={`Скопировать адрес ${wallet.network}`}
          >
            {copiedWallet === wallet.id ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Copy size={15} aria-hidden="true" />
            )}
            {copiedWallet === wallet.id ? 'Скопировано' : 'Копировать'}
          </button>
        </div>
      ))}
      <p className="crypto-wallets__note">
        Переведите точную сумму заказа {formatUsdPrice(cryptoTotal)} в USDT в выбранной сети.
        Отображаемые цены могут быть показаны в другой валюте. После оплаты пришлите чек менеджеру
        в Telegram{' '}
        <a href={TELEGRAM_MANAGER_URL} target="_blank" rel="noopener noreferrer">
          {TELEGRAM_MANAGER_LABEL}
        </a>
        .
      </p>
    </div>
  );

  const validate = (): Record<string, string> => {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = 'Укажите имя и фамилию.';
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) next.phone = 'Укажите телефон с кодом страны, например +7 700 000-00-00.';
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = 'Проверьте адрес электронной почты.';
    if (form.city.trim().length < 2) next.city = 'Укажите город.';
    if (form.address.trim().length < 4) next.address = 'Укажите улицу, дом и квартиру.';
    if (form.comment.trim().length > 500) next.comment = 'Не более 500 символов.';
    if (!form.consent) next.consent = 'Нужно согласие на обработку данных.';
    return next;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLockRef.current) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    setSubmitError(null);
    if (Object.keys(nextErrors).length > 0) {
      window.requestAnimationFrame(() => {
        drawerRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      });
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const data = await api<{ order: OrderReceipt }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customer: {
            name: form.name.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            deliveryMethod: form.deliveryMethod,
            city: form.city.trim(),
            address: form.address.trim(),
            comment: form.comment.trim(),
            paymentMethod: form.paymentMethod,
            consent: form.consent,
          },
          items: items.map((item) => ({
            productId: item.productId,
            size: item.size,
            color: item.color,
            quantity: item.quantity,
          })),
        }),
      });
      setReceipt(data.order);
      clearCart();
      setForm(EMPTY_FORM);
      setErrors({});
      setStep('success');
      void refreshStore({ silent: true });
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message);
        if (error.fields) {
          const customerErrors: Record<string, string> = {};
          for (const key of Object.keys(EMPTY_FORM)) {
            if (error.fields[key]) customerErrors[key] = error.fields[key];
          }
          if (Object.keys(customerErrors).length > 0) setErrors(customerErrors);
        }
        if (error.status === 409) void refreshStore({ silent: true });
      } else {
        setSubmitError('Не удалось оформить заказ. Попробуйте ещё раз.');
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const title =
    step === 'cart' ? 'Корзина' : step === 'checkout' ? 'Оформление заказа' : 'Заказ принят';

  return createPortal(
    <div className="cart-layer">
      <div className="drawer-backdrop" onMouseDown={handleClose} />
      <aside
        ref={drawerRef}
        className="cart-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        tabIndex={-1}
      >
        <header className="cart-drawer__head">
          <div className="cart-drawer__title-wrap">
            {step === 'checkout' && (
              <button type="button" className="icon-button" aria-label="Вернуться в корзину" onClick={goToCart}>
                <ArrowLeft size={21} aria-hidden="true" />
              </button>
            )}
            <h2 id="cart-title" className="cart-drawer__title">
              {title}
              {step === 'cart' && count > 0 && <span>{count}</span>}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button cart-drawer__close"
            aria-label="Закрыть корзину"
            onClick={handleClose}
            disabled={submitting}
            data-autofocus
          >
            <X size={23} aria-hidden="true" />
          </button>
        </header>

        <div ref={bodyRef} className="cart-drawer__body">
          {step === 'cart' &&
            (items.length === 0 ? (
              <div className="cart-empty">
                <span className="cart-empty__icon" aria-hidden="true">
                  <ShoppingBag size={30} strokeWidth={1.6} />
                </span>
                <h3>В корзине пока пусто</h3>
                <p>Самое время это исправить — в каталоге уже ждут хорошие вещи.</p>
                <button
                  type="button"
                  className="btn btn--dark"
                  onClick={() => {
                    handleClose();
                    navigate('/catalog');
                  }}
                >
                  Перейти в каталог
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <ul className="cart-items" aria-label="Товары в корзине">
                  {items.map((item) => (
                    <li key={item.key} className="cart-item">
                      <img
                        src={item.image}
                        alt={item.name}
                        width={800}
                        height={1000}
                        loading="lazy"
                        className="cart-item__img"
                      />
                      <div className="cart-item__body">
                        <div className="cart-item__top">
                          <h3>{item.name}</h3>
                          <button
                            type="button"
                            className="cart-item__remove"
                            aria-label={`Удалить «${item.name}» из корзины`}
                            onClick={() => removeItem(item.key)}
                          >
                            <X size={17} aria-hidden="true" />
                          </button>
                        </div>
                        {(item.color || item.size) && (
                          <p className="cart-item__meta">
                            {item.color && (
                              <>
                                Цвет: <b>{item.color}</b>
                              </>
                            )}
                            {item.color && item.size && ' · '}
                            {item.size && (
                              <>
                                Размер: <b>{item.size}</b>
                              </>
                            )}
                          </p>
                        )}
                        <div className="cart-item__bottom">
                          <div className="qty" aria-label="Количество">
                            <button
                              type="button"
                              aria-label="Уменьшить количество"
                              onClick={() => updateQuantity(item.key, item.quantity - 1)}
                            >
                              <Minus size={15} aria-hidden="true" />
                            </button>
                            <span aria-live="polite">{item.quantity}</span>
                            <button
                              type="button"
                              aria-label="Увеличить количество"
                              onClick={() => updateQuantity(item.key, item.quantity + 1)}
                              disabled={item.quantity >= MAX_ITEM_QUANTITY}
                            >
                              <Plus size={15} aria-hidden="true" />
                            </button>
                          </div>
                          <span className="cart-item__price">
                            {formatPrice(item.price * item.quantity)}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="cart-shipping">
                  {remaining > 0 ? (
                    <p>
                      До бесплатной доставки ещё <b>{formatPrice(remaining)}</b>
                    </p>
                  ) : (
                    <p>
                      <b>Доставка по СНГ — бесплатно</b>
                    </p>
                  )}
                  <div
                    className="cart-shipping__bar"
                    role="progressbar"
                    aria-label="Прогресс до бесплатной доставки"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                  >
                    <span style={{ width: `${progress}%` }} />
                  </div>
                </div>
              </>
            ))}

          {step === 'checkout' && (
            <form id="checkout-form" className="checkout-form" onSubmit={handleSubmit} noValidate>
              <section className="checkout-section">
                <h3 className="checkout-section__title">
                  <span>01</span> Контактные данные
                </h3>
                <div className="checkout-grid">
                  <label className={cx('field', errors.name && 'has-error')}>
                    <span className="field__label">Имя и фамилия *</span>
                    <input
                      className="input"
                      type="text"
                      value={form.name}
                      onChange={(event) => updateField('name', event.target.value)}
                      placeholder="Анна Иванова"
                      autoComplete="name"
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? 'err-name' : undefined}
                    />
                    {errors.name && (
                      <span className="field__error" id="err-name">
                        {errors.name}
                      </span>
                    )}
                  </label>
                  <label className={cx('field', errors.phone && 'has-error')}>
                    <span className="field__label">Телефон *</span>
                    <input
                      className="input"
                      type="tel"
                      value={form.phone}
                      onChange={(event) => updateField('phone', event.target.value)}
                      placeholder="+7 700 000-00-00"
                      autoComplete="tel"
                      aria-invalid={Boolean(errors.phone)}
                      aria-describedby={errors.phone ? 'err-phone' : undefined}
                    />
                    {errors.phone && (
                      <span className="field__error" id="err-phone">
                        {errors.phone}
                      </span>
                    )}
                  </label>
                </div>
                <label className={cx('field', errors.email && 'has-error')}>
                  <span className="field__label">Email (необязательно)</span>
                  <input
                    className="input"
                    type="email"
                    value={form.email}
                    onChange={(event) => updateField('email', event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'err-email' : undefined}
                  />
                  {errors.email && (
                    <span className="field__error" id="err-email">
                      {errors.email}
                    </span>
                  )}
                </label>
              </section>

              <section className="checkout-section">
                <h3 className="checkout-section__title">
                  <span>02</span> Доставка
                </h3>
                <div className="checkout-note">
                  <Truck size={18} aria-hidden="true" />
                  <p>
                    Доставка по всему СНГ — 1–14 дней.{' '}
                    {subtotal >= freeFrom
                      ? 'Для вашего заказа — бесплатно.'
                      : `Стоимость доставки — ${formatPrice(shipping.cost)}, бесплатно при заказе от ${formatPrice(freeFrom)}.`}
                  </p>
                </div>

                <div className="checkout-grid">
                  <label className={cx('field', errors.city && 'has-error')}>
                    <span className="field__label">Город *</span>
                    <input
                      className="input"
                      type="text"
                      value={form.city}
                      onChange={(event) => updateField('city', event.target.value)}
                      placeholder="Ваш город"
                      autoComplete="address-level2"
                      aria-invalid={Boolean(errors.city)}
                    />
                    {errors.city && <span className="field__error">{errors.city}</span>}
                  </label>
                  <label className={cx('field', errors.address && 'has-error')}>
                    <span className="field__label">Адрес доставки *</span>
                    <input
                      className="input"
                      type="text"
                      value={form.address}
                      onChange={(event) => updateField('address', event.target.value)}
                      placeholder="Улица, дом, квартира"
                      autoComplete="street-address"
                      aria-invalid={Boolean(errors.address)}
                    />
                    {errors.address && <span className="field__error">{errors.address}</span>}
                  </label>
                </div>

                <label className={cx('field', errors.comment && 'has-error')}>
                  <span className="field__label">Комментарий к заказу</span>
                  <textarea
                    className="input textarea"
                    rows={3}
                    value={form.comment}
                    onChange={(event) => updateField('comment', event.target.value)}
                    placeholder="Удобное время звонка, пожелания к доставке"
                    maxLength={500}
                    aria-invalid={Boolean(errors.comment)}
                  />
                  {errors.comment && <span className="field__error">{errors.comment}</span>}
                </label>
              </section>

              <section className="checkout-section">
                <h3 className="checkout-section__title">
                  <span>03</span> Оплата
                </h3>
                <div
                  className="radio-cards radio-cards--stack payment-options"
                  role="radiogroup"
                  aria-label="Способ оплаты"
                >
                  <div
                    className={cx(
                      'radio-card pay-option',
                      form.paymentMethod === 'crypto' && 'is-active',
                    )}
                    data-testid="payment-crypto"
                  >
                    <label className="pay-option__label">
                      <input
                        type="radio"
                        name="paymentMethod"
                        value="crypto"
                        className="pay-option__radio"
                        checked={form.paymentMethod === 'crypto'}
                        onChange={() => updateField('paymentMethod', 'crypto')}
                      />
                      <Bitcoin size={20} aria-hidden="true" />
                      <span>
                        <b>Крипта</b>
                        <small>Bep20 · TRC20 · Erc20 — переведите на кошелёк ниже</small>
                      </span>
                    </label>
                    {form.paymentMethod === 'crypto' && cryptoWallets}
                  </div>

                  <div
                    className={cx(
                      'radio-card pay-option',
                      form.paymentMethod === 'card' && 'is-active',
                    )}
                    data-testid="payment-card"
                  >
                    <label className="pay-option__label">
                      <input
                        type="radio"
                        name="paymentMethod"
                        value="card"
                        className="pay-option__radio"
                        checked={form.paymentMethod === 'card'}
                        onChange={() => updateField('paymentMethod', 'card')}
                      />
                      <CreditCard size={20} aria-hidden="true" />
                      <span>
                        <b>Карта, рассрочка или подарочная карта</b>
                        <small>Оплата через менеджера в Telegram</small>
                      </span>
                    </label>
                    <div className="pay-card-details" onClick={() => updateField('paymentMethod', 'card')}>
                      <p>
                        Для оплаты картой, рассрочкой или подарочной картой напишите менеджеру в
                        Telegram:
                      </p>
                      <a
                        className="pay-telegram-link"
                        href={TELEGRAM_MANAGER_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="payment-card-link"
                        onClick={() => updateField('paymentMethod', 'card')}
                      >
                        <Send size={16} aria-hidden="true" />
                        {TELEGRAM_MANAGER_LABEL}
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </div>
              </section>

              <div className={cx('checkbox-row', errors.consent && 'has-error')}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={form.consent}
                    onChange={(event) => updateField('consent', event.target.checked)}
                    aria-invalid={Boolean(errors.consent)}
                  />
                  <span className="checkbox__box" aria-hidden="true">
                    <Check size={13} strokeWidth={3} />
                  </span>
                  <span>
                    Согласен с{' '}
                    <Link to="/privacy" onClick={handleClose}>
                      политикой конфиденциальности
                    </Link>{' '}
                    и обработкой персональных данных
                  </span>
                </label>
                {errors.consent && <p className="field__error">{errors.consent}</p>}
              </div>
            </form>
          )}

          {step === 'success' && receipt && (
            <div className="cart-success">
              <span className="cart-success__icon" aria-hidden="true">
                <Check size={32} strokeWidth={2.4} />
              </span>
              <p className="eyebrow">Заказ оформлен</p>
              <h3>Спасибо! Заказ {receipt.number} принят.</h3>
              <p className="cart-success__text">
                {receipt.paymentMethod === 'card'
                  ? 'Чтобы оплатить картой, рассрочкой или подарочной картой, напишите менеджеру в Telegram — он подтвердит заказ и пришлёт удобный способ оплаты.'
                  : 'Переведите точную сумму заказа в криптовалюте по реквизитам ниже и пришлите чек менеджеру в Telegram. Мы свяжемся с вами, чтобы подтвердить заказ.'}
              </p>
              {receipt.paymentMethod === 'card' ? (
                <a
                  className="pay-telegram-link cart-success__pay-link"
                  href={TELEGRAM_MANAGER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Send size={16} aria-hidden="true" />
                  {TELEGRAM_MANAGER_LABEL}
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              ) : (
                cryptoWallets
              )}
              <dl className="cart-success__summary">
                <div>
                  <dt>Номер заказа</dt>
                  <dd>{receipt.number}</dd>
                </div>
                <div>
                  <dt>Товары</dt>
                  <dd>{formatPrice(receipt.subtotal)}</dd>
                </div>
                <div>
                  <dt>Доставка</dt>
                  <dd>{receipt.shipping === 0 ? 'Бесплатно' : formatPrice(receipt.shipping)}</dd>
                </div>
                <div className="cart-success__total">
                  <dt>Итого</dt>
                  <dd>{formatPrice(receipt.total)}</dd>
                </div>
              </dl>
              <button type="button" className="btn btn--dark btn--lg cart-success__btn" onClick={handleClose}>
                Продолжить покупки
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {step === 'cart' && items.length > 0 && (
          <footer className="cart-drawer__foot">
            <div className="cart-total">
              <span>Товары ({formatCount(count, ['товар', 'товара', 'товаров'])})</span>
              <b>{formatPrice(subtotal)}</b>
            </div>
            <p className="cart-total__note">Доставка рассчитывается при оформлении</p>
            <button type="button" className="btn btn--dark btn--lg cart-drawer__submit" onClick={goToCheckout}>
              Оформить заказ
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <p className="cart-secure">
              <ShieldCheck size={15} aria-hidden="true" />
              Оплата криптой или через менеджера · возврат и обмен 1 месяц
            </p>
          </footer>
        )}

        {step === 'checkout' && (
          <footer className="cart-drawer__foot">
            <dl className="checkout-summary">
              <div>
                <dt>Товары ({formatCount(count, ['товар', 'товара', 'товаров'])})</dt>
                <dd>{formatPrice(subtotal)}</dd>
              </div>
              <div>
                <dt>Доставка</dt>
                <dd>{shippingCost === 0 ? 'Бесплатно' : formatPrice(shippingCost)}</dd>
              </div>
              <div className="checkout-summary__total">
                <dt>Итого</dt>
                <dd>{formatPrice(total)}</dd>
              </div>
            </dl>
            {submitError && (
              <div className="alert alert--error checkout-error" role="alert">
                {submitError}
              </div>
            )}
            <button
              type="submit"
              form="checkout-form"
              className="btn btn--lg cart-drawer__submit cart-drawer__submit--purchase"
              disabled={submitting || items.length === 0}
              aria-busy={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 size={18} className="spin" aria-hidden="true" />
                  Оформляем заказ…
                </>
              ) : (
                <>
                  <ShoppingBag size={19} aria-hidden="true" />
                  Приобрести
                  <span className="cart-drawer__submit-price">{formatPrice(total)}</span>
                </>
              )}
            </button>
            <button type="button" className="cart-back-link" onClick={goToCart} disabled={submitting}>
              <ArrowLeft size={15} aria-hidden="true" />
              Вернуться в корзину
            </button>
          </footer>
        )}
      </aside>
    </div>,
    document.body,
  );
}
