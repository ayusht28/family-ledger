// Firebase setup: one app, one auth instance, one Firestore instance.
// Everything else in the app imports these three instead of initialising its own.

import { initializeApp } from "firebase/app";
import { initializeAuth, indexedDBLocalPersistence, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import { initializeFirestore, persistentLocalCache } from "firebase/firestore";

// Values come from `.env` locally, or from GitHub Actions secrets in CI.
// Vite replaces `import.meta.env.*` with the real strings at build time.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// If the build was made without config, we show a clear message instead of a blank screen.
export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

export const firebaseApp = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;

// Why initializeAuth instead of getAuth: inside an Android WebView, getAuth()
// tries to load Google's popup/redirect helper iframe, which is slow and can hang.
// We only use anonymous sign-in, so plain IndexedDB persistence is all we need.
export const auth = firebaseApp ? initializeAuth(firebaseApp, { persistence: indexedDBLocalPersistence }) : null;

// Why a persistent local cache: Mom's phone may be on patchy mobile data.
// With the cache, the app opens instantly with the last-known data and
// queued writes go out when the connection comes back.
export const database = firebaseApp ? initializeFirestore(firebaseApp, { localCache: persistentLocalCache() }) : null;

/**
 * Resolves with the signed-in user, signing in anonymously the first time.
 * Anonymous auth gives each phone a stable private ID without asking Mom
 * for an email or password. The family code is what links the phones together.
 */
export function waitForSignedInUser() {
  return new Promise((resolve, reject) => {
    const stopListening = onAuthStateChanged(
      auth,
      async (existingUser) => {
        stopListening();
        if (existingUser) {
          resolve(existingUser);
          return;
        }
        try {
          const credential = await signInAnonymously(auth);
          resolve(credential.user);
        } catch (signInError) {
          reject(signInError);
        }
      },
      reject,
    );
  });
}
