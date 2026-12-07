export type HelpTicketType = 'issue' | 'feature';
export type HelpTicketModule = 'flota' | 'hikvision' | 'umowy' | 'support' | 'faktury' | 'paczki' | 'ogolne' | 'inne';
export type HelpTicketPriority = 'niski' | 'średni' | 'wysoki' | 'krytyczny';
export type HelpTicketStatus = 'nowe' | 'w_toku' | 'oczekuje' | 'rozwiązane' | 'zamknięte';
export type FeatureIdeaStatus = 'nowe' | 'analiza' | 'zaakceptowane' | 'odrzucone' | 'w_realizacji' | 'zakończone';

export interface HelpTicketItem {
  id: string;
  ownerUid: string;
  userEmail: string;
  userName: string;
  type: HelpTicketType;
  module: HelpTicketModule;
  title: string;
  description: string;
  businessJustification?: string;
  priority: HelpTicketPriority;
  status: HelpTicketStatus | FeatureIdeaStatus;
  adminResponse?: string;
  inBacklog?: boolean;
  attachmentDataUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChangelogItem {
  version: string;
  date: string;
  title: string;
  description: string;
  highlights: string[];
}

export const OFFICIAL_APP_DESCRIPTION = `ADD Panel to wewnętrzna, modułowa platforma biznesowa opracowana na potrzeby firmy ADD, wspierająca organizację pracy, zarządzanie informacjami oraz kontrolę procesów handlowych, technicznych, serwisowych i administracyjnych.

System stanowi uzupełnienie oprogramowania ERP Subiekt, koncentrując się na obszarach działalności wymagających indywidualnych narzędzi, dodatkowej kontroli oraz sprawnego przepływu informacji pomiędzy pracownikami i działami.

Platforma integruje w jednym środowisku zarządzanie klientami, ofertami, umowami serwisowymi, gwarancjami, przeglądami technicznymi, wsparciem technicznym, flotą pojazdów, zamówieniami oraz zobowiązaniami cyklicznymi.

Modułowa architektura umożliwia stopniową rozbudowę systemu wraz z rozwojem przedsiębiorstwa. Indywidualne uprawnienia użytkowników pozwalają dostosować zakres dostępnych informacji i funkcji do stanowiska oraz odpowiedzialności pracownika.

Głównym celem ADD Panel jest zwiększenie efektywności operacyjnej, ograniczenie pracy ręcznej, poprawa komunikacji wewnętrznej oraz zapewnienie większej kontroli nad codziennym funkcjonowaniem przedsiębiorstwa.`;

export const INITIAL_CHANGELOG: ChangelogItem[] = [
  {
    version: 'v2.4.0',
    date: '2026-12-04',
    title: 'ETAP 6A — Centrum pomocy i rozwoju ADD Panel',
    description: 'Wprowadzenie kompleksowego Centrum Pomocy, zgłaszania problemów, propozycji funkcji, historii zmian oraz panelu administratora z bankiem rozwoju.',
    highlights: [
      'Sekcja „Pomoc i informacje” w menu bocznym dla wszystkich autoryzowanych użytkowników',
      'Moduł zgłaszania problemów i awarii z priorytetami oraz załącznikami',
      'Formularz propozycji nowych funkcji z uzasadnieniem biznesowym',
      'Panel administratora ze wspólnym rejestrem i bankiem rozwoju (backlogiem)',
      'Oficjalny opis aplikacji oraz szczegółowa historia wersji i zmian'
    ]
  },
  {
    version: 'v2.3.0',
    date: '2026-12-03',
    title: 'ETAP 6 — Automatyzacja procesów ADD Panel',
    description: 'Rozbudowa harmonogramu przypomnień e-mail i push, eskalacji zaległości oraz dziennych podsumowań.',
    highlights: [
      'Automatyczne przypomnienia dla floty, przeglądów, umów, gwarancji i faktur',
      'Konfigurowalne reguły eskalacji do osób odpowiedzialnych i menedżerów',
      'Zakładka „Automatyzacje” w Ustawieniach z historią wykonania i deduplikacją'
    ]
  },
  {
    version: 'v2.2.0',
    date: '2026-12-02',
    title: 'ETAP 5 — Kontrola niezafakturowanych usług',
    description: 'Moduł do śledzenia i rozliczania usług z automatycznym wykrywaniem przeterminowanych pozycji.',
    highlights: [
      'Pola numeru ZK, klienta, opisu, odpowiedzialnego i prognozowanego terminu',
      'Statusy otwarte, do faktury, zamknięte, po terminie',
      'Generator wiadomości e-mail do skopiowania i wysyłka przez Gmail'
    ]
  }
];

const STORAGE_KEY_TICKETS = 'add_panel_help_tickets_v1';

export function getStoredHelpTickets(): HelpTicketItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TICKETS);
    if (!raw) {
      const defaults: HelpTicketItem[] = [
        {
          id: 'ticket-1',
          ownerUid: 'admin-uid',
          userEmail: 'add.bohema@gmail.com',
          userName: 'Administrator ADD',
          type: 'issue',
          module: 'flota',
          title: 'Problem z terminem przeglądu pojazdu WA 89234',
          description: 'Data przeglądu technicznego wymaga weryfikacji po aktualizacji dowodu rejestracyjnego.',
          priority: 'średni',
          status: 'w_toku',
          adminResponse: 'Zweryfikowano z działem flotowym, termin zaktualizowany w systemie.',
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-03T12:00:00.000Z'
        },
        {
          id: 'ticket-2',
          ownerUid: 'admin-uid',
          userEmail: 'add.bohema@gmail.com',
          userName: 'Administrator ADD',
          type: 'feature',
          module: 'faktury',
          title: 'Automatyczne powiadomienie SMS o zbliżającej się fakturze',
          description: 'Dodanie integracji z bramką SMS dla klientów z umowami cyklicznymi.',
          businessJustification: 'Skrócenie czasu opóźnień płatności o min. 15% według analizy działu finansowego.',
          priority: 'wysoki',
          status: 'zaakceptowane',
          adminResponse: 'Zaakceptowano do realizacji w kolejnym kwartale.',
          inBacklog: true,
          createdAt: '2026-12-02T14:30:00.000Z',
          updatedAt: '2026-12-03T09:00:00.000Z'
        }
      ];
      localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(defaults));
      return defaults;
    }
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveStoredHelpTickets(tickets: HelpTicketItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(tickets));
  } catch (err) {
    console.error('Failed to save help tickets:', err);
  }
}
