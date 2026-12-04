import type {
  AdminUrgentTask,
  BillingCycle,
  ForeignPackage,
  ForeignPackageFormData,
  ForeignPackageStatus,
  HikvisionOrder,
  HikvisionOrderCreateInput,
  HikvisionSettings,
  InspectionBillingType,
  InspectionIntervalMonths,
  InvoiceCategory,
  PackageDirection,
  PackagePackagingType,
  RecurringInvoice,
  RecurringInvoiceFormData,
  ServiceInspection,
  ServiceInspectionFormData,
  SupportBillingMode,
  SupportCategory,
  SupportClientFormData,
  SupportLog,
  SupportLogFormData,
  SupportLogStatus,
} from '../types/admin';
import type { UrgencyLevel, Vehicle } from '../types/fleet';
import {
  addDays,
  collectFleetDeadlines,
  formatIsoDate,
  formatNumberPl,
  formatPlDate,
  formatPln,
  parseIsoDate,
} from './fleetUtils';

// ============================================================================
// Team Allowlist Helpers (synchronized verbatim with firestore.rules)
// ============================================================================

export const BOOTSTRAPPED_ADMIN_EMAIL = 'add.bohema@gmail.com';
export const LEGACY_BOOTSTRAPPED_ADMIN_EMAIL = 'inna.didenko46@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  BOOTSTRAPPED_ADMIN_EMAIL,
  LEGACY_BOOTSTRAPPED_ADMIN_EMAIL,
]);
// Tymczasowa blokada logowania przez Google (do odwołania) — dostęp wyłącznie dla głównych kont administratora.
export const RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED = true;
export const DEFAULT_ADMIN_DISPLAY_NAME = 'Inna Mukha';
export const DEFAULT_ADMIN_CONTACT_EMAIL = 'inna.mukha@add.pl';
export const UNAUTHORIZED_ACCESS_MESSAGE =
  'Brak dostępu do ADD Panel. Aplikacja jest przeznaczona wyłącznie dla autoryzowanych pracowników firmy ADD. Skontaktuj się z administratorem.';

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  const cleaned = (email || '').trim().toLowerCase();
  return Boolean(cleaned && BOOTSTRAPPED_ADMIN_EMAILS.has(cleaned));
}

export function isGoogleLoginAllowedForEmail(email?: string | null): boolean {
  if (!RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED) return true;
  return isBootstrappedAdminEmail(email);
}

const LEGACY_TEST_DISPLAY_NAMES = new Set(['inna didenko']);

export function normalizeLegacyTestEmail(email?: string | null): string {
  const cleaned = (email || '').trim();
  if (!cleaned) return '';
  if (cleaned.toLowerCase() === LEGACY_BOOTSTRAPPED_ADMIN_EMAIL) {
    return DEFAULT_ADMIN_CONTACT_EMAIL;
  }
  return cleaned;
}

export function resolveProfileDisplayName(params: {
  profileDisplayName?: string | null;
  authDisplayName?: string | null;
  email?: string | null;
  isAdmin?: boolean;
}): string {
  const isLegacyBootstrappedAdmin =
    (params.email || '').trim().toLowerCase() === LEGACY_BOOTSTRAPPED_ADMIN_EMAIL;
  const candidates = [params.profileDisplayName, params.authDisplayName];
  for (const raw of candidates) {
    const cleaned = (raw || '').trim();
    if (!cleaned) continue;
    const lowered = cleaned.toLowerCase();
    if (LEGACY_TEST_DISPLAY_NAMES.has(lowered)) {
      return DEFAULT_ADMIN_DISPLAY_NAME;
    }
    if (isLegacyBootstrappedAdmin && lowered === 'administrator add') {
      return DEFAULT_ADMIN_DISPLAY_NAME;
    }
    return cleaned;
  }
  if (isLegacyBootstrappedAdmin) {
    return DEFAULT_ADMIN_DISPLAY_NAME;
  }
  if (params.isAdmin) {
    const emailLocal = (params.email || '').split('@')[0]?.trim();
    return emailLocal || 'Administrator ADD';
  }
  const emailLocal = (params.email || '').split('@')[0]?.trim();
  if (emailLocal && !emailLocal.toLowerCase().startsWith('inna.didenko')) {
    return emailLocal;
  }
  return 'Pracownik ADD';
}

export function emailToMemberId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
}

// ============================================================================
// Date & Cycle Math
// ============================================================================

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function addMonthsIso(isoDate: string, months: number): string {
  const d = parseIsoDate(isoDate);
  const targetMonth = d.getMonth() + months;
  const target = new Date(d.getFullYear(), targetMonth, d.getDate());
  // Clamp overflow (e.g., Jan 31 + 1 month -> Feb 28/29)
  if (target.getDate() !== d.getDate()) {
    target.setDate(0);
  }
  return formatIsoDate(target);
}

export function getCycleMonths(cycle: BillingCycle): number {
  switch (cycle) {
    case 'monthly':
      return 1;
    case 'quarterly':
      return 3;
    case 'semiannual':
      return 6;
    case 'annual':
      return 12;
  }
}

export function daysUntilIso(targetIso: string): number {
  const today = parseIsoDate(getTodayIso());
  const target = parseIsoDate(targetIso);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function evaluateDateUrgency(
  dueDate: string,
  warningDays: number
): { urgency: UrgencyLevel; daysRemaining: number; summaryText: string } {
  const days = daysUntilIso(dueDate);
  if (days < 0) {
    const abs = Math.abs(days);
    return {
      urgency: 'overdue',
      daysRemaining: days,
      summaryText: `Po terminie o ${abs} ${abs === 1 ? 'dzień' : 'dni'}`,
    };
  }
  if (days === 0) {
    return {
      urgency: 'overdue',
      daysRemaining: 0,
      summaryText: 'Termin dzisiaj',
    };
  }
  if (days <= warningDays) {
    return {
      urgency: 'warning',
      daysRemaining: days,
      summaryText: `Za ${days} ${days === 1 ? 'dzień' : 'dni'}`,
    };
  }
  return {
    urgency: 'ok',
    daysRemaining: days,
    summaryText: `Za ${days} dni`,
  };
}

export function formatHours(hours: number): string {
  return `${formatNumberPl(hours, {
    minimumFractionDigits: Number.isInteger(hours) ? 0 : 1,
    maximumFractionDigits: 2,
  })} h`;
}

// ============================================================================
// Polish Display Labels
// ============================================================================

export const DEFAULT_HIKVISION_SETTINGS: HikvisionSettings = {
  bossEmail: '',
  hikPortalUrl: 'https://partner.hikvision.com',
  reminderIntervalHours: 4,
};

export function isHikvisionOrderActive(order: HikvisionOrder): boolean {
  return !order.sapAddedToZd;
}

export function isHikvisionOrderCompleted(order: HikvisionOrder): boolean {
  return Boolean(order.sapAddedToZd);
}

export function isHikvisionOrderWatchOnHik(order: HikvisionOrder): boolean {
  return Boolean(order.offerCode && !order.acceptedOnHik && !order.sapAddedToZd);
}

export function getHikvisionOrderGuidance(order: HikvisionOrder): {
  text: string;
  tone: 'emerald' | 'crimson' | 'amber';
} {
  if (order.sapAddedToZd) {
    return { text: 'Zakończone (SAP dopisany do ZD)', tone: 'emerald' };
  }
  if (order.sapNumber) {
    return { text: 'Dopisz numer SAP do ZD w Subiekcie', tone: 'crimson' };
  }
  if (order.acceptedOnHik) {
    return { text: 'Czekamy na numer SAP', tone: 'crimson' };
  }
  if (order.offerCode) {
    if (!order.offerSavedOnServer && !order.pricesUpdatedInZd) {
      return { text: 'Zapisz ofertę, wpisz ceny do ZD — czekamy na aktywację zamówienia', tone: 'crimson' };
    }
    if (order.offerSavedOnServer && order.pricesUpdatedInZd) {
      return { text: 'Czekamy na aktywację zamówienia na Hiku', tone: 'crimson' };
    }
    if (order.offerSavedOnServer) {
      return { text: 'Wpisz ceny do ZD — czekamy na aktywację zamówienia', tone: 'crimson' };
    }
    return { text: 'Zapisz ofertę na serwerze — czekamy na aktywację zamówienia', tone: 'crimson' };
  }
  return { text: 'Czekamy na kod oferty / aktywację zamówienia', tone: 'amber' };
}

export function formatRelativeTimePl(value?: { toDate?: () => Date } | string | null): string {
  if (!value) return '—';
  const date =
    typeof value === 'string'
      ? new Date(value)
      : typeof value.toDate === 'function'
        ? value.toDate()
        : null;
  if (!date) return '—';
  const diffMs = Date.now() - date.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'przed chwilą';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'przed chwilą';
  if (mins < 60) return `${mins} min temu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} godz. temu`;
  return `${Math.floor(hours / 24)} dni temu`;
}

export function generatePublicTrackingToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `trk_${hex}`;
}

export function buildPublicTrackerUrl(token: string): string {
  const clean = token.trim();
  if (typeof window === 'undefined') return `/?track=${encodeURIComponent(clean)}`;
  return `${window.location.origin}/?track=${encodeURIComponent(clean)}`;
}

export function computePublicOrderTrackerState(order: {
  offerCode: string;
  acceptedOnHik: boolean;
  sapNumber: string;
  sapAddedToZd: boolean;
}): {
  currentStage: 1 | 2 | 3 | 4 | 5;
  statusTitle: string;
  hasOfferCode: boolean;
  acceptedOnHik: boolean;
  hasSapNumber: boolean;
  completed: boolean;
} {
  const hasOfferCode = Boolean(order.offerCode.trim());
  const acceptedOnHik = Boolean(order.acceptedOnHik);
  const hasSapNumber = Boolean(order.sapNumber.trim());
  const completed = Boolean(order.sapAddedToZd);

  if (completed) {
    return {
      currentStage: 5,
      statusTitle: 'Zamówienie sfinalizowane w systemie',
      hasOfferCode,
      acceptedOnHik,
      hasSapNumber,
      completed,
    };
  }
  if (hasSapNumber) {
    return {
      currentStage: 4,
      statusTitle: 'Nadano numer SAP — finalizacja zamówienia',
      hasOfferCode,
      acceptedOnHik,
      hasSapNumber,
      completed,
    };
  }
  if (acceptedOnHik) {
    return {
      currentStage: 3,
      statusTitle: 'Zamówienie zaakceptowane — czekamy na numer SAP',
      hasOfferCode,
      acceptedOnHik,
      hasSapNumber,
      completed,
    };
  }
  if (hasOfferCode) {
    return {
      currentStage: 2,
      statusTitle: 'Oferta w realizacji — czekamy na aktywację zamówienia',
      hasOfferCode,
      acceptedOnHik,
      hasSapNumber,
      completed,
    };
  }
  return {
    currentStage: 1,
    statusTitle: 'Przyjęto zamówienie — czekamy na kod oferty',
    hasOfferCode,
    acceptedOnHik,
    hasSapNumber,
    completed,
  };
}

export function getInvoiceCategoryLabel(category: InvoiceCategory): string {
  return category === 'service' ? 'Faktura serwisowa' : 'Faktura okresowa';
}

export function getBillingCycleLabel(cycle: BillingCycle): string {
  switch (cycle) {
    case 'monthly':
      return 'Co miesiąc';
    case 'quarterly':
      return 'Co kwartał (3 mies.)';
    case 'semiannual':
      return 'Co pół roku (6 mies.)';
    case 'annual':
      return 'Co rok (12 mies.)';
  }
}

export function getInspectionBillingLabel(type: InspectionBillingType): string {
  return type === 'paid' ? 'Płatny' : 'W ramach umowy (bezpłatny)';
}

export function getInspectionIntervalLabel(months: InspectionIntervalMonths): string {
  switch (months) {
    case 0:
      return 'Jednorazowy';
    case 1:
      return 'Co miesiąc';
    case 3:
      return 'Co kwartał (3 mies.)';
    case 6:
      return 'Co pół roku (6 mies.)';
    case 12:
      return 'Co rok (12 mies.)';
  }
}

export function getSupportCategoryLabel(category: SupportCategory): string {
  switch (category) {
    case 'remote':
      return 'Zdalne wsparcie';
    case 'phone':
      return 'Konsultacja tel.';
    case 'onsite':
      return 'Wizyta u klienta';
    case 'incident':
      return 'Obsługa awarii';
    case 'config':
      return 'Konfiguracja / zmiany';
  }
}

export function getSupportBillingLabel(mode: SupportBillingMode): string {
  switch (mode) {
    case 'contract':
      return 'W ramach umowy';
    case 'billable':
      return 'Płatne dodatkowo';
    case 'warranty':
      return 'Gwarancyjne';
  }
}

export function getSupportStatusLabel(status?: SupportLogStatus): string {
  return status === 'planned' ? 'Zaplanowane' : 'Wykonane';
}

export const DEFAULT_SUPPORT_CLIENTS: SupportClientFormData[] = [
  {
    name: 'Rockwell',
    defaultBillingMode: 'contract',
    notes: 'Klient kluczowy — wsparcie w ramach umowy',
    active: true,
  },
  {
    name: 'Colgate',
    defaultBillingMode: 'contract',
    notes: 'Klient kluczowy — wsparcie techniczne i calle',
    active: true,
  },
];

export function clientNameToId(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return normalized || `client_${Date.now()}`;
}

export function formatHourOption(hour: number): string {
  const clamped = Math.max(0, Math.min(24, Math.round(hour)));
  return `${String(clamped).padStart(2, '0')}:00`;
}

export function parseHourNumber(hhmm?: string): number | null {
  if (!hhmm || !/^[0-2][0-9]:00$/.test(hhmm)) return null;
  const h = Number(hhmm.slice(0, 2));
  return Number.isInteger(h) && h >= 0 && h <= 24 ? h : null;
}

export function getCurrentRoundedStartHour(): number {
  const now = new Date();
  const rounded = now.getMinutes() >= 30 ? now.getHours() + 1 : now.getHours();
  return Math.max(6, Math.min(22, rounded));
}

export function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

export function getMeetingPlatformLabel(url?: string): string {
  if (!url) return 'Call';
  const lower = url.toLowerCase();
  if (lower.includes('teams.microsoft.com') || lower.includes('teams.live.com')) {
    return 'MS Teams';
  }
  if (lower.includes('meet.google.com')) return 'Google Meet';
  if (lower.includes('zoom.us')) return 'Zoom';
  if (lower.includes('webex.com')) return 'Webex';
  return 'Dołącz do calla';
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function downloadSupportLogIcs(log: SupportLog): void {
  const [year, month, day] = log.date.split('-').map(Number);
  const startH = parseHourNumber(log.startTime) ?? 9;
  const endH = parseHourNumber(log.endTime) ?? Math.min(23, startH + Math.max(1, Math.round(log.hours || 1)));

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const datePart = `${year}${pad2(month)}${pad2(day)}`;
  const dtStart = `${datePart}T${pad2(startH)}0000`;
  const dtEnd = `${datePart}T${pad2(Math.min(23, endH))}0000`;
  const now = new Date();
  const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

  const summary = `Support ADD: ${log.clientName}${log.ticketRef ? ` (${log.ticketRef})` : ''}`;
  const descriptionParts = [
    log.description,
    log.meetingUrl && isSafeHttpUrl(log.meetingUrl) ? `Link do calla: ${log.meetingUrl}` : '',
    `Kategoria: ${getSupportCategoryLabel(log.category)}`,
    `Rozliczenie: ${getSupportBillingLabel(log.billingMode)}`,
    `Pracownik: ${log.employeeName}`,
  ].filter(Boolean);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ADD Panel//Support Calendar//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:add-support-${log.id}@add-administration`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    ...(log.meetingUrl && isSafeHttpUrl(log.meetingUrl)
      ? [`LOCATION:${escapeIcsText(log.meetingUrl)}`, `URL:${log.meetingUrl}`]
      : []),
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Za 10 min call support: ${log.clientName}`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeClient = clientNameToId(log.clientName);
  link.download = `ADD_Support_${safeClient}_${log.date}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getMinutesUntilSupportLogStart(
  log: SupportLog,
  now: Date = new Date()
): number | null {
  if (log.status !== 'planned') return null;
  if (!log.date || !log.startTime) return null;
  const startHour = parseHourNumber(log.startTime);
  if (startHour === null) return null;
  const [y, m, d] = log.date.split('-').map(Number);
  if (!y || !m || !d) return null;
  const startDate = new Date(y, m - 1, d, startHour, 0, 0, 0);
  return Math.round((startDate.getTime() - now.getTime()) / 60000);
}

export function playCallAlertChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(880, 0, 0.28);
    playTone(1174.66, 0.24, 0.36);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Browser autoplay policy may block sound before user gesture
  }
}

// ============================================================================
// Unified Urgent Tasks Across All Modules (for ADD Panel Pulpit)
// ============================================================================

export function collectAllAdminUrgentTasks(params: {
  vehicles: Vehicle[];
  hikvisionOrders: HikvisionOrder[];
  recurringInvoices: RecurringInvoice[];
  serviceInspections: ServiceInspection[];
  canViewContractsFinance?: boolean;
}): AdminUrgentTask[] {
  const showContractsFinance = Boolean(params.canViewContractsFinance);
  const tasks: AdminUrgentTask[] = [];

  // 1. Fleet urgent items
  const fleetDeadlines = collectFleetDeadlines(params.vehicles).filter(
    (d) => d.urgency !== 'ok'
  );
  for (const d of fleetDeadlines) {
    tasks.push({
      id: `fleet-${d.vehicle.id}-${d.type}`,
      module: 'fleet',
      moduleLabel: 'Flota',
      title: `${d.label} — ${d.vehicle.plateNumber}`,
      subtitle: `${d.vehicle.make} ${d.vehicle.model} · ${d.vehicle.driverName || 'Nieprzypisany'}`,
      dueDate: d.dueDate,
      daysRemaining: d.daysRemaining,
      urgency: d.urgency,
      summaryText: d.summaryText,
      metaTag: d.vehicle.plateNumber,
      recordId: d.vehicle.id,
    });
  }

  // 2. Hikvision (HikOrder) active orders needing portal monitoring or SAP follow-up
  const todayIso = getTodayIso();
  for (const order of params.hikvisionOrders) {
    if (order.sapAddedToZd) continue;
    const watchOnHik = isHikvisionOrderWatchOnHik(order);
    const waitingSap = order.acceptedOnHik && !order.sapNumber;
    const needsSapInZd = Boolean(order.sapNumber && !order.sapAddedToZd);
    if (!watchOnHik && !waitingSap && !needsSapInZd) continue;

    const guidance = getHikvisionOrderGuidance(order);
    const updatedIso = order.updatedAt?.toDate
      ? formatIsoDate(order.updatedAt.toDate())
      : todayIso;

    tasks.push({
      id: `hik-${order.id}`,
      module: 'hikvision',
      moduleLabel: 'Zamówienia Hikvision',
      title: `${order.zdNumber}${order.offerCode ? ` (${order.offerCode})` : ''}`,
      subtitle: order.note || guidance.text,
      dueDate: updatedIso,
      daysRemaining: watchOnHik ? 0 : 1,
      urgency: watchOnHik ? 'overdue' : 'warning',
      summaryText: guidance.text,
      metaTag: watchOnHik
        ? 'Do pilnowania na Hiku'
        : needsSapInZd
          ? `SAP ${order.sapNumber}`
          : 'Czeka na SAP',
      recordId: order.id,
    });
  }

  // 3. Recurring & Service Invoices
  for (const inv of params.recurringInvoices) {
    if (inv.status !== 'active') continue;
    const evaluation = evaluateDateUrgency(inv.nextDueDate, inv.reminderDaysBefore);
    if (evaluation.urgency === 'ok') continue;
    tasks.push({
      id: `inv-${inv.id}`,
      module: 'invoices',
      moduleLabel: 'Dokumenty okresowe',
      title: `${inv.title} — ${inv.clientName}`,
      subtitle: `${getInvoiceCategoryLabel(inv.invoiceCategory)} · ${getBillingCycleLabel(inv.billingCycle)}${
        showContractsFinance ? ` · ${formatPln(inv.netAmountPln)} netto` : ''
      }`,
      dueDate: inv.nextDueDate,
      daysRemaining: evaluation.daysRemaining,
      urgency: evaluation.urgency,
      summaryText: evaluation.summaryText,
      metaTag: inv.contractNumber || getInvoiceCategoryLabel(inv.invoiceCategory),
      recordId: inv.id,
    });
  }

  // 4. Service Inspections
  for (const insp of params.serviceInspections) {
    if (insp.status !== 'active') continue;
    const evaluation = evaluateDateUrgency(insp.nextDueDate, insp.reminderDaysBefore);
    if (evaluation.urgency === 'ok') continue;
    tasks.push({
      id: `insp-${insp.id}`,
      module: 'inspections',
      moduleLabel: 'Przeglądy serwisowe',
      title: `${insp.systemScope} — ${insp.clientName}`,
      subtitle: `${getInspectionBillingLabel(insp.billingType)}${insp.siteAddress ? ` · ${insp.siteAddress}` : ''}`,
      dueDate: insp.nextDueDate,
      daysRemaining: evaluation.daysRemaining,
      urgency: evaluation.urgency,
      summaryText: evaluation.summaryText,
      metaTag:
        insp.billingType === 'paid'
          ? showContractsFinance
            ? formatPln(insp.priceNetPln)
            : 'Płatny'
          : 'Umowa',
      recordId: insp.id,
    });
  }

  // Sort: overdue first, then fewest days remaining
  const weight: Record<UrgencyLevel, number> = { overdue: 0, warning: 1, ok: 2 };
  return tasks.sort((a, b) => {
    if (weight[a.urgency] !== weight[b.urgency]) {
      return weight[a.urgency] - weight[b.urgency];
    }
    return a.daysRemaining - b.daysRemaining;
  });
}

// ============================================================================
// CSV Export Utilities (Polish Excel compatible: UTF-8 BOM + semicolon)
// ============================================================================

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportHikvisionOrdersCsv(orders: HikvisionOrder[]): void {
  downloadCsv(
    `ADD_Panel_HikOrder_${getTodayIso()}.csv`,
    [
      'Numer ZD',
      'Notatka',
      'Kod oferty Hika',
      'Oferta na serwerze',
      'Ceny wpisane do ZD',
      'Zaakceptowano na Hiku',
      'Numer SAP',
      'SAP dopisany do ZD',
      'Status / Następny krok',
    ],
    orders.map((o) => [
      o.zdNumber,
      o.note,
      o.offerCode,
      o.offerSavedOnServer ? 'Tak' : 'Nie',
      o.pricesUpdatedInZd ? 'Tak' : 'Nie',
      o.acceptedOnHik ? 'Tak' : 'Nie',
      o.sapNumber,
      o.sapAddedToZd ? 'Tak' : 'Nie',
      getHikvisionOrderGuidance(o).text,
    ])
  );
}

export function exportHikvisionBackupJson(
  orders: HikvisionOrder[],
  settings: HikvisionSettings
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    settings,
    orders: orders.map((o) => ({
      id: o.id,
      zdNumber: o.zdNumber,
      note: o.note,
      offerCode: o.offerCode,
      offerSavedOnServer: o.offerSavedOnServer,
      pricesUpdatedInZd: o.pricesUpdatedInZd,
      acceptedOnHik: o.acceptedOnHik,
      acceptedOnHikAt: o.acceptedOnHikAt?.toDate ? o.acceptedOnHikAt.toDate().toISOString() : null,
      sapNumber: o.sapNumber,
      sapAddedToZd: o.sapAddedToZd,
      createdAt: o.createdAt?.toDate ? o.createdAt.toDate().toISOString() : null,
      updatedAt: o.updatedAt?.toDate ? o.updatedAt.toDate().toISOString() : null,
    })),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `hikorder-kopia-${getTodayIso()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportRecurringInvoicesCsv(
  invoices: RecurringInvoice[],
  options?: { canViewContractsFinance?: boolean }
): void {
  const showFinance = Boolean(options?.canViewContractsFinance);
  downloadCsv(
    `ADD_Panel_Faktury_${getTodayIso()}.csv`,
    [
      'Klient',
      'Tytuł / Zakres',
      'Typ',
      'Cykl',
      'Nr umowy',
      ...(showFinance ? ['Kwota netto PLN'] : []),
      'Ostatnia faktura',
      'Data ost. wystawienia',
      'Następny termin',
      'Status',
      'Uwagi',
    ],
    invoices.map((i) => [
      i.clientName,
      i.title,
      getInvoiceCategoryLabel(i.invoiceCategory),
      getBillingCycleLabel(i.billingCycle),
      i.contractNumber,
      ...(showFinance ? [i.netAmountPln] : []),
      i.lastInvoiceNumber,
      i.lastIssuedDate,
      i.nextDueDate,
      i.status,
      i.notes,
    ])
  );
}

export function exportServiceInspectionsCsv(
  inspections: ServiceInspection[],
  options?: { canViewContractsFinance?: boolean }
): void {
  const showFinance = Boolean(options?.canViewContractsFinance);
  downloadCsv(
    `ADD_Panel_Przeglady_${getTodayIso()}.csv`,
    [
      'Klient',
      'Obiekt / Adres',
      'Zakres systemów',
      'Rozliczenie',
      'Nr umowy',
      ...(showFinance ? ['Kwota netto PLN'] : []),
      'Częstotliwość',
      'Ostatni przegląd',
      'Następny termin',
      'Technik',
      'Status',
      'Uwagi',
    ],
    inspections.map((s) => [
      s.clientName,
      s.siteAddress,
      s.systemScope,
      getInspectionBillingLabel(s.billingType),
      s.contractNumber,
      ...(showFinance ? [s.priceNetPln] : []),
      getInspectionIntervalLabel(s.intervalMonths),
      s.lastCompletedDate,
      s.nextDueDate,
      s.assignedTechnician,
      s.status,
      s.notes,
    ])
  );
}

export function exportSupportLogsCsv(logs: SupportLog[], monthLabel: string): void {
  downloadCsv(
    `ADD_Panel_Support_${monthLabel}.csv`,
    [
      'Data wsparcia',
      'Status',
      'Od',
      'Do',
      'Godziny',
      'Klient',
      'Data zgłoszenia',
      'Kategoria',
      'Rozliczenie',
      'Pracownik',
      'Nr zgłoszenia',
      'Link do calla',
      'Opis udzielonej pomocy',
    ],
    logs.map((l) => [
      l.date,
      getSupportStatusLabel(l.status),
      l.startTime || '',
      l.endTime || '',
      String(l.hours).replace('.', ','),
      l.clientName,
      l.requestDate || '',
      getSupportCategoryLabel(l.category),
      getSupportBillingLabel(l.billingMode),
      l.employeeName,
      l.ticketRef,
      l.meetingUrl || '',
      l.description,
    ])
  );
}

// ============================================================================
// Sample Demo Data Builders
// ============================================================================

export function buildSampleHikvisionOrders(): Array<
  HikvisionOrderCreateInput & {
    offerSavedOnServer?: boolean;
    pricesUpdatedInZd?: boolean;
    acceptedOnHik?: boolean;
    sapNumber?: string;
    sapAddedToZd?: boolean;
  }
> {
  return [
    {
      companyId: 'comp_rockwell',
      zdNumber: 'ZD 152/11/2026',
      offerCode: 'HIK-Q-2611-9120',
      note: 'Rockwell — rozbudowa CCTV Hala B (12x kamera + NVR)',
      offerSavedOnServer: true,
      pricesUpdatedInZd: true,
      acceptedOnHik: false,
      sapNumber: '',
      sapAddedToZd: false,
    },
    {
      companyId: 'comp_colgate',
      zdNumber: 'ZD 156/11/2026',
      offerCode: 'HIK-Q-2611-9184',
      note: 'Colgate — terminale kontroli dostępu piętro 3',
      offerSavedOnServer: true,
      pricesUpdatedInZd: true,
      acceptedOnHik: true,
      sapNumber: '',
      sapAddedToZd: false,
    },
    {
      companyId: 'comp_progresja',
      zdNumber: 'ZD 161/11/2026',
      offerCode: '',
      note: 'Biurowiec Progresja — wideodomofony i switche PoE',
      offerSavedOnServer: false,
      pricesUpdatedInZd: false,
      acceptedOnHik: false,
      sapNumber: '',
      sapAddedToZd: false,
    },
    {
      companyId: 'comp_polmet',
      zdNumber: 'ZD 141/11/2026',
      offerCode: 'HIK-Q-2611-8840',
      note: 'PolMet — modernizacja kamer obwodowych',
      offerSavedOnServer: true,
      pricesUpdatedInZd: true,
      acceptedOnHik: true,
      sapNumber: 'SAP-4500891422',
      sapAddedToZd: true,
    },
  ];
}

export function buildSampleRecurringInvoices(): RecurringInvoiceFormData[] {
  const today = new Date();
  return [
    {
      companyId: 'comp_mazowsze',
      clientName: 'Centrum Logistyczne Mazowsze',
      title: 'Ryczałt serwisowy CCTV i KD (rozliczenie półroczne)',
      contractNumber: 'UM/SERW/2024/11',
      invoiceCategory: 'service',
      billingCycle: 'semiannual',
      netAmountPln: 4800,
      monthlySupportHoursLimit: 4,
      lastIssuedDate: addDays(today, -184),
      nextDueDate: addDays(today, -3),
      reminderDaysBefore: 14,
      lastInvoiceNumber: 'FV/2026/05/042',
      status: 'active',
      notes: 'Faktura wystawiana co 6 miesięcy z terminem płatności 14 dni.',
    },
    {
      companyId: 'comp_progresja',
      clientName: 'Biurowiec Progresja Sp. z o.o.',
      title: 'Abonament wsparcia technicznego i monitoringu',
      contractNumber: 'UM/SLA/2025/04',
      invoiceCategory: 'periodic',
      billingCycle: 'monthly',
      netAmountPln: 1650,
      monthlySupportHoursLimit: 4,
      lastIssuedDate: addDays(today, -25),
      nextDueDate: addDays(today, 5),
      reminderDaysBefore: 7,
      lastInvoiceNumber: 'FV/2026/10/118',
      status: 'active',
      notes: 'Wystawiana 1. dnia miesiąca, wysyłać na faktury@progresja.pl.',
    },
    {
      companyId: 'comp_polmet',
      clientName: 'Zakład Produkcyjny PolMet',
      title: 'Półroczna faktura za konserwację SSWiN i CCTV',
      contractNumber: 'UM/SERW/2023/29',
      invoiceCategory: 'service',
      billingCycle: 'semiannual',
      netAmountPln: 3200,
      monthlySupportHoursLimit: 6,
      lastIssuedDate: addDays(today, -170),
      nextDueDate: addDays(today, 11),
      reminderDaysBefore: 14,
      lastInvoiceNumber: 'FV/2026/06/019',
      status: 'active',
      notes: 'Załączyć skan protokołu przeglądu półrocznego.',
    },
    {
      companyId: 'comp_zielony_zakatek',
      clientName: 'Osiedle Zielony Zakątek',
      title: 'Kwartalna obsługa systemu domofonowego i bram',
      contractNumber: 'UM/WM/2025/08',
      invoiceCategory: 'periodic',
      billingCycle: 'quarterly',
      netAmountPln: 2100,
      monthlySupportHoursLimit: 3,
      lastIssuedDate: addDays(today, -45),
      nextDueDate: addDays(today, 45),
      reminderDaysBefore: 14,
      lastInvoiceNumber: 'FV/2026/10/007',
      status: 'active',
      notes: 'Rozliczenie ze wspólnotą mieszkaniową.',
    },
    {
      companyId: 'comp_rockwell',
      clientName: 'Rockwell Automation Sp. z o.o.',
      title: 'Miesięczny ryczałt SLA — wsparcie CCTV i KD',
      contractNumber: 'UM/SLA/2025/12',
      invoiceCategory: 'service',
      billingCycle: 'monthly',
      netAmountPln: 2400,
      monthlySupportHoursLimit: 4,
      lastIssuedDate: addDays(today, -20),
      nextDueDate: addDays(today, 10),
      reminderDaysBefore: 7,
      lastInvoiceNumber: 'FV/2026/10/144',
      status: 'active',
      notes: 'Pakiet 4 h/mies. zdalnego wsparcia i priorytetowej diagnostyki.',
    },
    {
      companyId: 'comp_colgate',
      clientName: 'Colgate-Palmolive Manufacturing Sp. z o.o.',
      title: 'Abonament wsparcia i utrzymania systemów bezpieczeństwa',
      contractNumber: 'UM/SLA/2025/19',
      invoiceCategory: 'service',
      billingCycle: 'monthly',
      netAmountPln: 3100,
      monthlySupportHoursLimit: 8,
      lastIssuedDate: addDays(today, -18),
      nextDueDate: addDays(today, 12),
      reminderDaysBefore: 7,
      lastInvoiceNumber: 'FV/2026/10/151',
      status: 'active',
      notes: 'Pakiet 8 h/mies., nadgodziny rozliczane osobno.',
    },
  ];
}

export function buildSampleServiceInspections(): ServiceInspectionFormData[] {
  const today = new Date();
  return [
    {
      companyId: 'comp_mazowsze',
      clientName: 'Centrum Logistyczne Mazowsze',
      siteAddress: 'ul. Magazynowa 14, Pruszków',
      systemScope: 'CCTV (64 kamery) + Kontrola Dostępu',
      billingType: 'contract_free',
      contractNumber: 'UM/SERW/2024/11',
      priceNetPln: 0,
      intervalMonths: 6,
      lastCompletedDate: addDays(today, -185),
      nextDueDate: addDays(today, -4),
      assignedTechnician: 'Marek Kowalski',
      reminderDaysBefore: 14,
      status: 'active',
      notes: 'Bezpłatny przegląd w ramach umowy półrocznej — wymagany protokół czyszczenia kamer.',
    },
    {
      companyId: 'comp_hotel_panorama',
      clientName: 'Hotel Panorama',
      siteAddress: 'al. Niepodległości 88, Warszawa',
      systemScope: 'SSWiN + CCTV + Rejestratory NVR',
      billingType: 'paid',
      contractNumber: '',
      priceNetPln: 1850,
      intervalMonths: 6,
      lastCompletedDate: addDays(today, -172),
      nextDueDate: addDays(today, 8),
      assignedTechnician: 'Tomasz Zieliński',
      reminderDaysBefore: 14,
      status: 'active',
      notes: 'Przegląd płatny oddzielnie na podstawie zlecenia — potwierdzić termin z działem technicznym hotelu.',
    },
    {
      companyId: 'comp_polmet',
      clientName: 'Zakład Produkcyjny PolMet',
      siteAddress: 'ul. Przemysłowa 7, Piaseczno',
      systemScope: 'System alarmowy SSWiN + bariery podczerwieni',
      billingType: 'contract_free',
      contractNumber: 'UM/SERW/2023/29',
      priceNetPln: 0,
      intervalMonths: 6,
      lastCompletedDate: addDays(today, -140),
      nextDueDate: addDays(today, 42),
      assignedTechnician: 'Marek Kowalski',
      reminderDaysBefore: 14,
      status: 'active',
      notes: 'W ramach umowy konserwacyjnej — test akumulatorów i transmisji do SMA.',
    },
    {
      companyId: 'comp_klinika_vita',
      clientName: 'Klinika Medyczna Vita',
      siteAddress: 'ul. Mokotowska 22, Warszawa',
      systemScope: 'Przegląd roczny CCTV i sieci PoE',
      billingType: 'paid',
      contractNumber: '',
      priceNetPln: 1200,
      intervalMonths: 12,
      lastCompletedDate: addDays(today, -355),
      nextDueDate: addDays(today, 10),
      assignedTechnician: 'Tomasz Zieliński',
      reminderDaysBefore: 21,
      status: 'active',
      notes: 'Prace możliwe po godzinie 18:00.',
    },
  ];
}

function getSafeCurrentMonthDate(preferredDay: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const maxDay = new Date(y, m + 1, 0).getDate();
  const d = Math.max(1, Math.min(maxDay, preferredDay));
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function buildSampleSupportLogs(defaultEmployeeName: string): SupportLogFormData[] {
  const today = new Date();
  const employee = defaultEmployeeName || 'Specjalista Supportu ADD';
  const currentMonthDay = today.getDate();
  const safeRecentDay1 = Math.max(1, currentMonthDay - 2);
  const safeRecentDay2 = Math.max(1, currentMonthDay - 5);
  const safeRecentDay3 = Math.max(1, currentMonthDay - 1);

  return [
    // Rockwell: 2h + 2h + 2h = 6h vs 4h limit (150% -> Przekroczony pakiet)
    {
      companyId: 'comp_rockwell',
      clientName: 'Rockwell Automation Sp. z o.o.',
      date: getSafeCurrentMonthDate(Math.min(28, currentMonthDay + 1)),
      startTime: '10:00',
      endTime: '12:00',
      hours: 2,
      requestDate: getTodayIso(),
      status: 'planned',
      meetingUrl: 'https://teams.microsoft.com/l/meetup-join/rockwell-support-call',
      sourceEmailSnippet: '',
      category: 'remote',
      billingMode: 'contract',
      employeeName: employee,
      description: 'Zaplanowany call techniczny — weryfikacja uprawnień operatorów i eksport zdarzeń CCTV.',
      ticketRef: 'INC-2026-412',
    },
    {
      companyId: 'comp_rockwell',
      clientName: 'Rockwell Automation Sp. z o.o.',
      date: getSafeCurrentMonthDate(safeRecentDay1),
      startTime: '09:00',
      endTime: '11:00',
      hours: 2,
      requestDate: getSafeCurrentMonthDate(safeRecentDay2),
      status: 'completed',
      meetingUrl: '',
      sourceEmailSnippet: '',
      category: 'incident',
      billingMode: 'contract',
      employeeName: employee,
      description: 'Diagnoza utraty połączenia ze switchem PoE w hali B, restart i aktualizacja firmware.',
      ticketRef: 'INC-2026-405',
    },
    {
      companyId: 'comp_rockwell',
      clientName: 'Rockwell Automation Sp. z o.o.',
      date: getSafeCurrentMonthDate(safeRecentDay2),
      startTime: '12:00',
      endTime: '14:00',
      hours: 2,
      requestDate: getSafeCurrentMonthDate(safeRecentDay2),
      status: 'completed',
      meetingUrl: '',
      sourceEmailSnippet: '',
      category: 'config',
      billingMode: 'contract',
      employeeName: employee,
      description: 'Przekonfigurowanie reguł alarmowych NVR i harmonogramu nagrań w strefie załadunku.',
      ticketRef: 'INC-2026-398',
    },
    // Biurowiec Progresja: 3.5h vs 4h limit (88% -> Blisko limitu)
    {
      companyId: 'comp_progresja',
      clientName: 'Biurowiec Progresja Sp. z o.o.',
      date: getSafeCurrentMonthDate(safeRecentDay3),
      startTime: '09:00',
      endTime: '12:30',
      hours: 3.5,
      requestDate: getSafeCurrentMonthDate(safeRecentDay3),
      status: 'completed',
      meetingUrl: '',
      sourceEmailSnippet: '',
      category: 'remote',
      billingMode: 'contract',
      employeeName: employee,
      description: 'Zdalna aktualizacja kart dostępu najemców pięter 3–5 oraz diagnostyka wideodomofonu recepcji.',
      ticketRef: 'PRG-2026-114',
    },
    // Colgate: 2h vs 8h limit (25% -> W normie)
    {
      companyId: 'comp_colgate',
      clientName: 'Colgate-Palmolive Manufacturing Sp. z o.o.',
      date: getSafeCurrentMonthDate(Math.min(28, currentMonthDay + 3)),
      startTime: '14:00',
      endTime: '15:00',
      hours: 1,
      requestDate: getTodayIso(),
      status: 'planned',
      meetingUrl: 'https://meet.google.com/colgate-add-support',
      sourceEmailSnippet: '',
      category: 'config',
      billingMode: 'contract',
      employeeName: employee,
      description: 'Call wdrożeniowy: zmiana harmonogramu stref kontroli dostępu na nowej zmianie.',
      ticketRef: 'COL-2026-089',
    },
    {
      companyId: 'comp_colgate',
      clientName: 'Colgate-Palmolive Manufacturing Sp. z o.o.',
      date: getSafeCurrentMonthDate(safeRecentDay1),
      startTime: '13:00',
      endTime: '14:00',
      hours: 1,
      requestDate: getSafeCurrentMonthDate(safeRecentDay1),
      status: 'completed',
      meetingUrl: 'https://teams.microsoft.com/l/meetup-join/colgate-quick-help',
      sourceEmailSnippet: '',
      category: 'remote',
      billingMode: 'billable',
      employeeName: employee,
      description: 'Zdalna konfiguracja nowych kont użytkowników oraz szkolenie z obsługi podglądu live.',
      ticketRef: 'COL-2026-084',
    },
  ];
}

// ============================================================================
// Ewidencja wag paczek zagranicznych (brutto + netto opakowania)
// ============================================================================

export function roundWeightKg(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 1000) / 1000;
}

export function formatWeightKg(kg: number, withUnit = true): string {
  const safe = Number.isFinite(kg) ? kg : 0;
  const formatted = new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  }).format(safe);
  return withUnit ? `${formatted} kg` : formatted;
}

export function getPackageDirectionLabel(direction: PackageDirection): string {
  return direction === 'import' ? 'Import (przychodząca)' : 'Eksport (wysyłka)';
}

export function getPackagingTypeLabel(type: PackagePackagingType): string {
  switch (type) {
    case 'cardboard':
      return 'Karton / tektura';
    case 'pallet_wood':
      return 'Paleta drewniana + karton';
    case 'plastic_foil':
      return 'Folia / tworzywo sztuczne';
    case 'mixed':
      return 'Opakowanie mieszane';
    case 'other':
      return 'Inne opakowanie';
  }
}

export function getForeignPackageStatusLabel(status: ForeignPackageStatus): string {
  switch (status) {
    case 'recorded':
      return 'Zarejestrowana';
    case 'verified':
      return 'Zweryfikowana';
    case 'archived':
      return 'Archiwalna';
  }
}

export function exportForeignPackagesCsv(packages: ForeignPackage[]): void {
  const headers = [
    'Data wysyłki / odbioru',
    'Kierunek',
    'Nr listu przewozowego',
    'Referencja (ZD / FV / WZ)',
    'Przewoźnik',
    'Kraj',
    'Kontrahent zagraniczny',
    'Liczba paczek',
    'Rodzaj opakowania',
    'Waga brutto (kg)',
    'Waga netto towaru (kg)',
    'Waga netto opakowania (kg)',
    'Udział opakowania (%)',
    'Status',
    'Osoba wpisująca',
    'Uwagi',
  ];

  const rows = packages.map((pkg) => {
    const sharePct =
      pkg.grossWeightKg > 0
        ? ((pkg.packagingWeightKg / pkg.grossWeightKg) * 100).toFixed(1).replace('.', ',')
        : '0,0';
    return [
      pkg.shipmentDate,
      getPackageDirectionLabel(pkg.direction),
      pkg.trackingNumber,
      pkg.referenceCode,
      pkg.carrier,
      pkg.country,
      pkg.partnerName,
      String(pkg.packageCount),
      getPackagingTypeLabel(pkg.packagingType),
      pkg.grossWeightKg.toFixed(3).replace('.', ','),
      pkg.netProductWeightKg.toFixed(3).replace('.', ','),
      pkg.packagingWeightKg.toFixed(3).replace('.', ','),
      `${sharePct}%`,
      getForeignPackageStatusLabel(pkg.status),
      pkg.recordedBy,
      pkg.notes,
    ];
  });

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ADD-ewidencja-wag-paczek-${getTodayIso()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildSampleForeignPackages(defaultEmployeeName: string): ForeignPackageFormData[] {
  const today = new Date();
  const employee = defaultEmployeeName || 'Dział Logistyki ADD';
  return [
    {
      companyId: 'comp_rockwell',
      shipmentDate: addDays(today, -2),
      direction: 'export',
      trackingNumber: 'DHL-4829104721',
      referenceCode: 'WZ/2026/0418',
      carrier: 'DHL Express',
      country: 'Niemcy (DE)',
      partnerName: 'Rockwell Automation GmbH — Frankfurt',
      packageCount: 2,
      packagingType: 'cardboard',
      grossWeightKg: 18.6,
      netProductWeightKg: 16.9,
      packagingWeightKg: 1.7,
      status: 'verified',
      notes: '2x podwójny karton 5-warstwowy + przekładki piankowe.',
      recordedBy: employee,
    },
    {
      companyId: '',
      shipmentDate: addDays(today, -5),
      direction: 'import',
      trackingNumber: 'UPS-1Z999AA10192837',
      referenceCode: 'ZD 124/2026',
      carrier: 'UPS',
      country: 'Holandia (NL)',
      partnerName: 'Hikvision Europe B.V. — Hoofddorp',
      packageCount: 1,
      packagingType: 'pallet_wood',
      grossWeightKg: 142.5,
      netProductWeightKg: 114.2,
      packagingWeightKg: 28.3,
      status: 'verified',
      notes: 'Europaleta EPAL (24,5 kg) + 6 kartonów zbiorczych i folia stretch (3,8 kg).',
      recordedBy: employee,
    },
    {
      companyId: '',
      shipmentDate: addDays(today, -9),
      direction: 'export',
      trackingNumber: 'FEDEX-77201948120',
      referenceCode: 'FV/EX/2026/019',
      carrier: 'FedEx',
      country: 'Czechy (CZ)',
      partnerName: 'Prague Security Systems s.r.o.',
      packageCount: 1,
      packagingType: 'plastic_foil',
      grossWeightKg: 4.85,
      netProductWeightKg: 4.5,
      packagingWeightKg: 0.35,
      status: 'recorded',
      notes: 'Foliopak kurierski + pudełko jednostkowe kamery IP.',
      recordedBy: employee,
    },
  ];
}

