export type OrderStatus =
  | 'new'
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface StatusHistoryEntry {
  status: OrderStatus;
  updatedAt: string;
  updatedBy?: string;
  note?: string;
}

export type HomepageSectionId =
  | 'categories'
  | 'promotions'
  | 'featured'
  | 'offers'
  | 'new'
  | 'popular'
  | 'catalog';

export interface HomepageSectionConfig {
  id: HomepageSectionId;
  titleAr: string;
  titleEn: string;
  subtitleAr?: string;
  subtitleEn?: string;
  visible: boolean;
  sortOrder: number;
}

export interface PromoBannerSlide {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  badgeAr: string;
  badgeEn: string;
  ctaLabelAr: string;
  ctaLabelEn: string;
  ctaTarget: string;
  imageUrl: string;
  imagePath?: string;
  isActive: boolean;
  sortOrder: number;
}

export interface ProductImageItem {
  url: string;
  path?: string;
  altAr?: string;
  altEn?: string;
}

export type DiscountType = 'none' | 'percentage' | 'fixed';

export type PromotionStatus = 'draft' | 'scheduled' | 'active' | 'expired';

export interface Promotion {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  badgeAr: string;
  badgeEn: string;
  imageUrl: string;
  imagePath?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  productIds: string[];
  categoryId?: string;
  startAt: string;
  endAt: string;
  isActive: boolean;
  sortOrder: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ProductSortOption = 'default' | 'price_asc' | 'price_desc' | 'discount' | 'newest';

export interface StoreSettings {
  storeNameAr: string;
  storeNameEn: string;
  storeSubtitleAr?: string;
  storeSubtitleEn?: string;
  logoUrl: string;
  logoPath?: string;
  whatsappNumber: string;
  phoneNumber: string;
  contactEmail: string;
  address: string;
  addressEn?: string;
  openingHours: string;
  openingHoursEn?: string;
  deliveryInfo: string;
  deliveryInfoEn?: string;
  estimatedDeliveryTimeAr?: string;
  estimatedDeliveryTimeEn?: string;
  isOpen: boolean;
  onlineOrderingEnabled?: boolean;
  deliveryFee: number;
  freeDeliveryThreshold?: number;
  minimumOrder: number;
  deliveryAreas: string[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor?: string;
  surfaceColor?: string;
  textColor?: string;
  heroTitle: string;
  heroTitleEn?: string;
  heroSubtitle: string;
  heroSubtitleEn?: string;
  heroImageUrl: string;
  heroImagePath?: string;
  promoBannerText: string;
  promoBannerTextEn?: string;
  showPromoBanner: boolean;
  announcementAr?: string;
  announcementEn?: string;
  showAnnouncementBar?: boolean;
  showCategoriesSection: boolean;
  showFeaturedSection: boolean;
  showOffersSection: boolean;
  showPopularSection: boolean;
  showNewSection: boolean;
  banners?: PromoBannerSlide[];
  homepageSections?: HomepageSectionConfig[];
  productsPerRow?: 2 | 3 | 4;
  defaultSort?: ProductSortOption;
  showUnavailableProducts?: boolean;
  updatedAt?: unknown;
}

export interface Category {
  id: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  imageUrl: string;
  imagePath?: string;
  isActive: boolean;
  sortOrder: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  description: string;
  descriptionAr?: string;
  descriptionEn?: string;
  sku?: string;
  packageSize?: string;
  imageUrl: string;
  imagePath?: string;
  galleryImages?: ProductImageItem[];
  categoryId: string;
  price: number;
  salePrice?: number | null;
  discountType?: DiscountType;
  discountValue?: number | null;
  discountStartAt?: string | null;
  discountEndAt?: string | null;
  unit: string;
  stockQuantity?: number | null;
  trackStock?: boolean;
  isActive: boolean;
  isAvailable: boolean;
  isFeatured: boolean;
  isPopular: boolean;
  isNew: boolean;
  badges?: string[];
  sortOrder: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  productId: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  imageUrl: string;
  unit: string;
  price: number;
  salePrice?: number | null;
  effectiveUnitPrice?: number;
  quantity: number;
}

export interface OrderItemSnapshot {
  productId: string;
  name: string;
  unit: string;
  unitPrice: number;
  originalPrice?: number;
  discountApplied?: number;
  quantity: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryArea: string;
  deliveryAddress: string;
  landmark: string;
  preferredDeliveryTime: string;
  notes: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  originalSubtotal?: number;
  couponCode?: string;
  couponDiscount?: number;
  deliveryFee: number;
  total: number;
  pricingSource?: 'client' | 'server';
  idempotencyKey?: string;
  paymentMethod: 'cash_on_delivery';
  status: OrderStatus;
  statusHistory: StatusHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Coupon {
  id: string;
  code: string;
  descriptionAr: string;
  descriptionEn: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  maxUses?: number | null;
  usedCount: number;
  startAt: string;
  endAt: string;
  isActive: boolean;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppliedCouponPreview {
  valid: boolean;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  discountAmount: number;
  descriptionAr?: string;
  descriptionEn?: string;
  reason?: string;
}

export interface TrackedOrderView {
  orderNumber: string;
  status: OrderStatus;
  statusHistory: Array<{
    status: OrderStatus;
    updatedAt: string;
    note?: string;
  }>;
  deliveryArea: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  couponCode?: string;
  couponDiscount?: number;
  deliveryFee: number;
  total: number;
  createdAt?: string;
  estimatedDeliveryTimeAr?: string;
  estimatedDeliveryTimeEn?: string;
}

export interface LocalOrderReceipt {
  orderNumber: string;
  customerPhone: string;
  status: OrderStatus;
  statusHistory: Array<{ status: OrderStatus; updatedAt: string; note?: string }>;
  deliveryArea: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  couponCode?: string;
  couponDiscount?: number;
  deliveryFee: number;
  total: number;
  createdAt: string;
}

export interface CheckoutFormInput {
  customerName: string;
  customerPhone: string;
  deliveryArea: string;
  deliveryAddress: string;
  landmark: string;
  preferredDeliveryTime: string;
  notes: string;
  couponCode?: string;
}

export interface EmailServiceStatus {
  configured: boolean;
  mode: 'smtp' | 'unconfigured';
  recipientHint?: string;
}

export type AdminRole =
  | 'OWNER'
  | 'MANAGER'
  | 'SALES_EMPLOYEE'
  | 'WAREHOUSE_EMPLOYEE'
  | 'ACCOUNTANT'
  | 'DRIVER'
  | 'CATALOG_EDITOR'
  | 'ORDER_MANAGER'
  | 'SUPPORT_VIEWER';

export type AdminPermissionKey =
  | 'manageProducts'
  | 'managePrices'
  | 'manageCategories'
  | 'managePromotions'
  | 'manageOrders'
  | 'manageHomepage'
  | 'manageAppearance'
  | 'manageStoreSettings'
  | 'manageAdmins'
  | 'viewAuditLogs';

export type AdminPermissions = Record<AdminPermissionKey, boolean>;

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  phone?: string;
  role: AdminRole;
  status: 'active' | 'disabled' | 'revoked';
  permissions: AdminPermissions;
  invitedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface AdminInvitationRecord {
  id: string;
  email: string;
  displayName?: string;
  driverPhone?: string;
  driverVehicleInfo?: string;
  role: AdminRole;
  permissions: AdminPermissions;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedByEmail: string;
  createdAt?: unknown;
  expiresAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt?: unknown;
}
