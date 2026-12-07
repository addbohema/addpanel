import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Mail,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BillingCycle,
  CompanyRecord,
  InvoiceCategory,
  InvoiceScheduleStatus,
  RecurringInvoice,
  RecurringInvoiceFormData,
} from '../types/admin';
import {
  addMonthsIso,
  evaluateDateUrgency,
  exportRecurringInvoicesCsv,
  formatHours,
  getBillingCycleLabel,
  getCycleMonths,
  getInvoiceCategoryLabel,
  getTodayIso,
} from '../utils/adminUtils';
import { formatNumberPl, formatPlDate, formatPln } from '../utils/fleetUtils';
import { CompanySelectField } from './CompanySelectField';
import { InvoicesMonthlyReportModal } from './MonthlyReportModals';
import {
  ConfirmDialog,
  EmptyState,
  KpiCard,
  LoadingState,
  PageHeader,
  PageTabs,
  PageToolbar,
  Pagination,
  SearchInput,
  SortableHeader,
  StatusBadge,
  toggleSortState,
  type SortState,
  type StatusTone,
} from './ui';

export type InvoiceCategoryFilter = 'all' | 'periodic' | 'service' | 'urgent';

interface RecurringInvoicesViewProps {
  invoices: RecurringInvoice[];
  companies?: CompanyRecord[];
  canDeleteRecords?: boolean;
  canViewContractsFinance?: boolean;
  loading: boolean;
  externalFilter?: InvoiceCategoryFilter;
  onFilterChange?: (filter: InvoiceCategoryFilter) => void;
  onCreateInvoice: (data: RecurringInvoiceFormData) => Promise<string>;
  onUpdateInvoice: (id: string, data: RecurringInvoiceFormData) => Promise<void>;
  onMarkIssued: (params: {
    invoice: RecurringInvoice;
    issuedDate: string;
    invoiceNumber: string;
    customNextDueDate?: string;
  }) => Promise<void>;
  onDeleteInvoice: (id: string) => Promise<void>;
  onSendReminderEmail?: (invoice: RecurringInvoice) => void;
  onSeedSamples: () => Promise<void>;
  seeding: boolean;
  openCreateTrigger?: number;
}

type CategoryFilter = InvoiceCategoryFilter;
type InvoiceSortKey = 'clientName' | 'netAmountPln' | 'nextDueDate';

function createEmptyInvoiceForm(): RecurringInvoiceFormData {
  return {
    companyId: '',
    clientName: '',
    title: '',
    contractNumber: '',
    invoiceCategory: 'service',
    billingCycle: 'semiannual',
    netAmountPln: 0,
    monthlySupportHoursLimit: 0,
    lastIssuedDate: '',
    nextDueDate: getTodayIso(),
    reminderDaysBefore: 14,
    lastInvoiceNumber: '',
    status: 'active',
    notes: '',
  };
}

export function RecurringInvoicesView({
  invoices,
  companies = [],
  canDeleteRecords = true,
  canViewContractsFinance = false,
  loading,
  externalFilter,
  onFilterChange,
  onCreateInvoice,
  onUpdateInvoice,
  onMarkIssued,
  onDeleteInvoice,
  onSendReminderEmail,
  onSeedSamples,
  seeding,
  openCreateTrigger,
}: RecurringInvoicesViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CategoryFilter>(externalFilter || 'all');
  const [sort, setSort] = useState<SortState<InvoiceSortKey> | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    if (externalFilter) {
      setFilter(externalFilter);
    }
  }, [externalFilter]);

  const handleSetFilter = (next: CategoryFilter) => {
    setFilter(next);
    onFilterChange?.(next);
  };

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringInvoice | null>(null);
  const [form, setForm] = useState<RecurringInvoiceFormData>(createEmptyInvoiceForm);
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<RecurringInvoice | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Mark Issued Modal
  const [issuingInvoice, setIssuingInvoice] = useState<RecurringInvoice | null>(null);
  const [issuedDate, setIssuedDate] = useState(getTodayIso());
  const [issuedNumber, setIssuedNumber] = useState('');
  const [nextDueOverride, setNextDueOverride] = useState('');
  const [issuingBusy, setIssuingBusy] = useState(false);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    const fresh = createEmptyInvoiceForm();
    setEditing(null);
    setForm(fresh);
    setInitialSnapshot(JSON.stringify(fresh));
    setFormError(null);
    setModalOpen(true);
  }

  const isDirty = modalOpen && JSON.stringify(form) !== initialSnapshot;

  const requestCloseModal = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardDialogOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  useEffect(() => {
    if (!modalOpen && !issuingInvoice) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (issuingInvoice && !issuingBusy) {
        e.preventDefault();
        setIssuingInvoice(null);
      } else if (modalOpen && !discardDialogOpen && !saving) {
        e.preventDefault();
        if (JSON.stringify(form) !== initialSnapshot) {
          setDiscardDialogOpen(true);
        } else {
          setModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen, issuingInvoice, issuingBusy, discardDialogOpen, saving, form, initialSnapshot]);

  const activeInvoices = useMemo(
    () => invoices.filter((i) => i.status === 'active'),
    [invoices]
  );

  const evaluated = useMemo(
    () =>
      invoices.map((inv) => ({
        invoice: inv,
        eval:
          inv.status === 'active'
            ? evaluateDateUrgency(inv.nextDueDate, inv.reminderDaysBefore)
            : {
                urgency: 'ok' as const,
                daysRemaining: 999,
                summaryText: inv.status === 'paused' ? 'Wstrzymana' : 'Archiwalna',
              },
      })),
    [invoices]
  );

  const overdueCount = evaluated.filter(
    (e) => e.invoice.status === 'active' && e.eval.urgency === 'overdue'
  ).length;
  const warningCount = evaluated.filter(
    (e) => e.invoice.status === 'active' && e.eval.urgency === 'warning'
  ).length;
  const serviceInvoicesCount = useMemo(
    () => invoices.filter((i) => i.invoiceCategory === 'service').length,
    [invoices]
  );
  const periodicInvoicesCount = useMemo(
    () => invoices.filter((i) => i.invoiceCategory === 'periodic').length,
    [invoices]
  );
  const activeServiceCount = useMemo(
    () => activeInvoices.filter((i) => i.invoiceCategory === 'service').length,
    [activeInvoices]
  );
  const activePeriodicCount = useMemo(
    () => activeInvoices.filter((i) => i.invoiceCategory === 'periodic').length,
    [activeInvoices]
  );
  const annualProjectedNet = useMemo(
    () =>
      activeInvoices.reduce((sum, i) => {
        const multiplier = 12 / getCycleMonths(i.billingCycle);
        return sum + (i.netAmountPln || 0) * multiplier;
      }, 0),
    [activeInvoices]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = evaluated.filter(({ invoice, eval: ev }) => {
      if (filter === 'periodic' && invoice.invoiceCategory !== 'periodic') return false;
      if (filter === 'service' && invoice.invoiceCategory !== 'service') return false;
      if (filter === 'urgent' && (invoice.status !== 'active' || ev.urgency === 'ok')) return false;
      if (!q) return true;
      return (
        invoice.clientName.toLowerCase().includes(q) ||
        invoice.title.toLowerCase().includes(q) ||
        invoice.contractNumber.toLowerCase().includes(q) ||
        invoice.lastInvoiceNumber.toLowerCase().includes(q)
      );
    });

    if (!sort || (sort.key === 'netAmountPln' && !canViewContractsFinance)) return list;

    const dir = sort.direction === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sort.key === 'netAmountPln') {
        return ((a.invoice.netAmountPln || 0) - (b.invoice.netAmountPln || 0)) * dir;
      }
      if (sort.key === 'clientName') {
        return a.invoice.clientName.localeCompare(b.invoice.clientName, 'pl') * dir;
      }
      return (a.invoice.nextDueDate || '').localeCompare(b.invoice.nextDueDate || '') * dir;
    });
  }, [evaluated, search, filter, sort, canViewContractsFinance]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, sort]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const openAdd = () => {
    const fresh = createEmptyInvoiceForm();
    setEditing(null);
    setForm(fresh);
    setInitialSnapshot(JSON.stringify(fresh));
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (inv: RecurringInvoice) => {
    const nextForm: RecurringInvoiceFormData = {
      companyId: inv.companyId || '',
      clientName: inv.clientName,
      title: inv.title,
      contractNumber: inv.contractNumber,
      invoiceCategory: inv.invoiceCategory,
      billingCycle: inv.billingCycle,
      netAmountPln: inv.netAmountPln,
      monthlySupportHoursLimit: inv.monthlySupportHoursLimit ?? 0,
      lastIssuedDate: inv.lastIssuedDate,
      nextDueDate: inv.nextDueDate,
      reminderDaysBefore: inv.reminderDaysBefore,
      lastInvoiceNumber: inv.lastInvoiceNumber,
      status: inv.status,
      notes: inv.notes,
    };
    setEditing(inv);
    setForm(nextForm);
    setInitialSnapshot(JSON.stringify(nextForm));
    setFormError(null);
    setModalOpen(true);
  };

  const openIssueModal = (inv: RecurringInvoice) => {
    const today = getTodayIso();
    const months = getCycleMonths(inv.billingCycle);
    const nextDate = addMonthsIso(inv.nextDueDate, months);
    setIssuingInvoice(inv);
    setIssuedDate(today);
    setIssuedNumber(`FV/${today.slice(0, 4)}/${today.slice(5, 7)}/`);
    setNextDueOverride(nextDate);
  };

  const handleConfirmIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issuingInvoice) return;
    setIssuingBusy(true);
    try {
      await onMarkIssued({
        invoice: issuingInvoice,
        issuedDate,
        invoiceNumber: issuedNumber,
        customNextDueDate: nextDueOverride,
      });
      setIssuingInvoice(null);
    } finally {
      setIssuingBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientName.trim() || !form.title.trim()) {
      setFormError('Uzupełnij nazwę klienta oraz tytuł faktury.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await onUpdateInvoice(editing.id, form);
      } else {
        await onCreateInvoice(form);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać harmonogramu.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]';

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Dokumenty okresowe"
          description="Harmonogramy faktur cyklicznych i serwisowych, terminy wystawień oraz miesięczne raporty dla księgowości."
        />
        <LoadingState variant="kpi-table" rows={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dokumenty okresowe"
        description="Harmonogramy faktur cyklicznych i serwisowych, terminy wystawień oraz miesięczne raporty dla księgowości."
      />

      {/* 4-column KPI cards */}
      <section
        aria-label="Kluczowe wskaźniki dokumentów okresowych"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <KpiCard
          label="Aktywne harmonogramy"
          value={formatNumberPl(activeInvoices.length)}
          helper={`Serwisowe: ${formatNumberPl(activeServiceCount)} · Okresowe: ${formatNumberPl(
            activePeriodicCount
          )}`}
        />
        <KpiCard
          label="Po terminie / do wystawienia"
          value={formatNumberPl(overdueCount)}
          tone={overdueCount > 0 ? 'danger' : 'default'}
          badge={{
            label: overdueCount > 0 ? 'Pilne' : 'W normie',
            tone: overdueCount > 0 ? 'danger' : 'success',
            dot: true,
          }}
          helper={
            overdueCount > 0 ? 'Wymaga wystawienia faktury' : 'Wszystkie wystawione na czas'
          }
          onClick={overdueCount > 0 ? () => handleSetFilter('urgent') : undefined}
        />
        <KpiCard
          label="Zbliżające się terminy"
          value={formatNumberPl(warningCount)}
          tone={warningCount > 0 ? 'warning' : 'default'}
          helper="W oknie przypomnień przed wystawieniem"
          onClick={warningCount > 0 ? () => handleSetFilter('urgent') : undefined}
        />
        {canViewContractsFinance && <KpiCard
          label="Roczny wolumen netto"
          value={formatPln(annualProjectedNet)}
          compactValue
          helper="Suma aktywnych cykli w skali 12 mies."
        />}
      </section>

      {invoices.length === 0 ? (
        <section className="bg-white border border-[#E4E5E7] rounded-lg">
          <EmptyState
            icon={FileText}
            title="Dokumenty okresowe i serwisowe"
            description="Pilnuj terminowego wystawiania cyklicznych faktur abonamentowych oraz półrocznych lub rocznych faktur serwisowych. Jednym kliknięciem zatwierdzasz wystawienie i przesuwasz kolejny termin."
            actions={
              <>
                <button
                  type="button"
                  onClick={openAdd}
                  className="inline-flex items-center gap-2 h-9 px-4 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Dodaj harmonogram faktury
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSamples}
                  className="inline-flex items-center gap-2 h-9 px-4 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  {seeding ? 'Ładowanie...' : 'Załaduj przykładowe faktury (6)'}
                </button>
              </>
            }
          />
        </section>
      ) : (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <PageToolbar
            left={
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Szukaj klienta, umowy, numeru faktury..."
                ariaLabel="Szukaj w dokumentach okresowych"
                className="flex-1 min-w-[220px] max-w-md"
              />
            }
            right={
              <>
                <button
                  type="button"
                  onClick={() => setReportModalOpen(true)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
                  <span>Raport miesięczny (Księgowość)</span>
                </button>
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => exportRecurringInvoicesCsv(filtered.map((f) => f.invoice))}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:text-[#1D1E20] hover:bg-[#F4F5F7] disabled:opacity-45 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                  <span>Eksport CSV</span>
                </button>
              </>
            }
            bottom={
              <PageTabs
                ariaLabel="Filtr kategorii dokumentów okresowych"
                activeId={filter}
                onChange={handleSetFilter}
                tabs={[
                  { id: 'all', label: 'Wszystkie', count: invoices.length },
                  {
                    id: 'urgent',
                    label: 'Pilne',
                    count: overdueCount + warningCount,
                    urgent: overdueCount + warningCount > 0,
                  },
                  { id: 'service', label: 'Serwisowe', count: serviceInvoicesCount },
                  { id: 'periodic', label: 'Okresowe', count: periodicInvoicesCount },
                ]}
              />
            }
          />

          {filtered.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Brak harmonogramów pasujących do wybranych kryteriów"
              description="Zmień frazę wyszukiwania lub przełącz zakładkę filtru."
              actions={
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    handleSetFilter('all');
                  }}
                  className="h-9 px-3.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  Wyczyść filtry
                </button>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[900px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                      <SortableHeader
                        label="Klient i tytuł dokumentu"
                        sortKey="clientName"
                        sort={sort}
                        onSort={(k) => setSort((prev) => toggleSortState(prev, k))}
                        className="py-3 px-5 whitespace-nowrap"
                      />
                      <th className="py-3 px-4 whitespace-nowrap">Typ, cykl i pakiet</th>
                      {canViewContractsFinance && <SortableHeader
                        label="Kwota netto"
                        sortKey="netAmountPln"
                        sort={sort}
                        onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                        align="right"
                        className="py-3 px-4 text-right whitespace-nowrap"
                      />}
                      <th className="py-3 px-4 whitespace-nowrap">Ostatnia faktura</th>
                      <SortableHeader
                        label="Następny termin"
                        sortKey="nextDueDate"
                        sort={sort}
                        onSort={(k) => setSort((prev) => toggleSortState(prev, k))}
                        className="py-3 px-4 whitespace-nowrap"
                      />
                      <th className="py-3 px-5 text-right whitespace-nowrap">Akcje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF1]">
                    {paginated.map(({ invoice, eval: ev }) => {
                      const statusTone: StatusTone =
                        invoice.status !== 'active'
                          ? 'neutral'
                          : ev.urgency === 'overdue'
                            ? 'danger'
                            : ev.urgency === 'warning'
                              ? 'warning'
                              : 'success';

                      return (
                        <tr key={invoice.id} className="hover:bg-[#F9FAFB] transition-colors">
                          <td className="py-4 px-5 align-top">
                            <p className="font-display text-sm font-bold text-[#1D1E20] leading-snug">
                              {invoice.clientName}
                            </p>
                            <p className="text-[13px] font-medium text-[#374151] mt-0.5 leading-snug">
                              {invoice.title}
                            </p>
                            {invoice.contractNumber && (
                              <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-[11px] font-semibold text-[#374151] whitespace-nowrap">
                                Umowa: {invoice.contractNumber}
                              </span>
                            )}
                          </td>

                          <td className="py-4 px-4 align-top whitespace-nowrap">
                            <p className="text-[13px] font-semibold text-[#1D1E20] leading-snug">
                              {getInvoiceCategoryLabel(invoice.invoiceCategory)}
                            </p>
                            <p className="text-xs font-medium text-[#4B5563] mt-0.5">
                              {getBillingCycleLabel(invoice.billingCycle)}
                            </p>
                            {invoice.monthlySupportHoursLimit && invoice.monthlySupportHoursLimit > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 mt-1.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono tabular-nums text-[11px] font-semibold text-[#374151]">
                                Pakiet: {formatHours(invoice.monthlySupportHoursLimit)}/mies.
                              </span>
                            ) : null}
                          </td>

                          {canViewContractsFinance && <td className="py-4 px-4 align-top text-right font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                            {formatPln(invoice.netAmountPln)}
                          </td>}

                          <td className="py-4 px-4 align-top font-mono tabular-nums whitespace-nowrap">
                            <p className="text-xs font-semibold text-[#1D1E20] whitespace-nowrap">
                              {invoice.lastInvoiceNumber || '—'}
                            </p>
                            <p className="text-xs font-medium text-[#4B5563] mt-1">
                              {invoice.lastIssuedDate ? formatPlDate(invoice.lastIssuedDate) : 'Brak wpisu'}
                            </p>
                          </td>

                          <td className="py-4 px-4 align-top whitespace-nowrap">
                            <p className="font-mono tabular-nums text-xs font-bold text-[#1D1E20]">
                              {formatPlDate(invoice.nextDueDate)}
                            </p>
                            <div className="mt-1.5">
                              <StatusBadge label={ev.summaryText} tone={statusTone} dot />
                            </div>
                          </td>

                          <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              {invoice.status === 'active' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openIssueModal(invoice)}
                                    className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#047857] hover:bg-[#ECFDF5]/60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
                                    <span>Wystawiono</span>
                                  </button>
                                  <span className="w-px h-5 bg-[#E4E5E7] mx-0.5" aria-hidden="true" />
                                </>
                              )}

                              <div className="inline-flex items-center gap-1.5">
                                {onSendReminderEmail && (
                                  <button
                                    type="button"
                                    onClick={() => onSendReminderEmail(invoice)}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#1D1E20] hover:border-[#D4D6DA] hover:bg-[#F4F5F7] transition-colors cursor-pointer"
                                    title="Wyślij przypomnienie e-mail (Gmail)"
                                    aria-label={`Wyślij przypomnienie e-mail dla ${invoice.clientName}`}
                                  >
                                    <Mail className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEdit(invoice)}
                                  className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#1D1E20] hover:border-[#D4D6DA] hover:bg-[#F4F5F7] transition-colors cursor-pointer"
                                  title="Edytuj harmonogram"
                                  aria-label={`Edytuj harmonogram dla ${invoice.clientName}`}
                                >
                                  <Edit3 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(invoice)}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                                    title="Usuń harmonogram"
                                    aria-label={`Usuń harmonogram dla ${invoice.clientName}`}
                                  >
                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Layout (< md) */}
              <div className="md:hidden divide-y divide-[#ECEEF1]">
                {paginated.map(({ invoice, eval: ev }) => {
                  const statusTone: StatusTone =
                    invoice.status !== 'active'
                      ? 'neutral'
                      : ev.urgency === 'overdue'
                        ? 'danger'
                        : ev.urgency === 'warning'
                          ? 'warning'
                          : 'success';
                  return (
                    <div key={invoice.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-[#1D1E20]">
                            {invoice.clientName}
                          </p>
                          <p className="text-xs text-[#374151] mt-0.5">{invoice.title}</p>
                        </div>
                        {canViewContractsFinance && <span className="font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                          {formatPln(invoice.netAmountPln)}
                        </span>}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono tabular-nums text-[#4B5563]">
                          Termin: <strong className="text-[#1D1E20]">{formatPlDate(invoice.nextDueDate)}</strong>
                        </span>
                        <StatusBadge label={ev.summaryText} tone={statusTone} dot />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#F5F6F8]">
                        {invoice.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => openIssueModal(invoice)}
                            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" />
                            Wystawiono
                          </button>
                        ) : (
                          <span className="text-xs text-[#6B7280]">{getBillingCycleLabel(invoice.billingCycle)}</span>
                        )}
                        <div className="inline-flex items-center gap-1.5">
                          {onSendReminderEmail && (
                            <button
                              type="button"
                              onClick={() => onSendReminderEmail(invoice)}
                              aria-label="Wyślij e-mail"
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] text-[#4B5563] cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(invoice)}
                            aria-label="Edytuj"
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] text-[#4B5563] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(invoice)}
                              aria-label="Usuń"
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] text-[#4B5563] hover:text-[#B91C1C] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <Pagination
                totalItems={filtered.length}
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                itemLabel="harmonogramów"
              />
            </>
          )}
        </section>
      )}

      {/* Confirm Delete Invoice Schedule */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usunąć harmonogram faktury?"
        description={
          deleteTarget
            ? `Czy na pewno chcesz usunąć harmonogram "${deleteTarget.title}" dla klienta ${deleteTarget.clientName}? Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel="Usuń harmonogram"
        busy={deletingBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeletingBusy(true);
          try {
            await onDeleteInvoice(deleteTarget.id);
            setDeleteTarget(null);
          } finally {
            setDeletingBusy(false);
          }
        }}
      />

      {/* Confirm Discard Unsaved Changes */}
      <ConfirmDialog
        open={discardDialogOpen}
        title="Porzucić niezapisane zmiany?"
        description="W formularzu dokumentu okresowego wprowadzono zmiany, które nie zostały zapisane. Czy na pewno chcesz zamknąć okno?"
        confirmLabel="Odrzuć zmiany"
        cancelLabel="Wróć do edycji"
        onCancel={() => setDiscardDialogOpen(false)}
        onConfirm={() => {
          setDiscardDialogOpen(false);
          setModalOpen(false);
        }}
      />

      {/* Confirm Invoice Issued Modal */}
      {issuingInvoice && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !issuingBusy && setIssuingInvoice(null)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Potwierdź wystawienie faktury
              </h3>
              <button
                type="button"
                disabled={issuingBusy}
                onClick={() => setIssuingInvoice(null)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmIssue} className="p-6 space-y-4">
              <div className="text-xs text-[#4B5563] bg-[#F6F6F7] p-3 rounded-md space-y-0.5">
                <p className="font-semibold text-[#1D1E20]">{issuingInvoice.clientName}</p>
                <p>{issuingInvoice.title}</p>
                <p className="font-mono">
                  {canViewContractsFinance && `${formatPln(issuingInvoice.netAmountPln)} netto · `}
                  {getBillingCycleLabel(issuingInvoice.billingCycle)}
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Numer wystawionej faktury
                </label>
                <input
                  type="text"
                  maxLength={60}
                  required
                  value={issuedNumber}
                  onChange={(e) => setIssuedNumber(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Data wystawienia
                  </label>
                  <input
                    type="date"
                    required
                    value={issuedDate}
                    onChange={(e) => setIssuedDate(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Kolejny termin (auto)
                  </label>
                  <input
                    type="date"
                    required
                    value={nextDueOverride}
                    onChange={(e) => setNextDueOverride(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={issuingBusy}
                  onClick={() => setIssuingInvoice(null)}
                  className="px-4 py-2 text-xs font-medium text-[#333333] border border-[#D4D6DA] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={issuingBusy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md cursor-pointer"
                >
                  {issuingBusy ? 'Zapisywanie...' : 'Zatwierdź i przesuń termin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Recurring Invoice Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={requestCloseModal}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                {editing ? 'Edytuj fakturę cykliczną' : 'Nowa faktura okresowa / serwisowa'}
              </h3>
              <button
                type="button"
                onClick={requestCloseModal}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <CompanySelectField
                  companies={companies}
                  companyId={form.companyId}
                  clientName={form.clientName}
                  label="Klient (Kartoteka B2B)"
                  required
                  selectClassName={inputClass}
                  onChange={({ companyId, clientName }) =>
                    setForm((prev) => ({
                      ...prev,
                      companyId,
                      clientName,
                    }))
                  }
                />
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Numer umowy
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="np. UM/SERW/2025/04"
                    value={form.contractNumber}
                    onChange={(e) => setForm({ ...form, contractNumber: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Tytuł / opis faktury *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  placeholder="np. Ryczałt serwisowy CCTV (rozliczenie półroczne)"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">Kategoria</label>
                  <select
                    value={form.invoiceCategory}
                    onChange={(e) =>
                      setForm({ ...form, invoiceCategory: e.target.value as InvoiceCategory })
                    }
                    className={inputClass}
                  >
                    <option value="service">Faktura serwisowa</option>
                    <option value="periodic">Faktura okresowa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Cykl wystawiania
                  </label>
                  <select
                    value={form.billingCycle}
                    onChange={(e) =>
                      setForm({ ...form, billingCycle: e.target.value as BillingCycle })
                    }
                    className={inputClass}
                  >
                    <option value="monthly">Co miesiąc</option>
                    <option value="quarterly">Co kwartał (3 mies.)</option>
                    <option value="semiannual">Co pół roku (6 mies.)</option>
                    <option value="annual">Co rok (12 mies.)</option>
                  </select>
                </div>
                {canViewContractsFinance && <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Kwota netto (PLN)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000000}
                    step="0.01"
                    value={form.netAmountPln}
                    onChange={(e) => setForm({ ...form, netAmountPln: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Następny termin wystawienia *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.nextDueDate}
                    onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Data ost. wystawienia
                  </label>
                  <input
                    type="date"
                    value={form.lastIssuedDate}
                    onChange={(e) => setForm({ ...form, lastIssuedDate: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Alert przed terminem (dni)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={form.reminderDaysBefore}
                    onChange={(e) =>
                      setForm({ ...form, reminderDaysBefore: Number(e.target.value) })
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Limit godzin wsparcia (mies.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step="0.5"
                    placeholder="np. 4"
                    value={form.monthlySupportHoursLimit ?? 0}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        monthlySupportHoursLimit: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Ostatni nr faktury
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={form.lastInvoiceNumber}
                    onChange={(e) => setForm({ ...form, lastInvoiceNumber: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as InvoiceScheduleStatus })
                    }
                    className={inputClass}
                  >
                    <option value="active">Aktywny</option>
                    <option value="paused">Wstrzymany</option>
                    <option value="archived">Archiwalny</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">Uwagi</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
                />
              </div>

              <div className="pt-3 border-t border-[#E4E5E7] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={requestCloseModal}
                  className="px-4 py-2 text-xs font-medium text-[#333333] border border-[#D4D6DA] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md cursor-pointer"
                >
                  {saving ? 'Zapisywanie...' : editing ? 'Zapisz zmiany' : 'Dodaj harmonogram'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <InvoicesMonthlyReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        invoices={invoices}
        companies={companies}
        canViewContractsFinance={canViewContractsFinance}
      />
    </div>
  );
}
