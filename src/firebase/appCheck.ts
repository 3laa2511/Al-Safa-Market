import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, type AppCheck } from 'firebase/app-check';

let initializedAppCheck: AppCheck | null = null;

export function initFirebaseAppCheck(app: FirebaseApp): AppCheck | null {
  if (typeof window === 'undefined' || initializedAppCheck) {
    return initializedAppCheck;
  }
  const siteKey = (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || '').trim();
  if (!siteKey) {
    return null;
  }
  try {
    initializedAppCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return initializedAppCheck;
  } catch (err) {
    console.warn('Firebase App Check initialization skipped:', err);
    return null;
  }
}
