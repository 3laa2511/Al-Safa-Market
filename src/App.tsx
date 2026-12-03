import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from './constants/defaults';
import type { CartItem, Category, Product, Promotion, StoreSettings } from './types/market';
import { auth } from './firebase/config';
import {
  subscribePublicCategories,
  subscribePublicProducts,
  subscribePublicPromotions,
  subscribeStoreSettings,
} from './firebase/firestoreService';
import { getEffectiveProductDiscount } from './utils/marketLogic';
import { PreferencesProvider, usePreferences } from './contexts/PreferencesContext';
import { StorefrontView } from './components/StorefrontView';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';

const CART_STORAGE_KEY = 'alsafa_market_cart_v1';

function loadInitialCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function AppContent() {
  const { lang } = usePreferences();
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [storeSettingsDoc, setStoreSettingsDoc] = useState<StoreSettings | null>(null);
  const [fsCategories, setFsCategories] = useState<Category[] | null>(null);
  const [fsProducts, setFsProducts] = useState<Product[] | null>(null);
  const [fsPromotions, setFsPromotions] = useState<Promotion[]>(DEMO_PROMOTIONS);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsubSettings = subscribeStoreSettings(
      (data) => setStoreSettingsDoc(data),
      (err) => setFirestoreError(err)
    );
    const unsubCats = subscribePublicCategories(
      (data) => setFsCategories(data),
      (err) => setFirestoreError(err)
    );
    const unsubProds = subscribePublicProducts(
      (data) => setFsProducts(data),
      (err) => setFirestoreError(err)
    );
    const unsubPromos = subscribePublicPromotions(
      (data) => setFsPromotions(data),
      (err) => console.warn('Promotions listener fallback:', err.message)
    );
    return () => {
      unsubSettings();
      unsubCats();
      unsubProds();
      unsubPromos();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [cart]);

  if (firestoreError) {
    throw firestoreError;
  }

  const effectiveSettings: StoreSettings = storeSettingsDoc ?? DEFAULT_STORE_SETTINGS;

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', effectiveSettings.primaryColor);
    root.style.setProperty('--brand-secondary', effectiveSettings.secondaryColor);
    root.style.setProperty('--brand-accent', effectiveSettings.accentColor);
    document.title =
      lang === 'en'
        ? `${effectiveSettings.storeNameEn} | ${effectiveSettings.storeNameAr}`
        : `${effectiveSettings.storeNameAr} | ${effectiveSettings.storeNameEn}`;
  }, [effectiveSettings, lang]);

  const loadingCatalog = fsCategories === null || fsProducts === null;
  const isFirestoreEmpty =
    fsCategories !== null &&
    fsProducts !== null &&
    fsCategories.length === 0 &&
    fsProducts.length === 0;

  const activeCategories = isFirestoreEmpty ? DEMO_CATEGORIES : fsCategories ?? [];
  const activeProducts = isFirestoreEmpty ? DEMO_PRODUCTS : fsProducts ?? [];
  const activePromotions = isFirestoreEmpty ? DEMO_PROMOTIONS : fsPromotions;
  const isUsingDemoData =
    isFirestoreEmpty ||
    activeProducts.some((p) => p.isDemo) ||
    activeCategories.some((c) => c.isDemo);

  const navigate = (to: string) => {
    if (window.location.pathname === to) return;
    window.history.pushState({}, '', to);
    setPathname(to);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleAddToCart = (product: Product, quantity = 1) => {
    const safeQty = Math.max(1, Math.min(50, Math.floor(quantity)));
    const pricing = getEffectiveProductDiscount(product, activePromotions);
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id
            ? {
                ...item,
                effectiveUnitPrice: pricing.finalPrice,
                quantity: Math.min(50, item.quantity + safeQty),
              }
            : item
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          nameAr: product.nameAr ?? product.name,
          nameEn: product.nameEn ?? '',
          imageUrl: product.imageUrl,
          unit: product.unit,
          price: product.price,
          salePrice: product.salePrice ?? null,
          effectiveUnitPrice: pricing.finalPrice,
          quantity: safeQty,
        },
      ];
    });
  };

  const handleUpdateCartQuantity = (productId: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: Math.min(50, Math.floor(nextQty)) }
          : item
      )
    );
  };

  const handleRemoveFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  if (pathname.startsWith('/admin')) {
    return (
      <AdminDashboard
        user={user}
        authReady={authReady}
        pathname={pathname}
        onNavigate={navigate}
        settings={effectiveSettings}
        hasPersistedSettings={storeSettingsDoc !== null}
        onBackToStore={() => navigate('/')}
      />
    );
  }

  return (
    <StorefrontView
      settings={effectiveSettings}
      categories={activeCategories}
      products={activeProducts}
      promotions={activePromotions}
      loading={loadingCatalog}
      isUsingDemoData={isUsingDemoData}
      cart={cart}
      onAddToCart={handleAddToCart}
      onUpdateCartQuantity={handleUpdateCartQuantity}
      onRemoveFromCart={handleRemoveFromCart}
      onClearCart={handleClearCart}
      onGoToAdmin={() => navigate('/admin')}
    />
  );
}

export default function App() {
  return (
    <PreferencesProvider>
      <ErrorBoundary>
        <AppContent />
      </ErrorBoundary>
    </PreferencesProvider>
  );
}
