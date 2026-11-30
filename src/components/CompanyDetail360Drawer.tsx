import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  Building2,
  Calendar,
  ClipboardCheck,
  Clock,
  Edit3,
  FileText,
  Layers,
  MapPin,
  Package,
  Plus,
  X,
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
} from '../types/admin';
import {
  formatHours,
  getBillingCycleLabel,
  getCurrentMonthKey,
  getHikvisionOrderGuidance,
  getInspectionBillingLabel,
  getSupportBillingLabel,
  isHikvisionOrderActive,
} from '../utils/adminUtils';
import {
  computeCompanyProfitability,
  matchRecordToCompany,
  type ContractProfitabilityStatus,
} from '../utils/companyMetrics';
import { formatPlDate, formatPln } from '../utils/fleetUtils';

type DrawerTab = 'summary' | 'sites' | 'offers_orders' | 'inspections_support' | 'invoices';

interface CompanyDetail360DrawerProps {
  company: CompanyRecord | null;
  onClose: () => void;
  salesOffers: SalesOffer[];
  hikvisionOrders: HikvisionOrder[];
  serviceInspections: ServiceInspection[];
  supportLogs: SupportLog[];
  recurringInvoices: RecurringInvoice[];
  canViewFinancials?: boolean;
  canAccessSales?: boolean;
  canAccessInvoices?: boolean;
  canAccessInspections?: boolean;
  canAccessSupport?: boolean;
  canAccessHikvision?: boolean;
  onUpdateCompany: (companyId: string, data: CompanyRecordFormData) => Promise<void>;
  onEditCompany: (company: CompanyRecord) => void;
  onStartOfferForSite?: (company: CompanyRecord, site?: CompanySite) => void;
  onNavigateModule?: (tab: string) => void;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

const OFFER_STATUS_LABELS: Record<SalesOffer['status'], { label: string; cls: string }> = {
  draft: { label: 'Wersja robocza', cls: 'bg-[#F3F4F6] text-[#374151] border-[#E4E5E7]' },
  sent: { label: 'Wysłana', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  accepted: { label: 'Zaakceptowana', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'Odrzucona', cls: 'bg-red-50 text-[#B81918] border-red-200' },
};

export function getProfitabilityBadgeClass(status: ContractProfitabilityStatus): string {
  switch (status) {
    case 'exceeded':
      return 'bg-red-50 text-[#B81918] border border-red-200';
    case 'warning':
      return 'bg-amber-50 text-amber-800 border border-amber-200';
    case 'ok':
      return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
    default:
      return 'bg-[#F6F6F7] text-[#525866] border border-[#E4E5E7]';
  }
}

export function getProfitabilityBarClass(status: ContractProfitabilityStatus): string {
  switch (status) {
    case 'exceeded':
      return 'bg-[#E22322]';
    case 'warning':
      return 'bg-amber-500';
    case 'ok':
      return 'bg-emerald-600';
    default:
      return 'bg-[#9CA3AF]';
  }
}

export function CompanyDetail360Drawer({
  company,
  onClose,
  salesOffers,
  hikvisionOrders,
  serviceInspections,
  supportLogs,
  recurringInvoices,
  canViewFinancials = false,
  canAccessSales = false,
  canAccessInvoices = false,
  canAccessInspections = false,
  canAccessSupport = false,
  canAccessHikvision = false,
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

  useEffect(() => {
    if (!company) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [company, onClose]);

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

  const showInvoicesSection = canAccessInvoices || canViewFinancials;

  const nearestEvent = useMemo(() => {
    const candidates: Array<{ date: string; label: string; kind: 'inspection' | 'invoice' }> = [];
    if (canAccessInspections || canViewFinancials) {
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
    candidates.sort((a, b) => a.date.localeCompare(b.date));
    return candidates[0] || null;
  }, [
    linkedInspections,
    linkedInvoices,
    canAccessInspections,
    canViewFinancials,
    showInvoicesSection,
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
        events.push({
          id: `offer-${o.id}`,
          date: o.documentDate || '',
          module: 'Oferty',
          title: `${o.refNumber} — ${o.systemName || o.siteName || 'Oferta handlowa'}`,
          detail: `${formatPln(o.totalNet)} netto · ${OFFER_STATUS_LABELS[o.status]?.label || o.status}`,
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
          detail: `${(l.status || 'completed') === 'planned' ? 'Zaplanowane' : 'Wykonane'} · ${getSupportBillingLabel(l.billingMode)}`,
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
          detail: `Termin: ${formatPlDate(i.nextDueDate)} · ${getInspectionBillingLabel(i.billingType)}`,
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
          detail: canViewFinancials
            ? `${formatPln(inv.netAmountPln)} netto · następna: ${formatPlDate(inv.nextDueDate)}`
            : `Następna: ${formatPlDate(inv.nextDueDate)}`,
          targetTab: 'invoices-all',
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
    canAccessSales,
    canAccessHikvision,
    canAccessSupport,
    canAccessInspections,
    showInvoicesSection,
    canViewFinancials,
  ]);

  if (!company || !metrics) return null;

  const handleSaveInlineSite = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const tabs: Array<{ id: DrawerTab; label: string; count?: number }> = [
    { id: 'summary', label: 'Podsumowanie' },
    { id: 'sites', label: 'Obiekty', count: company.sites?.length || 0 },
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
  ];

  const effectiveActiveTab: DrawerTab = tabs.some((t) => t.id === activeTab)
    ? activeTab
    : 'summary';

  const barWidthPct =
    metrics.usagePercent !== null ? Math.min(100, Math.max(0, metrics.usagePercent)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label={`Karta klienta 360° — ${company.companyName}`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl bg-white h-full shadow-2xl border-l border-[#E4E5E7] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <header className="px-6 py-5 border-b border-[#E4E5E7] bg-[#FAFAFB] shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#525866]">
                  <Building2 className="w-3.5 h-3.5 text-[#E22322]" />
                  Karta klienta 360°
                </span>
                {canViewFinancials && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md whitespace-nowrap ${getProfitabilityBadgeClass(metrics.status)}`}
                  >
                    {metrics.status === 'exceeded' && <AlertTriangle className="w-3 h-3" />}
                    {metrics.statusLabel}
                    {metrics.usagePercent !== null && (
                      <span className="font-mono tabular-nums">({metrics.usagePercent}%)</span>
                    )}
                  </span>
                )}
              </div>

              <h2 className="font-display text-xl font-bold text-[#1D1E20] tracking-tight mt-1">
                {company.companyName}
              </h2>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#525866]">
                {company.nip && (
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    NIP: {company.nip}
                  </span>
                )}
                {company.contractType && (
                  <>
                    <span className="text-[#D1D5DB]">·</span>
                    <span>{company.contractType}</span>
                  </>
                )}
                {company.functionalEmail && (
                  <>
                    <span className="text-[#D1D5DB]">·</span>
                    <span className="font-mono">{company.functionalEmail}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onEditCompany(company)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edytuj firmę
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#525866] hover:text-[#1D1E20] bg-white border border-[#E4E5E7] rounded-md cursor-pointer"
                aria-label="Zamknij kartę klienta"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Header Key Strip */}
          <div
            className={`mt-4 grid grid-cols-2 ${canViewFinancials ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}
          >
            {canViewFinancials && (
              <div className="bg-white border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
                <p className="text-[11px] text-[#525866]">Miesięczny ryczałt (MRR)</p>
                <p className="font-display text-base font-bold font-mono tabular-nums text-[#1D1E20] mt-0.5 whitespace-nowrap">
                  {metrics.mrrNet > 0 ? formatPln(metrics.mrrNet) : '0 zł'}
                </p>
              </div>
            )}
            <div className="bg-white border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
              <p className="text-[11px] text-[#525866]">Obiekty techniczne</p>
              <p className="font-display text-base font-bold font-mono tabular-nums text-[#1D1E20] mt-0.5">
                {company.sites?.length || 0}
              </p>
            </div>
            {canViewFinancials ? (
              <>
                <div className="bg-white border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
                  <p className="text-[11px] text-[#525866]">Pakiet wsparcia ({monthKey})</p>
                  <p className="font-display text-base font-bold font-mono tabular-nums text-[#1D1E20] mt-0.5 whitespace-nowrap">
                    {formatHours(metrics.workedHoursThisMonth)}
                    {metrics.monthlyHoursLimit > 0 ? ` / ${formatHours(metrics.monthlyHoursLimit)}` : ''}
                  </p>
                </div>
                <div className="bg-white border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
                  <p className="text-[11px] text-[#525866]">Realna stawka / godz.</p>
                  <p className="font-display text-base font-bold font-mono tabular-nums text-[#1D1E20] mt-0.5 whitespace-nowrap">
                    {metrics.realHourlyRatePln !== null
                      ? `${formatPln(metrics.realHourlyRatePln)}/h`
                      : '—'}
                  </p>
                </div>
              </>
            ) : (
              <div className="bg-white border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
                <p className="text-[11px] text-[#525866]">Rodzaj współpracy</p>
                <p className="font-display text-sm font-bold text-[#1D1E20] mt-0.5 truncate">
                  {company.contractType || 'Kontrahent B2B'}
                </p>
              </div>
            )}
          </div>
        </header>

        {/* Horizontal 5-Tab Bar */}
        <nav
          aria-label="Sekcje karty klienta"
          className="px-6 border-b border-[#E4E5E7] bg-white flex items-center gap-1 overflow-x-auto shrink-0"
        >
          {tabs.map((tab) => {
            const isActive = effectiveActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-3.5 py-3 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#1D1E20] font-semibold'
                    : 'text-[#525866] hover:text-[#1D1E20]'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`ml-1.5 text-[11px] font-mono tabular-nums ${
                      isActive ? 'text-[#E22322]' : 'text-[#6B7280]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#E22322]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-[#F6F6F7]/40">
          {/* TAB 1: PODSUMOWANIE */}
          {effectiveActiveTab === 'summary' && (
            <>
              {/* Profitability / Support Package Monitor */}
              {canViewFinancials && (
                <section className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                        Rentowność umowy serwisowej ({monthKey})
                      </h3>
                      <p className="text-xs text-[#525866] mt-0.5">
                        Zestawienie przepracowanych godzin wsparcia z pakietem w umowie cyklicznej.
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${getProfitabilityBadgeClass(metrics.status)}`}
                    >
                      {metrics.status === 'exceeded' && <AlertTriangle className="w-3.5 h-3.5" />}
                      {metrics.statusLabel}
                    </span>
                  </div>

                  {metrics.monthlyHoursLimit > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#525866]">
                          Wykorzystanie pakietu:{' '}
                          <strong className="font-mono tabular-nums text-[#1D1E20]">
                            {formatHours(metrics.workedHoursThisMonth)} /{' '}
                            {formatHours(metrics.monthlyHoursLimit)}
                          </strong>
                        </span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            metrics.status === 'exceeded'
                              ? 'text-[#E22322]'
                              : metrics.status === 'warning'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {metrics.usagePercent}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-[#F0F1F3] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${getProfitabilityBarClass(metrics.status)}`}
                          style={{ width: `${barWidthPct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525866] pt-1">
                        <span>
                          Ryczałt miesięczny:{' '}
                          <strong className="font-mono text-[#1D1E20]">
                            {formatPln(metrics.mrrNet)} netto
                          </strong>
                        </span>
                        <span>
                          Realna stawka godzinowa:{' '}
                          <strong className="font-mono text-[#1D1E20]">
                            {metrics.realHourlyRatePln !== null
                              ? `${formatPln(metrics.realHourlyRatePln)}/h netto`
                              : 'Brak przepracowanych godzin w tym miesiącu'}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-[#525866] bg-[#FAFAFB] border border-[#E4E5E7] rounded-md px-3.5 py-2.5">
                      Brak aktywnego limitu godzin wsparcia w umowie cyklicznej. Ustaw pole{' '}
                      <strong className="text-[#1D1E20]">Limit godzin wsparcia (mies.)</strong> w
                      module Dokumenty okresowe, aby monitorować rentowność pakietu.
                    </p>
                  )}
                </section>
              )}

              {/* Quick Summary Metrics */}
              {(canAccessSales ||
                canAccessHikvision ||
                canAccessInspections ||
                showInvoicesSection) && (
                <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(canAccessSales || canAccessHikvision) && (
                    <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1">
                      <p className="text-xs font-medium text-[#525866]">
                        {canAccessHikvision
                          ? 'Aktywne oferty i zamówienia'
                          : 'Aktywne oferty handlowe'}
                      </p>
                      <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20]">
                        {(canAccessSales ? activeOffersCount : 0) +
                          (canAccessHikvision ? activeOrdersCount : 0)}
                      </p>
                      <p className="text-xs text-[#525866]">
                        {canAccessSales ? `Otwarte oferty: ${activeOffersCount}` : ''}
                        {canAccessSales && canAccessHikvision ? ' · ' : ''}
                        {canAccessHikvision ? `Aktywne ZD Hikvision: ${activeOrdersCount}` : ''}
                      </p>
                    </div>
                  )}

                  {(canAccessInspections || showInvoicesSection) && (
                    <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1">
                      <p className="text-xs font-medium text-[#525866]">
                        {showInvoicesSection
                          ? 'Najbliższy termin przeglądu / faktury'
                          : 'Najbliższy termin przeglądu'}
                      </p>
                      {nearestEvent ? (
                        <>
                          <p className="font-display text-xl font-bold font-mono tabular-nums text-[#1D1E20]">
                            {formatPlDate(nearestEvent.date)}
                          </p>
                          <p className="text-xs text-[#525866] truncate">{nearestEvent.label}</p>
                        </>
                      ) : (
                        <>
                          <p className="font-display text-xl font-bold text-[#9CA3AF]">—</p>
                          <p className="text-xs text-[#525866]">Brak zaplanowanych terminów</p>
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Company Profile & SLA */}
              {(company.companyAddress || company.slaNotes) && (
                <section className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1.5 text-xs">
                  {company.companyAddress && (
                    <p className="text-[#374151]">
                      <span className="font-semibold text-[#1D1E20]">Siedziba: </span>
                      {company.companyAddress}
                    </p>
                  )}
                  {company.slaNotes && (
                    <p className="text-[#374151]">
                      <span className="font-semibold text-[#1D1E20]">Warunki SLA / uwagi: </span>
                      {company.slaNotes}
                    </p>
                  )}
                </section>
              )}

              {/* Recent Cross-Module Activity */}
              <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    Ostatnie zdarzenia klienta
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-[#525866]">
                    {recentEvents.length} poz.
                  </span>
                </div>
                {recentEvents.length === 0 ? (
                  <p className="p-6 text-xs text-[#525866] text-center">
                    Brak powiązanych zdarzeń w modułach operacyjnych i handlowych.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E5E7]">
                    {recentEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-[#FAFAFB]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-[11px] text-[#525866]">
                            <span className="font-semibold text-[#1D1E20]">{ev.module}</span>
                            {ev.date && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums">
                                  {formatPlDate(ev.date)}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs font-medium text-[#1D1E20] mt-0.5 truncate">
                            {ev.title}
                          </p>
                          <p className="text-[11px] text-[#525866] mt-0.5">{ev.detail}</p>
                        </div>
                        {onNavigateModule && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigateModule(ev.targetTab);
                            }}
                            className="text-[11px] font-medium text-[#525866] hover:text-[#E22322] inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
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
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    Obiekty techniczne przypisane do firmy
                  </h3>
                  <p className="text-xs text-[#525866] mt-0.5">
                    Lokalizacje instalacji gotowe do ofertowania i planowania przeglądów.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddingSite((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingSite ? 'Anuluj' : 'Dodaj obiekt'}
                </button>
              </div>

              {addingSite && (
                <form
                  onSubmit={handleSaveInlineSite}
                  className="bg-white border border-[#D4D6DA] rounded-lg p-4 space-y-3"
                >
                  <p className="text-xs font-bold text-[#1D1E20]">Nowy obiekt techniczny</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={newSite.name}
                      onChange={(e) => setNewSite((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Nazwa obiektu (np. Magazyn Centralny) *"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                    />
                    <input
                      type="text"
                      value={newSite.address}
                      onChange={(e) => setNewSite((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Adres lokalizacji"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                    />
                    <input
                      type="text"
                      value={newSite.systemScope}
                      onChange={(e) => setNewSite((p) => ({ ...p, systemScope: e.target.value }))}
                      placeholder="Zakres systemów (np. CCTV + KD + SSWiN)"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                    />
                    <input
                      type="text"
                      value={newSite.notes}
                      onChange={(e) => setNewSite((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="Uwagi techniczne (dostęp, RACK, itp.)"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingSite(false)}
                      className="px-3 py-1.5 text-xs font-medium add-btn-secondary rounded-md cursor-pointer"
                    >
                      Anuluj
                    </button>
                    <button
                      type="submit"
                      disabled={savingSite}
                      className="px-3.5 py-1.5 text-xs font-semibold add-btn-primary disabled:opacity-50 rounded-md cursor-pointer"
                    >
                      {savingSite ? 'Zapisywanie...' : 'Zapisz obiekt'}
                    </button>
                  </div>
                </form>
              )}

              {!company.sites || company.sites.length === 0 ? (
                <div className="bg-white border border-[#E4E5E7] rounded-lg p-8 text-center text-xs text-[#525866]">
                  Brak przypisanych obiektów technicznych dla tej firmy.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {company.sites.map((site) => (
                    <div
                      key={site.id}
                      className="bg-white border border-[#E4E5E7] rounded-lg p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-start gap-2">
                          <MapPin className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
                          <p className="text-sm font-semibold text-[#1D1E20]">{site.name}</p>
                        </div>
                        {site.address && (
                          <p className="text-xs text-[#525866] pl-6">{site.address}</p>
                        )}
                        {site.systemScope && (
                          <p className="text-xs font-medium text-[#374151] pl-6 pt-1">
                            Systemy: {site.systemScope}
                          </p>
                        )}
                        {site.notes && (
                          <p className="text-[11px] text-[#525866] pl-6">{site.notes}</p>
                        )}
                      </div>
                      {onStartOfferForSite && (
                        <div className="pl-6 pt-2 border-t border-[#F0F1F3]">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onStartOfferForSite(company, site);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#E22322] hover:text-[#B81918] cursor-pointer"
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
            <div className="space-y-6">
              {/* Sales Offers */}
              {canAccessSales && (
              <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-[#525866]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                      Oferty handlowe ({linkedOffers.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {onStartOfferForSite && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onStartOfferForSite(company, company.sites?.[0]);
                        }}
                        className="text-xs font-semibold text-[#1D1E20] hover:text-[#E22322] cursor-pointer"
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
                        className="text-xs text-[#525866] hover:text-[#1D1E20] inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        Moduł Ofert <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                {linkedOffers.length === 0 ? (
                  <p className="p-6 text-xs text-[#525866] text-center">
                    Brak powiązanych ofert handlowych.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E4E5E7] bg-[#FAFAFB] text-[#525866]">
                          <th className="py-2.5 px-4 font-medium">Numer</th>
                          <th className="py-2.5 px-4 font-medium">Obiekt / system</th>
                          <th className="py-2.5 px-4 font-medium">Data</th>
                          <th className="py-2.5 px-4 font-medium">Status</th>
                          <th className="py-2.5 px-4 font-medium text-right">Netto</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E5E7]">
                        {linkedOffers.map((offer) => {
                          const st = OFFER_STATUS_LABELS[offer.status] || OFFER_STATUS_LABELS.draft;
                          return (
                            <tr key={offer.id} className="hover:bg-[#FAFAFB]">
                              <td className="py-2.5 px-4 font-mono font-semibold text-[#1D1E20] whitespace-nowrap">
                                {offer.refNumber}
                              </td>
                              <td className="py-2.5 px-4 text-[#374151]">
                                <p className="font-medium text-[#1D1E20]">
                                  {offer.siteName || '—'}
                                </p>
                                {offer.systemName && (
                                  <p className="text-[11px] text-[#525866]">{offer.systemName}</p>
                                )}
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-[#525866] whitespace-nowrap">
                                {formatPlDate(offer.documentDate)}
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span
                                  className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded border ${st.cls}`}
                                >
                                  {st.label}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                                {formatPln(offer.totalNet)}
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

              {/* Hikvision Orders */}
              {canAccessHikvision && (
              <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#525866]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">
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
                      className="text-xs text-[#525866] hover:text-[#1D1E20] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Moduł Hikvision <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {linkedOrders.length === 0 ? (
                  <p className="p-6 text-xs text-[#525866] text-center">
                    Brak powiązanych zamówień Hikvision (ZD).
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E5E7]">
                    {linkedOrders.map((order) => {
                      const g = getHikvisionOrderGuidance(order);
                      return (
                        <li
                          key={order.id}
                          className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#1D1E20] whitespace-nowrap">
                                {order.zdNumber}
                              </span>
                              {order.offerCode && (
                                <span className="font-mono text-[11px] text-[#525866] whitespace-nowrap">
                                  Kod: {order.offerCode}
                                </span>
                              )}
                              {order.sapNumber && (
                                <span className="font-mono text-[11px] text-emerald-700 whitespace-nowrap">
                                  SAP: {order.sapNumber}
                                </span>
                              )}
                            </div>
                            {order.note && (
                              <p className="text-xs text-[#374151] mt-0.5">{order.note}</p>
                            )}
                          </div>
                          <span
                            className={`text-xs font-medium shrink-0 ${
                              g.tone === 'emerald'
                                ? 'text-emerald-700'
                                : g.tone === 'crimson'
                                  ? 'text-[#E22322]'
                                  : 'text-amber-700'
                            }`}
                          >
                            {g.text}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
              )}
            </div>
          )}

          {/* TAB 4: PRZEGLĄDY I WSPARCIE */}
          {effectiveActiveTab === 'inspections_support' && (
            <div className="space-y-6">
              {/* Service Inspections */}
              {canAccessInspections && (
              <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-[#525866]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">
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
                      className="text-xs text-[#525866] hover:text-[#1D1E20] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Moduł Przeglądów <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {linkedInspections.length === 0 ? (
                  <p className="p-6 text-xs text-[#525866] text-center">
                    Brak zaplanowanych przeglądów serwisowych dla tej firmy.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E5E7]">
                    {linkedInspections.map((insp) => (
                      <li
                        key={insp.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#1D1E20]">{insp.systemScope}</p>
                          <p className="text-[#525866] mt-0.5">
                            {insp.siteAddress || '—'} · Technik: {insp.assignedTechnician || '—'}
                          </p>
                        </div>
                        <div className="sm:text-right shrink-0">
                          <p className="font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                            <Calendar className="w-3 h-3 inline mr-1 text-[#525866]" />
                            {formatPlDate(insp.nextDueDate)}
                          </p>
                          <p className="text-[11px] text-[#525866] mt-0.5">
                            {getInspectionBillingLabel(insp.billingType)}
                            {canViewFinancials &&
                              insp.billingType === 'paid' &&
                              ` · ${formatPln(insp.priceNetPln)}`}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              )}

              {/* Support Logs */}
              {canAccessSupport && (
              <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#525866]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">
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
                      className="text-xs text-[#525866] hover:text-[#1D1E20] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Moduł Wsparcia <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {linkedSupportLogs.length === 0 ? (
                  <p className="p-6 text-xs text-[#525866] text-center">
                    Brak wpisów godzin wsparcia dla tej firmy.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E4E5E7]">
                    {linkedSupportLogs.map((log) => (
                      <li
                        key={log.id}
                        className="px-4 py-3 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                              {formatPlDate(log.date)}
                            </span>
                            <span className="text-[11px] text-[#525866]">
                              {(log.status || 'completed') === 'planned'
                                ? 'Zaplanowane'
                                : 'Wykonane'}
                            </span>
                            <span className="text-[11px] text-[#525866]">
                              · {getSupportBillingLabel(log.billingMode)}
                            </span>
                            {log.ticketRef && (
                              <span className="font-mono text-[11px] text-[#525866] whitespace-nowrap">
                                · {log.ticketRef}
                              </span>
                            )}
                          </div>
                          <p className="text-[#374151] mt-1">{log.description || '—'}</p>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-[#1D1E20] whitespace-nowrap shrink-0">
                          {formatHours(log.hours)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              )}
            </div>
          )}

          {/* TAB 5: FAKTURY CYKLICZNE */}
          {effectiveActiveTab === 'invoices' && showInvoicesSection && (
            <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E4E5E7] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#525866]" />
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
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
                    className="text-xs text-[#525866] hover:text-[#1D1E20] inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    Moduł Dokumentów <ArrowUpRight className="w-3 h-3" />
                  </button>
                )}
              </div>
              {linkedInvoices.length === 0 ? (
                <p className="p-6 text-xs text-[#525866] text-center">
                  Brak przypisanych faktur cyklicznych dla tej firmy.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E4E5E7] bg-[#FAFAFB] text-[#525866]">
                        <th className="py-2.5 px-4 font-medium">Tytuł / umowa</th>
                        <th className="py-2.5 px-4 font-medium">Cykl</th>
                        <th className="py-2.5 px-4 font-medium">Pakiet wsparcia</th>
                        <th className="py-2.5 px-4 font-medium">Następny termin</th>
                        {canViewFinancials && (
                          <th className="py-2.5 px-4 font-medium text-right">Kwota netto</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E5E7]">
                      {linkedInvoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-[#FAFAFB]">
                          <td className="py-2.5 px-4">
                            <p className="font-semibold text-[#1D1E20]">{inv.title}</p>
                            {inv.contractNumber && (
                              <p className="text-[11px] font-mono text-[#525866] whitespace-nowrap mt-0.5">
                                {inv.contractNumber}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-[#374151] whitespace-nowrap">
                            {getBillingCycleLabel(inv.billingCycle)}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[#374151] whitespace-nowrap">
                            {inv.monthlySupportHoursLimit && inv.monthlySupportHoursLimit > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <Layers className="w-3 h-3 text-[#525866]" />
                                {formatHours(inv.monthlySupportHoursLimit)}/mies.
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[#1D1E20] whitespace-nowrap">
                            {formatPlDate(inv.nextDueDate)}
                          </td>
                          {canViewFinancials && (
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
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
        </div>
      </div>
    </div>
  );
}
