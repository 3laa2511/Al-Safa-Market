import { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  DEFAULT_STORE_SETTINGS,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_PROMOTIONS,
} from './constants/defaults';
import type {
  AppliedCouponPreview,
  CartItem,
  Category,
  OrderItemSnapshot,
  Product,
  Promotion,
  StoreSettings,
} from './types/market';
import { supabase } from './services/supabaseClient';
import {
  fetchPublicStoreSnapshot,
  STORE_MUTATED_EVENT,
  subscribePublicStoreRealtime,
} from './services/storeService';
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
  const [authReady, setAuthReady] = useState(() => !supabase);

  const [storeSettingsDoc, setStoreSettingsDoc] = useState<StoreSettings | null>(null);
  const [dbCategories, setDbCategories] = useState<Category[] | null>(null);
  const [dbProducts, setDbProducts] = useState<Product[] | null>(null);
  const [dbPromotions, setDbPromotions] = useState<Promotion[]>(DEMO_PROMOTIONS);
  const [hasPersistedSettings, setHasPersistedSettings] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(true);
  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponPreview | null>(null);
  const [openCartSignal, setOpenCartSignal] = useState(0);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setUser(null);
      setAuthReady(true);
      return;
    }

    let mounted = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setUser(data.session?.user ?? null);
        setAuthReady(true);
      })
      .catch(() => {
        if (!mounted) return;
        setUser(null);
        setAuthReady(true);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setUser(session?.user ?? null);
      setAuthReady(true);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const refreshStorefront = useCallback(async () => {
    const snapshot = await fetchPublicStoreSnapshot();
    setStoreSettingsDoc(snapshot.settings);
    setDbCategories(snapshot.categories);
    setDbProducts(snapshot.products);
    setDbPromotions(snapshot.promotions);
    setHasPersistedSettings(snapshot.configured && !snapshot.demoMode);
    setIsDemoMode(snapshot.demoMode);
  }, []);

  useEffect(() => {
    void refreshStorefront();
    const unsubRealtime = subscribePublicStoreRealtime(() => {
      void refreshStorefront();
    });
    const onStoreMutated = () => {
      void refreshStorefront();
    };
    window.addEventListener(STORE_MUTATED_EVENT, onStoreMutated);
    return () => {
      unsubRealtime();
      window.removeEventListener(STORE_MUTATED_EVENT, onStoreMutated);
    };
  }, [refreshStorefront]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors cleanly
    }
    if (cart.length === 0) {
      setAppliedCoupon(null);
    }
  }, [cart]);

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

  const loadingCatalog = dbCategories === null || dbProducts === null;
  const activeCategories = dbCategories ?? DEMO_CATEGORIES;
  const activeProducts = dbProducts ?? DEMO_PRODUCTS;
  const activePromotions = dbPromotions;
  const isUsingDemoData =
    isDemoMode ||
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

  const handleReorderItems = (orderItems: OrderItemSnapshot[]) => {
    if (!Array.isArray(orderItems) || orderItems.length === 0) return;
    const productById = new Map(activeProducts.map((p) => [p.id, p]));
    setCart((prev) => {
      const next = [...prev];
      for (const snap of orderItems) {
        const safeQty = Math.max(1, Math.min(50, Math.floor(snap.quantity || 1)));
        const liveProduct = productById.get(snap.productId);
        if (liveProduct && (!liveProduct.isActive || !liveProduct.isAvailable)) {
          continue;
        }
        const effectiveUnitPrice = liveProduct
          ? getEffectiveProductDiscount(liveProduct, activePromotions).finalPrice
          : snap.unitPrice;
        const existingIndex = next.findIndex((c) => c.productId === snap.productId);
        if (existingIndex >= 0) {
          next[existingIndex] = {
            ...next[existingIndex],
            effectiveUnitPrice,
            quantity: Math.min(50, next[existingIndex].quantity + safeQty),
          };
        } else {
          next.push({
            productId: snap.productId,
            name: liveProduct ? liveProduct.name : snap.name,
            nameAr: liveProduct ? liveProduct.nameAr ?? liveProduct.name : snap.name,
            nameEn: liveProduct ? liveProduct.nameEn ?? '' : snap.name,
            imageUrl: liveProduct?.imageUrl || '',
            unit: liveProduct?.unit || snap.unit,
            price: liveProduct?.price ?? snap.unitPrice,
            salePrice: liveProduct?.salePrice ?? null,
            effectiveUnitPrice,
            quantity: safeQty,
          });
        }
      }
      return next;
    });
    setOpenCartSignal((n) => n + 1);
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
    setAppliedCoupon(null);
  };

  if (pathname.startsWith('/admin')) {
    return (
      <AdminDashboard
        user={user}
        authReady={authReady}
        pathname={pathname}
        onNavigate={navigate}
        settings={effectiveSettings}
        hasPersistedSettings={hasPersistedSettings}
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
      appliedCoupon={appliedCoupon}
      openCartSignal={openCartSignal}
      onApplyCoupon={(coupon) => setAppliedCoupon(coupon)}
      onRemoveCoupon={() => setAppliedCoupon(null)}
      onReorderItems={handleReorderItems}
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
