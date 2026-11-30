import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  FileText,
  Info,
  Package,
  Plus,
  Scale,
  Search,
  Settings,
  TrendingUp,
} from 'lucide-react';
import type {
  AdminModuleKey,
  AdminUrgentTask,
  CompanyRecord,
  ForeignPackage,
  HikvisionOrder,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
} from '../types/admin';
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
  isHikvisionOrderActive,
  isHikvisionOrderCompleted,
  isHikvisionOrderWatchOnHik,
  normalizeLegacyTestEmail,
  resolveProfileDisplayName,
} from '../utils/adminUtils';
import { computeAllCompaniesProfitability } from '../utils/companyMetrics';
import {
  collectFleetDeadlines,
  formatNumberPl,
  formatPlDate,
  formatPln,
} from '../utils/fleetUtils';
import { formatOfferPln } from '../utils/offerUtils';
import type { RoleModulePermissions } from '../hooks/useTeamAccess';
import { getProfitabilityBadgeClass } from './CompanyDetail360Drawer';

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
  | 'settings';

interface AdminHomeViewProps {
  rolePermissions?: RoleModulePermissions;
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
  loading: boolean;
  profile: UserProfile | null;
  userEmail: string;
  serverConfig: NotificationServerConfig | null;
  gmailConnected: boolean;
  gmailSenderEmail: string | null;
  pushPermission: NotificationPermission | 'unsupported';
  onNavigate: (tab: AdminNavigationTarget) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onOpenCompany360?: (companyId: string) => void;
  onOpenGlobalSearch?: () => void;
  onQuickCreate?: () => void;
}

type QueueFilter = 'all' | AdminModuleKey;
type UrgencyQuickFilter = 'all' | 'overdue' | 'warning';

const QUEUE_FILTER_TABS: { id: QueueFilter; label: string }[] = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'fleet', label: 'Flota' },
  { id: 'hikvision', label: 'Zamówienia Hikvision' },
  { id: 'invoices', label: 'Dokumenty okresowe' },
  { id: 'inspections', label: 'Przeglądy serwisowe' },
];

const DEFAULT_PERMISSIONS: RoleModulePermissions = {
  canAccessFleet: true,
  canAccessHikvision: true,
  canAccessSales: true,
  canAccessInvoices: true,
  canAccessInspections: true,
  canAccessSupport: true,
  canAccessCompanies: true,
  canAccessPackages: true,
  canViewMargins: true,
  canViewFinancials: true,
};

type MetricTone = 'default' | 'danger' | 'warning' | 'success';

interface MetricItem {
  label: string;
  value: string;
  tone?: MetricTone;
}

function getMetricToneClass(tone: MetricTone = 'default'): string {
  switch (tone) {
    case 'danger':
      return 'text-[#B91C1C]';
    case 'warning':
      return 'text-[#B45309]';
    case 'success':
      return 'text-[#047857]';
    default:
      return 'text-[#1D1E20]';
  }
}

interface InteractiveKpiCardProps {
  label: string;
  value: string;
  helper: string;
  tone?: MetricTone;
  active?: boolean;
  compactValue?: boolean;
  onClick: () => void;
}

function InteractiveKpiCard({
  label,
  value,
  helper,
  tone = 'default',
  active = false,
  compactValue = false,
  onClick,
}: InteractiveKpiCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group text-left bg-white border rounded-lg p-5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25 ${
        active
          ? 'border-[#1D1E20] bg-[#F9FAFB] shadow-xs'
          : 'border-[#E4E5E7] hover:border-[#B9BDC4] hover:shadow-xs'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-[#374151] leading-snug">{label}</p>
        <ArrowRight
          className="w-4 h-4 text-[#4B5563] group-hover:text-[#1D1E20] group-hover:translate-x-0.5 transition-all shrink-0"
          aria-hidden="true"
        />
      </div>
      <p
        className={`font-display font-bold font-mono tabular-nums mt-2.5 leading-none whitespace-nowrap ${
          compactValue ? 'text-2xl sm:text-[26px]' : 'text-[28px]'
        } ${getMetricToneClass(tone)}`}
      >
        {value}
      </p>
      <p className="text-xs font-medium text-[#4B5563] mt-2 leading-snug">{helper}</p>
    </button>
  );
}

type StatusBadgeTone = 'neutral' | 'success' | 'warning' | 'danger';

interface StatusBadgeItem {
  label: string;
  tone: StatusBadgeTone;
  title?: string;
}

interface StatusRowItem {
  label: string;
  value: string;
  tone: StatusBadgeTone;
  title?: string;
}

function getStatusBadgeToneClass(tone: StatusBadgeTone): string {
  switch (tone) {
    case 'danger':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    case 'warning':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    case 'success':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
    default:
      return 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]';
  }
}

function getStatusDotToneClass(tone: StatusBadgeTone): string {
  switch (tone) {
    case 'danger':
      return 'bg-[#DC2626]';
    case 'warning':
      return 'bg-[#D97706]';
    case 'success':
      return 'bg-[#059669]';
    default:
      return 'bg-[#6B7280]';
  }
}

interface ModuleOverviewCardProps {
  icon: typeof Car;
  title: string;
  description: string;
  primaryMetric?: MetricItem;
  statusBadge?: StatusBadgeItem;
  statusRows?: StatusRowItem[];
  actionLabel: string;
  onOpen: () => void;
}

function ModuleOverviewCard({
  icon: Icon,
  title,
  description,
  primaryMetric,
  statusBadge,
  statusRows,
  actionLabel,
  onOpen,
}: ModuleOverviewCardProps) {
  return (
    <article className="relative group bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between gap-4 transition-all hover:border-[#B9BDC4] hover:shadow-xs focus-within:ring-2 focus-within:ring-[#1D1E20]/25">
      <div className="space-y-4">
        {/* Header: neutral icon + title + accessible info tooltip */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-[#F4F5F7] border border-[#E5E7EB] text-[#4B5563] group-hover:text-[#1D1E20] group-hover:border-[#D1D5DB] flex items-center justify-center shrink-0 transition-colors">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="font-display text-[15px] font-bold text-[#1D1E20] leading-snug truncate">
              {title}
            </h3>
          </div>

          <div className="relative z-10 group/info shrink-0">
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Opis modułu ${title}: ${description}`}
              className="w-6 h-6 rounded-full inline-flex items-center justify-center text-[#525866] hover:text-[#1D1E20] hover:bg-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/30 transition-colors cursor-help"
            >
              <Info className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <div
              role="tooltip"
              className="pointer-events-none opacity-0 group-hover/info:opacity-100 group-focus-within/info:opacity-100 transition-opacity duration-150 absolute right-0 top-full mt-1.5 z-30 w-60 rounded-md bg-[#1D1E20] px-3 py-2 text-xs font-normal text-white shadow-lg leading-relaxed"
            >
              {description}
            </div>
          </div>
        </div>

        {/* Body: either single clear focal metric + compact status badge, or even status rows */}
        {statusRows && statusRows.length > 0 ? (
          <dl className="space-y-2.5 pt-1">
            {statusRows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3">
                <dt className="text-xs font-medium text-[#4B5563] leading-snug">{row.label}</dt>
                <dd title={row.title}>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold leading-5 whitespace-nowrap ${getStatusBadgeToneClass(
                      row.tone
                    )}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotToneClass(
                        row.tone
                      )}`}
                      aria-hidden="true"
                    />
                    {row.value}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        ) : primaryMetric ? (
          <div className="pt-1">
            <p className="text-xs font-medium text-[#4B5563] leading-snug">
              {primaryMetric.label}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <p className="font-display font-mono tabular-nums text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] whitespace-nowrap">
                {primaryMetric.value}
              </p>
              {statusBadge && (
                <span
                  title={statusBadge.title}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold leading-none whitespace-nowrap ${getStatusBadgeToneClass(
                    statusBadge.tone
                  )}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotToneClass(
                      statusBadge.tone
                    )}`}
                    aria-hidden="true"
                  />
                  {statusBadge.label}
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Simplified footer: single clean right-aligned CTA that makes the entire card clickable */}
      <div className="pt-3 border-t border-[#F0F1F3] flex items-center justify-end">
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#374151] group-hover:text-[#1D1E20] transition-colors cursor-pointer whitespace-nowrap after:absolute after:inset-0 after:rounded-lg focus:outline-none"
        >
          <span>{actionLabel}</span>
          <ArrowRight
            className="w-4 h-4 text-[#4B5563] group-hover:text-[#1D1E20] group-hover:translate-x-0.5 transition-all shrink-0"
            aria-hidden="true"
          />
        </button>
      </div>
    </article>
  );
}

export function AdminHomeView({
  rolePermissions = DEFAULT_PERMISSIONS,
  teamRoleLabel = 'Management',
  resolvedDisplayName,
  vehicles,
  hikvisionOrders,
  recurringInvoices,
  serviceInspections,
  supportLogs,
  salesOffers,
  companies,
  foreignPackages,
  loading,
  profile,
  userEmail,
  gmailConnected,
  gmailSenderEmail,
  pushPermission,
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

  const currentMonth = getCurrentMonthKey();

  const isSalesTeamOnly =
    rolePermissions.canAccessSales &&
    !rolePermissions.canAccessFleet &&
    !rolePermissions.canAccessSupport;
  const isSupportTeamOnly =
    rolePermissions.canAccessSupport &&
    !rolePermissions.canAccessFleet &&
    !rolePermissions.canAccessSales;
  const isServiceTeamOnly =
    rolePermissions.canAccessInspections &&
    !rolePermissions.canAccessFleet &&
    !rolePermissions.canAccessSales &&
    !rolePermissions.canAccessSupport;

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
  const overdueInspectionsCount = useMemo(
    () =>
      activeInspections.filter(
        (s) => evaluateDateUrgency(s.nextDueDate, s.reminderDaysBefore).urgency === 'overdue'
      ).length,
    [activeInspections]
  );

  // Support Hours summary (current month)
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
  const monthSupportClientsCount = useMemo(
    () => new Set(monthSupportLogs.map((l) => l.clientName.trim().toLowerCase())).size,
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

  // Management Recurring Revenue (MRR / ARR) KPIs
  const mrrMetrics = useMemo(() => {
    let serviceMrr = 0;
    let periodicMrr = 0;
    for (const inv of activeInvoices) {
      const monthlyShare = (inv.netAmountPln || 0) / getCycleMonths(inv.billingCycle);
      if (inv.invoiceCategory === 'service') serviceMrr += monthlyShare;
      else periodicMrr += monthlyShare;
    }
    const invoicesMrr = serviceMrr + periodicMrr;
    const paidInspectionsAnnual = activeInspections.reduce((sum, insp) => {
      if (insp.billingType !== 'paid' || !insp.priceNetPln || insp.intervalMonths <= 0) return sum;
      return sum + insp.priceNetPln * (12 / insp.intervalMonths);
    }, 0);
    const totalArr = invoicesMrr * 12 + paidInspectionsAnnual;
    return {
      invoicesMrr: Math.round(invoicesMrr * 100) / 100,
      serviceMrr: Math.round(serviceMrr * 100) / 100,
      periodicMrr: Math.round(periodicMrr * 100) / 100,
      paidInspectionsAnnual: Math.round(paidInspectionsAnnual * 100) / 100,
      totalArr: Math.round(totalArr * 100) / 100,
    };
  }, [activeInvoices, activeInspections]);

  // Sales Offers summary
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
      salesOffers
        .filter((o) => o.status === 'accepted')
        .reduce((sum, o) => sum + (o.totalNet || 0), 0),
    [salesOffers]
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
      salesOffers
        .filter((o) => o.status === 'draft' || o.status === 'sent')
        .reduce((sum, o) => sum + (o.totalNet || 0), 0),
    [salesOffers]
  );

  // B2B Companies & Sites summary (RODO-safe)
  const activeCompaniesCount = useMemo(
    () => companies.filter((c) => c.active !== false).length,
    [companies]
  );
  const totalCompanySitesCount = useMemo(
    () => companies.reduce((sum, c) => sum + (c.sites?.length || 0), 0),
    [companies]
  );

  // Foreign Packages Weights summary (current month)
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

  // Service Contract Profitability & Support Hours Package Monitoring
  const profitabilitySummary = useMemo(
    () =>
      computeAllCompaniesProfitability(companies, recurringInvoices, supportLogs, currentMonth),
    [companies, recurringInvoices, supportLogs, currentMonth]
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

  // Unified Urgent Tasks across permitted deadline modules
  const allUrgentTasks = useMemo(
    () =>
      collectAllAdminUrgentTasks({
        vehicles: rolePermissions.canAccessFleet ? vehicles : [],
        hikvisionOrders: rolePermissions.canAccessHikvision ? hikvisionOrders : [],
        recurringInvoices: rolePermissions.canAccessInvoices ? recurringInvoices : [],
        serviceInspections: rolePermissions.canAccessInspections ? serviceInspections : [],
      }),
    [rolePermissions, vehicles, hikvisionOrders, recurringInvoices, serviceInspections]
  );

  const visibleQueueTabs = useMemo(
    () =>
      QUEUE_FILTER_TABS.filter((tab) => {
        if (tab.id === 'all') return true;
        if (tab.id === 'fleet') return rolePermissions.canAccessFleet;
        if (tab.id === 'hikvision') return rolePermissions.canAccessHikvision;
        if (tab.id === 'invoices') return rolePermissions.canAccessInvoices;
        if (tab.id === 'inspections') return rolePermissions.canAccessInspections;
        return false;
      }),
    [rolePermissions]
  );

  const hasDeadlineModules =
    rolePermissions.canAccessFleet ||
    rolePermissions.canAccessHikvision ||
    rolePermissions.canAccessInvoices ||
    rolePermissions.canAccessInspections;

  const overdueTotal = allUrgentTasks.filter((t) => t.urgency === 'overdue').length;
  const warningTotal = allUrgentTasks.filter((t) => t.urgency === 'warning').length;

  const filteredUrgentTasks = useMemo(() => {
    return allUrgentTasks
      .filter((t) => (queueFilter === 'all' ? true : t.module === queueFilter))
      .filter((t) => (urgencyFilter === 'all' ? true : t.urgency === urgencyFilter));
  }, [allUrgentTasks, queueFilter, urgencyFilter]);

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

  const handleOpenUrgentTask = (task: AdminUrgentTask) => {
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
    }
  };

  const accountDisplayName =
    resolvedDisplayName ||
    resolveProfileDisplayName({
      profileDisplayName: profile?.displayName,
      email: userEmail,
      isAdmin: teamRoleLabel === 'Management',
    });

  const accountContactEmail = normalizeLegacyTestEmail(
    (profile?.defaultReminderEmail || userEmail || '').trim()
  );

  const pushStatusText =
    pushPermission === 'granted'
      ? 'Aktywne'
      : pushPermission === 'denied'
        ? 'Zablokowane'
        : pushPermission === 'unsupported'
          ? 'Nieobsługiwane'
          : 'Do włączenia';

  const hasNoDeadlineRecords =
    (!rolePermissions.canAccessFleet || vehicles.length === 0) &&
    (!rolePermissions.canAccessHikvision || hikvisionOrders.length === 0) &&
    (!rolePermissions.canAccessInvoices || recurringInvoices.length === 0) &&
    (!rolePermissions.canAccessInspections || serviceInspections.length === 0);

  const hasActiveQueueFilter = queueFilter !== 'all' || urgencyFilter !== 'all';

  return (
    <div className="space-y-5">
      {/* Page Heading & Concise Subtitle */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#1D1E20] leading-tight">
            Pulpit
          </h1>
          <p className="text-sm text-[#4B5563] mt-1 leading-relaxed max-w-2xl">
            {isSalesTeamOnly
              ? 'Oferty handlowe PDF, katalog urządzeń oraz kartoteka B2B firm i obiektów.'
              : isSupportTeamOnly
                ? 'Ewidencja godzin wsparcia, kalendarz spotkań, zaplanowane calle i lista klientów.'
                : isServiceTeamOnly
                  ? 'Harmonogram serwisów okresowych, zaplanowanych wizyt i historia wykonanych przeglądów.'
                  : 'Kontrola floty, zamówień, dokumentów, serwisu i ofert.'}
          </p>
        </div>
        {onOpenGlobalSearch && (
          <button
            type="button"
            onClick={onOpenGlobalSearch}
            className="sm:hidden inline-flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] rounded-md cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[#4B5563]" />
              Szybkie wyszukiwanie...
            </span>
          </button>
        )}
      </section>

      {/* Role-Specific Interactive KPI Strip (1-click drill-down) */}
      {isSalesTeamOnly ? (
        <section
          aria-label="Kluczowe wskaźniki handlowe"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        >
          <InteractiveKpiCard
            label="Wersje robocze"
            value={loading ? '—' : formatNumberPl(salesDraftCount)}
            helper="Oferty w przygotowaniu"
            onClick={() => onNavigate('sales-drafts')}
          />
          <InteractiveKpiCard
            label="Wysłane do klienta"
            value={loading ? '—' : formatNumberPl(salesSentCount)}
            helper="Oczekujące na decyzję"
            tone={salesSentCount > 0 ? 'warning' : 'default'}
            onClick={() => onNavigate('sales-sent')}
          />
          <InteractiveKpiCard
            label="Zaakceptowane"
            value={loading ? '—' : formatNumberPl(salesAcceptedCount)}
            helper="Wygrane oferty"
            tone={salesAcceptedCount > 0 ? 'success' : 'default'}
            onClick={() => onNavigate('sales-accepted')}
          />
          <InteractiveKpiCard
            label="Netto w toku"
            value={loading ? '—' : formatOfferPln(salesPipelineNet, false)}
            helper="Robocze i wysłane łącznie"
            compactValue
            onClick={() => onNavigate('sales-all')}
          />
        </section>
      ) : isSupportTeamOnly ? (
        <section
          aria-label="Kluczowe wskaźniki wsparcia"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        >
          <InteractiveKpiCard
            label="Godziny (bieżący mies.)"
            value={loading ? '—' : formatHours(monthSupportHours)}
            helper={`${formatNumberPl(monthSupportLogs.length)} wpisów w ewidencji`}
            onClick={() => onNavigate('support-list')}
          />
          <InteractiveKpiCard
            label="Zaplanowane calle"
            value={loading ? '—' : formatNumberPl(plannedSupportLogs.length)}
            helper="Nadchodzące spotkania"
            tone={plannedSupportLogs.length > 0 ? 'danger' : 'default'}
            onClick={() => onNavigate('support-planned')}
          />
          <InteractiveKpiCard
            label="Godziny płatne (mies.)"
            value={loading ? '—' : formatHours(monthSupportBillableHours)}
            helper="Rozliczane poza SLA"
            onClick={() => onNavigate('support-list')}
          />
          <InteractiveKpiCard
            label="Obsłużeni klienci"
            value={loading ? '—' : formatNumberPl(monthSupportClientsCount)}
            helper="Aktywni w tym miesiącu"
            onClick={() => onNavigate('support-clients')}
          />
        </section>
      ) : isServiceTeamOnly ? (
        <section
          aria-label="Kluczowe wskaźniki serwisowe"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        >
          <InteractiveKpiCard
            label="Serwisy okresowe"
            value={loading ? '—' : formatNumberPl(activeInspections.length)}
            helper="Aktywne harmonogramy"
            onClick={() => onNavigate('inspections-all')}
          />
          <InteractiveKpiCard
            label="Po terminie"
            value={loading ? '—' : formatNumberPl(overdueInspectionsCount)}
            helper={overdueInspectionsCount > 0 ? 'Kliknij, aby odfiltrować' : 'Brak zaległości'}
            tone={overdueInspectionsCount > 0 ? 'danger' : 'default'}
            active={urgencyFilter === 'overdue'}
            onClick={() => jumpToUrgentQueue('overdue')}
          />
          <InteractiveKpiCard
            label="Zaplanowane wkrótce"
            value={loading ? '—' : formatNumberPl(urgentInspections.length)}
            helper="Najbliższe przeglądy"
            tone={urgentInspections.length > 0 ? 'warning' : 'default'}
            onClick={() => onNavigate('inspections-urgent')}
          />
          <InteractiveKpiCard
            label="Wykonane serwisy"
            value={loading ? '—' : formatNumberPl(completedInspectionsCount)}
            helper="Historia realizacji"
            tone={completedInspectionsCount > 0 ? 'success' : 'default'}
            onClick={() => onNavigate('inspections-completed')}
          />
        </section>
      ) : (
        <section
          aria-label="Kluczowe wskaźniki operacyjne"
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        >
          <InteractiveKpiCard
            label="Po terminie"
            value={loading ? '—' : formatNumberPl(overdueTotal)}
            helper={
              overdueTotal > 0 ? 'Kliknij, aby odfiltrować kolejkę' : 'Brak zaległych spraw'
            }
            tone={overdueTotal > 0 ? 'danger' : 'default'}
            active={urgencyFilter === 'overdue'}
            onClick={() => jumpToUrgentQueue('overdue')}
          />
          <InteractiveKpiCard
            label="Zbliżające się terminy"
            value={loading ? '—' : formatNumberPl(warningTotal)}
            helper={
              warningTotal > 0 ? 'Kliknij, aby zobaczyć nadchodzące' : 'Spokojny horyzont'
            }
            tone={warningTotal > 0 ? 'warning' : 'default'}
            active={urgencyFilter === 'warning'}
            onClick={() => jumpToUrgentQueue('warning')}
          />
          <InteractiveKpiCard
            label="Zamówienia Hikvision (ZD)"
            value={loading ? '—' : formatNumberPl(activeHikOrders.length)}
            helper={
              watchHikOrders.length > 0
                ? `${formatNumberPl(watchHikOrders.length)} do pilnowania w portalu`
                : `Zakończone: ${formatNumberPl(completedHikOrders.length)} szt.`
            }
            tone={watchHikOrders.length > 0 ? 'danger' : 'default'}
            onClick={() =>
              onNavigate(watchHikOrders.length > 0 ? 'hikvision-watch' : 'hikvision-active')
            }
          />
          <InteractiveKpiCard
            label="Wsparcie techniczne (mies.)"
            value={loading ? '—' : formatHours(monthSupportHours)}
            helper={`${formatNumberPl(monthSupportLogs.length)} wpisów · ${formatNumberPl(
              monthSupportClientsCount
            )} klientów`}
            onClick={() => onNavigate('support-list')}
          />
        </section>
      )}

      {/* Management Executive Financial & Support Balance KPI Panel */}
      {rolePermissions.canViewFinancials &&
        (rolePermissions.canAccessInvoices || rolePermissions.canAccessSupport) && (
          <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-md bg-[#F4F5F7] border border-[#E5E7EB] text-[#4B5563] flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#1D1E20] leading-snug">
                    KPI Zarządcze — Przychód cykliczny i bilans wsparcia
                  </h2>
                  <p className="text-xs font-medium text-[#4B5563] mt-0.5 leading-snug">
                    Wartość umów serwisowych i okresowych (MRR / ARR) oraz struktura godzin wsparcia.
                  </p>
                </div>
              </div>
              {rolePermissions.canAccessInvoices && (
                <button
                  type="button"
                  onClick={() => onNavigate('invoices-all')}
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#374151] hover:text-[#1D1E20] transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
                >
                  <span>Dokumenty okresowe</span>
                  <ArrowRight className="w-4 h-4 text-[#4B5563]" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E5E7]">
              {/* Column 1: MRR & ARR */}
              <div className="p-5 space-y-3.5">
                <div>
                  <p className="text-xs font-medium text-[#4B5563] leading-snug">
                    Przychód miesięczny z umów (MRR netto)
                  </p>
                  <p className="font-display text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2 whitespace-nowrap">
                    {loading ? '—' : formatPln(mrrMetrics.invoicesMrr)}
                  </p>
                  <p className="text-xs font-medium text-[#4B5563] mt-2 font-mono tabular-nums">
                    Serwisowe: {formatPln(mrrMetrics.serviceMrr)} · Okresowe:{' '}
                    {formatPln(mrrMetrics.periodicMrr)}
                  </p>
                </div>
                <div className="pt-3 border-t border-[#ECEEF1] flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#4B5563]">
                      Roczny portfel cykliczny (ARR netto)
                    </p>
                    <p className="text-xs text-[#4B5563] mt-0.5 font-mono tabular-nums">
                      Umowy FV + przeglądy ({formatPln(mrrMetrics.paidInspectionsAnnual)}/rok)
                    </p>
                  </div>
                  <p className="font-mono tabular-nums text-base font-bold text-[#047857] whitespace-nowrap">
                    {loading ? '—' : formatPln(mrrMetrics.totalArr)}
                  </p>
                </div>
              </div>

              {/* Column 2: Support Hours Balance */}
              <div className="p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#4B5563] leading-snug">
                      Bilans godzin wsparcia ({currentMonth})
                    </p>
                    <p className="font-display text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2">
                      {loading ? '—' : formatHours(monthSupportHours)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium text-[#4B5563]">Poprzedni mies.</p>
                    <p className="font-mono tabular-nums text-sm font-semibold text-[#1D1E20] mt-1">
                      {formatHours(prevMonthSupportHours)}
                    </p>
                  </div>
                </div>

                {/* Stacked Bar: Umowa vs Płatne vs Gwarancja */}
                <div className="space-y-2.5 pt-1">
                  <div className="h-2 w-full bg-[#F3F4F6] rounded-full overflow-hidden flex">
                    {monthSupportHours > 0 ? (
                      <>
                        <div
                          className="bg-[#1D1E20] h-full"
                          style={{
                            width: `${(monthSupportContractHours / monthSupportHours) * 100}%`,
                          }}
                          title={`W ramach umowy: ${formatHours(monthSupportContractHours)}`}
                        />
                        <div
                          className="bg-[#DC2626] h-full"
                          style={{
                            width: `${(monthSupportBillableHours / monthSupportHours) * 100}%`,
                          }}
                          title={`Płatne dodatkowo: ${formatHours(monthSupportBillableHours)}`}
                        />
                        <div
                          className="bg-[#059669] h-full"
                          style={{
                            width: `${(monthSupportWarrantyHours / monthSupportHours) * 100}%`,
                          }}
                          title={`Gwarancyjne: ${formatHours(monthSupportWarrantyHours)}`}
                        />
                      </>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#1D1E20] shrink-0" aria-hidden="true" />
                      <span className="text-[#4B5563] font-medium truncate">Umowa</span>
                      <span className="font-mono tabular-nums font-semibold text-[#1D1E20] shrink-0">
                        {formatHours(monthSupportContractHours)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0" aria-hidden="true" />
                      <span className="text-[#4B5563] font-medium truncate">Płatne</span>
                      <span className="font-mono tabular-nums font-semibold text-[#B91C1C] shrink-0">
                        {formatHours(monthSupportBillableHours)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#059669] shrink-0" aria-hidden="true" />
                      <span className="text-[#4B5563] font-medium truncate">Gwar.</span>
                      <span className="font-mono tabular-nums font-semibold text-[#047857] shrink-0">
                        {formatHours(monthSupportWarrantyHours)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Column 3: Service Contract Profitability & Sales Conversion */}
              <div className="p-5 space-y-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#4B5563] leading-snug">
                      Rentowność pakietów ({currentMonth})
                    </p>
                    {monitoredPackages.length > 0 && (
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-semibold font-mono tabular-nums leading-none whitespace-nowrap ${getStatusBadgeToneClass(
                          exceededPackages.length > 0
                            ? 'danger'
                            : warningPackages.length > 0
                              ? 'warning'
                              : 'success'
                        )}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotToneClass(
                            exceededPackages.length > 0
                              ? 'danger'
                              : warningPackages.length > 0
                                ? 'warning'
                                : 'success'
                          )}`}
                          aria-hidden="true"
                        />
                        {exceededPackages.length > 0
                          ? `${exceededPackages.length} przekrocz.`
                          : warningPackages.length > 0
                            ? `${warningPackages.length} blisko limitu`
                            : 'W normie'}
                      </span>
                    )}
                  </div>

                  {monitoredPackages.length === 0 ? (
                    monthTopSupportClients.length === 0 ? (
                      <p className="text-xs font-medium text-[#4B5563] mt-2.5">
                        Brak zarejestrowanych godzin w bieżącym miesiącu.
                      </p>
                    ) : (
                      <ul className="mt-2.5 space-y-2">
                        {monthTopSupportClients.map((c) => (
                          <li
                            key={c.name}
                            className="flex items-center justify-between text-xs gap-2"
                          >
                            <span className="font-medium text-[#1D1E20] truncate">{c.name}</span>
                            <span className="font-mono tabular-nums font-semibold text-[#374151] shrink-0">
                              {formatHours(c.hours)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )
                  ) : (
                    <ul className="mt-2.5 space-y-2">
                      {[...exceededPackages, ...warningPackages, ...monitoredPackages.filter((m) => m.status === 'ok')]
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
                              className="inline-flex items-center gap-1.5 min-w-0 text-left font-semibold text-[#1D1E20] hover:text-[#B91C1C] transition-colors cursor-pointer"
                              title={`Otwórz Kartę 360° — ${m.companyName}`}
                            >
                              {m.status === 'exceeded' && (
                                <AlertTriangle
                                  className="w-3.5 h-3.5 text-[#B91C1C] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="truncate">{m.companyName}</span>
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono tabular-nums text-xs font-semibold text-[#374151]">
                                {formatHours(m.workedHoursThisMonth)}/{formatHours(m.monthlyHoursLimit)}
                              </span>
                              <span
                                className={`inline-flex px-2 py-0.5 text-xs font-mono tabular-nums font-semibold rounded-md border leading-none whitespace-nowrap ${getProfitabilityBadgeClass(
                                  m.status
                                )}`}
                              >
                                {m.usagePercent ?? 0}%
                              </span>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                {rolePermissions.canAccessSales && (
                  <div className="pt-3 border-t border-[#ECEEF1] flex items-baseline justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-[#4B5563]">
                        Oferty handlowe (wygrane)
                      </p>
                      <p className="text-xs text-[#4B5563] mt-0.5 font-mono tabular-nums">
                        {salesConversionRate !== null
                          ? `Skuteczność: ${salesConversionRate}% (${salesAcceptedCount} wygr.)`
                          : `Zaakceptowanych: ${salesAcceptedCount}`}
                      </p>
                    </div>
                    <p className="font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                      {formatOfferPln(salesAcceptedNet, false)}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

      {/* Operational Modules Grid — 2 cols on 13–14" laptops, 3 cols on wide monitors (2xl) */}
      <section aria-label="Moduły systemu">
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
          {rolePermissions.canAccessFleet && (
            <ModuleOverviewCard
              icon={Car}
              title="Flota"
              description="Pojazdy służbowe, serwis olejowy, przeglądy techniczne i polisy OC/AC."
              primaryMetric={{
                label: 'Pojazdy aktywne',
                value: `${formatNumberPl(activeVehicles.length)} szt.`,
              }}
              statusBadge={
                fleetOverdue > 0
                  ? {
                      label: `${formatNumberPl(fleetOverdue)} po terminie`,
                      tone: 'danger',
                    }
                  : fleetWarning > 0
                    ? {
                        label: `${formatNumberPl(fleetWarning)} wkrótce`,
                        tone: 'warning',
                      }
                    : {
                        label: 'Wszystko w terminie',
                        tone: 'success',
                      }
              }
              actionLabel="Przejdź do floty"
              onOpen={() => onNavigate('fleet-dashboard')}
            />
          )}

          {rolePermissions.canAccessHikvision && (
            <ModuleOverviewCard
              icon={Package}
              title="Zamówienia Hikvision"
              description="Obieg zamówień Subiekt GT (ZD), portal Hikvision i rejestracja numerów SAP."
              primaryMetric={{
                label: 'Aktywne ZD',
                value: `${formatNumberPl(activeHikOrders.length)} szt.`,
              }}
              statusBadge={
                watchHikOrders.length > 0
                  ? {
                      label: `${formatNumberPl(watchHikOrders.length)} do pilnowania`,
                      tone: 'danger',
                    }
                  : {
                      label: 'Brak zaległości',
                      tone: 'success',
                    }
              }
              actionLabel="Przejdź do zamówień"
              onOpen={() => onNavigate('hikvision-active')}
            />
          )}

          {rolePermissions.canAccessInvoices && (
            <ModuleOverviewCard
              icon={FileText}
              title="Dokumenty okresowe"
              description="Harmonogramy faktur cyklicznych, ryczałtów oraz rozliczeń serwisowych."
              primaryMetric={{
                label: 'Aktywne harmonogramy',
                value: `${formatNumberPl(activeInvoices.length)} szt.`,
              }}
              statusBadge={
                urgentInvoices.length > 0
                  ? {
                      label: `${formatNumberPl(urgentInvoices.length)} do wystawienia`,
                      tone: 'danger',
                    }
                  : {
                      label: 'Wszystkie na bieżąco',
                      tone: 'success',
                    }
              }
              actionLabel="Przejdź do dokumentów"
              onOpen={() => onNavigate('invoices-all')}
            />
          )}

          {rolePermissions.canAccessInspections && (
            <ModuleOverviewCard
              icon={ClipboardCheck}
              title="Przeglądy serwisowe"
              description="Serwisy okresowe, zaplanowane wizyty techników oraz historia realizacji."
              primaryMetric={{
                label: 'Aktywne okresowe',
                value: `${formatNumberPl(activeInspections.length)} szt.`,
              }}
              statusBadge={
                overdueInspectionsCount > 0
                  ? {
                      label: `${formatNumberPl(overdueInspectionsCount)} po terminie`,
                      tone: 'danger',
                    }
                  : urgentInspections.length > 0
                    ? {
                        label: `${formatNumberPl(urgentInspections.length)} pilne terminy`,
                        tone: 'warning',
                      }
                    : {
                        label: 'Brak zaległości',
                        tone: 'success',
                      }
              }
              actionLabel="Przejdź do przeglądów"
              onOpen={() => onNavigate('inspections-all')}
            />
          )}

          {rolePermissions.canAccessSupport && (
            <ModuleOverviewCard
              icon={Clock}
              title="Wsparcie techniczne"
              description="Ewidencja godzin pracy, rozliczenia pakietów i kalendarz spotkań z klientami."
              primaryMetric={{
                label: 'Czas w tym miesiącu',
                value: formatHours(monthSupportHours),
              }}
              statusBadge={
                plannedSupportLogs.length > 0
                  ? {
                      label: `${formatNumberPl(plannedSupportLogs.length)} zaplanowane calle`,
                      tone: 'warning',
                    }
                  : {
                      label: 'Brak zaplanowanych',
                      tone: 'neutral',
                    }
              }
              actionLabel="Przejdź do wsparcia"
              onOpen={() => onNavigate('support-list')}
            />
          )}

          {rolePermissions.canAccessSales && (
            <ModuleOverviewCard
              icon={Briefcase}
              title="Oferty handlowe"
              description="Generator ofert PDF A4, statusy negocjacji oraz katalog urządzeń."
              primaryMetric={{
                label: 'Wartość netto w toku',
                value: formatOfferPln(salesPipelineNet, false),
              }}
              statusBadge={
                salesDraftCount + salesSentCount > 0
                  ? {
                      label: `${formatNumberPl(salesDraftCount + salesSentCount)} ofert w toku`,
                      tone: 'neutral',
                    }
                  : {
                      label: 'Brak otwartych ofert',
                      tone: 'neutral',
                    }
              }
              actionLabel="Przejdź do ofert"
              onOpen={() => onNavigate('sales-all')}
            />
          )}

          {rolePermissions.canAccessCompanies && (
            <ModuleOverviewCard
              icon={Building2}
              title="Firmy i Obiekty (B2B)"
              description="Kartoteka kontrahentów B2B, obiekty techniczne i Karta klienta 360°."
              primaryMetric={{
                label: 'Aktywne firmy B2B',
                value: `${formatNumberPl(activeCompaniesCount)} szt.`,
              }}
              statusBadge={{
                label: `${formatNumberPl(totalCompanySitesCount)} obiektów`,
                tone: 'neutral',
              }}
              actionLabel="Przejdź do kartoteki"
              onOpen={() => onNavigate('companies')}
            />
          )}

          {rolePermissions.canAccessPackages && (
            <ModuleOverviewCard
              icon={Scale}
              title="Paczki zagraniczne"
              description="Ewidencja wag brutto, netto towaru oraz masy netto opakowań (tary) przesyłek zagranicznych."
              primaryMetric={{
                label: `Brutto w tym mies. (${currentMonth})`,
                value: formatWeightKg(monthPackagesGrossKg),
              }}
              statusBadge={{
                label: `Opakowania: ${formatWeightKg(monthPackagesPackagingKg)}`,
                tone: 'neutral',
              }}
              actionLabel="Przejdź do ewidencji wag"
              onOpen={() => onNavigate('packages-all')}
            />
          )}

          {/* Account & Alert Channels Summary Card — structured status rows instead of forced numbers */}
          <ModuleOverviewCard
            icon={Settings}
            title="Konto i powiadomienia"
            description={`Profil: ${accountDisplayName}${accountContactEmail ? ` · Alerty: ${accountContactEmail}` : ''}`}
            statusRows={[
              {
                label: 'Wysyłka Gmail',
                value: gmailConnected ? 'Połączono' : 'Niepołączono',
                tone: gmailConnected ? 'success' : 'warning',
                title: gmailConnected && gmailSenderEmail ? gmailSenderEmail : undefined,
              },
              {
                label: 'Alerty Push',
                value: pushStatusText,
                tone:
                  pushPermission === 'granted'
                    ? 'success'
                    : pushPermission === 'denied'
                      ? 'danger'
                      : pushPermission === 'unsupported'
                        ? 'neutral'
                        : 'warning',
              },
              {
                label: 'Zespół',
                value: teamRoleLabel,
                tone: 'neutral',
              },
            ]}
            actionLabel="Przejdź do ustawień"
            onOpen={() => onNavigate('settings')}
          />
        </div>
      </section>

      {/* Support Team Quick Upcoming Calls Section */}
      {isSupportTeamOnly && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Zaplanowane calle i spotkania supportowe
              </h3>
              <p className="text-[13px] text-[#4B5563] mt-0.5">
                Najbliższe zaplanowane zgłoszenia zespołu Projektanci / Support.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('support-planned')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E22322] hover:text-[#B81918] cursor-pointer whitespace-nowrap"
            >
              Wszystkie calle
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {plannedSupportLogs.length === 0 ? (
            <div className="px-6 py-12 sm:py-14 text-center max-w-lg mx-auto">
              <div className="w-11 h-11 mx-auto rounded-lg bg-[#F6F6F7] border border-[#E4E5E7] flex items-center justify-center mb-4">
                <Clock className="w-5 h-5 text-[#4B5563]" />
              </div>
              <p className="font-display text-base font-semibold text-[#1D1E20]">
                Brak zaplanowanych calli
              </p>
              <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                Gdy zaplanujesz spotkanie z klientem w module Wsparcie techniczne, pojawi się ono
                tutaj wraz z przypomnieniem na 10 minut przed startem.
              </p>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onNavigate('support-planned')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Zaplanuj spotkanie
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#E4E5E7]">
              {plannedSupportLogs.slice(0, 6).map((log) => (
                <div
                  key={log.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAFAFB]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1D1E20] truncate">
                      {log.clientName} ·{' '}
                      <span className="font-mono text-xs text-[#374151]">
                        {formatPlDate(log.date)} {log.startTime || ''}
                      </span>
                    </p>
                    <p className="text-[13px] text-[#4B5563] truncate mt-1">{log.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('support-planned')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D1E20] hover:text-[#E22322] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Przejdź
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Unified Urgent Deadlines Queue */}
      {hasDeadlineModules && (
        <section
          ref={queueSectionRef}
          aria-labelledby="urgent-queue-heading"
          className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden scroll-mt-20"
        >
          {/* Section Header + Filters */}
          <div className="px-5 sm:px-6 py-5 border-b border-[#E4E5E7] space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2
                    id="urgent-queue-heading"
                    className="font-display text-base font-bold text-[#1D1E20] leading-snug"
                  >
                    Wymaga uwagi
                  </h2>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F3F4F6] border border-[#E5E7EB] font-mono tabular-nums text-xs font-semibold text-[#374151]">
                    {formatNumberPl(allUrgentTasks.length)}
                  </span>
                </div>
                <p className="text-[13px] text-[#4B5563] mt-1 leading-snug">
                  {isServiceTeamOnly
                    ? 'Kolejka zaległych i najbliższych zaplanowanych przeglądów serwisowych.'
                    : 'Zaległe i zbliżające się terminy z dostępnych modułów, posortowane według pilności.'}
                </p>
              </div>

              {/* Quiet right-side Urgency Segmented Filter (doesn't overpower H2) */}
              <div
                role="group"
                aria-label="Filtr pilności"
                className="inline-flex items-center bg-[#F4F5F7] border border-[#E5E7EB] rounded-md p-0.5 self-start lg:self-auto"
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
                      ? 'bg-[#FEF2F2] text-[#B91C1C]'
                      : item.id === 'warning' && item.count > 0
                        ? 'bg-[#FFFBEB] text-[#B45309]'
                        : 'bg-[#E5E7EB]/80 text-[#374151]';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setUrgencyFilter(item.id);
                        setUrgentExpanded(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/30 ${
                        isActive
                          ? 'bg-white text-[#1D1E20] font-semibold border border-[#D1D5DB] shadow-xs'
                          : 'border border-transparent text-[#4B5563] font-medium hover:text-[#1D1E20]'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded font-mono tabular-nums text-[11px] font-semibold leading-none ${countBadgeClass}`}
                      >
                        {formatNumberPl(item.count)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High-contrast Module Filter Pills */}
            {visibleQueueTabs.length > 2 && (
              <div
                role="group"
                aria-label="Filtr modułu"
                className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#F0F1F3]"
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
                  const active = queueFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setQueueFilter(tab.id);
                        setUrgentExpanded(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/30 ${
                        active
                          ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold shadow-xs'
                          : 'bg-white text-[#374151] border-[#D4D6DA] font-medium hover:bg-[#F4F5F7] hover:border-[#B9BDC4] hover:text-[#1D1E20]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded font-mono tabular-nums text-[11px] font-semibold leading-none ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[#F3F4F6] text-[#4B5563]'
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
            <div className="divide-y divide-[#ECEEF1]" aria-busy="true">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-2.5 flex-1">
                    <div className="h-4 w-72 max-w-full bg-[#EAECEF] rounded animate-pulse" />
                    <div className="h-3.5 w-56 max-w-full bg-[#F0F1F3] rounded animate-pulse" />
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="h-6 w-24 bg-[#F0F1F3] rounded animate-pulse" />
                    <div className="h-8 w-24 bg-[#EAECEF] rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredUrgentTasks.length === 0 ? (
            <div className="px-6 py-12 sm:py-16">
              {hasNoDeadlineRecords ? (
                <div className="max-w-lg mx-auto text-center">
                  <div className="w-11 h-11 mx-auto rounded-lg bg-[#F4F5F7] border border-[#E5E7EB] flex items-center justify-center mb-4">
                    <CalendarClock className="w-5 h-5 text-[#4B5563]" />
                  </div>
                  <p className="font-display text-base font-semibold text-[#1D1E20]">
                    Kolejka terminów jest jeszcze pusta
                  </p>
                  <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                    Wpis pojawi się tutaj automatycznie, gdy termin przeglądu, polisy, faktury
                    okresowej lub zamówienia Hikvision zbliży się do progu przypomnienia albo
                    zostanie przekroczony.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    {onQuickCreate && (
                      <button
                        type="button"
                        onClick={onQuickCreate}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Dodaj pierwszy wpis
                      </button>
                    )}
                    {onOpenGlobalSearch && (
                      <button
                        type="button"
                        onClick={onOpenGlobalSearch}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" />
                        Przeszukaj bazę
                      </button>
                    )}
                  </div>
                </div>
              ) : hasActiveQueueFilter && allUrgentTasks.length > 0 ? (
                <div className="max-w-md mx-auto text-center">
                  <p className="font-display text-base font-semibold text-[#1D1E20]">
                    Brak wpisów dla wybranego filtra
                  </p>
                  <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                    W innych kategoriach lub poziomach pilności oczekuje łącznie{' '}
                    <span className="font-mono font-semibold text-[#1D1E20]">
                      {formatNumberPl(allUrgentTasks.length)}
                    </span>{' '}
                    spraw.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQueueFilter('all');
                      setUrgencyFilter('all');
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer"
                  >
                    Pokaż wszystkie sprawy
                  </button>
                </div>
              ) : (
                <div className="max-w-lg mx-auto text-center">
                  <div className="w-11 h-11 mx-auto rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center mb-4">
                    <CheckCircle2 className="w-5 h-5 text-[#047857]" />
                  </div>
                  <p className="font-display text-base font-semibold text-[#1D1E20]">
                    Wszystkie monitorowane terminy są pod kontrolą
                  </p>
                  <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
                    Żaden z bieżących terminów nie wymaga teraz pilnej reakcji. Gdy którykolwiek
                    zbliży się do progu ostrzeżenia lub minie, od razu pojawi się na tej liście.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#ECEEF1]">
                {visibleUrgentTasks.map((task) => {
                  const statusTone: StatusBadgeTone =
                    task.urgency === 'overdue' ? 'danger' : 'warning';
                  const statusLabel =
                    task.urgency === 'overdue' ? 'Po terminie' : 'Wkrótce';

                  return (
                    <li
                      key={task.id}
                      className="relative group px-5 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6 hover:bg-[#F9FAFB] focus-within:bg-[#F9FAFB] transition-colors"
                    >
                      {/* Layer 1 & 2: Clear Primary Title + Clean Metadata Row */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-display text-[15px] font-semibold text-[#1D1E20] leading-snug truncate">
                          {task.title}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4B5563]">
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] text-[11px] font-semibold text-[#374151] whitespace-nowrap">
                            {task.moduleLabel}
                          </span>
                          {task.metaTag && (
                            <span className="font-mono font-semibold text-[#374151] whitespace-nowrap">
                              {task.metaTag}
                            </span>
                          )}
                          {task.subtitle && (
                            <>
                              <span aria-hidden="true" className="text-[#9CA3AF]">
                                ·
                              </span>
                              <span className="text-[#4B5563] truncate max-w-full sm:max-w-[420px]">
                                {task.subtitle}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Layer 3: Predictable Right Side — Date, Unified Status Badge, Action */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-3 sm:gap-4 shrink-0">
                        <div className="text-left md:text-right min-w-[116px]">
                          <p className="text-xs font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                            {formatPlDate(task.dueDate)}
                          </p>
                          <p
                            className={`text-xs font-mono tabular-nums font-medium mt-0.5 whitespace-nowrap ${
                              task.urgency === 'overdue'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                            }`}
                          >
                            {task.summaryText}
                          </p>
                        </div>

                        <div className="min-w-[108px] flex justify-start md:justify-end">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold leading-none whitespace-nowrap ${getStatusBadgeToneClass(
                              statusTone
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotToneClass(
                                statusTone
                              )}`}
                              aria-hidden="true"
                            />
                            {statusLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenUrgentTask(task)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-w-[92px] text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] rounded-md group-hover:border-[#1D1E20] group-hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer after:absolute after:inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/30"
                        >
                          <span>{task.module === 'fleet' ? 'Karta' : 'Otwórz'}</span>
                          <ArrowRight
                            className="w-3.5 h-3.5 text-[#4B5563] group-hover:text-[#1D1E20] group-hover:translate-x-0.5 transition-all shrink-0"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {filteredUrgentTasks.length > DEFAULT_URGENT_LIMIT && (
                <div className="px-5 sm:px-6 py-3.5 border-t border-[#E4E5E7] bg-[#F9FAFB] flex items-center justify-between gap-4">
                  <span className="text-xs text-[#4B5563] font-mono tabular-nums font-medium">
                    Wyświetlono {formatNumberPl(visibleUrgentTasks.length)} z{' '}
                    {formatNumberPl(filteredUrgentTasks.length)} spraw
                  </span>
                  {hiddenUrgentCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setUrgentExpanded(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                      Pokaż więcej (pozostałe {formatNumberPl(hiddenUrgentCount)})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUrgentExpanded(false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:text-[#1D1E20] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                      Zwiń do {DEFAULT_URGENT_LIMIT}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
