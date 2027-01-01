import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Loader2,
  Mail,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Search,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';
import { cx, formatCount, formatDateTime, formatPrice } from '../../lib/format';
import type { Order, OrderStatus } from '../../types';

const STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: 'new', label: 'Новый' },
  { value: 'confirmed', label: 'Подтверждён' },
  { value: 'shipped', label: 'Отправлен' },
  { value: 'done', label: 'Выполнен' },
  { value: 'cancelled', label: 'Отменён' },
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'Новый',
  confirmed: 'Подтверждён',
  shipped: 'Отправлен',
  done: 'Выполнен',
  cancelled: 'Отменён',
};

const PAYMENT_LABEL: Record<Order['paymentMethod'], string> = {
  manager: 'Уточнение у менеджера в Telegram',
  transfer: 'Банковский перевод',
  crypto: 'Крипта',
  card: 'Другой способ (через менеджера)',
  instant: 'Оплата сразу',
  cash: 'При получении',
};

function OrderCard({
  order,
  updating,
  onStatusChange,
}: {
  order: Order;
  updating: boolean;
  onStatusChange: (order: Order, status: OrderStatus) => void;
}) {
  const itemsCount = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <article
      className={cx('order-card', `order-card--${order.status}`)}
      data-testid="order-card"
      data-order-number={order.number}
    >
      <header className="order-card__head">
        <div className="order-card__id">
          <span className="order-card__number">{order.number}</span>
          <span className="order-card__date">{formatDateTime(order.createdAt)}</span>
        </div>
        <div className="order-card__head-right">
          <span className={cx('status-pill', `status-pill--${order.status}`)}>
            <i aria-hidden="true" />
            {STATUS_LABEL[order.status]}
          </span>
          <label className="order-status">
            <span className="sr-only">Статус заказа {order.number}</span>
            {updating && <Loader2 size={15} className="spin" aria-hidden="true" />}
            <select
              value={order.status}
              onChange={(event) => onStatusChange(order, event.target.value as OrderStatus)}
              disabled={updating}
              aria-label={`Изменить статус заказа ${order.number}`}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </div>
      </header>

      <div className="order-card__body">
        <div className="order-card__info">
          <section className="order-block">
            <h3>
              <User size={15} aria-hidden="true" />
              Покупатель
            </h3>
            <p className="order-customer__name">{order.customerName}</p>
            <a href={`tel:${order.phone.replace(/[^\d+]/g, '')}`} className="order-contact">
              <Phone size={14} aria-hidden="true" />
              {order.phone}
            </a>
            {order.email && (
              <a href={`mailto:${order.email}`} className="order-contact">
                <Mail size={14} aria-hidden="true" />
                {order.email}
              </a>
            )}
          </section>

          <section className="order-block">
            <h3>
              <Truck size={15} aria-hidden="true" />
              Доставка
            </h3>
            <p className="order-delivery__method">По СНГ · 1–14 дней</p>
            <p className="order-delivery__address">
              <MapPin size={14} aria-hidden="true" />
              <span>
                {order.city}
                {order.address ? `, ${order.address}` : ''}
              </span>
            </p>
          </section>

          <section className="order-block">
            <h3>
              <Banknote size={15} aria-hidden="true" />
              Оплата
            </h3>
            <p className="order-delivery__method">{PAYMENT_LABEL[order.paymentMethod]}</p>
            {order.comment && <p className="order-comment">«{order.comment}»</p>}
          </section>
        </div>

        <section className="order-items" aria-label={`Состав заказа ${order.number}`}>
          <h3>
            <Package size={15} aria-hidden="true" />
            Состав · {formatCount(itemsCount, ['вещь', 'вещи', 'вещей'])}
          </h3>
          <ul>
              {order.items.map((item) => (
                <li key={item.id}>
                  <div className="order-item__main">
                    {item.image && <img className="order-item__image" src={item.image} alt="" loading="lazy" />}
                    <div className="order-item__description">
                      <span className="order-item__name">{item.productName}</span>
                      {(item.color || item.size) && (
                        <span className="order-item__size">
                          {[item.color && `Цвет: ${item.color}`, item.size && `Размер: ${item.size}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                  </div>
                <span className="order-item__qty">
                  {item.quantity} × {formatPrice(item.price)}
                </span>
                <span className="order-item__sum">{formatPrice(item.price * item.quantity)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <footer className="order-card__foot">
        <dl className="order-total">
          <div>
            <dt>Товары</dt>
            <dd>{formatPrice(order.subtotal)}</dd>
          </div>
          {order.discountAmount > 0 && (
            <div>
              <dt>Промокод {order.promoCode}</dt>
              <dd>−{formatPrice(order.discountAmount)}</dd>
            </div>
          )}
          <div>
            <dt>Доставка</dt>
            <dd>{order.shipping === 0 ? 'Бесплатно' : formatPrice(order.shipping)}</dd>
          </div>
          <div className="order-total__grand">
            <dt>Итого</dt>
            <dd>{formatPrice(order.total)}</dd>
          </div>
        </dl>
      </footer>
    </article>
  );
}

export default function AdminOrders() {
  usePageTitle('Заказы · Админ-панель');
  const { showToast } = useToast();

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [query, setQuery] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const loadOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api<{ orders: Order[] }>('/api/admin/orders');
      setOrders(data.orders);
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof ApiError ? err.message : 'Не удалось загрузить заказы.');
      }
      if (silent) {
        showToast(err instanceof Error ? err.message : 'Не удалось обновить список заказов.', {
          variant: 'error',
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const stats = useMemo(() => {
    const active = orders.filter((order) => !['cancelled', 'done'].includes(order.status));
    const revenue = orders
      .filter((order) => order.status !== 'cancelled')
      .reduce((sum, order) => sum + order.total, 0);
    return {
      total: orders.length,
      newCount: orders.filter((order) => order.status === 'new').length,
      active: active.length,
      revenue,
    };
  }, [orders]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: orders.length };
    for (const option of STATUS_OPTIONS) counts[option.value] = 0;
    for (const order of orders) counts[order.status] = (counts[order.status] ?? 0) + 1;
    return counts;
  }, [orders]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const digits = needle.replace(/\D/g, '');
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!needle) return true;
      if (order.number.toLowerCase().includes(needle)) return true;
      if (order.customerName.toLowerCase().includes(needle)) return true;
      if (digits.length >= 3 && order.phone.replace(/\D/g, '').includes(digits)) return true;
      if (order.email && order.email.toLowerCase().includes(needle)) return true;
      return false;
    });
  }, [orders, statusFilter, query]);

  const handleStatusChange = async (order: Order, status: OrderStatus) => {
    if (status === order.status || updatingId !== null) return;
    setUpdatingId(order.id);
    try {
      const data = await api<{ order: Order }>(`/api/admin/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setOrders((prev) => prev.map((item) => (item.id === order.id ? data.order : item)));
      showToast(`Заказ ${order.number}: статус «${STATUS_LABEL[status]}»`, { variant: 'success' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось изменить статус заказа.', {
        variant: 'error',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="admin-eyebrow">Продажи</p>
          <h1 className="admin-title">
            Заказы <span className="admin-title__count">{orders.length}</span>
          </h1>
          <p className="admin-subtitle">
            Заказы с сайта появляются здесь сразу после оформления. Меняйте статус, чтобы не
            потерять, на каком этапе находится заказ.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--lg"
          onClick={() => void loadOrders(true)}
          disabled={loading}
        >
          <RefreshCw size={18} className={cx(loading && 'spin')} aria-hidden="true" />
          Обновить
        </button>
      </header>

      <div className="admin-stats admin-stats--orders">
        <div className="stat-card">
          <span className="stat-card__icon">
            <ClipboardList size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Всего заказов</span>
          <b className="stat-card__value">{stats.total}</b>
          <span className="stat-card__hint">за всё время</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--orange">
            <AlertCircle size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Новые</span>
          <b className="stat-card__value">{stats.newCount}</b>
          <span className="stat-card__hint">ждут подтверждения</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--green">
            <CheckCircle2 size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">В работе</span>
          <b className="stat-card__value">{stats.active}</b>
          <span className="stat-card__hint">подтверждены или в доставке</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon stat-card__icon--gray">
            <Banknote size={20} aria-hidden="true" />
          </span>
          <span className="stat-card__label">Сумма заказов</span>
          <b className="stat-card__value stat-card__value--money">{formatPrice(stats.revenue)}</b>
          <span className="stat-card__hint">без отменённых</span>
        </div>
      </div>

      <div className="admin-card">
        <div className="orders-toolbar">
          <div className="orders-tabs" role="tablist" aria-label="Фильтр заказов по статусу">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={cx('orders-tab', statusFilter === 'all' && 'is-active')}
              onClick={() => setStatusFilter('all')}
            >
              Все <span>{statusCounts.all}</span>
            </button>
            {STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={statusFilter === option.value}
                className={cx('orders-tab', statusFilter === option.value && 'is-active')}
                onClick={() => setStatusFilter(option.value)}
              >
                {option.label} <span>{statusCounts[option.value] ?? 0}</span>
              </button>
            ))}
          </div>

          <label className="search-field search-field--sm orders-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Номер, имя, телефон…"
              aria-label="Поиск по заказам"
            />
            {query && (
              <button type="button" aria-label="Очистить поиск" onClick={() => setQuery('')}>
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </label>
        </div>

        {loading && orders.length === 0 ? (
          <div className="orders-loading">
            <Loader2 size={26} className="spin" aria-hidden="true" />
            <span>Загружаем заказы…</span>
          </div>
        ) : error ? (
          <div className="admin-empty">
            <AlertCircle size={28} aria-hidden="true" />
            <h3>Не удалось загрузить заказы</h3>
            <p>{error}</p>
            <button type="button" className="btn btn--dark" onClick={() => void loadOrders()}>
              <RefreshCw size={17} aria-hidden="true" />
              Попробовать снова
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="admin-empty">
            <ClipboardList size={30} aria-hidden="true" />
            <h3>Заказов пока нет</h3>
            <p>
              Когда покупатель оформит заказ на сайте, он появится здесь: контакты, состав,
              доставка и сумма. Проверьте оформление на витрине — корзина работает на главной и в
              каталоге.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="admin-empty">
            <Search size={28} aria-hidden="true" />
            <h3>Заказы не найдены</h3>
            <p>Попробуйте изменить статус или поисковый запрос.</p>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setStatusFilter('all');
                setQuery('');
              }}
            >
              Сбросить фильтры
            </button>
          </div>
        ) : (
          <div className="orders-list" data-testid="orders-list">
            {filtered.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                updating={updatingId === order.id}
                onStatusChange={(item, status) => void handleStatusChange(item, status)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
