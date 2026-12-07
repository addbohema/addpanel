import { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, createGmailConsentProvider, googleProvider } from '../firebase';
import {
  clearGmailSession,
  getGmailAccessToken,
  getGmailSenderEmail,
  setGmailSession,
  subscribeGmailSession,
} from '../services/gmailService';
import {
  isGoogleLoginAllowedForEmail,
  RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED,
  UNAUTHORIZED_ACCESS_MESSAGE,
} from '../utils/adminUtils';

declare global {
  interface Window {
    panelDesktop?: {
      googleSignIn(type: 'login' | 'gmail'): Promise<{ idToken: string | null; accessToken: string | null }>;
    };
  }
}

async function signInWithGoogleProvider(type: 'login' | 'gmail') {
  if (window.panelDesktop) {
    const { idToken, accessToken } = await window.panelDesktop.googleSignIn(type);
    const result = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
    return { user: result.user, accessToken };
  }
  const provider = type === 'gmail' ? createGmailConsentProvider() : googleProvider;
  const result = await signInWithPopup(auth, provider);
  return { user: result.user, accessToken: GoogleAuthProvider.credentialFromResult(result)?.accessToken };
}

async function isGoogleSignInSession(firebaseUser: User): Promise<boolean> {
  try {
    const tokenRes = await firebaseUser.getIdTokenResult();
    if (tokenRes?.signInProvider === 'google.com') {
      return true;
    }
    if (tokenRes?.signInProvider && tokenRes.signInProvider !== 'google.com') {
      return false;
    }
  } catch {
    // Fallback to providerData inspection
  }
  return (
    firebaseUser.providerData.length > 0 &&
    firebaseUser.providerData.every((p) => p.providerId === 'google.com')
  );
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Logowanie e-mail/hasło nie jest jeszcze włączone w konsoli Firebase (Authentication → Sign-in method → Email/Password).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Nieprawidłowy adres e-mail lub hasło.';
    case 'auth/invalid-email':
      return 'Podaj poprawny adres e-mail.';
    case 'auth/email-already-in-use':
      return 'Konto z tym adresem e-mail już istnieje. Użyj logowania lub resetu hasła.';
    case 'auth/weak-password':
      return 'Hasło jest zbyt słabe — użyj co najmniej 6 znaków.';
    case 'auth/too-many-requests':
      return 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.';
    case 'auth/user-disabled':
      return UNAUTHORIZED_ACCESS_MESSAGE;
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Wystąpił błąd uwierzytelniania. Spróbuj ponownie.';
  }
}

export function useAuthSession() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authTick, setAuthTick] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [gmailConnected, setGmailConnected] = useState<boolean>(() => Boolean(getGmailAccessToken()));
  const [gmailSenderEmail, setGmailSenderEmail] = useState<string | null>(() => getGmailSenderEmail());

  useEffect(() => {
    const unsubGmail = subscribeGmailSession(() => {
      setGmailConnected(Boolean(getGmailAccessToken()));
      setGmailSenderEmail(getGmailSenderEmail());
    });
    return () => unsubGmail();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        clearGmailSession();
        if (!cancelled) {
          setUser(null);
          setAuthReady(true);
          setAuthTick((t) => t + 1);
        }
        return;
      }

      if (
        RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED &&
        !isGoogleLoginAllowedForEmail(firebaseUser.email) &&
        (await isGoogleSignInSession(firebaseUser))
      ) {
        clearGmailSession();
        await signOut(auth).catch(() => {});
        if (!cancelled) {
          setUser(null);
          setAuthError(UNAUTHORIZED_ACCESS_MESSAGE);
          setAuthReady(true);
          setAuthTick((t) => t + 1);
        }
        return;
      }

      if (!cancelled) {
        setUser(firebaseUser);
        setAuthReady(true);
        setAuthTick((t) => t + 1);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const result = await signInWithGoogleProvider('login');
      if (!isGoogleLoginAllowedForEmail(result.user.email)) {
        clearGmailSession();
        await signOut(auth).catch(() => {});
        setUser(null);
        setAuthError(UNAUTHORIZED_ACCESS_MESSAGE);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(
          window.panelDesktop && message ? message : 'Logowanie Google nie powiodło się. Sprawdź, czy wyskakujące okna są dozwolone i spróbuj ponownie.'
        );
      }
    }
  }, []);

  const connectGmailAccount = useCallback(async (): Promise<{
    email: string;
    accessToken: string;
  }> => {
    if (!auth.currentUser) {
      throw new Error('Wymagane aktywne logowanie w ADD Panel.');
    }
    setAuthError(null);
    const { user, accessToken } = await signInWithGoogleProvider('gmail');
    if (!accessToken) {
      throw new Error(
        'Nie udało się uzyskać uprawnień do wysyłki z konta Google (Gmail). Spróbuj ponownie.'
      );
    }
    const email = user.email || '';
    setGmailSession(accessToken, email);
    return { email, accessToken };
  }, []);

  const disconnectGmailAccount = useCallback(() => {
    clearGmailSession();
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: unknown) {
      const msg = mapFirebaseAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err: unknown) {
      const msg = mapFirebaseAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Brak aktywnej sesji.');
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err: unknown) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const refreshAuthUser = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    setAuthTick((t) => t + 1);
    return auth.currentUser.emailVerified;
  }, []);

  const terminateUnauthorizedSession = useCallback(
    async (message: string = UNAUTHORIZED_ACCESS_MESSAGE) => {
      clearGmailSession();
      setAuthError(message);
      setUser(null);
      await signOut(auth).catch(() => {});
    },
    []
  );

  const logout = useCallback(async () => {
    setAuthError(null);
    clearGmailSession();
    await signOut(auth);
  }, []);

  return {
    user,
    authReady,
    authTick,
    authError,
    gmailConnected,
    gmailSenderEmail,
    clearAuthError: () => setAuthError(null),
    signInWithGoogle,
    connectGmailAccount,
    disconnectGmailAccount,
    signInWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
    terminateUnauthorizedSession,
    logout,
  };
}
