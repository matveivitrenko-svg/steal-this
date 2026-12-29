import { Link } from 'react-router-dom';
import { ArrowUpRight, Globe, Mail, Send } from 'lucide-react';
import {
  SUPPORT_EMAIL,
  TELEGRAM_CHANNEL_LABEL,
  TELEGRAM_CHANNEL_URL,
} from '../lib/contacts';
import { useCurrency } from '../context/CurrencyContext';
import { Logo } from './Logo';

const SERVICES = [
  {
    n: '01',
    title: 'Оригинал и реплики',
    text: 'В наличии и оригинальные вещи, и качественные реплики — каждую проверяем перед отправкой.',
  },
  {
    n: '02',
    title: 'Доставка по СНГ — 1–14 дней',
    text: 'Отправляем заказы во все страны СНГ. Доставка занимает от 1 до 14 дней.',
  },
  {
    n: '03',
    title: '1 месяц на возврат и обмен',
    text: 'Не подошёл размер или фасон? Вернём деньги или обменяем вещь в течение 1 месяца после покупки.',
  },
];

export function ServiceStrip() {
  const { formatPrice } = useCurrency();
  return (
    <section className="services" aria-label="Почему STEAL this.">
      <div className="container services__grid">
        {SERVICES.map((item) => (
          <div key={item.n} className="service">
            <span className="service__num">{item.n}</span>
            <h3 className="service__title">{item.title}</h3>
            <p className="service__text">
              {item.n === '02'
                ? `${item.text} Стоимость — ${formatPrice(10)}, бесплатно при заказе от ${formatPrice(100)}.`
                : item.text}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Footer() {
  const { formatPrice } = useCurrency();
  return (
    <footer className="footer">
      <div className="container footer__top">
        <div className="footer__brand">
          <Logo light className="footer__logo" />
          <p className="footer__tagline">
            Отбираем вещи, которые хочется присвоить. Оригинал и реплики с доставкой по всему СНГ.
          </p>
          <div className="footer__links">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="footer__email">
              <Mail size={17} aria-hidden="true" />
              {SUPPORT_EMAIL}
            </a>
            <a
              href={TELEGRAM_CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="footer__email"
            >
              <Send size={17} aria-hidden="true" />
              Telegram-канал {TELEGRAM_CHANNEL_LABEL}
            </a>
          </div>
        </div>

        <div className="footer__col">
          <h4>Навигация</h4>
          <Link to="/catalog">Весь каталог</Link>
          <Link to="/#new">Новинки</Link>
          <Link to="/#popular">Популярное</Link>
          <Link to="/#about">О магазине</Link>
        </div>

        <div className="footer__col">
          <h4>Покупателям</h4>
          <Link to="/privacy">Политика конфиденциальности</Link>
          <span>Доставка по СНГ — 1–14 дней</span>
          <span>Доставка {formatPrice(10)} · бесплатно от {formatPrice(100)}</span>
          <span>Возврат и обмен — 1 месяц</span>
        </div>

        <div className="footer__col">
          <h4>Контакты</h4>
          <span className="footer__with-icon">
            <Globe size={16} aria-hidden="true" />
            Работаем по всему СНГ
          </span>
          <span>Поддержка ежедневно, 10:00–22:00</span>
          <a
            href={TELEGRAM_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="footer__with-icon"
          >
            <Send size={16} aria-hidden="true" />
            Telegram-канал {TELEGRAM_CHANNEL_LABEL}
          </a>
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </div>
      </div>

      <div className="footer__wordmark" aria-hidden="true">
        <span>STEAL</span>
        <span className="footer__wordmark-light">this.</span>
      </div>

      <div className="container footer__bottom">
        <span>© {new Date().getFullYear()} STEAL this. Все права защищены.</span>
        <span className="footer__bottom-right">
          <Link to="/privacy">Конфиденциальность</Link>
          <Link to="/admin" className="footer__admin">
            Админ-панель <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </span>
      </div>
    </footer>
  );
}
