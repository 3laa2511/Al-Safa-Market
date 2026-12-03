import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { TRANSLATIONS, type Language } from '../i18n/translations';
import { validateImageFile } from '../utils/marketLogic';
import { hasConfiguredStorageBucket, storage } from './config';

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

function buildStorageObjectPath(
  folder: StorageFolderCategory,
  entityId: string,
  fileName: string
): string {
  const cleanId = (entityId || 'main').replace(/[^a-zA-Z0-9_-]/g, '_') || 'main';
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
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

export async function optimizeImageForUpload(file: File): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1400;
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

    const targetMime =
      file.type === 'image/png' ? 'image/png' : 'image/webp';

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.86)
    );
    if (!blob || blob.size >= file.size) {
      return file;
    }
    return blob;
  } catch {
    return file;
  }
}

export async function uploadImageToFirebaseStorage(params: {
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

  if (!hasConfiguredStorageBucket || !storage) {
    throw new Error(tStorage.notConfigured);
  }

  const optimizedBlob = await optimizeImageForUpload(params.file);
  const path = buildStorageObjectPath(
    params.folder,
    params.entityId || 'main',
    params.file.name
  );
  const storageRef = ref(storage, path);

  try {
    const task = uploadBytesResumable(storageRef, optimizedBlob, {
      contentType: optimizedBlob.type || params.file.type || 'image/webp',
      cacheControl: 'public, max-age=86400',
    });

    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => {
          if (params.onProgress && snapshot.totalBytes > 0) {
            const pct = Math.round(
              (snapshot.bytesTransferred / snapshot.totalBytes) * 100
            );
            params.onProgress(pct);
          }
        },
        (error) => reject(error),
        () => resolve()
      );
    });

    const url = await getDownloadURL(task.snapshot.ref);
    return { url, path };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
      throw new Error(tStorage.permissionDenied);
    }
    throw new Error(tStorage.uploadFailed);
  }
}

export async function deleteStorageObjectByPath(path?: string | null): Promise<void> {
  if (!path || !storage) return;
  const clean = path.trim();
  if (!clean || clean.startsWith('http') || clean.startsWith('/')) return;
  try {
    await deleteObject(ref(storage, clean));
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code !== 'storage/object-not-found') {
      console.warn('Storage cleanup skipped for path:', clean, code);
    }
  }
}
