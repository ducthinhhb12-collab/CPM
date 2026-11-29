import defaultFirebaseConfig from '../../firebase-applet-config.json';

/**
 * Centralized runtime environment configuration for Cloud Hosting
 * (Cloudflare Pages, Vercel, Render, Railway).
 * Uses relative paths (`/api`) or `VITE_*` environment variables — zero hardcoded localhost/LAN IPs.
 */
export const APP_CONFIG = {
  /**
   * Optional external backend API origin (e.g. `https://an-gia-api.onrender.com`).
   * Empty string defaults to same-origin relative `/api` routes.
   */
  apiBaseUrl: (import.meta.env.VITE_API_URL || '').replace(/\/+$/, ''),

  /**
   * Public application URL (auto-detected from browser `window.location.origin` when unset).
   */
  get appUrl(): string {
    if (import.meta.env.VITE_APP_URL) {
      return String(import.meta.env.VITE_APP_URL).replace(/\/+$/, '');
    }
    return typeof window !== 'undefined' ? window.location.origin : '';
  },

  /**
   * Firebase Web SDK configuration — reads `VITE_FIREBASE_*` env overrides when provided,
   * falling back to the project's public web client config JSON.
   */
  firebase: {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || defaultFirebaseConfig.apiKey,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || defaultFirebaseConfig.authDomain,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId,
    storageBucket:
      import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || defaultFirebaseConfig.storageBucket,
    messagingSenderId:
      import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultFirebaseConfig.messagingSenderId,
    appId: import.meta.env.VITE_FIREBASE_APP_ID || defaultFirebaseConfig.appId,
    firestoreDatabaseId:
      import.meta.env.VITE_FIREBASE_DATABASE_ID || defaultFirebaseConfig.firestoreDatabaseId,
  },
};

/**
 * Builds a relative or configured cloud API endpoint URL without hardcoding localhost.
 */
export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${APP_CONFIG.apiBaseUrl}${normalizedPath}`;
}
