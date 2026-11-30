import { auth } from '../firebase';

/**
 * Performs an authenticated fetch to ADD Panel backend routes (`/api/*`),
 * attaching the current user's verified Firebase ID token as a Bearer header.
 */
export async function authorizedFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Wymagane aktywne logowanie w ADD Panel.');
  }

  const idToken = await currentUser.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${idToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, {
    ...init,
    headers,
  });
}
