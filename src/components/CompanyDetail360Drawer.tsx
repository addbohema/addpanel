import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  Building2,
  ClipboardCheck,
  Clock,
  Edit3,
  FileCheck2,
  FileText,
  Layers,
  MapPin,
  Package,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import type {
  CompanyRecord,
  CompanyRecordFormData,
  CompanySite,
  HikvisionOrder,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
  UnbilledService,
} from '../types/admin';
import type { ServiceContract, Warranty } from '../types/contracts';
import {
  calculateExpiryStatus,
  computeContractSupportHoursUsage,
} from '../types/contracts';
import {
  formatHours,
  getBillingCycleLabel,
  getCurrentMonthKey,
  getHikvisionOrderGuidance,
  getInspectionBillingLabel,
  getSupportBillingLabel,
  getTodayIso,
  isHikvisionOrderActive,
} from '../utils/adminUtils';
import {
  computeCompanyProfitability,
  matchRecordToCompany,
  type ContractProfitabilityStatus,
} from '../utils/companyMetrics';
import { formatNumberPl, formatPlDate, formatPln } from '../utils/fleetUtils';
import {
  evaluateUnbilledServiceDeadline,
  getEffectiveUnbilledStatusLabel,
  isUnbilledServiceOverdue,
} from '../utils/unbilledServicesUtils';
import {
  Button,
  DetailDrawer,
  PageTabs,
  StatusBadge,
  type PageTabItem,
  type StatusTone,
} from './ui';

type DrawerTab =
  | 'summary'
  | 'sites'
  | 'offers_orders'
  | 'inspections_support'
  | 'invoices'
  | 'contracts'
  | 'unbilled';

interface CompanyDetail360DrawerProps {
  company: CompanyRecord | null;
  onClose: () => void;
  salesOffers: SalesOffer[];
  hikvisionOrders: HikvisionOrder[];
  serviceInspections: ServiceInspection[];
  supportLogs: SupportLog[];
  recurringInvoices: RecurringInvoice[];
  serviceContracts?: ServiceContract[];
  warranties?: Warranty[];
  unbilledServices?: UnbilledService[];
  canViewFinancials?: boolean;
  canViewOffersPricing?: boolean;
  canViewContractsFinance?: boolean;
  canViewCompanyKpis?: boolean;
  canAccessSales?: boolean;
  canAccessInvoices?: boolean;
  canAccessInspections?: boolean;
  canAccessSupport?: boolean;
  canAccessHikvision?: boolean;
  canAccessContracts?: boolean;
  canAccessUnbilledServices?: boolean;
  onUpdateCompany: (companyId: string, data: CompanyRecordFormData) => Promise<void>;
  onEditCompany: (company: CompanyRecord) => void;
  onStartOfferForSite?: (company: CompanyRecord, site?: CompanySite) => void;
  onNavigateModule?: (tab: string) => void;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

const OFFER_STATUS_META: Record<
  SalesOffer['status'],
  { label: string; tone: StatusTone }
> = {
  draft: { label: 'Wersja robocza', tone: 'neutral' },
  sent: { label: 'Wysłana', tone: 'info' },
  accepted: { label: 'Zaakceptowana', tone: 'success' },
  rejected: { label: 'Odrzucona', tone: 'danger' },
};

export function getProfitabilityBadgeClass(status: ContractProfitabilityStatus): string {
  switch (status) {
    case 'exceeded':
      return 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]';
    case 'warning':
      return 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]';
    case 'ok':
      return 'bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]';
    default:
      return 'bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB]';
  }
}

export function getProfitabilityBarClass(status: ContractProfitabilityStatus): string {
  switch (status) {
    case 'exceeded':
      return 'bg-[#E22322]';
    case 'warning':
      return 'bg-[#D97706]';
    case 'ok':
      return 'bg-[#047857]';
    default:
      return 'bg-[#9CA3AF]';
  }
}

function mapProfitabilityStatusToTone(status: ContractProfitabilityStatus): StatusTone {
  if (status === 'exceeded') return 'danger';
  if (status === 'warning') return 'warning';
  if (status === 'ok') return 'success';
  return 'neutral';
}

export function CompanyDetail360Drawer({
  company,
  onClose,
  salesOffers,
  hikvisionOrders,
  serviceInspections,
  supportLogs,
  recurringInvoices,
  serviceContracts = [],
  warranties = [],
  unbilledServices = [],
  canViewFinancials = false,
  canViewOffersPricing,
  canViewContractsFinance,
  canViewCompanyKpis,
  canAccessSales = false,
  canAccessInvoices = false,
  canAccessInspections = false,
  canAccessSupport = false,
  canAccessHikvision = false,
  canAccessContracts = false,
  canAccessUnbilledServices = false,
  onUpdateCompany,
  onEditCompany,
  onStartOfferForSite,
  onNavigateModule,
  onToast,
}: CompanyDetail360DrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>('summary');
  const [addingSite, setAddingSite] = useState(false);
  const [savingSite, setSavingSite] = useState(false);
  const [newSite, setNewSite] = useState<{
    name: string;
    address: string;
    systemScope: string;
    notes: string;
  }>({ name: '', address: '', systemScope: '', notes: '' });

  useEffect(() => {
    setActiveTab('summary');
    setAddingSite(false);
    setNewSite({ name: '', address: '', systemScope: '', notes: '' });
  }, [company?.id]);

  // Strict financial permission gates with safe fallback for legacy props
  const showContractsFinance = canViewContractsFinance ?? canViewFinancials;
  const showOffersPricing = canViewOffersPricing ?? canViewFinancials;
  const showCompanyKpis = (canViewCompanyKpis ?? canViewFinancials) && showContractsFinance;

  const monthKey = getCurrentMonthKey();

  const linkedOffers = useMemo(() => {
    if (!company) return [];
    return salesOffers
      .filter((o) => matchRecordToCompany(o, company))
      .sort((a, b) => (b.documentDate || '').localeCompare(a.documentDate || ''));
  }, [company, salesOffers]);

  const linkedOrders = useMemo(() => {
    if (!company) return [];
    return hikvisionOrders.filter((o) => matchRecordToCompany(o, company));
  }, [company, hikvisionOrders]);

  const linkedInspections = useMemo(() => {
    if (!company) return [];
    return serviceInspections
      .filter((i) => matchRecordToCompany(i, company))
      .sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || ''));
  }, [company, serviceInspections]);

  const linkedSupportLogs = useMemo(() => {
    if (!company) return [];
    return supportLogs
      .filter((l) => matchRecordToCompany(l, company))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [company, supportLogs]);

  const linkedInvoices = useMemo(() => {
    if (!company) return [];
    return recurringInvoices
      .filter((i) => matchRecordToCompany(i, company))
      .sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || ''));
  }, [company, recurringInvoices]);

  const linkedContracts = useMemo(() => {
    if (!company) return [];
    return serviceContracts
      .filter((c) => c.companyId === company.id)
      .sort((a, b) => (b.validTo || '').localeCompare(a.validTo || ''));
  }, [company, serviceContracts]);

  const linkedWarranties = useMemo(() => {
    if (!company) return [];
    return warranties
      .filter((w) => w.companyId === company.id)
      .sort((a, b) => (b.validTo || '').localeCompare(a.validTo || ''));
  }, [company, warranties]);

  const linkedUnbilledServices = useMemo(() => {
    if (!company || !canAccessUnbilledServices) return [];
    return unbilledServices
      .filter((u) => u.companyId === company.id || matchRecordToCompany(u, company))
      .sort((a, b) => (a.forecastCompletionDate || '').localeCompare(b.forecastCompletionDate || ''));
  }, [company, unbilledServices, canAccessUnbilledServices]);

  const todayIso = getTodayIso();
  const activeUnbilledServicesCount = useMemo(
    () =>
      linkedUnbilledServices.filter(
        (u) => u.status === 'open' || u.status === 'ready_for_invoice'
      ).length,
    [linkedUnbilledServices]
  );
  const overdueUnbilledServicesCount = useMemo(
    () => linkedUnbilledServices.filter((u) => isUnbilledServiceOverdue(u, todayIso)).length,
    [linkedUnbilledServices, todayIso]
  );

  const metrics = useMemo(() => {
    if (!company) return null;
    return computeCompanyProfitability(company, recurringInvoices, supportLogs, monthKey);
  }, [company, recurringInvoices, supportLogs, monthKey]);

  const activeOffersCount = useMemo(
    () => linkedOffers.filter((o) => o.status === 'draft' || o.status === 'sent').length,
    [linkedOffers]
  );

  const activeOrdersCount = useMemo(
    () => linkedOrders.filter(isHikvisionOrderActive).length,
    [linkedOrders]
  );

  const showInvoicesSection = canAccessInvoices;

  const nearestEvent = useMemo(() => {
    const candidates: Array<{
      date: string;
      label: string;
      kind: 'inspection' | 'invoice' | 'contract' | 'unbilled';
    }> = [];
    if (canAccessInspections) {
      linkedInspections
        .filter((i) => i.status === 'active' && i.nextDueDate)
        .forEach((i) =>
          candidates.push({
            date: i.nextDueDate,
            label: `Przegląd: ${i.systemScope}`,
            kind: 'inspection',
          })
        );
    }
    if (showInvoicesSection) {
      linkedInvoices
        .filter((i) => i.status === 'active' && i.nextDueDate)
        .forEach((i) =>
          candidates.push({
            date: i.nextDueDate,
            label: `Faktura: ${i.title}`,
            kind: 'invoice',
          })
        );
    }
    if (canAccessContracts) {
      linkedContracts
        .filter((c) => c.status === 'active' && c.validTo)
        .forEach((c) =>
          candidates.push({
            date: c.validTo,
            label: `Koniec umowy: ${c.contractNumber}`,
            kind: 'contract',
          })
        );
      linkedWarranties
        .filter((w) => w.status === 'active' && w.validTo)
        .forEach((w) =>
          candidates.push({
            date: w.validTo,
            label: `Gwarancja: ${w.warrantyNumber}`,
            kind: 'contract',
          })
        );
    }
    if (canAccessUnbilledServices) {
      linkedUnbilledServices
        .filter((u) => u.status === 'open' && u.forecastCompletionDate)
        .forEach((u) =>
          candidates.push({
            date: u.forecastCompletionDate,
            label: `Niezafakturowane ZK: ${u.zkNumber}`,
            kind: 'unbilled',
          })
        );
    }
    candidates.sort((a, b) => a.date.localeCompare(b.date));
    return candidates[0] || null;
  }, [
    linkedInspections,
    linkedInvoices,
    linkedContracts,
    linkedWarranties,
    linkedUnbilledServices,
    canAccessInspections,
    showInvoicesSection,
    canAccessContracts,
    canAccessUnbilledServices,
  ]);

  const recentEvents = useMemo(() => {
    const events: Array<{
      id: string;
      date: string;
      module: string;
      title: string;
      detail: string;
      targetTab: string;
    }> = [];

    if (canAccessSales) {
      linkedOffers.forEach((o) => {
        const statusLabel = OFFER_STATUS_META[o.status]?.label || o.status;
        events.push({
          id: `offer-${o.id}`,
          date: o.documentDate || '',
          module: 'Oferty',
          title: `${o.refNumber} — ${o.systemName || o.siteName || 'Oferta handlowa'}`,
          detail: showOffersPricing
            ? `${formatPln(o.totalNet)} netto · ${statusLabel}`
            : statusLabel,
          targetTab: 'sales-all',
        });
      });
    }

    if (canAccessHikvision) {
      linkedOrders.forEach((o) => {
        const dateIso = o.createdAt?.toDate
          ? o.createdAt.toDate().toISOString().slice(0, 10)
          : '';
        events.push({
          id: `order-${o.id}`,
          date: dateIso,
          module: 'Hikvision',
          title: `Zamówienie ${o.zdNumber}${o.offerCode ? ` (${o.offerCode})` : ''}`,
          detail: getHikvisionOrderGuidance(o).text,
          targetTab: 'hikvision-active',
        });
      });
    }

    if (canAccessSupport) {
      linkedSupportLogs.forEach((l) => {
        events.push({
          id: `support-${l.id}`,
          date: l.date || '',
          module: 'Wsparcie',
          title: `${formatHours(l.hours)} · ${l.description || 'Zgłoszenie wsparcia'}`,
          detail: `${
            (l.status || 'completed') === 'planned' ? 'Zaplanowane' : 'Wykonane'
          } · ${getSupportBillingLabel(l.billingMode)}`,
          targetTab: 'support-list',
        });
      });
    }

    if (canAccessInspections) {
      linkedInspections.forEach((i) => {
        events.push({
          id: `insp-${i.id}`,
          date: i.lastCompletedDate || i.nextDueDate || '',
          module: 'Przeglądy',
          title: i.systemScope,
          detail: `Termin: ${formatPlDate(i.nextDueDate)} · ${getInspectionBillingLabel(
            i.billingType
          )}`,
          targetTab: 'inspections-all',
        });
      });
    }

    if (showInvoicesSection) {
      linkedInvoices.forEach((inv) => {
        events.push({
          id: `inv-${inv.id}`,
          date: inv.lastIssuedDate || inv.nextDueDate || '',
          module: 'Dokumenty',
          title: inv.title,
          detail: showContractsFinance
            ? `${formatPln(inv.netAmountPln)} netto · następna: ${formatPlDate(inv.nextDueDate)}`
            : `Następna: ${formatPlDate(inv.nextDueDate)}`,
          targetTab: 'invoices-all',
        });
      });
    }

    if (canAccessContracts) {
      linkedContracts.forEach((c) => {
        const exp = calculateExpiryStatus(c.validTo, c.status);
        events.push({
          id: `contract-${c.id}`,
          date: c.validTo || c.validFrom || '',
          module: 'Umowy SLA',
          title: `${c.contractNumber} — ${c.title}`,
          detail: `${exp.label} · SLA ${c.slaResponseHours}h · ${c.includedSupportHoursMonth}h/mies.`,
          targetTab: 'service-contracts',
        });
      });
      linkedWarranties.forEach((w) => {
        const exp = calculateExpiryStatus(w.validTo, w.status);
        events.push({
          id: `warranty-${w.id}`,
          date: w.validTo || w.handoverDate || '',
          module: 'Gwarancje',
          title: `${w.warrantyNumber} — ${w.deviceName || w.installationScope || w.title}`,
          detail: `${
            w.warrantyType === 'add_workmanship'
              ? 'Gwarancja ADD'
              : `Producent: ${w.providerName}`
          } · ${exp.label}`,
          targetTab: 'service-contracts',
        });
      });
    }

    if (canAccessUnbilledServices) {
      linkedUnbilledServices.forEach((u) => {
        const evalRes = evaluateUnbilledServiceDeadline(u, todayIso);
        events.push({
          id: `unbilled-${u.id}`,
          date: u.forecastCompletionDate || '',
          module: 'Niezafakturowane',
          title: `${u.zkNumber} — ${u.serviceDescription}`,
          detail: `${evalRes.displayLabel}${evalRes.isOverdue ? ` (${evalRes.summaryText})` : ''} · Odp.: ${u.responsiblePerson}`,
          targetTab: 'unbilled-services',
        });
      });
    }

    return events.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 10);
  }, [
    linkedOffers,
    linkedOrders,
    linkedSupportLogs,
    linkedInspections,
    linkedInvoices,
    linkedContracts,
    linkedWarranties,
    linkedUnbilledServices,
    todayIso,
    canAccessSales,
    showOffersPricing,
    canAccessHikvision,
    canAccessSupport,
    canAccessInspections,
    showInvoicesSection,
    showContractsFinance,
    canAccessContracts,
    canAccessUnbilledServices,
  ]);

  const handleSaveInlineSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company) return;
    if (!newSite.name.trim()) {
      onToast?.('Podaj nazwę obiektu technicznego.', 'error');
      return;
    }
    setSavingSite(true);
    try {
      const siteItem: CompanySite = {
        id: `site_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: newSite.name.trim(),
        address: newSite.address.trim(),
        systemScope: newSite.systemScope.trim(),
        notes: newSite.notes.trim(),
      };
      await onUpdateCompany(company.id, {
        companyName: company.companyName,
        nip: company.nip,
        companyAddress: company.companyAddress,
        functionalEmail: company.functionalEmail,
        contractType: company.contractType,
        slaNotes: company.slaNotes,
        sites: [...(company.sites || []), siteItem],
        active: company.active !== false,
      });
      setNewSite({ name: '', address: '', systemScope: '', notes: '' });
      setAddingSite(false);
      onToast?.(`Dodano obiekt „${siteItem.name}” do firmy ${company.companyName}.`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Nie udało się zapisać nowego obiektu.',
        'error'
      );
    } finally {
      setSavingSite(false);
    }
  };

  const tabs: PageTabItem<DrawerTab>[] = [
    { id: 'summary', label: 'Podsumowanie' },
    { id: 'sites', label: 'Obiekty', count: company?.sites?.length || 0 },
    ...(canAccessSales || canAccessHikvision
      ? [
          {
            id: 'offers_orders' as const,
            label: canAccessHikvision ? 'Oferty i zamówienia' : 'Oferty handlowe',
            count:
              (canAccessSales ? linkedOffers.length : 0) +
              (canAccessHikvision ? linkedOrders.length : 0),
          },
        ]
      : []),
    ...(canAccessInspections || canAccessSupport
      ? [
          {
            id: 'inspections_support' as const,
            label:
              canAccessInspections && canAccessSupport
                ? 'Przeglądy i wsparcie'
                : canAccessInspections
                  ? 'Przeglądy serwisowe'
                  : 'Rejestr wsparcia',
            count:
              (canAccessInspections ? linkedInspections.length : 0) +
              (canAccessSupport ? linkedSupportLogs.length : 0),
          },
        ]
      : []),
    ...(showInvoicesSection
      ? [{ id: 'invoices' as const, label: 'Faktury cykliczne', count: linkedInvoices.length }]
      : []),
    ...(canAccessContracts
      ? [
          {
            id: 'contracts' as const,
            label: 'Umowy i gwarancje',
            count: linkedContracts.length + linkedWarranties.length,
          },
        ]
      : []),
    ...(canAccessUnbilledServices
      ? [
          {
            id: 'unbilled' as const,
            label: 'Niezafakturowane usługi',
            count: linkedUnbilledServices.length,
          },
        ]
      : []),
  ];

  const effectiveActiveTab: DrawerTab = tabs.some((t) => t.id === activeTab)
    ? activeTab
    : 'summary';

  const barWidthPct =
    metrics && metrics.usagePercent !== null
      ? Math.min(100, Math.max(0, metrics.usagePercent))
      : 0;

  return (
    <DetailDrawer
      open={Boolean(company && metrics)}
      width="wide"
      title={company?.companyName || ''}
      onClose={onClose}
      headerClassName="pb-0"
      bodyClassName="p-5 sm:p-6 space-y-5 bg-[var(--color-add-canvas)]"
      headerBadge={
        company && metrics ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-add-text-secondary)]">
              <Building2 className="w-3.5 h-3.5 text-[var(--color-add-red)]" aria-hidden="true" />
              Karta klienta 360°
            </span>
            {showCompanyKpis && (
              <StatusBadge
                dot
                tone={mapProfitabilityStatusToTone(metrics.status)}
                label={
                  metrics.usagePercent !== null
                    ? `${metrics.statusLabel} (${metrics.usagePercent}%)`
                    : metrics.statusLabel
                }
              />
            )}
          </>
        ) : undefined
      }
      headerMeta={
        company ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-add-text-secondary)]">
            {company.nip && (
              <span className="tabular-nums whitespace-nowrap text-[var(--color-add-graphite)]">
                NIP: {company.nip}
              </span>
            )}
            {company.contractType && (
              <>
                {company.nip && <span className="text-[#D1D5DB]">·</span>}
                <span>{company.contractType}</span>
              </>
            )}
            {company.functionalEmail && (
              <>
                <span className="text-[#D1D5DB]">·</span>
                <span>{company.functionalEmail}</span>
              </>
            )}
          </div>
        ) : undefined
      }
      headerActions={
        company ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onEditCompany(company)}
          >
            <Edit3 className="w-3.5 h-3.5 mr-1.5 inline" />
            Edytuj firmę
          </Button>
        ) : undefined
      }
      headerContent={
        company && metrics ? (
          <div className="space-y-4">
            <div
              className={`grid grid-cols-2 ${
                showCompanyKpis
                  ? 'sm:grid-cols-4'
                  : canAccessSupport
                    ? 'sm:grid-cols-3'
                    : 'sm:grid-cols-2'
              } gap-3`}
            >
              {showCompanyKpis && (
                <div className="bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                    Miesięczny ryczałt (MRR)
                  </p>
                  <p className="font-display text-[22px] sm:text-2xl font-semibold tabular-nums text-[var(--color-add-graphite)] mt-0.5 leading-tight whitespace-nowrap">
                    {metrics.mrrNet > 0 ? formatPln(metrics.mrrNet) : '0 zł'}
                  </p>
                </div>
              )}

              <div className="bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                <p className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                  Obiekty techniczne
                </p>
                <p className="font-display text-[22px] sm:text-2xl font-semibold tabular-nums text-[var(--color-add-graphite)] mt-0.5 leading-tight">
                  {formatNumberPl(company.sites?.length || 0)}
                  <span className="text-sm font-semibold text-[var(--color-add-text-secondary)] ml-1">
                    szt.
                  </span>
                </p>
              </div>

              {(showCompanyKpis || canAccessSupport) && (
                <div className="bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                    Pakiet wsparcia ({monthKey})
                  </p>
                  <p className="font-display text-[22px] sm:text-2xl font-semibold tabular-nums text-[var(--color-add-graphite)] mt-0.5 leading-tight whitespace-nowrap">
                    {formatHours(metrics.workedHoursThisMonth)}
                    {metrics.monthlyHoursLimit > 0
                      ? ` / ${formatHours(metrics.monthlyHoursLimit)}`
                      : ''}
                  </p>
                </div>
              )}

              {showCompanyKpis ? (
                <div className="bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                    Realna stawka / godz.
                  </p>
                  <p className="font-display text-[22px] sm:text-2xl font-semibold tabular-nums text-[var(--color-add-graphite)] mt-0.5 leading-tight whitespace-nowrap">
                    {metrics.realHourlyRatePln !== null
                      ? `${formatPln(metrics.realHourlyRatePln)}/h`
                      : '—'}
                  </p>
                </div>
              ) : (
                <div className="bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                  <p className="text-xs font-medium text-[var(--color-add-text-secondary)]">
                    Rodzaj współpracy
                  </p>
                  <p className="font-display text-base font-semibold text-[var(--color-add-graphite)] mt-1 truncate">
                    {company.contractType || 'Kontrahent B2B'}
                  </p>
                </div>
              )}
            </div>

            <PageTabs<DrawerTab>
              ariaLabel="Sekcje karty klienta"
              variant="underline"
              tabs={tabs}
              activeId={effectiveActiveTab}
              onChange={setActiveTab}
            />
          </div>
        ) : undefined
      }
    >
      {company && metrics && (
        <>
          {/* TAB 1: PODSUMOWANIE */}
          {effectiveActiveTab === 'summary' && (
            <>
              {showCompanyKpis && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
                        Rentowność umowy serwisowej ({monthKey})
                      </h3>
                      <p className="text-xs text-[var(--color-add-text-secondary)] mt-0.5">
                        Zestawienie przepracowanych godzin wsparcia z pakietem w umowie cyklicznej.
                      </p>
                    </div>
                    <StatusBadge
                      dot
                      tone={mapProfitabilityStatusToTone(metrics.status)}
                      icon={
                        metrics.status === 'exceeded' ? (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        ) : undefined
                      }
                      label={metrics.statusLabel}
                    />
                  </div>

                  {metrics.monthlyHoursLimit > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-[var(--color-add-text-secondary)]">
                          Wykorzystanie pakietu:{' '}
                          <strong className="font-semibold text-[var(--color-add-graphite)]">
                            {formatHours(metrics.workedHoursThisMonth)} /{' '}
                            {formatHours(metrics.monthlyHoursLimit)}
                          </strong>
                        </span>
                        <span
                          className={`font-semibold ${
                            metrics.status === 'exceeded'
                              ? 'text-[var(--color-add-danger)]'
                              : metrics.status === 'warning'
                                ? 'text-[var(--color-add-warning)]'
                                : 'text-[var(--color-add-success)]'
                          }`}
                        >
                          {metrics.usagePercent}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-[#F0F1F3] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${getProfitabilityBarClass(
                            metrics.status
                          )}`}
                          style={{ width: `${barWidthPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-add-text-secondary)] pt-1 tabular-nums">
                        <span>
                          Ryczałt miesięczny:{' '}
                          <strong className="font-medium text-[var(--color-add-graphite)]">
                            {formatPln(metrics.mrrNet)} netto
                          </strong>
                        </span>
                        <span>
                          Realna stawka godzinowa:{' '}
                          <strong className="font-medium text-[var(--color-add-graphite)]">
                            {metrics.realHourlyRatePln !== null
                              ? `${formatPln(metrics.realHourlyRatePln)}/h netto`
                              : 'Brak przepracowanych godzin w tym miesiącu'}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--color-add-text-secondary)] bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md px-3.5 py-2.5">
                      Brak aktywnego limitu godzin wsparcia w umowie cyklicznej. Ustaw pole{' '}
                      <strong className="text-[var(--color-add-graphite)]">
                        Limit godzin wsparcia (mies.)
                      </strong>{' '}
                      w module Dokumenty okresowe, aby monitorować rentowność pakietu.
                    </p>
                  )}
                </section>
              )}

              {(canAccessSales ||
                canAccessHikvision ||
                canAccessInspections ||
                showInvoicesSection ||
                canAccessContracts ||
                canAccessUnbilledServices) && (
                <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {(canAccessSales || canAccessHikvision) && (
                    <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-4 space-y-1">
                      <p className="text-xs font-medium text-[var(--color-add-text-muted)]">
                        {canAccessHikvision
                          ? 'Aktywne oferty i zamówienia'
                          : 'Aktywne oferty handlowe'}
                      </p>
                      <p className="font-display text-[30px] sm:text-[32px] font-semibold tabular-nums text-[var(--color-add-graphite)] leading-tight">
                        {formatNumberPl(
                          (canAccessSales ? activeOffersCount : 0) +
                            (canAccessHikvision ? activeOrdersCount : 0)
                        )}
                        <span className="text-[20px] sm:text-[22px] font-semibold text-[var(--color-add-text-secondary)] ml-1.5">
                          szt.
                        </span>
                      </p>
                      <p className="text-xs text-[var(--color-add-text-secondary)] tabular-nums">
                        {canAccessSales ? `Otwarte oferty: ${activeOffersCount}` : ''}
                        {canAccessSales && canAccessHikvision ? ' · ' : ''}
                        {canAccessHikvision ? `Aktywne ZD Hikvision: ${activeOrdersCount}` : ''}
                      </p>
                    </div>
                  )}

                  {(canAccessInspections ||
                    showInvoicesSection ||
                    canAccessContracts ||
                    canAccessUnbilledServices) && (
                    <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-4 space-y-1">
                      <p className="text-xs font-medium text-[var(--color-add-text-muted)]">
                        Najbliższy termin klienta
                      </p>
                      {nearestEvent ? (
                        <>
                          <p className="font-display text-2xl sm:text-[26px] font-semibold tabular-nums text-[var(--color-add-graphite)] leading-tight">
                            {formatPlDate(nearestEvent.date)}
                          </p>
                          <p className="text-xs text-[var(--color-add-text-secondary)] truncate">
                            {nearestEvent.label}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-display text-2xl font-semibold text-[#9CA3AF]">—</p>
                          <p className="text-xs text-[var(--color-add-text-secondary)]">
                            Brak zaplanowanych terminów
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {canAccessContracts && (
                    <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-4 space-y-1">
                      <p className="text-xs font-medium text-[var(--color-add-text-muted)]">
                        Umowy SLA i gwarancje
                      </p>
                      <p className="font-display text-[30px] sm:text-[32px] font-semibold tabular-nums text-[var(--color-add-graphite)] leading-tight">
                        {formatNumberPl(linkedContracts.length + linkedWarranties.length)}
                        <span className="text-[20px] sm:text-[22px] font-semibold text-[var(--color-add-text-secondary)] ml-1.5">
                          poz.
                        </span>
                      </p>
                      <p className="text-xs text-[var(--color-add-text-secondary)] tabular-nums">
                        Umowy: {linkedContracts.length} · Gwarancje: {linkedWarranties.length}
                      </p>
                    </div>
                  )}

                  {canAccessUnbilledServices && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('unbilled')}
                      className="text-left bg-white border border-[var(--color-add-border)] hover:border-[var(--color-add-border-input)] rounded-lg p-4 space-y-1 transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[var(--color-add-text-muted)]">
                        Niezafakturowane usługi (ZK)
                      </p>
                      <p className="font-display text-[30px] sm:text-[32px] font-semibold tabular-nums text-[var(--color-add-graphite)] leading-tight">
                        {formatNumberPl(activeUnbilledServicesCount)}
                        <span className="text-[20px] sm:text-[22px] font-semibold text-[var(--color-add-text-secondary)] ml-1.5">
                          poz.
                        </span>
                      </p>
                      <p
                        className={`text-xs tabular-nums ${
                          overdueUnbilledServicesCount > 0
                            ? 'text-[var(--color-add-danger)] font-medium'
                            : 'text-[var(--color-add-text-secondary)]'
                        }`}
                      >
                        {overdueUnbilledServicesCount > 0
                          ? `Po terminie: ${overdueUnbilledServicesCount} · Wszystkie: ${linkedUnbilledServices.length}`
                          : `Wszystkie w rejestrze: ${linkedUnbilledServices.length}`}
                      </p>
                    </button>
                  )}
                </section>
              )}

              {(company.companyAddress || company.slaNotes) && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg p-4 space-y-1.5 text-xs">
                  {company.companyAddress && (
                    <p className="text-[var(--color-add-text-muted)]">
                      <span className="font-semibold text-[var(--color-add-graphite)]">
                        Siedziba:{' '}
                      </span>
                      {company.companyAddress}
                    </p>
                  )}
                  {company.slaNotes && (
                    <p className="text-[var(--color-add-text-muted)]">
                      <span className="font-semibold text-[var(--color-add-graphite)]">
                        Warunki SLA / uwagi:{' '}
                      </span>
                      {company.slaNotes}
                    </p>
                  )}
                </section>
              )}

              <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                    Ostatnie zdarzenia klienta
                  </h3>
                  <span className="text-xs tabular-nums text-[var(--color-add-text-secondary)]">
                    {recentEvents.length} poz.
                  </span>
                </div>
                {recentEvents.length === 0 ? (
                  <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                    Brak powiązanych zdarzeń w dostępnych modułach.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--color-add-border)]">
                    {recentEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-[var(--color-add-canvas)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-xs text-[var(--color-add-text-secondary)]">
                            <span className="font-medium text-[var(--color-add-graphite)]">
                              {ev.module}
                            </span>
                            {ev.date && (
                              <>
                                <span>·</span>
                                <span className="tabular-nums">{formatPlDate(ev.date)}</span>
                              </>
                            )}
                          </div>
                          <p className="text-[13px] font-medium text-[var(--color-add-graphite)] mt-0.5 truncate">
                            {ev.title}
                          </p>
                          <p className="text-xs text-[var(--color-add-text-secondary)] mt-0.5 tabular-nums">
                            {ev.detail}
                          </p>
                        </div>
                        {onNavigateModule && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigateModule(ev.targetTab);
                            }}
                            className="text-xs font-medium text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-red)] inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                          >
                            Otwórz
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {/* TAB 2: OBIEKTY */}
          {effectiveActiveTab === 'sites' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-[var(--color-add-graphite)]">
                    Obiekty techniczne przypisane do firmy
                  </h3>
                  <p className="text-xs text-[var(--color-add-text-secondary)] mt-0.5">
                    Lokalizacje instalacji gotowe do ofertowania, umów i przeglądów.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setAddingSite((v) => !v)}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5 inline" />
                  {addingSite ? 'Anuluj' : 'Dodaj obiekt'}
                </Button>
              </div>

              {addingSite && (
                <form
                  onSubmit={handleSaveInlineSite}
                  className="bg-white border border-[var(--color-add-border-input)] rounded-lg p-4 space-y-3"
                >
                  <p className="text-xs font-semibold text-[var(--color-add-graphite)]">
                    Nowy obiekt techniczny
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={newSite.name}
                      onChange={(e) => setNewSite((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Nazwa obiektu (np. Magazyn Centralny) *"
                      className="w-full px-3 py-2 text-xs bg-white border border-[var(--color-add-border-input)] rounded-md focus:outline-none focus:border-[var(--color-add-red)]"
                    />
                    <input
                      type="text"
                      value={newSite.address}
                      onChange={(e) => setNewSite((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Adres lokalizacji"
                      className="w-full px-3 py-2 text-xs bg-white border border-[var(--color-add-border-input)] rounded-md focus:outline-none focus:border-[var(--color-add-red)]"
                    />
                    <input
                      type="text"
                      value={newSite.systemScope}
                      onChange={(e) => setNewSite((p) => ({ ...p, systemScope: e.target.value }))}
                      placeholder="Zakres systemów (np. CCTV + KD + SSWiN)"
                      className="w-full px-3 py-2 text-xs bg-white border border-[var(--color-add-border-input)] rounded-md focus:outline-none focus:border-[var(--color-add-red)]"
                    />
                    <input
                      type="text"
                      value={newSite.notes}
                      onChange={(e) => setNewSite((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="Uwagi techniczne (dostęp, RACK, itp.)"
                      className="w-full px-3 py-2 text-xs bg-white border border-[var(--color-add-border-input)] rounded-md focus:outline-none focus:border-[var(--color-add-red)]"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setAddingSite(false)}>
                      Anuluj
                    </Button>
                    <Button type="submit" variant="primary" size="sm" disabled={savingSite}>
                      {savingSite ? 'Zapisywanie...' : 'Zapisz obiekt'}
                    </Button>
                  </div>
                </form>
              )}

              {!company.sites || company.sites.length === 0 ? (
                <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-8 text-center text-xs text-[var(--color-add-text-secondary)]">
                  Brak przypisanych obiektów technicznych dla tej firmy.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {company.sites.map((site) => (
                    <div
                      key={site.id}
                      className="bg-white border border-[var(--color-add-border)] rounded-lg p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-start gap-2">
                          <MapPin
                            className="w-4 h-4 text-[var(--color-add-red)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <p className="text-sm font-semibold text-[var(--color-add-graphite)]">
                            {site.name}
                          </p>
                        </div>
                        {site.address && (
                          <p className="text-xs text-[var(--color-add-text-secondary)] pl-6">
                            {site.address}
                          </p>
                        )}
                        {site.systemScope && (
                          <p className="text-xs font-medium text-[var(--color-add-text-muted)] pl-6 pt-1">
                            Systemy: {site.systemScope}
                          </p>
                        )}
                        {site.notes && (
                          <p className="text-xs text-[var(--color-add-text-secondary)] pl-6">
                            {site.notes}
                          </p>
                        )}
                      </div>
                      {onStartOfferForSite && (
                        <div className="pl-6 pt-2 border-t border-[var(--color-add-border)]">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onStartOfferForSite(company, site);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-add-red)] hover:text-[#B81918] cursor-pointer"
                          >
                            <Briefcase className="w-3.5 h-3.5" />
                            Nowa oferta dla tego obiektu
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: OFERTY I ZAMÓWIENIA */}
          {effectiveActiveTab === 'offers_orders' && (
            <div className="space-y-5">
              {canAccessSales && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Briefcase className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                      <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                        Oferty handlowe ({linkedOffers.length})
                      </h3>
                    </div>
                    <div className="flex items-center gap-3">
                      {onStartOfferForSite && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onStartOfferForSite(company, company.sites?.[0]);
                          }}
                          className="text-xs font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] cursor-pointer"
                        >
                          + Nowa oferta
                        </button>
                      )}
                      {onNavigateModule && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateModule('sales-all');
                          }}
                          className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          Moduł Ofert <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  {linkedOffers.length === 0 ? (
                    <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                      Brak powiązanych ofert handlowych.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                            <th className="py-2.5 px-4">Numer</th>
                            <th className="py-2.5 px-4">Obiekt / system</th>
                            <th className="py-2.5 px-4">Data</th>
                            <th className="py-2.5 px-4">Status</th>
                            {showOffersPricing && (
                              <th className="py-2.5 px-4 text-right">Wartość netto</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-add-border)]">
                          {linkedOffers.map((offer) => {
                            const st = OFFER_STATUS_META[offer.status] || OFFER_STATUS_META.draft;
                            return (
                              <tr key={offer.id} className="hover:bg-[var(--color-add-canvas)]">
                                <td className="py-2.5 px-4 font-mono font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                                  {offer.refNumber}
                                </td>
                                <td className="py-2.5 px-4 text-[var(--color-add-text-muted)]">
                                  <p className="font-medium text-[var(--color-add-graphite)]">
                                    {offer.siteName || '—'}
                                  </p>
                                  {offer.systemName && (
                                    <p className="text-xs text-[var(--color-add-text-secondary)]">
                                      {offer.systemName}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2.5 px-4 tabular-nums text-[var(--color-add-text-secondary)] whitespace-nowrap">
                                  {formatPlDate(offer.documentDate)}
                                </td>
                                <td className="py-2.5 px-4 whitespace-nowrap">
                                  <StatusBadge label={st.label} tone={st.tone} />
                                </td>
                                {showOffersPricing && (
                                  <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[var(--color-add-graphite)] whitespace-nowrap">
                                    {formatPln(offer.totalNet)}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {canAccessHikvision && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                      <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                        Zamówienia Hikvision ({linkedOrders.length})
                      </h3>
                    </div>
                    {onNavigateModule && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateModule('hikvision-active');
                        }}
                        className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        Moduł Hikvision <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {linkedOrders.length === 0 ? (
                    <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                      Brak powiązanych zamówień Hikvision (ZD).
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                            <th className="py-2.5 px-4">Numer ZD</th>
                            <th className="py-2.5 px-4">Kod oferty / SAP</th>
                            <th className="py-2.5 px-4">Uwagi</th>
                            <th className="py-2.5 px-4 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-add-border)]">
                          {linkedOrders.map((order) => {
                            const g = getHikvisionOrderGuidance(order);
                            const badgeTone: StatusTone =
                              g.tone === 'emerald'
                                ? 'success'
                                : g.tone === 'crimson'
                                  ? 'danger'
                                  : 'warning';
                            return (
                              <tr key={order.id} className="hover:bg-[var(--color-add-canvas)]">
                                <td className="py-2.5 px-4 font-mono font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                                  {order.zdNumber}
                                </td>
                                <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {order.offerCode && (
                                      <span className="font-mono text-[var(--color-add-text-secondary)]">
                                        Kod: {order.offerCode}
                                      </span>
                                    )}
                                    {order.sapNumber && (
                                      <span className="font-mono text-[var(--color-add-success)]">
                                        SAP: {order.sapNumber}
                                      </span>
                                    )}
                                    {!order.offerCode && !order.sapNumber && (
                                      <span className="text-[var(--color-add-text-secondary)]">—</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-muted)]">
                                  {order.note || '—'}
                                </td>
                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                  <StatusBadge label={g.text} tone={badgeTone} />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* TAB 4: PRZEGLĄDY I WSPARCIE */}
          {effectiveActiveTab === 'inspections_support' && (
            <div className="space-y-5">
              {canAccessInspections && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                      <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                        Przeglądy serwisowe ({linkedInspections.length})
                      </h3>
                    </div>
                    {onNavigateModule && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateModule('inspections-all');
                        }}
                        className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        Moduł Przeglądów <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {linkedInspections.length === 0 ? (
                    <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                      Brak zaplanowanych przeglądów serwisowych dla tej firmy.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                            <th className="py-2.5 px-4">Zakres systemu</th>
                            <th className="py-2.5 px-4">Lokalizacja / Technik</th>
                            <th className="py-2.5 px-4">Rozliczenie</th>
                            <th className="py-2.5 px-4 text-right">Następny termin</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-add-border)]">
                          {linkedInspections.map((insp) => (
                            <tr key={insp.id} className="hover:bg-[var(--color-add-canvas)]">
                              <td className="py-2.5 px-4 font-medium text-[var(--color-add-graphite)]">
                                {insp.systemScope}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-secondary)]">
                                {insp.siteAddress || '—'} · Technik: {insp.assignedTechnician || '—'}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-muted)] tabular-nums whitespace-nowrap">
                                {getInspectionBillingLabel(insp.billingType)}
                                {showContractsFinance &&
                                  insp.billingType === 'paid' &&
                                  ` · ${formatPln(insp.priceNetPln)}`}
                              </td>
                              <td className="py-2.5 px-4 text-right tabular-nums font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                                {formatPlDate(insp.nextDueDate)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {canAccessSupport && (
                <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                      <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                        Rejestr wsparcia technicznego ({linkedSupportLogs.length})
                      </h3>
                    </div>
                    {onNavigateModule && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateModule('support-list');
                        }}
                        className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        Moduł Wsparcia <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {linkedSupportLogs.length === 0 ? (
                    <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                      Brak wpisów godzin wsparcia dla tej firmy.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[13px]">
                        <thead>
                          <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                            <th className="py-2.5 px-4">Data</th>
                            <th className="py-2.5 px-4">Tryb / Zgłoszenie</th>
                            <th className="py-2.5 px-4">Opis</th>
                            <th className="py-2.5 px-4 text-right">Czas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-add-border)]">
                          {linkedSupportLogs.map((log) => (
                            <tr key={log.id} className="hover:bg-[var(--color-add-canvas)]">
                              <td className="py-2.5 px-4 tabular-nums font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                                {formatPlDate(log.date)}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-secondary)] whitespace-nowrap">
                                <span>
                                  {(log.status || 'completed') === 'planned'
                                    ? 'Zaplanowane'
                                    : 'Wykonane'}{' '}
                                  · {getSupportBillingLabel(log.billingMode)}
                                </span>
                                {log.ticketRef && (
                                  <span className="font-mono ml-1.5 text-[var(--color-add-graphite)]">
                                    {log.ticketRef}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-muted)]">
                                {log.description || '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[var(--color-add-graphite)] whitespace-nowrap">
                                {formatHours(log.hours)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* TAB 5: FAKTURY CYKLICZNE */}
          {effectiveActiveTab === 'invoices' && showInvoicesSection && (
            <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                  <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                    Faktury cykliczne i umowy ryczałtowe ({linkedInvoices.length})
                  </h3>
                </div>
                {onNavigateModule && canAccessInvoices && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateModule('invoices-all');
                    }}
                    className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    Moduł Dokumentów <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {linkedInvoices.length === 0 ? (
                <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                  Brak przypisanych faktur cyklicznych dla tej firmy.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                        <th className="py-2.5 px-4">Tytuł / umowa</th>
                        <th className="py-2.5 px-4">Cykl</th>
                        <th className="py-2.5 px-4">Pakiet wsparcia</th>
                        <th className="py-2.5 px-4">Następny termin</th>
                        {showContractsFinance && (
                          <th className="py-2.5 px-4 text-right">Kwota netto</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-add-border)]">
                      {linkedInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-[var(--color-add-canvas)]">
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-[var(--color-add-graphite)]">
                              {inv.title}
                            </p>
                            {inv.contractNumber && (
                              <p className="text-xs font-mono text-[var(--color-add-text-secondary)] whitespace-nowrap mt-0.5">
                                {inv.contractNumber}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-[var(--color-add-text-muted)] whitespace-nowrap">
                            {getBillingCycleLabel(inv.billingCycle)}
                          </td>
                          <td className="py-2.5 px-4 tabular-nums text-[var(--color-add-text-muted)] whitespace-nowrap">
                            {inv.monthlySupportHoursLimit && inv.monthlySupportHoursLimit > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <Layers className="w-3 h-3 text-[var(--color-add-text-secondary)]" />
                                {formatHours(inv.monthlySupportHoursLimit)}/mies.
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-4 tabular-nums text-[var(--color-add-graphite)] whitespace-nowrap">
                            {formatPlDate(inv.nextDueDate)}
                          </td>
                          {showContractsFinance && (
                            <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-[var(--color-add-graphite)] whitespace-nowrap">
                              {formatPln(inv.netAmountPln)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 6: UMOWY I GWARANCJE */}
          {effectiveActiveTab === 'contracts' && canAccessContracts && (
            <div className="space-y-5">
              <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[var(--color-add-red)]" />
                    <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                      Umowy serwisowe ({linkedContracts.length})
                    </h3>
                  </div>
                  {onNavigateModule && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateModule('service-contracts');
                      }}
                      className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Moduł Umów i Gwarancji <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {linkedContracts.length === 0 ? (
                  <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                    Brak przypisanych umów serwisowych dla tej firmy.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                          <th className="py-2.5 px-4">Numer / Tytuł</th>
                          <th className="py-2.5 px-4">Obiekty</th>
                          <th className="py-2.5 px-4">Okres obowiązywania</th>
                          <th className="py-2.5 px-4">SLA / Pakiet</th>
                          <th className="py-2.5 px-4 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-add-border)]">
                        {linkedContracts.map((c) => {
                          const exp = calculateExpiryStatus(c.validTo, c.status);
                          const resolvedSiteNames =
                            c.siteNames && c.siteNames.length > 0
                              ? c.siteNames
                              : (c.siteIds || [])
                                  .map((sid) => company.sites?.find((s) => s.id === sid)?.name)
                                  .filter((n): n is string => Boolean(n));
                          const usage =
                            canAccessSupport && c.includedSupportHoursMonth > 0
                              ? computeContractSupportHoursUsage({
                                  contract: c,
                                  supportLogs,
                                  monthKey,
                                })
                              : null;
                          const badgeTone: StatusTone = exp.isExpired
                            ? 'danger'
                            : exp.isUrgent ||
                                exp.status === 'expiring_60d' ||
                                exp.status === 'expiring_90d'
                              ? 'warning'
                              : exp.status === 'suspended'
                                ? 'neutral'
                                : 'success';
                          return (
                            <tr key={c.id} className="hover:bg-[var(--color-add-canvas)]">
                              <td className="py-2.5 px-4">
                                <p className="font-mono font-medium text-[var(--color-add-graphite)]">
                                  {c.contractNumber}
                                </p>
                                <p className="text-xs text-[var(--color-add-text-secondary)]">
                                  {c.title}
                                </p>
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-muted)]">
                                {resolvedSiteNames.length > 0 ? (
                                  <span
                                    className="truncate block max-w-[220px]"
                                    title={resolvedSiteNames.join(', ')}
                                  >
                                    {resolvedSiteNames.join(', ')}
                                  </span>
                                ) : (
                                  'Wszystkie / Centrala'
                                )}
                              </td>
                              <td className="py-2.5 px-4 tabular-nums text-xs text-[var(--color-add-text-muted)] whitespace-nowrap">
                                {formatPlDate(c.validFrom)} — {formatPlDate(c.validTo)}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-secondary)] whitespace-nowrap tabular-nums">
                                {c.includedSupportHoursMonth > 0 && (
                                  <span className="block font-medium text-[var(--color-add-graphite)]">
                                    {c.includedSupportHoursMonth}h / mies.
                                    {usage && (
                                      <span
                                        className={`ml-1.5 ${
                                          usage.overtimeHours > 0
                                            ? 'text-[var(--color-add-danger)] font-semibold'
                                            : 'text-[var(--color-add-success)]'
                                        }`}
                                      >
                                        (wyk. {usage.usedHours}h ·{' '}
                                        {usage.overtimeHours > 0
                                          ? `nadwyżka +${usage.overtimeHours}h`
                                          : `poz. ${usage.remainingHours}h`}
                                        )
                                      </span>
                                    )}
                                  </span>
                                )}
                                <span>
                                  SLA: {c.slaResponseHours}h
                                  {c.slaResolutionHours ? ` / ${c.slaResolutionHours}h` : ''}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <StatusBadge label={exp.label} tone={badgeTone} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[var(--color-add-text-secondary)]" />
                    <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                      Karty gwarancyjne ({linkedWarranties.length})
                    </h3>
                  </div>
                </div>
                {linkedWarranties.length === 0 ? (
                  <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                    Brak kart gwarancyjnych przypisanych do obiektów lub urządzeń tej firmy.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                          <th className="py-2.5 px-4">Numer / Rodzaj</th>
                          <th className="py-2.5 px-4">Zakres / Urządzenie</th>
                          <th className="py-2.5 px-4">Data odbioru</th>
                          <th className="py-2.5 px-4">Ważność</th>
                          <th className="py-2.5 px-4 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-add-border)]">
                        {linkedWarranties.map((w) => {
                          const exp = calculateExpiryStatus(w.validTo, w.status);
                          const resolvedSite =
                            w.siteName ||
                            (w.siteId
                              ? company.sites?.find((s) => s.id === w.siteId)?.name
                              : undefined);
                          const badgeTone: StatusTone = exp.isExpired
                            ? 'danger'
                            : exp.isUrgent ||
                                exp.status === 'expiring_60d' ||
                                exp.status === 'expiring_90d'
                              ? 'warning'
                              : 'success';
                          return (
                            <tr key={w.id} className="hover:bg-[var(--color-add-canvas)]">
                              <td className="py-2.5 px-4">
                                <p className="font-mono font-medium text-[var(--color-add-graphite)]">
                                  {w.warrantyNumber}
                                </p>
                                <span
                                  className={`inline-block mt-0.5 px-1.5 py-0.5 text-[11px] font-medium rounded ${
                                    w.warrantyType === 'add_workmanship'
                                      ? 'bg-[#FEF2F2] text-[var(--color-add-danger)]'
                                      : 'bg-[#EFF6FF] text-[#1D4ED8]'
                                  }`}
                                >
                                  {w.warrantyType === 'add_workmanship'
                                    ? 'Gwarancja ADD'
                                    : `Producent: ${w.providerName || 'Zewnętrzny'}`}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-muted)]">
                                <p className="font-medium text-[var(--color-add-graphite)]">
                                  {w.installationScope || w.deviceName || w.title}
                                </p>
                                {w.deviceName && w.installationScope && (
                                  <p className="text-[var(--color-add-text-secondary)]">
                                    {w.deviceName}
                                    {w.serialNumber && (
                                      <span className="font-mono"> · SN: {w.serialNumber}</span>
                                    )}
                                  </p>
                                )}
                                {resolvedSite && (
                                  <p className="text-[var(--color-add-text-secondary)]">
                                    {resolvedSite}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-4 tabular-nums text-xs text-[var(--color-add-text-secondary)] whitespace-nowrap">
                                {formatPlDate(w.handoverDate)}
                              </td>
                              <td className="py-2.5 px-4 tabular-nums text-xs text-[var(--color-add-text-muted)] whitespace-nowrap">
                                {formatPlDate(w.validTo)}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                <StatusBadge label={exp.label} tone={badgeTone} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 7: NIEZAFAKTUROWANE USŁUGI */}
          {effectiveActiveTab === 'unbilled' && canAccessUnbilledServices && (
            <section className="bg-white border border-[var(--color-add-border)] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[var(--color-add-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[var(--color-add-red)]" />
                  <h3 className="font-display text-sm font-semibold text-[var(--color-add-graphite)]">
                    Niezafakturowane usługi ({linkedUnbilledServices.length})
                  </h3>
                </div>
                {onNavigateModule && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateModule('unbilled-services');
                    }}
                    className="text-xs text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    Moduł niezafakturowanych <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              {linkedUnbilledServices.length === 0 ? (
                <p className="p-6 text-xs text-[var(--color-add-text-secondary)] text-center">
                  Brak pozycji niezafakturowanych usług przypisanych do tego klienta.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-xs font-medium text-[var(--color-add-text-muted)]">
                        <th className="py-2.5 px-4">Numer ZK</th>
                        <th className="py-2.5 px-4">Usługa</th>
                        <th className="py-2.5 px-4">Odpowiedzialny</th>
                        <th className="py-2.5 px-4">Prognozowany termin</th>
                        <th className="py-2.5 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-add-border)]">
                      {linkedUnbilledServices.map((u) => {
                        const evalRes = evaluateUnbilledServiceDeadline(u, todayIso);
                        const label = getEffectiveUnbilledStatusLabel(u, todayIso);
                        const tone: StatusTone = evalRes.isOverdue
                          ? 'danger'
                          : u.status === 'ready_for_invoice'
                            ? 'warning'
                            : u.status === 'closed'
                              ? 'success'
                              : u.status === 'cancelled'
                                ? 'neutral'
                                : 'info';
                        return (
                          <tr key={u.id} className="hover:bg-[var(--color-add-canvas)]">
                            <td className="py-2.5 px-4 font-mono font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
                              {u.zkNumber}
                            </td>
                            <td className="py-2.5 px-4 text-[var(--color-add-graphite)]">
                              <p className="font-medium leading-snug">{u.serviceDescription}</p>
                              {u.notes && (
                                <p className="text-xs text-[var(--color-add-text-secondary)] mt-0.5 line-clamp-1">
                                  {u.notes}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-[var(--color-add-text-secondary)] whitespace-nowrap">
                              {u.responsiblePerson}
                            </td>
                            <td className="py-2.5 px-4 tabular-nums text-xs whitespace-nowrap">
                              <span
                                className={
                                  evalRes.isOverdue
                                    ? 'font-medium text-[var(--color-add-danger)]'
                                    : 'text-[var(--color-add-graphite)]'
                                }
                              >
                                {formatPlDate(u.forecastCompletionDate)}
                              </span>
                              {u.status === 'open' && (
                                <span
                                  className={`block text-[11px] mt-0.5 ${
                                    evalRes.isOverdue
                                      ? 'text-[var(--color-add-danger)]'
                                      : evalRes.isWarning
                                        ? 'text-[var(--color-add-warning)]'
                                        : 'text-[var(--color-add-text-secondary)]'
                                  }`}
                                >
                                  {evalRes.summaryText}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <StatusBadge label={label} tone={tone} dot={evalRes.isOverdue} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </DetailDrawer>
  );
}
