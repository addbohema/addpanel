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
  Search,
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

export type InvoiceCategoryFilter = 'all' | 'periodic' | 'service' | 'urgent';

interface RecurringInvoicesViewProps {
  invoices: RecurringInvoice[];
  companies?: CompanyRecord[];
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

type InvoiceBadgeTone = 'neutral' | 'success' | 'warning' | 'danger';

function getInvoiceBadgeClass(tone: InvoiceBadgeTone): string {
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

function getInvoiceDotClass(tone: InvoiceBadgeTone): string {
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
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Mark Issued Modal
  const [issuingInvoice, setIssuingInvoice] = useState<RecurringInvoice | null>(null);
  const [issuedDate, setIssuedDate] = useState(getTodayIso());
  const [issuedNumber, setIssuedNumber] = useState('');
  const [nextDueOverride, setNextDueOverride] = useState('');
  const [issuingBusy, setIssuingBusy] = useState(false);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    setEditing(null);
    setForm(createEmptyInvoiceForm());
    setFormError(null);
    setModalOpen(true);
  }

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
            : { urgency: 'ok' as const, daysRemaining: 999, summaryText: inv.status === 'paused' ? 'Wstrzymana' : 'Archiwalna' },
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
    return evaluated.filter(({ invoice, eval: ev }) => {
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
  }, [evaluated, search, filter]);

  const openAdd = () => {
    setEditing(null);
    setForm(createEmptyInvoiceForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (inv: RecurringInvoice) => {
    setEditing(inv);
    setForm({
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
    });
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
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]';

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E4E5E7] rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E4E5E7] rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-column KPI cards — strict color semantics, tabular-nums & WCAG AA contrast */}
      <section
        aria-label="Kluczowe wskaźniki dokumentów okresowych"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Aktywne harmonogramy
          </p>
          <p className="font-display text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5">
            {formatNumberPl(activeInvoices.length)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2 font-mono tabular-nums">
            Serwisowe: {formatNumberPl(activeServiceCount)} · Okresowe:{' '}
            {formatNumberPl(activePeriodicCount)}
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-[#374151] leading-snug">
              Po terminie / do wystawienia
            </p>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-none whitespace-nowrap ${
                overdueCount > 0
                  ? getInvoiceBadgeClass('danger')
                  : getInvoiceBadgeClass('success')
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  overdueCount > 0 ? getInvoiceDotClass('danger') : getInvoiceDotClass('success')
                }`}
                aria-hidden="true"
              />
              {overdueCount > 0 ? 'Pilne' : 'W normie'}
            </span>
          </div>
          <p
            className={`font-display text-[28px] leading-none font-bold font-mono tabular-nums mt-2.5 ${
              overdueCount > 0 ? 'text-[#B91C1C]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(overdueCount)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            {overdueCount > 0 ? 'Wymaga wystawienia faktury' : 'Wszystkie wystawione na czas'}
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Zbliżające się terminy
          </p>
          <p
            className={`font-display text-[28px] leading-none font-bold font-mono tabular-nums mt-2.5 ${
              warningCount > 0 ? 'text-[#B45309]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(warningCount)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            W oknie przypomnień przed wystawieniem
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Roczny wolumen netto
          </p>
          <p className="font-display text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5 whitespace-nowrap">
            {formatPln(annualProjectedNet)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            Suma aktywnych cykli w skali 12 mies.
          </p>
        </article>
      </section>

      {invoices.length === 0 ? (
        <section className="bg-white border border-[#E4E5E7] rounded-lg p-10 text-center max-w-2xl mx-auto">
          <div className="w-11 h-11 rounded-md bg-[#F4F5F7] border border-[#E5E7EB] flex items-center justify-center mx-auto mb-4">
            <FileText className="w-5 h-5 text-[#4B5563]" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#1D1E20]">
            Dokumenty okresowe i serwisowe
          </h2>
          <p className="text-sm text-[#4B5563] mt-2 max-w-md mx-auto leading-relaxed">
            Pilnuj terminowego wystawiania cyklicznych faktur abonamentowych oraz półrocznych lub
            rocznych faktur serwisowych. Jednym kliknięciem zatwierdzasz wystawienie i przesuwasz
            kolejny termin.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Dodaj harmonogram faktury
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSamples}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F4F5F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Ładowanie...' : 'Załaduj przykładowe faktury (6)'}
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          {/* Responsive 2-tier toolbar: Search + Exports on top, High-contrast Filter Pills below */}
          <div className="px-5 py-4 border-b border-[#E4E5E7] space-y-3.5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="w-4 h-4 text-[#4B5563] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Szukaj klienta, umowy, numeru faktury..."
                  aria-label="Szukaj w dokumentach okresowych"
                  className="w-full h-9 pl-9 pr-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/15 transition-colors"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                  onClick={() => exportRecurringInvoicesCsv(filtered.map((f) => f.invoice))}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:text-[#1D1E20] hover:bg-[#F4F5F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                  <span>Eksport CSV</span>
                </button>
              </div>
            </div>

            <div
              role="group"
              aria-label="Filtr kategorii dokumentów okresowych"
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#F0F1F3]"
            >
              {(
                [
                  { id: 'all', label: 'Wszystkie', count: invoices.length, urgent: false },
                  {
                    id: 'urgent',
                    label: 'Pilne',
                    count: overdueCount + warningCount,
                    urgent: overdueCount + warningCount > 0,
                  },
                  { id: 'service', label: 'Serwisowe', count: serviceInvoicesCount, urgent: false },
                  {
                    id: 'periodic',
                    label: 'Okresowe',
                    count: periodicInvoicesCount,
                    urgent: false,
                  },
                ] as Array<{
                  id: CategoryFilter;
                  label: string;
                  count: number;
                  urgent: boolean;
                }>
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSetFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/30 ${
                      active
                        ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold shadow-xs'
                        : 'bg-white text-[#374151] border-[#D4D6DA] font-medium hover:bg-[#F4F5F7] hover:border-[#B9BDC4] hover:text-[#1D1E20]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded font-mono tabular-nums text-[11px] font-semibold leading-none ${
                        active
                          ? 'bg-white/20 text-white'
                          : tab.urgent
                            ? 'bg-[#FEF2F2] text-[#B91C1C]'
                            : 'bg-[#F3F4F6] text-[#4B5563]'
                      }`}
                    >
                      {formatNumberPl(tab.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-xs font-semibold text-[#374151]">
                  <th className="py-3.5 px-5">Klient i tytuł dokumentu</th>
                  <th className="py-3.5 px-4">Typ, cykl i pakiet</th>
                  <th className="py-3.5 px-4 text-right">Kwota netto</th>
                  <th className="py-3.5 px-4">Ostatnia faktura</th>
                  <th className="py-3.5 px-4">Następny termin</th>
                  <th className="py-3.5 px-5 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF1]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-5 text-center text-sm font-medium text-[#4B5563]">
                      Brak harmonogramów pasujących do wybranych kryteriów.
                    </td>
                  </tr>
                ) : (
                  filtered.map(({ invoice, eval: ev }) => {
                    const statusTone: InvoiceBadgeTone =
                      invoice.status !== 'active'
                        ? 'neutral'
                        : ev.urgency === 'overdue'
                          ? 'danger'
                          : ev.urgency === 'warning'
                            ? 'warning'
                            : 'success';

                    return (
                      <tr key={invoice.id} className="hover:bg-[#F9FAFB] transition-colors">
                        {/* Column 1: Client & Document Title separated cleanly from Contract metadata */}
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

                        {/* Column 2: Type, Cycle, Support Package */}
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

                        {/* Column 3: Net Amount */}
                        <td className="py-4 px-4 align-top text-right font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                          {formatPln(invoice.netAmountPln)}
                        </td>

                        {/* Column 4: Last Issued Invoice */}
                        <td className="py-4 px-4 align-top font-mono tabular-nums whitespace-nowrap">
                          <p className="text-xs font-semibold text-[#1D1E20] whitespace-nowrap">
                            {invoice.lastInvoiceNumber || '—'}
                          </p>
                          <p className="text-xs font-medium text-[#4B5563] mt-1">
                            {invoice.lastIssuedDate ? formatPlDate(invoice.lastIssuedDate) : 'Brak wpisu'}
                          </p>
                        </td>

                        {/* Column 5: Next Due Date + Unified Semantic Status Badge */}
                        <td className="py-4 px-4 align-top whitespace-nowrap">
                          <p className="font-mono tabular-nums text-xs font-bold text-[#1D1E20]">
                            {formatPlDate(invoice.nextDueDate)}
                          </p>
                          <span
                            className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-xs font-semibold leading-5 whitespace-nowrap ${getInvoiceBadgeClass(
                              statusTone
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${getInvoiceDotClass(
                                statusTone
                              )}`}
                              aria-hidden="true"
                            />
                            {ev.summaryText}
                          </span>
                        </td>

                        {/* Column 6: Primary Action clearly separated from spaced icon actions */}
                        <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            {invoice.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => openIssueModal(invoice)}
                                className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#047857] hover:bg-[#ECFDF5]/60 rounded-md transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
                                <span>Wystawiono</span>
                              </button>
                            )}

                            {invoice.status === 'active' && (
                              <span
                                className="w-px h-5 bg-[#E4E5E7] mx-0.5"
                                aria-hidden="true"
                              />
                            )}

                            <div className="inline-flex items-center gap-1.5">
                              {onSendReminderEmail && (
                                <button
                                  type="button"
                                  onClick={() => onSendReminderEmail(invoice)}
                                  className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#1D1E20] hover:border-[#D4D6DA] hover:bg-[#F4F5F7] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25"
                                  title="Wyślij przypomnienie e-mail (Gmail)"
                                  aria-label={`Wyślij przypomnienie e-mail dla ${invoice.clientName}`}
                                >
                                  <Mail className="w-4 h-4" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(invoice)}
                                className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#1D1E20] hover:border-[#D4D6DA] hover:bg-[#F4F5F7] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25"
                                title="Edytuj harmonogram"
                                aria-label={`Edytuj harmonogram dla ${invoice.clientName}`}
                              >
                                <Edit3 className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteInvoice(invoice.id)}
                                className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C]/25"
                                title="Usuń harmonogram"
                                aria-label={`Usuń harmonogram dla ${invoice.clientName}`}
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Confirm Invoice Issued Modal */}
      {issuingInvoice && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setIssuingInvoice(null)}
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
                onClick={() => setIssuingInvoice(null)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmIssue} className="p-6 space-y-4">
              <div className="text-xs text-[#4B5563] bg-[#F6F6F7] p-3 rounded-md space-y-0.5">
                <p className="font-semibold text-[#1D1E20]">{issuingInvoice.clientName}</p>
                <p>{issuingInvoice.title}</p>
                <p className="font-mono">
                  {formatPln(issuingInvoice.netAmountPln)} netto ·{' '}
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
          onClick={() => setModalOpen(false)}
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
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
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
                <div>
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
                </div>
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
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="pt-3 border-t border-[#E4E5E7] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
      />
    </div>
  );
}
