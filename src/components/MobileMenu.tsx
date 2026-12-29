import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Clock, Mail, Send, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useDialog } from '../hooks/useDialog';
import {
  SUPPORT_EMAIL,
  TELEGRAM_CHANNEL_LABEL,
  TELEGRAM_CHANNEL_URL,
} from '../lib/contacts';
import { cx } from '../lib/format';
import { CurrencySwitcher } from './CurrencySwitcher';
import { Logo } from './Logo';

interface MobileMenuProps {
  open: boolean;
  onClose: () => void;
}

const LINKS = [
  { to: '/catalog', label: 'Каталог', n: '01' },
  { to: '/#new', label: 'Новинки', n: '02' },
  { to: '/#popular', label: 'Популярное', n: '03' },
  { to: '/#about', label: 'О нас', n: '04' },
];

export function MobileMenu({ open, onClose }: MobileMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const { categories } = useStore();
  const location = useLocation();
  useDialog(menuRef, open, onClose);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      className="mobile-menu"
      role="dialog"
      aria-modal="true"
      aria-label="Меню сайта"
      tabIndex={-1}
    >
      <div className="mobile-menu__top container">
        <Logo onClick={onClose} />
        <button
          type="button"
          className="icon-button mobile-menu__close"
          aria-label="Закрыть меню"
          onClick={onClose}
          data-autofocus
        >
          <X size={24} aria-hidden="true" />
        </button>
      </div>

      <nav className="mobile-menu__nav container" aria-label="Основная навигация">
        {LINKS.map((link) => {
          const active = link.to === '/catalog' && location.pathname === '/catalog';
          return (
            <Link
              key={link.to}
              to={link.to}
              onClick={onClose}
              className={cx('mobile-menu__link', active && 'is-active')}
            >
              <span className="mobile-menu__num">{link.n}</span>
              <span>{link.label}</span>
              <ArrowUpRight size={28} strokeWidth={1.6} aria-hidden="true" />
            </Link>
          );
        })}
      </nav>

      <div className="mobile-menu__bottom container">
        <div>
          <p className="mobile-menu__label">Категории</p>
          <div className="mobile-menu__cats">
            {categories.map((category) => (
              <Link
                key={category.id}
                to={`/catalog?cat=${category.id}`}
                onClick={onClose}
                className="chip-link"
              >
                {category.name}
                <span>{category.productCount}</span>
              </Link>
            ))}
          </div>
        </div>
        <div className="mobile-menu__contacts">
          <CurrencySwitcher />
          <a href={`mailto:${SUPPORT_EMAIL}`}>
            <Mail size={17} aria-hidden="true" />
            {SUPPORT_EMAIL}
          </a>
          <a href={TELEGRAM_CHANNEL_URL} target="_blank" rel="noopener noreferrer">
            <Send size={17} aria-hidden="true" />
            Telegram-канал {TELEGRAM_CHANNEL_LABEL}
          </a>
          <span>
            <Clock size={17} aria-hidden="true" />
            Поддержка ежедневно, 10:00–22:00
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
