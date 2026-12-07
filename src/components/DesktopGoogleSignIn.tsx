import { useState } from 'react';
import { getApps, initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { WORKSPACE_SCOPES } from '../firebase';

const flow = new URLSearchParams(location.hash.slice(1));
const id = flow.get('id');
const code = flow.get('code');
const gmail = flow.get('type') === 'gmail';
history.replaceState(null, '', location.pathname);

export function DesktopGoogleSignIn() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function completeSignIn() {
    setBusy(true);
    setMessage('');
    try {
      const current = getApps().find((app) => app.name === 'desktop-google');
      const auth = current ? getAuth(current) : initializeAuth(initializeApp(firebaseConfig, 'desktop-google'), {
        persistence: inMemoryPersistence,
        popupRedirectResolver: browserPopupRedirectResolver,
      });
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: gmail ? 'select_account consent' : 'select_account' });
      if (gmail) WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential) throw new Error('Google nie zwrócił danych logowania.');
      const response = await fetch('/api/desktop-google/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, code, idToken: credential.idToken, accessToken: credential.accessToken }),
      });
      if (!response.ok) throw new Error('Ta próba logowania wygasła. Zacznij jeszcze raz w Panelu ADD.');
      setDone(true);
      setMessage('Wróć do okna Panelu ADD. Możesz zamknąć tę kartę.');
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'auth/unauthorized-domain') {
        setMessage('Firebase blokuje logowanie z aplikacji Windows. Właściciel projektu musi dodać localhost w Authentication → Settings → Authorized domains. Możesz też wrócić do Panelu ADD i zalogować się e-mailem firmowym.');
      } else {
        setMessage(error instanceof Error ? error.message : 'Logowanie nie powiodło się. Spróbuj ponownie.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto mt-24 max-w-md rounded-xl bg-white p-8 shadow">
      <h1 className="mb-4 text-2xl font-semibold">Panel ADD</h1>
      {id && code ? (
        <>
          {!done && <button className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy} onClick={() => void completeSignIn()}>
            {gmail ? 'Połącz konto Gmail' : 'Zaloguj się przez Google'}
          </button>}
          <p role="status" className="mt-4">{message}</p>
        </>
      ) : <p>Rozpocznij logowanie w oknie Panelu ADD.</p>}
    </main>
  );
}
