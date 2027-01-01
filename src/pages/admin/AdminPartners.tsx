import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Loader2, RefreshCw, Search, ShieldBan, UsersRound } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';
import { cx, formatDateTime, formatPrice } from '../../lib/format';

interface PartnerRow {
  id: number;
  partnerId: string;
  promoCode: string;
  email: string;
  name: string;
  status: 'active' | 'blocked';
  clicks: number;
  orders: number;
  confirmedOrders: number;
  pendingCommissions: number;
  availableCommissions: number;
  activatedAt: string;
}

interface Settings {
  discountPercent: number;
  starterMin: number;
  starterMax: number;
  starterPercent: number;
  silverMin: number;
  silverMax: number;
  silverPercent: number;
  goldMin: number;
  goldPercent: number;
  commissionHoldDays: number;
  minPayoutAmount: number;
}

interface PartnerDetail extends PartnerRow {
  profile: { referralUrl: string };
  tier: { name: string; percent: number };
  monthlyConfirmedOrders: number;
  stats: { clicks: number; customers: number; orders: number; confirmedOrders: number };
  balance: { pending: number; available: number; paid: number; earned: number };
  history: Array<{ id: number; orderNumber: string; amount: number; percent: number; status: string; createdAt: string }>;
  referralOrders: Array<{ id: number; number: string; customerName: string; email: string; subtotal: number; discountAmount: number; total: number; status: string; createdAt: string }>;
  payouts: Array<{ id: number; amount: number; method: string; details: string; status: string; adminNote: string; requestedAt: string; processedAt: string | null }>;
}

interface PayoutRow {
  id: number;
  amount: number;
  method: string;
  details: string;
  status: 'requested' | 'approved' | 'rejected' | 'paid';
  adminNote: string;
  requestedAt: string;
  partnerProfileId: number;
  partnerId: string;
  promoCode: string;
  email: string;
  name: string;
}

const EMPTY_SETTINGS: Settings = {
  discountPercent: 5,
  starterMin: 1,
  starterMax: 4,
  starterPercent: 5,
  silverMin: 5,
  silverMax: 9,
  silverPercent: 7,
  goldMin: 10,
  goldPercent: 8,
  commissionHoldDays: 30,
  minPayoutAmount: 1,
};

const PAYOUT_LABEL: Record<PayoutRow['status'], string> = {
  requested: 'Ожидает',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  paid: 'Выплачена',
};

export default function AdminPartners() {
  usePageTitle('STEAL this Partners · Админ-панель');
  const { showToast } = useToast();
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [settings, setSettings] = useState(EMPTY_SETTINGS);
  const [selected, setSelected] = useState<PartnerDetail | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [tab, setTab] = useState<'partners' | 'payouts' | 'settings'>('partners');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [partnerData, payoutData, settingsData] = await Promise.all([
        api<{ partners: PartnerRow[] }>(`/api/admin/partners?q=${encodeURIComponent(search)}`),
        api<{ payouts: PayoutRow[] }>('/api/admin/partner-payouts'),
        api<{ settings: { discountPercent: number; tiers: { starter: { min: number; max: number; percent: number }; silver: { min: number; max: number; percent: number }; gold: { min: number; percent: number } }; commissionHoldDays: number; minPayoutAmount: number } }>('/api/admin/partners/settings'),
      ]);
      setPartners(partnerData.partners);
      setPayouts(payoutData.payouts);
      const tiers = settingsData.settings.tiers;
      setSettings({
        discountPercent: settingsData.settings.discountPercent,
        starterMin: tiers.starter.min,
        starterMax: tiers.starter.max,
        starterPercent: tiers.starter.percent,
        silverMin: tiers.silver.min,
        silverMax: tiers.silver.max,
        silverPercent: tiers.silver.percent,
        goldMin: tiers.gold.min,
        goldPercent: tiers.gold.percent,
        commissionHoldDays: settingsData.settings.commissionHoldDays,
        minPayoutAmount: settingsData.settings.minPayoutAmount,
      });
      setError('');
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить партнёрскую программу.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [search]);

  useEffect(() => { void load(); }, [load]);

  const loadDetail = async (id: number) => {
    setSaving(true);
    try {
      const data = await api<{ partner: PartnerDetail }>(`/api/admin/partners/${id}`);
      setSelected(data.partner);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Не удалось загрузить партнёра.', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setSettingsMessage('');
    try {
      await api('/api/admin/partners/settings', { method: 'PUT', body: JSON.stringify(settings) });
      setSettingsMessage('Условия сохранены и применяются к новым подтверждённым заказам.');
      showToast('Настройки Partners сохранены', { variant: 'success' });
    } catch (cause) {
      const message = cause instanceof ApiError
        ? Object.entries(cause.fields ?? {}).map(([key, value]) => `${key}: ${value}`).join(' · ') || cause.message
        : cause instanceof Error ? cause.message : 'Не удалось сохранить условия.';
      setSettingsMessage(message);
      showToast(message, { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const updatePartnerStatus = async (row: PartnerRow | PartnerDetail) => {
    const status = row.status === 'active' ? 'blocked' : 'active';
    try {
      await api(`/api/admin/partners/${row.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast(status === 'blocked' ? 'Партнёр заблокирован' : 'Партнёр снова активен', { variant: 'success' });
      await load(true);
      if (selected?.id === row.id) await loadDetail(row.id);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Не удалось изменить статус.', { variant: 'error' });
    }
  };

  const updatePayout = async (id: number, status: PayoutRow['status'], note = '') => {
    try {
      await api(`/api/admin/partner-payouts/${id}`, { method: 'PATCH', body: JSON.stringify({ status, note }) });
      showToast(status === 'paid' ? 'Выплата отмечена как выполненная' : status === 'approved' ? 'Заявка одобрена' : 'Заявка отклонена', { variant: 'success' });
      await load(true);
      if (selected) await loadDetail(selected.id);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : 'Не удалось обработать заявку.', { variant: 'error' });
    }
  };

  const field = (label: string, key: keyof Settings, suffix = '%') => (
    <label className="partner-admin-field" key={key}>
      <span>{label}</span>
      <div><input type="number" min={key.toLowerCase().includes('percent') || key === 'discountPercent' ? 0 : 1} max={key.toLowerCase().includes('percent') || key === 'discountPercent' ? 100 : 1000000} step={key.toLowerCase().includes('percent') || key === 'discountPercent' ? 0.1 : 1} value={settings[key]} onChange={(event) => setSettings({ ...settings, [key]: Number(event.target.value) })} /><i>{suffix}</i></div>
    </label>
  );

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div><p className="admin-eyebrow">Партнёрская программа</p><h1 className="admin-title">STEAL this Partners <span className="admin-title__count">{partners.length}</span></h1><p className="admin-subtitle">Партнёры, комиссии, реферальные заказы и ручные выплаты.</p></div>
        <button className="btn btn--ghost btn--lg" onClick={() => void load()} disabled={loading}><RefreshCw size={17} className={cx(loading && 'spin')} />Обновить</button>
      </header>
      {error && <div className="alert alert--error"><AlertCircle size={18} />{error}</div>}
      <div className="partner-admin-tabs" role="tablist" aria-label="Разделы партнёрской программы">
        <button className={cx(tab === 'partners' && 'is-active')} onClick={() => setTab('partners')}>Партнёры · {partners.length}</button>
        <button className={cx(tab === 'payouts' && 'is-active')} onClick={() => setTab('payouts')}>Заявки · {payouts.filter((item) => item.status === 'requested').length}</button>
        <button className={cx(tab === 'settings' && 'is-active')} onClick={() => setTab('settings')}>Условия и уровни</button>
      </div>

      {tab === 'settings' && (
        <form className="admin-card partner-admin-settings" onSubmit={saveSettings}>
          <div className="partner-admin-settings__intro"><p className="admin-eyebrow">Правила программы</p><h2>Настройки комиссии и скидок</h2><p>Обновлённые условия применяются к заказам, которые будут подтверждены после сохранения. Уже созданные начисления сохраняют зафиксированный процент.</p></div>
          <div className="partner-admin-settings__grid">
            {field('Скидка новому покупателю', 'discountPercent')}
            {field('STARTER · от заказов', 'starterMin', 'шт.')}
            {field('STARTER · до заказов', 'starterMax', 'шт.')}
            {field('Комиссия STARTER', 'starterPercent')}
            {field('SILVER · от заказов', 'silverMin', 'шт.')}
            {field('SILVER · до заказов', 'silverMax', 'шт.')}
            {field('Комиссия SILVER', 'silverPercent')}
            {field('GOLD · от заказов', 'goldMin', 'шт.')}
            {field('Комиссия GOLD', 'goldPercent')}
            {field('Удержание после выполнения', 'commissionHoldDays', 'дней')}
            {field('Минимальная выплата', 'minPayoutAmount', 'USD')}
          </div>
          {settingsMessage && <p className="partner-admin-message">{settingsMessage}</p>}
          <button className="btn btn--dark" disabled={saving}>{saving ? <Loader2 className="spin" size={17} /> : <Check size={17} />}Сохранить настройки</button>
        </form>
      )}

      {tab === 'partners' && (
        <div className="partner-admin-layout">
          <section className="admin-card partner-admin-list">
            <form className="partner-admin-search" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()); }}>
              <label className="search-field"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Имя, email, ID или промокод" aria-label="Поиск партнёров" /></label>
              <button className="btn btn--ghost" type="submit">Найти</button>
            </form>
            {loading ? <div className="admin-loader"><Loader2 className="spin" size={22} />Загрузка партнёров…</div> : !partners.length ? <div className="partner-admin-empty"><UsersRound size={23} /><p>Партнёров пока нет.</p></div> : (
              <div className="partner-admin-rows">{partners.map((row) => (
                <button key={row.id} type="button" className={cx('partner-admin-row', selected?.id === row.id && 'is-selected')} onClick={() => void loadDetail(row.id)}>
                  <span className="partner-admin-row__avatar">{(row.name || row.email).slice(0, 1).toUpperCase()}</span>
                  <span className="partner-admin-row__identity"><b>{row.name || row.email}</b><small>{row.email} · {row.partnerId}</small></span>
                  <span className={cx('partner-admin-status', row.status)}>{row.status === 'active' ? 'Активен' : 'Заблокирован'}</span>
                </button>
              ))}</div>
            )}
          </section>
          <section className="admin-card partner-admin-detail">
            {!selected ? <div className="partner-admin-empty"><UsersRound size={24} /><p>Выберите партнёра, чтобы посмотреть статистику.</p></div> : (
              <>
                <header className="partner-admin-detail__head"><div><p className="admin-eyebrow">Профиль партнёра</p><h2>{selected.name || selected.email}</h2><p>{selected.email} · {selected.partnerId} · {selected.promoCode}</p></div><button className="btn btn--ghost" onClick={() => void updatePartnerStatus(selected)}><ShieldBan size={16} />{selected.status === 'active' ? 'Заблокировать' : 'Разблокировать'}</button></header>
                <div className="partner-admin-mini-stats"><span>Уровень <b>{selected.tier.name} · {selected.tier.percent}%</b></span><span>Заказы <b>{selected.stats.orders} / {selected.stats.confirmedOrders}</b></span><span>Клики <b>{selected.stats.clicks}</b></span><span>Доступно <b>{formatPrice(selected.balance.available)}</b></span></div>
                <div className="partner-admin-detail__block"><h3>Реферальные заказы</h3>{!selected.referralOrders.length ? <p>Связанных заказов пока нет.</p> : selected.referralOrders.map((order) => <div className="partner-admin-order" key={order.id}><b>{order.number}</b><span>{order.customerName} · {order.email || 'email не указан'}</span><span>{order.status}</span><strong>{formatPrice(order.total)}</strong></div>)}</div>
                <div className="partner-admin-detail__block"><h3>Начисления</h3>{!selected.history.length ? <p>Начислений пока нет.</p> : selected.history.map((item) => <div className="partner-admin-order" key={item.id}><b>{item.orderNumber}</b><span>{formatDateTime(item.createdAt)} · {item.percent}%</span><span>{item.status}</span><strong>{formatPrice(item.amount)}</strong></div>)}</div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'payouts' && (
        <section className="admin-card partner-admin-payouts">
          {!payouts.length ? <div className="partner-admin-empty"><p>Заявок на выплату пока нет.</p></div> : payouts.map((item) => (
            <article key={item.id} className="partner-admin-payout">
              <header><div><b>Заявка #{item.id} · {formatPrice(item.amount)}</b><span className={`partner-admin-status ${item.status}`}>{PAYOUT_LABEL[item.status]}</span></div><small>{formatDateTime(item.requestedAt)} · {item.name || item.email} ({item.partnerId})</small></header>
              <p><b>{item.method}</b> · {item.details}</p>
              {item.adminNote && <small>Комментарий: {item.adminNote}</small>}
              {item.status === 'requested' && <div className="partner-admin-payout__actions"><button className="btn btn--ghost" onClick={() => void updatePayout(item.id, 'approved')}>Одобрить</button><button className="btn btn--ghost" onClick={() => void updatePayout(item.id, 'rejected', 'Заявка отклонена администратором.')}>Отклонить</button></div>}
              {item.status === 'approved' && <div className="partner-admin-payout__actions"><button className="btn btn--dark" onClick={() => void updatePayout(item.id, 'paid')}>Отметить как выплаченную</button><button className="btn btn--ghost" onClick={() => void updatePayout(item.id, 'rejected', 'Заявка отклонена администратором.')}>Отклонить</button></div>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
