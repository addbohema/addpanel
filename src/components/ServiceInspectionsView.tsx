import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  Edit3,
  Mail,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompanyRecord,
  InspectionBillingType,
  InspectionIntervalMonths,
  InspectionScheduleStatus,
  ServiceInspection,
  ServiceInspectionFormData,
} from '../types/admin';
import {
  evaluateDateUrgency,
  exportServiceInspectionsCsv,
  getInspectionBillingLabel,
  getInspectionIntervalLabel,
  getTodayIso,
} from '../utils/adminUtils';
import { formatNumberPl, formatPlDate, formatPln } from '../utils/fleetUtils';
import { CompanySelectField } from './CompanySelectField';

export type InspectionBillingFilter = 'all' | 'urgent' | 'completed' | 'paid' | 'contract_free';

interface ServiceInspectionsViewProps {
  inspections: ServiceInspection[];
  companies?: CompanyRecord[];
  canViewFinancials?: boolean;
  loading: boolean;
  externalFilter?: InspectionBillingFilter;
  onFilterChange?: (filter: InspectionBillingFilter) => void;
  onCreateInspection: (data: ServiceInspectionFormData) => Promise<string>;
  onUpdateInspection: (id: string, data: ServiceInspectionFormData) => Promise<void>;
  onMarkCompleted: (params: {
    inspection: ServiceInspection;
    completedDate: string;
    noteAppend?: string;
  }) => Promise<void>;
  onDeleteInspection: (id: string) => Promise<void>;
  onSendReminderEmail?: (inspection: ServiceInspection) => void;
  onSeedSamples: () => Promise<void>;
  seeding: boolean;
  openCreateTrigger?: number;
}

type BillingFilter = InspectionBillingFilter;

type InspectionBadgeTone = 'danger' | 'warning' | 'success' | 'neutral';

function getInspectionBadgeClass(tone: InspectionBadgeTone): string {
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

function getInspectionDotClass(tone: InspectionBadgeTone): string {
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

function createEmptyInspectionForm(): ServiceInspectionFormData {
  return {
    companyId: '',
    clientName: '',
    siteAddress: '',
    systemScope: '',
    billingType: 'contract_free',
    contractNumber: '',
    priceNetPln: 0,
    intervalMonths: 6,
    lastCompletedDate: '',
    nextDueDate: getTodayIso(),
    assignedTechnician: '',
    reminderDaysBefore: 14,
    status: 'active',
    notes: '',
  };
}

export function ServiceInspectionsView({
  inspections,
  companies = [],
  canViewFinancials = true,
  loading,
  externalFilter,
  onFilterChange,
  onCreateInspection,
  onUpdateInspection,
  onMarkCompleted,
  onDeleteInspection,
  onSendReminderEmail,
  onSeedSamples,
  seeding,
  openCreateTrigger,
}: ServiceInspectionsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BillingFilter>(externalFilter || 'all');

  useEffect(() => {
    if (externalFilter) {
      setFilter(externalFilter);
    }
  }, [externalFilter]);

  const handleSetFilter = (next: BillingFilter) => {
    setFilter(next);
    onFilterChange?.(next);
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceInspection | null>(null);
  const [form, setForm] = useState<ServiceInspectionFormData>(createEmptyInspectionForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Mark Completed modal
  const [completing, setCompleting] = useState<ServiceInspection | null>(null);
  const [completedDate, setCompletedDate] = useState(getTodayIso());
  const [protocolNote, setProtocolNote] = useState('');
  const [completingBusy, setCompletingBusy] = useState(false);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    setEditing(null);
    setForm(createEmptyInspectionForm());
    setFormError(null);
    setModalOpen(true);
  }

  const activeList = useMemo(
    () => inspections.filter((s) => s.status === 'active'),
    [inspections]
  );

  const evaluated = useMemo(
    () =>
      inspections.map((item) => ({
        item,
        eval:
          item.status === 'active'
            ? evaluateDateUrgency(item.nextDueDate, item.reminderDaysBefore)
            : {
                urgency: 'ok' as const,
                daysRemaining: 999,
                summaryText:
                  item.status === 'completed_once' ? 'Wykonany (jednorazowy)' : 'Archiwalny',
              },
      })),
    [inspections]
  );

  const overdueCount = evaluated.filter(
    (e) => e.item.status === 'active' && e.eval.urgency === 'overdue'
  ).length;
  const warningCount = evaluated.filter(
    (e) => e.item.status === 'active' && e.eval.urgency === 'warning'
  ).length;
  const paidActive = activeList.filter((i) => i.billingType === 'paid');
  const contractActive = activeList.filter((i) => i.billingType === 'contract_free');
  const paidAllCount = useMemo(
    () => inspections.filter((i) => i.billingType === 'paid').length,
    [inspections]
  );
  const contractAllCount = useMemo(
    () => inspections.filter((i) => i.billingType === 'contract_free').length,
    [inspections]
  );
  const paidTotalNet = paidActive.reduce((sum, i) => sum + (i.priceNetPln || 0), 0);
  const completedList = useMemo(
    () =>
      inspections.filter(
        (i) => i.status === 'completed_once' || Boolean(i.lastCompletedDate && i.lastCompletedDate.trim())
      ),
    [inspections]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = evaluated.filter(({ item }) => {
      if (filter === 'paid' && item.billingType !== 'paid') return false;
      if (filter === 'contract_free' && item.billingType !== 'contract_free') return false;
      if (filter === 'urgent' && item.status !== 'active') return false;
      if (
        filter === 'completed' &&
        item.status !== 'completed_once' &&
        !(item.lastCompletedDate && item.lastCompletedDate.trim())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.clientName.toLowerCase().includes(q) ||
        item.siteAddress.toLowerCase().includes(q) ||
        item.systemScope.toLowerCase().includes(q) ||
        item.contractNumber.toLowerCase().includes(q) ||
        item.assignedTechnician.toLowerCase().includes(q)
      );
    });

    if (filter === 'completed') {
      return [...list].sort((a, b) =>
        (b.item.lastCompletedDate || b.item.nextDueDate).localeCompare(
          a.item.lastCompletedDate || a.item.nextDueDate
        )
      );
    }
    return list;
  }, [evaluated, search, filter]);

  const openAdd = () => {
    setEditing(null);
    setForm(createEmptyInspectionForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: ServiceInspection) => {
    setEditing(item);
    setForm({
      companyId: item.companyId || '',
      clientName: item.clientName,
      siteAddress: item.siteAddress,
      systemScope: item.systemScope,
      billingType: item.billingType,
      contractNumber: item.contractNumber,
      priceNetPln: item.priceNetPln,
      intervalMonths: item.intervalMonths,
      lastCompletedDate: item.lastCompletedDate,
      nextDueDate: item.nextDueDate,
      assignedTechnician: item.assignedTechnician,
      reminderDaysBefore: item.reminderDaysBefore,
      status: item.status,
      notes: item.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openCompleteModal = (item: ServiceInspection) => {
    setCompleting(item);
    setCompletedDate(getTodayIso());
    setProtocolNote('');
  };

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completing) return;
    setCompletingBusy(true);
    try {
      await onMarkCompleted({
        inspection: completing,
        completedDate,
        noteAppend: protocolNote,
      });
      setCompleting(null);
    } finally {
      setCompletingBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientName.trim() || !form.systemScope.trim()) {
      setFormError('Uzupełnij nazwę klienta oraz zakres przeglądu.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await onUpdateInspection(editing.id, form);
      } else {
        await onCreateInspection(form);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać przeglądu.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10 transition-shadow';

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-[#E4E5E7] rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-[#E4E5E7] rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip — 4 Uniform Executive Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Aktywne serwisy okresowe */}
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
          <p className="text-xs font-semibold text-[#4B5563]">Serwisy okresowe (aktywne)</p>
          <p className="font-display text-3xl font-bold text-[#1D1E20] font-mono tabular-nums mt-2">
            {formatNumberPl(activeList.length)}
          </p>
          <p className="text-xs text-[#4B5563] mt-2 font-mono tabular-nums">
            Płatne: {formatNumberPl(paidActive.length)} · Umowne:{' '}
            {formatNumberPl(contractActive.length)}
          </p>
        </div>

        {/* Card 2: Po terminie */}
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#4B5563]">Po terminie</p>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getInspectionBadgeClass(
                overdueCount > 0 ? 'danger' : 'success'
              )}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${getInspectionDotClass(
                  overdueCount > 0 ? 'danger' : 'success'
                )}`}
              />
              {overdueCount > 0 ? 'Pilne' : 'W normie'}
            </span>
          </div>
          <p
            className={`font-display text-3xl font-bold font-mono tabular-nums mt-2 ${
              overdueCount > 0 ? 'text-[#B91C1C]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(overdueCount)}
          </p>
          <p className="text-xs text-[#4B5563] mt-2">
            {overdueCount > 0 ? 'Wymaga pilnego wyjazdu ekipy' : 'Brak zaległych przeglądów'}
          </p>
        </div>

        {/* Card 3: Zaplanowane wkrótce */}
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#4B5563]">Zaplanowane wkrótce</p>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getInspectionBadgeClass(
                warningCount > 0 ? 'warning' : 'neutral'
              )}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${getInspectionDotClass(
                  warningCount > 0 ? 'warning' : 'neutral'
                )}`}
              />
              {warningCount > 0 ? 'Wkrótce' : 'Brak alertów'}
            </span>
          </div>
          <p
            className={`font-display text-3xl font-bold font-mono tabular-nums mt-2 ${
              warningCount > 0 ? 'text-[#B45309]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(warningCount)}
          </p>
          <p className="text-xs text-[#4B5563] mt-2">
            {warningCount > 0
              ? 'Do umówienia w najbliższych dniach'
              : 'Brak przeglądów w oknie alertu'}
          </p>
        </div>

        {/* Card 4: Wartość płatnych / Wykonane serwisy */}
        {canViewFinancials ? (
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
            <p className="text-xs font-semibold text-[#4B5563]">Wartość płatnych (netto)</p>
            <p className="font-display text-3xl font-bold text-[#1D1E20] font-mono tabular-nums mt-2">
              {formatPln(paidTotalNet)}
            </p>
            <p className="text-xs text-[#4B5563] mt-2">Suma aktywnych przeglądów płatnych</p>
          </div>
        ) : (
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
            <p className="text-xs font-semibold text-[#4B5563]">Wykonane serwisy</p>
            <p
              className={`font-display text-3xl font-bold font-mono tabular-nums mt-2 ${
                completedList.length > 0 ? 'text-[#047857]' : 'text-[#1D1E20]'
              }`}
            >
              {formatNumberPl(completedList.length)}
            </p>
            <p className="text-xs text-[#4B5563] mt-2">Zarejestrowane protokoły wykonania</p>
          </div>
        )}
      </section>

      {inspections.length === 0 ? (
        <section className="bg-white border border-[#E4E5E7] rounded-lg p-10 text-center max-w-2xl mx-auto">
          <div className="w-11 h-11 rounded-lg bg-[#F4F5F7] border border-[#E4E5E7] flex items-center justify-center mx-auto mb-4">
            <ClipboardCheck className="w-5 h-5 text-[#4B5563]" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#1D1E20]">
            Przeglądy serwisowe — płatne i w ramach umów
          </h2>
          <p className="text-sm text-[#4B5563] mt-2 max-w-md mx-auto leading-relaxed">
            Kontroluj terminy przeglądów technicznych u klientów z wyraźnym rozróżnieniem przeglądów
            płatnych oraz bezpłatnych realizowanych w ramach umów serwisowych.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={openAdd}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] rounded-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Dodaj pierwszy przegląd
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSamples}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4 text-[#4B5563]" />
              {seeding ? 'Ładowanie...' : 'Załaduj przykładowe przeglądy (4)'}
            </button>
          </div>
        </section>
      ) : (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          {/* 2-Tier Responsive Search, Filters & Export Bar */}
          <div className="px-5 py-4 border-b border-[#E4E5E7] bg-[#FAFAFB] space-y-3">
            {/* Row 1: Search + Result Count + Export CSV */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#4B5563] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Szukaj klienta, obiektu, zakresu, technika..."
                  className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 shrink-0">
                <p className="text-xs font-medium text-[#4B5563] tabular-nums whitespace-nowrap">
                  Wyświetlono{' '}
                  <span className="font-semibold text-[#1D1E20]">
                    {formatNumberPl(filtered.length)}
                  </span>{' '}
                  z{' '}
                  <span className="font-semibold text-[#1D1E20]">
                    {formatNumberPl(inspections.length)}
                  </span>
                </p>

                <button
                  type="button"
                  onClick={() => exportServiceInspectionsCsv(filtered.map((f) => f.item))}
                  disabled={filtered.length === 0}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:border-[#9CA3AF] disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#4B5563]" />
                  Eksport CSV
                </button>
              </div>
            </div>

            {/* Row 2: High-Contrast Filter Pills with Tabular Counters */}
            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filtry przeglądów serwisowych"
            >
              {(
                [
                  { id: 'all', label: 'Serwisy okresowe', count: inspections.length },
                  { id: 'urgent', label: 'Zaplanowane', count: activeList.length },
                  { id: 'completed', label: 'Wykonane', count: completedList.length },
                  { id: 'paid', label: 'Płatne', count: paidAllCount },
                  { id: 'contract_free', label: 'Umowne', count: contractAllCount },
                ] as { id: BillingFilter; label: string; count: number }[]
              ).map((tab) => {
                const isActive = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSetFilter(tab.id)}
                    aria-pressed={isActive}
                    className={`h-8 px-3 rounded-md text-xs border inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                        : 'bg-white text-[#374151] border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] font-medium'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums leading-none ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-[#F3F4F6] text-[#374151]'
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
            <table className="w-full min-w-[880px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                  <th className="py-3 px-5">Klient i obiekt</th>
                  <th className="py-3 px-5">Zakres i technik</th>
                  <th className="py-3 px-5">Rozliczenie</th>
                  <th className="py-3 px-5">Częstotliwość</th>
                  <th className="py-3 px-5">Następny przegląd</th>
                  <th className="py-3 px-5 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEEF1] text-xs">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-5 text-center text-sm text-[#4B5563]">
                      Brak przeglądów pasujących do wybranych filtrów.
                    </td>
                  </tr>
                ) : (
                  filtered.map(({ item, eval: ev }) => {
                    const urgencyTone: InspectionBadgeTone =
                      item.status !== 'active'
                        ? 'neutral'
                        : ev.urgency === 'overdue'
                          ? 'danger'
                          : ev.urgency === 'warning'
                            ? 'warning'
                            : 'success';

                    return (
                      <tr key={item.id} className="hover:bg-[#F9FAFB] transition-colors">
                        {/* Klient i obiekt */}
                        <td className="py-4 px-5 align-top">
                          <p className="text-sm font-semibold text-[#1D1E20] leading-snug">
                            {item.clientName}
                          </p>
                          {item.siteAddress ? (
                            <p className="text-xs text-[#4B5563] mt-1 leading-snug">
                              {item.siteAddress}
                            </p>
                          ) : (
                            <p className="text-xs text-[#4B5563] mt-1">Brak adresu obiektu</p>
                          )}
                        </td>

                        {/* Zakres i technik */}
                        <td className="py-4 px-5 align-top max-w-xs">
                          <p className="text-[13px] font-medium text-[#1D1E20] leading-snug">
                            {item.systemScope}
                          </p>
                          <p className="text-xs text-[#4B5563] mt-1">
                            Technik:{' '}
                            <span className="font-medium text-[#374151]">
                              {item.assignedTechnician || 'Nieprzypisany'}
                            </span>
                          </p>
                        </td>

                        {/* Rozliczenie */}
                        <td className="py-4 px-5 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              item.billingType === 'paid'
                                ? getInspectionBadgeClass('warning')
                                : getInspectionBadgeClass('success')
                            }`}
                          >
                            {getInspectionBillingLabel(item.billingType)}
                          </span>
                          <div className="mt-1.5">
                            {item.billingType === 'paid' ? (
                              <p className="text-xs font-mono font-semibold tabular-nums text-[#1D1E20]">
                                {canViewFinancials
                                  ? `${formatPln(item.priceNetPln)} netto`
                                  : 'Zlecenie płatne'}
                              </p>
                            ) : item.contractNumber ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-[11px] font-medium text-[#374151]">
                                Umowa: {item.contractNumber}
                              </span>
                            ) : (
                              <p className="text-xs text-[#4B5563]">Bez dopłaty</p>
                            )}
                          </div>
                        </td>

                        {/* Częstotliwość */}
                        <td className="py-4 px-5 align-top whitespace-nowrap">
                          <p className="text-xs font-semibold text-[#1D1E20]">
                            {getInspectionIntervalLabel(item.intervalMonths)}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-[#4B5563] mt-1">
                            Ost.:{' '}
                            {item.lastCompletedDate ? formatPlDate(item.lastCompletedDate) : '—'}
                          </p>
                        </td>

                        {/* Następny przegląd */}
                        <td className="py-4 px-5 align-top whitespace-nowrap">
                          <p className="text-sm font-mono font-semibold text-[#1D1E20] tabular-nums">
                            {formatPlDate(item.nextDueDate)}
                          </p>
                          <span
                            className={`mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getInspectionBadgeClass(
                              urgencyTone
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${getInspectionDotClass(
                                urgencyTone
                              )}`}
                            />
                            {ev.summaryText}
                          </span>
                        </td>

                        {/* Akcje */}
                        <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {item.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => openCompleteModal(item)}
                                className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] hover:bg-[#D1FAE5] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Wykonano
                              </button>
                            ) : (
                              <span
                                className={`h-8 inline-flex items-center px-2.5 rounded-md text-xs font-medium border ${getInspectionBadgeClass(
                                  'neutral'
                                )}`}
                              >
                                {item.status === 'completed_once' ? 'Zakończony' : 'Archiwalny'}
                              </span>
                            )}

                            <span className="w-px h-5 bg-[#E4E5E7]" aria-hidden="true" />

                            <div className="inline-flex items-center gap-1.5">
                              {onSendReminderEmail && (
                                <button
                                  type="button"
                                  onClick={() => onSendReminderEmail(item)}
                                  className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                  title="Wyślij przypomnienie e-mail (Gmail)"
                                  aria-label={`Wyślij przypomnienie e-mail dla ${item.clientName}`}
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(item)}
                                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                title="Edytuj przegląd"
                                aria-label="Edytuj przegląd"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteInspection(item.id)}
                                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                title="Usuń przegląd"
                                aria-label="Usuń przegląd"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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

      {/* Confirm Inspection Completed Modal */}
      {completing && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCompleting(null)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Zatwierdź wykonanie przeglądu
              </h3>
              <button
                type="button"
                onClick={() => setCompleting(null)}
                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmComplete} className="p-6 space-y-4">
              <div className="text-xs text-[#374151] bg-[#F9FAFB] border border-[#ECEEF1] p-3.5 rounded-md space-y-1">
                <p className="text-sm font-semibold text-[#1D1E20]">{completing.clientName}</p>
                <p>{completing.systemScope}</p>
                <p className="text-[#4B5563]">
                  {getInspectionBillingLabel(completing.billingType)} ·{' '}
                  {getInspectionIntervalLabel(completing.intervalMonths)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                  Data wykonania przeglądu
                </label>
                <input
                  type="date"
                  required
                  value={completedDate}
                  onChange={(e) => setCompletedDate(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                  Notatka z protokołu (opcjonalnie)
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  placeholder="np. Protokół podpisany, wyczyszczono kamery, wymieniono akumulator 12V"
                  value={protocolNote}
                  onChange={(e) => setProtocolNote(e.target.value)}
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
                />
              </div>

              <div className="pt-3 border-t border-[#ECEEF1] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCompleting(null)}
                  className="h-9 px-4 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={completingBusy}
                  className="h-9 px-4 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] disabled:opacity-50 rounded-md cursor-pointer transition-colors"
                >
                  {completingBusy
                    ? 'Zapisywanie...'
                    : completing.intervalMonths === 0
                      ? 'Zakończ przegląd'
                      : `Zatwierdź (+${completing.intervalMonths} mies.)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Inspection Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                {editing ? 'Edytuj przegląd serwisowy' : 'Nowy przegląd serwisowy'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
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
                  onChange={({ companyId, clientName, company }) => {
                    const firstSite = company?.sites?.[0];
                    setForm((prev) => ({
                      ...prev,
                      companyId,
                      clientName,
                      siteAddress:
                        !prev.siteAddress.trim() && firstSite
                          ? [firstSite.name, firstSite.address]
                              .filter(Boolean)
                              .join(' — ')
                              .slice(0, 180)
                          : prev.siteAddress,
                      systemScope:
                        !prev.systemScope.trim() && firstSite?.systemScope
                          ? firstSite.systemScope.slice(0, 160)
                          : prev.systemScope,
                    }));
                  }}
                />
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Obiekt / adres
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={form.siteAddress}
                    onChange={(e) => setForm({ ...form, siteAddress: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                  Zakres systemów do przeglądu <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  placeholder="np. CCTV (32 kamery) + SSWiN + Kontrola Dostępu"
                  value={form.systemScope}
                  onChange={(e) => setForm({ ...form, systemScope: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Typ rozliczenia
                  </label>
                  <select
                    value={form.billingType}
                    onChange={(e) => {
                      const next = e.target.value as InspectionBillingType;
                      setForm({
                        ...form,
                        billingType: next,
                        priceNetPln: next === 'contract_free' ? 0 : form.priceNetPln,
                      });
                    }}
                    className={inputClass}
                  >
                    <option value="contract_free">Bezpłatny (w ramach umowy)</option>
                    <option value="paid">Płatny (oddzielne zlecenie)</option>
                  </select>
                </div>

                {form.billingType === 'paid' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                      Cena netto (PLN)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      step="0.01"
                      value={form.priceNetPln}
                      onChange={(e) => setForm({ ...form, priceNetPln: Number(e.target.value) })}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                      Nr umowy serwisowej
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="np. UM/SERW/2025/11"
                      value={form.contractNumber}
                      onChange={(e) => setForm({ ...form, contractNumber: e.target.value })}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Częstotliwość
                  </label>
                  <select
                    value={form.intervalMonths}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        intervalMonths: Number(e.target.value) as InspectionIntervalMonths,
                      })
                    }
                    className={inputClass}
                  >
                    <option value={6}>Co pół roku (6 mies.)</option>
                    <option value={12}>Co rok (12 mies.)</option>
                    <option value={3}>Co kwartał (3 mies.)</option>
                    <option value={1}>Co miesiąc</option>
                    <option value={0}>Jednorazowy</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Następny termin <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={form.nextDueDate}
                    onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Ostatni przegląd
                  </label>
                  <input
                    type="date"
                    value={form.lastCompletedDate}
                    onChange={(e) => setForm({ ...form, lastCompletedDate: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Przypisany technik
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="Imię i nazwisko"
                    value={form.assignedTechnician}
                    onChange={(e) => setForm({ ...form, assignedTechnician: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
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
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as InspectionScheduleStatus })
                    }
                    className={inputClass}
                  >
                    <option value="active">Aktywny</option>
                    <option value="completed_once">Wykonany (jednorazowy)</option>
                    <option value="archived">Archiwalny</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">Uwagi</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
                />
              </div>

              <div className="pt-3 border-t border-[#ECEEF1] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-4 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] disabled:opacity-50 rounded-md cursor-pointer transition-colors"
                >
                  {saving ? 'Zapisywanie...' : editing ? 'Zapisz zmiany' : 'Dodaj przegląd'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
