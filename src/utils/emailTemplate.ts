import { ADD_EMAIL_LOGO_PNG_BASE64 } from './emailLogoBase64.ts';

export const ADD_EMAIL_LOGO_CID = 'add-logo@addpanel';
export const ADD_EMAIL_LOGO_DATA_URI = `data:image/png;base64,${ADD_EMAIL_LOGO_PNG_BASE64}`;

export const ADD_CORPORATE_FONT_STACK = "'DM Sans', Arial, Helvetica, sans-serif";

export interface EmailDetailRow {
  label: string;
  value: string;
  accent?: boolean;
}

export interface EmailActionLink {
  label: string;
  url: string;
}

export interface EmailDigestRow {
  moduleLabel: string;
  title: string;
  subtitle?: string;
  dueDate: string;
  urgencyLabel: string;
  severity: 'overdue' | 'today' | 'warning';
}

export interface UnifiedEmailTemplateParams {
  documentTitle?: string;
  moduleLabel: string;
  headerMeta?: string;
  urgencyLabel?: string;
  isUrgent?: boolean;
  headline: string;
  message?: string;
  details?: EmailDetailRow[];
  actionLink?: EmailActionLink;
  digestItems?: EmailDigestRow[];
  digestSummaryHtml?: string;
  emptyDigestText?: string;
  appUrl?: string;
  footerNote?: string;
}

export function escapeEmailHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isUrgentEmailLabel(label?: string): boolean {
  const normalized = String(label || '').trim().toUpperCase();
  if (!normalized) return false;
  return /PILN|PRZEKROCZ|ZALEG|PO TERMINIE|DZI[ŚS]|OVERDUE|TODAY|KRYTYCZN/.test(normalized);
}

function isWarningEmailLabel(label?: string): boolean {
  const normalized = String(label || '').trim().toUpperCase();
  if (!normalized) return false;
  return /ZBLI[ŻZ]A|PR[ÓO]G|UWAGA|WARNING/.test(normalized);
}

function isSafeHttpLink(url?: string): boolean {
  return Boolean(url && /^https?:\/\/[^\s]+$/i.test(url.trim()));
}

export function prepareEmailHtmlWithInlineLogo(html: string): {
  html: string;
  logoBase64?: string;
  cid: string;
} {
  if (!html.includes(ADD_EMAIL_LOGO_DATA_URI)) {
    return { html, cid: ADD_EMAIL_LOGO_CID };
  }
  return {
    html: html.split(ADD_EMAIL_LOGO_DATA_URI).join(`cid:${ADD_EMAIL_LOGO_CID}`),
    logoBase64: ADD_EMAIL_LOGO_PNG_BASE64,
    cid: ADD_EMAIL_LOGO_CID,
  };
}

export function buildUnifiedAddEmailHtml(params: UnifiedEmailTemplateParams): string {
  const urgent =
    typeof params.isUrgent === 'boolean' ? params.isUrgent : isUrgentEmailLabel(params.urgencyLabel);
  const warning = !urgent && isWarningEmailLabel(params.urgencyLabel);

  const kickerColor = urgent ? '#E22322' : warning ? '#92400E' : '#4B5563';
  const kickerClass = urgent ? 'add-urgent-text' : warning ? 'add-warning-text' : 'add-muted-text';

  const headerMetaText = params.headerMeta
    ? params.headerMeta
    : params.moduleLabel;

  const docTitle = params.documentTitle || `ADD Panel — ${params.moduleLabel}`;

  const urgencyHtml = params.urgencyLabel
    ? `<p class="${kickerClass}" style="margin:0 0 6px 0;font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.3;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${kickerColor};">${escapeEmailHtml(params.urgencyLabel)}</p>`
    : '';

  const messageHtml = params.message
    ? `<p class="add-body-text" style="margin:0 0 16px 0;font-family:${ADD_CORPORATE_FONT_STACK};font-size:14px;line-height:1.55;color:#333333;white-space:pre-line;">${escapeEmailHtml(params.message)}</p>`
    : '';

  const digestSummaryBlock = params.digestSummaryHtml
    ? `<p class="add-body-text" style="margin:0 0 16px 0;font-family:${ADD_CORPORATE_FONT_STACK};font-size:13px;line-height:1.5;color:#333333;">${params.digestSummaryHtml}</p>`
    : '';

  const actionButtonBg = urgent ? '#E22322' : '#333333';
  const actionHtml =
    params.actionLink && isSafeHttpLink(params.actionLink.url)
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px 0;">
          <tr>
            <td align="left" bgcolor="${actionButtonBg}" style="background-color:${actionButtonBg};border-radius:4px;">
              <a href="${escapeEmailHtml(params.actionLink.url.trim())}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:9px 16px;font-family:${ADD_CORPORATE_FONT_STACK};font-size:13px;line-height:1.3;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:4px;">
                ${escapeEmailHtml(params.actionLink.label)}
              </a>
            </td>
          </tr>
        </table>`
      : '';

  const validDetails = (params.details || []).filter((row) => row && row.label && row.value);
  const detailsTableHtml =
    validDetails.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="add-data-table" style="width:100%;border-collapse:collapse;border-top:1px solid #E5E7EB;margin:0 0 18px 0;">
          ${validDetails
            .map((row) => {
              const valueColor = row.accent && urgent ? '#E22322' : '#1F2124';
              const valueClass = row.accent && urgent ? 'add-urgent-text' : 'add-strong-text';
              const valueWeight = row.accent ? '700' : '600';
              return `<tr>
                <td class="add-muted-text add-border" style="padding:8px 8px 8px 0;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.4;color:#525866;vertical-align:top;width:40%;">
                  ${escapeEmailHtml(row.label)}
                </td>
                <td class="${valueClass} add-border" align="right" style="padding:8px 0 8px 8px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:13px;line-height:1.4;font-weight:${valueWeight};color:${valueColor};text-align:right;font-variant-numeric:tabular-nums;vertical-align:top;">
                  ${escapeEmailHtml(row.value)}
                </td>
              </tr>`;
            })
            .join('')}
        </table>`
      : '';

  let digestBlockHtml = '';
  if (Array.isArray(params.digestItems)) {
    if (params.digestItems.length === 0) {
      digestBlockHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:0 0 18px 0;">
        <tr>
          <td class="add-surface add-body-text add-border" style="padding:14px 16px;background-color:#F8F9FA;border:1px solid #E5E7EB;border-radius:4px;font-family:${ADD_CORPORATE_FONT_STACK};font-size:13px;line-height:1.5;color:#333333;">
            ${escapeEmailHtml(
              params.emptyDigestText ||
                'Brak zaległych i zbliżających się terminów w monitorowanych modułach.'
            )}
          </td>
        </tr>
      </table>`;
    } else {
      const sortedRows = [
        ...params.digestItems.filter((i) => i.severity === 'overdue' || i.severity === 'today'),
        ...params.digestItems.filter((i) => i.severity === 'warning'),
      ];
      const rowsHtml = sortedRows
        .map((item) => {
          const isRowUrgent = item.severity === 'overdue' || item.severity === 'today';
          const dateColor = isRowUrgent ? '#E22322' : '#92400E';
          const dateClass = isRowUrgent ? 'add-urgent-text' : 'add-warning-text';
          return `<tr>
            <td class="add-body-text add-border" style="padding:9px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.35;font-weight:600;color:#333333;white-space:nowrap;vertical-align:top;">
              ${escapeEmailHtml(item.moduleLabel)}
            </td>
            <td class="add-strong-text add-border" style="padding:9px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:13px;line-height:1.35;color:#1F2124;vertical-align:top;">
              <div style="font-weight:600;">${escapeEmailHtml(item.title)}</div>
              ${
                item.subtitle
                  ? `<div class="add-muted-text" style="font-size:12px;line-height:1.35;color:#525866;margin-top:2px;">${escapeEmailHtml(item.subtitle)}</div>`
                  : ''
              }
            </td>
            <td class="${dateClass} add-border" align="right" style="padding:9px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.35;font-weight:700;color:${dateColor};text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:top;">
              <div>${escapeEmailHtml(item.dueDate)}</div>
              <div style="font-weight:500;font-size:11px;margin-top:1px;">${escapeEmailHtml(item.urgencyLabel)}</div>
            </td>
          </tr>`;
        })
        .join('');

      digestBlockHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="add-digest-table add-border" style="width:100%;border-collapse:collapse;border:1px solid #E5E7EB;margin:0 0 18px 0;">
        <thead>
          <tr class="add-surface" style="background-color:#F8F9FA;">
            <th align="left" class="add-muted-text add-border" style="padding:8px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:11px;line-height:1.3;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#525866;text-align:left;">Moduł</th>
            <th align="left" class="add-muted-text add-border" style="padding:8px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:11px;line-height:1.3;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#525866;text-align:left;">Zadanie / Obiekt</th>
            <th align="right" class="add-muted-text add-border" style="padding:8px 10px;border-bottom:1px solid #E5E7EB;font-family:${ADD_CORPORATE_FONT_STACK};font-size:11px;line-height:1.3;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;color:#525866;text-align:right;">Termin</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>`;
    }
  }

  const footerNoteText =
    params.footerNote ||
    'Wiadomość wygenerowana przez system firmowy ADD Panel.';
  const footerAppLink =
    params.appUrl && isSafeHttpLink(params.appUrl)
      ? ` <a href="${escapeEmailHtml(params.appUrl.trim())}" target="_blank" rel="noopener noreferrer" class="add-link" style="color:#333333;font-weight:600;text-decoration:underline;">Otwórz ADD Panel</a>`
      : '';

  return `<!doctype html>
<html lang="pl" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${escapeEmailHtml(docTitle)}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    body, table, td, a {
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    table, td {
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    img {
      -ms-interpolation-mode: bicubic;
      border: 0;
      outline: none;
      text-decoration: none;
    }
    @media only screen and (max-width: 620px) {
      .add-outer-td {
        padding: 8px !important;
      }
      .add-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .add-header-td {
        padding: 14px 16px !important;
      }
      .add-content-td {
        padding: 18px 16px !important;
      }
      .add-footer-td {
        padding: 12px 16px !important;
      }
      .add-header-meta {
        font-size: 11px !important;
      }
      .add-h1 {
        font-size: 18px !important;
      }
    }
    @media (prefers-color-scheme: dark) {
      body, .add-outer-bg {
        background-color: #141517 !important;
        color: #E5E7EB !important;
      }
      .add-card {
        background-color: #1F2124 !important;
        border-color: #32353B !important;
      }
      .add-header-td {
        background-color: #1F2124 !important;
      }
      .add-logo-box {
        background-color: #FFFFFF !important;
      }
      .add-surface, .add-footer-td {
        background-color: #26292E !important;
        border-color: #32353B !important;
      }
      .add-border {
        border-color: #32353B !important;
      }
      .add-h1, .add-strong-text {
        color: #F3F4F6 !important;
      }
      .add-body-text {
        color: #D1D5DB !important;
      }
      .add-muted-text, .add-header-meta, .add-link {
        color: #9CA3AF !important;
      }
      .add-urgent-text {
        color: #FF5A59 !important;
      }
      .add-warning-text {
        color: #FBBF24 !important;
      }
    }
    [data-ogsc] .add-outer-bg { background-color: #141517 !important; }
    [data-ogsc] .add-card, [data-ogsc] .add-header-td { background-color: #1F2124 !important; border-color: #32353B !important; }
    [data-ogsc] .add-logo-box { background-color: #FFFFFF !important; }
    [data-ogsc] .add-h1, [data-ogsc] .add-strong-text { color: #F3F4F6 !important; }
    [data-ogsc] .add-body-text { color: #D1D5DB !important; }
    [data-ogsc] .add-muted-text, [data-ogsc] .add-header-meta { color: #9CA3AF !important; }
    [data-ogsc] .add-urgent-text { color: #FF5A59 !important; }
  </style>
</head>
<body class="add-outer-bg" style="margin:0;padding:0;background-color:#F6F6F7;font-family:${ADD_CORPORATE_FONT_STACK};color:#333333;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="add-outer-bg" style="width:100%;background-color:#F6F6F7;border-collapse:collapse;">
    <tr>
      <td align="center" class="add-outer-td" style="padding:18px 12px;">
        <!--[if (gte mso 9)|(IE)]>
        <table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="640">
          <tr>
            <td align="center" valign="top" width="640">
        <![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="add-container add-card" style="width:100%;max-width:640px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E5E7EB;border-radius:6px;border-collapse:separate;overflow:hidden;">
          <tr>
            <td class="add-header-td" style="background-color:#FFFFFF;padding:16px 24px;border-bottom:2px solid #E22322;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                <tr>
                  <td align="left" valign="middle" style="vertical-align:middle;">
                    <span class="add-logo-box" style="display:inline-block;background-color:#FFFFFF;border-radius:3px;padding:2px 4px;line-height:0;">
                      <img src="${ADD_EMAIL_LOGO_DATA_URI}" alt="ADD" width="90" height="36" border="0" style="display:block;width:90px;height:36px;max-width:90px;border:0;outline:none;text-decoration:none;background-color:#FFFFFF;" />
                    </span>
                  </td>
                  <td align="right" valign="middle" class="add-header-meta" style="font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.35;font-weight:600;color:#525866;text-align:right;vertical-align:middle;">
                    ${escapeEmailHtml(headerMetaText)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="add-content-td" style="padding:22px 24px 18px 24px;">
              ${urgencyHtml}
              <h1 class="add-h1" style="margin:0 0 12px 0;font-family:${ADD_CORPORATE_FONT_STACK};font-size:19px;line-height:1.3;font-weight:700;color:#1F2124;">
                ${escapeEmailHtml(params.headline)}
              </h1>
              ${digestSummaryBlock}
              ${messageHtml}
              ${actionHtml}
              ${detailsTableHtml}
              ${digestBlockHtml}
            </td>
          </tr>
          <tr>
            <td class="add-footer-td add-border" style="background-color:#F8F9FA;padding:12px 24px;border-top:1px solid #E5E7EB;">
              <p class="add-muted-text" style="margin:0;font-family:${ADD_CORPORATE_FONT_STACK};font-size:12px;line-height:1.45;color:#525866;">
                ${escapeEmailHtml(footerNoteText)}${footerAppLink}
              </p>
            </td>
          </tr>
        </table>
        <!--[if (gte mso 9)|(IE)]>
            </td>
          </tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}
