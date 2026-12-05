import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FolderTree,
  Info,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Mail,
  Menu,
  Package,
  Palette,
  Percent,
  Plus,
  Power,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { usePreferences } from '../../contexts/PreferencesContext';
import { interpolate } from '../../i18n/translations';
import type {
  AdminInvitationRecord,
  AdminPermissionKey,
  AdminUserRecord,
  AuditLogEntry,
  Category,
  Coupon,
  EmailServiceStatus,
  Order,
  Product,
  Promotion,
  StoreSettings,
} from '../../types/market';
import { formatCurrency, getPromotionStatus } from '../../utils/marketLogic';
import {
  isSupabaseClientConfigured,
  signInAdminWithEmail,
  signInAdminWithGoogle,
  signOutAdmin,
} from '../../services/supabaseClient';
import {
  ADMIN_MUTATED_EVENT,
  fetchAdminWorkspace,
  removeDemoCatalog,
  saveStoreSettings,
  seedDemoCatalogAndSettings,
  type AuthenticatedAdminProfile,
} from '../../services/storeService';
import { ThemeLanguageControls } from '../ThemeLanguageControls';
import { AdminOrdersTab } from './AdminOrdersTab';
import { AdminProductsTab } from './AdminProductsTab';
import { AdminCategoriesTab } from './AdminCategoriesTab';
import { AdminPromotionsTab } from './AdminPromotionsTab';
import { AdminCouponsTab } from './AdminCouponsTab';
import { AdminHomepageTab } from './AdminHomepageTab';
import { AdminAppearanceTab, AdminStoreSettingsTab } from './AdminSettingsTabs';
import { AdminTeamTab } from './AdminTeamTab';
import { AdminActivityTab } from './AdminActivityTab';

export type AdminTab =
  | 'overview'
  | 'products'
  | 'categories'
  | 'promotions'
  | 'coupons'
  | 'orders'
  | 'homepage'
  | 'appearance'
  | 'settings'
  | 'administrators'
  | 'activity';

type PeriodFilter = 'today' | '7d' | '30d' | 'all';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  pathname?: string;
  onNavigate?: (to: string) => void;
  settings: StoreSettings;
  hasPersistedSettings: boolean;
  onBackToStore: () => void;
}

function getOrderTimestampMs(createdAt: unknown): number {
  if (!createdAt) return Date.now();
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  return Date.now();
}

function tabFromPath(pathname?: string): AdminTab {
  if (!pathname) return 'overview';
  if (pathname.startsWith('/admin/administrators')) return 'administrators';
  if (pathname.startsWith('/admin/activity')) return 'activity';
  return 'overview';
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  authReady,
  pathname,
  onNavigate,
  settings,
  hasPersistedSettings,
  onBackToStore,
}) => {
  const { lang, dir, t } = usePreferences();
  const [activeTab, setActiveTab] = useState<AdminTab>(() => tabFromPath(pathname));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [openCreateProductSignal, setOpenCreateProductSignal] = useState(0);

  const [adminProfile, setAdminProfile] = useState<AuthenticatedAdminProfile | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [sessionDenied, setSessionDenied] = useState(false);

  const [workspaceSettings, setWorkspaceSettings] = useState<StoreSettings | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [adminInvitations, setAdminInvitations] = useState<AdminInvitationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [emailStatus, setEmailStatus] = useState<EmailServiceStatus | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (pathname?.startsWith('/admin/administrators')) {
      setActiveTab('administrators');
    } else if (pathname?.startsWith('/admin/activity')) {
      setActiveTab('activity');
    }
  }, [pathname]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const hydrateWorkspace = useCallback(async () => {
    if (!user) {
      setAdminProfile(null);
      setSessionChecked(true);
      setSessionDenied(false);
      return;
    }

    try {
      const workspace = await fetchAdminWorkspace();
      setAdminProfile(workspace.admin);
      setWorkspaceSettings(workspace.settings);
      setCategories(workspace.categories);
      setProducts(workspace.products);
      setPromotions(workspace.promotions);
      setCoupons(Array.isArray(workspace.coupons) ? workspace.coupons : []);
      setOrders(workspace.orders);
      setAdminUsers(workspace.adminUsers);
      setAdminInvitations(workspace.adminInvitations);
      setAuditLogs(workspace.auditLogs);
      setSessionDenied(false);
      setSessionChecked(true);
    } catch {
      setAdminProfile(null);
      setSessionDenied(true);
      setSessionChecked(true);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setAdminProfile(null);
      setSessionDenied(false);
      setSessionChecked(true);
      return;
    }
    setSessionChecked(false);
    void hydrateWorkspace();

    const onAdminMutated = () => {
      void hydrateWorkspace();
    };
    window.addEventListener(ADMIN_MUTATED_EVENT, onAdminMutated);

    const pollTimer = window.setInterval(() => {
      void hydrateWorkspace();
    }, 30000);

    return () => {
      window.removeEventListener(ADMIN_MUTATED_EVENT, onAdminMutated);
      window.clearInterval(pollTimer);
    };
  }, [user, hydrateWorkspace]);

  useEffect(() => {
    if (!adminProfile) return;
    fetch('/api/email/status')
      .then((r) => r.json())
      .then((data) => setEmailStatus(data as EmailServiceStatus))
      .catch(() => setEmailStatus({ configured: false, mode: 'unconfigured' }));
  }, [adminProfile]);

  const handleTabSelect = (tab: AdminTab) => {
    setActiveTab(tab);
    setDrawerOpen(false);
    if (!onNavigate) return;
    if (tab === 'administrators') {
      onNavigate('/admin/administrators');
    } else if (tab === 'activity') {
      onNavigate('/admin/activity');
    } else if (pathname && pathname !== '/admin') {
      onNavigate('/admin');
    }
  };

  const handleGoogleSignIn = async () => {
    if (!isSupabaseClientConfigured) {
      setAuthError(t.admin.supabaseNotConfiguredBody);
      return;
    }
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInAdminWithGoogle();
    } catch (err) {
      console.error(err);
      setAuthError(t.errors.generic);
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseClientConfigured) {
      setAuthError(t.admin.supabaseNotConfiguredBody);
      return;
    }
    if (!loginEmail.trim() || !loginPassword) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInAdminWithEmail(loginEmail.trim(), loginPassword);
    } catch (err) {
      console.error(err);
      setAuthError(
        err instanceof Error && err.message ? err.message : t.errors.generic
      );
    } finally {
      setSigningIn(false);
    }
  };

  const activeSettings = workspaceSettings ?? settings;

  const handleSeedDemo = async () => {
    setSeedingDemo(true);
    try {
      await seedDemoCatalogAndSettings(!hasPersistedSettings);
      showToast('ok', t.admin.actionSavedSuccess);
    } catch {
      showToast('err', t.admin.actionErrorGeneric);
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleRemoveDemo = async () => {
    setSeedingDemo(true);
    try {
      await removeDemoCatalog();
      setConfirmClearDemo(false);
      showToast('ok', t.admin.actionSavedSuccess);
    } catch {
      showToast('err', t.admin.actionErrorGeneric);
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleQuickToggleOpen = async () => {
    if (togglingOpen) return;
    setTogglingOpen(true);
    try {
      await saveStoreSettings({ ...activeSettings, isOpen: !activeSettings.isOpen });
      showToast('ok', t.admin.actionSavedSuccess);
    } catch {
      showToast('err', t.admin.actionErrorGeneric);
    } finally {
      setTogglingOpen(false);
    }
  };

  const todayCount = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return orders.filter((o) => getOrderTimestampMs(o.createdAt) >= startOfDay).length;
  }, [orders]);

  const periodOrders = useMemo(() => {
    if (period === 'all') return orders;
    const now = new Date();
    let cutoff = 0;
    if (period === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      cutoff = startOfDay.getTime();
    } else if (period === '7d') {
      cutoff = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    } else if (period === '30d') {
      cutoff = now.getTime() - 30 * 24 * 60 * 60 * 1000;
    }
    return orders.filter((o) => getOrderTimestampMs(o.createdAt) >= cutoff);
  }, [orders, period]);

  const kpis = useMemo(() => {
    const newCount = periodOrders.filter((o) => o.status === 'new').length;
    const preparingCount = periodOrders.filter(
      (o) => o.status === 'confirmed' || o.status === 'preparing' || o.status === 'out_for_delivery'
    ).length;
    const completedCount = periodOrders.filter((o) => o.status === 'delivered').length;
    const totalRevenue = periodOrders
      .filter((o) => o.status !== 'cancelled')
      .reduce((sum, o) => sum + o.total, 0);
    const activePromotionsCount = promotions.filter((p) => getPromotionStatus(p) === 'active').length;
    return {
      newCount,
      todayCount,
      totalCount: periodOrders.length,
      preparingCount,
      completedCount,
      totalRevenue,
      activePromotionsCount,
    };
  }, [periodOrders, todayCount, promotions]);

  const hasDemoItems = useMemo(
    () => products.some((p) => p.isDemo) || categories.some((c) => c.isDemo),
    [products, categories]
  );

  const storeName = lang === 'en' ? activeSettings.storeNameEn : activeSettings.storeNameAr;
  const BackArrow = dir === 'rtl' ? ArrowRight : ArrowLeft;

  if (!authReady || (user && !sessionChecked)) {
    return (
      <div
        dir={dir}
        className="min-h-screen bg-[#F6F7F4] dark:bg-[#0B0D10] text-[#14171A] dark:text-[#F4F5F7] flex items-center justify-center p-6"
      >
        <p className="text-sm font-semibold text-[#687078] dark:text-[#9CA3AF]">
          {t.admin.verifyingSession}
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div
        dir={dir}
        className="min-h-screen bg-[#F6F7F4] dark:bg-[#0B0D10] text-[#14171A] dark:text-[#F4F5F7] flex flex-col items-center justify-center p-6 gap-4"
      >
        <ThemeLanguageControls />
        <div className="max-w-md w-full bg-white dark:bg-[#14181E] border border-[#E2E5E0] dark:border-white/10 rounded-2xl p-8 shadow-sm space-y-5 text-center">
          <div>
            <span className="inline-flex w-12 h-12 rounded-xl bg-[#F97316] text-white items-center justify-center font-display font-extrabold text-xl mb-3">
              {t.brand.emblemChar}
            </span>
            <h1 className="font-display font-extrabold text-xl">
              {t.admin.title} — {storeName}
            </h1>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF] mt-1.5 leading-relaxed">
              {t.admin.loginSubtitle}
            </p>
          </div>

          {!isSupabaseClientConfigured && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs text-start flex items-start gap-2.5">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div className="space-y-0.5">
                <strong className="block font-bold">{t.admin.supabaseNotConfiguredTitle}</strong>
                <p className="opacity-90 leading-relaxed">{t.admin.supabaseNotConfiguredBody}</p>
              </div>
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200 text-xs">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn || !isSupabaseClientConfigured}
            onClick={handleGoogleSignIn}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D5D9D2] dark:border-white/15 bg-white dark:bg-[#1C222B] hover:bg-[#F6F7F4] dark:hover:bg-[#232A36] font-semibold text-sm flex items-center justify-center gap-3 shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{signingIn ? t.common.loading : t.admin.googleSignInBtn}</span>
          </button>

          <form
            onSubmit={handleEmailSignIn}
            className="pt-4 border-t border-[#E2E5E0] dark:border-white/10 space-y-3 text-start"
          >
            <p className="text-xs font-semibold text-[#687078] dark:text-[#9CA3AF] text-center">
              {t.admin.emailSignInTitle}
            </p>
            <div>
              <label className="block text-xs font-bold mb-1">{t.admin.emailLabel}</label>
              <input
                type="email"
                dir="ltr"
                required
                disabled={!isSupabaseClientConfigured || signingIn}
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="owner@example.com"
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-left disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">{t.admin.passwordLabel}</label>
              <input
                type="password"
                dir="ltr"
                required
                disabled={!isSupabaseClientConfigured || signingIn}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#1C222B] border border-[#D5D9D2] dark:border-white/15 text-sm text-left disabled:opacity-50"
              />
            </div>
            <button
              type="submit"
              disabled={signingIn || !isSupabaseClientConfigured}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Mail className="w-4 h-4" />
              <span>{t.admin.emailSignInBtn}</span>
            </button>
          </form>

          <button
            type="button"
            onClick={onBackToStore}
            className="text-xs font-semibold text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-white underline cursor-pointer"
          >
            {t.common.backToStore}
          </button>
        </div>
      </div>
    );
  }

  if (sessionDenied || !adminProfile) {
    return (
      <div
        dir={dir}
        className="min-h-screen bg-[#F6F7F4] dark:bg-[#0B0D10] text-[#14171A] dark:text-[#F4F5F7] flex flex-col items-center justify-center p-6 gap-4"
      >
        <ThemeLanguageControls />
        <div className="max-w-md w-full bg-white dark:bg-[#14181E] border border-red-200 dark:border-red-700/40 rounded-2xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-red-600 dark:text-red-400 mx-auto" />
          <h1 className="font-display font-bold text-lg">{t.admin.unauthorizedTitle}</h1>
          <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
            {interpolate(t.admin.unauthorizedBody, { email: user.email || '' })}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => signOutAdmin()}
              className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer"
            >
              {t.admin.signOut}
            </button>
            <button
              type="button"
              onClick={onBackToStore}
              className="px-4 py-2.5 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-xs font-bold cursor-pointer"
            >
              {t.common.backToStore}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isOwnerRole = adminProfile.isPrimaryOwner || adminProfile.role === 'OWNER';
  const can = (perm: AdminPermissionKey) =>
    isOwnerRole || Boolean(adminProfile.permissions?.[perm]);

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      id: 'overview',
      label: t.admin.tabs.overview,
      icon: <LayoutDashboard className="w-4 h-4" />,
      allowed: true,
    },
    {
      id: 'products',
      label: `${t.admin.tabs.products} (${products.length})`,
      icon: <Package className="w-4 h-4" />,
      allowed: can('manageProducts'),
    },
    {
      id: 'categories',
      label: `${t.admin.tabs.categories} (${categories.length})`,
      icon: <FolderTree className="w-4 h-4" />,
      allowed: can('manageCategories'),
    },
    {
      id: 'promotions',
      label: t.admin.tabs.promotions,
      icon: <Percent className="w-4 h-4" />,
      allowed: can('managePromotions'),
    },
    {
      id: 'coupons',
      label: `${t.admin.tabs.coupons} (${coupons.length})`,
      icon: <Ticket className="w-4 h-4" />,
      allowed: can('managePromotions'),
    },
    {
      id: 'orders',
      label: `${t.admin.tabs.orders} (${orders.length})`,
      icon: <ShoppingBag className="w-4 h-4" />,
      allowed: can('manageOrders'),
    },
    {
      id: 'homepage',
      label: t.admin.tabs.homepage,
      icon: <LayoutTemplate className="w-4 h-4" />,
      allowed: can('manageHomepage'),
    },
    {
      id: 'appearance',
      label: t.admin.tabs.appearance,
      icon: <Palette className="w-4 h-4" />,
      allowed: can('manageAppearance'),
    },
    {
      id: 'settings',
      label: t.admin.tabs.settings,
      icon: <Settings className="w-4 h-4" />,
      allowed: can('manageStoreSettings'),
    },
    {
      id: 'administrators',
      label: t.admin.tabs.administrators,
      icon: <ShieldCheck className="w-4 h-4" />,
      allowed: isOwnerRole || can('manageAdmins'),
    },
    {
      id: 'activity',
      label: t.admin.tabs.activity,
      icon: <Activity className="w-4 h-4" />,
      allowed: isOwnerRole || can('viewAuditLogs'),
    },
  ];

  const visibleNavItems = navItems.filter((item) => item.allowed);

  return (
    <div
      dir={dir}
      className="min-h-screen bg-[#F6F7F4] dark:bg-[#0B0D10] text-[#14171A] dark:text-[#F4F5F7] flex flex-col lg:flex-row transition-colors"
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 bg-white dark:bg-[#14181E] border-e border-[#E2E5E0] dark:border-white/10 flex-col justify-between p-5 shrink-0 no-print">
        <div className="space-y-6">
          <div>
            <h1 className="font-display font-extrabold text-lg text-[#F97316]">{storeName}</h1>
            <p className="text-xs text-[#687078] dark:text-[#9CA3AF] mt-0.5 truncate" dir="ltr">
              {user.email}
            </p>
          </div>

          <nav className="space-y-1">
            {visibleNavItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabSelect(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-[#F97316] text-white'
                    : 'text-[#687078] dark:text-[#9CA3AF] hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] hover:text-[#14171A] dark:hover:text-white'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-[#E2E5E0] dark:border-white/10">
          <button
            type="button"
            onClick={onBackToStore}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E5E0] dark:border-white/15 text-xs font-bold flex items-center justify-center gap-2 hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
          >
            <BackArrow className="w-4 h-4" />
            <span>{t.admin.viewStore}</span>
          </button>
          <button
            type="button"
            onClick={() => signOutAdmin()}
            className="w-full px-3.5 py-2.5 rounded-xl text-red-600 dark:text-red-400 text-xs font-bold flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.admin.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Slide-Over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 lg:hidden flex"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="w-72 max-w-[85vw] bg-white dark:bg-[#14181E] h-full p-5 flex flex-col justify-between shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h1 className="font-display font-extrabold text-lg text-[#F97316]">{storeName}</h1>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t.common.close}
                  className="p-1.5 rounded-lg hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {visibleNavItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabSelect(item.id)}
                    className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 cursor-pointer ${
                      activeTab === item.id
                        ? 'bg-[#F97316] text-white'
                        : 'text-[#687078] dark:text-[#9CA3AF] hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B]'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <div className="space-y-2 pt-4 border-t border-[#E2E5E0] dark:border-white/10">
              <button
                type="button"
                onClick={onBackToStore}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E5E0] dark:border-white/15 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <BackArrow className="w-4 h-4" />
                <span>{t.admin.viewStore}</span>
              </button>
              <button
                type="button"
                onClick={() => signOutAdmin()}
                className="w-full px-3.5 py-2.5 rounded-xl text-red-600 dark:text-red-400 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.admin.signOut}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white dark:bg-[#14181E] border-b border-[#E2E5E0] dark:border-white/10 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Menu"
              className="lg:hidden p-2 rounded-xl border border-[#E2E5E0] dark:border-white/15 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h2 className="font-display font-bold text-base sm:text-lg">
              {visibleNavItems.find((i) => i.id === activeTab)?.label || t.admin.tabs.overview}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <ThemeLanguageControls compact />
            <button
              type="button"
              onClick={onBackToStore}
              className="lg:hidden px-3 py-2 rounded-xl border border-[#E2E5E0] dark:border-white/15 text-xs font-bold cursor-pointer"
            >
              {t.admin.viewStore}
            </button>
          </div>
        </header>

        {/* Mobile Quick Tab Strip */}
        <div className="lg:hidden bg-white dark:bg-[#14181E] border-b border-[#E2E5E0] dark:border-white/10 px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar no-print">
          {visibleNavItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabSelect(item.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#F97316] text-white'
                  : 'bg-[#F6F7F4] dark:bg-[#1C222B] text-[#687078] dark:text-[#9CA3AF]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {/* Global Action Feedback Toast */}
        {toast && (
          <div className="px-4 sm:px-6 pt-4 max-w-6xl w-full mx-auto no-print">
            <div
              role="status"
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${
                toast.type === 'ok'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 border-red-500/30 text-red-700 dark:text-red-300'
              }`}
            >
              <span className="flex items-center gap-2">
                {toast.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="p-0.5 cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Demo Data Management Card */}
              <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-display font-bold text-sm">
                    <Sparkles className="w-4 h-4 text-[#F97316]" />
                    <span>{t.admin.overview.demoTitle}</span>
                  </div>
                  <p className="text-xs text-[#687078] dark:text-[#9CA3AF]">
                    {products.length === 0 && categories.length === 0
                      ? t.admin.overview.demoEmptyHint
                      : hasDemoItems
                        ? t.admin.overview.demoActiveHint
                        : t.admin.overview.demoCleanHint}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(products.length === 0 || !hasPersistedSettings) && (
                    <button
                      type="button"
                      disabled={seedingDemo}
                      onClick={handleSeedDemo}
                      className="px-4 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold cursor-pointer"
                    >
                      {seedingDemo ? t.admin.overview.seedingBtn : t.admin.overview.seedDemoBtn}
                    </button>
                  )}
                  {hasDemoItems && (
                    <button
                      type="button"
                      disabled={seedingDemo}
                      onClick={() => setConfirmClearDemo(true)}
                      className="px-4 py-2 rounded-xl border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 text-xs font-bold flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.admin.overview.removeDemoBtn}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Period Filter + KPIs */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h3 className="font-display font-bold text-base">{t.admin.tabs.overview}</h3>
                <div className="flex items-center gap-1 bg-white dark:bg-[#14181E] border border-[#E2E5E0] dark:border-white/10 rounded-xl p-1">
                  {(
                    [
                      { id: 'today', label: t.admin.overview.periods.today },
                      { id: '7d', label: t.admin.overview.periods.days7 },
                      { id: '30d', label: t.admin.overview.periods.days30 },
                      { id: 'all', label: t.admin.overview.periods.all },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPeriod(p.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        period === p.id
                          ? 'bg-[#F97316] text-white'
                          : 'text-[#687078] dark:text-[#9CA3AF] hover:text-[#14171A] dark:hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-amber-500/30 p-4">
                  <span className="text-xs text-amber-700 dark:text-amber-300 block">
                    {t.admin.overview.kpiNewOrders}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular text-[#F97316] mt-1 block">
                    {kpis.newCount}
                  </strong>
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiTodayOrders}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular mt-1 block">
                    {kpis.todayCount}
                  </strong>
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiTotalOrders}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular mt-1 block">
                    {kpis.totalCount}
                  </strong>
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiPreparingOrders}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular mt-1 block">
                    {kpis.preparingCount}
                  </strong>
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiCompletedOrders}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular text-emerald-500 mt-1 block">
                    {kpis.completedCount}
                  </strong>
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiProductsCount}
                  </span>
                  <strong className="font-display font-extrabold text-2xl font-tabular mt-1 block">
                    {products.length}
                  </strong>
                </div>

                <div className="col-span-2 lg:col-span-2 xl:col-span-1 bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-4">
                  <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                    {t.admin.overview.kpiTotalValue}
                  </span>
                  <strong className="font-display font-extrabold text-lg font-tabular text-[#F97316] mt-1 block truncate">
                    {formatCurrency(kpis.totalRevenue, lang)}
                  </strong>
                </div>
              </div>

              {/* Recent Orders + Quick Store Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-base">
                      {t.admin.overview.recentOrdersTitle}
                    </h4>
                    <button
                      type="button"
                      onClick={() => handleTabSelect('orders')}
                      className="text-xs font-bold text-[#F97316] hover:underline cursor-pointer"
                    >
                      {t.admin.overview.viewAllOrders}
                    </button>
                  </div>

                  {orders.length === 0 ? (
                    <p className="text-sm text-[#687078] dark:text-[#9CA3AF] py-8 text-center">
                      {t.admin.overview.noOrdersYet}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E2E5E0] dark:divide-white/10 text-sm">
                      {orders.slice(0, 6).map((order) => (
                        <li key={order.id} className="py-3 flex items-center justify-between gap-3">
                          <div>
                            <span className="font-mono-num font-bold">{order.orderNumber}</span>
                            <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                              {order.customerName} · {order.deliveryArea}
                            </span>
                          </div>
                          <div className="text-end">
                            <span className="font-bold font-tabular text-[#F97316] block">
                              {formatCurrency(order.total, lang)}
                            </span>
                            <span className="text-xs text-[#687078] dark:text-[#9CA3AF]">
                              {t.orderStatus[order.status]}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-white dark:bg-[#14181E] rounded-2xl border border-[#E2E5E0] dark:border-white/10 p-5 space-y-3">
                  <h4 className="font-display font-bold text-base">
                    {t.admin.overview.quickControlsTitle}
                  </h4>

                  <div className="p-3.5 rounded-xl bg-[#F6F7F4] dark:bg-[#1C222B] border border-[#E2E5E0] dark:border-white/10 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs text-[#687078] dark:text-[#9CA3AF] block">
                        {t.admin.overview.storeOnlineStatus}
                      </span>
                      <strong
                        className={`text-sm font-bold ${
                          activeSettings.isOpen ? 'text-emerald-500' : 'text-red-500'
                        }`}
                      >
                        {activeSettings.isOpen ? t.common.open : t.common.closed}
                      </strong>
                    </div>
                    <button
                      type="button"
                      disabled={togglingOpen}
                      onClick={handleQuickToggleOpen}
                      aria-label={t.admin.overview.storeOnlineStatus}
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeSettings.isOpen ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{activeSettings.isOpen ? t.common.open : t.common.closed}</span>
                    </button>
                  </div>

                  <p className="text-xs text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
                    {t.admin.overview.quickPriceTip}
                  </p>

                  <h5 className="text-xs font-bold text-[#687078] dark:text-[#9CA3AF] pt-1">
                    {t.admin.overview.quickActionsTitle}
                  </h5>

                  <button
                    type="button"
                    onClick={() => {
                      handleTabSelect('products');
                      setOpenCreateProductSignal((n) => n + 1);
                    }}
                    className="w-full p-3 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-bold text-start flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t.admin.overview.quickActionAddProduct}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabSelect('promotions')}
                    className="w-full p-3 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold text-start hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                  >
                    {t.admin.overview.quickActionAddPromotion}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabSelect('categories')}
                    className="w-full p-3 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold text-start hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                  >
                    {t.admin.overview.quickActionManageCategories}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabSelect('orders')}
                    className="w-full p-3 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold text-start hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                  >
                    {t.admin.overview.quickActionViewOrders}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabSelect('settings')}
                    className="w-full p-3 rounded-xl border border-[#E2E5E0] dark:border-white/10 text-xs font-semibold text-start hover:bg-[#F6F7F4] dark:hover:bg-[#1C222B] cursor-pointer"
                  >
                    {t.admin.overview.quickActionEditSettings}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'orders' && (
            <AdminOrdersTab orders={orders} settings={activeSettings} onNotify={showToast} />
          )}

          {activeTab === 'products' && (
            <AdminProductsTab
              products={products}
              categories={categories}
              onNotify={showToast}
              openCreateSignal={openCreateProductSignal}
            />
          )}

          {activeTab === 'categories' && (
            <AdminCategoriesTab
              categories={categories}
              products={products}
              onNotify={showToast}
            />
          )}

          {activeTab === 'promotions' && (
            <AdminPromotionsTab
              promotions={promotions}
              products={products}
              onNotify={showToast}
            />
          )}

          {activeTab === 'coupons' && (
            <AdminCouponsTab coupons={coupons} onNotify={showToast} />
          )}

          {activeTab === 'homepage' && (
            <AdminHomepageTab
              settings={activeSettings}
              products={products}
              onNotify={showToast}
            />
          )}

          {activeTab === 'appearance' && (
            <AdminAppearanceTab settings={activeSettings} onNotify={showToast} />
          )}

          {activeTab === 'settings' && (
            <AdminStoreSettingsTab
              settings={activeSettings}
              categories={categories}
              products={products}
              orders={orders}
              promotions={promotions}
              coupons={coupons}
              emailStatus={emailStatus}
              onNotify={showToast}
            />
          )}

          {activeTab === 'administrators' && (
            <AdminTeamTab
              admins={adminUsers}
              invitations={adminInvitations}
              onNotify={showToast}
            />
          )}

          {activeTab === 'activity' && <AdminActivityTab logs={auditLogs} />}
        </main>
      </div>

      {confirmClearDemo && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#14181E] text-[#14171A] dark:text-[#F4F5F7] border border-transparent dark:border-white/10 max-w-md w-full rounded-2xl p-6 space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg">
              {t.admin.overview.confirmRemoveDemoTitle}
            </h3>
            <p className="text-sm text-[#687078] dark:text-[#9CA3AF] leading-relaxed">
              {t.admin.overview.confirmRemoveDemoBody}
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmClearDemo(false)}
                className="px-4 py-2 rounded-xl border border-[#D5D9D2] dark:border-white/15 text-sm font-semibold cursor-pointer"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={seedingDemo}
                onClick={handleRemoveDemo}
                className="px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer"
              >
                {t.common.confirmDelete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
