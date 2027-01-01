import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, Search, Send, ShoppingBag, UserRound } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { TELEGRAM_CHANNEL_LABEL, TELEGRAM_CHANNEL_URL } from '../lib/contacts';
import { cx } from '../lib/format';
import { CurrencySwitcher } from './CurrencySwitcher';
import { Logo } from './Logo';

const MobileMenu = lazy(() =>
  import('./MobileMenu').then((module) => ({ default: module.MobileMenu })),
);
const SearchOverlay = lazy(() =>
  import('./SearchOverlay').then((module) => ({ default: module.SearchOverlay })),
);

const NAV = [
  { to: '/catalog', label: 'Каталог', match: 'catalog' },
  { to: '/#new', label: 'Новинки', match: '#new' },
  { to: '/#popular', label: 'Популярное', match: '#popular' },
  { to: '/#about', label: 'О нас', match: '#about' },
];

export function Header() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { count, openCart } = useCart();
  const { user } = useAuth();
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setSearchOpen(false);
    setMenuOpen(false);
  }, [location.pathname, location.search, location.hash]);

  const isActive = (match: string) => {
    if (match === 'catalog') return location.pathname === '/catalog';
    return location.pathname === '/' && location.hash === match;
  };

  return (
    <>
      <div className="announce" aria-label="Информация о доставке">
        <div className="container announce__inner">
          <span className="announce__side">Оригинал и реплики · Доставка 1–14 дней</span>
          <span className="announce__center">
            Бесплатная доставка по всему СНГ
          </span>
          <a
            className="announce__side announce__side--right announce__link"
            href={TELEGRAM_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Send size={13} aria-hidden="true" />
            Telegram-канал {TELEGRAM_CHANNEL_LABEL}
          </a>
        </div>
      </div>

      <header className={cx('header', scrolled && 'is-scrolled')}>
        <div className="container header__inner">
          <Logo className="header__logo" />

          <nav className="header__nav" aria-label="Основная навигация">
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className={cx('header__link', isActive(item.match) && 'is-active')}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="header__actions">
            <CurrencySwitcher compact />
            <a
              href={TELEGRAM_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="icon-button header__action header__tg"
              aria-label={`Telegram-канал STEAL this (${TELEGRAM_CHANNEL_LABEL})`}
            >
              <Send size={20} strokeWidth={1.8} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="icon-button header__action"
              aria-label="Открыть поиск"
              onClick={() => {
                setMenuOpen(false);
                setSearchOpen(true);
              }}
            >
              <Search size={21} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <Link
              to={user?.role === 'customer' ? '/account' : '/account/login'}
              className="icon-button header__action header__account"
              aria-label={user?.role === 'customer' ? 'Личный кабинет' : 'Войти в аккаунт'}
              title={user?.role === 'customer' ? 'Личный кабинет' : 'Войти'}
            >
              <UserRound size={21} strokeWidth={1.8} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="icon-button header__action header__cart"
              aria-label={`Открыть корзину, товаров: ${count}`}
              onClick={openCart}
            >
              <ShoppingBag size={23} strokeWidth={1.8} aria-hidden="true" />
              {count > 0 && (
                <span className="cart-badge" aria-hidden="true">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
            <button
              type="button"
              className="icon-button header__action header__menu-btn"
              aria-label="Открыть меню"
              onClick={() => {
                setSearchOpen(false);
                setMenuOpen(true);
              }}
            >
              <Menu size={23} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <Suspense fallback={null}>
        {searchOpen && <SearchOverlay open onClose={() => setSearchOpen(false)} />}
        {menuOpen && <MobileMenu open onClose={() => setMenuOpen(false)} />}
      </Suspense>
    </>
  );
}
