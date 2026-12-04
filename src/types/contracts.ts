/**
 * ADD Panel — Service Contracts & Warranties Data Models (ETAP 4A.2)
 *
 * Implements:
 * 1. Service Contracts with multi-site coverage, SLA, hour limits, and annex history.
 * 2. Independent Warranties (ADD workmanship & Manufacturer) linked to site, installation, or device.
 * 3. Date-computed expiration statuses (no stale status strings).
 * 4. Strictly isolated financial payload for finance.contracts_services.
 */
import type { CompanyRecord, SupportLog } from './admin';

export interface ContractAnnex {
  id: string;
  annexNumber: string;
  signedDate: string;
  effectiveDate: string;
  newValidTo?: string;
  description: string;
  changeSummary: string;
  recordedBy: string;
  createdAt: string;
}

export type BaseContractStatus = 'active' | 'suspended' | 'terminated';

export type ComputedExpiryStatus =
  | 'active'
  | 'expiring_7d'
  | 'expiring_30d'
  | 'expiring_60d'
  | 'expiring_90d'
  | 'expired'
  | 'suspended'
  | 'terminated'
  | 'voided';

export const DEFAULT_CONTRACT_REMINDER_THRESHOLDS: readonly number[] = [90, 60, 30, 7] as const;

export interface ServiceContract {
  id: string;
  ownerId: string;
  contractNumber: string;
  title: string;
  companyId: string;
  clientName: string;
  siteIds: string[]; // Multi-site coverage
  siteNames?: string[];
  systemScope: string[]; // CCTV, SSWiN, KD, PPOŻ, LAN, etc.
  validFrom: string; // YYYY-MM-DD
  validTo: string; // YYYY-MM-DD
  autoRenew: boolean;
  slaResponseHours: number; // np. 4, 8, 24h
  slaResolutionHours?: number;
  includedSupportHoursMonth: number;
  notes: string;
  annexes: ContractAnnex[];
  // Cross-module links by ID only (no data duplication)
  linkedOfferId?: string;
  linkedInspectionIds?: string[];
  linkedInvoiceIds?: string[];
  // Configurable reminder schedule & anti-duplicate tracking
  reminderThresholdsDays?: number[];
  notifiedMilestones?: string[];
  status: BaseContractStatus;
  createdAt: any;
  updatedAt: any;
}

export interface ServiceContractFinancials {
  ownerId: string;
  parentId: string; // contractId
  monthlyFeeNetPln: number;
  hourlyOvertimeRateNetPln: number;
  billingCycle: 'monthly' | 'quarterly' | 'annual';
  currency: 'PLN' | 'EUR';
  updatedAt: any;
}

export type WarrantyType = 'add_workmanship' | 'manufacturer';
export type BaseWarrantyStatus = 'active' | 'voided';

export interface Warranty {
  id: string;
  ownerId: string;
  warrantyNumber: string;
  title: string;
  companyId: string;
  clientName: string;
  siteId?: string;
  siteName?: string;
  installationScope?: string; // np. "Instalacja monitoringu wizyjnego Magazyn 1"
  deviceName?: string; // np. "Kamera IP Hikvision 4K"
  serialNumber?: string;
  warrantyType: WarrantyType;
  providerName: string; // np. "ADD Bohema" lub "Hikvision"
  handoverDate: string; // Data odbioru instalacji / uruchomienia
  validFrom: string; // YYYY-MM-DD
  validTo: string; // YYYY-MM-DD
  terms: string;
  requiredInspectionIntervalMonths?: number; // np. wymagany przegląd co 6 m-cy
  linkedContractId?: string;
  linkedOfferId?: string;
  reminderThresholdsDays?: number[];
  notifiedMilestones?: string[];
  status: BaseWarrantyStatus;
  createdAt: any;
  updatedAt: any;
}

export interface ContractFormData {
  contractNumber: string;
  title: string;
  companyId: string;
  clientName: string;
  siteIds: string[];
  siteNames?: string[];
  systemScope: string[];
  validFrom: string;
  validTo: string;
  autoRenew: boolean;
  slaResponseHours: number;
  slaResolutionHours?: number;
  includedSupportHoursMonth: number;
  notes: string;
  linkedOfferId?: string;
  linkedInspectionIds?: string[];
  linkedInvoiceIds?: string[];
  reminderThresholdsDays?: number[];
  status: BaseContractStatus;
  // Isolated financials (saved exclusively in privateFinancials/contracts):
  monthlyFeeNetPln?: number;
  hourlyOvertimeRateNetPln?: number;
  billingCycle?: 'monthly' | 'quarterly' | 'annual';
  currency?: 'PLN' | 'EUR';
}

export interface WarrantyFormData {
  warrantyNumber: string;
  title: string;
  companyId: string;
  clientName: string;
  siteId?: string;
  siteName?: string;
  installationScope?: string;
  deviceName?: string;
  serialNumber?: string;
  warrantyType: WarrantyType;
  providerName: string;
  handoverDate: string;
  validFrom: string;
  validTo: string;
  terms: string;
  requiredInspectionIntervalMonths?: number;
  linkedContractId?: string;
  linkedOfferId?: string;
  reminderThresholdsDays?: number[];
  status: BaseWarrantyStatus;
}

function parseLocalMidnightIso(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 0, 0, 0, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function isValidCalendarIsoDate(dateStr: string): boolean {
  return parseLocalMidnightIso(dateStr) !== null;
}

function normalizeClientText(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export interface ContractSupportHoursUsage {
  monthKey: string;
  includedHours: number;
  usedHours: number;
  completedUsedHours: number;
  plannedUsedHours: number;
  remainingHours: number;
  overtimeHours: number;
  usagePercent: number | null;
  matchingLogs: SupportLog[];
}

/**
 * Computes monthly support-hour consumption for a service contract directly from `supportLogs`
 * without duplicating any support log records inside `serviceContracts`.
 */
export function computeContractSupportHoursUsage(params: {
  contract: Pick<
    ServiceContract,
    'companyId' | 'clientName' | 'includedSupportHoursMonth' | 'validFrom' | 'validTo' | 'status'
  >;
  supportLogs: readonly SupportLog[];
  monthKey?: string;
}): ContractSupportHoursUsage {
  const now = new Date();
  const monthKey =
    params.monthKey ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const includedHours = Math.max(0, Number(params.contract.includedSupportHoursMonth) || 0);
  const contractClientNorm = normalizeClientText(params.contract.clientName);

  const matchingLogs = params.supportLogs
    .filter((log) => {
      if (!log.date || !log.date.startsWith(monthKey)) return false;
      if (log.billingMode !== 'contract') return false;
      if (log.companyId && params.contract.companyId) {
        return log.companyId === params.contract.companyId;
      }
      if (!contractClientNorm) return false;
      return normalizeClientText(log.clientName) === contractClientNorm;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const totalRaw = matchingLogs.reduce((sum, l) => sum + Math.max(0, Number(l.hours) || 0), 0);
  const completedRaw = matchingLogs
    .filter((l) => (l.status || 'completed') === 'completed')
    .reduce((sum, l) => sum + Math.max(0, Number(l.hours) || 0), 0);
  const plannedRaw = matchingLogs
    .filter((l) => l.status === 'planned')
    .reduce((sum, l) => sum + Math.max(0, Number(l.hours) || 0), 0);

  const usedHours = Math.round(totalRaw * 10) / 10;
  const completedUsedHours = Math.round(completedRaw * 10) / 10;
  const plannedUsedHours = Math.round(plannedRaw * 10) / 10;
  const remainingHours = Math.round(Math.max(0, includedHours - usedHours) * 10) / 10;
  const overtimeHours = Math.round(Math.max(0, usedHours - includedHours) * 10) / 10;
  const usagePercent = includedHours > 0 ? Math.round((usedHours / includedHours) * 100) : null;

  return {
    monthKey,
    includedHours,
    usedHours,
    completedUsedHours,
    plannedUsedHours,
    remainingHours,
    overtimeHours,
    usagePercent,
    matchingLogs,
  };
}

export function validateServiceContractInput(params: {
  contractNumber: string;
  title: string;
  companyId: string;
  siteIds?: readonly string[];
  validFrom: string;
  validTo: string;
  slaResponseHours?: number;
  slaResolutionHours?: number;
  companies?: readonly CompanyRecord[];
  linkedOfferId?: string;
  linkedOfferCompanyId?: string;
  linkedInspectionCompanyIds?: readonly (string | undefined)[];
  linkedInvoiceCompanyIds?: readonly (string | undefined)[];
}): string | null {
  if (!params.contractNumber.trim() || !params.title.trim() || !params.companyId.trim()) {
    return 'Wypełnij wymagane pola: Numer umowy, Tytuł i Klient B2B.';
  }
  if (!isValidCalendarIsoDate(params.validFrom) || !isValidCalendarIsoDate(params.validTo)) {
    return 'Podaj poprawne daty kalendarzowe obowiązywania umowy (RRRR-MM-DD).';
  }
  if (params.validTo < params.validFrom) {
    return 'Data zakończenia umowy nie może być wcześniejsza niż data rozpoczęcia.';
  }
  const resp = Number(params.slaResponseHours ?? 24);
  const resol = Number(params.slaResolutionHours ?? resp);
  if (!Number.isFinite(resp) || resp < 1 || resp > 720) {
    return 'Czas reakcji SLA musi mieścić się w zakresie 1–720 godzin.';
  }
  if (!Number.isFinite(resol) || resol < resp || resol > 720) {
    return 'Czas usunięcia usterki SLA nie może być krótszy niż czas reakcji SLA.';
  }
  if (params.companies && params.companies.length > 0) {
    const comp = params.companies.find((c) => c.id === params.companyId);
    if (!comp) {
      return 'Wybrany klient B2B nie istnieje w kartotece firm.';
    }
    const validSiteIds = new Set((comp.sites || []).map((s) => s.id));
    for (const sid of params.siteIds || []) {
      if (sid && !validSiteIds.has(sid)) {
        return `Wybrany obiekt (${sid}) nie należy do wskazanego klienta B2B.`;
      }
    }
  }
  if (
    params.linkedOfferId &&
    params.linkedOfferCompanyId &&
    params.linkedOfferCompanyId !== params.companyId
  ) {
    return 'Powiązana oferta należy do innego klienta B2B.';
  }
  if (
    params.linkedInspectionCompanyIds?.some((cid) => cid && cid !== params.companyId)
  ) {
    return 'Wybrany przegląd serwisowy należy do innego klienta B2B.';
  }
  if (
    params.linkedInvoiceCompanyIds?.some((cid) => cid && cid !== params.companyId)
  ) {
    return 'Wybrany harmonogram dokumentów należy do innego klienta B2B.';
  }
  return null;
}

export function validateWarrantyInput(params: {
  warrantyNumber: string;
  title: string;
  companyId: string;
  providerName: string;
  siteId?: string;
  handoverDate: string;
  validFrom: string;
  validTo: string;
  companies?: readonly CompanyRecord[];
  linkedContractId?: string;
  linkedContractCompanyId?: string;
  linkedOfferId?: string;
  linkedOfferCompanyId?: string;
}): string | null {
  if (
    !params.warrantyNumber.trim() ||
    !params.title.trim() ||
    !params.companyId.trim() ||
    !params.providerName.trim()
  ) {
    return 'Wypełnij wymagane pola: Numer gwarancji, Tytuł, Gwarant i Klient B2B.';
  }
  if (
    !isValidCalendarIsoDate(params.handoverDate) ||
    !isValidCalendarIsoDate(params.validFrom) ||
    !isValidCalendarIsoDate(params.validTo)
  ) {
    return 'Podaj poprawne daty kalendarzowe odbioru i okresu gwarancji (RRRR-MM-DD).';
  }
  if (params.validTo < params.validFrom) {
    return 'Data końcowa gwarancji nie może być wcześniejsza niż data rozpoczęcia.';
  }
  if (params.companies && params.companies.length > 0) {
    const comp = params.companies.find((c) => c.id === params.companyId);
    if (!comp) {
      return 'Wybrany klient B2B nie istnieje w kartotece firm.';
    }
    if (params.siteId) {
      const validSiteIds = new Set((comp.sites || []).map((s) => s.id));
      if (!validSiteIds.has(params.siteId)) {
        return 'Wybrany obiekt nie należy do wskazanego klienta B2B.';
      }
    }
  }
  if (
    params.linkedContractId &&
    params.linkedContractCompanyId &&
    params.linkedContractCompanyId !== params.companyId
  ) {
    return 'Opcjonalnie powiązana umowa SLA należy do innego klienta B2B.';
  }
  if (
    params.linkedOfferId &&
    params.linkedOfferCompanyId &&
    params.linkedOfferCompanyId !== params.companyId
  ) {
    return 'Powiązana oferta należy do innego klienta B2B.';
  }
  return null;
}

export function validateContractAnnexInput(params: {
  annexNumber: string;
  signedDate: string;
  effectiveDate: string;
  newValidTo?: string;
  description: string;
  existingContract: Pick<ServiceContract, 'validFrom' | 'validTo' | 'status'>;
}): string | null {
  if (!params.annexNumber.trim() || !params.description.trim()) {
    return 'Wypełnij numer aneksu oraz opis zmian.';
  }
  if (
    !isValidCalendarIsoDate(params.signedDate) ||
    !isValidCalendarIsoDate(params.effectiveDate)
  ) {
    return 'Podaj poprawne daty podpisania i wejścia w życie aneksu (RRRR-MM-DD).';
  }
  const newValidToClean = String(params.newValidTo || '').trim();
  if (newValidToClean) {
    if (params.existingContract.status === 'terminated') {
      return 'Nie można przedłużyć rozwiązanej umowy aneksem bez wcześniejszej zmiany statusu.';
    }
    if (!isValidCalendarIsoDate(newValidToClean)) {
      return 'Podaj poprawny nowy termin obowiązywania umowy (RRRR-MM-DD).';
    }
    if (newValidToClean <= params.existingContract.validTo) {
      return `Nowy termin (${newValidToClean}) musi być późniejszy niż obecny koniec umowy (${params.existingContract.validTo}).`;
    }
  }
  return null;
}

/**
 * Computes exact expiration status based on validTo date without storing fragile expiry state.
 */
export function calculateExpiryStatus(
  validToDateStr: string,
  baseStatus: string = 'active',
  referenceDate: Date = new Date()
): {
  status: ComputedExpiryStatus;
  daysRemaining: number;
  isExpired: boolean;
  isUrgent: boolean;
  label: string;
} {
  if (baseStatus === 'suspended') {
    return { status: 'suspended', daysRemaining: 0, isExpired: false, isUrgent: false, label: 'Zawieszona' };
  }
  if (baseStatus === 'terminated') {
    return { status: 'terminated', daysRemaining: 0, isExpired: true, isUrgent: false, label: 'Rozwiązana' };
  }
  if (baseStatus === 'voided') {
    return { status: 'voided', daysRemaining: 0, isExpired: true, isUrgent: false, label: 'Unieważniona' };
  }

  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 0, 0, 0, 0);
  const target = parseLocalMidnightIso(validToDateStr);
  if (!target) {
    return { status: 'active', daysRemaining: 999, isExpired: false, isUrgent: false, label: 'Brak daty' };
  }

  const diffTime = target.getTime() - today.getTime();
  const daysRemaining = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return { status: 'expired', daysRemaining, isExpired: true, isUrgent: true, label: `Wygasła (${Math.abs(daysRemaining)} dni temu)` };
  }
  if (daysRemaining === 0) {
    return { status: 'expiring_7d', daysRemaining: 0, isExpired: false, isUrgent: true, label: 'Wygasa dzisiaj' };
  }
  if (daysRemaining <= 7) {
    return { status: 'expiring_7d', daysRemaining, isExpired: false, isUrgent: true, label: `Wygasa za ${daysRemaining} dni` };
  }
  if (daysRemaining <= 30) {
    return { status: 'expiring_30d', daysRemaining, isExpired: false, isUrgent: true, label: `Wygasa za ${daysRemaining} dni` };
  }
  if (daysRemaining <= 60) {
    return { status: 'expiring_60d', daysRemaining, isExpired: false, isUrgent: false, label: `Wygasa za ${daysRemaining} dni` };
  }
  if (daysRemaining <= 90) {
    return { status: 'expiring_90d', daysRemaining, isExpired: false, isUrgent: false, label: `Wygasa za ${daysRemaining} dni` };
  }

  return { status: 'active', daysRemaining, isExpired: false, isUrgent: false, label: 'Aktywna' };
}

export function normalizeReminderThresholds(raw?: readonly number[]): number[] {
  const source = Array.isArray(raw) && raw.length > 0 ? raw : DEFAULT_CONTRACT_REMINDER_THRESHOLDS;
  const clean = Array.from(
    new Set(
      source
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 365)
    )
  ).sort((a, b) => b - a);
  return clean.length > 0 ? clean.slice(0, 8) : [90, 60, 30, 7];
}

export function buildMilestoneKey(validTo: string, thresholdDays: number): string {
  return `${String(validTo || '').trim()}:${thresholdDays}d`;
}

/**
 * Finds the tightest active reminder milestone (e.g. 90/60/30/7d or expired=0d) that has NOT
 * yet been sent for the current `validTo` date. Extending `validTo` via annex automatically
 * generates fresh milestone keys so renewed contracts are reminded again without false skips.
 */
export function getPendingReminderMilestone(params: {
  validTo: string;
  baseStatus?: string;
  thresholdsDays?: readonly number[];
  notifiedMilestones?: readonly string[];
  referenceDate?: Date;
}): {
  thresholdDays: number;
  milestoneKey: string;
  daysRemaining: number;
  severity: 'overdue' | 'today' | 'warning';
} | null {
  const baseStatus = params.baseStatus || 'active';
  if (baseStatus !== 'active') return null;

  const expiry = calculateExpiryStatus(params.validTo, baseStatus, params.referenceDate);
  if (expiry.daysRemaining > 365) return null;

  const sentSet = new Set(Array.isArray(params.notifiedMilestones) ? params.notifiedMilestones : []);
  const thresholds = normalizeReminderThresholds(params.thresholdsDays).sort((a, b) => a - b); // Tightest first: 7, 30, 60, 90

  if (expiry.daysRemaining < 0) {
    const expiredKey = buildMilestoneKey(params.validTo, 0);
    if (sentSet.has(expiredKey)) return null;
    return {
      thresholdDays: 0,
      milestoneKey: expiredKey,
      daysRemaining: expiry.daysRemaining,
      severity: 'overdue',
    };
  }

  // Match the tightest threshold >= daysRemaining (e.g. if 5 days remain, pick 7d; if 25 days remain, pick 30d)
  for (const t of thresholds) {
    if (expiry.daysRemaining <= t) {
      const key = buildMilestoneKey(params.validTo, t);
      if (sentSet.has(key)) {
        return null;
      }
      return {
        thresholdDays: t,
        milestoneKey: key,
        daysRemaining: expiry.daysRemaining,
        severity: expiry.daysRemaining === 0 ? 'today' : 'warning',
      };
    }
  }

  return null;
}

