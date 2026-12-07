import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordAuditEvent } from '../services/auditService';
import { DEFAULT_BACKGROUND_REMINDER_SETTINGS } from '../services/backgroundReminderService';
import type { EffectivePermissions } from '../utils/rbac';
import type {
  BackgroundReminderSettings,
  CompanyRecord,
  CompanyRecordFormData,
  CompanySite,
  ForeignPackage,
  ForeignPackageFormData,
  ForeignPackageStatus,
  HikvisionOrder,
  HikvisionOrderCreateInput,
  HikvisionOrderPatch,
  HikvisionSettings,
  OfferCatalogItem,
  OfferCatalogItemFormData,
  OfferCatalogPrivatePricing,
  PackageDirection,
  PackagePackagingType,
  RecurringInvoice,
  RecurringInvoiceFormData,
  SalesOffer,
  SalesOfferEquipmentItem,
  SalesOfferFormData,
  SalesOfferPricingStatus,
  SalesOfferPrivateMargins,
  SalesOfferPrivatePricing,
  SalesOfferStatus,
  ServiceInspection,
  ServiceInspectionFormData,
  SupportClient,
  SupportClientFormData,
  SupportLog,
  SupportLogFormData,
  SupportLogStatus,
} from '../types/admin';
import {
  addMonthsIso,
  buildSampleForeignPackages,
  buildSampleHikvisionOrders,
  buildSampleRecurringInvoices,
  buildSampleServiceInspections,
  buildSampleSupportLogs,
  clientNameToId,
  computePublicOrderTrackerState,
  DEFAULT_HIKVISION_SETTINGS,
  DEFAULT_SUPPORT_CLIENTS,
  generatePublicTrackingToken,
  getCycleMonths,
  getTodayIso,
  isSafeHttpUrl,
  roundWeightKg,
} from '../utils/adminUtils';
import {
  buildSampleSalesOffer,
  bumpOfferRefRevision,
  computeSalesOfferTotals,
  DEFAULT_OFFER_CATALOG_ITEMS,
  extractOfferPurchaseCostsMap,
  extractOfferUnitPricesMap,
  generateEquipmentRowId,
  hasOperationalScopeChanged,
  mergeCatalogPrivatePricing,
  mergeOfferPrivateData,
  roundMoney,
  stripOperationalEquipmentItem,
} from '../utils/offerUtils';
import { SAMPLE_B2B_COMPANY_DEFINITIONS } from '../utils/companyMetrics';

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const HOUR_RE = /^[0-2][0-9]:(00|15|30|45)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLIENTS_BOOTSTRAPPED_KEY = 'add_support_clients_bootstrapped_v1';
const CATALOG_BOOTSTRAPPED_KEY = 'add_offer_catalog_bootstrapped_v1';
const COMPANIES_BOOTSTRAPPED_KEY = 'add_b2b_companies_bootstrapped_v2';

function sanitizeCompanyId(val?: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
}

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function safeDate(val: string, fallback: string): string {
  const trimmed = String(val || '').trim();
  return DATE_RE.test(trimmed) ? trimmed : fallback;
}

function safeDateOrEmpty(val: string): string {
  const trimmed = String(val || '').trim();
  return DATE_RE.test(trimmed) ? trimmed : '';
}

function sanitizeHikOrderText(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function normalizeHikvisionOrderDoc(id: string, raw: Record<string, unknown>): HikvisionOrder {
  const isLegacy = typeof raw.zdNumber !== 'string';
  const legacyNoteParts = [
    typeof raw.clientName === 'string' ? raw.clientName : '',
    typeof raw.projectName === 'string' ? raw.projectName : '',
    typeof raw.notes === 'string' ? raw.notes : '',
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    id,
    ownerId: String(raw.ownerId || ''),
    companyId: sanitizeCompanyId(raw.companyId),
    zdNumber: isLegacy
      ? sanitizeHikOrderText(raw.orderNumber || id, 80)
      : sanitizeHikOrderText(raw.zdNumber, 80),
    note: isLegacy
      ? sanitizeHikOrderText(legacyNoteParts.join(' · '), 200)
      : sanitizeHikOrderText(raw.note, 200),
    offerCode: sanitizeHikOrderText(raw.offerCode, 80),
    offerSavedOnServer: Boolean(raw.offerSavedOnServer),
    pricesUpdatedInZd: Boolean(raw.pricesUpdatedInZd),
    acceptedOnHik: Boolean(raw.acceptedOnHik),
    acceptedOnHikAt: (raw.acceptedOnHikAt as HikvisionOrder['acceptedOnHikAt']) || null,
    sapNumber: sanitizeHikOrderText(raw.sapNumber, 80),
    sapAddedToZd: isLegacy ? raw.status === 'delivered' : Boolean(raw.sapAddedToZd),
    publicTrackingToken: sanitizeHikOrderText(raw.publicTrackingToken, 64),
    createdAt: raw.createdAt as HikvisionOrder['createdAt'],
    updatedAt: raw.updatedAt as HikvisionOrder['updatedAt'],
    _legacy: isLegacy,
  };
}

function sanitizeHikvisionSettings(data: HikvisionSettings): HikvisionSettings {
  const rawUrl = String(data.hikPortalUrl || '').trim().slice(0, 300);
  const hikPortalUrl = isSafeHttpUrl(rawUrl)
    ? rawUrl
    : DEFAULT_HIKVISION_SETTINGS.hikPortalUrl;
  return {
    bossEmail: String(data.bossEmail || '').trim().slice(0, 160),
    hikPortalUrl,
    reminderIntervalHours: Math.round(clampNumber(data.reminderIntervalHours, 1, 168, 4)),
  };
}

function sanitizeRecurringInvoice(data: RecurringInvoiceFormData): RecurringInvoiceFormData {
  const today = getTodayIso();
  const limitRaw =
    typeof data.monthlySupportHoursLimit === 'number'
      ? data.monthlySupportHoursLimit
      : Number(data.monthlySupportHoursLimit) || 0;
  return {
    companyId: sanitizeCompanyId(data.companyId),
    clientName: String(data.clientName || 'Klient').trim().slice(0, 120) || 'Klient',
    title: String(data.title || 'Faktura okresowa').trim().slice(0, 160) || 'Faktura okresowa',
    contractNumber: String(data.contractNumber || '').trim().slice(0, 80),
    invoiceCategory: data.invoiceCategory === 'service' ? 'service' : 'periodic',
    billingCycle: data.billingCycle || 'monthly',
    netAmountPln: Math.round(clampNumber(data.netAmountPln, 0, 5000000, 0) * 100) / 100,
    monthlySupportHoursLimit: Math.round(clampNumber(limitRaw, 0, 1000, 0) * 10) / 10,
    lastIssuedDate: safeDateOrEmpty(data.lastIssuedDate),
    nextDueDate: safeDate(data.nextDueDate, today),
    reminderDaysBefore: Math.round(clampNumber(data.reminderDaysBefore, 1, 90, 14)),
    lastInvoiceNumber: String(data.lastInvoiceNumber || '').trim().slice(0, 60),
    status: data.status || 'active',
    notes: String(data.notes || '').trim().slice(0, 1000),
  };
}

function sanitizeServiceInspection(data: ServiceInspectionFormData): ServiceInspectionFormData {
  const today = getTodayIso();
  const allowedIntervals = [0, 1, 3, 6, 12] as const;
  const interval = allowedIntervals.includes(data.intervalMonths) ? data.intervalMonths : 6;
  return {
    companyId: sanitizeCompanyId(data.companyId),
    clientName: String(data.clientName || 'Klient').trim().slice(0, 120) || 'Klient',
    siteAddress: String(data.siteAddress || '').trim().slice(0, 180),
    systemScope: String(data.systemScope || 'Przegląd systemu').trim().slice(0, 160) || 'Przegląd systemu',
    billingType: data.billingType === 'paid' ? 'paid' : 'contract_free',
    contractNumber: String(data.contractNumber || '').trim().slice(0, 80),
    priceNetPln:
      data.billingType === 'contract_free'
        ? 0
        : Math.round(clampNumber(data.priceNetPln, 0, 1000000, 0) * 100) / 100,
    intervalMonths: interval,
    lastCompletedDate: safeDateOrEmpty(data.lastCompletedDate),
    nextDueDate: safeDate(data.nextDueDate, today),
    assignedTechnician: String(data.assignedTechnician || '').trim().slice(0, 100),
    reminderDaysBefore: Math.round(clampNumber(data.reminderDaysBefore, 1, 90, 14)),
    status: data.status || 'active',
    notes: String(data.notes || '').trim().slice(0, 1000),
  };
}

function safeHourOrEmpty(val?: string): string {
  const trimmed = String(val || '').trim();
  return HOUR_RE.test(trimmed) ? trimmed : '';
}

function safeUrlOrEmpty(val?: string): string {
  const trimmed = String(val || '').trim().slice(0, 500);
  return isSafeHttpUrl(trimmed) ? trimmed : '';
}

function sanitizeSupportClient(data: SupportClientFormData): SupportClientFormData {
  return {
    name: String(data.name || '').trim().slice(0, 120),
    defaultBillingMode:
      data.defaultBillingMode === 'billable' || data.defaultBillingMode === 'warranty'
        ? data.defaultBillingMode
        : 'contract',
    notes: String(data.notes || '').trim().slice(0, 500),
    active: data.active !== false,
  };
}

function sanitizeSupportLog(data: SupportLogFormData): SupportLogFormData {
  const today = getTodayIso();
  const startTime = safeHourOrEmpty(data.startTime);
  const endTime = safeHourOrEmpty(data.endTime);
  let computedHours = clampNumber(data.hours, 0.25, 24, 1);

  if (startTime && endTime) {
    const startMin = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));
    const endMin = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3, 5));
    if (endMin > startMin) {
      computedHours = (endMin - startMin) / 60;
    }
  }

  return {
    companyId: sanitizeCompanyId(data.companyId),
    clientName: String(data.clientName || 'Klient').trim().slice(0, 120) || 'Klient',
    date: safeDate(data.date, today),
    hours: Math.round(computedHours * 100) / 100,
    startTime,
    endTime,
    requestDate: safeDateOrEmpty(data.requestDate || ''),
    status: data.status === 'planned' ? 'planned' : 'completed',
    meetingUrl: safeUrlOrEmpty(data.meetingUrl),
    sourceEmailSnippet: String(data.sourceEmailSnippet || '').trim().slice(0, 1000),
    category: data.category || 'remote',
    billingMode: data.billingMode || 'contract',
    employeeName:
      String(data.employeeName || 'Specjalista Supportu').trim().slice(0, 100) ||
      'Specjalista Supportu',
    description:
      String(data.description || 'Wsparcie techniczne').trim().slice(0, 1000) ||
      'Wsparcie techniczne',
    ticketRef: String(data.ticketRef || '').trim().slice(0, 60),
  };
}

function sanitizeEquipmentItem(raw: SalesOfferEquipmentItem): SalesOfferEquipmentItem {
  const item: SalesOfferEquipmentItem = {
    id: String(raw.id || generateEquipmentRowId()).trim().slice(0, 64) || generateEquipmentRowId(),
    category: String(raw.category || 'Urządzenia').trim().slice(0, 120) || 'Urządzenia',
    description: String(raw.description || 'Urządzenie').trim().slice(0, 1000) || 'Urządzenie',
    symbol: String(raw.symbol || '').trim().slice(0, 80),
    quantity: Math.max(1, Math.min(100000, Math.round(Number(raw.quantity) || 1))),
    unitPriceNet: roundMoney(clampNumber(raw.unitPriceNet, 0, 10000000, 0)),
  };
  if (typeof raw.purchasePriceNet === 'number' && Number.isFinite(raw.purchasePriceNet) && raw.purchasePriceNet > 0) {
    item.purchasePriceNet = roundMoney(clampNumber(raw.purchasePriceNet, 0, 10000000, 0));
  }
  return item;
}

function sanitizeSalesOffer(data: SalesOfferFormData) {
  const today = getTodayIso();
  const cleanEmail = String(data.clientEmail || '').trim().slice(0, 160);
  if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
    throw new Error('Podaj poprawny adres e-mail klienta lub pozostaw pole puste.');
  }
  const cleanItems = (data.equipmentItems || []).slice(0, 150).map(sanitizeEquipmentItem);
  const installationMaterialsNet = roundMoney(clampNumber(data.installationMaterialsNet, 0, 10000000, 0));
  const cablingWorkNet = roundMoney(clampNumber(data.cablingWorkNet, 0, 10000000, 0));
  const mountingWorkNet = roundMoney(clampNumber(data.mountingWorkNet, 0, 10000000, 0));
  const commissioningWorkNet = roundMoney(clampNumber(data.commissioningWorkNet, 0, 10000000, 0));
  const trainingNet = roundMoney(clampNumber(data.trainingNet, 0, 10000000, 0));
  const designDocsNet = roundMoney(clampNumber(data.designDocsNet, 0, 10000000, 0));
  const asBuiltDocsNet = roundMoney(clampNumber(data.asBuiltDocsNet, 0, 10000000, 0));

  const totals = computeSalesOfferTotals({
    equipmentItems: cleanItems,
    installationMaterialsNet,
    cablingWorkNet,
    mountingWorkNet,
    commissioningWorkNet,
    trainingNet,
    designDocsNet,
    asBuiltDocsNet,
  });

  const allowedStatuses: SalesOfferStatus[] = ['draft', 'sent', 'accepted', 'rejected'];
  const status: SalesOfferStatus = allowedStatuses.includes(data.status) ? data.status : 'draft';

  const allowedPricingStatuses: SalesOfferPricingStatus[] = ['priced', 'pending_repricing'];
  const pricingStatus: SalesOfferPricingStatus | undefined = allowedPricingStatuses.includes(
    data.pricingStatus as SalesOfferPricingStatus
  )
    ? data.pricingStatus
    : undefined;
  const pricingStatusNote = String(data.pricingStatusNote || '').trim().slice(0, 240);

  return {
    companyId: sanitizeCompanyId(data.companyId),
    refNumber: String(data.refNumber || 'OFERTA_v1').trim().slice(0, 60) || 'OFERTA_v1',
    revisionNumber: Math.round(clampNumber(data.revisionNumber, 1, 99, 1)),
    revisionDescription: String(data.revisionDescription || '').trim().slice(0, 300),
    documentDate: safeDate(data.documentDate, today),
    validDays: Math.round(clampNumber(data.validDays, 1, 365, 14)),
    status,
    ...(pricingStatus ? { pricingStatus } : {}),
    ...(pricingStatusNote ? { pricingStatusNote } : {}),
    clientName: String(data.clientName || 'Klient').trim().slice(0, 160) || 'Klient',
    clientDetails: String(data.clientDetails || '').trim().slice(0, 400),
    clientEmail: cleanEmail,
    siteName: String(data.siteName || '').trim().slice(0, 240),
    installationType: String(data.installationType || '').trim().slice(0, 160),
    systemName: String(data.systemName || '').trim().slice(0, 120),
    manufacturerCountry: String(data.manufacturerCountry || '').trim().slice(0, 120),
    preparedBy: String(data.preparedBy || 'Dział Handlowy ADD').trim().slice(0, 120) || 'Dział Handlowy ADD',
    installationMaterialsNet,
    cablingWorkNet,
    mountingWorkNet,
    commissioningWorkNet,
    trainingNet,
    designDocsNet,
    asBuiltDocsNet,
    equipmentTotalNet: clampNumber(totals.equipmentTotalNet, 0, 50000000, 0),
    totalNet: clampNumber(totals.totalNet, 0, 100000000, 0),
    equipmentItems: cleanItems,
    commercialTerms: String(data.commercialTerms || '').trim().slice(0, 1500),
    internalNotes: String(data.internalNotes || '').trim().slice(0, 1000),
  };
}

function buildOperationalSalesOfferDoc(
  clean: ReturnType<typeof sanitizeSalesOffer>,
  pricingStatus: SalesOfferPricingStatus,
  pricingStatusNote: string
) {
  return {
    companyId: clean.companyId,
    refNumber: clean.refNumber,
    revisionNumber: clean.revisionNumber,
    revisionDescription: clean.revisionDescription,
    documentDate: clean.documentDate,
    validDays: clean.validDays,
    status: clean.status,
    pricingStatus,
    pricingStatusNote: pricingStatusNote.slice(0, 240),
    clientName: clean.clientName,
    clientDetails: clean.clientDetails,
    clientEmail: clean.clientEmail,
    siteName: clean.siteName,
    installationType: clean.installationType,
    systemName: clean.systemName,
    manufacturerCountry: clean.manufacturerCountry,
    preparedBy: clean.preparedBy,
    equipmentItems: clean.equipmentItems.map(stripOperationalEquipmentItem),
    commercialTerms: clean.commercialTerms,
    internalNotes: clean.internalNotes,
  };
}

function sanitizeOfferCatalogItem(data: OfferCatalogItemFormData): OfferCatalogItemFormData {
  return {
    category: String(data.category || 'Urządzenia').trim().slice(0, 120) || 'Urządzenia',
    symbol: String(data.symbol || '').trim().slice(0, 80),
    description: String(data.description || '').trim().slice(0, 1000),
    unitPriceNet: roundMoney(clampNumber(data.unitPriceNet, 0, 1000000, 0)),
    manufacturer: String(data.manufacturer || '').trim().slice(0, 100),
  };
}

const NIP_RE = /^[0-9A-Za-z -]*$/;

function sanitizeCompanySite(raw: CompanySite, index: number): CompanySite {
  return {
    id:
      String(raw.id || `site_${Date.now()}_${index}`).trim().slice(0, 64) ||
      `site_${Date.now()}_${index}`,
    name: String(raw.name || 'Obiekt').trim().slice(0, 120) || 'Obiekt',
    address: String(raw.address || '').trim().slice(0, 180),
    systemScope: String(raw.systemScope || '').trim().slice(0, 120),
    notes: String(raw.notes || '').trim().slice(0, 300),
  };
}

function sanitizeCompanyRecord(data: CompanyRecordFormData): CompanyRecordFormData {
  const cleanEmail = String(data.functionalEmail || '').trim().slice(0, 160);
  if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
    throw new Error('Podaj poprawny ogólny adres e-mail funkcyjny (np. biuro@firma.pl) lub pozostaw pole puste.');
  }
  const rawNip = String(data.nip || '').trim().replace(/[^0-9A-Za-z -]/g, '').slice(0, 24);
  const nip = NIP_RE.test(rawNip) ? rawNip : '';
  const cleanSites = (data.sites || [])
    .filter((s) => Boolean(s && (s.name?.trim() || s.address?.trim())))
    .slice(0, 50)
    .map(sanitizeCompanySite);

  return {
    companyName: String(data.companyName || '').trim().slice(0, 160),
    nip,
    companyAddress: String(data.companyAddress || '').trim().slice(0, 240),
    functionalEmail: cleanEmail,
    contractType: String(data.contractType || '').trim().slice(0, 120),
    slaNotes: String(data.slaNotes || '').trim().slice(0, 600),
    sites: cleanSites,
    active: data.active !== false,
  };
}

function sanitizeForeignPackage(data: ForeignPackageFormData): ForeignPackageFormData {
  const today = getTodayIso();
  const allowedDirections: PackageDirection[] = ['export', 'import'];
  const allowedPackagingTypes: PackagePackagingType[] = [
    'cardboard',
    'pallet_wood',
    'plastic_foil',
    'mixed',
    'other',
  ];
  const allowedStatuses: ForeignPackageStatus[] = ['recorded', 'verified', 'archived'];

  const direction: PackageDirection = allowedDirections.includes(data.direction)
    ? data.direction
    : 'export';
  const packagingType: PackagePackagingType = allowedPackagingTypes.includes(data.packagingType)
    ? data.packagingType
    : 'cardboard';
  const status: ForeignPackageStatus = allowedStatuses.includes(data.status)
    ? data.status
    : 'recorded';

  const grossWeightKg = roundWeightKg(clampNumber(data.grossWeightKg, 0, 100000, 0));
  const packagingWeightKg = roundWeightKg(
    clampNumber(data.packagingWeightKg, 0, grossWeightKg, 0)
  );
  const netProductWeightKg = roundWeightKg(
    Math.max(0, Math.min(grossWeightKg, roundWeightKg(grossWeightKg - packagingWeightKg)))
  );

  return {
    companyId: sanitizeCompanyId(data.companyId),
    shipmentDate: safeDate(data.shipmentDate, today),
    direction,
    trackingNumber: String(data.trackingNumber || '').trim().slice(0, 100),
    referenceCode: String(data.referenceCode || '').trim().slice(0, 80),
    carrier: String(data.carrier || 'Kurier').trim().slice(0, 80) || 'Kurier',
    country: String(data.country || '').trim().slice(0, 80),
    partnerName: String(data.partnerName || '').trim().slice(0, 160),
    packageCount: Math.max(1, Math.min(999, Math.round(Number(data.packageCount) || 1))),
    packagingType,
    grossWeightKg,
    netProductWeightKg,
    packagingWeightKg,
    status,
    notes: String(data.notes || '').trim().slice(0, 600),
    recordedBy: String(data.recordedBy || 'Pracownik ADD').trim().slice(0, 120) || 'Pracownik ADD',
  };
}

// Full deterministic B2B seed definitions live in ../utils/companyMetrics.ts (SAMPLE_B2B_COMPANY_DEFINITIONS)

export function useAdminModulesData(
  user: User | null,
  authReady: boolean,
  canAccessWorkspace: boolean,
  defaultEmployeeName: string,
  effectivePermissions?: EffectivePermissions
) {
  const [hikvisionOrders, setHikvisionOrders] = useState<HikvisionOrder[]>([]);
  const [hikvisionSettings, setHikvisionSettings] = useState<HikvisionSettings>(
    DEFAULT_HIKVISION_SETTINGS
  );
  const [hikvisionSettingsExists, setHikvisionSettingsExists] = useState(false);
  const [backgroundReminderSettings, setBackgroundReminderSettings] =
    useState<BackgroundReminderSettings>(DEFAULT_BACKGROUND_REMINDER_SETTINGS);
  const [backgroundSettingsExists, setBackgroundSettingsExists] = useState(false);
  const [recurringInvoices, setRecurringInvoices] = useState<RecurringInvoice[]>([]);
  const [serviceInspections, setServiceInspections] = useState<ServiceInspection[]>([]);
  const [supportLogs, setSupportLogs] = useState<SupportLog[]>([]);
  const [supportLogsLimit, setSupportLogsLimit] = useState(200);
  const [hasMoreSupportLogs, setHasMoreSupportLogs] = useState(false);
  const [supportClients, setSupportClients] = useState<SupportClient[]>([]);
  const [rawSalesOffers, setRawSalesOffers] = useState<SalesOffer[]>([]);
  const [rawOfferCatalog, setRawOfferCatalog] = useState<OfferCatalogItem[]>([]);
  const [offerPricingById, setOfferPricingById] = useState<Record<string, SalesOfferPrivatePricing>>({});
  const [offerMarginsById, setOfferMarginsById] = useState<Record<string, SalesOfferPrivateMargins>>({});
  const [catalogPricingById, setCatalogPricingById] = useState<Record<string, OfferCatalogPrivatePricing>>({});
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [foreignPackages, setForeignPackages] = useState<ForeignPackage[]>([]);

  const [loadingHikvision, setLoadingHikvision] = useState(true);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [loadingInspections, setLoadingInspections] = useState(true);
  const [loadingSupport, setLoadingSupport] = useState(true);
  const [loadingSupportClients, setLoadingSupportClients] = useState(true);
  const [loadingSalesOffers, setLoadingSalesOffers] = useState(true);
  const [loadingOfferCatalog, setLoadingOfferCatalog] = useState(true);
  const [loadingCompanies, setLoadingCompanies] = useState(true);
  const [loadingPackages, setLoadingPackages] = useState(true);

  const defaultClientsSeedAttemptedRef = useRef(false);
  const defaultCatalogSeedAttemptedRef = useRef(false);
  const defaultCompaniesSeedAttemptedRef = useRef(false);
  const fetchedOfferPricingStampRef = useRef<Record<string, string>>({});
  const fetchedOfferMarginsStampRef = useRef<Record<string, string>>({});
  const fetchedCatalogPricingStampRef = useRef<Record<string, string>>({});

  const allowHikvision = effectivePermissions ? effectivePermissions.modules.hikvision.view : true;
  const allowInvoices = effectivePermissions ? effectivePermissions.modules.invoices.view : true;
  const allowInspections = effectivePermissions ? effectivePermissions.modules.inspections.view : true;
  const allowSupport = effectivePermissions ? effectivePermissions.modules.support.view : true;
  const allowSales = effectivePermissions ? effectivePermissions.modules.sales.view : true;
  const allowCompanies = effectivePermissions ? effectivePermissions.modules.companies.view : true;
  const allowPackages = effectivePermissions ? effectivePermissions.modules.packages.view : true;
  const allowScheduler = effectivePermissions ? effectivePermissions.canManageScheduler : false;

  const canCreateCompanies = effectivePermissions ? effectivePermissions.modules.companies.create : true;
  const canManageSupportClients = effectivePermissions ? effectivePermissions.canManageSupportClients : true;
  const canManageCatalog = effectivePermissions ? effectivePermissions.canManageCatalog : true;
  const canViewOffersPricing = effectivePermissions ? effectivePermissions.canViewOffersPricing : false;
  const canViewOffersMargins = effectivePermissions ? effectivePermissions.canViewOffersMargins : false;

  const salesOffers = useMemo(
    () =>
      rawSalesOffers.map((offer) =>
        mergeOfferPrivateData(offer, offerPricingById[offer.id], offerMarginsById[offer.id], {
          canViewPricing: canViewOffersPricing,
          canViewMargins: canViewOffersMargins,
        })
      ),
    [rawSalesOffers, offerPricingById, offerMarginsById, canViewOffersPricing, canViewOffersMargins]
  );

  const offerCatalog = useMemo(
    () =>
      rawOfferCatalog.map((item) =>
        mergeCatalogPrivatePricing(item, catalogPricingById[item.id], canViewOffersPricing)
      ),
    [rawOfferCatalog, catalogPricingById, canViewOffersPricing]
  );

  useEffect(() => {
    if (!canViewOffersPricing) {
      setOfferPricingById({});
      setCatalogPricingById({});
      fetchedOfferPricingStampRef.current = {};
      fetchedCatalogPricingStampRef.current = {};
    }
    if (!canViewOffersMargins) {
      setOfferMarginsById({});
      fetchedOfferMarginsStampRef.current = {};
    }
  }, [canViewOffersPricing, canViewOffersMargins]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !canAccessWorkspace) {
      setHikvisionOrders([]);
      setHikvisionSettings(DEFAULT_HIKVISION_SETTINGS);
      setHikvisionSettingsExists(false);
      setBackgroundReminderSettings(DEFAULT_BACKGROUND_REMINDER_SETTINGS);
      setBackgroundSettingsExists(false);
      setRecurringInvoices([]);
      setServiceInspections([]);
      setSupportLogs([]);
      setHasMoreSupportLogs(false);
      setSupportClients([]);
      setRawSalesOffers([]);
      setRawOfferCatalog([]);
      setOfferPricingById({});
      setOfferMarginsById({});
      setCatalogPricingById({});
      fetchedOfferPricingStampRef.current = {};
      fetchedOfferMarginsStampRef.current = {};
      fetchedCatalogPricingStampRef.current = {};
      setCompanies([]);
      setForeignPackages([]);
      setLoadingHikvision(false);
      setLoadingInvoices(false);
      setLoadingInspections(false);
      setLoadingSupport(false);
      setLoadingSupportClients(false);
      setLoadingSalesOffers(false);
      setLoadingOfferCatalog(false);
      setLoadingCompanies(false);
      setLoadingPackages(false);
      return;
    }

    const unsubscribers: Array<() => void> = [];

    if (allowScheduler) {
      unsubscribers.push(
        onSnapshot(
          doc(db, 'moduleSettings', 'backgroundReminders'),
          (snap) => {
            if (!snap.exists()) {
              setBackgroundSettingsExists(false);
              setBackgroundReminderSettings(DEFAULT_BACKGROUND_REMINDER_SETTINGS);
              return;
            }
            setBackgroundSettingsExists(true);
            const d = snap.data();
            setBackgroundReminderSettings({
              enabled: Boolean(d.enabled),
              recipientEmail: String(d.recipientEmail || '').trim().slice(0, 160),
              ccEmail: String(d.ccEmail || '').trim().slice(0, 160),
              intervalHours: Math.round(clampNumber(Number(d.intervalHours), 1, 168, 24)),
              sendHourLocal: Math.round(clampNumber(Number(d.sendHourLocal), 0, 23, 8)),
              includeFleet: d.includeFleet !== false,
              includeInvoices: d.includeInvoices !== false,
              includeInspections: d.includeInspections !== false,
              includeHikvision: d.includeHikvision !== false,
              includeSupportCalls: d.includeSupportCalls !== false,
              includeContracts: d.includeContracts !== false,
              contractReminderThresholds: Array.isArray(d.contractReminderThresholds)
                ? d.contractReminderThresholds.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 365).slice(0, 8)
                : [90, 60, 30, 7],
              lastDispatchedAt: String(d.lastDispatchedAt || '').slice(0, 40),
            });
          },
          () => {
            setBackgroundReminderSettings(DEFAULT_BACKGROUND_REMINDER_SETTINGS);
          }
        )
      );
    } else {
      setBackgroundReminderSettings(DEFAULT_BACKGROUND_REMINDER_SETTINGS);
      setBackgroundSettingsExists(false);
    }

    if (allowHikvision) {
      setLoadingHikvision(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'hikvisionOrders'), limit(300)),
          (snap) => {
            const list = snap.docs.map((d) =>
              normalizeHikvisionOrderDoc(d.id, d.data() as Record<string, unknown>)
            );
            list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
            setHikvisionOrders(list);
            setLoadingHikvision(false);
          },
          (err) => {
            setLoadingHikvision(false);
            handleFirestoreError(err, OperationType.LIST, 'hikvisionOrders');
          }
        )
      );

      unsubscribers.push(
        onSnapshot(
          doc(db, 'moduleSettings', 'hikvision'),
          (snap) => {
            if (!snap.exists()) {
              setHikvisionSettingsExists(false);
              setHikvisionSettings(DEFAULT_HIKVISION_SETTINGS);
              return;
            }
            setHikvisionSettingsExists(true);
            const data = snap.data();
            setHikvisionSettings(
              sanitizeHikvisionSettings({
                bossEmail: String(data.bossEmail || ''),
                hikPortalUrl: String(data.hikPortalUrl || DEFAULT_HIKVISION_SETTINGS.hikPortalUrl),
                reminderIntervalHours: Number(data.reminderIntervalHours) || 4,
              })
            );
          },
          () => {
            // Fallback silently to defaults if rules are still deploying
            setHikvisionSettings(DEFAULT_HIKVISION_SETTINGS);
          }
        )
      );
    } else {
      setHikvisionOrders([]);
      setHikvisionSettings(DEFAULT_HIKVISION_SETTINGS);
      setHikvisionSettingsExists(false);
      setLoadingHikvision(false);
    }

    if (allowInvoices) {
      setLoadingInvoices(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'recurringInvoices'), limit(300)),
          (snap) => {
            const list = snap.docs.map(
              (d) => ({ id: d.id, ...(d.data() as Omit<RecurringInvoice, 'id'>) })
            );
            list.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
            setRecurringInvoices(list);
            setLoadingInvoices(false);
          },
          (err) => {
            setLoadingInvoices(false);
            handleFirestoreError(err, OperationType.LIST, 'recurringInvoices');
          }
        )
      );
    } else {
      setRecurringInvoices([]);
      setLoadingInvoices(false);
    }

    if (allowInspections) {
      setLoadingInspections(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'serviceInspections'), limit(300)),
          (snap) => {
            const list = snap.docs.map(
              (d) => ({ id: d.id, ...(d.data() as Omit<ServiceInspection, 'id'>) })
            );
            list.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
            setServiceInspections(list);
            setLoadingInspections(false);
          },
          (err) => {
            setLoadingInspections(false);
            handleFirestoreError(err, OperationType.LIST, 'serviceInspections');
          }
        )
      );
    } else {
      setServiceInspections([]);
      setLoadingInspections(false);
    }

    if (allowSupport) {
      setLoadingSupport(true);
      setLoadingSupportClients(true);
      unsubscribers.push(
        onSnapshot(
          query(
            collection(db, 'supportLogs'),
            orderBy('date', 'desc'),
            limit(supportLogsLimit + 1)
          ),
          (snap) => {
            setHasMoreSupportLogs(snap.docs.length > supportLogsLimit);
            const list = snap.docs.slice(0, supportLogsLimit).map(
              (d) => ({ id: d.id, ...(d.data() as Omit<SupportLog, 'id'>) })
            );
            list.sort((a, b) => {
              const dateCmp = b.date.localeCompare(a.date);
              if (dateCmp !== 0) return dateCmp;
              const timeCmp = (b.startTime || '').localeCompare(a.startTime || '');
              if (timeCmp !== 0) return timeCmp;
              return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
            });
            setSupportLogs(list);
            setLoadingSupport(false);
          },
          (err) => {
            setLoadingSupport(false);
            handleFirestoreError(err, OperationType.LIST, 'supportLogs');
          }
        )
      );

      unsubscribers.push(
        onSnapshot(
          collection(db, 'supportClients'),
          (snap) => {
            const list = snap.docs.map(
              (d) => ({ id: d.id, ...(d.data() as Omit<SupportClient, 'id'>) })
            );
            list.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
            setSupportClients(list);
            setLoadingSupportClients(false);

            if (list.length > 0) {
              try {
                localStorage.setItem(CLIENTS_BOOTSTRAPPED_KEY, '1');
              } catch {
                // ignore storage errors
              }
              return;
            }

            // First-time bootstrap of default support clients (Rockwell, Colgate)
            let alreadyBootstrapped = false;
            try {
              alreadyBootstrapped = localStorage.getItem(CLIENTS_BOOTSTRAPPED_KEY) === '1';
            } catch {
              alreadyBootstrapped = false;
            }
            if (!alreadyBootstrapped && canManageSupportClients && !defaultClientsSeedAttemptedRef.current) {
              defaultClientsSeedAttemptedRef.current = true;
              const batch = writeBatch(db);
              for (const raw of DEFAULT_SUPPORT_CLIENTS) {
                const clientId = clientNameToId(raw.name);
                batch.set(doc(db, 'supportClients', clientId), {
                  ...sanitizeSupportClient(raw),
                  ownerId: user.uid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
              batch
                .commit()
                .then(() => {
                  try {
                    localStorage.setItem(CLIENTS_BOOTSTRAPPED_KEY, '1');
                  } catch {
                    // ignore
                  }
                })
                .catch(() => {
                  // ignore silent bootstrap errors
                });
            }
          },
          (err) => {
            setLoadingSupportClients(false);
            handleFirestoreError(err, OperationType.LIST, 'supportClients');
          }
        )
      );
    } else {
      setSupportLogs([]);
      setSupportClients([]);
      setLoadingSupport(false);
      setLoadingSupportClients(false);
    }

    if (allowSales) {
      setLoadingSalesOffers(true);
      setLoadingOfferCatalog(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'salesOffers'), limit(300)),
          (snap) => {
            const list = snap.docs.map((d) =>
              mergeOfferPrivateData(
                { id: d.id, ...(d.data() as Omit<SalesOffer, 'id'>) },
                null,
                null,
                {
                  canViewPricing: canViewOffersPricing,
                  canViewMargins: canViewOffersMargins,
                }
              )
            );
            list.sort((a, b) => {
              const dateCmp = b.documentDate.localeCompare(a.documentDate);
              if (dateCmp !== 0) return dateCmp;
              return (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0);
            });
            setRawSalesOffers(list);
            setLoadingSalesOffers(false);

            if (canViewOffersPricing && list.length > 0) {
              const toFetch = list.filter((offer) => {
                const stamp = String(offer.updatedAt?.toMillis?.() || 0);
                return fetchedOfferPricingStampRef.current[offer.id] !== stamp;
              });
              if (toFetch.length > 0) {
                const invalidIds = toFetch.map((o) => o.id);
                setOfferPricingById((prev) => {
                  let changed = false;
                  const next = { ...prev };
                  for (const id of invalidIds) {
                    if (id in next) {
                      delete next[id];
                      changed = true;
                    }
                  }
                  return changed ? next : prev;
                });

                void Promise.all(
                  toFetch.map(async (offer) => {
                    const stamp = String(offer.updatedAt?.toMillis?.() || 0);
                    fetchedOfferPricingStampRef.current[offer.id] = stamp;
                    try {
                      const pSnap = await getDoc(
                        doc(db, 'salesOffers', offer.id, 'privateFinancials', 'pricing')
                      );
                      if (!canViewOffersPricing || fetchedOfferPricingStampRef.current[offer.id] !== stamp) {
                        return null;
                      }
                      return pSnap.exists()
                        ? ([offer.id, pSnap.data() as SalesOfferPrivatePricing] as const)
                        : null;
                    } catch {
                      return null;
                    }
                  })
                ).then((entries) => {
                  if (!canViewOffersPricing) return;
                  const updates: Record<string, SalesOfferPrivatePricing> = {};
                  for (const entry of entries) {
                    if (entry) updates[entry[0]] = entry[1];
                  }
                  setOfferPricingById((prev) => {
                    const next = { ...prev };
                    for (const id of invalidIds) {
                      delete next[id];
                    }
                    return { ...next, ...updates };
                  });
                });
              }
            }
          },
          (err) => {
            setLoadingSalesOffers(false);
            handleFirestoreError(err, OperationType.LIST, 'salesOffers');
          }
        )
      );

      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'offerCatalog'), limit(400)),
          (snap) => {
            const list = snap.docs.map((d) =>
              mergeCatalogPrivatePricing(
                { id: d.id, ...(d.data() as Omit<OfferCatalogItem, 'id'>) },
                null,
                canViewOffersPricing
              )
            );
            list.sort((a, b) => {
              const catCmp = a.category.localeCompare(b.category, 'pl');
              if (catCmp !== 0) return catCmp;
              return a.symbol.localeCompare(b.symbol, 'pl');
            });
            setRawOfferCatalog(list);
            setLoadingOfferCatalog(false);

            if (canViewOffersPricing && list.length > 0) {
              const toFetch = list.filter((item) => {
                const stamp = String(item.updatedAt?.toMillis?.() || 0);
                return fetchedCatalogPricingStampRef.current[item.id] !== stamp;
              });
              if (toFetch.length > 0) {
                void Promise.all(
                  toFetch.map(async (item) => {
                    const stamp = String(item.updatedAt?.toMillis?.() || 0);
                    fetchedCatalogPricingStampRef.current[item.id] = stamp;
                    try {
                      const pSnap = await getDoc(
                        doc(db, 'offerCatalog', item.id, 'privateFinancials', 'pricing')
                      );
                      return pSnap.exists()
                        ? ([item.id, pSnap.data() as OfferCatalogPrivatePricing] as const)
                        : null;
                    } catch {
                      return null;
                    }
                  })
                ).then((entries) => {
                  const updates: Record<string, OfferCatalogPrivatePricing> = {};
                  for (const entry of entries) {
                    if (entry) updates[entry[0]] = entry[1];
                  }
                  if (Object.keys(updates).length > 0) {
                    setCatalogPricingById((prev) => ({ ...prev, ...updates }));
                  }
                });
              }
            }

            if (list.length > 0) {
              try {
                localStorage.setItem(CATALOG_BOOTSTRAPPED_KEY, '1');
              } catch {
                // ignore storage errors
              }
              return;
            }

            // First-time bootstrap of default ADD CCTV/Hikvision product catalog
            let alreadyBootstrapped = false;
            try {
              alreadyBootstrapped = localStorage.getItem(CATALOG_BOOTSTRAPPED_KEY) === '1';
            } catch {
              alreadyBootstrapped = false;
            }
            if (!alreadyBootstrapped && canManageCatalog && !defaultCatalogSeedAttemptedRef.current) {
              defaultCatalogSeedAttemptedRef.current = true;
              const batch = writeBatch(db);
              for (const raw of DEFAULT_OFFER_CATALOG_ITEMS) {
                const clean = sanitizeOfferCatalogItem(raw);
                const ref = doc(collection(db, 'offerCatalog'));
                batch.set(ref, {
                  ownerId: user.uid,
                  category: clean.category,
                  symbol: clean.symbol,
                  description: clean.description,
                  manufacturer: clean.manufacturer,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                if (canViewOffersPricing) {
                  batch.set(doc(db, 'offerCatalog', ref.id, 'privateFinancials', 'pricing'), {
                    ownerId: user.uid,
                    itemId: ref.id,
                    unitPriceNet: clean.unitPriceNet,
                    updatedAt: serverTimestamp(),
                  });
                }
              }
              batch
                .commit()
                .then(() => {
                  try {
                    localStorage.setItem(CATALOG_BOOTSTRAPPED_KEY, '1');
                  } catch {
                    // ignore
                  }
                })
                .catch(() => {
                  // ignore silent bootstrap errors
                });
            }
          },
          (err) => {
            setLoadingOfferCatalog(false);
            handleFirestoreError(err, OperationType.LIST, 'offerCatalog');
          }
        )
      );
    } else {
      setRawSalesOffers([]);
      setRawOfferCatalog([]);
      setOfferPricingById({});
      setOfferMarginsById({});
      setCatalogPricingById({});
      setLoadingSalesOffers(false);
      setLoadingOfferCatalog(false);
    }

    if (allowCompanies) {
      setLoadingCompanies(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'companies'), limit(300)),
          (snap) => {
            const list = snap.docs.map(
              (d) => ({ id: d.id, ...(d.data() as Omit<CompanyRecord, 'id'>) })
            );
            list.sort((a, b) => a.companyName.localeCompare(b.companyName, 'pl'));
            setCompanies(list);
            setLoadingCompanies(false);

            if (list.length > 0) {
              try {
                localStorage.setItem(COMPANIES_BOOTSTRAPPED_KEY, '1');
              } catch {
                // ignore storage errors
              }
              return;
            }

            if (canCreateCompanies && !defaultCompaniesSeedAttemptedRef.current) {
              let alreadyBootstrapped = false;
              try {
                alreadyBootstrapped = localStorage.getItem(COMPANIES_BOOTSTRAPPED_KEY) === '1';
              } catch {
                alreadyBootstrapped = false;
              }
              if (!alreadyBootstrapped) {
                defaultCompaniesSeedAttemptedRef.current = true;
                const batch = writeBatch(db);
                for (const raw of SAMPLE_B2B_COMPANY_DEFINITIONS) {
                  const { id: compDocId, ...companyData } = raw;
                  batch.set(doc(db, 'companies', compDocId), {
                    ...sanitizeCompanyRecord(companyData),
                    ownerId: user.uid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                }
                batch
                  .commit()
                  .then(() => {
                    try {
                      localStorage.setItem(COMPANIES_BOOTSTRAPPED_KEY, '1');
                    } catch {
                      // ignore
                    }
                  })
                  .catch(() => {
                    // ignore silent bootstrap errors
                  });
              }
            }
          },
          (err) => {
            setLoadingCompanies(false);
            handleFirestoreError(err, OperationType.LIST, 'companies');
          }
        )
      );
    } else {
      setCompanies([]);
      setLoadingCompanies(false);
    }

    if (allowPackages) {
      setLoadingPackages(true);
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'foreignPackages'), orderBy('shipmentDate', 'desc'), limit(500)),
          (snap) => {
            const list = snap.docs.map(
              (d) => ({ id: d.id, ...(d.data() as Omit<ForeignPackage, 'id'>) })
            );
            setForeignPackages(list);
            setLoadingPackages(false);
          },
          (err) => {
            setLoadingPackages(false);
            handleFirestoreError(err, OperationType.LIST, 'foreignPackages');
          }
        )
      );
    } else {
      setForeignPackages([]);
      setLoadingPackages(false);
    }

    return () => {
      unsubscribers.forEach((fn) => fn());
    };
  }, [
    authReady,
    user,
    canAccessWorkspace,
    allowHikvision,
    allowInvoices,
    allowInspections,
    allowSupport,
    allowSales,
    allowCompanies,
    allowPackages,
    allowScheduler,
    canCreateCompanies,
    canManageSupportClients,
    canManageCatalog,
    canViewOffersPricing,
    canViewOffersMargins,
    supportLogsLimit,
  ]);

  const loadMoreSupportLogs = useCallback(() => {
    setSupportLogsLimit((prev) => Math.min(2000, prev + 200));
  }, []);

  const saveBackgroundReminderSettings = useCallback(
    async (next: BackgroundReminderSettings) => {
      if (!user || !allowScheduler) {
        throw new Error('Brak uprawnień do zarządzania harmonogramem raportów (admin.manage_scheduler).');
      }
      const cleanRecipient = String(next.recipientEmail || '').trim().slice(0, 160);
      const cleanCc = String(next.ccEmail || '').trim().slice(0, 160);
      if (cleanRecipient && !EMAIL_RE.test(cleanRecipient)) {
        throw new Error('Podaj poprawny adres e-mail odbiorcy.');
      }
      if (cleanCc && !EMAIL_RE.test(cleanCc)) {
        throw new Error('Podaj poprawny adres DW (CC) lub pozostaw pole puste.');
      }
      const payload = {
        enabled: Boolean(next.enabled),
        recipientEmail: cleanRecipient,
        ccEmail: cleanCc,
        intervalHours: Math.round(clampNumber(next.intervalHours, 1, 168, 24)),
        sendHourLocal: Math.round(clampNumber(next.sendHourLocal, 0, 23, 8)),
        includeFleet: Boolean(next.includeFleet),
        includeInvoices: Boolean(next.includeInvoices),
        includeInspections: Boolean(next.includeInspections),
        includeHikvision: Boolean(next.includeHikvision),
        includeSupportCalls: Boolean(next.includeSupportCalls),
        includeContracts: next.includeContracts !== false,
        contractReminderThresholds: Array.isArray(next.contractReminderThresholds) && next.contractReminderThresholds.length > 0
          ? Array.from(new Set(next.contractReminderThresholds.map((n) => Math.round(clampNumber(n, 1, 365, 30))))).sort((a, b) => b - a).slice(0, 8)
          : [90, 60, 30, 7],
        lastDispatchedAt: String(next.lastDispatchedAt || '').slice(0, 40),
      };
      const ref = doc(db, 'moduleSettings', 'backgroundReminders');
      try {
        if (backgroundSettingsExists) {
          await updateDoc(ref, {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        recordAuditEvent(user, {
          module: 'settings',
          action: 'update',
          entityId: 'backgroundReminders',
          entityLabel: 'Przypomnienia e-mail w tle',
          summary: `${payload.enabled ? 'Włączono' : 'Wyłączono'} harmonogram przypomnień w tle (${payload.recipientEmail || 'brak adresu'}, godz. ${String(payload.sendHourLocal).padStart(2, '0')}:00).`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'moduleSettings/backgroundReminders');
      }
    },
    [user, allowScheduler, backgroundSettingsExists]
  );

  // --------------------------------------------------------------------------
  // Hikvision Orders (HikOrder) CRUD & Shared Module Settings
  // --------------------------------------------------------------------------

  const createHikvisionOrder = useCallback(
    async (input: HikvisionOrderCreateInput): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.hikvision.create) {
        throw new Error('Brak uprawnień do tworzenia zamówień Hikvision.');
      }
      const zdNumber = sanitizeHikOrderText(input.zdNumber, 80);
      if (!zdNumber) throw new Error('Wpisz numer ZD.');
      const offerCode = sanitizeHikOrderText(input.offerCode, 80);
      const note = sanitizeHikOrderText(input.note, 200);
      const companyId = sanitizeCompanyId(input.companyId);
      try {
        const ref = await addDoc(collection(db, 'hikvisionOrders'), {
          ownerId: user.uid,
          companyId,
          zdNumber,
          note,
          offerCode,
          offerSavedOnServer: false,
          pricesUpdatedInZd: false,
          acceptedOnHik: false,
          acceptedOnHikAt: null,
          sapNumber: '',
          sapAddedToZd: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'hikvisionOrders');
      }
    },
    [user, effectivePermissions]
  );

  const patchHikvisionOrder = useCallback(
    async (orderId: string, patch: HikvisionOrderPatch) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.hikvision.edit) {
        throw new Error('Brak uprawnień do edycji zamówień Hikvision.');
      }
      const existingOrder = hikvisionOrders.find((o) => o.id === orderId);
      const docRef = doc(db, 'hikvisionOrders', orderId);

      // Migrate legacy document seamlessly if edited
      if (existingOrder?._legacy) {
        const nextAccepted =
          typeof patch.acceptedOnHik === 'boolean'
            ? patch.acceptedOnHik
            : existingOrder.acceptedOnHik;
        const migrated = {
          ownerId: existingOrder.ownerId || user.uid,
          companyId:
            typeof patch.companyId === 'string'
              ? sanitizeCompanyId(patch.companyId)
              : sanitizeCompanyId(existingOrder.companyId),
          zdNumber:
            typeof patch.zdNumber === 'string' && patch.zdNumber.trim()
              ? sanitizeHikOrderText(patch.zdNumber, 80)
              : existingOrder.zdNumber || 'ZD',
          note:
            typeof patch.note === 'string'
              ? sanitizeHikOrderText(patch.note, 200)
              : existingOrder.note,
          offerCode:
            typeof patch.offerCode === 'string'
              ? sanitizeHikOrderText(patch.offerCode, 80)
              : existingOrder.offerCode,
          offerSavedOnServer:
            typeof patch.offerSavedOnServer === 'boolean'
              ? patch.offerSavedOnServer
              : existingOrder.offerSavedOnServer,
          pricesUpdatedInZd:
            typeof patch.pricesUpdatedInZd === 'boolean'
              ? patch.pricesUpdatedInZd
              : existingOrder.pricesUpdatedInZd,
          acceptedOnHik: nextAccepted,
          acceptedOnHikAt: nextAccepted ? serverTimestamp() : null,
          sapNumber:
            typeof patch.sapNumber === 'string'
              ? sanitizeHikOrderText(patch.sapNumber, 80)
              : existingOrder.sapNumber,
          sapAddedToZd:
            typeof patch.sapAddedToZd === 'boolean'
              ? patch.sapAddedToZd
              : existingOrder.sapAddedToZd,
          createdAt: existingOrder.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        try {
          await setDoc(docRef, migrated);
          return;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `hikvisionOrders/${orderId}`);
        }
      }

      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (typeof patch.companyId === 'string') {
        payload.companyId = sanitizeCompanyId(patch.companyId);
      }
      if (typeof patch.zdNumber === 'string' && patch.zdNumber.trim()) {
        payload.zdNumber = sanitizeHikOrderText(patch.zdNumber, 80);
      }
      if (typeof patch.note === 'string') {
        payload.note = sanitizeHikOrderText(patch.note, 200);
      }
      if (typeof patch.offerCode === 'string') {
        payload.offerCode = sanitizeHikOrderText(patch.offerCode, 80);
      }
      if (typeof patch.offerSavedOnServer === 'boolean') {
        payload.offerSavedOnServer = patch.offerSavedOnServer;
      }
      if (typeof patch.pricesUpdatedInZd === 'boolean') {
        payload.pricesUpdatedInZd = patch.pricesUpdatedInZd;
      }
      if (typeof patch.acceptedOnHik === 'boolean') {
        payload.acceptedOnHik = patch.acceptedOnHik;
        payload.acceptedOnHikAt = patch.acceptedOnHik ? serverTimestamp() : null;
      }
      if (typeof patch.sapNumber === 'string') {
        payload.sapNumber = sanitizeHikOrderText(patch.sapNumber, 80);
      }
      if (typeof patch.sapAddedToZd === 'boolean') {
        payload.sapAddedToZd = patch.sapAddedToZd;
      }

      try {
        await updateDoc(docRef, payload);

        // Live-sync public read-only tracker if an external tracking link is active for this order
        if (existingOrder?.publicTrackingToken) {
          const mergedOrder = {
            zdNumber:
              typeof patch.zdNumber === 'string' && patch.zdNumber.trim()
                ? sanitizeHikOrderText(patch.zdNumber, 80)
                : existingOrder.zdNumber,
            offerCode:
              typeof patch.offerCode === 'string'
                ? sanitizeHikOrderText(patch.offerCode, 80)
                : existingOrder.offerCode,
            acceptedOnHik:
              typeof patch.acceptedOnHik === 'boolean'
                ? patch.acceptedOnHik
                : existingOrder.acceptedOnHik,
            sapNumber:
              typeof patch.sapNumber === 'string'
                ? sanitizeHikOrderText(patch.sapNumber, 80)
                : existingOrder.sapNumber,
            sapAddedToZd:
              typeof patch.sapAddedToZd === 'boolean'
                ? patch.sapAddedToZd
                : existingOrder.sapAddedToZd,
          };
          const trackerState = computePublicOrderTrackerState(mergedOrder);
          updateDoc(doc(db, 'publicOrderTrackers', existingOrder.publicTrackingToken), {
            zdNumber: mergedOrder.zdNumber,
            ...trackerState,
            updatedAt: serverTimestamp(),
          }).catch(() => {
            // Tracker may have been revoked separately
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `hikvisionOrders/${orderId}`);
      }
    },
    [user, effectivePermissions, hikvisionOrders]
  );

  const enablePublicOrderTracking = useCallback(
    async (order: HikvisionOrder, publicLabel?: string): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManagePublicTracking) {
        throw new Error('Brak uprawnień do zarządzania publicznymi linkami śledzenia.');
      }
      const cleanLabel = sanitizeHikOrderText(
        publicLabel !== undefined ? publicLabel : '',
        200
      );
      const trackerState = computePublicOrderTrackerState(order);

      // Update existing tracker if already active
      if (order.publicTrackingToken) {
        try {
          await updateDoc(doc(db, 'publicOrderTrackers', order.publicTrackingToken), {
            zdNumber: order.zdNumber,
            publicLabel: cleanLabel,
            ...trackerState,
            active: true,
            updatedAt: serverTimestamp(),
          });
          return order.publicTrackingToken;
        } catch {
          // If document was deleted, fall through to create a fresh token
        }
      }

      const token = generatePublicTrackingToken();
      try {
        await setDoc(doc(db, 'publicOrderTrackers', token), {
          ownerId: user.uid,
          orderId: order.id,
          zdNumber: sanitizeHikOrderText(order.zdNumber, 80) || 'ZD',
          publicLabel: cleanLabel,
          ...trackerState,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'hikvisionOrders', order.id), {
          publicTrackingToken: token,
          updatedAt: serverTimestamp(),
        });
        return token;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `publicOrderTrackers/${token}`);
      }
    },
    [user, effectivePermissions]
  );

  const revokePublicOrderTracking = useCallback(
    async (order: HikvisionOrder) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManagePublicTracking) {
        throw new Error('Brak uprawnień do unieważniania publicznych linków śledzenia.');
      }
      const token = order.publicTrackingToken;
      try {
        if (token) {
          await deleteDoc(doc(db, 'publicOrderTrackers', token));
        }
        await updateDoc(doc(db, 'hikvisionOrders', order.id), {
          publicTrackingToken: '',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `publicOrderTrackers/${token || order.id}`);
      }
    },
    [user, effectivePermissions]
  );

  const deleteHikvisionOrder = useCallback(
    async (orderId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.hikvision.delete) {
        throw new Error('Brak uprawnień do usuwania zamówień Hikvision.');
      }
      const existingOrder = hikvisionOrders.find((o) => o.id === orderId);
      try {
        if (existingOrder?.publicTrackingToken) {
          await deleteDoc(doc(db, 'publicOrderTrackers', existingOrder.publicTrackingToken)).catch(
            () => {}
          );
        }
        await deleteDoc(doc(db, 'hikvisionOrders', orderId));
        recordAuditEvent(user, {
          module: 'hikvision',
          action: 'delete',
          entityId: orderId,
          entityLabel: existingOrder?.zdNumber || orderId,
          summary: `Usunięto zamówienie Hikvision ${existingOrder?.zdNumber || orderId}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `hikvisionOrders/${orderId}`);
      }
    },
    [user, effectivePermissions, hikvisionOrders]
  );

  const saveHikvisionSettings = useCallback(
    async (next: HikvisionSettings) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.hikvision.edit) {
        throw new Error('Brak uprawnień do edycji ustawień modułu Hikvision.');
      }
      const clean = sanitizeHikvisionSettings(next);
      const ref = doc(db, 'moduleSettings', 'hikvision');
      try {
        if (hikvisionSettingsExists) {
          await updateDoc(ref, {
            bossEmail: clean.bossEmail,
            hikPortalUrl: clean.hikPortalUrl,
            reminderIntervalHours: clean.reminderIntervalHours,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: user.uid,
            bossEmail: clean.bossEmail,
            hikPortalUrl: clean.hikPortalUrl,
            reminderIntervalHours: clean.reminderIntervalHours,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'moduleSettings/hikvision');
      }
    },
    [user, effectivePermissions, hikvisionSettingsExists]
  );

  const seedSampleHikvisionOrders = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.hikvision.create) {
      throw new Error('Brak uprawnień do tworzenia zamówień Hikvision.');
    }
    const existingNums = new Set(hikvisionOrders.map((o) => o.zdNumber.toUpperCase()));
    const samples = buildSampleHikvisionOrders().filter(
      (o) => !existingNums.has(o.zdNumber.toUpperCase())
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const ref = doc(collection(db, 'hikvisionOrders'));
        batch.set(ref, {
          ownerId: user.uid,
          companyId: sanitizeCompanyId(raw.companyId),
          zdNumber: sanitizeHikOrderText(raw.zdNumber, 80),
          note: sanitizeHikOrderText(raw.note, 200),
          offerCode: sanitizeHikOrderText(raw.offerCode, 80),
          offerSavedOnServer: Boolean(raw.offerSavedOnServer),
          pricesUpdatedInZd: Boolean(raw.pricesUpdatedInZd),
          acceptedOnHik: Boolean(raw.acceptedOnHik),
          acceptedOnHikAt: null,
          sapNumber: sanitizeHikOrderText(raw.sapNumber, 80),
          sapAddedToZd: Boolean(raw.sapAddedToZd),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'hikvisionOrders');
    }
  }, [user, effectivePermissions, hikvisionOrders]);

  // --------------------------------------------------------------------------
  // Recurring & Service Invoices CRUD
  // --------------------------------------------------------------------------

  const syncContractPrivateAmount = useCallback(
    async (
      colName: 'recurringInvoices' | 'serviceInspections',
      parentId: string,
      ownerUid: string,
      amountNetPln: number
    ) => {
      if (effectivePermissions && !effectivePermissions.canViewContractsFinance) return;
      try {
        await setDoc(doc(db, colName, parentId, 'privateFinancials', 'amounts'), {
          ownerId: ownerUid,
          parentId,
          amountNetPln: Math.round(clampNumber(amountNetPln, 0, 10000000, 0) * 100) / 100,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn(`Phase B dual-write ${colName}/privateFinancials skipped:`, err);
      }
    },
    [effectivePermissions]
  );

  const createRecurringInvoice = useCallback(
    async (formData: RecurringInvoiceFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.invoices.create) {
        throw new Error('Brak uprawnień do tworzenia dokumentów okresowych.');
      }
      const clean = sanitizeRecurringInvoice(formData);
      if (effectivePermissions && !effectivePermissions.canViewContractsFinance) {
        clean.netAmountPln = 0;
      }
      try {
        const ref = await addDoc(collection(db, 'recurringInvoices'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await syncContractPrivateAmount('recurringInvoices', ref.id, user.uid, clean.netAmountPln);
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'recurringInvoices');
      }
    },
    [user, effectivePermissions, syncContractPrivateAmount]
  );

  const updateRecurringInvoice = useCallback(
    async (invoiceId: string, formData: RecurringInvoiceFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.invoices.edit) {
        throw new Error('Brak uprawnień do edycji dokumentów okresowych.');
      }
      const existingInv = recurringInvoices.find((i) => i.id === invoiceId);
      const clean = sanitizeRecurringInvoice(formData);
      if (effectivePermissions && !effectivePermissions.canViewContractsFinance && existingInv) {
        clean.netAmountPln = existingInv.netAmountPln;
      }
      try {
        await updateDoc(doc(db, 'recurringInvoices', invoiceId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
        await syncContractPrivateAmount(
          'recurringInvoices',
          invoiceId,
          existingInv?.ownerId || user.uid,
          clean.netAmountPln
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `recurringInvoices/${invoiceId}`);
      }
    },
    [user, effectivePermissions, recurringInvoices, syncContractPrivateAmount]
  );

  const markInvoiceIssued = useCallback(
    async (params: {
      invoice: RecurringInvoice;
      issuedDate: string;
      invoiceNumber: string;
      customNextDueDate?: string;
    }) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.invoices.edit) {
        throw new Error('Brak uprawnień do edycji dokumentów okresowych.');
      }
      const issuedDate = safeDate(params.issuedDate, getTodayIso());
      const months = getCycleMonths(params.invoice.billingCycle);
      const nextDueDate = params.customNextDueDate
        ? safeDate(params.customNextDueDate, addMonthsIso(issuedDate, months))
        : addMonthsIso(params.invoice.nextDueDate, months);

      try {
        await updateDoc(doc(db, 'recurringInvoices', params.invoice.id), {
          lastIssuedDate: issuedDate,
          nextDueDate,
          lastInvoiceNumber: String(params.invoiceNumber || '').trim().slice(0, 60),
          updatedAt: serverTimestamp(),
        });
        recordAuditEvent(user, {
          module: 'invoices',
          action: 'status_change',
          entityId: params.invoice.id,
          entityLabel: `${params.invoice.clientName} — ${params.invoice.title}`,
          summary: `Oznaczono fakturę ${params.invoiceNumber || '(bez nr)'} jako wystawioną (${issuedDate}); kolejny termin: ${nextDueDate}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `recurringInvoices/${params.invoice.id}`);
      }
    },
    [user, effectivePermissions]
  );

  const deleteRecurringInvoice = useCallback(
    async (invoiceId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.invoices.delete) {
        throw new Error('Brak uprawnień do usuwania dokumentów okresowych.');
      }
      const existingInv = recurringInvoices.find((i) => i.id === invoiceId);
      try {
        await deleteDoc(doc(db, 'recurringInvoices', invoiceId));
        await deleteDoc(doc(db, 'recurringInvoices', invoiceId, 'privateFinancials', 'amounts')).catch(
          () => {}
        );
        recordAuditEvent(user, {
          module: 'invoices',
          action: 'delete',
          entityId: invoiceId,
          entityLabel: existingInv ? `${existingInv.clientName} — ${existingInv.title}` : invoiceId,
          summary: `Usunięto harmonogram faktury ${existingInv?.title || invoiceId}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `recurringInvoices/${invoiceId}`);
      }
    },
    [user, effectivePermissions, recurringInvoices]
  );

  const seedSampleInvoices = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.invoices.create) {
      throw new Error('Brak uprawnień do tworzenia dokumentów okresowych.');
    }
    const existingKeys = new Set(
      recurringInvoices.map((i) => `${i.clientName.toLowerCase()}|${i.title.toLowerCase()}`)
    );
    const samples = buildSampleRecurringInvoices().filter(
      (i) => !existingKeys.has(`${i.clientName.toLowerCase()}|${i.title.toLowerCase()}`)
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const ref = doc(collection(db, 'recurringInvoices'));
        batch.set(ref, {
          ...sanitizeRecurringInvoice(raw),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'recurringInvoices');
    }
  }, [user, effectivePermissions, recurringInvoices]);

  // --------------------------------------------------------------------------
  // Service Inspections CRUD
  // --------------------------------------------------------------------------

  const createServiceInspection = useCallback(
    async (formData: ServiceInspectionFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.inspections.create) {
        throw new Error('Brak uprawnień do tworzenia przeglądów serwisowych.');
      }
      const clean = sanitizeServiceInspection(formData);
      if (effectivePermissions && !effectivePermissions.canViewContractsFinance) {
        clean.priceNetPln = 0;
      }
      try {
        const ref = await addDoc(collection(db, 'serviceInspections'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await syncContractPrivateAmount('serviceInspections', ref.id, user.uid, clean.priceNetPln);
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'serviceInspections');
      }
    },
    [user, effectivePermissions, syncContractPrivateAmount]
  );

  const updateServiceInspection = useCallback(
    async (inspectionId: string, formData: ServiceInspectionFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.inspections.edit) {
        throw new Error('Brak uprawnień do edycji przeglądów serwisowych.');
      }
      const existingInsp = serviceInspections.find((s) => s.id === inspectionId);
      const clean = sanitizeServiceInspection(formData);
      if (effectivePermissions && !effectivePermissions.canViewContractsFinance && existingInsp) {
        clean.priceNetPln = existingInsp.priceNetPln;
      }
      try {
        await updateDoc(doc(db, 'serviceInspections', inspectionId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
        await syncContractPrivateAmount(
          'serviceInspections',
          inspectionId,
          existingInsp?.ownerId || user.uid,
          clean.priceNetPln
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `serviceInspections/${inspectionId}`);
      }
    },
    [user, effectivePermissions, serviceInspections, syncContractPrivateAmount]
  );

  const markInspectionCompleted = useCallback(
    async (params: {
      inspection: ServiceInspection;
      completedDate: string;
      noteAppend?: string;
    }) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.inspections.edit) {
        throw new Error('Brak uprawnień do oznaczania wykonania przeglądów.');
      }
      const completedDate = safeDate(params.completedDate, getTodayIso());
      const isOneTime = params.inspection.intervalMonths === 0;
      const nextDueDate = isOneTime
        ? completedDate
        : addMonthsIso(completedDate, params.inspection.intervalMonths);
      const nextStatus = isOneTime ? 'completed_once' : 'active';
      const updatedNotes = params.noteAppend?.trim()
        ? `${params.inspection.notes ? `${params.inspection.notes}\n` : ''}[${completedDate}] ${params.noteAppend.trim()}`.slice(
            0,
            1000
          )
        : params.inspection.notes;

      try {
        await updateDoc(doc(db, 'serviceInspections', params.inspection.id), {
          lastCompletedDate: completedDate,
          nextDueDate,
          status: nextStatus,
          notes: updatedNotes,
          updatedAt: serverTimestamp(),
        });
        recordAuditEvent(user, {
          module: 'inspections',
          action: 'status_change',
          entityId: params.inspection.id,
          entityLabel: `${params.inspection.clientName} — ${params.inspection.systemScope}`,
          summary: `Zarejestrowano wykonanie przeglądu (${completedDate}); kolejny termin: ${isOneTime ? 'jednorazowy' : nextDueDate}.`,
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `serviceInspections/${params.inspection.id}`
        );
      }
    },
    [user, effectivePermissions]
  );

  const deleteServiceInspection = useCallback(
    async (inspectionId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.inspections.delete) {
        throw new Error('Brak uprawnień do usuwania przeglądów serwisowych.');
      }
      const existingInsp = serviceInspections.find((s) => s.id === inspectionId);
      try {
        await deleteDoc(doc(db, 'serviceInspections', inspectionId));
        await deleteDoc(
          doc(db, 'serviceInspections', inspectionId, 'privateFinancials', 'amounts')
        ).catch(() => {});
        recordAuditEvent(user, {
          module: 'inspections',
          action: 'delete',
          entityId: inspectionId,
          entityLabel: existingInsp
            ? `${existingInsp.clientName} — ${existingInsp.systemScope}`
            : inspectionId,
          summary: `Usunięto przegląd serwisowy (${existingInsp?.clientName || inspectionId}).`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `serviceInspections/${inspectionId}`);
      }
    },
    [user, effectivePermissions, serviceInspections]
  );

  const seedSampleInspections = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.inspections.create) {
      throw new Error('Brak uprawnień do tworzenia przeglądów serwisowych.');
    }
    const existingKeys = new Set(
      serviceInspections.map((s) => `${s.clientName.toLowerCase()}|${s.systemScope.toLowerCase()}`)
    );
    const samples = buildSampleServiceInspections().filter(
      (s) => !existingKeys.has(`${s.clientName.toLowerCase()}|${s.systemScope.toLowerCase()}`)
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const ref = doc(collection(db, 'serviceInspections'));
        batch.set(ref, {
          ...sanitizeServiceInspection(raw),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'serviceInspections');
    }
  }, [user, effectivePermissions, serviceInspections]);

  // --------------------------------------------------------------------------
  // Support Hours Log CRUD
  // --------------------------------------------------------------------------

  const createSupportLog = useCallback(
    async (formData: SupportLogFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.support.create) {
        throw new Error('Brak uprawnień do tworzenia wpisów w module Support.');
      }
      const clean = sanitizeSupportLog(formData);
      try {
        const ref = await addDoc(collection(db, 'supportLogs'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'supportLogs');
      }
    },
    [user, effectivePermissions]
  );

  const updateSupportLog = useCallback(
    async (logId: string, formData: SupportLogFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.support.edit) {
        throw new Error('Brak uprawnień do edycji wpisów w module Support.');
      }
      const clean = sanitizeSupportLog(formData);
      try {
        await updateDoc(doc(db, 'supportLogs', logId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supportLogs/${logId}`);
      }
    },
    [user, effectivePermissions]
  );

  const updateSupportLogStatus = useCallback(
    async (logId: string, status: SupportLogStatus) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.support.edit) {
        throw new Error('Brak uprawnień do zmiany statusu zgłoszeń w module Support.');
      }
      try {
        await updateDoc(doc(db, 'supportLogs', logId), {
          status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supportLogs/${logId}`);
      }
    },
    [user, effectivePermissions]
  );

  const deleteSupportLog = useCallback(
    async (logId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.support.delete) {
        throw new Error('Brak uprawnień do usuwania wpisów w module Support.');
      }
      try {
        await deleteDoc(doc(db, 'supportLogs', logId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `supportLogs/${logId}`);
      }
    },
    [user, effectivePermissions]
  );

  const seedSampleSupportLogs = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.support.create) {
      throw new Error('Brak uprawnień do tworzenia wpisów w module Support.');
    }
    const existingRefs = new Set(supportLogs.map((l) => l.ticketRef.toUpperCase()).filter(Boolean));
    const samples = buildSampleSupportLogs(defaultEmployeeName).filter(
      (s) => !s.ticketRef || !existingRefs.has(s.ticketRef.toUpperCase())
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const ref = doc(collection(db, 'supportLogs'));
        batch.set(ref, {
          ...sanitizeSupportLog(raw),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'supportLogs');
    }
  }, [user, effectivePermissions, supportLogs, defaultEmployeeName]);

  // --------------------------------------------------------------------------
  // Support Clients CRUD (dropdown list managed in Settings)
  // --------------------------------------------------------------------------

  const createSupportClient = useCallback(
    async (formData: SupportClientFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManageSupportClients) {
        throw new Error('Brak uprawnień do edycji słownika klientów supportu.');
      }
      const clean = sanitizeSupportClient(formData);
      if (!clean.name) throw new Error('Podaj nazwę klienta.');
      const duplicate = supportClients.some(
        (c) => c.name.trim().toLowerCase() === clean.name.toLowerCase()
      );
      if (duplicate) {
        throw new Error(`Klient "${clean.name}" znajduje się już na liście.`);
      }
      const clientId = clientNameToId(clean.name);
      try {
        await setDoc(doc(db, 'supportClients', clientId), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return clientId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `supportClients/${clientId}`);
      }
    },
    [user, effectivePermissions, supportClients]
  );

  const updateSupportClient = useCallback(
    async (clientId: string, patch: Partial<SupportClientFormData>) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManageSupportClients) {
        throw new Error('Brak uprawnień do edycji słownika klientów supportu.');
      }
      const current = supportClients.find((c) => c.id === clientId);
      if (!current) throw new Error('Nie znaleziono klienta.');
      const clean = sanitizeSupportClient({
        name: patch.name !== undefined ? patch.name : current.name,
        defaultBillingMode:
          patch.defaultBillingMode !== undefined
            ? patch.defaultBillingMode
            : current.defaultBillingMode,
        notes: patch.notes !== undefined ? patch.notes : current.notes,
        active: patch.active !== undefined ? patch.active : current.active,
      });
      if (!clean.name) throw new Error('Nazwa klienta nie może być pusta.');
      try {
        await updateDoc(doc(db, 'supportClients', clientId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supportClients/${clientId}`);
      }
    },
    [user, effectivePermissions, supportClients]
  );

  const deleteSupportClient = useCallback(
    async (clientId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (
        effectivePermissions &&
        (!effectivePermissions.canManageSupportClients || !effectivePermissions.modules.support.delete)
      ) {
        throw new Error('Brak uprawnień do usuwania klientów ze słownika supportu.');
      }
      try {
        await deleteDoc(doc(db, 'supportClients', clientId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `supportClients/${clientId}`);
      }
    },
    [user, effectivePermissions]
  );

  // --------------------------------------------------------------------------
  // Sales Offers & Equipment Catalog CRUD (Handlowcy — Etap 2A Isolation)
  // --------------------------------------------------------------------------

  const fetchOfferPricing = useCallback(
    async (offerId: string): Promise<SalesOfferPrivatePricing | null> => {
      if (!user || !allowSales || !canViewOffersPricing) return null;
      if (offerPricingById[offerId]) return offerPricingById[offerId];
      try {
        const snap = await getDoc(doc(db, 'salesOffers', offerId, 'privateFinancials', 'pricing'));
        if (!snap.exists()) return null;
        const data = snap.data() as SalesOfferPrivatePricing;
        setOfferPricingById((prev) => ({ ...prev, [offerId]: data }));
        return data;
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `salesOffers/${offerId}/privateFinancials/pricing`);
      }
    },
    [user, allowSales, canViewOffersPricing, offerPricingById]
  );

  const fetchOfferMargins = useCallback(
    async (offerId: string): Promise<SalesOfferPrivateMargins | null> => {
      if (!user || !allowSales || !canViewOffersMargins) return null;
      if (offerMarginsById[offerId]) return offerMarginsById[offerId];
      try {
        const snap = await getDoc(doc(db, 'salesOffers', offerId, 'privateFinancials', 'margins'));
        if (!snap.exists()) return null;
        const data = snap.data() as SalesOfferPrivateMargins;
        setOfferMarginsById((prev) => ({ ...prev, [offerId]: data }));
        return data;
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `salesOffers/${offerId}/privateFinancials/margins`);
      }
    },
    [user, allowSales, canViewOffersMargins, offerMarginsById]
  );

  const buildPrivatePricingPayload = (
    offerId: string,
    ownerUid: string,
    clean: ReturnType<typeof sanitizeSalesOffer>
  ) => ({
    ownerId: ownerUid,
    offerId,
    unitPricesByItemId: extractOfferUnitPricesMap(clean.equipmentItems),
    installationMaterialsNet: clean.installationMaterialsNet,
    cablingWorkNet: clean.cablingWorkNet,
    mountingWorkNet: clean.mountingWorkNet,
    commissioningWorkNet: clean.commissioningWorkNet,
    trainingNet: clean.trainingNet,
    designDocsNet: clean.designDocsNet,
    asBuiltDocsNet: clean.asBuiltDocsNet,
    equipmentTotalNet: clean.equipmentTotalNet,
    totalNet: clean.totalNet,
    updatedAt: serverTimestamp(),
  });

  const buildPrivateMarginsPayload = (
    offerId: string,
    ownerUid: string,
    clean: ReturnType<typeof sanitizeSalesOffer>
  ) => ({
    ownerId: ownerUid,
    offerId,
    purchaseCostsMap: extractOfferPurchaseCostsMap(clean.equipmentItems),
    updatedAt: serverTimestamp(),
  });

  const createSalesOffer = useCallback(
    async (formData: SalesOfferFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.sales.create) {
        throw new Error('Brak uprawnień do tworzenia ofert handlowych.');
      }
      const clean = sanitizeSalesOffer(formData);
      const pricingStatus: SalesOfferPricingStatus = canViewOffersPricing ? 'priced' : 'pending_repricing';
      const pricingStatusNote = canViewOffersPricing
        ? ''
        : 'Utworzono zakres techniczny bez wyceny — wymaga uzupełnienia cen.';
      const ref = doc(collection(db, 'salesOffers'));
      try {
        const batch = writeBatch(db);
        batch.set(ref, {
          ...buildOperationalSalesOfferDoc(clean, pricingStatus, pricingStatusNote),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (canViewOffersPricing) {
          batch.set(
            doc(db, 'salesOffers', ref.id, 'privateFinancials', 'pricing'),
            buildPrivatePricingPayload(ref.id, user.uid, clean)
          );
        }
        if (canViewOffersMargins) {
          batch.set(
            doc(db, 'salesOffers', ref.id, 'privateFinancials', 'margins'),
            buildPrivateMarginsPayload(ref.id, user.uid, clean)
          );
        }
        await batch.commit();
        recordAuditEvent(user, {
          module: 'offers',
          action: 'create',
          entityId: ref.id,
          entityLabel: `${clean.refNumber} — ${clean.clientName}`,
          summary: `Utworzono ofertę ${clean.refNumber} dla ${clean.clientName}.`,
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'salesOffers');
      }
    },
    [user, effectivePermissions, canViewOffersPricing, canViewOffersMargins]
  );

  const updateSalesOffer = useCallback(
    async (offerId: string, formData: SalesOfferFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.sales.edit) {
        throw new Error('Brak uprawnień do edycji ofert handlowych.');
      }
      const existingOffer = salesOffers.find((o) => o.id === offerId);
      if (
        existingOffer?.status === 'accepted' &&
        effectivePermissions &&
        !effectivePermissions.canEditAcceptedOffers
      ) {
        throw new Error('Brak uprawnień do edycji zaakceptowanej oferty (ops.edit_accepted_offers).');
      }

      const clean = sanitizeSalesOffer(formData);
      const scopeChanged = existingOffer ? hasOperationalScopeChanged(existingOffer, clean) : false;
      const pricingStatus: SalesOfferPricingStatus = canViewOffersPricing
        ? 'priced'
        : scopeChanged
          ? 'pending_repricing'
          : existingOffer?.pricingStatus || 'priced';
      const pricingStatusNote = canViewOffersPricing
        ? ''
        : scopeChanged
          ? 'Zakres techniczny lub ilości zmodyfikowane bez uprawnień do cen — wymaga aktualizacji wyceny.'
          : existingOffer?.pricingStatusNote || '';

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'salesOffers', offerId), {
          ...buildOperationalSalesOfferDoc(clean, pricingStatus, pricingStatusNote),
          updatedAt: serverTimestamp(),
        });
        if (canViewOffersPricing) {
          batch.set(
            doc(db, 'salesOffers', offerId, 'privateFinancials', 'pricing'),
            buildPrivatePricingPayload(offerId, user.uid, clean)
          );
        }
        if (canViewOffersMargins) {
          batch.set(
            doc(db, 'salesOffers', offerId, 'privateFinancials', 'margins'),
            buildPrivateMarginsPayload(offerId, user.uid, clean)
          );
        }
        await batch.commit();
        if (canViewOffersPricing) {
          setOfferPricingById((prev) => ({
            ...prev,
            [offerId]: {
              ownerId: user.uid,
              offerId,
              unitPricesByItemId: extractOfferUnitPricesMap(clean.equipmentItems),
              installationMaterialsNet: clean.installationMaterialsNet,
              cablingWorkNet: clean.cablingWorkNet,
              mountingWorkNet: clean.mountingWorkNet,
              commissioningWorkNet: clean.commissioningWorkNet,
              trainingNet: clean.trainingNet,
              designDocsNet: clean.designDocsNet,
              asBuiltDocsNet: clean.asBuiltDocsNet,
              equipmentTotalNet: clean.equipmentTotalNet,
              totalNet: clean.totalNet,
            },
          }));
        }
        if (canViewOffersMargins) {
          setOfferMarginsById((prev) => ({
            ...prev,
            [offerId]: {
              ownerId: user.uid,
              offerId,
              purchaseCostsMap: extractOfferPurchaseCostsMap(clean.equipmentItems),
            },
          }));
        }
        recordAuditEvent(user, {
          module: 'offers',
          action: 'update',
          entityId: offerId,
          entityLabel: `${clean.refNumber} — ${clean.clientName}`,
          summary: `Zaktualizowano ofertę ${clean.refNumber}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `salesOffers/${offerId}`);
      }
    },
    [user, effectivePermissions, salesOffers, canViewOffersPricing, canViewOffersMargins]
  );

  const updateSalesOfferStatus = useCallback(
    async (offerId: string, status: SalesOfferStatus) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.sales.edit) {
        throw new Error('Brak uprawnień do zmiany statusu ofert.');
      }
      const existingOffer = salesOffers.find((o) => o.id === offerId);
      if (
        existingOffer?.status === 'accepted' &&
        effectivePermissions &&
        !effectivePermissions.canEditAcceptedOffers
      ) {
        throw new Error('Brak uprawnień do zmiany statusu zaakceptowanej oferty.');
      }
      try {
        await updateDoc(doc(db, 'salesOffers', offerId), {
          status,
          updatedAt: serverTimestamp(),
        });
        const statusPl: Record<SalesOfferStatus, string> = {
          draft: 'Robocza',
          sent: 'Wysłana',
          accepted: 'Zaakceptowana',
          rejected: 'Odrzucona',
        };
        recordAuditEvent(user, {
          module: 'offers',
          action: 'status_change',
          entityId: offerId,
          entityLabel: existingOffer
            ? `${existingOffer.refNumber} — ${existingOffer.clientName}`
            : offerId,
          summary: `Zmieniono status oferty ${existingOffer?.refNumber || offerId} na: ${statusPl[status]}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `salesOffers/${offerId}`);
      }
    },
    [user, effectivePermissions, salesOffers]
  );

  const duplicateOfferAsRevision = useCallback(
    async (sourceOffer: SalesOffer, revisionDescription?: string): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.sales.create) {
        throw new Error('Brak uprawnień do tworzenia nowych rewizji ofert.');
      }

      const [fetchedPricing, fetchedMargins] = await Promise.all([
        canViewOffersPricing ? fetchOfferPricing(sourceOffer.id) : Promise.resolve(null),
        canViewOffersMargins ? fetchOfferMargins(sourceOffer.id) : Promise.resolve(null),
      ]);
      const hydratedSource = mergeOfferPrivateData(
        sourceOffer,
        fetchedPricing || offerPricingById[sourceOffer.id],
        fetchedMargins || offerMarginsById[sourceOffer.id],
        {
          canViewPricing: canViewOffersPricing,
          canViewMargins: canViewOffersMargins,
        }
      );

      const today = getTodayIso();
      const { nextRefNumber, nextRevisionNumber } = bumpOfferRefRevision(
        hydratedSource.refNumber,
        hydratedSource.revisionNumber
      );
      const clean = sanitizeSalesOffer({
        companyId: hydratedSource.companyId || '',
        refNumber: nextRefNumber,
        revisionNumber: nextRevisionNumber,
        revisionDescription:
          revisionDescription?.trim() ||
          `Aktualizacja na podstawie oferty ${hydratedSource.refNumber} z dn. ${today.split('-').reverse().join('.')}`,
        documentDate: today,
        validDays: hydratedSource.validDays,
        status: 'draft',
        clientName: hydratedSource.clientName,
        clientDetails: hydratedSource.clientDetails,
        clientEmail: hydratedSource.clientEmail,
        siteName: hydratedSource.siteName,
        installationType: hydratedSource.installationType,
        systemName: hydratedSource.systemName,
        manufacturerCountry: hydratedSource.manufacturerCountry,
        preparedBy: hydratedSource.preparedBy || defaultEmployeeName,
        installationMaterialsNet: canViewOffersPricing ? hydratedSource.installationMaterialsNet : 0,
        cablingWorkNet: canViewOffersPricing ? hydratedSource.cablingWorkNet : 0,
        mountingWorkNet: canViewOffersPricing ? hydratedSource.mountingWorkNet : 0,
        commissioningWorkNet: canViewOffersPricing ? hydratedSource.commissioningWorkNet : 0,
        trainingNet: canViewOffersPricing ? hydratedSource.trainingNet : 0,
        designDocsNet: canViewOffersPricing ? hydratedSource.designDocsNet : 0,
        asBuiltDocsNet: canViewOffersPricing ? hydratedSource.asBuiltDocsNet : 0,
        equipmentItems: (hydratedSource.equipmentItems || []).map((item) => ({
          ...item,
          id: generateEquipmentRowId(),
          unitPriceNet: canViewOffersPricing ? item.unitPriceNet : 0,
          ...(canViewOffersMargins && item.purchasePriceNet ? { purchasePriceNet: item.purchasePriceNet } : {}),
        })),
        commercialTerms: hydratedSource.commercialTerms,
        internalNotes: hydratedSource.internalNotes,
      });

      const pricingStatus: SalesOfferPricingStatus = canViewOffersPricing ? 'priced' : 'pending_repricing';
      const pricingStatusNote = canViewOffersPricing
        ? ''
        : `Rewizja utworzona na podstawie ${hydratedSource.refNumber} bez dostępu do cen — wymaga wyceny.`;

      const ref = doc(collection(db, 'salesOffers'));
      try {
        const batch = writeBatch(db);
        batch.set(ref, {
          ...buildOperationalSalesOfferDoc(clean, pricingStatus, pricingStatusNote),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (canViewOffersPricing) {
          batch.set(
            doc(db, 'salesOffers', ref.id, 'privateFinancials', 'pricing'),
            buildPrivatePricingPayload(ref.id, user.uid, clean)
          );
        }
        if (canViewOffersMargins) {
          batch.set(
            doc(db, 'salesOffers', ref.id, 'privateFinancials', 'margins'),
            buildPrivateMarginsPayload(ref.id, user.uid, clean)
          );
        }
        await batch.commit();
        recordAuditEvent(user, {
          module: 'offers',
          action: 'create',
          entityId: ref.id,
          entityLabel: `${clean.refNumber} — ${clean.clientName}`,
          summary: `Utworzono rewizję ${clean.refNumber} na podstawie ${hydratedSource.refNumber}.`,
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'salesOffers');
      }
    },
    [
      user,
      effectivePermissions,
      defaultEmployeeName,
      canViewOffersPricing,
      canViewOffersMargins,
      fetchOfferPricing,
      fetchOfferMargins,
      offerPricingById,
      offerMarginsById,
    ]
  );

  const deleteSalesOffer = useCallback(
    async (offerId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.sales.delete) {
        throw new Error('Brak uprawnień do usuwania ofert handlowych.');
      }
      const existingOffer = salesOffers.find((o) => o.id === offerId);
      try {
        const batch = writeBatch(db);
        if (canViewOffersPricing) {
          batch.delete(doc(db, 'salesOffers', offerId, 'privateFinancials', 'pricing'));
        }
        if (canViewOffersMargins) {
          batch.delete(doc(db, 'salesOffers', offerId, 'privateFinancials', 'margins'));
        }
        batch.delete(doc(db, 'salesOffers', offerId));
        await batch.commit();
        recordAuditEvent(user, {
          module: 'offers',
          action: 'delete',
          entityId: offerId,
          entityLabel: existingOffer
            ? `${existingOffer.refNumber} — ${existingOffer.clientName}`
            : offerId,
          summary: `Usunięto ofertę ${existingOffer?.refNumber || offerId}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `salesOffers/${offerId}`);
      }
    },
    [user, effectivePermissions, salesOffers, canViewOffersPricing, canViewOffersMargins]
  );

  const seedSampleSalesOffer = useCallback(async (): Promise<string> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.sales.create) {
      throw new Error('Brak uprawnień do tworzenia ofert handlowych.');
    }
    const sample = buildSampleSalesOffer(salesOffers, defaultEmployeeName);
    const clean = sanitizeSalesOffer(sample);
    const pricingStatus: SalesOfferPricingStatus = canViewOffersPricing ? 'priced' : 'pending_repricing';
    const pricingStatusNote = canViewOffersPricing
      ? ''
      : 'Przykładowy zakres techniczny bez wyceny.';
    const ref = doc(collection(db, 'salesOffers'));
    try {
      const batch = writeBatch(db);
      batch.set(ref, {
        ...buildOperationalSalesOfferDoc(clean, pricingStatus, pricingStatusNote),
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (canViewOffersPricing) {
        batch.set(
          doc(db, 'salesOffers', ref.id, 'privateFinancials', 'pricing'),
          buildPrivatePricingPayload(ref.id, user.uid, clean)
        );
      }
      if (canViewOffersMargins) {
        batch.set(
          doc(db, 'salesOffers', ref.id, 'privateFinancials', 'margins'),
          buildPrivateMarginsPayload(ref.id, user.uid, clean)
        );
      }
      await batch.commit();
      return ref.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'salesOffers');
    }
  }, [user, effectivePermissions, salesOffers, defaultEmployeeName, canViewOffersPricing, canViewOffersMargins]);

  const createOfferCatalogItem = useCallback(
    async (formData: OfferCatalogItemFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManageCatalog) {
        throw new Error('Brak uprawnień do edycji katalogu ofertowego.');
      }
      const clean = sanitizeOfferCatalogItem(formData);
      if (!clean.symbol) throw new Error('Podaj symbol produktu.');
      if (!clean.description) throw new Error('Podaj opis produktu.');
      const ref = doc(collection(db, 'offerCatalog'));
      try {
        const batch = writeBatch(db);
        batch.set(ref, {
          ownerId: user.uid,
          category: clean.category,
          symbol: clean.symbol,
          description: clean.description,
          manufacturer: clean.manufacturer,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (canViewOffersPricing) {
          batch.set(doc(db, 'offerCatalog', ref.id, 'privateFinancials', 'pricing'), {
            ownerId: user.uid,
            itemId: ref.id,
            unitPriceNet: clean.unitPriceNet,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        recordAuditEvent(user, {
          module: 'catalog',
          action: 'create',
          entityId: ref.id,
          entityLabel: clean.symbol,
          summary: `Dodano urządzenie ${clean.symbol} (${clean.category}) do katalogu.`,
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'offerCatalog');
      }
    },
    [user, effectivePermissions, canViewOffersPricing]
  );

  const updateOfferCatalogItem = useCallback(
    async (itemId: string, formData: OfferCatalogItemFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.canManageCatalog) {
        throw new Error('Brak uprawnień do edycji katalogu ofertowego.');
      }
      const clean = sanitizeOfferCatalogItem(formData);
      if (!clean.symbol) throw new Error('Podaj symbol produktu.');
      if (!clean.description) throw new Error('Podaj opis produktu.');
      const prev = offerCatalog.find((i) => i.id === itemId);
      const priceChanged = Boolean(canViewOffersPricing && prev && prev.unitPriceNet !== clean.unitPriceNet);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'offerCatalog', itemId), {
          category: clean.category,
          symbol: clean.symbol,
          description: clean.description,
          manufacturer: clean.manufacturer,
          updatedAt: serverTimestamp(),
        });
        if (canViewOffersPricing) {
          batch.set(doc(db, 'offerCatalog', itemId, 'privateFinancials', 'pricing'), {
            ownerId: user.uid,
            itemId,
            unitPriceNet: clean.unitPriceNet,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        if (canViewOffersPricing) {
          setCatalogPricingById((prevMap) => ({
            ...prevMap,
            [itemId]: {
              ownerId: user.uid,
              itemId,
              unitPriceNet: clean.unitPriceNet,
            },
          }));
        }
        recordAuditEvent(user, {
          module: 'catalog',
          action: priceChanged ? 'price_change' : 'update',
          entityId: itemId,
          entityLabel: clean.symbol,
          summary: priceChanged
            ? `Zmieniono cenę katalogową pozycji ${clean.symbol}.`
            : `Zaktualizowano pozycję katalogu ${clean.symbol}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `offerCatalog/${itemId}`);
      }
    },
    [user, effectivePermissions, offerCatalog, canViewOffersPricing]
  );

  const deleteOfferCatalogItem = useCallback(
    async (itemId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (
        effectivePermissions &&
        (!effectivePermissions.canManageCatalog || !effectivePermissions.modules.sales.delete)
      ) {
        throw new Error('Brak uprawnień do usuwania pozycji z katalogu ofertowego.');
      }
      const prev = offerCatalog.find((i) => i.id === itemId);
      try {
        const batch = writeBatch(db);
        if (canViewOffersPricing) {
          batch.delete(doc(db, 'offerCatalog', itemId, 'privateFinancials', 'pricing'));
        }
        batch.delete(doc(db, 'offerCatalog', itemId));
        await batch.commit();
        recordAuditEvent(user, {
          module: 'catalog',
          action: 'delete',
          entityId: itemId,
          entityLabel: prev?.symbol || itemId,
          summary: `Usunięto urządzenie ${prev?.symbol || itemId} z katalogu.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `offerCatalog/${itemId}`);
      }
    },
    [user, effectivePermissions, offerCatalog, canViewOffersPricing]
  );

  // --------------------------------------------------------------------------
  // B2B Companies & Sites Directory (Kartoteka „Firmy i Obiekty” — bez danych osobowych)
  // --------------------------------------------------------------------------

  const createCompanyRecord = useCallback(
    async (formData: CompanyRecordFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.companies.create) {
        throw new Error('Brak uprawnień do dodawania firm B2B.');
      }
      const clean = sanitizeCompanyRecord(formData);
      if (!clean.companyName) throw new Error('Podaj nazwę firmy lub instytucji.');
      try {
        const ref = await addDoc(collection(db, 'companies'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'companies');
      }
    },
    [user, effectivePermissions]
  );

  const updateCompanyRecord = useCallback(
    async (companyId: string, formData: CompanyRecordFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      const existingComp = companies.find((c) => c.id === companyId);
      const canEditComp = !effectivePermissions || effectivePermissions.modules.companies.edit;
      const canEditSitesOnly = effectivePermissions?.canEditCompanySites;
      if (!canEditComp && !canEditSitesOnly) {
        throw new Error('Brak uprawnień do edycji firm B2B i obiektów.');
      }
      const clean = sanitizeCompanyRecord(formData);
      if (!clean.companyName) throw new Error('Podaj nazwę firmy lub instytucji.');
      const finalPayload =
        !canEditComp && canEditSitesOnly && existingComp
          ? {
              companyName: existingComp.companyName,
              nip: existingComp.nip,
              companyAddress: existingComp.companyAddress,
              functionalEmail: existingComp.functionalEmail,
              contractType: existingComp.contractType,
              slaNotes: existingComp.slaNotes,
              active: existingComp.active,
              sites: clean.sites,
            }
          : existingComp && effectivePermissions && !effectivePermissions.canEditCompanySites
            ? { ...clean, sites: existingComp.sites }
            : clean;
      try {
        await updateDoc(doc(db, 'companies', companyId), {
          ...finalPayload,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `companies/${companyId}`);
      }
    },
    [user, effectivePermissions, companies]
  );

  const deleteCompanyRecord = useCallback(
    async (companyId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.companies.delete) {
        throw new Error('Brak uprawnień do usuwania firm B2B.');
      }
      const existingComp = companies.find((c) => c.id === companyId);
      try {
        await deleteDoc(doc(db, 'companies', companyId));
        recordAuditEvent(user, {
          module: 'companies',
          action: 'delete',
          entityId: companyId,
          entityLabel: existingComp?.companyName || companyId,
          summary: `Usunięto firmę B2B ${existingComp?.companyName || companyId} z kartoteki.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `companies/${companyId}`);
      }
    },
    [user, effectivePermissions, companies]
  );

  const seedSampleCompanies = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.companies.create) {
      throw new Error('Brak uprawnień do dodawania firm B2B.');
    }
    const existingIds = new Set(companies.map((c) => c.id));
    const existingNames = new Set(companies.map((c) => c.companyName.trim().toLowerCase()));
    const samples = SAMPLE_B2B_COMPANY_DEFINITIONS.filter(
      (c) => !existingIds.has(c.id) && !existingNames.has(c.companyName.trim().toLowerCase())
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const { id: compDocId, ...companyData } = raw;
        const ref = doc(db, 'companies', compDocId);
        batch.set(ref, {
          ...sanitizeCompanyRecord(companyData),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'companies');
    }
  }, [user, effectivePermissions, companies]);

  // --------------------------------------------------------------------------
  // Foreign Packages Weight Registry (Ewidencja wag paczek zagranicznych)
  // --------------------------------------------------------------------------

  const createForeignPackage = useCallback(
    async (formData: ForeignPackageFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.packages.create) {
        throw new Error('Brak uprawnień do rejestrowania paczek zagranicznych.');
      }
      const clean = sanitizeForeignPackage(formData);
      if (!clean.trackingNumber) throw new Error('Podaj numer listu przewozowego lub dokumentu paczki.');
      if (!clean.country) throw new Error('Podaj kraj docelowy lub kraj pochodzenia.');
      if (!clean.partnerName) throw new Error('Podaj nazwę odbiorcy lub nadawcy zagranicznego.');
      try {
        const ref = await addDoc(collection(db, 'foreignPackages'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        recordAuditEvent(user, {
          module: 'packages',
          action: 'create',
          entityId: ref.id,
          entityLabel: `${clean.trackingNumber} (${clean.country})`,
          summary: `Dodano wpis wagi paczki ${clean.direction === 'export' ? 'eksport' : 'import'}: brutto ${clean.grossWeightKg.toFixed(3)} kg, opakowanie ${clean.packagingWeightKg.toFixed(3)} kg.`,
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'foreignPackages');
      }
    },
    [user, effectivePermissions]
  );

  const updateForeignPackage = useCallback(
    async (packageId: string, formData: ForeignPackageFormData) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.packages.edit) {
        throw new Error('Brak uprawnień do edycji paczek zagranicznych.');
      }
      const clean = sanitizeForeignPackage(formData);
      if (!clean.trackingNumber) throw new Error('Podaj numer listu przewozowego lub dokumentu paczki.');
      if (!clean.country) throw new Error('Podaj kraj docelowy lub kraj pochodzenia.');
      if (!clean.partnerName) throw new Error('Podaj nazwę odbiorcy lub nadawcy zagranicznego.');
      try {
        await updateDoc(doc(db, 'foreignPackages', packageId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
        recordAuditEvent(user, {
          module: 'packages',
          action: 'update',
          entityId: packageId,
          entityLabel: `${clean.trackingNumber} (${clean.country})`,
          summary: `Zaktualizowano wagi paczki: brutto ${clean.grossWeightKg.toFixed(3)} kg, netto towaru ${clean.netProductWeightKg.toFixed(3)} kg, opakowanie ${clean.packagingWeightKg.toFixed(3)} kg.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `foreignPackages/${packageId}`);
      }
    },
    [user, effectivePermissions]
  );

  const updateForeignPackageStatus = useCallback(
    async (packageId: string, nextStatus: ForeignPackageStatus) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.packages.edit) {
        throw new Error('Brak uprawnień do zmiany statusu paczek zagranicznych.');
      }
      const existingPkg = foreignPackages.find((p) => p.id === packageId);
      try {
        await updateDoc(doc(db, 'foreignPackages', packageId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        recordAuditEvent(user, {
          module: 'packages',
          action: nextStatus === 'archived' ? 'archive' : 'status_change',
          entityId: packageId,
          entityLabel: existingPkg?.trackingNumber || packageId,
          summary: `Zmieniono status paczki ${existingPkg?.trackingNumber || packageId} na ${nextStatus}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `foreignPackages/${packageId}`);
      }
    },
    [user, effectivePermissions, foreignPackages]
  );

  const deleteForeignPackage = useCallback(
    async (packageId: string) => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (effectivePermissions && !effectivePermissions.modules.packages.delete) {
        throw new Error('Brak uprawnień do usuwania wpisów paczek zagranicznych.');
      }
      const existingPkg = foreignPackages.find((p) => p.id === packageId);
      try {
        await deleteDoc(doc(db, 'foreignPackages', packageId));
        recordAuditEvent(user, {
          module: 'packages',
          action: 'delete',
          entityId: packageId,
          entityLabel: existingPkg?.trackingNumber || packageId,
          summary: `Usunięto wpis paczki zagranicznej ${existingPkg?.trackingNumber || packageId}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `foreignPackages/${packageId}`);
      }
    },
    [user, effectivePermissions, foreignPackages]
  );

  const seedSampleForeignPackages = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (effectivePermissions && !effectivePermissions.modules.packages.create) {
      throw new Error('Brak uprawnień do dodawania paczek zagranicznych.');
    }
    const existingKeys = new Set(foreignPackages.map((p) => p.trackingNumber.trim().toLowerCase()));
    const samples = buildSampleForeignPackages(defaultEmployeeName).filter(
      (s) => !existingKeys.has(s.trackingNumber.trim().toLowerCase())
    );
    if (samples.length === 0) return 0;
    try {
      const batch = writeBatch(db);
      for (const raw of samples) {
        const ref = doc(collection(db, 'foreignPackages'));
        batch.set(ref, {
          ...sanitizeForeignPackage(raw),
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return samples.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'foreignPackages');
    }
  }, [user, foreignPackages, defaultEmployeeName]);

  return {
    hikvisionOrders,
    hikvisionSettings,
    backgroundReminderSettings,
    recurringInvoices,
    serviceInspections,
    supportLogs,
    hasMoreSupportLogs,
    loadMoreSupportLogs,
    supportClients,
    salesOffers,
    offerCatalog,
    companies,
    foreignPackages,
    loadingHikvision,
    loadingInvoices,
    loadingInspections,
    loadingSupport,
    loadingSupportClients,
    loadingSalesOffers,
    loadingOfferCatalog,
    loadingCompanies,
    loadingPackages,
    createHikvisionOrder,
    patchHikvisionOrder,
    enablePublicOrderTracking,
    revokePublicOrderTracking,
    deleteHikvisionOrder,
    saveHikvisionSettings,
    saveBackgroundReminderSettings,
    seedSampleHikvisionOrders,
    createRecurringInvoice,
    updateRecurringInvoice,
    markInvoiceIssued,
    deleteRecurringInvoice,
    seedSampleInvoices,
    createServiceInspection,
    updateServiceInspection,
    markInspectionCompleted,
    deleteServiceInspection,
    seedSampleInspections,
    createSupportLog,
    updateSupportLog,
    updateSupportLogStatus,
    deleteSupportLog,
    seedSampleSupportLogs,
    createSupportClient,
    updateSupportClient,
    deleteSupportClient,
    fetchOfferPricing,
    fetchOfferMargins,
    createSalesOffer,
    updateSalesOffer,
    updateSalesOfferStatus,
    duplicateOfferAsRevision,
    deleteSalesOffer,
    seedSampleSalesOffer,
    createOfferCatalogItem,
    updateOfferCatalogItem,
    deleteOfferCatalogItem,
    createCompanyRecord,
    updateCompanyRecord,
    deleteCompanyRecord,
    seedSampleCompanies,
    createForeignPackage,
    updateForeignPackage,
    updateForeignPackageStatus,
    deleteForeignPackage,
    seedSampleForeignPackages,
  };
}
