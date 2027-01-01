import { useEffect, useMemo, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Footer } from '../components/Footer';
import { Header } from '../components/Header';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { api, ApiError } from '../lib/api';
import { formatDateTime, formatPrice } from '../lib/format';
import type { Order, AuthUser } from '../types';

type AccountSection = 'overview' | 'orders' | 'partners' | 'settings';

interface PartnerData {
  profile: {
    partnerId: string;
    promoCode: string;
    status: 'active' | 'blocked';
    referralUrl: string;
    activatedAt: string;
  };
  tier: { code: string; name: string; percent: number };
  monthlyConfirmedOrders: number;
  nextTier: { name: string; required: number; remaining: number } | null;
  discountPercent: number;
  stats: { clicks: number; customers: number; orders: number; confirmedOrders: number };
  balance: {
    pending: number;
    available: number;
    paid: number;
    earned: number;
    payoutRequestAmount: number;
  };
  history: Array<{
    id: number;
    orderNumber: string;
    baseAmount: number;
    percent: number;
    amount: number;
    status: string;
    availableAt: string | null;
    createdAt: string;
  }>;
  payouts: Array<{
    id: number;
    amount: number;
    method: string;
    status: string;
    adminNote: string;
    requestedAt: string;
    processedAt: string | null;
  }>;
}

const ORDER_STATUS: Record<string, string> = {
  new: 'Новый',
  confirmed: 'Подтверждён',
  shipped: 'Отправлен',
  done: 'Выполнен',
  cancelled: 'Отменён / возврат',
};

const COMMISSION_STATUS: Record<string, string> = {
  pending: 'Ожидает',
  available: 'Доступно',
  paid: 'Выплачено',
  void: 'Аннулировано',
  reversed: 'Возврат комиссии',
};

const PAYOUT_STATUS: Record<string, string> = {
  requested: 'На рассмотрении',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  paid: 'Выплачена',
};

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function PasswordField({
  label,
  hint,
  ...inputProps
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="account-password-field">
      {label}
      <span className="account-password-field__control">
        <input {...inputProps} type={visible ? 'text' : 'password'} />
        <button
          className="account-password-field__toggle"
          type="button"
          aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
        </button>
      </span>
      {hint && <small>{hint}</small>}
    </label>
  );
}

function AccountFrame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="account-page">
        <div className="container account-page__inner">{children}</div>
      </main>
      <Footer />
    </>
  );
}

function AuthCard({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <AccountFrame>
      <section className="account-auth">
        <p className="account-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="account-auth__intro">{description}</p>
        {children}
      </section>
    </AccountFrame>
  );
}

export default function AccountPage() {
  const { user, checking, loginCustomer, logout, updateUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '') || '/account';
  const section: AccountSection = path.endsWith('/orders')
    ? 'orders'
    : path.endsWith('/partners')
      ? 'partners'
      : path.endsWith('/settings')
        ? 'settings'
        : 'overview';
  const isAuthRoute = ['/account/login', '/account/register', '/account/verify-email', '/account/forgot-password', '/account/reset-password'].includes(path);
  const [orders, setOrders] = useState<Order[]>([]);
  const [partner, setPartner] = useState<PartnerData | null>(null);
  const [partnerError, setPartnerError] = useState('');
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [form, setForm] = useState({ email: '', password: '', name: '', phone: '', currentPassword: '', newPassword: '' });
  const [email, setEmail] = useState('');
  const [payout, setPayout] = useState({ method: '', details: '' });
  const [payoutMessage, setPayoutMessage] = useState('');
  const query = useMemo(() => new URLSearchParams(location.search), [location.search]);

  usePageTitle(
    path === '/account/login' ? 'Вход · STEAL this'
      : path === '/account/register' ? 'Регистрация · STEAL this'
        : path.endsWith('/partners') ? 'STEAL this Partners'
          : 'Личный кабинет · STEAL this',
  );

  useEffect(() => {
    if (user?.role === 'customer') {
      setForm((current) => ({
        ...current,
        email: user.email ?? current.email,
        name: user.name ?? current.name,
        phone: user.phone ?? current.phone,
      }));
      setEmail(user.email ?? '');
    }
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'customer' || !['orders', 'overview'].includes(section)) return;
    let active = true;
    setLoading(true);
    api<{ orders: Order[] }>('/api/account/orders')
      .then((data) => { if (active) setOrders(data.orders); })
      .catch((cause) => { if (active) setError(messageOf(cause, 'Не удалось загрузить заказы.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, section]);

  useEffect(() => {
    if (user?.role !== 'customer' || section !== 'partners') return;
    let active = true;
    setLoading(true);
    setPartnerError('');
    api<{ partner: PartnerData }>('/api/account/partners')
      .then((data) => { if (active) setPartner(data.partner); })
      .catch((cause) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 404) setPartner(null);
        else setPartnerError(messageOf(cause, 'Не удалось загрузить партнёрскую панель.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, section]);

  const submit = async (event: FormEvent, action: () => Promise<void>) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setWorking(true);
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause, 'Не удалось выполнить запрос.'));
    } finally {
      setWorking(false);
    }
  };

  const login = async (event: FormEvent) => submit(event, async () => {
    await loginCustomer(form.email, form.password);
    navigate('/account', { replace: true });
  });

  const register = async (event: FormEvent) => submit(event, async () => {
    const data = await api<{ message: string }>('/api/account/register', {
      method: 'POST',
      body: JSON.stringify({ email: form.email, name: form.name, password: form.password }),
    });
    setEmail(form.email);
    setSuccess(data.message);
  });

  const resendVerification = async () => {
    setError('');
    setSuccess('');
    setWorking(true);
    try {
      const data = await api<{ message: string }>('/api/account/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: form.email }),
      });
      setEmail(form.email);
      setSuccess(data.message);
    } catch (cause) {
      setError(messageOf(cause, 'Не удалось повторно отправить письмо.'));
    } finally {
      setWorking(false);
    }
  };

  const verifyEmail = async (event: FormEvent) => submit(event, async () => {
    await api('/api/account/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token: query.get('token') ?? '' }),
    });
    setSuccess('Электронная почта подтверждена. Теперь можно войти в аккаунт.');
  });

  const requestEmailAction = (endpoint: string, value: string) => async (event: FormEvent) => submit(event, async () => {
    const data = await api<{ message: string }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ email: value }),
    });
    setSuccess(data.message);
  });

  const resetPassword = async (event: FormEvent) => submit(event, async () => {
    await api('/api/account/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token: query.get('token') ?? '', password: form.newPassword }),
    });
    setSuccess('Пароль обновлён. Войдите с новым паролем.');
  });

  const activatePartner = async () => {
    setWorking(true);
    setPartnerError('');
    try {
      const data = await api<{ partner: PartnerData }>('/api/account/partners/activate', { method: 'POST' });
      setPartner(data.partner);
    } catch (cause) {
      setPartnerError(messageOf(cause, 'Не удалось активировать партнёрский статус.'));
    } finally {
      setWorking(false);
    }
  };

  const refreshPartner = async () => {
    setLoading(true);
    try {
      const data = await api<{ partner: PartnerData }>('/api/account/partners');
      setPartner(data.partner);
      setPartnerError('');
    } catch (cause) {
      setPartnerError(messageOf(cause, 'Не удалось обновить партнёрскую панель.'));
    } finally {
      setLoading(false);
    }
  };

  const requestPayout = async (event: FormEvent) => submit(event, async () => {
    const data = await api<{ payout: { amount: number } }>('/api/account/partners/payouts', {
      method: 'POST',
      body: JSON.stringify(payout),
    });
    setPayoutMessage(`Заявка на ${formatPrice(data.payout.amount)} создана. Выплату обработает администратор вручную.`);
    setPayout({ method: '', details: '' });
    await refreshPartner();
  });

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(`${label} скопирован${label.endsWith('а') ? 'а' : ''}`, { variant: 'success' });
    } catch {
      showToast('Не удалось скопировать. Выделите текст вручную.', { variant: 'error' });
    }
  };

  if (path === '/account/verify-email') {
    return (
      <AuthCard eyebrow="Аккаунт" title="Подтверждение email" description="Подтвердите адрес, чтобы открыть личный кабинет и STEAL this Partners.">
        {!query.get('token') ? <div className="account-alert account-alert--error">В ссылке отсутствует токен подтверждения.</div> : null}
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}
        {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
        {!success && query.get('token') && (
          <form className="account-form" onSubmit={verifyEmail}>
            <button className="btn btn--dark btn--lg" disabled={working}>
              {working ? <Loader2 className="spin" size={18} /> : <ShieldCheck size={18} />}
              Подтвердить адрес
            </button>
          </form>
        )}
        {success && <Link className="btn btn--dark btn--lg" to="/account/login">Перейти ко входу <ArrowRight size={17} /></Link>}
      </AuthCard>
    );
  }

  if (path === '/account/login') {
    if (user?.role === 'customer') return <Navigate to="/account" replace />;
    return (
      <AuthCard eyebrow="Личный кабинет" title="С возвращением." description="Войдите, чтобы просматривать заказы и управлять аккаунтом.">
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}
        {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
        <form className="account-form" onSubmit={login}>
          <label>Email<input type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <PasswordField label="Пароль" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          <div className="account-form__row"><Link to="/account/forgot-password">Забыли пароль?</Link></div>
          <button className="btn btn--dark btn--lg" disabled={working}>{working ? <Loader2 className="spin" size={18} /> : null}Войти <ArrowRight size={17} /></button>
        </form>
        <p className="account-auth__switch">Впервые здесь? <Link to="/account/register">Создать аккаунт</Link></p>
      </AuthCard>
    );
  }

  if (path === '/account/register') {
    if (user?.role === 'customer') return <Navigate to="/account" replace />;
    return (
      <AuthCard eyebrow="Новый аккаунт" title="Создай свой профиль." description="Потребуются email и пароль. Мы отправим ссылку для подтверждения адреса.">
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}
        {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
        {error && form.email.includes('@') && (
          <button className="btn btn--ghost account-resend" type="button" onClick={() => void resendVerification()} disabled={working}>
            {working ? <Loader2 className="spin" size={17} /> : <RefreshCw size={17} />}
            Отправить письмо подтверждения ещё раз
          </button>
        )}
        {!success && (
          <form className="account-form" onSubmit={register}>
            <label>Имя<input autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} maxLength={100} /></label>
            <label>Email<input type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
            <PasswordField label="Пароль" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={12} maxLength={72} hint="Не менее 12 символов." />
            <button className="btn btn--dark btn--lg" disabled={working}>{working ? <Loader2 className="spin" size={18} /> : null}Зарегистрироваться <ArrowRight size={17} /></button>
          </form>
        )}
        <p className="account-auth__switch">Уже есть аккаунт? <Link to="/account/login">Войти</Link></p>
      </AuthCard>
    );
  }

  if (path === '/account/forgot-password') {
    return (
      <AuthCard eyebrow="Безопасность" title="Восстановление пароля." description="Укажите email аккаунта. Если он зарегистрирован, мы отправим ссылку для сброса пароля.">
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}
        {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
        <form className="account-form" onSubmit={requestEmailAction('/api/account/forgot-password', email)}>
          <label>Email<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <button className="btn btn--dark btn--lg" disabled={working}>{working ? <Loader2 className="spin" size={18} /> : null}Отправить ссылку <ArrowRight size={17} /></button>
        </form>
        <p className="account-auth__switch"><Link to="/account/login">Вернуться ко входу</Link></p>
      </AuthCard>
    );
  }

  if (path === '/account/reset-password') {
    return (
      <AuthCard eyebrow="Безопасность" title="Создайте новый пароль." description="Используйте не менее 12 символов. Ссылка действует ограниченное время и может быть использована один раз.">
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}
        {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
        {!success && (
          <form className="account-form" onSubmit={resetPassword}>
            <PasswordField label="Новый пароль" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required minLength={12} maxLength={72} />
            <button className="btn btn--dark btn--lg" disabled={working}>{working ? <Loader2 className="spin" size={18} /> : null}Обновить пароль <ArrowRight size={17} /></button>
          </form>
        )}
        {success && <Link className="btn btn--dark btn--lg" to="/account/login">Войти</Link>}
      </AuthCard>
    );
  }

  if (checking) {
    return <AccountFrame><div className="account-loading"><Loader2 className="spin" size={24} />Загружаем аккаунт…</div></AccountFrame>;
  }
  if (user?.role !== 'customer') return <Navigate to="/account/login" replace state={{ from: path }} />;
  if (isAuthRoute) return <Navigate to="/account" replace />;

  const sectionTitle = section === 'orders' ? 'Мои заказы' : section === 'partners' ? 'STEAL this Partners' : section === 'settings' ? 'Настройки аккаунта' : 'Обзор аккаунта';
  const confirmedOrders = orders.filter((order) => ['confirmed', 'shipped', 'done'].includes(order.status)).length;

  return (
    <AccountFrame>
      <div className="account-shell">
        <header className="account-heading">
          <div><p className="account-eyebrow">Личный кабинет</p><h1>{sectionTitle}</h1><p>Привет, {user.name || user.email}.</p></div>
          <button className="btn btn--ghost" onClick={async () => { await logout(); navigate('/', { replace: true }); }}><LogOut size={17} />Выйти</button>
        </header>
        <nav className="account-nav" aria-label="Разделы личного кабинета">
          <Link className={section === 'overview' ? 'is-active' : ''} to="/account">Обзор</Link>
          <Link className={section === 'orders' ? 'is-active' : ''} to="/account/orders">Мои заказы</Link>
          <Link className={section === 'partners' ? 'is-active' : ''} to="/account/partners">Partners</Link>
          <Link className={section === 'settings' ? 'is-active' : ''} to="/account/settings">Настройки</Link>
        </nav>

        {!user.emailVerified && (
          <div className="account-alert account-alert--warning">
            <span>Подтвердите email, чтобы активировать STEAL this Partners и использовать партнёрские промокоды.</span>
            <button type="button" onClick={() => {
              void api('/api/account/resend-verification', {
                method: 'POST',
                body: JSON.stringify({ email: user.email ?? '' }),
              }).then(() => showToast('Если аккаунт ещё не подтверждён, письмо отправлено.', { variant: 'success' }))
                .catch((cause) => showToast(messageOf(cause, 'Не удалось отправить письмо.'), { variant: 'error' }));
            }}>Отправить письмо ещё раз</button>
          </div>
        )}
        {error && <div className="account-alert account-alert--error" role="alert">{error}</div>}

        {section === 'overview' && (
          <div className="account-dashboard">
            <section className="account-welcome">
              <span className="account-welcome__icon"><UserRound size={22} /></span>
              <div><p className="account-eyebrow">Твой профиль</p><h2>{user.name || 'Добро пожаловать'}</h2><p>{user.email}</p></div>
              <Link to="/account/settings">Изменить данные <ArrowRight size={16} /></Link>
            </section>
            <div className="account-stats">
              <article><span>Заказы</span><b>{loading ? '—' : orders.length}</b><small>в истории аккаунта</small></article>
              <article><span>Подтверждены</span><b>{loading ? '—' : confirmedOrders}</b><small>включая отправленные и выполненные</small></article>
              <article><span>Email</span><b className="account-stat__text">{user.emailVerified ? 'Подтверждён' : 'Не подтверждён'}</b><small>{user.email}</small></article>
            </div>
            <section className="account-panel">
              <div><p className="account-eyebrow">STEAL this Partners</p><h2>Поделись стилем. Получай вознаграждение.</h2><p>Активируй партнёрский профиль, чтобы получить персональную ссылку и промокод.</p></div>
              <Link className="btn btn--dark" to="/account/partners">Открыть Partners <ArrowRight size={17} /></Link>
            </section>
            <section className="account-panel account-panel--orders">
              <div className="account-panel__head"><div><p className="account-eyebrow">Недавняя активность</p><h2>Последние заказы</h2></div><Link to="/account/orders">Все заказы <ArrowRight size={16} /></Link></div>
              <OrderList orders={orders.slice(0, 3)} loading={loading} />
            </section>
          </div>
        )}

        {section === 'orders' && (
          <section className="account-panel account-panel--orders">
            <p className="account-eyebrow">Покупки</p><h2>История заказов</h2>
            <OrderList orders={orders} loading={loading} />
          </section>
        )}

        {section === 'settings' && (
          <div className="account-settings">
            <section className="account-panel">
              <p className="account-eyebrow">Личные данные</p><h2>Профиль</h2>
              <form className="account-form account-form--grid" onSubmit={(event) => submit(event, async () => {
                const data = await api<{ user: AuthUser }>('/api/account/profile', {
                  method: 'PUT',
                  body: JSON.stringify({ name: form.name, phone: form.phone }),
                });
                updateUser({ ...user, ...data.user });
                setSuccess('Личные данные сохранены.');
              })}>
                <label>Имя<input autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
                <label>Email<input type="email" value={user.email ?? ''} readOnly /></label>
                <label>Телефон<input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
                <button className="btn btn--dark" disabled={working}>Сохранить данные</button>
              </form>
            </section>
            <section className="account-panel">
              <p className="account-eyebrow">Безопасность</p><h2>Изменить пароль</h2>
              <form className="account-form account-form--grid" onSubmit={(event) => submit(event, async () => {
                await api('/api/account/password', {
                  method: 'PUT',
                  body: JSON.stringify({ currentPassword: form.currentPassword, newPassword: form.newPassword }),
                });
                setForm({ ...form, currentPassword: '', newPassword: '' });
                setSuccess('Пароль обновлён. Другие активные сессии завершены.');
              })}>
                <PasswordField label="Текущий пароль" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} required />
                <PasswordField label="Новый пароль" autoComplete="new-password" minLength={12} maxLength={72} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} required hint="Не менее 12 символов." />
                <button className="btn btn--dark" disabled={working}>Обновить пароль</button>
              </form>
            </section>
            {success && <div className="account-alert account-alert--success" role="status">{success}</div>}
          </div>
        )}

        {section === 'partners' && (
          <PartnerSection
            user={user}
            partner={partner}
            error={partnerError}
            loading={loading}
            working={working}
            payout={payout}
            payoutMessage={payoutMessage}
            setPayout={setPayout}
            activate={activatePartner}
            refresh={refreshPartner}
            requestPayout={requestPayout}
            copyText={copyText}
          />
        )}
      </div>
    </AccountFrame>
  );
}

function OrderList({ orders, loading }: { orders: Order[]; loading: boolean }) {
  if (loading) return <div className="account-loading"><Loader2 className="spin" size={20} />Загружаем заказы…</div>;
  if (!orders.length) return <div className="account-empty"><p>Заказов пока нет.</p><Link to="/catalog">Перейти в каталог <ArrowRight size={16} /></Link></div>;
  return (
    <div className="account-order-list">
      {orders.map((order) => (
        <article className="account-order" key={order.id}>
          <div><b>{order.number}</b><small>{formatDateTime(order.createdAt)}</small></div>
          <span className={`account-order__status account-order__status--${order.status}`}>{ORDER_STATUS[order.status] ?? order.status}</span>
          <div className="account-order__items">{order.items.map((item) => `${item.productName}${item.quantity > 1 ? ` ×${item.quantity}` : ''}`).join(' · ')}</div>
          {order.discountAmount > 0 && <small className="account-order__discount">Промокод {order.promoCode}: −{formatPrice(order.discountAmount)}</small>}
          <b className="account-order__total">{formatPrice(order.total)}</b>
        </article>
      ))}
    </div>
  );
}

function PartnerSection({
  user,
  partner,
  error,
  loading,
  working,
  payout,
  payoutMessage,
  setPayout,
  activate,
  refresh,
  requestPayout,
  copyText,
}: {
  user: AuthUser;
  partner: PartnerData | null;
  error: string;
  loading: boolean;
  working: boolean;
  payout: { method: string; details: string };
  payoutMessage: string;
  setPayout: (value: { method: string; details: string }) => void;
  activate: () => void;
  refresh: () => void;
  requestPayout: (event: FormEvent) => void;
  copyText: (label: string, value: string) => void;
}) {
  const [activationError, setActivationError] = useState('');
  const activateWithError = async () => {
    try { await activate(); } catch (cause) { setActivationError(messageOf(cause, 'Не удалось активировать профиль.')); }
  };
  return (
    <section className="partner-page">
      <header className="partner-hero">
        <div><p className="account-eyebrow">Партнёрская программа</p><h2>STEAL this <span>Partners</span></h2><p className="partner-hero__tagline">Share the style. Get rewarded.</p></div>
        <span className="partner-hero__mark">ST<br />P.</span>
      </header>
      {error && <div className="account-alert account-alert--error">{error}</div>}
      {loading && !partner && <div className="account-loading"><Loader2 className="spin" size={20} />Загружаем данные…</div>}
      {!loading && !partner && (
        <section className="account-panel partner-activate">
          <p className="account-eyebrow">Начни делиться</p><h3>Активируй партнёрский статус</h3>
          <p>Получишь уникальный ID, персональный промокод со скидкой для новых покупателей и реферальную ссылку.</p>
          {!user.emailVerified && <div className="account-alert account-alert--warning">Сначала подтверди email, чтобы активировать профиль партнёра.</div>}
          {activationError && <div className="account-alert account-alert--error">{activationError}</div>}
          <button className="btn btn--dark btn--lg" onClick={() => void activateWithError()} disabled={working || !user.emailVerified}>
            {working ? <Loader2 className="spin" size={18} /> : null}Активировать партнёрский статус <ArrowRight size={17} />
          </button>
        </section>
      )}
      {partner && (
        <>
          {partner.profile.status === 'blocked' && <div className="account-alert account-alert--error">Партнёрский профиль заблокирован. Промокод и выплаты временно недоступны; обратитесь в поддержку.</div>}
          <div className="partner-code-grid">
            <article className="partner-code-card"><span>Твой партнёрский ID</span><b>{partner.profile.partnerId}</b><button onClick={() => void copyText('ID', partner.profile.partnerId)}><Copy size={15} />Копировать</button></article>
            <article className="partner-code-card"><span>Персональный промокод · скидка {partner.discountPercent}%</span><b>{partner.profile.promoCode}</b><button onClick={() => void copyText('Промокод', partner.profile.promoCode)}><Copy size={15} />Копировать</button></article>
            <article className="partner-code-card partner-code-card--link"><span>Реферальная ссылка</span><b title={partner.profile.referralUrl}>{partner.profile.referralUrl}</b><div><button onClick={() => void copyText('Ссылка', partner.profile.referralUrl)}><Copy size={15} />Копировать</button><a href={partner.profile.referralUrl} target="_blank" rel="noreferrer" aria-label="Открыть реферальную ссылку"><ExternalLink size={16} /></a></div></article>
          </div>
          <div className="partner-level-card">
            <div className="partner-level-card__top"><div><span className="partner-level-badge">{partner.tier.name}</span><p>Текущая комиссия</p><strong>{partner.tier.percent}%</strong></div><button className="icon-button" onClick={refresh} aria-label="Обновить статистику"><RefreshCw size={17} /></button></div>
            {partner.nextTier ? (
              <div className="partner-progress"><div className="partner-progress__text"><b>{partner.tier.name} → {partner.nextTier.name}</b><span>{partner.monthlyConfirmedOrders} / {partner.nextTier.required} подтверждённых заказов в этом месяце</span></div><div className="partner-progress__track"><i style={{ width: `${Math.min(100, (partner.monthlyConfirmedOrders / partner.nextTier.required) * 100)}%` }} /></div><small>Осталось {partner.nextTier.remaining} подтверждённых заказ(ов) до следующего уровня.</small></div>
            ) : <p className="partner-gold-note">GOLD — максимальный уровень этого месяца.</p>}
          </div>
          <div className="partner-metrics">
            <article><span>Переходы по ссылке</span><b>{partner.stats.clicks}</b></article>
            <article><span>Привлечённые покупатели</span><b>{partner.stats.customers}</b></article>
            <article><span>Заказы / подтверждены</span><b>{partner.stats.orders} / {partner.stats.confirmedOrders}</b></article>
          </div>
          <div className="partner-balance-grid">
            <article><span>Ожидают завершения и срока возврата</span><b>{formatPrice(partner.balance.pending)}</b></article>
            <article><span>Доступно к выплате</span><b>{formatPrice(partner.balance.available)}</b></article>
            <article><span>Уже выплачено</span><b>{formatPrice(partner.balance.paid)}</b></article>
            <article><span>Всего заработано</span><b>{formatPrice(partner.balance.earned)}</b></article>
          </div>
          <section className="account-panel partner-payout">
            <p className="account-eyebrow">Ручные выплаты</p><h3>Запросить выплату</h3>
            <p>Заявка создаётся на доступную сумму. Администратор проверит реквизиты и отметит фактическую выплату. Автоматические платежи не выполняются.</p>
            {payoutMessage && <div className="account-alert account-alert--success" role="status">{payoutMessage}</div>}
            <form className="account-form account-form--grid" onSubmit={requestPayout}>
              <label>Способ выплаты<input value={payout.method} onChange={(e) => setPayout({ ...payout, method: e.target.value })} placeholder="Например, банковский перевод" required maxLength={40} /></label>
              <label>Реквизиты для выплаты<textarea value={payout.details} onChange={(e) => setPayout({ ...payout, details: e.target.value })} placeholder="Укажите реквизиты для ручной обработки" required minLength={5} maxLength={500} /></label>
              <button className="btn btn--dark" disabled={working || partner.profile.status !== 'active' || partner.balance.payoutRequestAmount <= 0}>{working ? <Loader2 className="spin" size={18} /> : null}Отправить заявку · {formatPrice(partner.balance.payoutRequestAmount)}</button>
            </form>
          </section>
          <section className="account-panel">
            <p className="account-eyebrow">Начисления</p><h3>История комиссий</h3>
            {!partner.history.length ? <p className="partner-empty">Начисления появятся после подтверждения реферальных заказов.</p> : (
              <div className="partner-history">{partner.history.map((item) => <article key={item.id}><div><b>{item.orderNumber}</b><small>{formatDateTime(item.createdAt)} · база {formatPrice(item.baseAmount)} · {item.percent}%</small></div><span>{COMMISSION_STATUS[item.status] ?? item.status}</span><strong>{formatPrice(item.amount)}</strong></article>)}</div>
            )}
          </section>
          <section className="account-panel">
            <p className="account-eyebrow">Выплаты</p><h3>История заявок</h3>
            {!partner.payouts.length ? <p className="partner-empty">Заявок на выплату пока нет.</p> : (
              <div className="partner-history">{partner.payouts.map((item) => <article key={item.id}><div><b>Заявка #{item.id}</b><small>{formatDateTime(item.requestedAt)} · {item.method}{item.adminNote ? ` · ${item.adminNote}` : ''}</small></div><span>{PAYOUT_STATUS[item.status] ?? item.status}</span><strong>{formatPrice(item.amount)}</strong></article>)}</div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
