import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ClipboardList,
  ExternalLink,
  Loader2,
  LogOut,
  Package,
  Tags,
  UsersRound,
} from 'lucide-react';
import { Logo } from '../../components/Logo';
import { useAuth } from '../../context/AuthContext';
import { cx } from '../../lib/format';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  const path = location.pathname;
  const productsActive = path === '/admin' || path.startsWith('/admin/products');
  const categoriesActive = path.startsWith('/admin/categories');
  const ordersActive = path.startsWith('/admin/orders');
  const partnersActive = path.startsWith('/admin/partners');

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      navigate('/admin/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="admin">
      <aside className="admin__side">
        <div className="admin__brand">
          <Logo light to="/admin" />
          <span className="admin__tag">Панель управления</span>
        </div>

        <nav className="admin__nav" aria-label="Разделы админ-панели">
          <Link to="/admin" className={cx('admin__nav-link', productsActive && 'is-active')}>
            <Package size={19} aria-hidden="true" />
            <span>Товары</span>
          </Link>
          <Link
            to="/admin/categories"
            className={cx('admin__nav-link', categoriesActive && 'is-active')}
          >
            <Tags size={19} aria-hidden="true" />
            <span>Категории</span>
          </Link>
          <Link to="/admin/orders" className={cx('admin__nav-link', ordersActive && 'is-active')}>
            <ClipboardList size={19} aria-hidden="true" />
            <span>Заказы</span>
          </Link>
          <Link to="/admin/partners" className={cx('admin__nav-link', partnersActive && 'is-active')}>
            <UsersRound size={19} aria-hidden="true" />
            <span>Partners</span>
          </Link>
        </nav>

        <div className="admin__side-bottom">
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="admin__side-link"
            title="Открыть сайт в новой вкладке"
            aria-label="Открыть сайт в новой вкладке"
          >
            <ExternalLink size={17} aria-hidden="true" />
            <span>Открыть сайт</span>
          </a>
          <button
            type="button"
            className="admin__side-link admin__logout"
            onClick={handleLogout}
            disabled={loggingOut}
            title="Выйти из панели"
            aria-label="Выйти из панели"
          >
            {loggingOut ? (
              <Loader2 size={17} className="spin" aria-hidden="true" />
            ) : (
              <LogOut size={17} aria-hidden="true" />
            )}
            <span>Выйти</span>
          </button>

          <div className="admin__user">
            <span className="admin__avatar" aria-hidden="true">
              {(user?.username ?? 'A').slice(0, 1).toUpperCase()}
            </span>
            <span className="admin__user-info">
              <b>{user?.username ?? 'admin'}</b>
              <small>Администратор</small>
            </span>
          </div>
        </div>
      </aside>

      <div className="admin__main">
        <Outlet />
      </div>
    </div>
  );
}
