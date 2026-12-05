import { verifyAdminRequest, type AuthenticatedAdmin } from '../authMiddleware.js';
import { ApiError, sendApiError, type ApiRequest, type ApiResponse } from '../httpTypes.js';
import type { AdminPermissionKey } from '../rbacLogic.js';
import { getSupabaseAdmin } from '../supabaseAdmin.js';

const BUCKET_NAME = 'store-assets';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export type StorageFolder =
  | 'products'
  | 'categories'
  | 'promotions'
  | 'banners'
  | 'logo'
  | 'hero';

const FOLDER_REQUIRED_PERMISSION: Record<StorageFolder, AdminPermissionKey> = {
  products: 'manageProducts',
  categories: 'manageCategories',
  promotions: 'managePromotions',
  banners: 'manageHomepage',
  logo: 'manageAppearance',
  hero: 'manageAppearance',
};

export function hasFolderMediaPermission(admin: AuthenticatedAdmin, folder: string): boolean {
  if (!(folder in FOLDER_REQUIRED_PERMISSION)) return false;
  if (admin.role === 'OWNER') return true;
  const requiredPerm = FOLDER_REQUIRED_PERMISSION[folder as StorageFolder];
  return Boolean(admin.permissions?.[requiredPerm]);
}

export function buildStorageObjectPath(folder: string, entityId: string, fileName: string): string {
  const cleanId = (entityId || 'main').replace(/[^a-zA-Z0-9_-]/g, '_') || 'main';
  const safeFile = (fileName || 'image.webp').replace(/[^a-zA-Z0-9._-]/g, '_');
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  switch (folder) {
    case 'products':
      return `products/${cleanId}/${stamp}_${safeFile}`;
    case 'categories':
      return `categories/${cleanId}/${stamp}_${safeFile}`;
    case 'promotions':
      return `promotions/${cleanId}/${stamp}_${safeFile}`;
    case 'banners':
      return `store/banners/${cleanId}/${stamp}_${safeFile}`;
    case 'logo':
      return `store/logo/${stamp}_${safeFile}`;
    case 'hero':
      return `store/hero/${stamp}_${safeFile}`;
    default:
      return `store/misc/${stamp}_${safeFile}`;
  }
}

export function isValidStorageCleanupPath(rawPath: string): boolean {
  const clean = rawPath.trim();
  if (!clean) return false;
  if (clean.startsWith('http') || clean.startsWith('/') || clean.includes('..')) return false;
  return /^(products|categories|promotions|store)\/[a-zA-Z0-9_.-]+(\/[a-zA-Z0-9_.-]+)*$/.test(clean);
}

export async function handleAdminStorage(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (!['POST', 'DELETE'].includes(req.method || '')) {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const admin = await verifyAdminRequest(req);
    const body = (req.body || {}) as Record<string, unknown>;

    if (req.method === 'POST') {
      const action = String(body.action || 'upload_base64');
      const folder = String(body.folder || '');
      const entityId = String(body.entityId || 'main');
      const fileName = String(body.fileName || 'image.webp');
      const contentType = String(body.contentType || '').toLowerCase();

      if (!(folder in FOLDER_REQUIRED_PERMISSION)) {
        throw new ApiError(400, 'INVALID_FOLDER', 'Unsupported storage folder.');
      }
      if (!hasFolderMediaPermission(admin, folder)) {
        throw new ApiError(403, 'PERMISSION_DENIED', `Permission required for ${folder} media.`);
      }
      if (!ALLOWED_MIME_TYPES.has(contentType)) {
        throw new ApiError(400, 'INVALID_MIME_TYPE', 'Only JPG, PNG, and WEBP images are allowed.');
      }

      const supabase = getSupabaseAdmin();
      const objectPath = buildStorageObjectPath(folder, entityId, fileName);

      // Preferred flow on Vercel: issue a short-lived signed upload URL so raw binary
      // uploads up to 5 MB go directly to Supabase Storage (bypassing Vercel's 4.5 MB body cap).
      if (action === 'create_signed_upload') {
        const fileSize = Number(body.fileSize);
        if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) {
          throw new ApiError(400, 'FILE_TOO_LARGE', 'Image size must be between 1 byte and 5 MB.');
        }

        const { data: signedData, error: signedErr } = await supabase.storage
          .from(BUCKET_NAME)
          .createSignedUploadUrl(objectPath);

        if (signedErr || !signedData?.signedUrl) {
          throw new ApiError(
            500,
            'STORAGE_SIGNED_URL_FAILED',
            signedErr?.message || 'Failed to create signed upload URL.'
          );
        }

        const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(objectPath);
        res.status(200).json({
          signedUrl: signedData.signedUrl,
          token: signedData.token,
          path: objectPath,
          publicUrl: pubData.publicUrl,
        });
        return;
      }

      // Legacy/small-file fallback: base64 payload directly through /api/admin/storage
      const base64Raw = String(body.base64Data || '');
      if (!base64Raw) {
        throw new ApiError(400, 'MISSING_IMAGE_DATA', 'Image binary payload required.');
      }

      const cleanBase64 = base64Raw.includes(',') ? base64Raw.split(',')[1] : base64Raw;
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
        throw new ApiError(400, 'FILE_TOO_LARGE', 'Image exceeds 5 MB maximum limit.');
      }

      const { error: uploadErr } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(objectPath, buffer, {
          contentType,
          cacheControl: '86400',
          upsert: false,
        });

      if (uploadErr) {
        throw new ApiError(500, 'STORAGE_UPLOAD_FAILED', uploadErr.message);
      }

      const { data: pubData } = supabase.storage.from(BUCKET_NAME).getPublicUrl(objectPath);
      res.status(200).json({
        url: pubData.publicUrl,
        path: objectPath,
      });
      return;
    }

    if (req.method === 'DELETE') {
      const hasAnyMediaPerm =
        admin.role === 'OWNER' ||
        admin.permissions.manageProducts ||
        admin.permissions.manageCategories ||
        admin.permissions.managePromotions ||
        admin.permissions.manageAppearance ||
        admin.permissions.manageHomepage;
      if (!hasAnyMediaPerm) {
        throw new ApiError(403, 'PERMISSION_DENIED', 'Media management permission required.');
      }

      const rawPath = String(body.path || '').trim();
      if (!isValidStorageCleanupPath(rawPath)) {
        res.status(200).json({ ok: true, skipped: true });
        return;
      }

      const supabase = getSupabaseAdmin();
      const { error: delErr } = await supabase.storage.from(BUCKET_NAME).remove([rawPath]);
      if (delErr) {
        console.warn('Supabase storage cleanup warning:', delErr.message);
      }
      res.status(200).json({ ok: true });
    }
  } catch (err) {
    sendApiError(res, err);
  }
}
