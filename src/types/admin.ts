import type { Timestamp } from 'firebase/firestore';
import type { UrgencyLevel } from './fleet';

// ============================================================================
// 1. Zamówienia Hikvision (HikOrder — Subiekt GT ZD ↔ Portal Hikvision ↔ SAP)
// ============================================================================

export interface HikvisionOrder {
  id: string;
  ownerId: string;
  companyId?: string;
  zdNumber: string;
  note: string;
  offerCode: string;
  offerSavedOnServer: boolean;
  pricesUpdatedInZd: boolean;
  acceptedOnHik: boolean;
  acceptedOnHikAt: Timestamp | null;
  sapNumber: string;
  sapAddedToZd: boolean;
  publicTrackingToken?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  /** Internal flag when a legacy record from an earlier schema is read */
  _legacy?: boolean;
}

export interface PublicOrderTracker {
  token: string;
  ownerId: string;
  orderId: string;
  zdNumber: string;
  publicLabel: string;
  currentStage: 1 | 2 | 3 | 4 | 5;
  statusTitle: string;
  hasOfferCode: boolean;
  acceptedOnHik: boolean;
  hasSapNumber: boolean;
  completed: boolean;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface HikvisionOrderCreateInput {
  companyId?: string;
  zdNumber: string;
  offerCode: string;
  note: string;
}

export interface HikvisionOrderPatch {
  companyId?: string;
  zdNumber?: string;
  note?: string;
  offerCode?: string;
  offerSavedOnServer?: boolean;
  pricesUpdatedInZd?: boolean;
  acceptedOnHik?: boolean;
  sapNumber?: string;
  sapAddedToZd?: boolean;
  publicTrackingToken?: string;
}

export interface HikvisionSettings {
  bossEmail: string;
  hikPortalUrl: string;
  reminderIntervalHours: number;
}

// ============================================================================
// 2. Faktury okresowe i serwisowe
// ============================================================================

export type InvoiceCategory = 'periodic' | 'service';
export type BillingCycle = 'monthly' | 'quarterly' | 'semiannual' | 'annual';
export type InvoiceScheduleStatus = 'active' | 'paused' | 'archived';

export interface RecurringInvoice {
  id: string;
  ownerId: string;
  companyId?: string;
  clientName: string;
  title: string;
  contractNumber: string;
  invoiceCategory: InvoiceCategory;
  billingCycle: BillingCycle;
  netAmountPln: number;
  /** Optional monthly support hours package included in the retainer contract */
  monthlySupportHoursLimit?: number;
  lastIssuedDate: string;
  nextDueDate: string;
  reminderDaysBefore: number;
  lastInvoiceNumber: string;
  status: InvoiceScheduleStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type RecurringInvoiceFormData = Omit<
  RecurringInvoice,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

// ============================================================================
// 3. Przeglądy serwisowe (płatne i w ramach umów)
// ============================================================================

export type InspectionBillingType = 'paid' | 'contract_free';
export type InspectionIntervalMonths = 0 | 1 | 3 | 6 | 12;
export type InspectionScheduleStatus = 'active' | 'completed_once' | 'archived';

export interface ServiceInspection {
  id: string;
  ownerId: string;
  companyId?: string;
  clientName: string;
  siteAddress: string;
  systemScope: string;
  billingType: InspectionBillingType;
  contractNumber: string;
  priceNetPln: number;
  intervalMonths: InspectionIntervalMonths;
  lastCompletedDate: string;
  nextDueDate: string;
  assignedTechnician: string;
  reminderDaysBefore: number;
  status: InspectionScheduleStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ServiceInspectionFormData = Omit<
  ServiceInspection,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

// ============================================================================
// 4. Ewidencja godzin supportu i klienci supportowi
// ============================================================================

export type SupportCategory = 'remote' | 'phone' | 'onsite' | 'incident' | 'config';
export type SupportBillingMode = 'contract' | 'billable' | 'warranty';
export type SupportLogStatus = 'planned' | 'completed';

export interface SupportClient {
  id: string;
  name: string;
  defaultBillingMode: SupportBillingMode;
  notes: string;
  active: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SupportClientFormData {
  name: string;
  defaultBillingMode: SupportBillingMode;
  notes: string;
  active: boolean;
}

export interface SupportLog {
  id: string;
  ownerId: string;
  companyId?: string;
  clientName: string;
  date: string;
  hours: number;
  startTime?: string;
  endTime?: string;
  requestDate?: string;
  status?: SupportLogStatus;
  meetingUrl?: string;
  sourceEmailSnippet?: string;
  category: SupportCategory;
  billingMode: SupportBillingMode;
  employeeName: string;
  description: string;
  ticketRef: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SupportLogFormData = Omit<
  SupportLog,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

export interface ParsedSupportEmailResult {
  clientName: string;
  requestDate: string;
  date: string;
  startHour: number;
  endHour: number;
  status: SupportLogStatus;
  category: SupportCategory;
  billingMode: SupportBillingMode | '';
  meetingUrl: string;
  ticketRef: string;
  description: string;
  detectedSignals: string[];
}

// ============================================================================
// Unified Dashboard Urgent Queue Item
// ============================================================================

export type AdminModuleKey = 'fleet' | 'hikvision' | 'invoices' | 'inspections';

export interface AdminUrgentTask {
  id: string;
  module: AdminModuleKey;
  moduleLabel: string;
  title: string;
  subtitle: string;
  dueDate: string;
  daysRemaining: number;
  urgency: UrgencyLevel;
  summaryText: string;
  metaTag: string;
  recordId: string;
}

// ============================================================================
// 5. Zespół i uprawnione adresy firmowe (wspólna baza ADD)
// ============================================================================

export type BuiltInRoleId = 'admin' | 'member' | 'sales' | 'support' | 'service';
export type LegacyRoleId = BuiltInRoleId | 'ops';
export type AuthorizedMemberRole = string;
export type AuthorizedMemberStatus = 'active' | 'revoked';

export type ModuleKey =
  | 'companies'
  | 'sales'
  | 'hikvision'
  | 'inspections'
  | 'support'
  | 'invoices'
  | 'fleet'
  | 'packages'
  | 'contracts'
  | 'unbilledServices';

export type ModuleAction = 'view' | 'create' | 'edit' | 'delete' | 'export';

export type ModuleAccessLevel = 'none' | 'read' | 'write';

export type ModulePermissionKey = `${ModuleKey}.${ModuleAction}`;

export type FinancialPermissionKey =
  | 'finance.offers_pricing'
  | 'finance.offers_margins'
  | 'finance.contracts_services'
  | 'finance.fleet_costs'
  | 'finance.company_kpis';

export type OperationPermissionKey =
  | 'ops.edit_accepted_offers'
  | 'ops.manage_catalog'
  | 'ops.manage_support_clients'
  | 'ops.manage_public_tracking'
  | 'ops.edit_company_sites';

export type AdminPermissionKey =
  | 'admin.manage_team'
  | 'admin.manage_roles'
  | 'admin.manage_scheduler'
  | 'admin.view_audit';

export type PermissionKey =
  | ModulePermissionKey
  | FinancialPermissionKey
  | OperationPermissionKey
  | AdminPermissionKey;

export type LegacyPermissionKey =
  | 'module.companies'
  | 'module.sales'
  | 'module.hikvision'
  | 'module.inspections'
  | 'module.support'
  | 'module.invoices'
  | 'module.fleet'
  | 'module.packages'
  | 'module.contracts'
  | 'module.unbilledServices'
  | 'data.financials'
  | 'data.margins'
  | 'ops.delete_records';

export type AnyPermissionKey = PermissionKey | LegacyPermissionKey;

export interface DynamicRoleDefinition {
  id: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
  isSystemAdmin: boolean;
  isSystemTemplate: boolean;
  archived: boolean;
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface RbacRoleMatrix {
  initialized: boolean;
  revision: number;
  maxRolesPerUser: number;
  activeRoleIds: string[];
  systemAdminRoleIds: string[];
  roleNames: Record<string, string>;
  permRoles: Record<string, string[]>;
  updatedAt?: Timestamp | string;
  updatedBy?: string;
}

export interface RbacAdminRegistry {
  activeAdminIds: string[];
  minActiveAdmins: number;
  revision: number;
  updatedAt?: Timestamp | string;
  updatedBy?: string;
}

export type RbacAuditAction =
  | 'rbac_initialized'
  | 'role_created'
  | 'role_updated'
  | 'role_duplicated'
  | 'role_archived'
  | 'role_restored'
  | 'member_created'
  | 'member_updated'
  | 'member_revoked'
  | 'member_deleted'
  | 'backup_restored';

export interface RbacAuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  action: RbacAuditAction;
  targetType: 'role' | 'member' | 'system';
  targetId: string;
  targetLabel: string;
  summary: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  createdAt?: Timestamp | string;
}

export interface RbacBackupSnapshot {
  schemaVersion: 3;
  exportedAt: string;
  exportedBy: string;
  roleMatrix: RbacRoleMatrix | null;
  adminRegistry: RbacAdminRegistry | null;
  roles: Array<Omit<DynamicRoleDefinition, 'createdAt' | 'updatedAt'> & {
    createdAt?: string | null;
    updatedAt?: string | null;
  }>;
  authorizedMembers: Array<Omit<AuthorizedMember, 'createdAt' | 'updatedAt'> & {
    createdAt?: string | null;
    updatedAt?: string | null;
  }>;
}

export interface AuthorizedMember {
  id: string;
  email: string;
  displayName: string;
  role: AuthorizedMemberRole;
  /** Multi-role list (Etap 3 max 5 roles); when omitted, falls back to [role] */
  roles?: AuthorizedMemberRole[];
  /** Individual allow overrides extending role permissions */
  grants?: AnyPermissionKey[];
  /** Individual deny overrides taking precedence over roles and grants */
  denies?: AnyPermissionKey[];
  status: AuthorizedMemberStatus;
  addedBy: string;
  rbacRevisionSeen?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuthorizedMemberFormData {
  email: string;
  displayName: string;
  role: AuthorizedMemberRole;
  roles?: AuthorizedMemberRole[];
  grants?: AnyPermissionKey[];
  denies?: AnyPermissionKey[];
}

export type WorkspaceAccessStatus =
  | 'loading'
  | 'signed_out'
  | 'unverified_email'
  | 'unauthorized'
  | 'authorized';

// ============================================================================
// 6. Oferty handlowe (Handlowcy — generator ofert ADD + katalog urządzeń)
// ============================================================================

export type SalesOfferStatus = 'draft' | 'sent' | 'accepted' | 'rejected';

export type SalesOfferPricingStatus = 'priced' | 'pending_repricing';

export interface SalesOfferEquipmentItem {
  id: string;
  category: string;
  description: string;
  symbol: string;
  quantity: number;
  unitPriceNet: number;
  /** Optional internal purchase cost per unit (never printed on client offer) */
  purchasePriceNet?: number;
}

export interface SalesOfferPrivatePricing {
  ownerId: string;
  offerId: string;
  unitPricesByItemId?: Record<string, number>;
  installationMaterialsNet: number;
  cablingWorkNet: number;
  mountingWorkNet: number;
  commissioningWorkNet: number;
  trainingNet: number;
  designDocsNet: number;
  asBuiltDocsNet: number;
  equipmentTotalNet: number;
  totalNet: number;
  updatedAt?: Timestamp;
}

export interface SalesOfferPrivateMargins {
  ownerId: string;
  offerId: string;
  purchaseCostsMap: Record<string, number>;
  updatedAt?: Timestamp;
}

export interface OfferCatalogPrivatePricing {
  ownerId: string;
  itemId: string;
  unitPriceNet: number;
  updatedAt?: Timestamp;
}

export interface SalesOffer {
  id: string;
  ownerId: string;
  companyId?: string;
  refNumber: string;
  revisionNumber: number;
  revisionDescription: string;
  documentDate: string;
  validDays: number;
  status: SalesOfferStatus;
  pricingStatus?: SalesOfferPricingStatus;
  pricingStatusNote?: string;
  clientName: string;
  clientDetails: string;
  clientEmail: string;
  siteName: string;
  installationType: string;
  systemName: string;
  manufacturerCountry: string;
  preparedBy: string;
  // Section C-G costs (Section B is auto-computed from equipmentItems)
  installationMaterialsNet: number;
  cablingWorkNet: number;
  mountingWorkNet: number;
  commissioningWorkNet: number;
  trainingNet: number;
  designDocsNet: number;
  asBuiltDocsNet: number;
  // Computed totals
  equipmentTotalNet: number;
  totalNet: number;
  equipmentItems: SalesOfferEquipmentItem[];
  commercialTerms: string;
  internalNotes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SalesOfferFormData = Omit<
  SalesOffer,
  'id' | 'ownerId' | 'equipmentTotalNet' | 'totalNet' | 'createdAt' | 'updatedAt'
>;

export interface OfferCatalogItem {
  id: string;
  ownerId: string;
  category: string;
  symbol: string;
  description: string;
  unitPriceNet: number;
  manufacturer: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type OfferCatalogItemFormData = Omit<
  OfferCatalogItem,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

export interface ParsedSalesOfferResult {
  clientName: string;
  clientDetails: string;
  clientEmail: string;
  siteName: string;
  documentDate: string;
  validDays: number;
  revisionDescription: string;
  installationType: string;
  systemName: string;
  manufacturerCountry: string;
  preparedBy: string;
  installationMaterialsNet: number;
  cablingWorkNet: number;
  mountingWorkNet: number;
  commissioningWorkNet: number;
  trainingNet: number;
  designDocsNet: number;
  asBuiltDocsNet: number;
  commercialTerms: string;
  equipmentItems: Array<{
    category: string;
    symbol: string;
    description: string;
    quantity: number;
    unitPriceNet: number;
    purchasePriceNet?: number;
  }>;
  detectedSummary: string[];
  missingHints: string[];
}

// ============================================================================
// 7. Kartoteka B2B „Firmy i Obiekty” (bez danych osobowych — zgodna z RODO)
// ============================================================================

export interface CompanySite {
  id: string;
  name: string;
  address: string;
  systemScope: string;
  notes: string;
}

export interface CompanyRecord {
  id: string;
  ownerId: string;
  companyName: string;
  nip: string;
  companyAddress: string;
  /** Exclusively role-based company email (e.g., biuro@, serwis@) — never personal emails */
  functionalEmail: string;
  contractType: string;
  slaNotes: string;
  sites: CompanySite[];
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CompanyRecordFormData = Omit<
  CompanyRecord,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

// ============================================================================
// 8. Dziennik zmian (Audit Trail)
// ============================================================================

export type AuditLogModule =
  | 'catalog'
  | 'offers'
  | 'team'
  | 'fleet'
  | 'hikvision'
  | 'invoices'
  | 'inspections'
  | 'support'
  | 'companies'
  | 'packages'
  | 'contracts'
  | 'unbilledServices'
  | 'settings';

export type AuditLogAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'status_change'
  | 'price_change'
  | 'archive';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  module: AuditLogModule;
  action: AuditLogAction;
  entityId: string;
  entityLabel: string;
  summary: string;
  createdAt?: Timestamp;
}

// ============================================================================
// 9. Przypomnienia działające w tle (harmonogram e-mail po stronie serwera)
// ============================================================================

export interface BackgroundReminderSettings {
  enabled: boolean;
  recipientEmail: string;
  ccEmail: string;
  intervalHours: number;
  sendHourLocal: number;
  includeFleet: boolean;
  includeInvoices: boolean;
  includeInspections: boolean;
  includeHikvision: boolean;
  includeSupportCalls: boolean;
  includeContracts?: boolean;
  contractReminderThresholds?: number[];
  lastDispatchedAt: string;
}

export interface BackgroundReminderServerStatus {
  smtpConfigured: boolean;
  smtpHost: string | null;
  enabled: boolean;
  recipientEmail: string;
  ccEmail: string;
  intervalHours: number;
  sendHourLocal: number;
  digestItemCount: number;
  overdueCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastDeliveryStatus: 'sent' | 'preview_logged' | 'failed' | 'skipped' | null;
  lastError: string | null;
  lastHtmlPreview: string | null;
  recentRuns: Array<{
    runAt: string;
    recipient: string;
    itemCount: number;
    status: 'sent' | 'preview_logged' | 'failed' | 'skipped';
    trigger: 'scheduled' | 'manual';
    note?: string;
  }>;
}

// ============================================================================
// 10. Ewidencja wag paczek zagranicznych (brutto + netto opakowania)
// ============================================================================

export type PackageDirection = 'export' | 'import';
export type PackagePackagingType =
  | 'cardboard'
  | 'pallet_wood'
  | 'plastic_foil'
  | 'mixed'
  | 'other';
export type ForeignPackageStatus = 'recorded' | 'verified' | 'archived';

export interface ForeignPackage {
  id: string;
  ownerId: string;
  companyId?: string;
  shipmentDate: string;
  direction: PackageDirection;
  trackingNumber: string;
  referenceCode: string;
  carrier: string;
  country: string;
  partnerName: string;
  packageCount: number;
  packagingType: PackagePackagingType;
  grossWeightKg: number;
  netProductWeightKg: number;
  packagingWeightKg: number;
  status: ForeignPackageStatus;
  notes: string;
  recordedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ForeignPackageFormData = Omit<
  ForeignPackage,
  'id' | 'ownerId' | 'createdAt' | 'updatedAt'
>;

// ============================================================================
// 11. Kontrola niezafakturowanych usług (ZK / realizacja / potwierdzenia)
// ============================================================================

export type UnbilledServiceStatus = 'open' | 'ready_for_invoice' | 'closed' | 'cancelled';

export type UnbilledServiceHistoryAction =
  | 'created'
  | 'updated'
  | 'completion_request_sent'
  | 'completion_confirmed'
  | 'invoicing_confirmed'
  | 'cancelled'
  | 'reopened';

export interface UnbilledServiceHistoryEntry {
  id: string;
  timestamp: string;
  actorUid: string;
  actorName: string;
  action: UnbilledServiceHistoryAction;
  fromStatus?: UnbilledServiceStatus;
  toStatus?: UnbilledServiceStatus;
  note: string;
}

export interface UnbilledService {
  id: string;
  ownerId: string;
  zkNumber: string;
  companyId: string;
  clientName: string;
  serviceDescription: string;
  responsiblePerson: string;
  forecastCompletionDate: string;
  notes: string;
  status: UnbilledServiceStatus;
  completionConfirmedAt: string;
  completionConfirmedBy: string;
  invoicingConfirmedAt: string;
  invoicingConfirmedBy: string;
  invoiceNumberRef: string;
  changeHistory: UnbilledServiceHistoryEntry[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type UnbilledServiceFormData = {
  zkNumber: string;
  companyId: string;
  clientName: string;
  serviceDescription: string;
  responsiblePerson: string;
  forecastCompletionDate: string;
  notes: string;
};

