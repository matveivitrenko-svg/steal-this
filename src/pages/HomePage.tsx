import { useEffect, useMemo, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowUpRight,
  Asterisk,
  RefreshCw,
} from 'lucide-react';
import { Header } from '../components/Header';
import { Footer, ServiceStrip } from '../components/Footer';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { usePageTitle } from '../hooks/usePageTitle';
import { TELEGRAM_MANAGER_URL } from '../lib/contacts';
import { plural } from '../lib/format';
import { productStockStatus } from '../lib/stock';

const MARQUEE_ITEMS = [
  'NEW DROP 01',
  'ОРИГИНАЛ И РЕПЛИКИ',
  'ДОСТАВКА ПО СНГ — 1–14 ДНЕЙ',
  'STEAL THIS',
  'БЕСПЛАТНАЯ ДОСТАВКА ПО ВСЕМУ СНГ',
  'ВОЗВРАТ И ОБМЕН — 1 МЕСЯЦ',
];

function ProductSkeleton() {
  return (
    <div className="product-card product-card--skeleton" aria-hidden="true">
      <div className="product-card__media skeleton" />
      <div className="product-card__info">
        <div className="skeleton skeleton--line skeleton--short" />
        <div className="skeleton skeleton--line skeleton--title" />
        <div className="skeleton skeleton--line skeleton--price" />
      </div>
    </div>
  );
}

function SectionHead({
  index,
  label,
  title,
  linkLabel = 'Весь каталог',
  to = '/catalog',
}: {
  index: string;
  label: string;
  title: ReactNode;
  linkLabel?: string;
  to?: string;
}) {
  return (
    <div className="section-head">
      <div>
        <p className="eyebrow">
          <span>{index}</span>
          {label}
        </p>
        <h2 className="section-title">{title}</h2>
      </div>
      <Link to={to} className="section-link">
        {linkLabel}
        <span className="section-link__circle">
          <ArrowUpRight size={19} aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}

export default function HomePage() {
  usePageTitle(null);
  const {
    products,
    loading,
    error,
    refreshStore,
    newestIds,
  } = useStore();
  const location = useLocation();

  useEffect(() => {
    if (!location.hash) return;
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [location.hash, location.key]);

  const heroProduct = products.find((product) => product.isPopular) ?? products[0];

  const newest = useMemo(
    () =>
      [...products]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 4),
    [products],
  );

  const popular = useMemo(() => {
    const flagged = products.filter((product) => product.isPopular);
    const rest = products.filter((product) => !product.isPopular);
    return [...flagged, ...rest].slice(0, 4);
  }, [products]);

  const onOrder = useMemo(
    () => products.filter((product) => productStockStatus(product) === 'on_order').slice(0, 4),
    [products],
  );

  return (
    <div className="site">
      <Header />
      <main>
        <section className="hero" aria-labelledby="home-hero-title">
          <div className="container hero__inner">
            <div className="hero__copy">
              <h1 id="home-hero-title" className="hero__title">
                <span>LESS TALK.</span>
                <span className="hero__title-accent">BETTER FINDS.</span>
              </h1>
              <p className="hero__description">
                Кроссовки, одежда и аксессуары для своего стиля. Оригинал и реплики — выбор за вами.
              </p>
              <div className="hero__actions">
                <Link to="/catalog" className="btn btn--lg hero__cta">
                  СМОТРЕТЬ КАТАЛОГ
                  <ArrowUpRight size={19} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <figure className="hero__visual">
              {heroProduct ? (
                <img
                  className="hero__img"
                  src={heroProduct.mainImageFull}
                  alt={`${heroProduct.name} — фото товара из каталога`}
                  width={1600}
                  height={2000}
                  loading="eager"
                  fetchPriority="high"
                  decoding="async"
                />
              ) : (
                <div className={`hero__image-empty ${loading ? 'skeleton' : ''}`} aria-hidden="true" />
              )}
            </figure>
          </div>
        </section>

        <section id="popular" className="section section--popular">
          <div className="container">
            <SectionHead
              index="01"
              label="Популярное"
              title={
                <>
                  Выбор, который говорит<span className="text-accent">.</span>
                </>
              }
            />
            {loading ? (
              <div className="product-grid product-grid--home">
                {[0, 1, 2, 3].map((item) => (
                  <ProductSkeleton key={item} />
                ))}
              </div>
            ) : popular.length > 0 ? (
              <div className="product-grid product-grid--home">
                {popular.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isNew={newestIds.has(product.id)}
                    index={index}
                  />
                ))}
              </div>
            ) : (
              <div className="state-block state-block--soft">
                <h3>Хиты уже выбирают</h3>
                <p>Совсем скоро здесь появятся вещи, которые разбирают первыми.</p>
              </div>
            )}
          </div>
        </section>

        <div className="marquee" aria-hidden="true">
          <div className="marquee__track">
            {[0, 1].map((group) => (
              <div className="marquee__group" key={group}>
                {MARQUEE_ITEMS.map((item) => (
                  <span className="marquee__item" key={`${group}-${item}`}>
                    {item}
                    <Asterisk size={22} strokeWidth={2.4} className="marquee__star" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        <section id="new" className="section section--new">
          <div className="container">
            <SectionHead
              index="02"
              label="Новинки"
              title={
                <>
                  Только что приехало<span className="text-accent">.</span>
                </>
              }
            />
            {error && products.length === 0 ? (
              <div className="state-block">
                <h3>Не удалось загрузить витрину</h3>
                <p>{error}</p>
                <button type="button" className="btn btn--dark" onClick={() => void refreshStore({ silent: false })}>
                  <RefreshCw size={17} aria-hidden="true" />
                  Попробовать снова
                </button>
              </div>
            ) : loading ? (
              <div className="product-grid product-grid--home">
                {[0, 1, 2, 3].map((item) => (
                  <ProductSkeleton key={item} />
                ))}
              </div>
            ) : newest.length > 0 ? (
              <div className="product-grid product-grid--home">
                {newest.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isNew={newestIds.has(product.id)}
                    index={index}
                  />
                ))}
              </div>
            ) : (
              <div className="state-block state-block--soft">
                <h3>Витрина скоро пополнится</h3>
                <p>Загляните чуть позже — первые вещи уже в пути.</p>
              </div>
            )}
          </div>
        </section>

        <section id="about" className="section section--about">
          <div className="container">
            <div className="manifesto">
              <div className="manifesto__top">
                <span className="eyebrow eyebrow--ink">03 / О STEAL this.</span>
                <span className="manifesto__note">Concept store · СНГ · 2026</span>
              </div>
              <div className="manifesto__main">
                <h2 className="manifesto__title">
                  Хорошие вещи
                  <br />
                  долго не
                  <br />
                  <span>залёживаются.</span>
                </h2>
                <div className="manifesto__right">
                    <p>
                      Мы не гонимся за количеством. Отбираем только то, что действительно хочется
                      носить: проверяем качество каждой пары и отправляем заказы в любую часть
                      СНГ за 1–14 дней. Доставка бесплатна при покупке любого товара.
                  </p>
                  <p>
                    У нас есть и оригинальные вещи, и качественные реплики — выбирайте то, что
                    подходит именно вам. Без бесконечных скидок и лишних слов: пришла, понравилась,
                    забрали. Если что-то не подошло, вернём деньги или обменяем вещь в течение 1
                    месяца после покупки.
                  </p>
                  <Link to="/catalog" className="manifesto__cta">
                    <span className="manifesto__cta-circle" aria-hidden="true">
                      <ArrowUpRight size={24} />
                    </span>
                    <span>Перейти в каталог</span>
                  </Link>
                </div>
              </div>
              <dl className="manifesto__stats">
                <div>
                  <dt>{loading ? '—' : products.length}</dt>
                  <dd>{plural(products.length, ['вещь', 'вещи', 'вещей'])} в каталоге</dd>
                </div>
                <div>
                  <dt>1–14 дней</dt>
                  <dd>доставка по СНГ</dd>
                </div>
                <div>
                  <dt>1 месяц</dt>
                  <dd>на возврат и обмен</dd>
                </div>
                <div>
                  <dt>Оригинал</dt>
                  <dd>и реплики в наличии</dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        <section id="on-order" className="section section--on-order">
          <div className="container">
            <SectionHead
              index="04"
              label="Под заказ"
              title={
                <>
                  Привезём под заказ<span className="text-accent">.</span>
                </>
              }
              to="/catalog?stock=on_order"
              linkLabel="Все под заказ"
            />
            {loading ? (
              <div className="product-grid product-grid--home">
                {[0, 1, 2, 3].map((item) => (
                  <ProductSkeleton key={item} />
                ))}
              </div>
            ) : onOrder.length > 0 ? (
              <div className="product-grid product-grid--home">
                {onOrder.map((product, index) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    isNew={newestIds.has(product.id)}
                    index={index}
                  />
                ))}
              </div>
            ) : (
              <div className="state-block state-block--soft">
                <h3>Сейчас всё в наличии</h3>
                <p>
                  Товаров под заказ пока нет. Если нужной вещи нет в каталоге — напишите менеджеру,
                  привезём под заказ.
                </p>
                <a
                  className="btn btn--dark"
                  href={TELEGRAM_MANAGER_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Написать менеджеру
                </a>
              </div>
            )}
          </div>
        </section>

        <ServiceStrip />
      </main>
      <Footer />
    </div>
  );
}
