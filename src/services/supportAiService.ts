import type { ParsedSupportEmailResult } from '../types/admin';
import { getTodayIso } from '../utils/adminUtils';
import { authorizedFetch } from './apiClient';

export async function parseSupportEmailWithAi(
  emailText: string,
  clients: string[]
): Promise<ParsedSupportEmailResult> {
  const response = await authorizedFetch('/api/support/parse-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      emailText,
      clients,
      todayIso: getTodayIso(),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: ParsedSupportEmailResult;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.result) {
    throw new Error(
      payload.error || 'Nie udało się przeanalizować treści wiadomości e-mail.'
    );
  }

  return payload.result;
}
