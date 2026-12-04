import { TRANSLATIONS, type Language } from '../i18n/translations';
import { validateImageFile } from '../utils/marketLogic';
import { getSupabaseAccessToken } from './supabaseClient';

export type StorageFolderCategory =
  | 'products'
  | 'categories'
  | 'promotions'
  | 'banners'
  | 'logo'
  | 'hero';

export interface UploadedImageResult {
  url: string;
  path: string;
}

export async function optimizeImageForUpload(file: File): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    if (scale === 1 && file.size <= 350 * 1024) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const targetMime = file.type === 'image/png' ? 'image/png' : 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.84)
    );
    if (!blob || blob.size >= file.size) {
      return file;
    }
    return blob;
  } catch {
    return file;
  }
}

function uploadBlobToSignedUrl(
  signedUrl: string,
  blob: Blob,
  contentType: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl, true);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.setRequestHeader('x-upsert', 'false');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(97, 35 + Math.round((evt.loaded / evt.total) * 62));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`SIGNED_UPLOAD_HTTP_${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('SIGNED_UPLOAD_NETWORK_ERROR'));
    xhr.send(blob);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res);
    };
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'));
    reader.readAsDataURL(blob);
  });
}

export async function uploadImageToSupabaseStorage(params: {
  file: File;
  folder: StorageFolderCategory;
  entityId?: string;
  lang?: Language;
  onProgress?: (percent: number) => void;
}): Promise<UploadedImageResult> {
  const lang = params.lang ?? 'ar';
  const tStorage = TRANSLATIONS[lang].storage;

  const check = validateImageFile(params.file, lang);
  if (!check.valid) {
    throw new Error(check.error || tStorage.invalidFileType);
  }

  const token = await getSupabaseAccessToken();
  if (!token) {
    throw new Error(tStorage.permissionDenied);
  }

  params.onProgress?.(15);
  const optimizedBlob = await optimizeImageForUpload(params.file);
  const contentType = optimizedBlob.type || params.file.type || 'image/webp';
  params.onProgress?.(30);

  // Request signed upload URL (1 KB JSON -> bypasses Vercel 4.5 MB request body cap)
  const signRes = await fetch('/api/admin/storage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'create_signed_upload',
      fileName: params.file.name,
      contentType,
      folder: params.folder,
      entityId: params.entityId || 'main',
      fileSize: optimizedBlob.size,
    }),
  });

  const signData = (await signRes.json().catch(() => ({}))) as {
    signedUrl?: string;
    path?: string;
    publicUrl?: string;
    error?: string;
  };

  if (!signRes.ok) {
    if (signRes.status === 401 || signRes.status === 403) {
      throw new Error(tStorage.permissionDenied);
    }
    if (signRes.status === 503 || signData.error === 'SUPABASE_NOT_CONFIGURED') {
      throw new Error(tStorage.notConfigured);
    }
    if (signData.error === 'FILE_TOO_LARGE') {
      throw new Error(tStorage.fileTooLarge);
    }
    throw new Error(tStorage.uploadFailed);
  }

  if (signData.signedUrl && signData.path && signData.publicUrl) {
    await uploadBlobToSignedUrl(signData.signedUrl, optimizedBlob, contentType, params.onProgress);
    params.onProgress?.(100);
    return { url: signData.publicUrl, path: signData.path };
  }

  // Fallback direct upload if signedUrl was omitted by a custom proxy
  const base64Data = await blobToBase64(optimizedBlob);
  params.onProgress?.(70);
  const directRes = await fetch('/api/admin/storage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'upload_base64',
      fileName: params.file.name,
      contentType,
      folder: params.folder,
      entityId: params.entityId || 'main',
      base64Data,
    }),
  });

  params.onProgress?.(95);
  const directData = (await directRes.json().catch(() => ({}))) as {
    url?: string;
    path?: string;
  };
  if (!directRes.ok || !directData.url || !directData.path) {
    throw new Error(tStorage.uploadFailed);
  }

  params.onProgress?.(100);
  return { url: directData.url, path: directData.path };
}

export async function deleteStorageObjectByPath(path?: string | null): Promise<void> {
  if (!path) return;
  const clean = path.trim();
  if (!clean || clean.startsWith('http') || clean.startsWith('/')) return;

  const token = await getSupabaseAccessToken();
  if (!token) return;

  try {
    await fetch('/api/admin/storage', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ path: clean }),
    });
  } catch (err) {
    console.warn('Storage cleanup skipped for path:', clean, err);
  }
}
