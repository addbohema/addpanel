import { useCallback, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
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
      return 'Konto z tym adresem e-mail już istnieje. Użyj zakładki Logowanie lub zresetuj hasło.';
    case 'auth/weak-password':
      return 'Hasło jest zbyt słabe — użyj co najmniej 6 znaków.';
    case 'auth/too-many-requests':
      return 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.';
    case 'auth/user-disabled':
      return 'To konto zostało zablokowane.';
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
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        clearGmailSession();
      }
      setAuthReady(true);
      setAuthTick((t) => t + 1);
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(
          'Logowanie Google nie powiodło się. Sprawdź, czy wyskakujące okna są dozwolone i spróbuj ponownie.'
        );
      }
    }
  }, []);

  const connectGmailAccount = useCallback(async (): Promise<{
    email: string;
    accessToken: string;
  }> => {
    setAuthError(null);
    const provider = createGmailConsentProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Nie udało się uzyskać uprawnień do wysyłki z konta Google (Gmail). Spróbuj ponownie.'
      );
    }
    const email = result.user.email || '';
    setGmailSession(credential.accessToken, email);
    return { email, accessToken: credential.accessToken };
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

  const registerWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const cleanName = displayName.trim().slice(0, 100);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        await sendEmailVerification(cred.user);
        setUser(auth.currentUser);
        setAuthTick((t) => t + 1);
      } catch (err: unknown) {
        const msg = mapFirebaseAuthError(err);
        setAuthError(msg);
        throw new Error(msg);
      }
    },
    []
  );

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
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
    logout,
  };
}
