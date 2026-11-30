import type {
  BillingCycle,
  CompanyRecord,
  CompanyRecordFormData,
  RecurringInvoice,
  SupportLog,
} from '../types/admin';

export interface SeedCompanyDefinition extends CompanyRecordFormData {
  id: string;
}

/**
 * Complete, consistent B2B company directory seed (RODO-safe: no personal data).
 * Deterministic IDs link cleanly to sample Offers, Hikvision Orders, Service Inspections,
 * Support Logs, and Recurring Invoices.
 */
export const SAMPLE_B2B_COMPANY_DEFINITIONS: SeedCompanyDefinition[] = [
  {
    id: 'comp_mazowsze',
    companyName: 'Centrum Logistyczne Mazowsze',
    nip: '534-241-18-90',
    companyAddress: 'ul. Magazynowa 14, 05-800 Pruszków',
    functionalEmail: 'serwis@cl-mazowsze.pl',
    contractType: 'Umowa serwisowa SLA',
    slaNotes: 'Ryczałt serwisowy CCTV i KD, półroczne przeglądy w cenie umowy, pakiet 4 h/mies. supportu.',
    sites: [
      {
        id: 'site-mazowsze-1',
        name: 'Hala Logistyczna A+B (Pruszków)',
        address: 'ul. Magazynowa 14, Pruszków',
        systemScope: 'CCTV (64 kamery) + Kontrola Dostępu',
        notes: 'Brama wjazdowa od ul. Przemysłowej, odbiór przepustki na ochronie.',
      },
      {
        id: 'site-mazowsze-2',
        name: 'Biuro Spedycji i Serwerownia',
        address: 'ul. Magazynowa 14 bud. C, Pruszków',
        systemScope: 'Rejestratory NVR + Switch PoE + UPS',
        notes: 'Dostęp z pracownikiem działu IT obiektu.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_progresja',
    companyName: 'Biurowiec Progresja Sp. z o.o.',
    nip: '521-389-42-11',
    companyAddress: 'ul. Konstruktorska 12, 02-673 Warszawa',
    functionalEmail: 'faktury@progresja.pl',
    contractType: 'Umowa serwisowa SLA',
    slaNotes: 'Abonament wsparcia technicznego i monitoringu (pakiet 4 h/mies.). Faktura 1. dnia miesiąca.',
    sites: [
      {
        id: 'site-progresja-1',
        name: 'Biurowiec Progresja (Recepcja + Piętra 1–6)',
        address: 'ul. Konstruktorska 12, Warszawa',
        systemScope: 'Wideodomofony IP + Kontrola Dostępu + CCTV',
        notes: 'Prace głośne po godzinie 17:00.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_polmet',
    companyName: 'Zakład Produkcyjny PolMet',
    nip: '123-108-74-52',
    companyAddress: 'ul. Przemysłowa 7, 05-500 Piaseczno',
    functionalEmail: 'utrzymanie@polmet.pl',
    contractType: 'Umowa konserwacyjna',
    slaNotes: 'Konserwacja SSWiN i CCTV co 6 miesięcy z protokołem, pakiet wsparcia 6 h/mies.',
    sites: [
      {
        id: 'site-polmet-1',
        name: 'Zakład Główny i Obwód Zewnętrzny',
        address: 'ul. Przemysłowa 7, Piaseczno',
        systemScope: 'System alarmowy SSWiN + bariery podczerwieni + CCTV',
        notes: 'Test akumulatorów i transmisji do SMA przy każdym przeglądzie.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_zielony_zakatek',
    companyName: 'Osiedle Zielony Zakątek',
    nip: '522-304-19-88',
    companyAddress: 'ul. Kwiatowa 40, 02-972 Warszawa',
    functionalEmail: 'administracja@zielonyzakatek.pl',
    contractType: 'Obsługa wspólnoty (kwartalna)',
    slaNotes: 'Kwartalna obsługa systemu domofonowego, bram wjazdowych i monitoringu.',
    sites: [
      {
        id: 'site-zz-1',
        name: 'Osiedle Zielony Zakątek (Budynki A–D)',
        address: 'ul. Kwiatowa 40, Warszawa',
        systemScope: 'Wideodomofony + Automatyka bram + CCTV garaż',
        notes: 'Klucze do pomieszczeń teletechnicznych w administracji.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_rockwell',
    companyName: 'Rockwell Automation Sp. z o.o.',
    nip: '526-021-15-40',
    companyAddress: 'ul. Roździeńska 49, 40-382 Katowice',
    functionalEmail: 'facility@rockwell.example.com',
    contractType: 'Umowa serwisowa SLA',
    slaNotes: 'Stała umowa SLA CCTV i KD, priorytetowa reakcja na awarie, pakiet 4 h/mies.',
    sites: [
      {
        id: 'site-rockwell-1',
        name: 'Zakład produkcyjny — Hala A i B',
        address: 'ul. Roździeńska 49, Katowice',
        systemScope: 'CCTV IP Hikvision + Kontrola Dostępu',
        notes: 'Wymagana przepustka obiektowa w recepcji głównej.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_colgate',
    companyName: 'Colgate-Palmolive Manufacturing Sp. z o.o.',
    nip: '884-001-23-78',
    companyAddress: 'al. Jana Pawła II 2, 58-100 Świdnica',
    functionalEmail: 'utrzymanie.ruchu@colgate.example.com',
    contractType: 'Umowa serwisowa SLA',
    slaNotes: 'Wsparcie techniczne i rozbudowy systemów CCTV/KD, pakiet 8 h/mies.',
    sites: [
      {
        id: 'site-colgate-1',
        name: 'Hala magazynowa i biurowiec — Piętro 3',
        address: 'al. Jana Pawła II 2, Świdnica',
        systemScope: 'SSWiN + Kontrola Dostępu + CCTV',
        notes: 'Prace serwisowe zgłaszać z wyprzedzeniem 48 h.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_hotel_panorama',
    companyName: 'Hotel Panorama',
    nip: '525-261-88-14',
    companyAddress: 'al. Niepodległości 88, 02-626 Warszawa',
    functionalEmail: 'techniczny@hotel-panorama.pl',
    contractType: 'Zlecenia okresowe (płatne)',
    slaNotes: 'Przeglądy półroczne płatne oddzielnie na podstawie zlecenia.',
    sites: [
      {
        id: 'site-panorama-1',
        name: 'Obiekt hotelowy Panorama',
        address: 'al. Niepodległości 88, Warszawa',
        systemScope: 'SSWiN + CCTV + Rejestratory NVR',
        notes: 'Potwierdzać termin z działem technicznym hotelu.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_klinika_vita',
    companyName: 'Klinika Medyczna Vita',
    nip: '521-355-90-27',
    companyAddress: 'ul. Mokotowska 22, 00-561 Warszawa',
    functionalEmail: 'biuro@klinika-vita.pl',
    contractType: 'Zlecenia roczne (płatne)',
    slaNotes: 'Przegląd roczny CCTV i sieci PoE po godzinach przyjęć (po 18:00).',
    sites: [
      {
        id: 'site-vita-1',
        name: 'Przychodnia Główna (Mokotowska)',
        address: 'ul. Mokotowska 22, Warszawa',
        systemScope: 'CCTV IP + Sieć PoE',
        notes: 'Prace możliwe wyłącznie po godzinie 18:00.',
      },
    ],
    active: true,
  },
  {
    id: 'comp_sp3',
    companyName: 'Szkoła Podstawowa nr 3',
    nip: '113-224-55-10',
    companyAddress: 'ul. Szkolna 12, 03-735 Warszawa',
    functionalEmail: 'sekretariat@sp3-edu.example.pl',
    contractType: 'Projekt / oferta',
    slaNotes: 'Modernizacja systemu CCTV (budynek główny i boisko).',
    sites: [
      {
        id: 'site-sp3-1',
        name: 'Budynek główny i boisko',
        address: 'ul. Szkolna 12, Warszawa',
        systemScope: 'Telewizja dozorowa CCTV IP',
        notes: 'Dostęp poza godzinami lekcyjnymi lub w ferie.',
      },
    ],
    active: true,
  },
];

export function normalizeCompanyNameKey(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bsp\.?\s*z\s*o\.?\s*o\.?\b/g, '')
    .replace(/\bs\.?\s*a\.?\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Returns a YYYY-MM-DD date guaranteed to fall within the current calendar month.
 */
export function getSafeCurrentMonthDateIso(preferredDay: number, offsetFallback = 0): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
  const clampedDay = Math.max(
    1,
    Math.min(lastDayOfMonth, Math.round(preferredDay + offsetFallback))
  );
  const yyyy = String(year);
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function resolveCompanyIdByName(
  clientName: string,
  companies: CompanyRecord[]
): string | undefined {
  const target = normalizeCompanyNameKey(clientName);
  if (!target || target.length < 3) return undefined;

  for (const company of companies) {
    const compKey = normalizeCompanyNameKey(company.companyName);
    if (!compKey) continue;
    if (compKey === target) return company.id;
  }

  for (const company of companies) {
    const compKey = normalizeCompanyNameKey(company.companyName);
    if (!compKey) continue;
    const firstWordComp = compKey.split(' ')[0];
    const firstWordTarget = target.split(' ')[0];
    if (
      compKey.includes(target) ||
      target.includes(compKey) ||
      (firstWordTarget.length >= 5 && firstWordComp === firstWordTarget)
    ) {
      return company.id;
    }
  }

  return undefined;
}

/**
 * Resiliently matches a record (Offer, Hikvision Order, Inspection, Support Log, Invoice)
 * to a B2B company: exact `companyId` first, with safe normalized-name fallback for pre-migration records.
 */
export function matchRecordToCompany(
  record: { companyId?: string; clientName?: string; note?: string },
  company: CompanyRecord
): boolean {
  if (record.companyId) {
    return record.companyId === company.id;
  }
  const compKey = normalizeCompanyNameKey(company.companyName);
  if (!compKey) return false;

  const candidateRaw = record.clientName || record.note || '';
  const recKey = normalizeCompanyNameKey(candidateRaw);
  if (!recKey || recKey.length < 3) return false;

  if (recKey === compKey) return true;
  if (record.clientName && (compKey.includes(recKey) || recKey.includes(compKey))) {
    return true;
  }

  // For Hikvision orders where only `note` exists (e.g. "Rockwell — rozbudowa CCTV...")
  if (!record.clientName && record.note) {
    const compTokens = compKey.split(' ').filter((t) => t.length >= 5);
    if (compTokens.length > 0 && recKey.includes(compTokens[0])) {
      return true;
    }
  }

  return false;
}

export function billingCycleToMonthlyFactor(cycle: BillingCycle): number {
  switch (cycle) {
    case 'monthly':
      return 1;
    case 'quarterly':
      return 1 / 3;
    case 'semiannual':
      return 1 / 6;
    case 'annual':
      return 1 / 12;
  }
}

export type ContractProfitabilityStatus = 'ok' | 'warning' | 'exceeded' | 'no_limit';

export interface CompanyProfitabilityMetrics {
  companyId: string;
  companyName: string;
  monthKey: string;
  /** Normalized monthly net retainer revenue (MRR) from active recurring invoices */
  mrrNet: number;
  activeInvoicesCount: number;
  /** Sum of monthlySupportHoursLimit across active recurring invoices for this company */
  monthlyHoursLimit: number;
  /** Worked support hours in the target month (completed + planned or total logged) */
  workedHoursThisMonth: number;
  /** Completed support hours in the target month */
  completedHoursThisMonth: number;
  /** Percentage of monthly support hours limit used (null if no limit configured) */
  usagePercent: number | null;
  /** Effective hourly rate = MRR / workedHoursThisMonth (null if 0 hours or 0 MRR) */
  realHourlyRatePln: number | null;
  status: ContractProfitabilityStatus;
  statusLabel: string;
}

export function computeCompanyProfitability(
  company: CompanyRecord,
  recurringInvoices: RecurringInvoice[],
  supportLogs: SupportLog[],
  monthKey: string
): CompanyProfitabilityMetrics {
  const companyActiveInvoices = recurringInvoices.filter(
    (inv) => inv.status === 'active' && matchRecordToCompany(inv, company)
  );

  const mrrNet = Math.round(
    companyActiveInvoices.reduce(
      (sum, inv) => sum + (Number(inv.netAmountPln) || 0) * billingCycleToMonthlyFactor(inv.billingCycle),
      0
    )
  );

  const monthlyHoursLimit =
    Math.round(
      companyActiveInvoices.reduce(
        (sum, inv) => sum + Math.max(0, Number(inv.monthlySupportHoursLimit) || 0),
        0
      ) * 10
    ) / 10;

  const monthLogs = supportLogs.filter(
    (log) => log.date.startsWith(monthKey) && matchRecordToCompany(log, company)
  );

  const workedHoursThisMonth =
    Math.round(monthLogs.reduce((sum, log) => sum + (Number(log.hours) || 0), 0) * 10) / 10;

  const completedHoursThisMonth =
    Math.round(
      monthLogs
        .filter((log) => (log.status || 'completed') === 'completed')
        .reduce((sum, log) => sum + (Number(log.hours) || 0), 0) * 10
    ) / 10;

  const usagePercent =
    monthlyHoursLimit > 0 ? Math.round((workedHoursThisMonth / monthlyHoursLimit) * 100) : null;

  const realHourlyRatePln =
    mrrNet > 0 && workedHoursThisMonth > 0
      ? Math.round(mrrNet / workedHoursThisMonth)
      : null;

  let status: ContractProfitabilityStatus = 'no_limit';
  let statusLabel = 'Brak pakietu';
  if (usagePercent !== null) {
    if (usagePercent > 100) {
      status = 'exceeded';
      statusLabel = 'Przekroczony pakiet';
    } else if (usagePercent >= 80) {
      status = 'warning';
      statusLabel = 'Blisko limitu';
    } else {
      status = 'ok';
      statusLabel = 'W normie';
    }
  }

  return {
    companyId: company.id,
    companyName: company.companyName,
    monthKey,
    mrrNet,
    activeInvoicesCount: companyActiveInvoices.length,
    monthlyHoursLimit,
    workedHoursThisMonth,
    completedHoursThisMonth,
    usagePercent,
    realHourlyRatePln,
    status,
    statusLabel,
  };
}

export function computeAllCompaniesProfitability(
  companies: CompanyRecord[],
  recurringInvoices: RecurringInvoice[],
  supportLogs: SupportLog[],
  monthKey: string
): {
  byCompanyId: Map<string, CompanyProfitabilityMetrics>;
  exceededCompanies: CompanyProfitabilityMetrics[];
  warningCompanies: CompanyProfitabilityMetrics[];
} {
  const byCompanyId = new Map<string, CompanyProfitabilityMetrics>();
  const exceededCompanies: CompanyProfitabilityMetrics[] = [];
  const warningCompanies: CompanyProfitabilityMetrics[] = [];

  for (const company of companies) {
    const metrics = computeCompanyProfitability(company, recurringInvoices, supportLogs, monthKey);
    byCompanyId.set(company.id, metrics);
    if (metrics.status === 'exceeded') {
      exceededCompanies.push(metrics);
    } else if (metrics.status === 'warning') {
      warningCompanies.push(metrics);
    }
  }

  exceededCompanies.sort((a, b) => (b.usagePercent || 0) - (a.usagePercent || 0));
  warningCompanies.sort((a, b) => (b.usagePercent || 0) - (a.usagePercent || 0));

  return { byCompanyId, exceededCompanies, warningCompanies };
}
