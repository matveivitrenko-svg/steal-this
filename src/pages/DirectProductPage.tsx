import { ProductModal } from '../components/ProductModal';
import CatalogPage from './CatalogPage';

/** Прямой заход по ссылке /product/:slug — показываем каталог под модальным окном товара. */
export default function DirectProductPage() {
  return (
    <>
      <CatalogPage />
      <ProductModal />
    </>
  );
}
