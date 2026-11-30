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

function utf8ToBase64Url(input: string): string {
  return utf8ToBase64(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeMimeHeaderUtf8(value: string): string {
  // Always encode UTF-8 subjects safely for Polish diacritics
  return `=?UTF-8?B?${utf8ToBase64(value)}?=`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AdminReminderEmailTemplateParams {
  moduleLabel: string;
  urgencyLabel: string;
  headline: string;
  message: string;
  details: { label: string; value: string; accent?: boolean }[];
  actionLink?: { label: string; url: string };
}

export function buildAdminReminderEmailHtml(params: AdminReminderEmailTemplateParams): string {
  const rowsHtml = params.details
    .map(
      (row) => `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:#6B7280;font-size:13px;">${escapeHtml(row.label)}</td>
          <td style="padding:10px 0;border-bottom:1px solid #E5E7EB;color:${row.accent ? '#E22322' : '#1D1E20'};font-size:13px;font-weight:${row.accent ? '700' : '600'};text-align:right;font-family:monospace;">${escapeHtml(row.value)}</td>
        </tr>`
    )
    .join('');

  const linkHtml =
    params.actionLink && /^https?:\/\/[^\s]+$/i.test(params.actionLink.url)
      ? `<div style="margin:0 0 20px 0;">
          <a href="${escapeHtml(params.actionLink.url)}" style="display:inline-block;padding:10px 16px;background:#E22322;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:600;border-radius:6px;">
            ${escapeHtml(params.actionLink.label)}
          </a>
        </div>`
      : '';

  return `<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>ADD Panel — ${escapeHtml(params.moduleLabel)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#F6F6F7;font-family:'DM Sans',Arial,sans-serif;color:#1D1E20;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#222326;padding:20px 28px;border-bottom:3px solid #E22322;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.02em;">
              <span style="color:#E22322;">add</span> Panel
            </td>
            <td style="color:#D1D5DB;font-size:12px;text-align:right;">
              ${escapeHtml(params.moduleLabel)} · Przypomnienie
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <p style="margin:0 0 8px 0;font-size:12px;font-weight:600;color:#E22322;letter-spacing:0.04em;text-transform:uppercase;">
          ${escapeHtml(params.urgencyLabel)}
        </p>
        <h1 style="margin:0 0 16px 0;font-size:20px;line-height:1.3;color:#1D1E20;">
          ${escapeHtml(params.headline)}
        </h1>
        <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#374151;white-space:pre-line;">
          ${escapeHtml(params.message)}
        </p>
        ${linkHtml}
        ${
          rowsHtml
            ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E5E7EB;margin-bottom:24px;">${rowsHtml}</table>`
            : ''
        }
        <p style="margin:0;font-size:12px;color:#6B7280;line-height:1.5;">
          Wiadomość wysłana z systemu firmowego ADD Panel za pośrednictwem podłączonego konta Google (Gmail).
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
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

  const headers: string[] = [
    `To: ${toClean}`,
  ];
  if (params.cc && params.cc.trim().includes('@')) {
    headers.push(`Cc: ${params.cc.trim()}`);
  }
  headers.push(
    `Subject: ${encodeMimeHeaderUtf8(params.subject.trim().slice(0, 200))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64'
  );

  const htmlBase64 = utf8ToBase64(params.html);
  const rawMime = `${headers.join('\r\n')}\r\n\r\n${htmlBase64}`;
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
