/** True when the required public Firebase web-app settings are available. */
export function isFirebaseConfigured(): boolean {
  return Boolean(
    import.meta.env && import.meta.env.VITE_FIREBASE_API_KEY &&
      import.meta.env.VITE_FIREBASE_AUTH_DOMAIN &&
      import.meta.env.VITE_FIREBASE_PROJECT_ID &&
      import.meta.env.VITE_FIREBASE_APP_ID,
  );
}
