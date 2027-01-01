import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ScrollToTop } from './components/ScrollToTop';
import { AuthProvider } from './context/AuthContext';
import { CartProvider, useCart } from './context/CartContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { FavoritesProvider } from './context/FavoritesContext';
import { StoreProvider } from './context/StoreContext';
import { ToastProvider } from './context/ToastContext';

// Route screens and interaction-heavy UI are loaded only when they are needed.
const HomePage = lazy(() => import('./pages/HomePage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const DirectProductPage = lazy(() => import('./pages/DirectProductPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const ProductModal = lazy(() =>
  import('./components/ProductModal').then((module) => ({ default: module.ProductModal })),
);
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((module) => ({ default: module.CartDrawer })),
);
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'));
const AdminPasswordReset = lazy(() => import('./pages/admin/AdminPasswordReset'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts'));
const AdminProductForm = lazy(() => import('./pages/admin/AdminProductForm'));
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders'));
const AdminPartners = lazy(() => import('./pages/admin/AdminPartners'));

function ProductFormRoute() {
  const { id } = useParams<{ id: string }>();
  // Remount when switching between «new» and different products so the form state resets.
  return <AdminProductForm key={id ?? 'new'} />;
}

function DeferredCartDrawer() {
  const { isOpen } = useCart();
  const [hasOpened, setHasOpened] = useState(isOpen);

  useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);

  if (!hasOpened) return null;
  return (
    <Suspense fallback={null}>
      <CartDrawer />
    </Suspense>
  );
}

interface BackgroundState {
  backgroundLocation?: unknown;
}

function AppRoutes() {
  const location = useLocation();
  const backgroundLocation = (location.state as BackgroundState | null)?.backgroundLocation;

  return (
    <>
      <ScrollToTop />
      <Suspense
        fallback={
          <div className="admin-loader">
            <span>Загружаем раздел…</span>
          </div>
        }
      >
        <Routes location={backgroundLocation ?? location}>
          <Route path="/" element={<HomePage />} />
          <Route path="/catalog" element={<CatalogPage />} />
          <Route path="/product/:slug" element={<DirectProductPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/account/*" element={<AccountPage />} />
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin/reset-password" element={<AdminPasswordReset />} />
          <Route path="/admin" element={<ProtectedRoute />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminProducts />} />
              <Route path="products/new" element={<ProductFormRoute />} />
              <Route path="products/:id/edit" element={<ProductFormRoute />} />
              <Route path="categories" element={<AdminCategories />} />
              <Route path="orders" element={<AdminOrders />} />
              <Route path="partners" element={<AdminPartners />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>

      {backgroundLocation ? (
        <Suspense fallback={null}>
          <Routes>
            <Route path="/product/:slug" element={<ProductModal />} />
          </Routes>
        </Suspense>
      ) : null}

      <DeferredCartDrawer />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <CurrencyProvider>
          <AuthProvider>
            <StoreProvider>
              <FavoritesProvider>
                <CartProvider>
                  <AppRoutes />
                </CartProvider>
              </FavoritesProvider>
            </StoreProvider>
          </AuthProvider>
        </CurrencyProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
