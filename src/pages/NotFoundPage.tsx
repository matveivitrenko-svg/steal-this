import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { Header } from '../components/Header';
import { Footer } from '../components/Footer';
import { usePageTitle } from '../hooks/usePageTitle';

export default function NotFoundPage() {
  usePageTitle('Страница не найдена');

  return (
    <div className="site">
      <Header />
      <main className="not-found">
        <div className="container not-found__inner">
          <p className="eyebrow">
            <span>Ошибка</span>
            Страница не найдена
          </p>
          <div className="not-found__code" aria-hidden="true">
            4<span>✳</span>4
          </div>
          <h1>Кажется, эту страницу уже забрали.</h1>
          <p className="not-found__text">
            Но в каталоге ещё полно хороших вещей. А если вы искали что-то конкретное — попробуйте
            найти это через поиск.
          </p>
          <div className="not-found__actions">
            <Link to="/catalog" className="btn btn--dark btn--lg">
              Перейти в каталог
              <ArrowUpRight size={19} aria-hidden="true" />
            </Link>
            <Link to="/" className="btn btn--ghost btn--lg">
              <ArrowLeft size={18} aria-hidden="true" />
              На главную
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
