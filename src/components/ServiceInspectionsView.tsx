import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  Edit3,
  Mail,
  Plus,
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

export type InspectionBillingFilter = 'all' | 'urgent' | 'completed' | 'paid' | 'contract_free';

interface ServiceInspectionsViewProps {
  inspections: ServiceInspection[];
  companies?: CompanyRecord[];
  canViewFinancials?: boolean;
  canDeleteRecords?: boolean;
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
type InspectionSortKey = 'clientName' | 'nextDueDate' | 'priceNetPln';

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
  canDeleteRecords = true,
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
  const [sort, setSort] = useState<SortState<InspectionSortKey> | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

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
  const [initialSnapshot, setInitialSnapshot] = useState<string>('');
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<ServiceInspection | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Mark Completed modal
  const [completing, setCompleting] = useState<ServiceInspection | null>(null);
  const [completedDate, setCompletedDate] = useState(getTodayIso());
  const [protocolNote, setProtocolNote] = useState('');
  const [completingBusy, setCompletingBusy] = useState(false);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    const fresh = createEmptyInspectionForm();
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
    if (!modalOpen && !completing) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (completing && !completingBusy) {
        e.preventDefault();
        setCompleting(null);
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
  }, [modalOpen, completing, completingBusy, discardDialogOpen, saving, form, initialSnapshot]);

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

    if (sort) {
      const dir = sort.direction === 'asc' ? 1 : -1;
      return [...list].sort((a, b) => {
        if (sort.key === 'priceNetPln') {
          return ((a.item.priceNetPln || 0) - (b.item.priceNetPln || 0)) * dir;
        }
        if (sort.key === 'clientName') {
          return a.item.clientName.localeCompare(b.item.clientName, 'pl') * dir;
        }
        return (a.item.nextDueDate || '').localeCompare(b.item.nextDueDate || '') * dir;
      });
    }

    if (filter === 'completed') {
      return [...list].sort((a, b) =>
        (b.item.lastCompletedDate || b.item.nextDueDate).localeCompare(
          a.item.lastCompletedDate || a.item.nextDueDate
        )
      );
    }
    return list;
  }, [evaluated, search, filter, sort]);

  useEffect(() => {
    setPage(1);
  }, [search, filter, sort]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const openAdd = () => {
    const fresh = createEmptyInspectionForm();
    setEditing(null);
    setForm(fresh);
    setInitialSnapshot(JSON.stringify(fresh));
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: ServiceInspection) => {
    const nextForm: ServiceInspectionFormData = {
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
    };
    setEditing(item);
    setForm(nextForm);
    setInitialSnapshot(JSON.stringify(nextForm));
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
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20]';

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Przeglądy serwisowe"
          description="Kontrola okresowych i jednorazowych przeglądów systemów bezpieczeństwa (CCTV, SSWiN, KD) wraz z przypisaniem techników i protokołami."
        />
        <LoadingState variant="kpi-table" rows={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Przeglądy serwisowe"
        description="Kontrola okresowych i jednorazowych przeglądów systemów bezpieczeństwa (CCTV, SSWiN, KD) wraz z przypisaniem techników i protokołami."
      />

      {/* KPI Strip */}
      <section
        aria-label="Kluczowe wskaźniki przeglądów serwisowych"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <KpiCard
          label="Serwisy okresowe (aktywne)"
          value={formatNumberPl(activeList.length)}
          helper={`Płatne: ${formatNumberPl(paidActive.length)} · Umowne: ${formatNumberPl(
            contractActive.length
          )}`}
        />
        <KpiCard
          label="Po terminie"
          value={formatNumberPl(overdueCount)}
          tone={overdueCount > 0 ? 'danger' : 'default'}
          badge={{
            label: overdueCount > 0 ? 'Pilne' : 'W normie',
            tone: overdueCount > 0 ? 'danger' : 'success',
            dot: true,
          }}
          helper={overdueCount > 0 ? 'Wymaga pilnego wyjazdu ekipy' : 'Brak zaległych przeglądów'}
          onClick={overdueCount > 0 ? () => handleSetFilter('urgent') : undefined}
        />
        <KpiCard
          label="Zaplanowane wkrótce"
          value={formatNumberPl(warningCount)}
          tone={warningCount > 0 ? 'warning' : 'default'}
          badge={{
            label: warningCount > 0 ? 'Wkrótce' : 'Brak alertów',
            tone: warningCount > 0 ? 'warning' : 'neutral',
            dot: true,
          }}
          helper={
            warningCount > 0 ? 'Do umówienia w najbliższych dniach' : 'Brak przeglądów w oknie alertu'
          }
          onClick={warningCount > 0 ? () => handleSetFilter('urgent') : undefined}
        />
        {canViewFinancials ? (
          <KpiCard
            label="Wartość płatnych (netto)"
            value={formatPln(paidTotalNet)}
            compactValue
            helper="Suma aktywnych przeglądów płatnych"
          />
        ) : (
          <KpiCard
            label="Wykonane serwisy"
            value={formatNumberPl(completedList.length)}
            tone={completedList.length > 0 ? 'success' : 'default'}
            helper="Zarejestrowane protokoły wykonania"
            onClick={() => handleSetFilter('completed')}
          />
        )}
      </section>

      {inspections.length === 0 ? (
        <section className="bg-white border border-[#E4E5E7] rounded-lg">
          <EmptyState
            icon={ClipboardCheck}
            title="Przeglądy serwisowe — płatne i w ramach umów"
            description="Kontroluj terminy przeglądów technicznych u klientów z wyraźnym rozróżnieniem przeglądów płatnych oraz bezpłatnych realizowanych w ramach umów serwisowych."
            actions={
              <>
                <button
                  type="button"
                  onClick={openAdd}
                  className="h-9 inline-flex items-center gap-2 px-4 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Dodaj pierwszy przegląd
                </button>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSamples}
                  className="h-9 inline-flex items-center gap-2 px-4 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-[#4B5563]" />
                  {seeding ? 'Ładowanie...' : 'Załaduj przykładowe przeglądy (4)'}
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
                placeholder="Szukaj klienta, obiektu, zakresu, technika..."
                ariaLabel="Szukaj przeglądów serwisowych"
                className="flex-1 min-w-[220px] max-w-md"
              />
            }
            right={
              <>
                <span className="text-xs font-medium text-[#4B5563] font-mono tabular-nums whitespace-nowrap">
                  Wyników: <strong className="text-[#1D1E20]">{formatNumberPl(filtered.length)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => exportServiceInspectionsCsv(filtered.map((f) => f.item))}
                  disabled={filtered.length === 0}
                  className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:border-[#9CA3AF] disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
                  Eksport CSV
                </button>
              </>
            }
            bottom={
              <PageTabs
                ariaLabel="Filtry przeglądów serwisowych"
                activeId={filter}
                onChange={handleSetFilter}
                tabs={[
                  { id: 'all', label: 'Serwisy okresowe', count: inspections.length },
                  { id: 'urgent', label: 'Zaplanowane', count: activeList.length },
                  { id: 'completed', label: 'Wykonane', count: completedList.length },
                  { id: 'paid', label: 'Płatne', count: paidAllCount },
                  { id: 'contract_free', label: 'Umowne', count: contractAllCount },
                ]}
              />
            }
          />

          {filtered.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Brak przeglądów pasujących do wybranych filtrów"
              description="Zmień kryteria wyszukiwania lub wybierz inną kategorię przeglądów."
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
                <table className="w-full min-w-[880px] text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                      <SortableHeader
                        label="Klient i obiekt"
                        sortKey="clientName"
                        sort={sort}
                        onSort={(k) => setSort((prev) => toggleSortState(prev, k))}
                        className="py-3 px-5 whitespace-nowrap"
                      />
                      <th className="py-3 px-5 whitespace-nowrap">Zakres i technik</th>
                      {canViewFinancials ? (
                        <SortableHeader
                          label="Rozliczenie"
                          sortKey="priceNetPln"
                          sort={sort}
                          onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                          className="py-3 px-5 whitespace-nowrap"
                        />
                      ) : (
                        <th className="py-3 px-5 whitespace-nowrap">Rozliczenie</th>
                      )}
                      <th className="py-3 px-5 whitespace-nowrap">Częstotliwość</th>
                      <SortableHeader
                        label="Następny przegląd"
                        sortKey="nextDueDate"
                        sort={sort}
                        onSort={(k) => setSort((prev) => toggleSortState(prev, k))}
                        className="py-3 px-5 whitespace-nowrap"
                      />
                      <th className="py-3 px-5 text-right whitespace-nowrap">Akcje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF1] text-xs">
                    {paginated.map(({ item, eval: ev }) => {
                      const urgencyTone: StatusTone =
                        item.status !== 'active'
                          ? 'neutral'
                          : ev.urgency === 'overdue'
                            ? 'danger'
                            : ev.urgency === 'warning'
                              ? 'warning'
                              : 'success';

                      return (
                        <tr key={item.id} className="hover:bg-[#F9FAFB] transition-colors">
                          <td className="py-4 px-5 align-top">
                            <p className="text-sm font-semibold text-[#1D1E20] leading-snug">
                              {item.clientName}
                            </p>
                            <p className="text-xs text-[#4B5563] mt-1 leading-snug">
                              {item.siteAddress || 'Brak adresu obiektu'}
                            </p>
                          </td>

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

                          <td className="py-4 px-5 align-top whitespace-nowrap">
                            <StatusBadge
                              label={getInspectionBillingLabel(item.billingType)}
                              tone={item.billingType === 'paid' ? 'warning' : 'success'}
                            />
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

                          <td className="py-4 px-5 align-top whitespace-nowrap">
                            <p className="text-xs font-semibold text-[#1D1E20]">
                              {getInspectionIntervalLabel(item.intervalMonths)}
                            </p>
                            <p className="text-xs font-mono tabular-nums text-[#4B5563] mt-1">
                              Ost.:{' '}
                              {item.lastCompletedDate ? formatPlDate(item.lastCompletedDate) : '—'}
                            </p>
                          </td>

                          <td className="py-4 px-5 align-top whitespace-nowrap">
                            <p className="text-sm font-mono font-semibold text-[#1D1E20] tabular-nums">
                              {formatPlDate(item.nextDueDate)}
                            </p>
                            <div className="mt-1.5">
                              <StatusBadge label={ev.summaryText} tone={urgencyTone} dot />
                            </div>
                          </td>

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
                                <StatusBadge
                                  label={
                                    item.status === 'completed_once' ? 'Zakończony' : 'Archiwalny'
                                  }
                                  tone="neutral"
                                />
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
                                  aria-label={`Edytuj przegląd ${item.clientName}`}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(item)}
                                    className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                    title="Usuń przegląd"
                                    aria-label={`Usuń przegląd ${item.clientName}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
                {paginated.map(({ item, eval: ev }) => {
                  const urgencyTone: StatusTone =
                    item.status !== 'active'
                      ? 'neutral'
                      : ev.urgency === 'overdue'
                        ? 'danger'
                        : ev.urgency === 'warning'
                          ? 'warning'
                          : 'success';
                  return (
                    <div key={item.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-display text-sm font-bold text-[#1D1E20]">
                            {item.clientName}
                          </p>
                          <p className="text-xs text-[#4B5563] mt-0.5">{item.systemScope}</p>
                        </div>
                        <StatusBadge
                          label={getInspectionBillingLabel(item.billingType)}
                          tone={item.billingType === 'paid' ? 'warning' : 'success'}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono tabular-nums text-[#4B5563]">
                          Termin:{' '}
                          <strong className="text-[#1D1E20]">{formatPlDate(item.nextDueDate)}</strong>
                        </span>
                        <StatusBadge label={ev.summaryText} tone={urgencyTone} dot />
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[#F5F6F8]">
                        {item.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => openCompleteModal(item)}
                            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Wykonano
                          </button>
                        ) : (
                          <span className="text-xs text-[#6B7280]">
                            {getInspectionIntervalLabel(item.intervalMonths)}
                          </span>
                        )}
                        <div className="inline-flex items-center gap-1.5">
                          {onSendReminderEmail && (
                            <button
                              type="button"
                              onClick={() => onSendReminderEmail(item)}
                              aria-label="Wyślij e-mail"
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E4E5E7] text-[#4B5563] cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            aria-label="Edytuj"
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E4E5E7] text-[#4B5563] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              aria-label="Usuń"
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#E4E5E7] text-[#4B5563] hover:text-[#B91C1C] cursor-pointer"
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
                itemLabel="przeglądów"
              />
            </>
          )}
        </section>
      )}

      {/* Confirm Delete Inspection */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usunąć przegląd serwisowy?"
        description={
          deleteTarget
            ? `Czy na pewno chcesz usunąć przegląd "${deleteTarget.systemScope}" dla klienta ${deleteTarget.clientName}? Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel="Usuń przegląd"
        busy={deletingBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeletingBusy(true);
          try {
            await onDeleteInspection(deleteTarget.id);
            setDeleteTarget(null);
          } finally {
            setDeletingBusy(false);
          }
        }}
      />

      {/* Confirm Discard Unsaved Edits */}
      <ConfirmDialog
        open={discardDialogOpen}
        title="Porzucić niezapisane zmiany?"
        description="W formularzu przeglądu serwisowego wprowadzono zmiany, które nie zostały zapisane. Czy na pewno chcesz zamknąć okno?"
        confirmLabel="Odrzuć zmiany"
        cancelLabel="Wróć do edycji"
        onCancel={() => setDiscardDialogOpen(false)}
        onConfirm={() => {
          setDiscardDialogOpen(false);
          setModalOpen(false);
        }}
      />

      {/* Confirm Inspection Completed Modal */}
      {completing && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !completingBusy && setCompleting(null)}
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
                disabled={completingBusy}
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
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20]"
                />
              </div>

              <div className="pt-3 border-t border-[var(--color-add-border)] flex justify-end gap-2">
                <button
                  type="button"
                  disabled={completingBusy}
                  onClick={() => setCompleting(null)}
                  className="h-9 px-4 text-xs font-medium add-btn-secondary rounded-md cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={completingBusy}
                  className="h-9 px-4 text-xs font-semibold add-btn-primary disabled:opacity-50 rounded-md cursor-pointer transition-colors"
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
          onClick={requestCloseModal}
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
                onClick={requestCloseModal}
                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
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
                  canViewFinancials ? (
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
                        Wycena (PLN netto)
                      </label>
                      <div className="h-9 px-3 flex items-center text-xs text-[#6B7280] bg-[#F6F6F7] border border-[#E4E5E7] rounded-md">
                        Widoczne tylko dla uprawnionych ról
                      </div>
                    </div>
                  )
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
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20]"
                />
              </div>

              <div className="pt-3 border-t border-[var(--color-add-border)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={requestCloseModal}
                  className="h-9 px-4 text-xs font-medium add-btn-secondary rounded-md cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 text-xs font-semibold add-btn-primary disabled:opacity-50 rounded-md cursor-pointer transition-colors"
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
