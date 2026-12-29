import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { CartDrawer } from './components/CartDrawer';
import { ProductModal } from './components/ProductModal';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ScrollToTop } from './components/ScrollToTop';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { StoreProvider } from './context/StoreContext';
import { ToastProvider } from './context/ToastContext';
import CatalogPage from './pages/CatalogPage';
import DirectProductPage from './pages/DirectProductPage';
import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';
import PrivacyPage from './pages/PrivacyPage';

// The admin area is loaded on demand so storefront visitors download less JS.
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts'));
const AdminProductForm = lazy(() => import('./pages/admin/AdminProductForm'));
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders'));

function ProductFormRoute() {
  const { id } = useParams<{ id: string }>();
  // Remount when switching between «new» and different products so the form state resets.
  return <AdminProductForm key={id ?? 'new'} />;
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
          <Route path="/admin/login" element={<AdminLogin />} />
          <Route path="/admin" element={<ProtectedRoute />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminProducts />} />
              <Route path="products/new" element={<ProductFormRoute />} />
              <Route path="products/:id/edit" element={<ProductFormRoute />} />
              <Route path="categories" element={<AdminCategories />} />
              <Route path="orders" element={<AdminOrders />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>

      {backgroundLocation ? (
        <Routes>
          <Route path="/product/:slug" element={<ProductModal />} />
        </Routes>
      ) : null}

      <CartDrawer />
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
              <CartProvider>
                <AppRoutes />
              </CartProvider>
            </StoreProvider>
          </AuthProvider>
        </CurrencyProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
