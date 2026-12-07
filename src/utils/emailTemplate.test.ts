import { describe, expect, it } from 'vitest';
import {
  ADD_EMAIL_LOGO_CID,
  ADD_EMAIL_LOGO_DATA_URI,
  buildUnifiedAddEmailHtml,
  isUrgentEmailLabel,
  prepareEmailHtmlWithInlineLogo,
} from './emailTemplate';
import { buildAdminReminderEmailHtml, buildGmailMimeMessage } from '../services/gmailService';

function extractContentSection(html: string): string {
  const match = html.match(/<td class="add-content-td"[\s\S]*?<td class="add-footer-td/);
  return match ? match[0] : '';
}

describe('ADD Corporate Minimal unified email template', () => {
  it('enforces shared header, logo aspect ratio, max-width 640px, and zero monospace across templates', () => {
    const urgentHtml = buildAdminReminderEmailHtml({
      moduleLabel: 'Flota',
      urgencyLabel: 'PILNE — PRZEKROCZONY TERMIN',
      isUrgent: true,
      headline: 'Badanie techniczne — WA 12345',
      message: 'Ważność badania technicznego wygasła 14.05.2026.',
      details: [
        { label: 'Pojazd', value: 'Skoda Octavia (WA 12345)' },
        { label: 'Kierowca', value: 'Jan Kowalski' },
        { label: 'Termin', value: '14.05.2026', accent: true },
      ],
    });

    expect(urgentHtml).toContain('max-width:640px');
    expect(urgentHtml).toContain('width="640"');
    expect(urgentHtml).toContain('background-color:#FFFFFF;padding:16px 24px;border-bottom:2px solid #E22322;');
    expect(urgentHtml).toContain(`src="${ADD_EMAIL_LOGO_DATA_URI}"`);
    expect(urgentHtml).toContain('width="90" height="36"');
    expect(urgentHtml).toContain("'DM Sans', Arial, Helvetica, sans-serif");
    expect(urgentHtml).toContain('color-scheme" content="light dark"');
    expect(urgentHtml).toContain('@media (prefers-color-scheme: dark)');

    expect(urgentHtml.toLowerCase()).not.toContain('monospace');
    expect(urgentHtml.toLowerCase()).not.toContain('<svg');
    expect(urgentHtml).not.toContain('>add<');
  });

  it('uses red #E22322 strictly for urgent events and never for non-urgent body/tables/buttons', () => {
    const urgentHtml = buildAdminReminderEmailHtml({
      moduleLabel: 'Flota',
      urgencyLabel: 'PILNE — PRZEKROCZONY TERMIN',
      isUrgent: true,
      headline: 'Wymiana oleju — WA 55555',
      message: 'Przekroczono termin wymiany oleju.',
      details: [{ label: 'Termin', value: '10.05.2026', accent: true }],
      actionLink: { label: 'Otwórz panel', url: 'https://panel.add-firma.pl' },
    });
    const urgentContent = extractContentSection(urgentHtml);
    expect(urgentContent).toContain('color:#E22322');
    expect(urgentContent).toContain('background-color:#E22322');

    const nonUrgentOfferHtml = buildAdminReminderEmailHtml({
      moduleLabel: 'Oferty handlowe',
      urgencyLabel: 'OFERTA 2026/05/01',
      isUrgent: false,
      headline: 'Klient Testowy — Obiekt Warszawa',
      message: 'Przesyłamy podsumowanie oferty handlowej.',
      details: [
        { label: 'Numer referencyjny', value: '2026/05/01' },
        { label: 'Wartość netto (Sekcja A)', value: '18 400,00 PLN', accent: true },
      ],
      actionLink: { label: 'Podgląd statusu', url: 'https://panel.add-firma.pl/track/abc' },
    });
    const offerContent = extractContentSection(nonUrgentOfferHtml);
    expect(offerContent).not.toContain('#E22322');
    expect(offerContent).toContain('background-color:#333333');

    const warningHtml = buildAdminReminderEmailHtml({
      moduleLabel: 'Przeglądy serwisowe',
      urgencyLabel: 'ZBLIŻAJĄCY SIĘ PRZEGLĄD',
      isUrgent: false,
      headline: 'Przegląd serwisowy — Biurowiec Alfa',
      message: 'Zbliża się termin przeglądu SSP.',
      details: [{ label: 'Termin przeglądu', value: '28.05.2026', accent: true }],
    });
    const warningContent = extractContentSection(warningHtml);
    expect(warningContent).not.toContain('#E22322');
    expect(warningContent).toContain('#92400E');
  });

  it('classifies urgent vs non-urgent labels accurately and renders digest table cleanly', () => {
    expect(isUrgentEmailLabel('PILNE — PRZEKROCZONY TERMIN')).toBe(true);
    expect(isUrgentEmailLabel('Zaległe')).toBe(true);
    expect(isUrgentEmailLabel('ZBLIŻAJĄCY SIĘ TERMIN')).toBe(false);
    expect(isUrgentEmailLabel('OFERTA 2026/01')).toBe(false);

    const digestNoUrgent = buildUnifiedAddEmailHtml({
      moduleLabel: 'Raport terminów',
      headerMeta: 'Raport terminów · 20.05.2026',
      isUrgent: false,
      headline: 'Podsumowanie terminów',
      digestSummaryHtml: 'Wykryto 1 zbliżający się termin.',
      digestItems: [
        {
          moduleLabel: 'Flota',
          title: 'Toyota Corolla (WA 98765)',
          subtitle: 'Polisa OC/AC',
          dueDate: '2026-06-05',
          urgencyLabel: 'Za 16 dni',
          severity: 'warning',
        },
      ],
      appUrl: 'https://panel.add-firma.pl',
    });

    const digestContent = extractContentSection(digestNoUrgent);
    expect(digestContent).not.toContain('#E22322');
    expect(digestContent).toContain('Toyota Corolla (WA 98765)');
    expect(digestContent).toContain('#92400E');
  });

  it('converts embedded data URI logo to inline CID and emits valid multipart/related Gmail MIME', () => {
    const previewHtml = buildAdminReminderEmailHtml({
      moduleLabel: 'Wsparcie techniczne',
      urgencyLabel: 'ZAPLANOWANY CALL SUPPORT',
      isUrgent: false,
      headline: 'Support: Klient A',
      message: 'Spotkanie techniczne o 10:00.',
      details: [{ label: 'Klient', value: 'Klient A' }],
    });

    const prepared = prepareEmailHtmlWithInlineLogo(previewHtml);
    expect(prepared.logoBase64).toBeTruthy();
    expect(prepared.html).toContain(`cid:${ADD_EMAIL_LOGO_CID}`);
    expect(prepared.html).not.toContain('data:image/png;base64,');

    const mime = buildGmailMimeMessage({
      to: 'odbiorca@add-firma.pl',
      subject: 'Test podglądu ADD',
      html: previewHtml,
      boundary: 'test-boundary-add',
    });

    expect(mime).toContain('Content-Type: multipart/related; boundary="test-boundary-add"');
    expect(mime).toContain('Content-Type: text/html; charset="UTF-8"');
    expect(mime).toContain(`Content-ID: <${ADD_EMAIL_LOGO_CID}>`);
    expect(mime).toContain('Content-Disposition: inline; filename="add-logo.png"');

    // Decode HTML MIME part and confirm it points to cid:add-logo@addpanel
    const htmlPartMatch = mime.match(
      /Content-Type: text\/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--test-boundary-add/
    );
    expect(htmlPartMatch).toBeTruthy();
    const decodedHtml = Buffer.from(htmlPartMatch![1].replace(/\r?\n/g, ''), 'base64').toString('utf8');
    expect(decodedHtml).toContain(`src="cid:${ADD_EMAIL_LOGO_CID}"`);
  });
});
