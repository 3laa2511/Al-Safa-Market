import { getQueryParam, type ApiRequest, type ApiResponse } from '../httpTypes.js';
import { getSupabaseAdmin, isSupabaseServerConfigured } from '../supabaseAdmin.js';

export async function handleHealth(req: ApiRequest, res: ApiResponse): Promise<void> {
  const supabaseServerConfigured = isSupabaseServerConfigured();
  const supabaseClientConfigured = Boolean(
    (process.env.VITE_SUPABASE_URL || '').trim() &&
      (process.env.VITE_SUPABASE_ANON_KEY || '').trim() &&
      !(process.env.VITE_SUPABASE_URL || '').includes('YOUR_PROJECT') &&
      !(process.env.VITE_SUPABASE_ANON_KEY || '').includes('YOUR_')
  );
  const smtpConfigured = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );

  const checkDb = getQueryParam(req, 'check') === 'db';
  if (!checkDb) {
    res.status(200).json({
      ok: true,
      supabaseConfigured: supabaseServerConfigured,
      supabaseServerConfigured,
      supabaseClientConfigured,
      smtpConfigured,
    });
    return;
  }

  if (!supabaseServerConfigured) {
    res.status(200).json({
      ok: false,
      supabaseConfigured: false,
      supabaseServerConfigured: false,
      supabaseClientConfigured,
      smtpConfigured,
      schemaReady: false,
      storageBucketReady: false,
      reason: 'SUPABASE_NOT_CONFIGURED',
    });
    return;
  }

  try {
    const supabase = getSupabaseAdmin();
    const [settingsCheck, productsCheck, ordersCheck, couponsCheck, adminUsersCheck, bucketCheck] =
      await Promise.all([
        supabase.from('store_settings').select('id').limit(1),
        supabase.from('products').select('id').limit(1),
        supabase.from('orders').select('id').limit(1),
        supabase.from('coupons').select('id').limit(1),
        supabase.from('admin_users').select('uid').limit(1),
        supabase.storage.getBucket('store-assets'),
      ]);

    const schemaErrors = [
      settingsCheck.error?.message,
      productsCheck.error?.message,
      ordersCheck.error?.message,
      couponsCheck.error?.message,
      adminUsersCheck.error?.message,
    ].filter(Boolean);

    const schemaReady = schemaErrors.length === 0;
    const storageBucketReady = !bucketCheck.error && Boolean(bucketCheck.data);

    res.status(200).json({
      ok: schemaReady && storageBucketReady,
      supabaseConfigured: true,
      supabaseServerConfigured: true,
      supabaseClientConfigured,
      smtpConfigured,
      schemaReady,
      storageBucketReady,
      missingTables: schemaErrors.length > 0 ? schemaErrors : undefined,
      missingBucket: !storageBucketReady ? bucketCheck.error?.message || 'store-assets not found' : undefined,
    });
  } catch (err) {
    res.status(200).json({
      ok: false,
      supabaseConfigured: true,
      supabaseServerConfigured: true,
      supabaseClientConfigured,
      smtpConfigured,
      schemaReady: false,
      storageBucketReady: false,
      reason: err instanceof Error ? err.message : 'HEALTH_CHECK_FAILED',
    });
  }
}
