# دليل تشغيل الصفا ماركت على Vercel + Supabase

تم تحويل المشروع بالكامل للعمل على **Vercel** (للاستضافة والـ API Serverless) و **Supabase** (لقاعدة البيانات PostgreSQL والمصادقة Auth وتخزين الصور Storage) بدون أي اعتماد على Firebase.

---

## الخطوة 1: تجهيز مشروع Supabase (مرة واحدة)
1. أنشئ مشروعًا جديدًا على [supabase.com](https://supabase.com).
2. افتح **SQL Editor** في لوحة تحكم Supabase، وانسخ محتوى الملف `supabase/schema.sql` بالكامل واضغط **Run** (إذا قمت بتشغيله مسبقًا، أعد تشغيله بأمان لأن الأوامر `IF NOT EXISTS` و`CREATE OR REPLACE` محدّثة وتُضيف جدول الكوبونات `coupons` وتحدّث دالة `submit_order_atomic`).
   - سيتم إنشاء الجداول (`store_settings`, `categories`, `products`, `promotions`, `coupons`, `orders`, `admin_users`, `admin_invitations`, `store_meta`, `audit_logs`)
   - تفعيل **Row-Level Security (RLS)** (مع منع القراءة المباشرة للطلبات والكوبونات من المتصفح)
   - إنشاء وتحديث دالة الحجز الذري للطلبات `submit_order_atomic` شاملةً التحقق الذري من الكوبونات واستخدامها
   - إنشاء Bucket الصور `store-assets` تلقائيًا.
3. فعّل تسجيل الدخول:
   - من **Authentication -> Providers**:
     - فعّل **Email** (تأكد من تفعيل Confirm email أو أنشئ حساب المالك يدويًا كـ Auto-Confirm).
     - وفعّل **Google** وأضف رابط موقعك على Vercel في **Authentication -> URL Configuration -> Redirect URLs** (مثال: `https://your-site.vercel.app/admin` و `http://localhost:3000/admin`).

---

## الخطوة 2: استخراج المفاتيح (Keys)
من **Project Settings -> API** في Supabase ستحتاج إلى 3 قيم فقط:
1. **Project URL** -> تضعه في `VITE_SUPABASE_URL` و `SUPABASE_URL`
2. **anon public key** -> تضعه في `VITE_SUPABASE_ANON_KEY`
3. **service_role secret key** -> تضعه في `SUPABASE_SERVICE_ROLE_KEY` *(يُحفظ في السيرفر فقط ولا يظهر للعميل أبدًا)*

---

## الخطوة 3: إضافة المفاتيح والرفع على Vercel
1. ارفع الكود على GitHub أو استورده مباشرة في **Vercel**.
2. من **Vercel Project Settings -> Environment Variables** أضف:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PRIMARY_OWNER_EMAIL` = `Alaa.moagaza2016@gmail.com`
   - `VITE_ADMIN_PRIMARY_OWNER_EMAIL` = `Alaa.moagaza2016@gmail.com`
   - `APP_URL` = رابط موقعك على Vercel (مثل `https://alsafa-market.vercel.app`)
   - *(اختياري لإيميلات الطلبات)*: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ADMIN_NOTIFICATION_EMAIL`
3. اضغط **Deploy**.

---

## الخطوة 4: التحقق والتشغيل وأول دخول للمالك
1. بعد النشر، افتح `https://your-site.vercel.app/api/health?check=db` في المتصفح للتأكد أن الجداول (`schemaReady: true`) وBucket الصور (`storageBucketReady: true`) متصلين بنجاح.
2. افتح `/admin` على موقعك.
3. سجّل الدخول بحساب `Alaa.moagaza2016@gmail.com` (عبر Google أو الإيميل وكلمة المرور).
4. في أول دخول موثّق، يتم قفل وتوثيق حساب المالك الأساسي تلقائيًا في `store_meta` و`admin_users` بدون أي أوامر يدوية.
5. يمكنك فورًا ضغط **"إضافة البيانات التجريبية"** أو إدخال أقسام ومنتجات وإعدادات **الصفا ماركت** الحقيقية.
