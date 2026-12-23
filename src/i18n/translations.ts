import type { AdminRole, OrderStatus } from '../types/market';

export type Language = 'ar' | 'en';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface TranslationDictionary {
  brand: {
    arabicName: string;
    englishName: string;
    emblemChar: string;
  };
  common: {
    currency: string;
    cashOnDelivery: string;
    loading: string;
    save: string;
    saving: string;
    saved: string;
    cancel: string;
    close: string;
    edit: string;
    delete: string;
    confirmDelete: string;
    add: string;
    search: string;
    all: string;
    defaultLabel: string;
    backToStore: string;
    retry: string;
    reloadPage: string;
    open: string;
    closed: string;
    available: string;
    unavailable: string;
    hidden: string;
    visible: string;
    featured: string;
    demoBadge: string;
    missingEnBadge: string;
    moveUp: string;
    moveDown: string;
    remove: string;
    replace: string;
    preview: string;
    optional: string;
    active: string;
    inactive: string;
    selectedCount: string;
    clearSelection: string;
    pageOf: string;
    previous: string;
    next: string;
  };
  theme: {
    label: string;
    light: string;
    dark: string;
    system: string;
  };
  language: {
    label: string;
    arabic: string;
    english: string;
  };
  nav: {
    categories: string;
    products: string;
    offers: string;
    contact: string;
    trackOrder: string;
    cart: string;
    adminPortal: string;
    dismissPromo: string;
  };
  pwa: {
    installBtn: string;
    installIosBtn: string;
    iosModalTitle: string;
    iosStep1: string;
    iosStep2: string;
    offlineBanner: string;
  };
  tracking: {
    buttonLabel: string;
    modalTitle: string;
    subtitle: string;
    orderNumberLabel: string;
    orderNumberPlaceholder: string;
    phoneLabel: string;
    phonePlaceholder: string;
    lookupBtn: string;
    searchingBtn: string;
    recentOrdersLabel: string;
    notFoundError: string;
    invalidInputError: string;
    demoLocalNote: string;
    statusTimelineTitle: string;
    itemsTitle: string;
    deliveryAreaLabel: string;
    estimatedTimeLabel: string;
    reorderBtn: string;
    reorderedToast: string;
  };
  coupons: {
    title: string;
    inputPlaceholder: string;
    applyBtn: string;
    applyingBtn: string;
    removeBtn: string;
    appliedBadge: string;
    discountLabel: string;
    demoHint: string;
    errors: {
      COUPON_NOT_FOUND: string;
      COUPON_INACTIVE: string;
      COUPON_NOT_STARTED: string;
      COUPON_EXPIRED: string;
      COUPON_USAGE_LIMIT: string;
      COUPON_MIN_ORDER_NOT_MET: string;
      RATE_LIMITED: string;
      GENERIC: string;
    };
  };
  storefront: {
    openNowBadge: string;
    closedNowBadge: string;
    onlineOrderingPausedBadge: string;
    onlineOrderingPausedNotice: string;
    browseProductsCta: string;
    todayOffersCta: string;
    deliveryFeeLabel: string;
    freeDeliveryLabel: string;
    freeDeliveryOver: string;
    freeDeliveryProgress: string;
    freeDeliveryUnlocked: string;
    estimatedDeliveryLabel: string;
    minimumOrderLabel: string;
    paymentMethodLabel: string;
    deliveryOnlyNotice: string;
    demoNotice: string;
    categoriesTitle: string;
    categoriesSubtitle: string;
    showAllCategories: string;
    promotionsTitle: string;
    promotionsSubtitle: string;
    offersTitle: string;
    offersSubtitle: string;
    viewAllOffers: string;
    featuredTitle: string;
    featuredSubtitle: string;
    popularTitle: string;
    newTitle: string;
    catalogAllTitle: string;
    catalogOffersTitle: string;
    showingCount: string;
    searchPlaceholder: string;
    mobileSearchPlaceholder: string;
    sortLabel: string;
    sortDefault: string;
    sortPriceAsc: string;
    sortPriceDesc: string;
    sortDiscount: string;
    sortNewest: string;
    offersFilterTab: string;
    emptyTitle: string;
    emptySubtitle: string;
    resetFiltersBtn: string;
    discountTag: string;
    saveAmountTag: string;
    newBadge: string;
    bestSellerBadge: string;
    addToCartBtn: string;
    bottomCartItems: string;
    bottomCartCheckout: string;
    hoursTitle: string;
    deliveryTitle: string;
    deliveryAreasPrefix: string;
    contactTitle: string;
    whatsappContactBtn: string;
    rightsReserved: string;
  };
  productModal: {
    unitPriceLabel: string;
    availableForOrder: string;
    currentlyUnavailable: string;
    stockRemaining: string;
    skuLabel: string;
    packageSizeLabel: string;
    quantityLabel: string;
    addWithTotal: string;
    defaultDescription: string;
  };
  cart: {
    title: string;
    emptyTitle: string;
    emptySubtitle: string;
    browseBtn: string;
    clearBtn: string;
    subtotal: string;
    deliveryFee: string;
    freeLabel: string;
    finalTotal: string;
    minimumOrderWarning: string;
    storeClosedWarning: string;
    orderingPausedWarning: string;
    checkoutBtn: string;
  };
  checkout: {
    modalTitle: string;
    successModalTitle: string;
    savedBannerTitle: string;
    orderNumberLabel: string;
    whatsappInstruction: string;
    openWhatsappBtn: string;
    copyDetailsBtn: string;
    copiedBtn: string;
    placeholderWhatsappNotice: string;
    backToShoppingBtn: string;
    fullNameLabel: string;
    fullNamePlaceholder: string;
    phoneLabel: string;
    phonePlaceholder: string;
    areaLabel: string;
    addressLabel: string;
    addressPlaceholder: string;
    landmarkLabel: string;
    landmarkPlaceholder: string;
    preferredTimeLabel: string;
    preferredTimePlaceholder: string;
    notesLabel: string;
    notesPlaceholder: string;
    orderSummaryTitle: string;
    submitBtn: string;
    submittingBtn: string;
    submitError: string;
    serverPricingVerified: string;
    validation: {
      storeClosed: string;
      emptyCart: string;
      minimumOrder: string;
      nameTooShort: string;
      nameTooLong: string;
      invalidPhone: string;
      areaRequired: string;
      addressTooShort: string;
      addressTooLong: string;
      landmarkTooLong: string;
      notesTooLong: string;
    };
  };
  orderStatus: Record<OrderStatus, string>;
  errors: {
    boundaryTitle: string;
    generic: string;
    quota: string;
    permissions: string;
  };
  storage: {
    uploadBtn: string;
    uploadingBtn: string;
    replaceBtn: string;
    removeBtn: string;
    dropHint: string;
    allowedFormats: string;
    invalidFileType: string;
    fileTooLarge: string;
    uploadFailed: string;
    permissionDenied: string;
    notConfigured: string;
    uploadSuccess: string;
    urlFallbackLabel: string;
  };
  admin: {
    title: string;
    loginSubtitle: string;
    googleSignInBtn: string;
    emailSignInTitle: string;
    emailLabel: string;
    passwordLabel: string;
    emailSignInBtn: string;
    supabaseNotConfiguredTitle: string;
    supabaseNotConfiguredBody: string;
    verifyingSession: string;
    unauthorizedTitle: string;
    unauthorizedBody: string;
    signOut: string;
    viewStore: string;
    actionSavedSuccess: string;
    actionErrorGeneric: string;
    tabs: {
      overview: string;
      products: string;
      categories: string;
      promotions: string;
      coupons: string;
      orders: string;
      homepage: string;
      appearance: string;
      settings: string;
      administrators: string;
      activity: string;
    };
    overview: {
      demoTitle: string;
      demoEmptyHint: string;
      demoActiveHint: string;
      demoCleanHint: string;
      seedDemoBtn: string;
      seedingBtn: string;
      removeDemoBtn: string;
      confirmRemoveDemoTitle: string;
      confirmRemoveDemoBody: string;
      periodLabel: string;
      periods: {
        today: string;
        days7: string;
        days30: string;
        all: string;
      };
      kpiNewOrders: string;
      kpiTodayOrders: string;
      kpiTotalOrders: string;
      kpiPreparingOrders: string;
      kpiCompletedOrders: string;
      kpiTotalValue: string;
      kpiProductsCount: string;
      kpiActivePromotions: string;
      recentOrdersTitle: string;
      viewAllOrders: string;
      noOrdersYet: string;
      quickControlsTitle: string;
      quickActionsTitle: string;
      storeOnlineStatus: string;
      toggleStoreOpen: string;
      quickPriceTip: string;
      quickActionAddProduct: string;
      quickActionAddPromotion: string;
      quickActionManageCategories: string;
      quickActionViewOrders: string;
      quickActionEditSettings: string;
    };
    products: {
      searchPlaceholder: string;
      allCategories: string;
      allAvailability: string;
      onlyAvailable: string;
      onlyUnavailable: string;
      onlyHidden: string;
      missingEnglishFilter: string;
      sortOrderLabel: string;
      sortDefault: string;
      sortPriceAsc: string;
      sortPriceDesc: string;
      sortNewest: string;
      addNewBtn: string;
      exportCsvBtn: string;
      emptyList: string;
      priceLabel: string;
      salePriceLabel: string;
      quickSaveBtn: string;
      priceSavedMsg: string;
      priceErrorMsg: string;
      productSavedMsg: string;
      productDeletedMsg: string;
      productReferencedError: string;
      bulkDeletePartialError: string;
      bulkBarLabel: string;
      bulkSetVisible: string;
      bulkSetHidden: string;
      bulkSetAvailable: string;
      bulkSetUnavailable: string;
      bulkApplyDiscountBtn: string;
      bulkDiscountPrompt: string;
      bulkDeleteBtn: string;
      bulkUpdatedMsg: string;
      editModalTitle: string;
      createModalTitle: string;
      nameArLabel: string;
      nameEnLabel: string;
      descArLabel: string;
      descEnLabel: string;
      skuLabel: string;
      packageSizeLabel: string;
      categoryLabel: string;
      unitLabel: string;
      stockQtyLabel: string;
      trackStockLabel: string;
      discountTypeLabel: string;
      discountTypeNone: string;
      discountTypePercent: string;
      discountTypeFixed: string;
      discountValueLabel: string;
      discountStartLabel: string;
      discountEndLabel: string;
      imageLabel: string;
      galleryTitle: string;
      galleryAddPlaceholder: string;
      galleryAddBtn: string;
      flags: {
        isActive: string;
        isAvailable: string;
        isFeatured: string;
        isPopular: string;
        isNew: string;
      };
      deleteTitle: string;
      deleteBody: string;
      confirmDeleteBtn: string;
    };
    categories: {
      heading: string;
      subheading: string;
      addBtn: string;
      productsCount: string;
      sortLabel: string;
      nameArLabel: string;
      nameEnLabel: string;
      imageLabel: string;
      activeLabel: string;
      createTitle: string;
      editTitle: string;
      savedMsg: string;
      deletedMsg: string;
      blockedDeleteTitle: string;
      blockedDeleteBody: string;
      confirmDeleteTitle: string;
      confirmDeleteBody: string;
    };
    promotions: {
      heading: string;
      subheading: string;
      addBtn: string;
      emptyList: string;
      statusAll: string;
      statusActive: string;
      statusScheduled: string;
      statusExpired: string;
      statusDraft: string;
      createTitle: string;
      editTitle: string;
      titleArLabel: string;
      titleEnLabel: string;
      descArLabel: string;
      descEnLabel: string;
      badgeArLabel: string;
      badgeEnLabel: string;
      discountTypeLabel: string;
      discountValueLabel: string;
      startAtLabel: string;
      endAtLabel: string;
      productsPickerLabel: string;
      activeToggleLabel: string;
      savedMsg: string;
      deletedMsg: string;
      confirmDeleteTitle: string;
      confirmDeleteBody: string;
      validationTitle: string;
      validationDiscount: string;
      validationDates: string;
    };
    homepage: {
      heading: string;
      subheading: string;
      bannersHeading: string;
      addBannerBtn: string;
      bannerTitleAr: string;
      bannerTitleEn: string;
      bannerDescAr: string;
      bannerDescEn: string;
      bannerBadgeAr: string;
      bannerBadgeEn: string;
      bannerCtaAr: string;
      bannerCtaEn: string;
      bannerTargetLabel: string;
      sectionsHeading: string;
      sectionsHint: string;
      sectionTitleAr: string;
      sectionTitleEn: string;
      announcementsHeading: string;
      announcementAr: string;
      announcementEn: string;
      showAnnouncementBar: string;
      promoTickerHeading: string;
      promoTextAr: string;
      promoTextEn: string;
      showPromoBanner: string;
      featuredPickerTitle: string;
      featuredPickerHint: string;
      saveBtn: string;
      savedMsg: string;
    };
    appearance: {
      title: string;
      subtitle: string;
      presetsHeading: string;
      presetCharcoalOrange: string;
      presetFreshGreen: string;
      primaryColor: string;
      secondaryColor: string;
      accentColor: string;
      backgroundColor: string;
      surfaceColor: string;
      textColor: string;
      logoUrl: string;
      heroImageUrl: string;
      heroTitleAr: string;
      heroTitleEn: string;
      heroSubtitleAr: string;
      heroSubtitleEn: string;
      layoutHeading: string;
      productsPerRowLabel: string;
      defaultSortLabel: string;
      showUnavailableLabel: string;
      saveBtn: string;
      savedMsg: string;
    };
    settings: {
      title: string;
      subtitle: string;
      whatsappWarning: string;
      storeNameAr: string;
      storeNameEn: string;
      storeSubtitleAr: string;
      storeSubtitleEn: string;
      whatsappNumber: string;
      phoneNumber: string;
      contactEmail: string;
      storeStatusLabel: string;
      onlineOrderingLabel: string;
      deliveryFee: string;
      freeDeliveryThreshold: string;
      minimumOrder: string;
      estimatedDeliveryAr: string;
      estimatedDeliveryEn: string;
      addressAr: string;
      addressEn: string;
      hoursAr: string;
      hoursEn: string;
      deliveryInfoAr: string;
      deliveryInfoEn: string;
      deliveryAreasLabel: string;
      saveBtn: string;
      savedMsg: string;
      emailTitle: string;
      emailActive: string;
      emailInactive: string;
      emailActiveHint: string;
      emailTestBtn: string;
      emailTestingBtn: string;
      emailInactiveHint: string;
      backupTitle: string;
      backupExportJsonBtn: string;
      backupHint: string;
    };
    orders: {
      searchPlaceholder: string;
      emptyList: string;
      colOrderNum: string;
      colDate: string;
      colCustomer: string;
      colPhone: string;
      colTotal: string;
      colPayment: string;
      colStatus: string;
      colAction: string;
      detailsBtn: string;
      detailTitle: string;
      itemsHeading: string;
      itemName: string;
      itemQty: string;
      itemPrice: string;
      itemTotal: string;
      updateStatusLabel: string;
      historyLabel: string;
      printBtn: string;
      exportCsvBtn: string;
      couponLabel: string;
      whatsappCustomerBtn: string;
      statusSavedMsg: string;
    };
    coupons: {
      heading: string;
      subheading: string;
      addBtn: string;
      emptyList: string;
      colCode: string;
      colDiscount: string;
      colMinOrder: string;
      colUsage: string;
      colValidity: string;
      colStatus: string;
      createTitle: string;
      editTitle: string;
      codeLabel: string;
      descArLabel: string;
      descEnLabel: string;
      discountTypeLabel: string;
      discountValueLabel: string;
      minOrderLabel: string;
      maxDiscountLabel: string;
      maxUsesLabel: string;
      startAtLabel: string;
      endAtLabel: string;
      activeToggleLabel: string;
      unlimitedLabel: string;
      savedMsg: string;
      deletedMsg: string;
      confirmDeleteTitle: string;
      confirmDeleteBody: string;
      validationCode: string;
      validationDiscount: string;
      validationDates: string;
      duplicateCodeError: string;
    };
    administrators: {
      heading: string;
      subheading: string;
      inviteBtn: string;
      emailLabel: string;
      displayNameLabel: string;
      roleLabel: string;
      permissionsLabel: string;
      activeAdminsTitle: string;
      pendingInvitesTitle: string;
      noInvites: string;
      statusActive: string;
      statusDisabled: string;
      statusRevoked: string;
      statusPending: string;
      disableBtn: string;
      restoreBtn: string;
      revokeBtn: string;
      ownerProtectedTag: string;
      driverPhoneLabel: string;
      driverVehicleLabel: string;
      driverPermissionsLockedNote: string;
      driverFieldsRequiredError: string;
      roles: Record<AdminRole, string>;
    };
    activity: {
      heading: string;
      subheading: string;
      filterAllActions: string;
      emptyList: string;
      colActor: string;
      colRole: string;
      colAction: string;
      colTarget: string;
      colTime: string;
    };
  };
}

export const TRANSLATIONS: Record<Language, TranslationDictionary> = {
  ar: {
    brand: {
      arabicName: 'الصفا ماركت',
      englishName: 'Al Safa Market',
      emblemChar: 'ص',
    },
    common: {
      currency: 'جنيه',
      cashOnDelivery: 'الدفع عند الاستلام',
      loading: 'جاري التحميل...',
      save: 'حفظ',
      saving: 'جاري الحفظ...',
      saved: 'تم الحفظ',
      cancel: 'إلغاء',
      close: 'إغلاق',
      edit: 'تعديل',
      delete: 'حذف',
      confirmDelete: 'تأكيد الحذف',
      add: 'أضف',
      search: 'بحث',
      all: 'الكل',
      defaultLabel: 'الافتراضي',
      backToStore: 'العودة إلى المتجر',
      retry: 'إعادة المحاولة',
      reloadPage: 'إعادة تحميل الصفحة',
      open: 'مفتوح',
      closed: 'مغلق',
      available: 'متوفر',
      unavailable: 'غير متوفر',
      hidden: 'مخفي',
      visible: 'ظاهر',
      featured: 'مميز',
      demoBadge: 'تجريبي',
      missingEnBadge: 'بدون اسم إنجليزي',
      moveUp: 'نقل لأعلى',
      moveDown: 'نقل لأسفل',
      remove: 'إزالة',
      replace: 'استبدال',
      preview: 'معاينة',
      optional: 'اختياري',
      active: 'نشط',
      inactive: 'غير نشط',
      selectedCount: 'تم تحديد {count}',
      clearSelection: 'إلغاء التحديد',
      pageOf: 'صفحة {page} من {total}',
      previous: 'السابق',
      next: 'التالي',
    },
    theme: {
      label: 'المظهر',
      light: 'فاتح',
      dark: 'داكن',
      system: 'تلقائي',
    },
    language: {
      label: 'اللغة',
      arabic: 'العربية',
      english: 'English',
    },
    nav: {
      categories: 'الأقسام',
      products: 'المنتجات',
      offers: 'العروض',
      contact: 'تواصل معنا',
      trackOrder: 'تتبع طلبي',
      cart: 'السلة',
      adminPortal: 'لوحة الإدارة',
      dismissPromo: 'إغلاق الشريط الترويجي',
    },
    pwa: {
      installBtn: 'تثبيت التطبيق',
      installIosBtn: 'تثبيت على iPhone',
      iosModalTitle: 'تثبيت تطبيق الصفا ماركت على iPhone / iPad',
      iosStep1: '١. اضغط على زر المشاركة (Share) في شريط متصفح Safari بالأسفل.',
      iosStep2: '٢. مرّر للأسفل واختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).',
      offlineBanner: 'أنت تتصفح بدون اتصال بالإنترنت — يتم عرض البيانات المحفوظة مؤقتًا.',
    },
    tracking: {
      buttonLabel: 'تتبع طلبي',
      modalTitle: 'تتبع حالة الطلب',
      subtitle: 'أدخل رقم الطلب ورقم الموبايل المسجل لمتابعة حالة التجهيز والتوصيل وإعادة الطلب بنقرة واحدة',
      orderNumberLabel: 'رقم الطلب',
      orderNumberPlaceholder: 'مثال: SF-260601-1234',
      phoneLabel: 'رقم الموبايل المصري',
      phonePlaceholder: '01012345678',
      lookupBtn: 'تتبع الآن',
      searchingBtn: 'جاري البحث...',
      recentOrdersLabel: 'طلباتك الأخيرة على هذا الجهاز:',
      notFoundError: 'لم نجد طلبًا مطابقًا لرقم الطلب والموبايل المدخلين.',
      invalidInputError: 'يرجى إدخال رقم طلب صحيح (SF-XXXXXX-XXXX) ورقم موبايل مصري مكون من ١١ رقمًا.',
      demoLocalNote: 'تم عرض نسخة الإيصال المحفوظة محليًا في وضع المعاينة.',
      statusTimelineTitle: 'مراحل تجهيز وتوصيل الطلب',
      itemsTitle: 'محتويات الطلب',
      deliveryAreaLabel: 'منطقة التوصيل',
      estimatedTimeLabel: 'الوقت التقديري للتوصيل',
      reorderBtn: 'إعادة طلب نفس المنتجات',
      reorderedToast: 'تمت إضافة منتجات الطلب إلى سلتك بنجاح',
    },
    coupons: {
      title: 'كود الخصم / الكوبون',
      inputPlaceholder: 'أدخل كود الخصم (مثال: SAFA10)',
      applyBtn: 'تطبيق',
      applyingBtn: 'جاري التحقق...',
      removeBtn: 'إزالة الكوبون',
      appliedBadge: 'تم تفعيل كوبون {code}',
      discountLabel: 'خصم الكوبون',
      demoHint: 'أكواد للتجربة: SAFA10 أو WELCOME20',
      errors: {
        COUPON_NOT_FOUND: 'كود الخصم غير صحيح أو غير مسجل.',
        COUPON_INACTIVE: 'هذا الكوبون معطّل حاليًا.',
        COUPON_NOT_STARTED: 'لم يبدأ موعد تفعيل هذا الكوبون بعد.',
        COUPON_EXPIRED: 'انتهت صلاحية هذا الكوبون.',
        COUPON_USAGE_LIMIT: 'تم استنفاد الحد الأقصى لاستخدام هذا الكوبون.',
        COUPON_MIN_ORDER_NOT_MET: 'الحد الأدنى للطلب لتفعيل هذا الكوبون هو {min}.',
        RATE_LIMITED: 'تم إرسال محاولات كثيرة. يرجى الانتظار دقيقة ثم المحاولة مجددًا.',
        GENERIC: 'تعذر التحقق من كود الخصم حاليًا.',
      },
    },
    storefront: {
      openNowBadge: 'مفتوح الآن للطلبات',
      closedNowBadge: 'المتجر مغلق حاليًا',
      onlineOrderingPausedBadge: 'الطلبات الإلكترونية متوقفة مؤقتًا',
      onlineOrderingPausedNotice:
        'استقبال الطلبات عبر الموقع متوقف مؤقتًا من الإدارة. يمكنك تصفح الأسعار أو التواصل معنا عبر واتساب.',
      browseProductsCta: 'تصفح المنتجات',
      todayOffersCta: 'عروض اليوم',
      deliveryFeeLabel: 'رسوم التوصيل',
      freeDeliveryLabel: 'توصيل مجاني',
      freeDeliveryOver: 'مجاني فوق {amount}',
      freeDeliveryProgress: 'أضف {remaining} للحصول على توصيل مجاني',
      freeDeliveryUnlocked: 'مبروك! تم تفعيل التوصيل المجاني لطلبك',
      estimatedDeliveryLabel: 'مدة التوصيل',
      minimumOrderLabel: 'الحد الأدنى',
      paymentMethodLabel: 'طريقة الدفع',
      deliveryOnlyNotice: 'الدفع نقدًا عند الاستلام',
      demoNotice:
        'المنتجات المعروضة حاليًا هي بيانات تجريبية للمعاينة. يمكن لصاحب المتجر تعديلها أو حذفها من لوحة الإدارة.',
      categoriesTitle: 'تسوق حسب القسم',
      categoriesSubtitle: 'اختر القسم للوصول السريع لاحتياجات منزلك اليومية',
      showAllCategories: 'الكل',
      promotionsTitle: 'الحملات والعروض الترويجية',
      promotionsSubtitle: 'تخفيضات موسمية وباقات توفير لفترة محدودة',
      offersTitle: 'عروض وتخفيضات اليوم',
      offersSubtitle: 'توفير فوري على الأساسيات والمنتجات الطازجة',
      viewAllOffers: 'كل العروض',
      featuredTitle: 'مختارات الصفا ماركت',
      featuredSubtitle: 'أجود المنتجات المختارة بعناية لمائدة عائلتك',
      popularTitle: 'الأكثر طلبًا',
      newTitle: 'وصل حديثًا',
      catalogAllTitle: 'كافة المنتجات المتوفرة',
      catalogOffersTitle: 'جميع العروض الحالية',
      showingCount: 'عرض {count} منتج',
      searchPlaceholder: 'ابحث باسم المنتج أو الكود...',
      mobileSearchPlaceholder: 'ابحث عن خضروات، ألبان، بقالة...',
      sortLabel: 'ترتيب المنتجات',
      sortDefault: 'الترتيب الافتراضي',
      sortPriceAsc: 'السعر: من الأقل للأعلى',
      sortPriceDesc: 'السعر: من الأعلى للأقل',
      sortDiscount: 'الأعلى خصمًا',
      sortNewest: 'وصل حديثًا',
      offersFilterTab: 'العروض',
      emptyTitle: 'لم نجد منتجات مطابقة لبحثك',
      emptySubtitle: 'جرّب كتابة كلمة أخرى أو اختر قسمًا مختلفًا لعرض المنتجات المتوفرة.',
      resetFiltersBtn: 'عرض جميع المنتجات',
      discountTag: 'خصم {percent}%',
      saveAmountTag: 'وفّر {amount}',
      newBadge: 'جديد',
      bestSellerBadge: 'الأكثر طلبًا',
      addToCartBtn: 'أضف',
      bottomCartItems: '{count} منتج في السلة',
      bottomCartCheckout: 'إتمام الطلب',
      hoursTitle: 'مواعيد العمل',
      deliveryTitle: 'معلومات ومناطق التوصيل',
      deliveryAreasPrefix: 'المناطق المتاحة:',
      contactTitle: 'التواصل مع المتجر',
      whatsappContactBtn: 'تواصل عبر واتساب',
      rightsReserved: 'جميع الحقوق محفوظة.',
    },
    productModal: {
      unitPriceLabel: 'السعر للوحدة',
      availableForOrder: 'متوفر للطلب',
      currentlyUnavailable: 'غير متوفر حاليًا',
      stockRemaining: 'متبقي {count} بالمتجر',
      skuLabel: 'الكود:',
      packageSizeLabel: 'الوزن/العبوة:',
      quantityLabel: 'الكمية',
      addWithTotal: 'إضافة إلى السلة',
      defaultDescription: 'منتج طازج عالي الجودة من الصفا ماركت.',
    },
    cart: {
      title: 'سلة التسوق',
      emptyTitle: 'سلة التسوق فارغة حاليًا',
      emptySubtitle: 'أضف احتياجاتك اليومية من المنتجات الطازجة للبدء.',
      browseBtn: 'تصفح المنتجات',
      clearBtn: 'إفراغ السلة',
      subtotal: 'المجموع الفرعي',
      deliveryFee: 'رسوم التوصيل',
      freeLabel: 'مجاني',
      finalTotal: 'الإجمالي النهائي',
      minimumOrderWarning: 'الحد الأدنى للطلب {min} — متبقي {remaining} للمتابعة.',
      storeClosedWarning: 'المتجر مغلق حاليًا ولا يستقبل طلبات توصيل في هذا الوقت.',
      orderingPausedWarning: 'الطلبات الإلكترونية متوقفة مؤقتًا من الإدارة.',
      checkoutBtn: 'إتمام الطلب',
    },
    checkout: {
      modalTitle: 'إتمام الطلب — الدفع عند الاستلام',
      successModalTitle: 'تم تسجيل طلبك بنجاح',
      savedBannerTitle: 'تم حفظ الطلب بنجاح في نظام المتجر',
      orderNumberLabel: 'رقم الطلب الخاص بك:',
      whatsappInstruction:
        'خطوة مهمة لتأكيد التوصيل: يرجى فتح محادثة واتساب بالأسفل ثم الضغط على زر «إرسال» داخل تطبيق واتساب لإيصال رسالة الطلب إلى المتجر.',
      openWhatsappBtn: 'إرسال الطلب عبر واتساب',
      copyDetailsBtn: 'نسخ تفاصيل الطلب',
      copiedBtn: 'تم نسخ التفاصيل',
      placeholderWhatsappNotice:
        'تم حفظ طلبك في لوحة إدارة المتجر برقم {orderNumber}. رقم واتساب المتجر قيد الإعداد حاليًا؛ يمكنك نسخ تفاصيل الطلب للاحتفاظ بها.',
      backToShoppingBtn: 'العودة للتسوق',
      fullNameLabel: 'الاسم الكامل *',
      fullNamePlaceholder: 'مثال: أحمد محمد علي',
      phoneLabel: 'رقم الموبايل المصري *',
      phonePlaceholder: '01012345678',
      areaLabel: 'منطقة التوصيل *',
      addressLabel: 'الشارع والعنوان بالتفصيل *',
      addressPlaceholder: 'اسم الشارع، رقم العمارة، الدور، رقم الشقة',
      landmarkLabel: 'علامة مميزة قريبة',
      landmarkPlaceholder: 'بجوار صيدلية / مسجد...',
      preferredTimeLabel: 'الوقت المفضل للتوصيل (اختياري)',
      preferredTimePlaceholder: 'في أقرب وقت / بعد الساعة ٥',
      notesLabel: 'ملاحظات إضافية (اختياري)',
      notesPlaceholder: 'مثال: الاتصال قبل الوصول، فكة ١٠٠ جنيه...',
      orderSummaryTitle: 'ملخص الطلب',
      submitBtn: 'تأكيد الطلب الآن',
      submittingBtn: 'جاري حفظ وإرسال الطلب...',
      submitError: 'تعذر حفظ الطلب حاليًا. يرجى التأكد من اتصال الإنترنت والمحاولة مرة أخرى.',
      serverPricingVerified: 'تم التحقق من الأسعار والإجمالي من الخادم.',
      validation: {
        storeClosed: 'المتجر مغلق حاليًا ولا يستقبل طلبات جديدة في الوقت الحالي.',
        emptyCart: 'سلة التسوق فارغة. يرجى إضافة منتجات قبل إتمام الطلب.',
        minimumOrder: 'الحد الأدنى للطلب هو {min} (متبقي {remaining}).',
        nameTooShort: 'يرجى كتابة الاسم الكامل (حرفين على الأقل).',
        nameTooLong: 'الاسم طويل جدًا (الحد الأقصى ١٢٠ حرفًا).',
        invalidPhone: 'يرجى إدخال رقم موبايل مصري صحيح مكون من ١١ رقمًا (مثال: 01012345678).',
        areaRequired: 'يرجى اختيار منطقة التوصيل.',
        addressTooShort: 'يرجى كتابة العنوان بالتفصيل (الشارع، رقم العقار، الدور).',
        addressTooLong: 'العنوان طويل جدًا (الحد الأقصى ٤٠٠ حرف).',
        landmarkTooLong: 'العلامة المميزة يجب ألا تتجاوز ٢٠٠ حرف.',
        notesTooLong: 'الملاحظات يجب ألا تتجاوز ٥٠٠ حرف.',
      },
    },
    orderStatus: {
      new: 'طلب جديد',
      confirmed: 'تم التأكيد',
      preparing: 'جاري التجهيز',
      out_for_delivery: 'خرج للتوصيل',
      delivered: 'تم التوصيل',
      cancelled: 'ملغي',
    },
    errors: {
      boundaryTitle: 'تنبيه في تشغيل التطبيق',
      generic: 'تعذر إتمام العملية أو الاتصال بقاعدة البيانات. يرجى إعادة المحاولة.',
      quota: 'تم تجاوز حصة القراءة اليومية المجانية لقاعدة البيانات. سيتم إعادة تعيين الحصة تلقائيًا غدًا.',
      permissions: 'صلاحيات الوصول غير متوفرة لهذه العملية. تأكد من تسجيل الدخول بحساب الإدارة المعتمد.',
    },
    storage: {
      uploadBtn: 'رفع صورة',
      uploadingBtn: 'جاري الرفع...',
      replaceBtn: 'تغيير الصورة',
      removeBtn: 'حذف الصورة',
      dropHint: 'اختر صورة JPG أو PNG أو WebP (بحد أقصى 5 ميجابايت)',
      allowedFormats: 'الصيغ المدعومة: JPG، JPEG، PNG، WebP حتى 5 MB',
      invalidFileType: 'صيغة الملف غير مدعومة. يرجى رفع صورة JPG أو PNG أو WebP فقط.',
      fileTooLarge: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).',
      uploadFailed: 'تعذر رفع الصورة. يمكنك لصق رابط صورة مباشر مؤقتًا أو المحاولة مجددًا.',
      permissionDenied:
        'لا توجد صلاحية لرفع الملف إلى التخزين السحابي (تأكد من تسجيل الدخول بحساب الإدارة المعتمد).',
      notConfigured: 'خدمة التخزين (Supabase Storage) غير مفعّلة بعد. يمكنك استخدام رابط صورة مباشر.',
      uploadSuccess: 'تم رفع الصورة وضغطها بنجاح.',
      urlFallbackLabel: 'أو أدخل رابط الصورة مباشرة:',
    },
    admin: {
      title: 'لوحة إدارة الصفا ماركت',
      loginSubtitle: 'تسجيل الدخول مخصص لصاحب المتجر وفريق الإدارة المعتمد لإدارة المنتجات والطلبات والإعدادات.',
      googleSignInBtn: 'تسجيل الدخول بحساب Google',
      emailSignInTitle: 'أو تسجيل الدخول بالبريد وكلمة المرور',
      emailLabel: 'البريد الإلكتروني',
      passwordLabel: 'كلمة المرور',
      emailSignInBtn: 'دخول بالبريد الإلكتروني',
      supabaseNotConfiguredTitle: 'بيئة Supabase غير مربوطة بعد',
      supabaseNotConfiguredBody:
        'أضف متغيرات VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY و SUPABASE_SERVICE_ROLE_KEY في ملف البيئة أو إعدادات Vercel لتفعيل تسجيل الدخول وحفظ البيانات.',
      verifyingSession: 'جاري التحقق من جلسة الإدارة...',
      unauthorizedTitle: 'غير مصرح لك بدخول لوحة الإدارة',
      unauthorizedBody:
        'الحساب المسجل حاليًا ({email}) غير مصرح له بإدارة المتجر، أو أن البريد غير موثق. يرجى تسجيل الدخول بحساب الإدارة المعتمد فقط.',
      signOut: 'تسجيل الخروج',
      viewStore: 'عرض المتجر',
      actionSavedSuccess: 'تم حفظ التعديلات بنجاح',
      actionErrorGeneric: 'حدث خطأ أثناء تنفيذ العملية. يرجى التحقق والمحاولة مرة أخرى.',
      tabs: {
        overview: 'نظرة عامة',
        products: 'المنتجات والأسعار',
        categories: 'الأقسام',
        promotions: 'العروض والحملات',
        coupons: 'كوبونات الخصم',
        orders: 'الطلبات',
        homepage: 'الصفحة الرئيسية',
        appearance: 'مظهر المتجر',
        settings: 'إعدادات المتجر',
        administrators: 'المديرون والصلاحيات',
        activity: 'سجل النشاط',
      },
      overview: {
        demoTitle: 'البيانات التجريبية في قاعدة البيانات',
        demoEmptyHint: 'قاعدة البيانات فارغة حاليًا. يمكنك تحميل منتجات تجريبية أو إضافة منتجاتك مباشرة.',
        demoActiveHint: 'تحتوي قاعدة البيانات على عناصر تجريبية للمعاينة ويمكنك حذفها في أي وقت.',
        demoCleanHint: 'جميع المنتجات والأقسام الحالية هي بيانات المتجر الفعلية.',
        seedDemoBtn: 'تحميل البيانات التجريبية',
        seedingBtn: 'جاري التنفيذ...',
        removeDemoBtn: 'حذف البيانات التجريبية',
        confirmRemoveDemoTitle: 'تأكيد حذف البيانات التجريبية',
        confirmRemoveDemoBody:
          'سيتم حذف المنتجات والأقسام التجريبية فقط مع الإبقاء على منتجاتك الحقيقية والطلبات دون مساس.',
        periodLabel: 'الفترة الزمنية',
        periods: {
          today: 'اليوم',
          days7: '٧ أيام',
          days30: '٣٠ يومًا',
          all: 'الكل',
        },
        kpiNewOrders: 'طلبات جديدة',
        kpiTodayOrders: 'طلبات اليوم',
        kpiTotalOrders: 'إجمالي الطلبات',
        kpiPreparingOrders: 'قيد التجهيز',
        kpiCompletedOrders: 'طلبات مكتملة',
        kpiTotalValue: 'قيمة الطلبات',
        kpiProductsCount: 'إجمالي المنتجات',
        kpiActivePromotions: 'العروض النشطة',
        recentOrdersTitle: 'أحدث الطلبات',
        viewAllOrders: 'عرض كل الطلبات',
        noOrdersYet: 'لم ترد طلبات إلكترونية بعد.',
        quickControlsTitle: 'تحكم سريع بالمتجر',
        quickActionsTitle: 'إجراءات سريعة',
        storeOnlineStatus: 'حالة استقبال الطلبات أونلاين',
        toggleStoreOpen: 'المتجر مفتوح الآن',
        quickPriceTip: 'يمكنك تعديل أسعار أي منتج مباشرة من قائمة المنتجات دون فتح نماذج معقدة.',
        quickActionAddProduct: 'إضافة منتج جديد',
        quickActionAddPromotion: 'إضافة عرض ترويجي',
        quickActionManageCategories: 'إدارة الأقسام',
        quickActionViewOrders: 'عرض الطلبات',
        quickActionEditSettings: 'تعديل الإعدادات',
      },
      products: {
        searchPlaceholder: 'ابحث بالاسم أو كود المنتج (SKU)...',
        allCategories: 'كل الأقسام',
        allAvailability: 'كل الحالات',
        onlyAvailable: 'المتوفر فقط',
        onlyUnavailable: 'غير المتوفر',
        onlyHidden: 'المخفي عن المتجر',
        missingEnglishFilter: 'بدون ترجمة إنجليزية',
        sortOrderLabel: 'الترتيب',
        sortDefault: 'ترتيب العرض',
        sortPriceAsc: 'الأقل سعرًا',
        sortPriceDesc: 'الأعلى سعرًا',
        sortNewest: 'الأحدث',
        addNewBtn: 'إضافة منتج جديد',
        exportCsvBtn: 'تصدير CSV',
        emptyList: 'لا توجد منتجات مطابقة للتصفية الحالية.',
        priceLabel: 'السعر',
        salePriceLabel: 'سعر العرض',
        quickSaveBtn: 'حفظ السعر',
        priceSavedMsg: 'تم تحديث السعر بنجاح',
        priceErrorMsg: 'تحقق من السعر (يجب أن يكون العرض أقل من السعر الأصلي)',
        productSavedMsg: 'تم حفظ بيانات المنتج بنجاح',
        productDeletedMsg: 'تم حذف المنتج بنجاح',
        productReferencedError: 'لا يمكن حذف هذا المنتج لارتباطه بطلبات أو فواتير أو حركات مخزون أو مشتريات قائمة.',
        bulkDeletePartialError: 'تم حذف {deleted} منتج، وتعذر حذف {failed} منتج لارتباطها بسجلات قائمة.',
        bulkBarLabel: 'إجراءات جماعية للمنتجات المحددة',
        bulkSetVisible: 'إظهار',
        bulkSetHidden: 'إخفاء',
        bulkSetAvailable: 'متوفر',
        bulkSetUnavailable: 'غير متوفر',
        bulkApplyDiscountBtn: 'خصم %',
        bulkDiscountPrompt: 'أدخل نسبة الخصم % للمنتجات المحددة (أو 0 لإلغاء الخصم):',
        bulkDeleteBtn: 'حذف المحدد',
        bulkUpdatedMsg: 'تم تحديث {count} منتج بنجاح',
        editModalTitle: 'تعديل بيانات المنتج',
        createModalTitle: 'إضافة منتج جديد',
        nameArLabel: 'اسم المنتج (بالعربية) *',
        nameEnLabel: 'اسم المنتج (بالإنجليزية)',
        descArLabel: 'الوصف (بالعربية)',
        descEnLabel: 'الوصف (بالإنجليزية)',
        skuLabel: 'كود المنتج (SKU)',
        packageSizeLabel: 'الوزن / حجم العبوة',
        categoryLabel: 'القسم *',
        unitLabel: 'الوحدة *',
        stockQtyLabel: 'الكمية بالمخزون',
        trackStockLabel: 'تتبع المخزون تلقائيًا',
        discountTypeLabel: 'نوع الخصم',
        discountTypeNone: 'بدون خصم إضافي',
        discountTypePercent: 'نسبة مئوية (%)',
        discountTypeFixed: 'مبلغ ثابت (جنيه)',
        discountValueLabel: 'قيمة الخصم',
        discountStartLabel: 'بداية الخصم (اختياري)',
        discountEndLabel: 'نهاية الخصم (اختياري)',
        imageLabel: 'الصورة الرئيسية للمنتج',
        galleryTitle: 'معرض صور إضافي للمنتج',
        galleryAddPlaceholder: 'أضف رابط صورة للمعرض...',
        galleryAddBtn: 'إضافة للمعرض',
        flags: {
          isActive: 'ظاهر في المتجر',
          isAvailable: 'متوفر للطلب',
          isFeatured: 'منتج مميز',
          isPopular: 'الأكثر طلبًا',
          isNew: 'وصل حديثًا',
        },
        deleteTitle: 'تأكيد حذف المنتج',
        deleteBody: 'هل أنت متأكد من حذف المنتج «{name}»؟ لا يمكن التراجع عن هذا الإجراء.',
        confirmDeleteBtn: 'نعم، احذف المنتج',
      },
      categories: {
        heading: 'إدارة الأقسام',
        subheading: 'تنظيم أقسام المتجر باللغتين العربية والإنجليزية مع صور دائرية للواجهة',
        addBtn: 'إضافة قسم',
        productsCount: '{count} منتج',
        sortLabel: 'الترتيب',
        nameArLabel: 'اسم القسم (بالعربية) *',
        nameEnLabel: 'اسم القسم (بالإنجليزية)',
        imageLabel: 'صورة القسم',
        activeLabel: 'ظاهر في المتجر',
        createTitle: 'إضافة قسم جديد',
        editTitle: 'تعديل القسم',
        savedMsg: 'تم حفظ القسم بنجاح',
        deletedMsg: 'تم حذف القسم بنجاح',
        blockedDeleteTitle: 'لا يمكن حذف القسم',
        blockedDeleteBody:
          'يحتوي قسم «{name}» حاليًا على {count} منتج. يرجى نقل المنتجات إلى قسم آخر أو حذفها أولاً.',
        confirmDeleteTitle: 'تأكيد حذف القسم',
        confirmDeleteBody: 'هل أنت متأكد من حذف قسم «{name}»؟',
      },
      promotions: {
        heading: 'إدارة العروض والحملات الترويجية',
        subheading: 'إنشاء وجدولة العروض وتطبيق خصومات نسبة مئوية أو مبلغ ثابت على منتجات محددة',
        addBtn: 'إضافة عرض جديد',
        emptyList: 'لا توجد عروض ترويجية في هذا التصنيف.',
        statusAll: 'الكل',
        statusActive: 'نشط الآن',
        statusScheduled: 'مجدول',
        statusExpired: 'منتهي',
        statusDraft: 'مسودة',
        createTitle: 'إضافة حملة ترويجية',
        editTitle: 'تعديل الحملة الترويجية',
        titleArLabel: 'عنوان العرض (بالعربية) *',
        titleEnLabel: 'عنوان العرض (بالإنجليزية)',
        descArLabel: 'وصف العرض (بالعربية)',
        descEnLabel: 'وصف العرض (بالإنجليزية)',
        badgeArLabel: 'شارة العرض (بالعربية)',
        badgeEnLabel: 'شارة العرض (بالإنجليزية)',
        discountTypeLabel: 'نوع الخصم',
        discountValueLabel: 'قيمة الخصم',
        startAtLabel: 'تاريخ ووقت البدء *',
        endAtLabel: 'تاريخ ووقت الانتهاء *',
        productsPickerLabel: 'المنتجات المشمولة في العرض',
        activeToggleLabel: 'تفعيل العرض',
        savedMsg: 'تم حفظ العرض الترويجي',
        deletedMsg: 'تم حذف العرض الترويجي',
        confirmDeleteTitle: 'تأكيد حذف العرض',
        confirmDeleteBody: 'هل أنت متأكد من حذف العرض «{name}»؟',
        validationTitle: 'يرجى إدخال عنوان العرض باللغة العربية.',
        validationDiscount: 'تحقق من قيمة الخصم (النسبة بين 1 و95%، أو مبلغ أكبر من 0).',
        validationDates: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البدء.',
      },
      homepage: {
        heading: 'إدارة الصفحة الرئيسية والبانرات',
        subheading: 'التحكم الكامل في شرائح البانر، الإعلانات، وترتيب وظهور أقسام الصفحة الرئيسية',
        bannersHeading: 'شرائح البانر الترويجي (Carousel)',
        addBannerBtn: 'إضافة شريحة بانر',
        bannerTitleAr: 'العنوان (عربي)',
        bannerTitleEn: 'العنوان (إنجليزي)',
        bannerDescAr: 'الوصف (عربي)',
        bannerDescEn: 'الوصف (إنجليزي)',
        bannerBadgeAr: 'الشارة (عربي)',
        bannerBadgeEn: 'الشارة (إنجليزي)',
        bannerCtaAr: 'زر الإجراء (عربي)',
        bannerCtaEn: 'زر الإجراء (إنجليزي)',
        bannerTargetLabel: 'وجهة الزر (offers أو ID القسم)',
        sectionsHeading: 'ترتيب وظهور أقسام الصفحة الرئيسية',
        sectionsHint: 'استخدم أزرار الصعود والنزول لإعادة ترتيب الأقسام وتعديل عناوينها',
        sectionTitleAr: 'عنوان القسم (عربي)',
        sectionTitleEn: 'عنوان القسم (إنجليزي)',
        announcementsHeading: 'شريط التنبيهات وإعلان المتجر',
        announcementAr: 'نص الإعلان للعملاء (عربي)',
        announcementEn: 'نص الإعلان للعملاء (إنجليزي)',
        showAnnouncementBar: 'إظهار شريط الإعلان أعلى المتجر',
        promoTickerHeading: 'شريط العروض العلوي',
        promoTextAr: 'نص الشريط الترويجي (عربي)',
        promoTextEn: 'نص الشريط الترويجي (إنجليزي)',
        showPromoBanner: 'إظهار الشريط الترويجي العلوي',
        featuredPickerTitle: 'اختيار المنتجات المميزة سريعًا',
        featuredPickerHint: 'اختر المنتجات التي تظهر في قسم «مختارات الصفا ماركت»',
        saveBtn: 'حفظ إعدادات الصفحة الرئيسية',
        savedMsg: 'تم حفظ إعدادات الصفحة الرئيسية بنجاح',
      },
      appearance: {
        title: 'مظهر المتجر والألوان',
        subtitle: 'تخصيص هوية الألوان، الشعار، البانر الافتراضي، وتنسيق شبكة المنتجات',
        presetsHeading: 'قوالب الألوان الجاهزة',
        presetCharcoalOrange: 'فحمي داكن × برتقالي (المعتمد)',
        presetFreshGreen: 'أخضر طازج × ذهبي',
        primaryColor: 'اللون الرئيسي (Accent)',
        secondaryColor: 'اللون الثانوي',
        accentColor: 'لون تمييز العروض',
        backgroundColor: 'لون الخلفية العام',
        surfaceColor: 'لون البطاقات والأسطح',
        textColor: 'لون النصوص الرئيسي',
        logoUrl: 'شعار المتجر',
        heroImageUrl: 'صورة البانر الافتراضية',
        heroTitleAr: 'العنوان الرئيسي (عربي)',
        heroTitleEn: 'العنوان الرئيسي (إنجليزي)',
        heroSubtitleAr: 'الوصف الفرعي (عربي)',
        heroSubtitleEn: 'الوصف الفرعي (إنجليزي)',
        layoutHeading: 'إعدادات عرض شبكة المنتجات',
        productsPerRowLabel: 'عدد المنتجات في الصف (سطح المكتب)',
        defaultSortLabel: 'الترتيب الافتراضي للمنتجات',
        showUnavailableLabel: 'إظهار المنتجات غير المتوفرة في المتجر مع شارة «غير متوفر»',
        saveBtn: 'حفظ مظهر المتجر',
        savedMsg: 'تم حفظ مظهر المتجر بنجاح',
      },
      settings: {
        title: 'إعدادات المتجر والتوصيل',
        subtitle: 'إدارة رقم الواتساب، التوصيل المجاني، الحد الأدنى للطلب، ساعات العمل، والمناطق',
        whatsappWarning:
          'رقم واتساب المتجر الحالي هو قيمة افتراضية ({number}). يرجى إدخال رقم واتساب الفعلي بالصيغة الدولية (مثال: 201012345678).',
        storeNameAr: 'اسم المتجر (بالعربية)',
        storeNameEn: 'اسم المتجر (بالإنجليزية)',
        storeSubtitleAr: 'الشعار اللفظي / الوصف المختصر (عربي)',
        storeSubtitleEn: 'الشعار اللفظي / الوصف المختصر (إنجليزي)',
        whatsappNumber: 'رقم واتساب الطلبات (دولي)',
        phoneNumber: 'رقم هاتف التواصل',
        contactEmail: 'البريد الإلكتروني للتواصل',
        storeStatusLabel: 'حالة المتجر (مفتوح / مغلق)',
        onlineOrderingLabel: 'تفعيل استقبال الطلبات أونلاين',
        deliveryFee: 'رسوم التوصيل (جنيه)',
        freeDeliveryThreshold: 'توصيل مجاني عند الطلب بقيمة (جنيه — 0 لتعطيله)',
        minimumOrder: 'الحد الأدنى للطلب (جنيه)',
        estimatedDeliveryAr: 'الوقت التقديري للتوصيل (عربي)',
        estimatedDeliveryEn: 'الوقت التقديري للتوصيل (إنجليزي)',
        addressAr: 'عنوان المتجر (بالعربية)',
        addressEn: 'عنوان المتجر (بالإنجليزية)',
        hoursAr: 'ساعات العمل (بالعربية)',
        hoursEn: 'ساعات العمل (بالإنجليزية)',
        deliveryInfoAr: 'ملاحظات التوصيل للعملاء (بالعربية)',
        deliveryInfoEn: 'ملاحظات التوصيل للعملاء (بالإنجليزية)',
        deliveryAreasLabel: 'مناطق التوصيل (منطقة واحدة في كل سطر)',
        saveBtn: 'حفظ إعدادات المتجر',
        savedMsg: 'تم حفظ إعدادات المتجر بنجاح',
        emailTitle: 'إشعارات البريد الإلكتروني للطلبات الجديدة',
        emailActive: 'مفعّل على الخادم',
        emailInactive: 'غير مفعّل بعد',
        emailActiveHint: 'يتم إرسال إشعار تلقائي لكل طلب جديد إلى بريد الإدارة ({hint}).',
        emailTestBtn: 'إرسال بريد اختبار الآن',
        emailTestingBtn: 'جاري الإرسال...',
        emailInactiveHint:
          'جميع الطلبات تُحفظ بأمان في Supabase وتُجهّز لواتساب فورًا. لتفعيل البريد التلقائي أضف متغيرات SMTP في إعدادات البيئة:',
        backupTitle: 'تصدير نسخة احتياطية من الكتالوج والإعدادات',
        backupExportJsonBtn: 'تحميل نسخة JSON محلية',
        backupHint: 'يتم تصدير المنتجات والأقسام وإعدادات المتجر والطلبات في ملف JSON منظم للاحتفاظ بنسخة احتياطية.',
      },
      orders: {
        searchPlaceholder: 'بحث برقم الطلب، اسم العميل، أو رقم الموبايل...',
        emptyList: 'لا توجد طلبات مطابقة للتصفية الحالية.',
        colOrderNum: 'رقم الطلب',
        colDate: 'التاريخ والوقت',
        colCustomer: 'العميل',
        colPhone: 'الموبايل',
        colTotal: 'الإجمالي',
        colPayment: 'الدفع',
        colStatus: 'الحالة',
        colAction: 'إجراء',
        detailsBtn: 'التفاصيل',
        detailTitle: 'تفاصيل الطلب',
        itemsHeading: 'المنتجات المطلوبة',
        itemName: 'المنتج',
        itemQty: 'الكمية',
        itemPrice: 'السعر',
        itemTotal: 'الإجمالي',
        updateStatusLabel: 'تحديث حالة الطلب:',
        historyLabel: 'سجل تحديثات الحالة',
        printBtn: 'طباعة تفاصيل الطلب',
        exportCsvBtn: 'تصدير الطلبات CSV',
        couponLabel: 'خصم الكوبون',
        whatsappCustomerBtn: 'مراسلة العميل عبر واتساب',
        statusSavedMsg: 'تم تحديث حالة الطلب بنجاح',
      },
      coupons: {
        heading: 'إدارة كوبونات وأكواد الخصم',
        subheading: 'إنشاء أكواد خصم بنسبة مئوية أو مبلغ ثابت مع شروط الحد الأدنى وحد الاستخدام',
        addBtn: 'إضافة كوبون جديد',
        emptyList: 'لا توجد كوبونات خصم مضافة بعد.',
        colCode: 'الكود',
        colDiscount: 'الخصم',
        colMinOrder: 'الحد الأدنى',
        colUsage: 'الاستخدام',
        colValidity: 'الصلاحية',
        colStatus: 'الحالة',
        createTitle: 'إنشاء كوبون خصم جديد',
        editTitle: 'تعديل كوبون الخصم',
        codeLabel: 'كود الخصم (أحرف إنجليزية وأرقام) *',
        descArLabel: 'الوصف للعميل (عربي)',
        descEnLabel: 'الوصف للعميل (إنجليزي)',
        discountTypeLabel: 'نوع الخصم',
        discountValueLabel: 'قيمة الخصم',
        minOrderLabel: 'الحد الأدنى للطلب (جنيه)',
        maxDiscountLabel: 'الحد الأقصى للخصم (للنسبة % — اختياري)',
        maxUsesLabel: 'الحد الأقصى لعدد مرات الاستخدام (اختياري)',
        startAtLabel: 'تاريخ البدء *',
        endAtLabel: 'تاريخ الانتهاء *',
        activeToggleLabel: 'تفعيل الكوبون',
        unlimitedLabel: 'غير محدود',
        savedMsg: 'تم حفظ الكوبون بنجاح',
        deletedMsg: 'تم حذف الكوبون بنجاح',
        confirmDeleteTitle: 'تأكيد حذف الكوبون',
        confirmDeleteBody: 'هل أنت متأكد من حذف كوبون «{code}»؟',
        validationCode: 'يجب أن يتكون الكود من ٣ إلى ٣٢ حرفًا/رقمًا إنجليزيًا بدون مسافات.',
        validationDiscount: 'تحقق من قيمة الخصم (١–٩٥ للنسبة المئوية أو مبلغ أكبر من ٠).',
        validationDates: 'يجب أن يكون تاريخ الانتهاء بعد تاريخ البدء.',
        duplicateCodeError: 'كود الخصم هذا مستخدم بالفعل. اختر كودًا آخر.',
      },
      administrators: {
        heading: 'المديرون والصلاحيات (OWNER فقط)',
        subheading: 'دعوة مديري المتجر، تحديد الأدوار، وتقييد الصلاحيات من الخادم عبر Supabase Auth و RBAC',
        inviteBtn: 'دعوة مدير جديد',
        emailLabel: 'البريد الإلكتروني *',
        displayNameLabel: 'الاسم التعريفي',
        roleLabel: 'الدور الوظيفي',
        permissionsLabel: 'الصلاحيات التفصيلية',
        activeAdminsTitle: 'حسابات الإدارة المصرح لها',
        pendingInvitesTitle: 'الدعوات المعلقة',
        noInvites: 'لا توجد دعوات معلقة حاليًا.',
        statusActive: 'نشط',
        statusDisabled: 'معطّل مؤقتًا',
        statusRevoked: 'ملغي الصلاحية',
        statusPending: 'قيد الانتظار',
        disableBtn: 'تعطيل',
        restoreBtn: 'استعادة',
        revokeBtn: 'سحب الصلاحية',
        ownerProtectedTag: 'المالك الأساسي (محمي)',
        driverPhoneLabel: 'رقم هاتف السائق *',
        driverVehicleLabel: 'بيانات المركبة / خط السير',
        driverPermissionsLockedNote: 'حساب السائق مقيد تلقائيًا بصلاحيات التوصيل وتحصيل السائقين فقط.',
        driverFieldsRequiredError: 'يجب إدخال الاسم الكامل ورقم الهاتف عند دعوة حساب سائق.',
        roles: {
          OWNER: 'المالك الأساسي (OWNER)',
          MANAGER: 'مدير المتجر (MANAGER)',
          SALES_EMPLOYEE: 'موظف مبيعات (SALES_EMPLOYEE)',
          WAREHOUSE_EMPLOYEE: 'موظف مخزون (WAREHOUSE_EMPLOYEE)',
          ACCOUNTANT: 'محاسب (ACCOUNTANT)',
          DRIVER: 'سائق توصيل (DRIVER)',
          CATALOG_EDITOR: 'محرر الكتالوج (CATALOG_EDITOR)',
          ORDER_MANAGER: 'مسؤول الطلبات (ORDER_MANAGER)',
          SUPPORT_VIEWER: 'مشاهد الدعم (SUPPORT_VIEWER)',
        },
      },
      activity: {
        heading: 'سجل النشاط والتدقيق (OWNER فقط)',
        subheading: 'توثيق كافة التعديلات الإدارية على الأسعار، المنتجات، الطلبات، وإعدادات الصلاحيات',
        filterAllActions: 'كل العمليات',
        emptyList: 'لا توجد سجلات نشاط مسجلة حاليًا.',
        colActor: 'المسؤول',
        colRole: 'الدور',
        colAction: 'العملية',
        colTarget: 'الهدف',
        colTime: 'التوقيت',
      },
    },
  },
  en: {
    brand: {
      arabicName: 'الصفا ماركت',
      englishName: 'Al Safa Market',
      emblemChar: 'A',
    },
    common: {
      currency: 'EGP',
      cashOnDelivery: 'Cash on Delivery',
      loading: 'Loading...',
      save: 'Save',
      saving: 'Saving...',
      saved: 'Saved',
      cancel: 'Cancel',
      close: 'Close',
      edit: 'Edit',
      delete: 'Delete',
      confirmDelete: 'Confirm Delete',
      add: 'Add',
      search: 'Search',
      all: 'All',
      defaultLabel: 'Default',
      backToStore: 'Back to Store',
      retry: 'Retry',
      reloadPage: 'Reload Page',
      open: 'Open',
      closed: 'Closed',
      available: 'In Stock',
      unavailable: 'Out of Stock',
      hidden: 'Hidden',
      visible: 'Visible',
      featured: 'Featured',
      demoBadge: 'Demo',
      missingEnBadge: 'Missing English name',
      moveUp: 'Move Up',
      moveDown: 'Move Down',
      remove: 'Remove',
      replace: 'Replace',
      preview: 'Preview',
      optional: 'Optional',
      active: 'Active',
      inactive: 'Inactive',
      selectedCount: '{count} selected',
      clearSelection: 'Clear Selection',
      pageOf: 'Page {page} of {total}',
      previous: 'Prev',
      next: 'Next',
    },
    theme: {
      label: 'Theme',
      light: 'Light',
      dark: 'Dark',
      system: 'System',
    },
    language: {
      label: 'Language',
      arabic: 'العربية',
      english: 'English',
    },
    nav: {
      categories: 'Categories',
      products: 'Products',
      offers: 'Offers',
      contact: 'Contact',
      trackOrder: 'Track Order',
      cart: 'Cart',
      adminPortal: 'Dashboard',
      dismissPromo: 'Dismiss promo banner',
    },
    pwa: {
      installBtn: 'Install App',
      installIosBtn: 'Install on iPhone',
      iosModalTitle: 'Install Al Safa Market on iPhone / iPad',
      iosStep1: '1. Tap the Share button in Safari bottom toolbar.',
      iosStep2: '2. Scroll down and tap "Add to Home Screen".',
      offlineBanner: 'You are offline — browsing cached storefront data.',
    },
    tracking: {
      buttonLabel: 'Track Order',
      modalTitle: 'Track Your Order',
      subtitle: 'Enter your order number and mobile number to check live preparation status or reorder in one tap',
      orderNumberLabel: 'Order Number',
      orderNumberPlaceholder: 'e.g. SF-260601-1234',
      phoneLabel: 'Egyptian Mobile Number',
      phonePlaceholder: '01012345678',
      lookupBtn: 'Track Order',
      searchingBtn: 'Searching...',
      recentOrdersLabel: 'Your recent orders on this device:',
      notFoundError: 'No matching order was found for that order number and mobile.',
      invalidInputError: 'Please enter a valid order number (SF-XXXXXX-XXXX) and 11-digit Egyptian mobile.',
      demoLocalNote: 'Showing your locally saved order receipt in preview mode.',
      statusTimelineTitle: 'Order Status Timeline',
      itemsTitle: 'Order Items',
      deliveryAreaLabel: 'Delivery Area',
      estimatedTimeLabel: 'Estimated Delivery',
      reorderBtn: 'Reorder All Items',
      reorderedToast: 'Order items added back to your cart',
    },
    coupons: {
      title: 'Promo / Discount Code',
      inputPlaceholder: 'Enter code (e.g. SAFA10)',
      applyBtn: 'Apply',
      applyingBtn: 'Checking...',
      removeBtn: 'Remove coupon',
      appliedBadge: 'Coupon {code} applied',
      discountLabel: 'Coupon Discount',
      demoHint: 'Try demo codes: SAFA10 or WELCOME20',
      errors: {
        COUPON_NOT_FOUND: 'Invalid or unrecognized coupon code.',
        COUPON_INACTIVE: 'This coupon is currently inactive.',
        COUPON_NOT_STARTED: 'This coupon is not active yet.',
        COUPON_EXPIRED: 'This coupon has expired.',
        COUPON_USAGE_LIMIT: 'This coupon has reached its maximum usage limit.',
        COUPON_MIN_ORDER_NOT_MET: 'Minimum order subtotal for this coupon is {min}.',
        RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
        GENERIC: 'Unable to validate coupon code right now.',
      },
    },
    storefront: {
      openNowBadge: 'Open Now',
      closedNowBadge: 'Currently Closed',
      onlineOrderingPausedBadge: 'Online Ordering Paused',
      onlineOrderingPausedNotice:
        'Online ordering is temporarily paused by management. Browse prices or message us on WhatsApp.',
      browseProductsCta: 'Browse Products',
      todayOffersCta: "Today's Offers",
      deliveryFeeLabel: 'Delivery Fee',
      freeDeliveryLabel: 'Free Delivery',
      freeDeliveryOver: 'Free over {amount}',
      freeDeliveryProgress: 'Add {remaining} more for free delivery',
      freeDeliveryUnlocked: 'Free delivery unlocked for your order!',
      estimatedDeliveryLabel: 'Est. Delivery',
      minimumOrderLabel: 'Min. Order',
      paymentMethodLabel: 'Payment',
      deliveryOnlyNotice: 'Cash on Delivery',
      demoNotice:
        'Products currently shown are demo items for preview. The store owner can edit or remove them anytime from the Owner Dashboard.',
      categoriesTitle: 'Shop by Category',
      categoriesSubtitle: 'Browse fresh essentials organized by aisle',
      showAllCategories: 'All',
      promotionsTitle: 'Promotional Campaigns',
      promotionsSubtitle: 'Limited-time seasonal deals and multi-item savings',
      offersTitle: 'Special Offers',
      offersSubtitle: 'Everyday savings on fresh produce and pantry staples',
      viewAllOffers: 'All Offers',
      featuredTitle: 'Featured Picks',
      featuredSubtitle: 'Handpicked fresh groceries for your household',
      popularTitle: 'Best Sellers',
      newTitle: 'New Arrivals',
      catalogAllTitle: 'All Available Products',
      catalogOffersTitle: 'Current Special Offers',
      showingCount: 'Showing {count} products',
      searchPlaceholder: 'Search by product name or SKU...',
      mobileSearchPlaceholder: 'Search produce, dairy, pantry...',
      sortLabel: 'Sort products',
      sortDefault: 'Default Order',
      sortPriceAsc: 'Price: Low to High',
      sortPriceDesc: 'Price: High to Low',
      sortDiscount: 'Biggest Discount',
      sortNewest: 'Newest First',
      offersFilterTab: 'Offers',
      emptyTitle: 'No matching products found',
      emptySubtitle: 'Try another search keyword or switch categories to see available items.',
      resetFiltersBtn: 'Show All Products',
      discountTag: '{percent}% OFF',
      saveAmountTag: 'Save {amount}',
      newBadge: 'New',
      bestSellerBadge: 'Best Seller',
      addToCartBtn: 'Add',
      bottomCartItems: '{count} items in cart',
      bottomCartCheckout: 'Checkout',
      hoursTitle: 'Opening Hours',
      deliveryTitle: 'Delivery Information & Zones',
      deliveryAreasPrefix: 'Available zones:',
      contactTitle: 'Contact Store',
      whatsappContactBtn: 'Chat on WhatsApp',
      rightsReserved: 'All rights reserved.',
    },
    productModal: {
      unitPriceLabel: 'Price per unit',
      availableForOrder: 'In Stock',
      currentlyUnavailable: 'Out of Stock',
      stockRemaining: '{count} left in stock',
      skuLabel: 'SKU:',
      packageSizeLabel: 'Pack Size:',
      quantityLabel: 'Quantity',
      addWithTotal: 'Add to Cart',
      defaultDescription: 'Fresh quality grocery item from Al Safa Market.',
    },
    cart: {
      title: 'Shopping Cart',
      emptyTitle: 'Your cart is currently empty',
      emptySubtitle: 'Add fresh everyday groceries to get started.',
      browseBtn: 'Browse Products',
      clearBtn: 'Clear Cart',
      subtotal: 'Subtotal',
      deliveryFee: 'Delivery Fee',
      freeLabel: 'Free',
      finalTotal: 'Order Total',
      minimumOrderWarning: 'Minimum order is {min} — add {remaining} more to proceed.',
      storeClosedWarning: 'The store is currently closed and not accepting delivery orders.',
      orderingPausedWarning: 'Online ordering is temporarily paused by management.',
      checkoutBtn: 'Proceed to Checkout',
    },
    checkout: {
      modalTitle: 'Checkout — Cash on Delivery',
      successModalTitle: 'Order Placed Successfully',
      savedBannerTitle: 'Your order is safely saved',
      orderNumberLabel: 'Order Number:',
      whatsappInstruction:
        'Final step: Open WhatsApp below and press "Send" inside WhatsApp to deliver your order details to the store.',
      openWhatsappBtn: 'Send Order via WhatsApp',
      copyDetailsBtn: 'Copy Order Details',
      copiedBtn: 'Copied Details',
      placeholderWhatsappNotice:
        'Your order has been saved with number {orderNumber}. Store WhatsApp is currently being configured; you can copy your order details below.',
      backToShoppingBtn: 'Back to Shopping',
      fullNameLabel: 'Full Name *',
      fullNamePlaceholder: 'e.g. Ahmed Mohamed Ali',
      phoneLabel: 'Egyptian Mobile Number *',
      phonePlaceholder: '01012345678',
      areaLabel: 'Delivery Area *',
      addressLabel: 'Street & Detailed Address *',
      addressPlaceholder: 'Street name, building number, floor, apartment',
      landmarkLabel: 'Nearby Landmark',
      landmarkPlaceholder: 'Near pharmacy / mosque...',
      preferredTimeLabel: 'Preferred Delivery Time (Optional)',
      preferredTimePlaceholder: 'ASAP / After 5 PM',
      notesLabel: 'Order Notes (Optional)',
      notesPlaceholder: 'e.g. Call upon arrival...',
      orderSummaryTitle: 'Order Summary',
      submitBtn: 'Confirm Order',
      submittingBtn: 'Saving & Submitting...',
      submitError: 'Unable to save your order right now. Please check your connection and retry.',
      serverPricingVerified: 'Prices and total verified server-side.',
      validation: {
        storeClosed: 'The store is currently closed and not accepting new orders.',
        emptyCart: 'Your cart is empty. Please add items before checking out.',
        minimumOrder: 'Minimum order is {min} ({remaining} remaining).',
        nameTooShort: 'Please enter your full name (at least 2 characters).',
        nameTooLong: 'Name is too long (max 120 characters).',
        invalidPhone: 'Please enter a valid 11-digit Egyptian mobile number (e.g. 01012345678).',
        areaRequired: 'Please select a delivery area.',
        addressTooShort: 'Please enter your detailed street address (at least 5 characters).',
        addressTooLong: 'Address is too long (max 400 characters).',
        landmarkTooLong: 'Landmark must not exceed 200 characters.',
        notesTooLong: 'Notes must not exceed 500 characters.',
      },
    },
    orderStatus: {
      new: 'New Order',
      confirmed: 'Confirmed',
      preparing: 'Preparing',
      out_for_delivery: 'Out for Delivery',
      delivered: 'Delivered',
      cancelled: 'Cancelled',
    },
    errors: {
      boundaryTitle: 'Application Notice',
      generic: 'Unable to complete this operation or connect to the database. Please try again.',
      quota: 'Daily free database read quota exceeded. Quota resets automatically tomorrow.',
      permissions: 'Insufficient permissions for this action. Please sign in with the authorized owner account.',
    },
    storage: {
      uploadBtn: 'Upload Image',
      uploadingBtn: 'Uploading...',
      replaceBtn: 'Replace Image',
      removeBtn: 'Remove Image',
      dropHint: 'Select a JPG, PNG, or WebP image (max 5 MB)',
      allowedFormats: 'Supported formats: JPG, JPEG, PNG, WebP up to 5 MB',
      invalidFileType: 'Unsupported file format. Please upload JPG, PNG, or WebP images only.',
      fileTooLarge: 'Image exceeds the maximum allowed size of 5 MB.',
      uploadFailed: 'Could not upload image. You can paste a direct image URL or try again.',
      permissionDenied:
        'Permission denied uploading to storage (ensure you are signed in with an authorized admin account).',
      notConfigured: 'Supabase Storage is not configured yet. Add your Supabase environment keys or use a direct image URL.',
      uploadSuccess: 'Image compressed and uploaded successfully.',
      urlFallbackLabel: 'Or enter direct image URL:',
    },
    admin: {
      title: 'Al Safa Owner Dashboard',
      loginSubtitle: 'Restricted to the authorized store owner and invited administrators to manage products, prices, orders, and store layout.',
      googleSignInBtn: 'Sign in with Google',
      emailSignInTitle: 'Or sign in with email & password',
      emailLabel: 'Email Address',
      passwordLabel: 'Password',
      emailSignInBtn: 'Sign in with Email',
      supabaseNotConfiguredTitle: 'Supabase Keys Not Connected Yet',
      supabaseNotConfiguredBody:
        'Set VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in your environment or Vercel project settings to enable sign-in and live data.',
      verifyingSession: 'Verifying admin session...',
      unauthorizedTitle: 'Unauthorized Account',
      unauthorizedBody:
        'The signed-in account ({email}) is not authorized to manage this store, or its email is unverified. Please sign in with an authorized account.',
      signOut: 'Sign Out',
      viewStore: 'View Storefront',
      actionSavedSuccess: 'Changes saved successfully',
      actionErrorGeneric: 'Could not complete the operation. Please check your input and retry.',
      tabs: {
        overview: 'Overview',
        products: 'Products',
        categories: 'Categories',
        promotions: 'Promotions',
        coupons: 'Promo Coupons',
        orders: 'Orders',
        homepage: 'Homepage Layout',
        appearance: 'Appearance',
        settings: 'Store Settings',
        administrators: 'Administrators',
        activity: 'Activity Log',
      },
      overview: {
        demoTitle: 'Demo Catalog in Database',
        demoEmptyHint: 'Database catalog is currently empty. You can seed demo items or add your real products.',
        demoActiveHint: 'Database includes demo items for testing. You can remove them cleanly anytime.',
        demoCleanHint: 'All categories and products in the database are your live store catalog.',
        seedDemoBtn: 'Load Demo Catalog',
        seedingBtn: 'Working...',
        removeDemoBtn: 'Remove Demo Data',
        confirmRemoveDemoTitle: 'Confirm Removing Demo Data',
        confirmRemoveDemoBody:
          'Only demo-tagged categories and products will be removed. Your real products and orders remain untouched.',
        periodLabel: 'Period',
        periods: {
          today: 'Today',
          days7: '7 Days',
          days30: '30 Days',
          all: 'All Time',
        },
        kpiNewOrders: 'New Orders',
        kpiTodayOrders: 'Orders Today',
        kpiTotalOrders: 'Total Orders',
        kpiPreparingOrders: 'Being Prepared',
        kpiCompletedOrders: 'Completed',
        kpiTotalValue: 'Order Revenue',
        kpiProductsCount: 'Total Products',
        kpiActivePromotions: 'Active Promos',
        recentOrdersTitle: 'Recent Orders',
        viewAllOrders: 'View All Orders',
        noOrdersYet: 'No online orders received yet.',
        quickControlsTitle: 'Quick Store Controls',
        quickActionsTitle: 'Quick Actions',
        storeOnlineStatus: 'Online Ordering Status',
        toggleStoreOpen: 'Store is Open',
        quickPriceTip: 'Edit any product price inline directly from the Products tab without opening modals.',
        quickActionAddProduct: 'Add Product',
        quickActionAddPromotion: 'Add Promotion',
        quickActionManageCategories: 'Manage Categories',
        quickActionViewOrders: 'View Orders',
        quickActionEditSettings: 'Edit Settings',
      },
      products: {
        searchPlaceholder: 'Search products by Arabic/English name or SKU...',
        allCategories: 'All Categories',
        allAvailability: 'All Statuses',
        onlyAvailable: 'In Stock Only',
        onlyUnavailable: 'Out of Stock',
        onlyHidden: 'Hidden from Store',
        missingEnglishFilter: 'Missing English',
        sortOrderLabel: 'Sort',
        sortDefault: 'Display Order',
        sortPriceAsc: 'Lowest Price',
        sortPriceDesc: 'Highest Price',
        sortNewest: 'Newest',
        addNewBtn: 'Add Product',
        exportCsvBtn: 'Export CSV',
        emptyList: 'No products match your current filters.',
        priceLabel: 'Price',
        salePriceLabel: 'Sale Price',
        quickSaveBtn: 'Save Price',
        priceSavedMsg: 'Price updated successfully',
        priceErrorMsg: 'Invalid price (sale price must be lower than regular price)',
        productSavedMsg: 'Product saved successfully',
        productDeletedMsg: 'Product deleted successfully',
        productReferencedError: 'Cannot delete this product because it is referenced by existing orders, invoices, stock movements, or purchases.',
        bulkDeletePartialError: 'Deleted {deleted} product(s); {failed} product(s) could not be deleted because they are referenced by existing records.',
        bulkBarLabel: 'Bulk actions for selected items',
        bulkSetVisible: 'Show',
        bulkSetHidden: 'Hide',
        bulkSetAvailable: 'In Stock',
        bulkSetUnavailable: 'Out of Stock',
        bulkApplyDiscountBtn: 'Discount %',
        bulkDiscountPrompt: 'Enter discount % to apply to selected products (or 0 to clear discount):',
        bulkDeleteBtn: 'Delete Selected',
        bulkUpdatedMsg: 'Updated {count} product(s) successfully',
        editModalTitle: 'Edit Product',
        createModalTitle: 'Add New Product',
        nameArLabel: 'Arabic Name *',
        nameEnLabel: 'English Name',
        descArLabel: 'Arabic Description',
        descEnLabel: 'English Description',
        skuLabel: 'Product SKU / Code',
        packageSizeLabel: 'Weight / Package Size',
        categoryLabel: 'Category *',
        unitLabel: 'Unit *',
        stockQtyLabel: 'Stock Quantity',
        trackStockLabel: 'Track inventory stock',
        discountTypeLabel: 'Discount Type',
        discountTypeNone: 'None / Sale price only',
        discountTypePercent: 'Percentage (%)',
        discountTypeFixed: 'Fixed Amount (EGP)',
        discountValueLabel: 'Discount Value',
        discountStartLabel: 'Discount Start (Optional)',
        discountEndLabel: 'Discount End (Optional)',
        imageLabel: 'Primary Product Image',
        galleryTitle: 'Additional Gallery Images',
        galleryAddPlaceholder: 'Paste gallery image URL...',
        galleryAddBtn: 'Add to Gallery',
        flags: {
          isActive: 'Visible in Store',
          isAvailable: 'In Stock',
          isFeatured: 'Featured Pick',
          isPopular: 'Best Seller',
          isNew: 'New Arrival',
        },
        deleteTitle: 'Confirm Product Deletion',
        deleteBody: 'Are you sure you want to delete "{name}"? This cannot be undone.',
        confirmDeleteBtn: 'Delete Product',
      },
      categories: {
        heading: 'Category Management',
        subheading: 'Organize storefront aisles in Arabic and English with circular navigation thumbnails',
        addBtn: 'Add Category',
        productsCount: '{count} products',
        sortLabel: 'Order',
        nameArLabel: 'Arabic Name *',
        nameEnLabel: 'English Name',
        imageLabel: 'Category Image',
        activeLabel: 'Visible in Store',
        createTitle: 'Add Category',
        editTitle: 'Edit Category',
        savedMsg: 'Category saved successfully',
        deletedMsg: 'Category deleted successfully',
        blockedDeleteTitle: 'Cannot Delete Category',
        blockedDeleteBody:
          '"{name}" currently contains {count} product(s). Move or delete those products first.',
        confirmDeleteTitle: 'Confirm Category Deletion',
        confirmDeleteBody: 'Are you sure you want to delete category "{name}"?',
      },
      promotions: {
        heading: 'Promotions & Campaigns',
        subheading: 'Create scheduled percentage or fixed-amount promotions and assign participating products',
        addBtn: 'New Promotion',
        emptyList: 'No promotions match this status filter.',
        statusAll: 'All',
        statusActive: 'Active',
        statusScheduled: 'Scheduled',
        statusExpired: 'Expired',
        statusDraft: 'Draft',
        createTitle: 'Create Promotion',
        editTitle: 'Edit Promotion',
        titleArLabel: 'Promotion Title (Arabic) *',
        titleEnLabel: 'Promotion Title (English)',
        descArLabel: 'Description (Arabic)',
        descEnLabel: 'Description (English)',
        badgeArLabel: 'Badge Text (Arabic)',
        badgeEnLabel: 'Badge Text (English)',
        discountTypeLabel: 'Discount Type',
        discountValueLabel: 'Discount Value',
        startAtLabel: 'Start Date & Time *',
        endAtLabel: 'End Date & Time *',
        productsPickerLabel: 'Included Products',
        activeToggleLabel: 'Activate Promotion',
        savedMsg: 'Promotion saved',
        deletedMsg: 'Promotion deleted',
        confirmDeleteTitle: 'Confirm Promotion Deletion',
        confirmDeleteBody: 'Are you sure you want to delete promotion "{name}"?',
        validationTitle: 'Please enter an Arabic promotion title.',
        validationDiscount: 'Check discount value (1–95 for percentage, or > 0 for fixed amount).',
        validationDates: 'End date/time must be after start date/time.',
      },
      homepage: {
        heading: 'Homepage & Banner Management',
        subheading: 'Manage hero carousel slides, announcements, and homepage section ordering & visibility',
        bannersHeading: 'Promotional Banner Carousel',
        addBannerBtn: 'Add Banner Slide',
        bannerTitleAr: 'Title (Arabic)',
        bannerTitleEn: 'Title (English)',
        bannerDescAr: 'Description (Arabic)',
        bannerDescEn: 'Description (English)',
        bannerBadgeAr: 'Badge (Arabic)',
        bannerBadgeEn: 'Badge (English)',
        bannerCtaAr: 'CTA Label (Arabic)',
        bannerCtaEn: 'CTA Label (English)',
        bannerTargetLabel: 'CTA Target (offers or category ID)',
        sectionsHeading: 'Homepage Sections Order & Visibility',
        sectionsHint: 'Reorder sections cleanly and customize bilingual section headings',
        sectionTitleAr: 'Section Heading (Arabic)',
        sectionTitleEn: 'Section Heading (English)',
        announcementsHeading: 'Customer Announcement Bar',
        announcementAr: 'Announcement Message (Arabic)',
        announcementEn: 'Announcement Message (English)',
        showAnnouncementBar: 'Show announcement bar above storefront',
        promoTickerHeading: 'Top Promo Ticker',
        promoTextAr: 'Promo Ticker Text (Arabic)',
        promoTextEn: 'Promo Ticker Text (English)',
        showPromoBanner: 'Show top promo ticker',
        featuredPickerTitle: 'Quick Featured Picks',
        featuredPickerHint: 'Quickly toggle which products appear in Featured Picks',
        saveBtn: 'Save Homepage Configuration',
        savedMsg: 'Homepage configuration saved successfully',
      },
      appearance: {
        title: 'Store Appearance & Colors',
        subtitle: 'Customize brand colors, logo upload, fallback hero image, and product grid layout',
        presetsHeading: 'Quick Theme Presets',
        presetCharcoalOrange: 'Dark Charcoal × Orange (Approved Reference)',
        presetFreshGreen: 'Fresh Market Green',
        primaryColor: 'Primary Accent Color',
        secondaryColor: 'Secondary Highlight',
        accentColor: 'Offer Badge Highlight',
        backgroundColor: 'Canvas Background Color',
        surfaceColor: 'Card Surface Color',
        textColor: 'Primary Text Color',
        logoUrl: 'Store Logo',
        heroImageUrl: 'Default Hero Image',
        heroTitleAr: 'Hero Title (Arabic)',
        heroTitleEn: 'Hero Title (English)',
        heroSubtitleAr: 'Hero Subtitle (Arabic)',
        heroSubtitleEn: 'Hero Subtitle (English)',
        layoutHeading: 'Storefront Product Grid Layout',
        productsPerRowLabel: 'Products Per Row (Desktop)',
        defaultSortLabel: 'Default Product Sort',
        showUnavailableLabel: 'Show out-of-stock products with an Out of Stock badge',
        saveBtn: 'Save Store Appearance',
        savedMsg: 'Store appearance saved successfully',
      },
      settings: {
        title: 'Store Controls & Settings',
        subtitle: 'Manage WhatsApp number, free delivery threshold, minimum order, opening hours, and delivery zones',
        whatsappWarning:
          'Your store WhatsApp number is still a placeholder ({number}). Enter your active international WhatsApp number (e.g. 201012345678).',
        storeNameAr: 'Store Name (Arabic)',
        storeNameEn: 'Store Name (English)',
        storeSubtitleAr: 'Store Tagline / Subtitle (Arabic)',
        storeSubtitleEn: 'Store Tagline / Subtitle (English)',
        whatsappNumber: 'Order WhatsApp Number (International)',
        phoneNumber: 'Contact Phone Number',
        contactEmail: 'Store Contact Email',
        storeStatusLabel: 'Store Open / Closed Status',
        onlineOrderingLabel: 'Online Ordering Enabled',
        deliveryFee: 'Delivery Fee (EGP)',
        freeDeliveryThreshold: 'Free Delivery Threshold (EGP — 0 to disable)',
        minimumOrder: 'Minimum Order (EGP)',
        estimatedDeliveryAr: 'Estimated Delivery Time (Arabic)',
        estimatedDeliveryEn: 'Estimated Delivery Time (English)',
        addressAr: 'Store Address (Arabic)',
        addressEn: 'Store Address (English)',
        hoursAr: 'Opening Hours (Arabic)',
        hoursEn: 'Opening Hours (English)',
        deliveryInfoAr: 'Delivery Notice (Arabic)',
        deliveryInfoEn: 'Delivery Notice (English)',
        deliveryAreasLabel: 'Delivery Areas (one per line)',
        saveBtn: 'Save Store Settings',
        savedMsg: 'Store settings saved successfully',
        emailTitle: 'Automatic New-Order Email Notifications',
        emailActive: 'Configured on Server',
        emailInactive: 'Not Configured',
        emailActiveHint: 'Automatic new-order notifications are sent to {hint}.',
        emailTestBtn: 'Send Test Email',
        emailTestingBtn: 'Sending...',
        emailInactiveHint:
          'All orders are saved safely in Supabase and prepared for WhatsApp. To enable automatic emails, configure these server environment variables:',
        backupTitle: 'Export Catalog & Settings Backup',
        backupExportJsonBtn: 'Download JSON Backup',
        backupHint: 'Downloads your current products, categories, store settings, and orders as a clean JSON snapshot.',
      },
      orders: {
        searchPlaceholder: 'Search by order #, customer name, or phone...',
        emptyList: 'No orders match the current filter.',
        colOrderNum: 'Order #',
        colDate: 'Date & Time',
        colCustomer: 'Customer',
        colPhone: 'Mobile',
        colTotal: 'Total',
        colPayment: 'Payment',
        colStatus: 'Status',
        colAction: 'Action',
        detailsBtn: 'Details',
        detailTitle: 'Order Details',
        itemsHeading: 'Ordered Items',
        itemName: 'Product',
        itemQty: 'Qty',
        itemPrice: 'Price',
        itemTotal: 'Subtotal',
        updateStatusLabel: 'Update Order Status:',
        historyLabel: 'Status History',
        printBtn: 'Print Order',
        exportCsvBtn: 'Export CSV',
        couponLabel: 'Coupon Discount',
        whatsappCustomerBtn: 'Message Customer on WhatsApp',
        statusSavedMsg: 'Order status updated successfully',
      },
      coupons: {
        heading: 'Promo Coupons Management',
        subheading: 'Create percentage or fixed-discount coupon codes with minimum order and usage limits',
        addBtn: 'Add Coupon',
        emptyList: 'No promo coupons created yet.',
        colCode: 'Code',
        colDiscount: 'Discount',
        colMinOrder: 'Min Order',
        colUsage: 'Usage',
        colValidity: 'Validity Window',
        colStatus: 'Status',
        createTitle: 'Create Promo Coupon',
        editTitle: 'Edit Promo Coupon',
        codeLabel: 'Coupon Code (Letters & Numbers) *',
        descArLabel: 'Customer Description (Arabic)',
        descEnLabel: 'Customer Description (English)',
        discountTypeLabel: 'Discount Type',
        discountValueLabel: 'Discount Value',
        minOrderLabel: 'Minimum Order Subtotal (EGP)',
        maxDiscountLabel: 'Max Discount Cap (for % — Optional)',
        maxUsesLabel: 'Max Total Uses (Optional)',
        startAtLabel: 'Start Date & Time *',
        endAtLabel: 'End Date & Time *',
        activeToggleLabel: 'Active Coupon',
        unlimitedLabel: 'Unlimited',
        savedMsg: 'Coupon saved successfully',
        deletedMsg: 'Coupon deleted successfully',
        confirmDeleteTitle: 'Confirm Coupon Deletion',
        confirmDeleteBody: 'Are you sure you want to delete coupon "{code}"?',
        validationCode: 'Coupon code must be 3–32 alphanumeric characters with no spaces.',
        validationDiscount: 'Check discount value (1–95 for percentage, or > 0 for fixed amount).',
        validationDates: 'End date/time must be after start date/time.',
        duplicateCodeError: 'This coupon code already exists. Choose a different code.',
      },
      administrators: {
        heading: 'Administrators & RBAC (OWNER Only)',
        subheading: 'Invite administrators, assign roles, and enforce server-side permissions via Supabase Auth & RBAC',
        inviteBtn: 'Invite Admin',
        emailLabel: 'Email Address *',
        displayNameLabel: 'Display Name',
        roleLabel: 'Role',
        permissionsLabel: 'Granular Permissions',
        activeAdminsTitle: 'Active & Managed Administrators',
        pendingInvitesTitle: 'Pending Invitations',
        noInvites: 'No pending administrator invitations.',
        statusActive: 'Active',
        statusDisabled: 'Disabled',
        statusRevoked: 'Revoked',
        statusPending: 'Pending',
        disableBtn: 'Disable',
        restoreBtn: 'Restore',
        revokeBtn: 'Revoke',
        ownerProtectedTag: 'Primary Owner (Protected)',
        driverPhoneLabel: 'Driver Phone *',
        driverVehicleLabel: 'Vehicle / Route Info',
        driverPermissionsLockedNote: 'Driver accounts are locked to delivery and driver handover scopes only.',
        driverFieldsRequiredError: 'Driver full name and phone number are required when provisioning a driver.',
        roles: {
          OWNER: 'Primary Owner (OWNER)',
          MANAGER: 'Store Manager (MANAGER)',
          SALES_EMPLOYEE: 'Sales Employee (SALES_EMPLOYEE)',
          WAREHOUSE_EMPLOYEE: 'Warehouse Staff (WAREHOUSE_EMPLOYEE)',
          ACCOUNTANT: 'Accountant (ACCOUNTANT)',
          DRIVER: 'Delivery Driver (DRIVER)',
          CATALOG_EDITOR: 'Catalog Editor (CATALOG_EDITOR)',
          ORDER_MANAGER: 'Order Manager (ORDER_MANAGER)',
          SUPPORT_VIEWER: 'Support Viewer (SUPPORT_VIEWER)',
        },
      },
      activity: {
        heading: 'Activity & Audit Log (OWNER Only)',
        subheading: 'Immutable audit trail of admin mutations across prices, products, orders, and RBAC changes',
        filterAllActions: 'All Actions',
        emptyList: 'No audit log entries recorded yet.',
        colActor: 'Actor',
        colRole: 'Role',
        colAction: 'Action',
        colTarget: 'Target',
        colTime: 'Timestamp',
      },
    },
  },
};

export const UNIT_TRANSLATIONS: Record<string, { ar: string; en: string }> = {
  قطعة: { ar: 'قطعة', en: 'Piece' },
  كيلوجرام: { ar: 'كيلوجرام', en: 'kg' },
  'نصف كيلو': { ar: 'نصف كيلو', en: '500g' },
  لتر: { ar: 'لتر', en: 'Liter' },
  عبوة: { ar: 'عبوة', en: 'Pack' },
  كرتونة: { ar: 'كرتونة', en: 'Box' },
  ربطة: { ar: 'ربطة', en: 'Bunch' },
};

export function translateUnit(unit: string, lang: Language): string {
  const mapped = UNIT_TRANSLATIONS[unit];
  if (mapped) return mapped[lang];
  return unit;
}

export function interpolate(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value)),
    template
  );
}
