import {
  buildUnifiedAddEmailHtml,
  prepareEmailHtmlWithInlineLogo,
} from '../utils/emailTemplate';

// Client-side Google Workspace Gmail API sender (strictly in-memory OAuth token cache).
// Never persists OAuth access tokens in localStorage or sessionStorage.

interface GmailSessionState {
  accessToken: string | null;
  senderEmail: string | null;
}

let sessionState: GmailSessionState = {
  accessToken: null,
  senderEmail: null,
};

const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((fn) => fn());
}

export function setGmailSession(accessToken: string, senderEmail: string): void {
  sessionState = {
    accessToken: accessToken || null,
    senderEmail: senderEmail || null,
  };
  emitChange();
}

export function clearGmailSession(): void {
  if (!sessionState.accessToken && !sessionState.senderEmail) return;
  sessionState = { accessToken: null, senderEmail: null };
  emitChange();
}

export function getGmailAccessToken(): string | null {
  return sessionState.accessToken;
}

export function getGmailSenderEmail(): string | null {
  return sessionState.senderEmail;
}

export function subscribeGmailSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ============================================================================
// RFC-2822 / Base64URL UTF-8 MIME Encoding
// ============================================================================

function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function wrapBase64(base64: string): string {
  return base64.replace(/(.{1,76})/g, '$1\r\n').trimEnd();
}

function utf8ToBase64Url(input: string): string {
  return utf8ToBase64(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeMimeHeaderUtf8(value: string): string {
  // Always encode UTF-8 subjects safely for Polish diacritics
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

export interface AdminReminderEmailTemplateParams {
  moduleLabel: string;
  urgencyLabel: string;
  isUrgent?: boolean;
  headline: string;
  message: string;
  details: { label: string; value: string; accent?: boolean }[];
  actionLink?: { label: string; url: string };
}

export function buildAdminReminderEmailHtml(params: AdminReminderEmailTemplateParams): string {
  return buildUnifiedAddEmailHtml({
    documentTitle: `ADD Panel — ${params.moduleLabel}`,
    moduleLabel: params.moduleLabel,
    headerMeta: `${params.moduleLabel} · Przypomnienie`,
    urgencyLabel: params.urgencyLabel,
    isUrgent: params.isUrgent,
    headline: params.headline,
    message: params.message,
    details: params.details,
    actionLink: params.actionLink,
    footerNote:
      'Wiadomość wysłana z systemu firmowego ADD Panel za pośrednictwem podłączonego konta Google (Gmail).',
  });
}

export function buildGmailMimeMessage(params: {
  to: string;
  cc?: string;
  subject: string;
  html: string;
  boundary?: string;
}): string {
  const toClean = params.to.trim();
  const headers: string[] = [`To: ${toClean}`];
  if (params.cc && params.cc.trim().includes('@')) {
    headers.push(`Cc: ${params.cc.trim()}`);
  }
  headers.push(
    `Subject: ${encodeMimeHeaderUtf8(params.subject.trim().slice(0, 200))}`,
    'MIME-Version: 1.0'
  );

  const prepared = prepareEmailHtmlWithInlineLogo(params.html);
  const htmlBase64 = wrapBase64(utf8ToBase64(prepared.html));

  if (!prepared.logoBase64) {
    headers.push('Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64');
    return `${headers.join('\r\n')}\r\n\r\n${htmlBase64}`;
  }

  const boundary = params.boundary || `add-panel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  headers.push(`Content-Type: multipart/related; boundary="${boundary}"`);

  const logoBase64Wrapped = wrapBase64(prepared.logoBase64);
  return [
    headers.join('\r\n'),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    htmlBase64,
    `--${boundary}`,
    'Content-Type: image/png; name="add-logo.png"',
    'Content-Disposition: inline; filename="add-logo.png"',
    'Content-Transfer-Encoding: base64',
    `Content-ID: <${prepared.cid}>`,
    '',
    logoBase64Wrapped,
    `--${boundary}--`,
  ].join('\r\n');
}

export interface SendGmailResult {
  messageId: string;
  senderEmail: string;
}

export async function sendEmailViaGmail(params: {
  to: string;
  cc?: string;
  subject: string;
  html: string;
}): Promise<SendGmailResult> {
  const accessToken = getGmailAccessToken();
  const senderEmail = getGmailSenderEmail() || '';

  if (!accessToken) {
    throw new Error(
      'Brak aktywnego połączenia z firmowym kontem Google (Gmail). Połącz konto Google, aby wysłać przypomnienie.'
    );
  }

  const toClean = params.to.trim();
  if (!toClean || !toClean.includes('@')) {
    throw new Error('Podaj poprawny adres e-mail odbiorcy.');
  }

  const rawMime = buildGmailMimeMessage({
    to: toClean,
    cc: params.cc,
    subject: params.subject,
    html: params.html,
  });
  const rawEncoded = utf8ToBase64Url(rawMime);

  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: rawEncoded }),
  });

  if (response.status === 401 || response.status === 403) {
    clearGmailSession();
    throw new Error(
      'Sesja konta Google (Gmail) wygasła lub brak uprawnienia do wysyłki. Połącz ponownie firmowe konto Google.'
    );
  }

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const msg =
      (errBody as { error?: { message?: string } })?.error?.message ||
      `Błąd wysyłki Gmail (HTTP ${response.status}).`;
    throw new Error(msg);
  }

  const data = (await response.json()) as { id?: string };
  return {
    messageId: data.id || 'gmail-sent',
    senderEmail: senderEmail || 'Gmail',
  };
}
