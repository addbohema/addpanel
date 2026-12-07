import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  TrendingUp,
} from 'lucide-react';
import type {
  AdminModuleKey,
  CompanyRecord,
  ForeignPackage,
  HikvisionOrder,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
  UnbilledService,
} from '../types/admin';
import type { ServiceContract, Warranty } from '../types/contracts';
import { calculateExpiryStatus } from '../types/contracts';
import type {
  NotificationServerConfig,
  UserProfile,
  Vehicle,
} from '../types/fleet';
import {
  collectAllAdminUrgentTasks,
  evaluateDateUrgency,
  formatHours,
  formatWeightKg,
  getCurrentMonthKey,
  getCycleMonths,
  getTodayIso,
  isHikvisionOrderActive,
  isHikvisionOrderCompleted,
  isHikvisionOrderWatchOnHik,
} from '../utils/adminUtils';
import { evaluateUnbilledServiceDeadline } from '../utils/unbilledServicesUtils';
import { computeAllCompaniesProfitability } from '../utils/companyMetrics';
import {
  collectFleetDeadlines,
  formatNumberPl,
  formatPlDate,
  formatPln,
} from '../utils/fleetUtils';
import { formatOfferPln } from '../utils/offerUtils';
import type { RoleModulePermissions } from '../hooks/useTeamAccess';
import type { EffectivePermissions } from '../utils/rbac';
import { getProfitabilityBadgeClass } from './CompanyDetail360Drawer';
import {
  Button,
  KpiCard,
  PageHeader,
  StatusBadge,
  type KpiTone,
  type StatusTone,
} from './ui';

export type AdminNavigationTarget =
  | 'fleet-dashboard'
  | 'fleet-vehicles'
  | 'fleet-timeline'
  | 'fleet-notifications'
  | 'hikvision-active'
  | 'hikvision-watch'
  | 'hikvision-completed'
  | 'invoices-all'
  | 'invoices-urgent'
  | 'invoices-service'
  | 'invoices-periodic'
  | 'inspections-all'
  | 'inspections-urgent'
  | 'inspections-completed'
  | 'inspections-paid'
  | 'inspections-contract'
  | 'support-list'
  | 'support-calendar'
  | 'support-planned'
  | 'support-clients'
  | 'sales-all'
  | 'sales-drafts'
  | 'sales-sent'
  | 'sales-accepted'
  | 'sales-catalog'
  | 'packages-all'
  | 'packages-export'
  | 'packages-import'
  | 'packages-archived'
  | 'companies'
  | 'service-contracts'
  | 'unbilled-services'
  | 'settings';

interface AdminHomeViewProps {
  rolePermissions?: RoleModulePermissions | EffectivePermissions;
  effectivePermissions?: EffectivePermissions;
  teamRoleLabel?: string;
  resolvedDisplayName?: string;
  vehicles: Vehicle[];
  hikvisionOrders: HikvisionOrder[];
  recurringInvoices: RecurringInvoice[];
  serviceInspections: ServiceInspection[];
  supportLogs: SupportLog[];
  salesOffers: SalesOffer[];
  companies: CompanyRecord[];
  foreignPackages: ForeignPackage[];
  serviceContracts?: ServiceContract[];
  warranties?: Warranty[];
  unbilledServices?: UnbilledService[];
  loading: boolean;
  profile?: UserProfile | null;
  userEmail?: string;
  serverConfig?: NotificationServerConfig | null;
  gmailConnected?: boolean;
  gmailSenderEmail?: string | null;
  pushPermission?: NotificationPermission | 'unsupported';
  onNavigate: (tab: AdminNavigationTarget) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onOpenCompany360?: (companyId: string) => void;
  onOpenGlobalSearch?: () => void;
  onQuickCreate?: () => void;
}

type DashboardQueueModule = AdminModuleKey | 'contracts' | 'unbilledServices';
type QueueFilter = 'all' | DashboardQueueModule;
type UrgencyQuickFilter = 'all' | 'overdue' | 'warning';

interface DashboardUrgentItem {
  id: string;
  module: DashboardQueueModule;
  moduleLabel: string;
  title: string;
  subtitle: string;
  dueDate: string;
  daysRemaining: number;
  urgency: 'overdue' | 'warning';
  summaryText: string;
  metaTag: string;
  isTechnicalIdTag: boolean;
  recordId: string;
}

const DEFAULT_PERMISSIONS: RoleModulePermissions = {
  canAccessFleet: true,
  canAccessHikvision: true,
  canAccessSales: true,
  canAccessInvoices: true,
  canAccessInspections: true,
  canAccessSupport: true,
  canAccessCompanies: true,
  canAccessPackages: true,
  canAccessContracts: true,
  canAccessUnbilledServices: false,
  canViewMargins: true,
  canViewFinancials: true,
};

function isEffectivePermissions(
  perms: RoleModulePermissions | EffectivePermissions
): perms is EffectivePermissions {
  return 'canViewOffersPricing' in perms && 'canViewCompanyKpis' in perms;
}

function isTechnicalIdMetaTag(module: DashboardQueueModule, metaTag: string): boolean {
  if (!metaTag) return false;
  if (module === 'fleet' || module === 'contracts' || module === 'unbilledServices') return true;
  if (module === 'hikvision') {
    return metaTag.startsWith('SAP ') || /^[A-Z0-9/-]{3,}$/i.test(metaTag);
  }
  if (module === 'invoices') {
    return !['Ryczałt serwisowy', 'Faktura okresowa'].includes(metaTag);
  }
  return false;
}

interface DynamicKpiDescriptor {
  id: string;
  label: string;
  value: string;
  unit?: string;
  helper: string;
  tone?: KpiTone;
  active?: boolean;
  compactValue?: boolean;
  onClick: () => void;
}

export function AdminHomeView({
  rolePermissions = DEFAULT_PERMISSIONS,
  effectivePermissions,
  vehicles,
  hikvisionOrders,
  recurringInvoices,
  serviceInspections,
  supportLogs,
  salesOffers,
  companies,
  foreignPackages,
  serviceContracts = [],
  warranties = [],
  unbilledServices = [],
  loading,
  onNavigate,
  onSelectVehicle,
  onOpenCompany360,
  onOpenGlobalSearch,
  onQuickCreate,
}: AdminHomeViewProps) {
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyQuickFilter>('all');
  const [urgentExpanded, setUrgentExpanded] = useState(false);
  const queueSectionRef = useRef<HTMLElement | null>(null);

  const permsSource = effectivePermissions ?? rolePermissions ?? DEFAULT_PERMISSIONS;
  const perms = useMemo(() => {
    const granular = isEffectivePermissions(permsSource);
    const canViewContractsFinance = granular
      ? permsSource.canViewContractsFinance
      : Boolean(permsSource.canViewFinancials);
    const canViewCompanyKpis = granular
      ? permsSource.canViewCompanyKpis
      : Boolean(permsSource.canViewFinancials);
    const canViewOffersPricing = granular
      ? permsSource.canViewOffersPricing
      : Boolean(permsSource.canViewFinancials);
    const canCreateSales = granular ? permsSource.modules.sales.create : permsSource.canAccessSales;
    const canCreateCompanies = granular
      ? permsSource.modules.companies.create
      : permsSource.canAccessCompanies;
    const canCreateContracts = granular
      ? permsSource.modules.contracts.create
      : permsSource.canAccessContracts;
    return {
      canAccessFleet: permsSource.canAccessFleet,
      canAccessHikvision: permsSource.canAccessHikvision,
      canAccessSales: permsSource.canAccessSales,
      canAccessInvoices: permsSource.canAccessInvoices,
      canAccessInspections: permsSource.canAccessInspections,
      canAccessSupport: permsSource.canAccessSupport,
      canAccessCompanies: permsSource.canAccessCompanies,
      canAccessPackages: permsSource.canAccessPackages,
      canAccessContracts: permsSource.canAccessContracts,
      canAccessUnbilledServices: permsSource.canAccessUnbilledServices,
      canViewContractsFinance,
      canViewCompanyKpis,
      canViewOffersPricing,
      canCreateSales,
      canCreateCompanies,
      canCreateContracts,
    };
  }, [permsSource]);

  const currentMonth = getCurrentMonthKey();
  const todayIso = getTodayIso();

  // Fleet summary
  const activeVehicles = useMemo(
    () => vehicles.filter((v) => v.status !== 'archived'),
    [vehicles]
  );
  const fleetDeadlines = useMemo(() => collectFleetDeadlines(vehicles), [vehicles]);
  const fleetOverdue = fleetDeadlines.filter((d) => d.urgency === 'overdue').length;
  const fleetWarning = fleetDeadlines.filter((d) => d.urgency === 'warning').length;

  // Hikvision summary
  const activeHikOrders = useMemo(
    () => hikvisionOrders.filter(isHikvisionOrderActive),
    [hikvisionOrders]
  );
  const watchHikOrders = useMemo(
    () => hikvisionOrders.filter(isHikvisionOrderWatchOnHik),
    [hikvisionOrders]
  );
  const completedHikOrders = useMemo(
    () => hikvisionOrders.filter(isHikvisionOrderCompleted),
    [hikvisionOrders]
  );

  // Invoices summary
  const activeInvoices = useMemo(
    () => recurringInvoices.filter((i) => i.status === 'active'),
    [recurringInvoices]
  );
  const urgentInvoices = useMemo(
    () =>
      activeInvoices.filter(
        (i) => evaluateDateUrgency(i.nextDueDate, i.reminderDaysBefore).urgency !== 'ok'
      ),
    [activeInvoices]
  );

  // Service Inspections summary
  const activeInspections = useMemo(
    () => serviceInspections.filter((s) => s.status === 'active'),
    [serviceInspections]
  );
  const urgentInspections = useMemo(
    () =>
      activeInspections.filter(
        (s) => evaluateDateUrgency(s.nextDueDate, s.reminderDaysBefore).urgency !== 'ok'
      ),
    [activeInspections]
  );
  const completedInspectionsCount = useMemo(
    () =>
      serviceInspections.filter(
        (s) =>
          s.status === 'completed_once' ||
          Boolean(s.lastCompletedDate && s.lastCompletedDate.trim())
      ).length,
    [serviceInspections]
  );

  // Contracts & Warranties expiring/expired summary (strictly non-financial)
  const activeContracts = useMemo(
    () => serviceContracts.filter((c) => c.status === 'active'),
    [serviceContracts]
  );
  const activeWarranties = useMemo(
    () => warranties.filter((w) => w.status === 'active'),
    [warranties]
  );
  const expiringContractsAndWarranties = useMemo(() => {
    const items: DashboardUrgentItem[] = [];
    for (const c of activeContracts) {
      const exp = calculateExpiryStatus(c.validTo, c.status);
      if (!exp.isExpired && exp.daysRemaining > 30) continue;
      const compName = companies.find((cp) => cp.id === c.companyId)?.companyName || c.clientName;
      items.push({
        id: `contract-${c.id}`,
        module: 'contracts',
        moduleLabel: 'Umowy SLA',
        title: `${c.title} — ${compName}`,
        subtitle: `SLA ${c.slaResponseHours}h · ${c.includedSupportHoursMonth}h/mies.`,
        dueDate: c.validTo,
        daysRemaining: exp.daysRemaining,
        urgency: exp.isExpired ? 'overdue' : 'warning',
        summaryText: exp.label,
        metaTag: c.contractNumber,
        isTechnicalIdTag: true,
        recordId: c.id,
      });
    }
    for (const w of activeWarranties) {
      const exp = calculateExpiryStatus(w.validTo, w.status);
      if (!exp.isExpired && exp.daysRemaining > 30) continue;
      const compName = companies.find((cp) => cp.id === w.companyId)?.companyName || w.clientName;
      items.push({
        id: `warranty-${w.id}`,
        module: 'contracts',
        moduleLabel: 'Gwarancje',
        title: `${w.deviceName || w.installationScope || w.title} — ${compName}`,
        subtitle:
          w.warrantyType === 'add_workmanship'
            ? 'Gwarancja wykonawcza ADD'
            : `Gwarancja producenta${w.providerName ? `: ${w.providerName}` : ''}`,
        dueDate: w.validTo,
        daysRemaining: exp.daysRemaining,
        urgency: exp.isExpired ? 'overdue' : 'warning',
        summaryText: exp.label,
        metaTag: w.warrantyNumber,
        isTechnicalIdTag: true,
        recordId: w.id,
      });
    }
    return items;
  }, [activeContracts, activeWarranties, companies]);

  // Unbilled Services summary (automatic Po terminie strictly for status === 'open')
  const openUnbilledServices = useMemo(
    () => (perms.canAccessUnbilledServices ? unbilledServices.filter((u) => u.status === 'open') : []),
    [perms.canAccessUnbilledServices, unbilledServices]
  );
  const readyUnbilledServicesCount = useMemo(
    () =>
      perms.canAccessUnbilledServices
        ? unbilledServices.filter((u) => u.status === 'ready_for_invoice').length
        : 0,
    [perms.canAccessUnbilledServices, unbilledServices]
  );
  const urgentUnbilledTasks = useMemo<DashboardUrgentItem[]>(() => {
    if (!perms.canAccessUnbilledServices) return [];
    const items: DashboardUrgentItem[] = [];
    for (const u of openUnbilledServices) {
      const evalRes = evaluateUnbilledServiceDeadline(u, todayIso);
      if (!evalRes.isOverdue && !evalRes.isWarning) continue;
      items.push({
        id: `unbilled-${u.id}`,
        module: 'unbilledServices',
        moduleLabel: 'Niezafakturowane',
        title: `${u.clientName} — ${u.serviceDescription}`,
        subtitle: `Odp.: ${u.responsiblePerson}`,
        dueDate: u.forecastCompletionDate,
        daysRemaining: evalRes.daysRemaining ?? 0,
        urgency: evalRes.isOverdue ? 'overdue' : 'warning',
        summaryText: evalRes.summaryText,
        metaTag: u.zkNumber,
        isTechnicalIdTag: true,
        recordId: u.id,
      });
    }
    return items;
  }, [perms.canAccessUnbilledServices, openUnbilledServices, todayIso]);
  const unbilledOverdueCount = useMemo(
    () => urgentUnbilledTasks.filter((t) => t.urgency === 'overdue').length,
    [urgentUnbilledTasks]
  );

  // Support Hours summary
  const monthSupportLogs = useMemo(
    () => supportLogs.filter((l) => l.date.startsWith(currentMonth)),
    [supportLogs, currentMonth]
  );
  const plannedSupportLogs = useMemo(
    () =>
      supportLogs
        .filter((l) => l.status === 'planned')
        .sort((a, b) =>
          `${a.date} ${a.startTime || ''}`.localeCompare(`${b.date} ${b.startTime || ''}`)
        ),
    [supportLogs]
  );
  const monthSupportHours = useMemo(
    () => monthSupportLogs.reduce((sum, l) => sum + (l.hours || 0), 0),
    [monthSupportLogs]
  );
  const monthSupportBillableHours = useMemo(
    () =>
      monthSupportLogs
        .filter((l) => l.billingMode === 'billable')
        .reduce((sum, l) => sum + (l.hours || 0), 0),
    [monthSupportLogs]
  );
  const monthSupportContractHours = useMemo(
    () =>
      monthSupportLogs
        .filter((l) => l.billingMode === 'contract')
        .reduce((sum, l) => sum + (l.hours || 0), 0),
    [monthSupportLogs]
  );
  const monthSupportWarrantyHours = useMemo(
    () =>
      monthSupportLogs
        .filter((l) => l.billingMode === 'warranty')
        .reduce((sum, l) => sum + (l.hours || 0), 0),
    [monthSupportLogs]
  );
  const monthSupportClientsCount = useMemo(
    () => new Set(monthSupportLogs.map((l) => l.clientName.trim().toLowerCase())).size,
    [monthSupportLogs]
  );
  const prevMonthKey = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    const d = new Date(y, (m || 1) - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [currentMonth]);
  const prevMonthSupportHours = useMemo(
    () =>
      supportLogs
        .filter((l) => l.date.startsWith(prevMonthKey))
        .reduce((sum, l) => sum + (l.hours || 0), 0),
    [supportLogs, prevMonthKey]
  );
  const monthTopSupportClients = useMemo(() => {
    const byClient = new Map<string, number>();
    for (const l of monthSupportLogs) {
      const key = l.clientName.trim() || 'Inny';
      byClient.set(key, (byClient.get(key) || 0) + (l.hours || 0));
    }
    return Array.from(byClient.entries())
      .map(([name, hours]) => ({ name, hours }))
      .sort((a, b) => b.hours - a.hours)
      .slice(0, 3);
  }, [monthSupportLogs]);

  // Management Recurring Revenue (MRR / ARR) KPIs — computed ONLY when permitted
  const canShowExecutiveMrr =
    perms.canViewCompanyKpis && perms.canViewContractsFinance && perms.canAccessInvoices;

  const mrrMetrics = useMemo(() => {
    if (!canShowExecutiveMrr) {
      return {
        invoicesMrr: 0,
        serviceMrr: 0,
        periodicMrr: 0,
        paidInspectionsAnnual: 0,
        totalArr: 0,
      };
    }
    let serviceMrr = 0;
    let periodicMrr = 0;
    for (const inv of activeInvoices) {
      const monthlyShare = (inv.netAmountPln || 0) / getCycleMonths(inv.billingCycle);
      if (inv.invoiceCategory === 'service') serviceMrr += monthlyShare;
      else periodicMrr += monthlyShare;
    }
    const invoicesMrr = serviceMrr + periodicMrr;
    const paidInspectionsAnnual = perms.canAccessInspections
      ? activeInspections.reduce((sum, insp) => {
          if (insp.billingType !== 'paid' || !insp.priceNetPln || insp.intervalMonths <= 0) {
            return sum;
          }
          return sum + insp.priceNetPln * (12 / insp.intervalMonths);
        }, 0)
      : 0;
    const totalArr = invoicesMrr * 12 + paidInspectionsAnnual;
    return {
      invoicesMrr: Math.round(invoicesMrr * 100) / 100,
      serviceMrr: Math.round(serviceMrr * 100) / 100,
      periodicMrr: Math.round(periodicMrr * 100) / 100,
      paidInspectionsAnnual: Math.round(paidInspectionsAnnual * 100) / 100,
      totalArr: Math.round(totalArr * 100) / 100,
    };
  }, [canShowExecutiveMrr, activeInvoices, activeInspections, perms.canAccessInspections]);

  // Sales Offers summary (pricing strictly gated by canViewOffersPricing)
  const salesDraftCount = useMemo(
    () => salesOffers.filter((o) => o.status === 'draft').length,
    [salesOffers]
  );
  const salesSentCount = useMemo(
    () => salesOffers.filter((o) => o.status === 'sent').length,
    [salesOffers]
  );
  const salesAcceptedCount = useMemo(
    () => salesOffers.filter((o) => o.status === 'accepted').length,
    [salesOffers]
  );
  const salesAcceptedNet = useMemo(
    () =>
      perms.canViewOffersPricing
        ? salesOffers
            .filter((o) => o.status === 'accepted')
            .reduce((sum, o) => sum + (o.totalNet || 0), 0)
        : 0,
    [salesOffers, perms.canViewOffersPricing]
  );
  const salesConversionRate = useMemo(() => {
    const decided = salesOffers.filter(
      (o) => o.status === 'sent' || o.status === 'accepted' || o.status === 'rejected'
    ).length;
    if (decided === 0) return null;
    return Math.round((salesAcceptedCount / decided) * 100);
  }, [salesOffers, salesAcceptedCount]);
  const salesPipelineNet = useMemo(
    () =>
      perms.canViewOffersPricing
        ? salesOffers
            .filter((o) => o.status === 'draft' || o.status === 'sent')
            .reduce((sum, o) => sum + (o.totalNet || 0), 0)
        : 0,
    [salesOffers, perms.canViewOffersPricing]
  );

  // B2B Companies & Sites
  const activeCompaniesCount = useMemo(
    () => companies.filter((c) => c.active !== false).length,
    [companies]
  );
  const totalCompanySitesCount = useMemo(
    () => companies.reduce((sum, c) => sum + (c.sites?.length || 0), 0),
    [companies]
  );

  // Foreign Packages Weights
  const activePackages = useMemo(
    () => foreignPackages.filter((p) => p.status !== 'archived'),
    [foreignPackages]
  );
  const monthPackagesGrossKg = useMemo(
    () =>
      activePackages
        .filter((p) => p.shipmentDate.startsWith(currentMonth))
        .reduce((sum, p) => sum + (p.grossWeightKg || 0), 0),
    [activePackages, currentMonth]
  );
  const monthPackagesPackagingKg = useMemo(
    () =>
      activePackages
        .filter((p) => p.shipmentDate.startsWith(currentMonth))
        .reduce((sum, p) => sum + (p.packagingWeightKg || 0), 0),
    [activePackages, currentMonth]
  );

  // Contract Profitability (only when company_kpis & contracts_services granted)
  const canShowContractProfitability =
    perms.canViewCompanyKpis && perms.canViewContractsFinance && perms.canAccessCompanies;

  const profitabilitySummary = useMemo(
    () =>
      canShowContractProfitability
        ? computeAllCompaniesProfitability(companies, recurringInvoices, supportLogs, currentMonth)
        : {
            byCompanyId: new Map(),
            exceededCompanies: [],
            warningCompanies: [],
          },
    [canShowContractProfitability, companies, recurringInvoices, supportLogs, currentMonth]
  );
  const exceededPackages = profitabilitySummary.exceededCompanies;
  const warningPackages = profitabilitySummary.warningCompanies;
  const monitoredPackages = useMemo(
    () =>
      Array.from(profitabilitySummary.byCompanyId.values()).filter(
        (m) => m.monthlyHoursLimit > 0
      ),
    [profitabilitySummary]
  );

  // Unified Priority Queue ("Wymaga uwagi") across all permitted deadline modules
  const allUrgentTasks = useMemo<DashboardUrgentItem[]>(() => {
    const base = collectAllAdminUrgentTasks({
      vehicles: perms.canAccessFleet ? vehicles : [],
      hikvisionOrders: perms.canAccessHikvision ? hikvisionOrders : [],
      recurringInvoices: perms.canAccessInvoices ? recurringInvoices : [],
      serviceInspections: perms.canAccessInspections ? serviceInspections : [],
      canViewContractsFinance: perms.canViewContractsFinance,
    }).map<DashboardUrgentItem>((t) => ({
      ...t,
      urgency: t.urgency === 'overdue' ? 'overdue' : 'warning',
      isTechnicalIdTag: isTechnicalIdMetaTag(t.module, t.metaTag),
    }));

    const combined = [
      ...base,
      ...(perms.canAccessContracts ? expiringContractsAndWarranties : []),
      ...(perms.canAccessUnbilledServices ? urgentUnbilledTasks : []),
    ];

    const weight = { overdue: 0, warning: 1 };
    return combined.sort((a, b) => {
      if (weight[a.urgency] !== weight[b.urgency]) {
        return weight[a.urgency] - weight[b.urgency];
      }
      return a.daysRemaining - b.daysRemaining;
    });
  }, [
    perms.canAccessFleet,
    perms.canAccessHikvision,
    perms.canAccessInvoices,
    perms.canAccessInspections,
    perms.canAccessContracts,
    perms.canAccessUnbilledServices,
    perms.canViewContractsFinance,
    vehicles,
    hikvisionOrders,
    recurringInvoices,
    serviceInspections,
    expiringContractsAndWarranties,
    urgentUnbilledTasks,
  ]);

  const hasDeadlineModules =
    perms.canAccessFleet ||
    perms.canAccessHikvision ||
    perms.canAccessInvoices ||
    perms.canAccessInspections ||
    perms.canAccessContracts ||
    perms.canAccessUnbilledServices;

  const visibleQueueTabs = useMemo(() => {
    const list: Array<{ id: QueueFilter; label: string }> = [{ id: 'all', label: 'Wszystkie' }];
    if (perms.canAccessFleet) list.push({ id: 'fleet', label: 'Flota' });
    if (perms.canAccessHikvision) list.push({ id: 'hikvision', label: 'Hikvision' });
    if (perms.canAccessInvoices) list.push({ id: 'invoices', label: 'Dokumenty' });
    if (perms.canAccessInspections) list.push({ id: 'inspections', label: 'Przeglądy' });
    if (perms.canAccessContracts) list.push({ id: 'contracts', label: 'Umowy i gwarancje' });
    if (perms.canAccessUnbilledServices) {
      list.push({ id: 'unbilledServices', label: 'Niezafakturowane' });
    }
    return list;
  }, [perms]);

  const effectiveQueueFilter: QueueFilter = visibleQueueTabs.some((t) => t.id === queueFilter)
    ? queueFilter
    : 'all';

  const overdueTotal = allUrgentTasks.filter((t) => t.urgency === 'overdue').length;
  const warningTotal = allUrgentTasks.filter((t) => t.urgency === 'warning').length;

  const filteredUrgentTasks = useMemo(() => {
    return allUrgentTasks
      .filter((t) => (effectiveQueueFilter === 'all' ? true : t.module === effectiveQueueFilter))
      .filter((t) => (urgencyFilter === 'all' ? true : t.urgency === urgencyFilter));
  }, [allUrgentTasks, effectiveQueueFilter, urgencyFilter]);

  const DEFAULT_URGENT_LIMIT = 6;
  const visibleUrgentTasks = urgentExpanded
    ? filteredUrgentTasks
    : filteredUrgentTasks.slice(0, DEFAULT_URGENT_LIMIT);
  const hiddenUrgentCount = Math.max(0, filteredUrgentTasks.length - visibleUrgentTasks.length);

  const jumpToUrgentQueue = (nextUrgency: UrgencyQuickFilter) => {
    setQueueFilter('all');
    setUrgencyFilter((prev) => (prev === nextUrgency ? 'all' : nextUrgency));
    setUrgentExpanded(false);
    window.requestAnimationFrame(() => {
      queueSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleOpenUrgentTask = (task: DashboardUrgentItem) => {
    if (task.module === 'fleet') {
      const found = vehicles.find((v) => v.id === task.recordId);
      if (found) {
        onSelectVehicle(found);
        return;
      }
      onNavigate('fleet-timeline');
      return;
    }
    if (task.module === 'hikvision') {
      onNavigate(task.urgency === 'overdue' ? 'hikvision-watch' : 'hikvision-active');
      return;
    }
    if (task.module === 'invoices') {
      onNavigate('invoices-urgent');
      return;
    }
    if (task.module === 'inspections') {
      onNavigate('inspections-urgent');
      return;
    }
    if (task.module === 'contracts') {
      onNavigate('service-contracts');
      return;
    }
    if (task.module === 'unbilledServices') {
      onNavigate('unbilled-services');
    }
  };

  // Dynamic subtitle generated strictly from permitted modules
  const dynamicSubtitle = useMemo(() => {
    const scopeLabels: string[] = [];
    if (perms.canAccessCompanies) scopeLabels.push('firmy B2B');
    if (perms.canAccessSales) scopeLabels.push('oferty handlowe');
    if (perms.canAccessContracts) scopeLabels.push('umowy i gwarancje');
    if (perms.canAccessUnbilledServices) scopeLabels.push('niezafakturowane usługi');
    if (perms.canAccessHikvision) scopeLabels.push('zamówienia Hikvision');
    if (perms.canAccessInspections) scopeLabels.push('przeglądy serwisowe');
    if (perms.canAccessSupport) scopeLabels.push('wsparcie techniczne');
    if (perms.canAccessInvoices) scopeLabels.push('dokumenty okresowe');
    if (perms.canAccessFleet) scopeLabels.push('flota');
    if (perms.canAccessPackages) scopeLabels.push('paczki zagraniczne');

    if (scopeLabels.length === 0) {
      return 'Widok operacyjny konta — brak aktywnych modułów biznesowych dla przypisanych ról.';
    }
    if (scopeLabels.length <= 4) {
      return `Aktywny zakres: ${scopeLabels.join(', ')}.`;
    }
    return `Priorytetowe terminy, wskaźniki operacyjne i szybkie przejścia (${scopeLabels
      .slice(0, 4)
      .join(', ')} i więcej).`;
  }, [perms]);

  // Dynamic Clickable KPIs driven purely by effectivePermissions (max 4 high-signal KPIs)
  const dynamicKpis = useMemo<DynamicKpiDescriptor[]>(() => {
    const cards: DynamicKpiDescriptor[] = [];

    if (hasDeadlineModules) {
      cards.push({
        id: 'overdue',
        label: 'Po terminie',
        value: loading ? '—' : formatNumberPl(overdueTotal),
        unit: loading ? undefined : 'poz.',
        helper: overdueTotal > 0 ? 'Kliknij, aby odfiltrować kolejkę' : 'Brak zaległych spraw',
        tone: overdueTotal > 0 ? 'danger' : 'default',
        active: urgencyFilter === 'overdue',
        onClick: () => jumpToUrgentQueue('overdue'),
      });
      cards.push({
        id: 'warning',
        label: 'Zbliżające się terminy',
        value: loading ? '—' : formatNumberPl(warningTotal),
        unit: loading ? undefined : 'poz.',
        helper: warningTotal > 0 ? 'Kliknij, aby zobaczyć nadchodzące' : 'Spokojny horyzont',
        tone: warningTotal > 0 ? 'warning' : 'default',
        active: urgencyFilter === 'warning',
        onClick: () => jumpToUrgentQueue('warning'),
      });
    }

    if (canShowExecutiveMrr) {
      cards.push({
        id: 'executive-mrr',
        label: 'Przychód miesięczny (MRR)',
        value: loading ? '—' : formatNumberPl(Math.round(mrrMetrics.invoicesMrr)),
        unit: loading ? undefined : 'zł',
        helper: `ARR netto: ${formatPln(Math.round(mrrMetrics.totalArr))}`,
        compactValue: true,
        onClick: () => onNavigate('invoices-all'),
      });
    }

    if (perms.canAccessContracts) {
      const expiringCount = expiringContractsAndWarranties.length;
      cards.push({
        id: 'contracts-expiring',
        label: expiringCount > 0 ? 'Umowy i gwarancje ≤30d' : 'Aktywne umowy i gwarancje',
        value: loading
          ? '—'
          : formatNumberPl(
              expiringCount > 0 ? expiringCount : activeContracts.length + activeWarranties.length
            ),
        unit: loading ? undefined : 'poz.',
        helper: `${formatNumberPl(activeContracts.length)} umów · ${formatNumberPl(
          activeWarranties.length
        )} gwarancji`,
        tone: expiringCount > 0 ? 'warning' : 'default',
        onClick: () => onNavigate('service-contracts'),
      });
    }

    if (perms.canAccessUnbilledServices) {
      const activeUnbilledCount = openUnbilledServices.length + readyUnbilledServicesCount;
      cards.push({
        id: 'unbilled-services',
        label: unbilledOverdueCount > 0 ? 'Niezafakturowane po terminie' : 'Niezafakturowane usługi',
        value: loading
          ? '—'
          : formatNumberPl(unbilledOverdueCount > 0 ? unbilledOverdueCount : activeUnbilledCount),
        unit: loading ? undefined : 'poz.',
        helper: `Otwarte: ${formatNumberPl(openUnbilledServices.length)} · Do faktury: ${formatNumberPl(
          readyUnbilledServicesCount
        )}`,
        tone: unbilledOverdueCount > 0 ? 'danger' : readyUnbilledServicesCount > 0 ? 'warning' : 'default',
        onClick: () => onNavigate('unbilled-services'),
      });
    }

    if (perms.canAccessSales) {
      cards.push({
        id: 'sales-open',
        label: 'Oferty w toku',
        value: loading ? '—' : formatNumberPl(salesDraftCount + salesSentCount),
        unit: loading ? undefined : 'szt.',
        helper: `Robocze: ${formatNumberPl(salesDraftCount)} · Wysłane: ${formatNumberPl(
          salesSentCount
        )}`,
        tone: salesSentCount > 0 ? 'warning' : 'default',
        onClick: () => onNavigate(salesSentCount > 0 ? 'sales-sent' : 'sales-drafts'),
      });

      if (perms.canViewOffersPricing) {
        cards.push({
          id: 'sales-pipeline-pln',
          label: 'Netto w toku (oferty)',
          value: loading ? '—' : formatNumberPl(Math.round(salesPipelineNet)),
          unit: loading ? undefined : 'zł',
          helper: `Zaakceptowane: ${formatNumberPl(salesAcceptedCount)} szt.`,
          compactValue: true,
          onClick: () => onNavigate('sales-all'),
        });
      }

      cards.push({
        id: 'sales-accepted',
        label: 'Zaakceptowane oferty',
        value: loading ? '—' : formatNumberPl(salesAcceptedCount),
        unit: loading ? undefined : 'szt.',
        helper:
          salesConversionRate !== null
            ? `Skuteczność ${salesConversionRate}%`
            : 'Wygrane oferty handlowe',
        tone: salesAcceptedCount > 0 ? 'success' : 'default',
        onClick: () => onNavigate('sales-accepted'),
      });
    }

    if (perms.canAccessHikvision) {
      cards.push({
        id: 'hikvision-zd',
        label: 'Zamówienia Hikvision (ZD)',
        value: loading ? '—' : formatNumberPl(activeHikOrders.length),
        unit: loading ? undefined : 'szt.',
        helper:
          watchHikOrders.length > 0
            ? `${formatNumberPl(watchHikOrders.length)} do pilnowania w portalu`
            : `Zakończone: ${formatNumberPl(completedHikOrders.length)} szt.`,
        tone: watchHikOrders.length > 0 ? 'danger' : 'default',
        onClick: () =>
          onNavigate(watchHikOrders.length > 0 ? 'hikvision-watch' : 'hikvision-active'),
      });
    }

    if (perms.canAccessSupport) {
      cards.push({
        id: 'support-hours',
        label: 'Wsparcie techniczne (mies.)',
        value: loading ? '—' : formatNumberPl(Number(monthSupportHours.toFixed(1))),
        unit: loading ? undefined : 'h',
        helper: `${formatNumberPl(monthSupportLogs.length)} wpisów · ${formatNumberPl(
          monthSupportClientsCount
        )} klientów`,
        onClick: () => onNavigate('support-list'),
      });

      cards.push({
        id: 'support-planned',
        label: 'Zaplanowane calle',
        value: loading ? '—' : formatNumberPl(plannedSupportLogs.length),
        unit: loading ? undefined : 'szt.',
        helper:
          plannedSupportLogs.length > 0
            ? 'Nadchodzące spotkania supportowe'
            : 'Brak zaplanowanych spotkań',
        tone: plannedSupportLogs.length > 0 ? 'warning' : 'default',
        onClick: () => onNavigate('support-planned'),
      });
    }

    if (perms.canAccessInspections) {
      cards.push({
        id: 'inspections-active',
        label: 'Aktywne przeglądy',
        value: loading ? '—' : formatNumberPl(activeInspections.length),
        unit: loading ? undefined : 'szt.',
        helper:
          urgentInspections.length > 0
            ? `${formatNumberPl(urgentInspections.length)} z pilnym terminem`
            : `Wykonane: ${formatNumberPl(completedInspectionsCount)} szt.`,
        tone: urgentInspections.length > 0 ? 'warning' : 'default',
        onClick: () =>
          onNavigate(urgentInspections.length > 0 ? 'inspections-urgent' : 'inspections-all'),
      });
    }

    if (perms.canAccessCompanies) {
      cards.push({
        id: 'companies-active',
        label: 'Firmy B2B',
        value: loading ? '—' : formatNumberPl(activeCompaniesCount),
        unit: loading ? undefined : 'szt.',
        helper: `${formatNumberPl(totalCompanySitesCount)} obiektów technicznych`,
        onClick: () => onNavigate('companies'),
      });
    }

    if (perms.canAccessPackages) {
      cards.push({
        id: 'packages-gross',
        label: 'Paczki zagraniczne (mies.)',
        value: loading ? '—' : formatNumberPl(Number(monthPackagesGrossKg.toFixed(1))),
        unit: loading ? undefined : 'kg',
        helper: `Opakowania: ${formatWeightKg(monthPackagesPackagingKg)}`,
        onClick: () => onNavigate('packages-all'),
      });
    }

    if (perms.canAccessFleet) {
      cards.push({
        id: 'fleet-vehicles',
        label: 'Pojazdy aktywne',
        value: loading ? '—' : formatNumberPl(activeVehicles.length),
        unit: loading ? undefined : 'szt.',
        helper:
          fleetOverdue > 0
            ? `${formatNumberPl(fleetOverdue)} po terminie`
            : `${formatNumberPl(fleetWarning)} wkrótce`,
        tone: fleetOverdue > 0 ? 'danger' : fleetWarning > 0 ? 'warning' : 'default',
        onClick: () => onNavigate('fleet-vehicles'),
      });
    }

    return cards.slice(0, 4);
  }, [
    hasDeadlineModules,
    loading,
    overdueTotal,
    warningTotal,
    urgencyFilter,
    canShowExecutiveMrr,
    mrrMetrics,
    perms,
    expiringContractsAndWarranties.length,
    activeContracts.length,
    activeWarranties.length,
    salesDraftCount,
    salesSentCount,
    salesPipelineNet,
    salesAcceptedCount,
    salesConversionRate,
    activeHikOrders.length,
    watchHikOrders.length,
    completedHikOrders.length,
    monthSupportHours,
    monthSupportLogs.length,
    monthSupportClientsCount,
    plannedSupportLogs.length,
    activeInspections.length,
    urgentInspections.length,
    completedInspectionsCount,
    activeCompaniesCount,
    totalCompanySitesCount,
    monthPackagesGrossKg,
    monthPackagesPackagingKg,
    activeVehicles.length,
    fleetOverdue,
    fleetWarning,
    onNavigate,
    openUnbilledServices.length,
    readyUnbilledServicesCount,
    unbilledOverdueCount,
  ]);

  const hasNoDeadlineRecords =
    (!perms.canAccessFleet || vehicles.length === 0) &&
    (!perms.canAccessHikvision || hikvisionOrders.length === 0) &&
    (!perms.canAccessInvoices || recurringInvoices.length === 0) &&
    (!perms.canAccessInspections || serviceInspections.length === 0) &&
    (!perms.canAccessContracts || (serviceContracts.length === 0 && warranties.length === 0)) &&
    (!perms.canAccessUnbilledServices || unbilledServices.length === 0);

  const hasActiveQueueFilter = effectiveQueueFilter !== 'all' || urgencyFilter !== 'all';

  const canShowExecutiveSummary =
    perms.canViewCompanyKpis &&
    ((perms.canAccessInvoices && perms.canViewContractsFinance) || perms.canAccessSupport);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pulpit"
        description={dynamicSubtitle}
      />

      {/* Dynamic Clickable KPIs driven strictly by effectivePermissions */}
      {dynamicKpis.length > 0 && (
        <section
          aria-label="Kluczowe wskaźniki operacyjne"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 xl:gap-5"
        >
          {dynamicKpis.map((kpi) => (
            <KpiCard
              key={kpi.id}
              label={kpi.label}
              value={kpi.value}
              unit={kpi.unit}
              helper={kpi.helper}
              tone={kpi.tone}
              active={kpi.active}
              compactValue={kpi.compactValue}
              onClick={kpi.onClick}
            />
          ))}
        </section>
      )}

      {/* Two-Column Asymmetric Workspace (Main Priority Queue ~65% / Complementary ~35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
        {/* Left Column: Priority Queue (~65% width) */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          {hasDeadlineModules && (
            <section
              ref={queueSectionRef}
              aria-labelledby="urgent-queue-heading"
              className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden scroll-mt-20 shadow-[var(--shadow-subtle)]"
            >
              <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--color-add-border)] space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2
                        id="urgent-queue-heading"
                        className="font-display text-[18px] font-semibold text-[var(--color-add-graphite)] leading-snug"
                      >
                        Wymaga uwagi
                      </h2>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] tabular-nums text-[12px] font-medium text-[var(--color-add-graphite)]">
                        {formatNumberPl(allUrgentTasks.length)}
                      </span>
                    </div>
                    <p className="text-[12px] sm:text-[13px] font-normal text-[var(--color-add-text-secondary)] mt-1">
                      Zaległe i najbliższe terminy z aktywnych modułów, uporządkowane według pilności.
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="Filtr pilności"
                    className="inline-flex items-center bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md p-0.5 self-start sm:self-auto shrink-0"
                  >
                    {(
                      [
                        { id: 'all', label: 'Wszystkie', count: allUrgentTasks.length },
                        { id: 'overdue', label: 'Po terminie', count: overdueTotal },
                        { id: 'warning', label: 'Wkrótce', count: warningTotal },
                      ] as const
                    ).map((item) => {
                      const isActive = urgencyFilter === item.id;
                      const countBadgeClass =
                        item.id === 'overdue' && item.count > 0
                          ? 'bg-[#FEF2F2] text-[var(--color-add-danger)] font-medium'
                          : item.id === 'warning' && item.count > 0
                            ? 'bg-[#FFFBEB] text-[var(--color-add-warning)] font-medium'
                            : 'bg-[var(--color-add-border)] text-[var(--color-add-text-secondary)]';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            setUrgencyFilter(item.id);
                            setUrgentExpanded(false);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] rounded transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30 ${
                            isActive
                              ? 'bg-white text-[var(--color-add-graphite)] font-medium border border-[var(--color-add-border)] shadow-sm'
                              : 'border border-transparent text-[var(--color-add-text-secondary)] font-normal hover:text-[var(--color-add-graphite)]'
                          }`}
                        >
                          <span>{item.label}</span>
                          <span
                            className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded-full tabular-nums text-[12px] leading-none ${countBadgeClass}`}
                          >
                            {formatNumberPl(item.count)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {visibleQueueTabs.length > 2 && (
                  <div
                    role="group"
                    aria-label="Filtr modułu"
                    className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[var(--color-add-border-subtle)]"
                  >
                    {visibleQueueTabs.map((tab) => {
                      const count =
                        tab.id === 'all'
                          ? allUrgentTasks.filter((t) =>
                              urgencyFilter === 'all' ? true : t.urgency === urgencyFilter
                            ).length
                          : allUrgentTasks.filter(
                              (t) =>
                                t.module === tab.id &&
                                (urgencyFilter === 'all' ? true : t.urgency === urgencyFilter)
                            ).length;
                      const active = effectiveQueueFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setQueueFilter(tab.id);
                            setUrgentExpanded(false);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[13px] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30 ${
                            active
                              ? 'bg-[var(--color-add-graphite)] text-white border-[var(--color-add-graphite)] font-medium'
                              : 'bg-white text-[var(--color-add-text-secondary)] border-[var(--color-add-border)] font-normal hover:bg-[var(--color-add-canvas)] hover:text-[var(--color-add-graphite)]'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded tabular-nums text-[12px] font-medium leading-none ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-[var(--color-add-canvas)] text-[var(--color-add-text-secondary)]'
                            }`}
                          >
                            {formatNumberPl(count)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {loading ? (
                <div className="divide-y divide-[var(--color-add-border)]" aria-busy="true">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-72 max-w-full bg-[#EAECEF] rounded animate-pulse" />
                        <div className="h-3.5 w-56 max-w-full bg-[#F0F1F3] rounded animate-pulse" />
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <div className="h-6 w-24 bg-[#F0F1F3] rounded animate-pulse" />
                        <div className="h-8 w-20 bg-[#EAECEF] rounded animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredUrgentTasks.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  {hasNoDeadlineRecords ? (
                    <div className="max-w-md mx-auto">
                      <div className="w-12 h-12 mx-auto rounded-full bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] flex items-center justify-center mb-3">
                        <CalendarClock className="w-5 h-5 text-[var(--color-add-text-secondary)]" />
                      </div>
                      <p className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
                        Kolejka terminów jest pusta
                      </p>
                      <p className="text-xs sm:text-sm text-[var(--color-add-text-secondary)] mt-1.5 leading-relaxed">
                        Nadchodzące i zaległe terminy z aktywnych modułów pojawią się tutaj automatycznie.
                      </p>
                    </div>
                  ) : hasActiveQueueFilter && allUrgentTasks.length > 0 ? (
                    <div className="max-w-md mx-auto">
                      <p className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
                        Brak wpisów dla wybranego filtra
                      </p>
                      <p className="text-xs sm:text-sm text-[var(--color-add-text-secondary)] mt-1.5">
                        W pozostałych filtrach oczekuje{' '}
                        <span className="tabular-nums font-semibold text-[var(--color-add-graphite)]">
                          {formatNumberPl(allUrgentTasks.length)}
                        </span>{' '}
                        spraw.
                      </p>
                      <div className="mt-4">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setQueueFilter('all');
                            setUrgencyFilter('all');
                          }}
                        >
                          Pokaż wszystkie sprawy
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-md mx-auto">
                      <div className="w-12 h-12 mx-auto rounded-full bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center mb-3">
                        <CheckCircle2 className="w-6 h-6 text-[var(--color-add-success)]" />
                      </div>
                      <p className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
                        Wszystkie monitorowane terminy są pod kontrolą
                      </p>
                      <p className="text-xs sm:text-sm text-[var(--color-add-text-secondary)] mt-1.5">
                        Żaden z bieżących terminów nie wymaga teraz pilnej reakcji.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <ul className="divide-y divide-[var(--color-add-border)]">
                    {visibleUrgentTasks.map((task) => {
                      const statusTone: StatusTone =
                        task.urgency === 'overdue' ? 'danger' : 'warning';
                      const statusLabel =
                        task.urgency === 'overdue' ? 'Po terminie' : 'Wkrótce';

                      return (
                        <li
                          key={task.id}
                          className="relative group px-5 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-5 hover:bg-[var(--color-add-canvas)] focus-within:bg-[var(--color-add-canvas)] transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <p className="font-display text-[15px] font-medium text-[var(--color-add-graphite)] group-hover:text-[var(--color-add-red)] transition-colors leading-snug truncate">
                              {task.title}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--color-add-text-secondary)]">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] text-[12px] font-medium text-[var(--color-add-text-secondary)] whitespace-nowrap">
                                {task.moduleLabel}
                              </span>
                              {task.metaTag && (
                                <span
                                  className={`font-medium text-[var(--color-add-graphite)] whitespace-nowrap tabular-nums ${
                                    task.isTechnicalIdTag ? 'font-mono' : ''
                                  }`}
                                >
                                  {task.metaTag}
                                </span>
                              )}
                              {task.subtitle && (
                                <>
                                  <span aria-hidden="true" className="text-[#9CA3AF]">
                                    ·
                                  </span>
                                  <span className="truncate max-w-full sm:max-w-[420px] text-[var(--color-add-text-secondary)]">
                                    {task.subtitle}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-3 sm:gap-4 shrink-0">
                            <div className="text-left md:text-right min-w-[120px]">
                              <p className="text-[13px] tabular-nums font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                                {formatPlDate(task.dueDate)}
                              </p>
                              <p
                                className={`text-[12px] tabular-nums font-medium mt-0.5 whitespace-nowrap ${
                                  task.urgency === 'overdue'
                                    ? 'text-[var(--color-add-danger)]'
                                    : 'text-[var(--color-add-warning)]'
                                }`}
                              >
                                {task.summaryText}
                              </p>
                            </div>

                            <div className="min-w-[104px] flex justify-start md:justify-end">
                              <StatusBadge label={statusLabel} tone={statusTone} dot />
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenUrgentTask(task)}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 min-w-[88px] text-[13px] font-medium text-[var(--color-add-graphite)] bg-white border border-[var(--color-add-border-input)] rounded-md group-hover:border-[var(--color-add-graphite)] group-hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer after:absolute after:inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30"
                            >
                              <span>{task.module === 'fleet' ? 'Karta' : 'Otwórz'}</span>
                              <ArrowRight
                                className="w-3.5 h-3.5 text-[var(--color-add-text-secondary)] group-hover:text-[var(--color-add-graphite)] group-hover:translate-x-0.5 transition-all shrink-0"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {filteredUrgentTasks.length > DEFAULT_URGENT_LIMIT && (
                    <div className="px-5 sm:px-6 py-3 border-t border-[var(--color-add-border)] bg-[var(--color-add-canvas)] flex items-center justify-between gap-4">
                      <span className="text-[12px] text-[var(--color-add-text-secondary)] tabular-nums font-normal">
                        Wyświetlono {formatNumberPl(visibleUrgentTasks.length)} z{' '}
                        {formatNumberPl(filteredUrgentTasks.length)} spraw
                      </span>
                      {hiddenUrgentCount > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setUrgentExpanded(true)}
                        >
                          <ChevronDown className="w-3.5 h-3.5 mr-1.5 inline" />
                          Pokaż więcej (pozostałe {formatNumberPl(hiddenUrgentCount)})
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setUrgentExpanded(false)}
                        >
                          <ChevronUp className="w-3.5 h-3.5 mr-1.5 inline" />
                          Zwiń do {DEFAULT_URGENT_LIMIT}
                        </Button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {!hasDeadlineModules && perms.canAccessSales && (
            <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-6 sm:p-7 shadow-[var(--shadow-subtle)] space-y-3">
              <h2 className="font-display text-lg font-semibold text-[var(--color-add-graphite)]">
                Oferty handlowe
              </h2>
              <p className="text-sm text-[var(--color-add-text-secondary)] leading-relaxed">
                Zarządzaj przygotowywanymi ofertami, rewizjami instalacji CCTV, SSWiN i KD oraz rejestrem akceptacji.
              </p>
              <div className="pt-2">
                <Button variant="secondary" size="sm" onClick={() => onNavigate('sales-all')}>
                  Przejdź do bazy ofert
                  <ArrowRight className="w-3.5 h-3.5 ml-1.5 inline" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Complementary Operational & Executive Stack (~35% width) */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-6">
          {/* Planned Support Calls */}
          {perms.canAccessSupport && plannedSupportLogs.length > 0 && (
            <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden shadow-[var(--shadow-subtle)]">
              <div className="px-5 py-4 border-b border-[var(--color-add-border)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[var(--color-add-red)]" aria-hidden="true" />
                  <h2 className="font-display text-[15px] font-medium text-[var(--color-add-graphite)]">
                    Najbliższe zaplanowane calle ({formatNumberPl(plannedSupportLogs.length)})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('support-planned')}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Wszystkie
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <ul className="divide-y divide-[var(--color-add-border)]">
                {plannedSupportLogs.slice(0, 4).map((log) => (
                  <li
                    key={log.id}
                    className="px-5 py-3.5 flex items-start justify-between gap-3 hover:bg-[var(--color-add-canvas)] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[14px] font-medium text-[var(--color-add-graphite)] truncate">
                        {log.clientName}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--color-add-text-secondary)]">
                        <span className="tabular-nums font-normal">
                          {formatPlDate(log.date)}
                          {log.startTime ? ` ${log.startTime}` : ''}
                        </span>
                        {log.ticketRef && (
                          <>
                            <span className="text-[#9CA3AF]">·</span>
                            <span className="font-mono text-[12px] text-[var(--color-add-graphite)]">
                              {log.ticketRef}
                            </span>
                          </>
                        )}
                      </div>
                      {log.description && (
                        <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)] line-clamp-1">
                          {log.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('support-planned')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[13px] font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] border border-transparent hover:border-[var(--color-add-border)] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 mt-0.5"
                    >
                      <span>Otwórz</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Executive Financial & Profitability Card */}
          {canShowExecutiveSummary && (
            <section
              aria-labelledby="executive-kpi-heading"
              className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden shadow-[var(--shadow-subtle)]"
            >
              <div className="px-5 py-4 border-b border-[var(--color-add-border)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[var(--color-add-text-secondary)]" aria-hidden="true" />
                  <div>
                    <h2
                      id="executive-kpi-heading"
                      className="font-display text-[15px] font-medium text-[var(--color-add-graphite)] leading-snug"
                    >
                      KPI zarządcze i bilans operacyjny
                    </h2>
                    <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)]">
                      Rozliczenia i wykorzystanie pakietów ({currentMonth})
                    </p>
                  </div>
                </div>
                {perms.canAccessInvoices && (
                  <button
                    type="button"
                    onClick={() => onNavigate('invoices-all')}
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Dokumenty</span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="divide-y divide-[var(--color-add-border)]">
                {/* Section 1: MRR & ARR */}
                {canShowExecutiveMrr && (
                  <div className="p-5 space-y-3">
                    <div>
                      <p className="text-[13px] font-medium text-[var(--color-add-text-secondary)]">
                        Przychód miesięczny (MRR netto)
                      </p>
                      <p className="font-display text-[32px] leading-none font-semibold text-[var(--color-add-graphite)] tabular-nums mt-2 whitespace-nowrap">
                        {loading ? '—' : formatPln(mrrMetrics.invoicesMrr)}
                      </p>
                      <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-2 tabular-nums">
                        Serwisowe: {formatPln(mrrMetrics.serviceMrr)} · Okresowe:{' '}
                        {formatPln(mrrMetrics.periodicMrr)}
                      </p>
                    </div>
                    <div className="pt-2.5 border-t border-[var(--color-add-border-subtle)] flex items-baseline justify-between gap-3">
                      <span className="text-[12px] font-normal text-[var(--color-add-text-secondary)]">
                        Portfel roczny (ARR netto)
                      </span>
                      <span className="tabular-nums text-[14px] font-semibold text-[var(--color-add-success)] whitespace-nowrap">
                        {loading ? '—' : formatPln(mrrMetrics.totalArr)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Section 2: Support Hours Balance */}
                {perms.canAccessSupport && (
                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[13px] font-medium text-[var(--color-add-text-secondary)]">
                          Godziny wsparcia ({currentMonth})
                        </p>
                        <p className="font-display text-[32px] leading-none font-semibold text-[var(--color-add-graphite)] tabular-nums mt-2">
                          {loading ? '—' : formatHours(monthSupportHours)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)]">Poprzedni mies.</p>
                        <p className="tabular-nums text-[14px] font-medium text-[var(--color-add-graphite)] mt-1">
                          {formatHours(prevMonthSupportHours)}
                        </p>
                      </div>
                    </div>
                    <div className="pt-2.5 border-t border-[var(--color-add-border-subtle)] grid grid-cols-3 gap-2 text-[12px] tabular-nums">
                      <div>
                        <p className="text-[var(--color-add-text-secondary)] font-normal">Umowa</p>
                        <p className="font-medium text-[var(--color-add-graphite)] mt-0.5 text-[13px]">
                          {formatHours(monthSupportContractHours)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--color-add-text-secondary)] font-normal">Płatne</p>
                        <p className="font-medium text-[var(--color-add-danger)] mt-0.5 text-[13px]">
                          {formatHours(monthSupportBillableHours)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--color-add-text-secondary)] font-normal">Gwarancja</p>
                        <p className="font-medium text-[var(--color-add-success)] mt-0.5 text-[13px]">
                          {formatHours(monthSupportWarrantyHours)}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 3: Package Profitability & Won Sales */}
                <div className="p-5 space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-medium text-[var(--color-add-text-secondary)]">
                        {canShowContractProfitability
                          ? `Pakiety wsparcia (${currentMonth})`
                          : `Wsparcie klientów (${currentMonth})`}
                      </p>
                      {canShowContractProfitability && monitoredPackages.length > 0 && (
                        <StatusBadge
                          dot
                          tone={
                            exceededPackages.length > 0
                              ? 'danger'
                              : warningPackages.length > 0
                                ? 'warning'
                                : 'success'
                          }
                          label={
                            exceededPackages.length > 0
                              ? `${exceededPackages.length} przekrocz.`
                              : warningPackages.length > 0
                                ? `${warningPackages.length} blisko limitu`
                                : 'W normie'
                          }
                        />
                      )}
                    </div>

                    {canShowContractProfitability && monitoredPackages.length > 0 ? (
                      <ul className="mt-2.5 space-y-2">
                        {[
                          ...exceededPackages,
                          ...warningPackages,
                          ...monitoredPackages.filter((m) => m.status === 'ok'),
                        ]
                          .slice(0, 3)
                          .map((m) => (
                            <li
                              key={m.companyId}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenCompany360
                                    ? onOpenCompany360(m.companyId)
                                    : onNavigate('companies')
                                }
                                className="inline-flex items-center gap-1.5 min-w-0 text-left font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] transition-colors cursor-pointer"
                                title={`Otwórz Kartę 360° — ${m.companyName}`}
                              >
                                {m.status === 'exceeded' && (
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 text-[var(--color-add-danger)] shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate">{m.companyName}</span>
                              </button>
                              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                                <span className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                                  {formatHours(m.workedHoursThisMonth)}/{formatHours(m.monthlyHoursLimit)}
                                </span>
                                <span
                                  className={`inline-flex px-2 py-0.5 text-xs font-medium rounded border leading-none whitespace-nowrap ${getProfitabilityBadgeClass(
                                    m.status
                                  )}`}
                                >
                                  {m.usagePercent ?? 0}%
                                </span>
                              </div>
                            </li>
                          ))}
                      </ul>
                    ) : monthTopSupportClients.length > 0 ? (
                      <ul className="mt-2.5 space-y-1.5">
                        {monthTopSupportClients.map((c) => (
                          <li
                            key={c.name}
                            className="flex items-center justify-between text-xs gap-2"
                          >
                            <span className="font-medium text-[var(--color-add-graphite)] truncate">
                              {c.name}
                            </span>
                            <span className="tabular-nums font-semibold text-[var(--color-add-graphite)] shrink-0">
                              {formatHours(c.hours)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[var(--color-add-text-secondary)] mt-2">
                        Brak przekroczeń ani wpisów pakietowych w tym miesiącu.
                      </p>
                    )}
                  </div>

                  {perms.canAccessSales && (
                    <div className="pt-2.5 border-t border-[var(--color-add-border-subtle)] flex items-baseline justify-between gap-3">
                      <div>
                        <p className="text-[13px] font-medium text-[var(--color-add-text-secondary)]">
                          Oferty handlowe (wygrane)
                        </p>
                        <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-0.5 tabular-nums">
                          {salesConversionRate !== null
                            ? `Skuteczność: ${salesConversionRate}% (${salesAcceptedCount} wygr.)`
                            : `Zaakceptowanych: ${salesAcceptedCount}`}
                        </p>
                      </div>
                      {perms.canViewOffersPricing && (
                        <p className="tabular-nums text-[14px] font-semibold text-[var(--color-add-graphite)] whitespace-nowrap">
                          {formatOfferPln(salesAcceptedNet, false)}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Operational Assets Overview Card (rendered when user does not have executive summary or has fleet/companies/unbilledServices) */}
          {!canShowExecutiveSummary &&
            (perms.canAccessCompanies ||
              perms.canAccessFleet ||
              perms.canAccessContracts ||
              perms.canAccessUnbilledServices) && (
              <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden shadow-[var(--shadow-subtle)]">
                <div className="px-5 py-4 border-b border-[var(--color-add-border)]">
                  <h2 className="font-display text-[15px] font-medium text-[var(--color-add-graphite)]">
                    Podsumowanie operacyjne
                  </h2>
                  <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-0.5">
                    Bieżące zasoby pod opieką
                  </p>
                </div>
                <div className="p-5 divide-y divide-[var(--color-add-border-subtle)] text-[13px]">
                  {perms.canAccessCompanies && (
                    <div className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <span className="text-[var(--color-add-text-secondary)] font-normal">Baza firm B2B</span>
                      <span className="font-medium text-[var(--color-add-graphite)] tabular-nums text-[14px]">
                        {formatNumberPl(activeCompaniesCount)}
                      </span>
                    </div>
                  )}
                  {perms.canAccessContracts && (
                    <div className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <span className="text-[var(--color-add-text-secondary)] font-normal">Aktywne umowy SLA</span>
                      <span className="font-medium text-[var(--color-add-graphite)] tabular-nums text-[14px]">
                        {formatNumberPl(activeContracts.length)}
                      </span>
                    </div>
                  )}
                  {perms.canAccessUnbilledServices && (
                    <button
                      type="button"
                      onClick={() => onNavigate('unbilled-services')}
                      className="w-full flex items-center justify-between py-2.5 first:pt-0 last:pb-0 text-left hover:text-[var(--color-add-red)] transition-colors cursor-pointer"
                    >
                      <span className="text-[var(--color-add-text-secondary)] font-normal">
                        Niezafakturowane usługi (aktywne)
                      </span>
                      <span
                        className={`font-medium tabular-nums text-[14px] ${
                          unbilledOverdueCount > 0
                            ? 'text-[var(--color-add-danger)]'
                            : 'text-[var(--color-add-graphite)]'
                        }`}
                      >
                        {formatNumberPl(openUnbilledServices.length + readyUnbilledServicesCount)}
                      </span>
                    </button>
                  )}
                  {perms.canAccessFleet && (
                    <div className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                      <span className="text-[var(--color-add-text-secondary)] font-normal">Pojazdy we flocie</span>
                      <span className="font-medium text-[var(--color-add-graphite)] tabular-nums text-[14px]">
                        {formatNumberPl(activeVehicles.length)}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            )}
        </div>
      </div>
    </div>
  );
}
