import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Edit3,
  FileCheck2,
  History,
  Mail,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CompanyRecord,
  UnbilledService,
  UnbilledServiceFormData,
  UnbilledServiceStatus,
} from '../types/admin';
import { getTodayIso } from '../utils/adminUtils';
import { formatNumberPl, formatPlDate } from '../utils/fleetUtils';
import {
  buildUnbilledServiceEmailDraft,
  evaluateUnbilledServiceDeadline,
  exportUnbilledServicesCsv,
  getEffectiveUnbilledStatusLabel,
  isUnbilledServiceOverdue,
  UNBILLED_HISTORY_ACTION_LABELS,
  UNBILLED_SERVICE_STATUS_LABELS,
  validateUnbilledServiceForm,
} from '../utils/unbilledServicesUtils';
import { CompanySelectField } from './CompanySelectField';
import {
  Button,
  ConfirmDialog,
  DataTable,
  DetailDrawer,
  EmptyState,
  FilterBar,
  FormField,
  KpiCard,
  LoadingState,
  ModalDialog,
  PageHeader,
  PageTabs,
  Pagination,
  SearchInput,
  StatusBadge,
  toggleSortState,
  type DataTableColumn,
  type SortState,
  type StatusTone,
} from './ui';

export type UnbilledStatusFilter =
  | 'active_all'
  | 'overdue'
  | 'open'
  | 'ready_for_invoice'
  | 'closed'
  | 'cancelled'
  | 'all';

type SortKey =
  | 'zkNumber'
  | 'clientName'
  | 'responsiblePerson'
  | 'forecastCompletionDate'
  | 'status';

interface UnbilledServicesViewProps {
  items: UnbilledService[];
  companies: CompanyRecord[];
  loading: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
  defaultResponsibleName: string;
  externalCreateTrigger?: number;
  initialFilter?: UnbilledStatusFilter;
  onOpenCompany360?: (companyId: string) => void;
  onCreate: (data: UnbilledServiceFormData) => Promise<string>;
  onUpdate: (
    id: string,
    data: UnbilledServiceFormData,
    existing: UnbilledService
  ) => Promise<void>;
  onConfirmCompletion: (params: {
    item: UnbilledService;
    note?: string;
  }) => Promise<void>;
  onConfirmInvoicing: (params: {
    item: UnbilledService;
    invoiceNumberRef?: string;
    note?: string;
  }) => Promise<void>;
  onChangeStatus: (params: {
    item: UnbilledService;
    nextStatus: 'cancelled' | 'open';
    note?: string;
  }) => Promise<void>;
  onDelete: (item: UnbilledService) => Promise<void>;
  onSendCompletionRequest?: (item: UnbilledService) => void;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

const STATUS_BADGE_TONE: Record<UnbilledServiceStatus, StatusTone> = {
  open: 'info',
  ready_for_invoice: 'warning',
  closed: 'success',
  cancelled: 'neutral',
};

function getEmptyForm(defaultResponsibleName: string): UnbilledServiceFormData {
  return {
    zkNumber: '',
    companyId: '',
    clientName: '',
    serviceDescription: '',
    responsiblePerson: defaultResponsibleName || '',
    forecastCompletionDate: getTodayIso(),
    notes: '',
  };
}

function formatHistoryTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function UnbilledServicesView({
  items,
  companies,
  loading,
  canCreate,
  canEdit,
  canDelete,
  canExport,
  defaultResponsibleName,
  externalCreateTrigger = 0,
  initialFilter = 'active_all',
  onOpenCompany360,
  onCreate,
  onUpdate,
  onConfirmCompletion,
  onConfirmInvoicing,
  onChangeStatus,
  onDelete,
  onSendCompletionRequest,
  onToast,
}: UnbilledServicesViewProps) {
  const todayIso = getTodayIso();

  const [statusFilter, setStatusFilter] = useState<UnbilledStatusFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [responsibleFilter, setResponsibleFilter] = useState<string>('all');
  const [sort, setSort] = useState<SortState<SortKey> | null>({
    key: 'forecastCompletionDate',
    direction: 'asc',
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<UnbilledService | null>(null);
  const [formData, setFormData] = useState<UnbilledServiceFormData>(() =>
    getEmptyForm(defaultResponsibleName)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Detail drawer (includes history + copy-only email generator)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'subject' | 'body' | 'full' | null>(null);

  // Manual confirmation modals
  const [completionTarget, setCompletionTarget] = useState<UnbilledService | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [invoicingTarget, setInvoicingTarget] = useState<UnbilledService | null>(null);
  const [invoiceRefInput, setInvoiceRefInput] = useState('');
  const [invoicingNote, setInvoicingNote] = useState('');
  const [statusTarget, setStatusTarget] = useState<{
    item: UnbilledService;
    nextStatus: 'cancelled' | 'open';
  } | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UnbilledService | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    if (externalCreateTrigger > 0 && canCreate) {
      setEditingItem(null);
      setFormData(getEmptyForm(defaultResponsibleName));
      setFormError(null);
      setFormOpen(true);
    }
  }, [externalCreateTrigger, canCreate, defaultResponsibleName]);

  const selectedItem = useMemo(
    () => (selectedId ? items.find((it) => it.id === selectedId) || null : null),
    [items, selectedId]
  );

  // KPI & Filter counts
  const metrics = useMemo(() => {
    let openCount = 0;
    let overdueCount = 0;
    let warningCount = 0;
    let readyCount = 0;
    let closedCount = 0;
    let cancelledCount = 0;

    for (const item of items) {
      if (item.status === 'open') {
        openCount += 1;
        const ev = evaluateUnbilledServiceDeadline(item, todayIso);
        if (ev.isOverdue) overdueCount += 1;
        else if (ev.isWarning) warningCount += 1;
      } else if (item.status === 'ready_for_invoice') {
        readyCount += 1;
      } else if (item.status === 'closed') {
        closedCount += 1;
      } else if (item.status === 'cancelled') {
        cancelledCount += 1;
      }
    }

    return {
      openCount,
      overdueCount,
      warningCount,
      readyCount,
      closedCount,
      cancelledCount,
      activeCount: openCount + readyCount,
      closedAndCancelledCount: closedCount + cancelledCount,
    };
  }, [items, todayIso]);

  const clientOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const it of items) {
      const key = it.companyId || it.clientName;
      if (key && it.clientName && !map.has(key)) {
        map.set(key, it.clientName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  }, [items]);

  const responsibleOptions = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.responsiblePerson.trim()) set.add(it.responsiblePerson.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter === 'active_all') {
        if (item.status !== 'open' && item.status !== 'ready_for_invoice') return false;
      } else if (statusFilter === 'overdue') {
        if (!isUnbilledServiceOverdue(item, todayIso)) return false;
      } else if (statusFilter !== 'all') {
        if (item.status !== statusFilter) return false;
      }

      if (clientFilter !== 'all') {
        const key = item.companyId || item.clientName;
        if (key !== clientFilter) return false;
      }

      if (responsibleFilter !== 'all') {
        if (item.responsiblePerson.trim() !== responsibleFilter) return false;
      }

      if (q) {
        const hay = [
          item.zkNumber,
          item.clientName,
          item.serviceDescription,
          item.responsiblePerson,
          item.notes,
          item.invoiceNumberRef,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    if (!sort) return list;

    const dir = sort.direction === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sort.key) {
        case 'zkNumber':
          return a.zkNumber.localeCompare(b.zkNumber, 'pl') * dir;
        case 'clientName':
          return a.clientName.localeCompare(b.clientName, 'pl') * dir;
        case 'responsiblePerson':
          return a.responsiblePerson.localeCompare(b.responsiblePerson, 'pl') * dir;
        case 'forecastCompletionDate':
          return (
            a.forecastCompletionDate.localeCompare(b.forecastCompletionDate) * dir
          );
        case 'status': {
          const rank = (it: UnbilledService) => {
            if (isUnbilledServiceOverdue(it, todayIso)) return 0;
            if (it.status === 'open') return 1;
            if (it.status === 'ready_for_invoice') return 2;
            if (it.status === 'closed') return 3;
            return 4;
          };
          return (rank(a) - rank(b)) * dir;
        }
      }
    });
  }, [
    items,
    statusFilter,
    clientFilter,
    responsibleFilter,
    searchQuery,
    sort,
    todayIso,
  ]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, clientFilter, responsibleFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const emailDraft = useMemo(
    () =>
      selectedItem
        ? buildUnbilledServiceEmailDraft(selectedItem, {
            todayIso,
            senderName: defaultResponsibleName,
          })
        : null,
    [selectedItem, todayIso, defaultResponsibleName]
  );

  const handleOpenCreate = () => {
    if (!canCreate) return;
    setEditingItem(null);
    setFormData(getEmptyForm(defaultResponsibleName));
    setFormError(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (item: UnbilledService) => {
    if (!canEdit) return;
    setEditingItem(item);
    setFormData({
      zkNumber: item.zkNumber,
      companyId: item.companyId,
      clientName: item.clientName,
      serviceDescription: item.serviceDescription,
      responsiblePerson: item.responsiblePerson,
      forecastCompletionDate: item.forecastCompletionDate,
      notes: item.notes,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateUnbilledServiceForm(formData);
    if (validationErr) {
      setFormError(validationErr);
      return;
    }

    setSavingForm(true);
    setFormError(null);
    try {
      if (editingItem) {
        await onUpdate(editingItem.id, formData, editingItem);
        onToast?.(`Zaktualizowano pozycję ${formData.zkNumber}.`);
      } else {
        const newId = await onCreate(formData);
        setSelectedId(newId);
        onToast?.(`Dodano pozycję ZK ${formData.zkNumber}.`);
      }
      setFormOpen(false);
      setEditingItem(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Nie udało się zapisać pozycji.'
      );
    } finally {
      setSavingForm(false);
    }
  };

  const handleSubmitCompletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completionTarget) return;
    setConfirmBusy(true);
    try {
      await onConfirmCompletion({
        item: completionTarget,
        note: completionNote,
      });
      onToast?.(
        `Potwierdzono realizację ${completionTarget.zkNumber} — status zmieniono na Do faktury.`
      );
      setCompletionTarget(null);
      setCompletionNote('');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Błąd potwierdzenia realizacji.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleSubmitInvoicing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoicingTarget) return;
    setConfirmBusy(true);
    try {
      await onConfirmInvoicing({
        item: invoicingTarget,
        invoiceNumberRef: invoiceRefInput,
        note: invoicingNote,
      });
      onToast?.(
        `Potwierdzono fakturowanie ${invoicingTarget.zkNumber} — pozycja zamknięta.`
      );
      setInvoicingTarget(null);
      setInvoiceRefInput('');
      setInvoicingNote('');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Błąd potwierdzenia fakturowania.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusTarget) return;
    setConfirmBusy(true);
    try {
      await onChangeStatus({
        item: statusTarget.item,
        nextStatus: statusTarget.nextStatus,
        note: statusNote,
      });
      onToast?.(
        statusTarget.nextStatus === 'cancelled'
          ? `Anulowano pozycję ${statusTarget.item.zkNumber}.`
          : `Przywrócono pozycję ${statusTarget.item.zkNumber} do statusu Otwarte.`
      );
      setStatusTarget(null);
      setStatusNote('');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Błąd zmiany statusu.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setConfirmBusy(true);
    try {
      await onDelete(deleteTarget);
      if (selectedId === deleteTarget.id) {
        setSelectedId(null);
      }
      onToast?.(`Usunięto pozycję ${deleteTarget.zkNumber}.`);
      setDeleteTarget(null);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Nie udało się usunąć pozycji.',
        'error'
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCopyText = async (
    key: 'subject' | 'body' | 'full',
    text: string
  ) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedKey(key);
      onToast?.('Skopiowano treść wiadomości do schowka.');
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2200);
    } catch {
      onToast?.('Nie udało się skopiować automatycznie — zaznacz tekst ręcznie.', 'error');
    }
  };

  const handleExportCsv = () => {
    if (!canExport) return;
    exportUnbilledServicesCsv(filteredItems, todayIso);
    onToast?.(`Wyeksportowano ${filteredItems.length} pozycji do CSV.`);
  };

  const hasActiveFilters =
    statusFilter !== 'active_all' ||
    searchQuery.trim() !== '' ||
    clientFilter !== 'all' ||
    responsibleFilter !== 'all';

  const columns: DataTableColumn<UnbilledService, SortKey>[] = [
    {
      id: 'zkNumber',
      header: 'Numer ZK',
      sortKey: 'zkNumber',
      render: (row) => (
        <div className="min-w-[110px]">
          <span className="font-mono text-[13px] font-medium text-[var(--color-add-graphite)] whitespace-nowrap">
            {row.zkNumber}
          </span>
          {row.invoiceNumberRef && (
            <p className="font-mono text-[11px] text-[var(--color-add-text-secondary)] mt-0.5 truncate max-w-[140px]">
              FV: {row.invoiceNumberRef}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'clientName',
      header: 'Klient',
      sortKey: 'clientName',
      render: (row) => (
        <div className="min-w-[160px] max-w-[230px]">
          {onOpenCompany360 && row.companyId ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCompany360(row.companyId);
              }}
              className="text-left font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] transition-colors truncate block max-w-full cursor-pointer"
              title="Otwórz kartę klienta B2B"
            >
              {row.clientName}
            </button>
          ) : (
            <p className="font-medium text-[var(--color-add-graphite)] truncate">
              {row.clientName}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'serviceDescription',
      header: 'Opis usługi',
      render: (row) => (
        <div className="min-w-[210px] max-w-[340px]">
          <p className="text-[13px] text-[var(--color-add-graphite)] line-clamp-2">
            {row.serviceDescription}
          </p>
          {row.notes && (
            <p className="text-[11px] text-[var(--color-add-text-secondary)] mt-0.5 truncate">
              Uwagi: {row.notes}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'responsiblePerson',
      header: 'Odpowiedzialny',
      sortKey: 'responsiblePerson',
      render: (row) => (
        <span className="text-[13px] text-[var(--color-add-graphite)] whitespace-nowrap">
          {row.responsiblePerson}
        </span>
      ),
    },
    {
      id: 'forecastCompletionDate',
      header: 'Prognozowany termin',
      sortKey: 'forecastCompletionDate',
      render: (row) => {
        const ev = evaluateUnbilledServiceDeadline(row, todayIso);
        return (
          <div className="whitespace-nowrap">
            <span
              className={`text-[13px] tabular-nums font-medium ${
                ev.isOverdue
                  ? 'text-[var(--color-add-danger)]'
                  : ev.isWarning
                    ? 'text-[var(--color-add-warning)]'
                    : 'text-[var(--color-add-graphite)]'
              }`}
            >
              {formatPlDate(row.forecastCompletionDate)}
            </span>
            {row.status === 'open' && (
              <p
                className={`text-[11px] mt-0.5 tabular-nums ${
                  ev.isOverdue
                    ? 'text-[var(--color-add-danger)] font-medium'
                    : ev.isWarning
                      ? 'text-[var(--color-add-warning)]'
                      : 'text-[var(--color-add-text-secondary)]'
                }`}
              >
                {ev.summaryText}
              </p>
            )}
          </div>
        );
      },
    },
    {
      id: 'status',
      header: 'Status',
      sortKey: 'status',
      render: (row) => {
        const overdue = isUnbilledServiceOverdue(row, todayIso);
        const tone: StatusTone = overdue ? 'danger' : STATUS_BADGE_TONE[row.status];
        const label = getEffectiveUnbilledStatusLabel(row, todayIso);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge label={label} tone={tone} dot />
            {row.status === 'ready_for_invoice' && row.completionConfirmedAt && (
              <span className="text-[11px] text-[var(--color-add-text-secondary)] whitespace-nowrap">
                Realizacja: {formatPlDate(row.completionConfirmedAt.slice(0, 10))}
              </span>
            )}
            {row.status === 'closed' && row.invoicingConfirmedAt && (
              <span className="text-[11px] text-[var(--color-add-text-secondary)] whitespace-nowrap">
                Faktura: {formatPlDate(row.invoicingConfirmedAt.slice(0, 10))}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: 'actions',
      header: 'Akcje',
      align: 'right',
      render: (row) => (
        <div
          className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => setSelectedId(row.id)}
            title="Szczegóły, historia i treść wiadomości"
          >
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">E-mail / Szczegóły</span>
          </Button>
          {canEdit && onSendCompletionRequest && row.status === 'open' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onSendCompletionRequest(row)}
              title="Wyślij prośbę o potwierdzenie realizacji przez Gmail"
            >
              <Send className="w-3.5 h-3.5 text-[var(--color-add-red)]" aria-hidden="true" />
              <span>Wyślij prośbę</span>
            </Button>
          )}
          {canEdit && row.status === 'open' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setCompletionTarget(row);
                setCompletionNote('');
              }}
              title="Ręcznie potwierdź realizację usługi"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
              <span>Realizacja</span>
            </Button>
          )}
          {canEdit &&
            (row.status === 'open' || row.status === 'ready_for_invoice') && (
              <Button
                variant={row.status === 'ready_for_invoice' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => {
                  setInvoicingTarget(row);
                  setInvoiceRefInput(row.invoiceNumberRef || '');
                  setInvoicingNote('');
                }}
                title="Ręcznie potwierdź wystawienie faktury i zamknij"
              >
                <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Faktura</span>
              </Button>
            )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kontrola niezafakturowanych usług"
        description="Rejestr otwartych zleceń ZK oczekujących na realizację i fakturowanie, wraz z kontrolą terminów, ręcznymi potwierdzeniami oraz historią zmian."
        actions={
          <>
            {canExport && (
              <Button
                variant="secondary"
                size="md"
                onClick={handleExportCsv}
                disabled={filteredItems.length === 0}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Eksport CSV</span>
              </Button>
            )}
            {canCreate && (
              <Button variant="primary" size="md" onClick={handleOpenCreate}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Dodaj pozycję ZK</span>
              </Button>
            )}
          </>
        }
      />

      {/* Overdue Alert Banner */}
      {!loading && metrics.overdueCount > 0 && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle
              className="w-4 h-4 text-[var(--color-add-danger)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#991B1B]">
                {metrics.overdueCount === 1
                  ? '1 otwarta pozycja przekroczyła prognozowany termin realizacji'
                  : `${formatNumberPl(metrics.overdueCount)} otwarte pozycje przekroczyły prognozowany termin realizacji`}
              </p>
              <p className="text-[12px] text-[#B91C1C] mt-0.5">
                Status „Po terminie” wyliczany jest automatycznie dla otwartych usług przed dzisiejszą datą. Wyślij prośbę o potwierdzenie przez Gmail lub potwierdź realizację.
              </p>
            </div>
          </div>
          {statusFilter !== 'overdue' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStatusFilter('overdue')}
            >
              Pokaż po terminie
            </Button>
          )}
        </div>
      )}

      {/* Warning Notice when upcoming deadlines exist and no overdue or as subtle context */}
      {!loading && metrics.overdueCount === 0 && metrics.warningCount > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[#92400E]">
          <span>
            {metrics.warningCount === 1
              ? '1 otwarta usługa ma prognozowany termin realizacji w ciągu najbliższych 7 dni.'
              : `${formatNumberPl(metrics.warningCount)} otwarte usługi mają prognozowany termin realizacji w ciągu najbliższych 7 dni.`}
          </span>
        </div>
      )}

      {/* 4 Clickable KPI Cards */}
      <section
        aria-label="Wskaźniki niezafakturowanych usług"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <KpiCard
          label="Otwarte pozycje"
          value={formatNumberPl(metrics.openCount)}
          tone="default"
          helper="Oczekujące na potwierdzenie realizacji"
          active={statusFilter === 'open'}
          onClick={() =>
            setStatusFilter((curr) => (curr === 'open' ? 'active_all' : 'open'))
          }
        />
        <KpiCard
          label="Po terminie (otwarte)"
          value={formatNumberPl(metrics.overdueCount)}
          tone={metrics.overdueCount > 0 ? 'danger' : 'default'}
          badge={
            metrics.overdueCount > 0
              ? { label: 'Pilne', tone: 'danger', dot: true }
              : undefined
          }
          helper={
            metrics.overdueCount > 0
              ? 'Wymaga weryfikacji terminu lub realizacji'
              : 'Brak przeterminowanych otwartych ZK'
          }
          active={statusFilter === 'overdue'}
          onClick={() =>
            setStatusFilter((curr) => (curr === 'overdue' ? 'active_all' : 'overdue'))
          }
        />
        <KpiCard
          label="Do faktury"
          value={formatNumberPl(metrics.readyCount)}
          tone={metrics.readyCount > 0 ? 'warning' : 'default'}
          helper="Realizacja potwierdzona — czeka na fakturę"
          active={statusFilter === 'ready_for_invoice'}
          onClick={() =>
            setStatusFilter((curr) =>
              curr === 'ready_for_invoice' ? 'active_all' : 'ready_for_invoice'
            )
          }
        />
        <KpiCard
          label="Zamknięte / Anulowane"
          value={formatNumberPl(metrics.closedAndCancelledCount)}
          tone="success"
          helper={`Zamknięte: ${formatNumberPl(metrics.closedCount)} · Anulowane: ${formatNumberPl(metrics.cancelledCount)}`}
          active={statusFilter === 'closed' || statusFilter === 'cancelled'}
          onClick={() =>
            setStatusFilter((curr) => (curr === 'closed' ? 'active_all' : 'closed'))
          }
        />
      </section>

      {/* Main Table Card */}
      <section className="bg-white border border-[var(--color-add-border)] rounded-lg shadow-[var(--shadow-card)] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[var(--color-add-border)] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <PageTabs
              ariaLabel="Filtry statusu niezafakturowanych usług"
              activeId={statusFilter}
              onChange={setStatusFilter}
              tabs={[
                { id: 'active_all', label: 'Aktywne', count: metrics.activeCount },
                {
                  id: 'overdue',
                  label: 'Po terminie',
                  count: metrics.overdueCount,
                  urgent: metrics.overdueCount > 0,
                },
                { id: 'open', label: 'Otwarte', count: metrics.openCount },
                {
                  id: 'ready_for_invoice',
                  label: 'Do faktury',
                  count: metrics.readyCount,
                },
                { id: 'closed', label: 'Zamknięte', count: metrics.closedCount },
                { id: 'cancelled', label: 'Anulowane', count: metrics.cancelledCount },
                { id: 'all', label: 'Wszystkie', count: items.length },
              ]}
            />
          </div>

          <FilterBar className="justify-between">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Szukaj po numerze ZK, kliencie, opisie, osobie lub uwagach..."
                ariaLabel="Szukaj niezafakturowanych usług"
                className="w-full sm:w-72 md:w-80"
              />

              <select
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                aria-label="Filtruj po kliencie"
                className="h-9 px-3 text-[13px] bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)] max-w-[220px]"
              >
                <option value="all">Wszyscy klienci ({clientOptions.length})</option>
                {clientOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={responsibleFilter}
                onChange={(e) => setResponsibleFilter(e.target.value)}
                aria-label="Filtruj po osobie odpowiedzialnej"
                className="h-9 px-3 text-[13px] bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)] max-w-[200px]"
              >
                <option value="all">
                  Wszyscy odpowiedzialni ({responsibleOptions.length})
                </option>
                {responsibleOptions.map((person) => (
                  <option key={person} value={person}>
                    {person}
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <Button
                  variant="tertiary"
                  size="sm"
                  onClick={() => {
                    setStatusFilter('active_all');
                    setSearchQuery('');
                    setClientFilter('all');
                    setResponsibleFilter('all');
                  }}
                >
                  Wyczyść filtry
                </Button>
              )}
            </div>

            <span className="text-[12px] text-[var(--color-add-text-secondary)] tabular-nums shrink-0">
              Widoczne: {formatNumberPl(filteredItems.length)} z{' '}
              {formatNumberPl(items.length)}
            </span>
          </FilterBar>
        </div>

        {loading ? (
          <LoadingState variant="table" rows={6} />
        ) : filteredItems.length === 0 ? (
          <EmptyState
            title={
              items.length === 0
                ? 'Brak zarejestrowanych pozycji ZK'
                : 'Brak pozycji spełniających wybrane kryteria'
            }
            description={
              items.length === 0
                ? 'Dodaj pierwszą pozycję usługi do kontroli terminu realizacji i potwierdzenia zafakturowania.'
                : 'Zmień filtr statusu, klienta lub wyszukiwaną frazę, aby zobaczyć inne pozycje.'
            }
            actions={
              items.length === 0 && canCreate ? (
                <Button variant="primary" size="md" onClick={handleOpenCreate}>
                  Dodaj pozycję ZK
                </Button>
              ) : hasActiveFilters ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                    setClientFilter('all');
                    setResponsibleFilter('all');
                  }}
                >
                  Pokaż wszystkie pozycje
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Desktop & Tablet Table */}
            <div className="hidden md:block">
              <DataTable
                rows={pagedItems}
                rowKey={(row) => row.id}
                columns={columns}
                sort={sort}
                onSort={(key) => setSort((curr) => toggleSortState(curr, key))}
                onRowClick={(row) => setSelectedId(row.id)}
                minWidthClass="min-w-[920px]"
              />
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[var(--color-add-border)]">
              {pagedItems.map((row) => {
                const overdue = isUnbilledServiceOverdue(row, todayIso);
                const ev = evaluateUnbilledServiceDeadline(row, todayIso);
                const tone: StatusTone = overdue
                  ? 'danger'
                  : STATUS_BADGE_TONE[row.status];

                return (
                  <div
                    key={row.id}
                    onClick={() => setSelectedId(row.id)}
                    className="p-4 space-y-2.5 hover:bg-[var(--color-add-canvas)] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[13px] font-semibold text-[var(--color-add-graphite)]">
                          {row.zkNumber}
                        </span>
                        <p className="text-[14px] font-medium text-[var(--color-add-graphite)] truncate mt-0.5">
                          {row.clientName}
                        </p>
                      </div>
                      <StatusBadge
                        label={getEffectiveUnbilledStatusLabel(row, todayIso)}
                        tone={tone}
                        dot
                      />
                    </div>

                    <p className="text-[13px] text-[var(--color-add-text-secondary)] line-clamp-2">
                      {row.serviceDescription}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--color-add-text-secondary)] tabular-nums">
                      <span>Odp.: {row.responsiblePerson}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          ev.isOverdue
                            ? 'text-[var(--color-add-danger)] font-medium'
                            : ''
                        }
                      >
                        Termin: {formatPlDate(row.forecastCompletionDate)}
                        {row.status === 'open' ? ` (${ev.summaryText})` : ''}
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="tertiary"
                        size="sm"
                        onClick={() => setSelectedId(row.id)}
                      >
                        Szczegóły / E-mail
                      </Button>
                      {canEdit && onSendCompletionRequest && row.status === 'open' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onSendCompletionRequest(row)}
                        >
                          <Send className="w-3.5 h-3.5 text-[var(--color-add-red)]" aria-hidden="true" />
                          <span>Wyślij prośbę</span>
                        </Button>
                      )}
                      {canEdit && row.status === 'open' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setCompletionTarget(row);
                            setCompletionNote('');
                          }}
                        >
                          Potwierdź realizację
                        </Button>
                      )}
                      {canEdit &&
                        (row.status === 'open' ||
                          row.status === 'ready_for_invoice') && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setInvoicingTarget(row);
                              setInvoiceRefInput(row.invoiceNumberRef || '');
                              setInvoicingNote('');
                            }}
                          >
                            Potwierdź fakturę
                          </Button>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Pagination
              totalItems={filteredItems.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="pozycji"
            />
          </>
        )}
      </section>

      {/* Create / Edit Modal */}
      <ModalDialog
        open={formOpen}
        title={
          editingItem
            ? `Edytuj pozycję ${editingItem.zkNumber}`
            : 'Dodaj niezafakturowaną usługę'
        }
        subtitle="Dane zlecenia ZK powiązane z kartoteką klientów B2B."
        size="lg"
        onClose={() => !savingForm && setFormOpen(false)}
        closeDisabled={savingForm}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setFormOpen(false)}
              disabled={savingForm}
            >
              Anuluj
            </Button>
            <Button
              type="submit"
              form="unbilled-service-form"
              variant="primary"
              disabled={savingForm}
            >
              {savingForm
                ? 'Zapisywanie...'
                : editingItem
                  ? 'Zapisz zmiany'
                  : 'Dodaj pozycję'}
            </Button>
          </>
        }
      >
        <form
          id="unbilled-service-form"
          onSubmit={handleSaveForm}
          className="space-y-4"
        >
          {formError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-[13px] text-[#991B1B] break-words [overflow-wrap:anywhere]"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Numer ZK" required htmlFor="unbilled-zk-number">
              <input
                id="unbilled-zk-number"
                type="text"
                required
                maxLength={60}
                value={formData.zkNumber}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, zkNumber: e.target.value }))
                }
                placeholder="np. ZK 142/2026"
                className="w-full h-9 px-3 text-sm font-mono bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
              />
            </FormField>

            <FormField
              label="Prognozowany termin realizacji"
              required
              htmlFor="unbilled-forecast-date"
            >
              <input
                id="unbilled-forecast-date"
                type="date"
                required
                value={formData.forecastCompletionDate}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    forecastCompletionDate: e.target.value,
                  }))
                }
                className="w-full h-9 px-3 text-sm tabular-nums bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <CompanySelectField
              label="Klient (kartoteka B2B)"
              required
              companies={companies}
              companyId={formData.companyId}
              clientName={formData.clientName}
              onChange={(sel) =>
                setFormData((prev) => ({
                  ...prev,
                  companyId: sel.companyId,
                  clientName: sel.clientName,
                }))
              }
            />

            <FormField
              label="Odpowiedzialny"
              required
              htmlFor="unbilled-responsible"
            >
              <input
                id="unbilled-responsible"
                type="text"
                required
                maxLength={120}
                value={formData.responsiblePerson}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    responsiblePerson: e.target.value,
                  }))
                }
                placeholder="Imię i nazwisko osoby prowadzącej"
                className="w-full h-9 px-3 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
              />
            </FormField>
          </div>

          <FormField
            label="Opis usługi"
            required
            htmlFor="unbilled-service-desc"
          >
            <textarea
              id="unbilled-service-desc"
              required
              rows={3}
              maxLength={600}
              value={formData.serviceDescription}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  serviceDescription: e.target.value,
                }))
              }
              placeholder="Zakres prac lub usługi do zafakturowania..."
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>

          <FormField label="Uwagi" htmlFor="unbilled-notes">
            <textarea
              id="unbilled-notes"
              rows={2}
              maxLength={1500}
              value={formData.notes}
              onChange={(e) =>
                setFormData((prev) => ({ ...prev, notes: e.target.value }))
              }
              placeholder="Dodatkowe ustalenia, blokery lub informacje do fakturowania..."
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>
        </form>
      </ModalDialog>

      {/* Detail Drawer (Confirmations, History, and Copy-Only Email Generator) */}
      <DetailDrawer
        open={Boolean(selectedItem)}
        title={selectedItem ? `ZK ${selectedItem.zkNumber}` : ''}
        subtitle={selectedItem ? selectedItem.clientName : undefined}
        width="xl"
        onClose={() => setSelectedId(null)}
        headerBadge={
          selectedItem ? (
            <>
              <StatusBadge
                label={getEffectiveUnbilledStatusLabel(selectedItem, todayIso)}
                tone={
                  isUnbilledServiceOverdue(selectedItem, todayIso)
                    ? 'danger'
                    : STATUS_BADGE_TONE[selectedItem.status]
                }
                dot
              />
              {selectedItem.invoiceNumberRef && (
                <span className="font-mono text-xs text-[var(--color-add-text-secondary)]">
                  Faktura: {selectedItem.invoiceNumberRef}
                </span>
              )}
            </>
          ) : undefined
        }
        headerActions={
          selectedItem && (
            <>
              {canEdit && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleOpenEdit(selectedItem)}
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Edytuj</span>
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setDeleteTarget(selectedItem)}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Usuń</span>
                </Button>
              )}
            </>
          )
        }
        bodyClassName="p-5 sm:p-6 space-y-6"
      >
        {selectedItem && (
          <>
            {/* Metadata Summary Grid */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pb-5 border-b border-[var(--color-add-border)]">
              <div>
                <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                  Klient
                </p>
                {onOpenCompany360 && selectedItem.companyId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(null);
                      onOpenCompany360(selectedItem.companyId);
                    }}
                    className="text-[14px] font-medium text-[var(--color-add-graphite)] hover:text-[var(--color-add-red)] transition-colors mt-0.5 text-left cursor-pointer"
                  >
                    {selectedItem.clientName}
                  </button>
                ) : (
                  <p className="text-[14px] font-medium text-[var(--color-add-graphite)] mt-0.5">
                    {selectedItem.clientName}
                  </p>
                )}
              </div>

              <div>
                <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                  Odpowiedzialny
                </p>
                <p className="text-[14px] font-medium text-[var(--color-add-graphite)] mt-0.5">
                  {selectedItem.responsiblePerson}
                </p>
              </div>

              <div>
                <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                  Prognozowany termin realizacji
                </p>
                <p
                  className={`text-[14px] font-medium tabular-nums mt-0.5 ${
                    isUnbilledServiceOverdue(selectedItem, todayIso)
                      ? 'text-[var(--color-add-danger)]'
                      : 'text-[var(--color-add-graphite)]'
                  }`}
                >
                  {formatPlDate(selectedItem.forecastCompletionDate)}
                  {selectedItem.status === 'open' && (
                    <span className="text-[12px] font-normal ml-1.5">
                      ({evaluateUnbilledServiceDeadline(selectedItem, todayIso).summaryText})
                    </span>
                  )}
                </p>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                  Opis usługi
                </p>
                <p className="text-[14px] text-[var(--color-add-graphite)] mt-0.5 whitespace-pre-line">
                  {selectedItem.serviceDescription}
                </p>
              </div>

              {selectedItem.notes && (
                <div className="sm:col-span-2 lg:col-span-3">
                  <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                    Uwagi
                  </p>
                  <p className="text-[13px] text-[var(--color-add-graphite)] mt-0.5 whitespace-pre-line">
                    {selectedItem.notes}
                  </p>
                </div>
              )}
            </section>

            {/* Manual Confirmations & Status Actions */}
            <section className="space-y-3 pb-5 border-b border-[var(--color-add-border)]">
              <h3 className="font-display text-[15px] font-semibold text-[var(--color-add-graphite)]">
                Potwierdzenia realizacji i fakturowania
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div className="p-3.5 rounded-md border border-[var(--color-add-border)] bg-[var(--color-add-surface-subtle)]">
                  <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                    Potwierdzenie realizacji usługi
                  </p>
                  <p className="font-medium text-[var(--color-add-graphite)] mt-1">
                    {selectedItem.completionConfirmedAt
                      ? `${selectedItem.completionConfirmedBy || 'Pracownik ADD'} · ${formatHistoryTimestamp(selectedItem.completionConfirmedAt)}`
                      : 'Nie potwierdzono jeszcze ręcznie'}
                  </p>
                </div>

                <div className="p-3.5 rounded-md border border-[var(--color-add-border)] bg-[var(--color-add-surface-subtle)]">
                  <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                    Potwierdzenie fakturowania
                  </p>
                  <p className="font-medium text-[var(--color-add-graphite)] mt-1">
                    {selectedItem.invoicingConfirmedAt
                      ? `${selectedItem.invoicingConfirmedBy || 'Pracownik ADD'} · ${formatHistoryTimestamp(selectedItem.invoicingConfirmedAt)}${selectedItem.invoiceNumberRef ? ` · ${selectedItem.invoiceNumberRef}` : ''}`
                      : 'Nie zafakturowano jeszcze ręcznie'}
                  </p>
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {selectedItem.status === 'open' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setCompletionTarget(selectedItem);
                        setCompletionNote('');
                      }}
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[#047857]"
                        aria-hidden="true"
                      />
                      <span>Potwierdź realizację (Do faktury)</span>
                    </Button>
                  )}

                  {(selectedItem.status === 'open' ||
                    selectedItem.status === 'ready_for_invoice') && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setInvoicingTarget(selectedItem);
                        setInvoiceRefInput(selectedItem.invoiceNumberRef || '');
                        setInvoicingNote('');
                      }}
                    >
                      <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Potwierdź fakturowanie (Zamknij)</span>
                    </Button>
                  )}

                  {selectedItem.status !== 'open' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setStatusTarget({ item: selectedItem, nextStatus: 'open' });
                        setStatusNote('');
                      }}
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Przywróć do otwartych</span>
                    </Button>
                  )}

                  {selectedItem.status !== 'cancelled' && (
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => {
                        setStatusTarget({
                          item: selectedItem,
                          nextStatus: 'cancelled',
                        });
                        setStatusNote('');
                      }}
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Anuluj pozycję</span>
                    </Button>
                  )}
                </div>
              )}
            </section>

            {/* Email Confirmation Request Sender & Copy Preview */}
            {emailDraft && (
              <section className="space-y-3 pb-5 border-b border-[var(--color-add-border)]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-[15px] font-semibold text-[var(--color-add-graphite)]">
                      Prośba o potwierdzenie realizacji (e-mail)
                    </h3>
                    <p className="text-[12px] text-[var(--color-add-text-secondary)]">
                      {canEdit && onSendCompletionRequest
                        ? 'Kliknij przycisk poniżej, aby wysłać sformatowaną prośbę bezpośrednio przez podłączone konto Gmail po zatwierdzeniu odbiorcy, lub skopiuj treść.'
                        : 'Gotowy podgląd treści wiadomości do skopiowania do schowka.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {canEdit && onSendCompletionRequest && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onSendCompletionRequest(selectedItem)}
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {selectedItem.status === 'open'
                            ? 'Wyślij prośbę przez Gmail'
                            : 'Wyślij e-mail przez Gmail'}
                        </span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopyText('subject', emailDraft.subject)}
                    >
                      {copiedKey === 'subject' ? (
                        <Check className="w-3.5 h-3.5 text-[#047857]" />
                      ) : (
                        <ClipboardCopy className="w-3.5 h-3.5" />
                      )}
                      <span>Kopiuj temat</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopyText('body', emailDraft.body)}
                    >
                      {copiedKey === 'body' ? (
                        <Check className="w-3.5 h-3.5 text-[#047857]" />
                      ) : (
                        <ClipboardCopy className="w-3.5 h-3.5" />
                      )}
                      <span>Kopiuj treść</span>
                    </Button>
                    <Button
                      variant={canEdit && onSendCompletionRequest ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => handleCopyText('full', emailDraft.fullText)}
                    >
                      {copiedKey === 'full' ? (
                        <Check className="w-3.5 h-3.5 text-[#047857]" />
                      ) : (
                        <ClipboardCopy className="w-3.5 h-3.5" />
                      )}
                      <span>Kopiuj całość</span>
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <label
                      htmlFor="unbilled-email-subject-preview"
                      className="block text-[11px] font-medium text-[var(--color-add-text-secondary)] mb-1"
                    >
                      Temat wiadomości
                    </label>
                    <input
                      id="unbilled-email-subject-preview"
                      type="text"
                      readOnly
                      value={emailDraft.subject}
                      className="w-full h-9 px-3 text-[13px] bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md text-[var(--color-add-graphite)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="unbilled-email-body-preview"
                      className="block text-[11px] font-medium text-[var(--color-add-text-secondary)] mb-1"
                    >
                      Treść wiadomości
                    </label>
                    <textarea
                      id="unbilled-email-body-preview"
                      readOnly
                      rows={9}
                      value={emailDraft.body}
                      className="w-full px-3 py-2 text-[13px] leading-relaxed bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded-md text-[var(--color-add-graphite)]"
                    />
                  </div>
                </div>
              </section>
            )}

            {/* Embedded Change History */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-[15px] font-semibold text-[var(--color-add-graphite)] flex items-center gap-2">
                  <History
                    className="w-4 h-4 text-[var(--color-add-text-secondary)]"
                    aria-hidden="true"
                  />
                  <span>Historia zmian ({selectedItem.changeHistory.length})</span>
                </h3>
              </div>

              {selectedItem.changeHistory.length === 0 ? (
                <p className="text-[13px] text-[var(--color-add-text-secondary)]">
                  Brak zarejestrowanych zdarzeń dla tej pozycji.
                </p>
              ) : (
                <div className="divide-y divide-[var(--color-add-border)] border border-[var(--color-add-border)] rounded-md">
                  {[...selectedItem.changeHistory].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="px-3.5 py-2.5 text-[13px] flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-[var(--color-add-graphite)]">
                            {UNBILLED_HISTORY_ACTION_LABELS[entry.action]}
                          </span>
                          {entry.fromStatus &&
                            entry.toStatus &&
                            entry.fromStatus !== entry.toStatus && (
                              <span className="text-[12px] text-[var(--color-add-text-secondary)]">
                                {UNBILLED_SERVICE_STATUS_LABELS[entry.fromStatus]} →{' '}
                                {UNBILLED_SERVICE_STATUS_LABELS[entry.toStatus]}
                              </span>
                            )}
                        </div>
                        {entry.note && (
                          <p className="text-[12px] text-[var(--color-add-text-secondary)] mt-0.5">
                            {entry.note}
                          </p>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--color-add-text-secondary)] tabular-nums shrink-0 sm:text-right">
                        <p>{entry.actorName}</p>
                        <p>{formatHistoryTimestamp(entry.timestamp)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </DetailDrawer>

      {/* Manual Confirmation: Completion (open -> ready_for_invoice) */}
      <ModalDialog
        open={Boolean(completionTarget)}
        title="Potwierdź realizację usługi"
        subtitle={
          completionTarget
            ? `ZK ${completionTarget.zkNumber} · ${completionTarget.clientName}`
            : undefined
        }
        size="sm"
        onClose={() => !confirmBusy && setCompletionTarget(null)}
        closeDisabled={confirmBusy}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setCompletionTarget(null)}
              disabled={confirmBusy}
            >
              Anuluj
            </Button>
            <Button
              type="submit"
              form="confirm-completion-form"
              variant="primary"
              disabled={confirmBusy}
            >
              {confirmBusy ? 'Zapisywanie...' : 'Potwierdź realizację'}
            </Button>
          </>
        }
      >
        <form
          id="confirm-completion-form"
          onSubmit={handleSubmitCompletion}
          className="space-y-3"
        >
          <p className="text-[13px] text-[var(--color-add-text-secondary)]">
            Pozycja zmieni status z <strong>Otwarte</strong> na{' '}
            <strong>Do faktury</strong>. W historii zmian zostanie zapisana osoba i czas potwierdzenia.
          </p>
          <FormField
            label="Komentarz do realizacji (opcjonalnie)"
            htmlFor="completion-note-input"
          >
            <textarea
              id="completion-note-input"
              rows={2}
              maxLength={300}
              value={completionNote}
              onChange={(e) => setCompletionNote(e.target.value)}
              placeholder="np. Protokół odbioru podpisany, można wystawić FV"
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>
        </form>
      </ModalDialog>

      {/* Manual Confirmation: Invoicing (open/ready_for_invoice -> closed) */}
      <ModalDialog
        open={Boolean(invoicingTarget)}
        title="Potwierdź fakturowanie i zamknij"
        subtitle={
          invoicingTarget
            ? `ZK ${invoicingTarget.zkNumber} · ${invoicingTarget.clientName}`
            : undefined
        }
        size="sm"
        onClose={() => !confirmBusy && setInvoicingTarget(null)}
        closeDisabled={confirmBusy}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setInvoicingTarget(null)}
              disabled={confirmBusy}
            >
              Anuluj
            </Button>
            <Button
              type="submit"
              form="confirm-invoicing-form"
              variant="primary"
              disabled={confirmBusy}
            >
              {confirmBusy ? 'Zapisywanie...' : 'Potwierdź fakturę'}
            </Button>
          </>
        }
      >
        <form
          id="confirm-invoicing-form"
          onSubmit={handleSubmitInvoicing}
          className="space-y-3"
        >
          <p className="text-[13px] text-[var(--color-add-text-secondary)]">
            Pozycja zmieni status na <strong>Zamknięte</strong> i przestanie figurować jako niezafakturowana.
          </p>
          <FormField
            label="Numer faktury w Subiekcie (opcjonalnie)"
            htmlFor="invoice-ref-input"
          >
            <input
              id="invoice-ref-input"
              type="text"
              maxLength={60}
              value={invoiceRefInput}
              onChange={(e) => setInvoiceRefInput(e.target.value)}
              placeholder="np. FV 128/05/2026"
              className="w-full h-9 px-3 text-sm font-mono bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>
          <FormField
            label="Komentarz do zamknięcia (opcjonalnie)"
            htmlFor="invoicing-note-input"
          >
            <textarea
              id="invoicing-note-input"
              rows={2}
              maxLength={300}
              value={invoicingNote}
              onChange={(e) => setInvoicingNote(e.target.value)}
              placeholder="Dodatkowa informacja do historii zmian..."
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>
        </form>
      </ModalDialog>

      {/* Cancel / Reopen Status Confirmation Modal */}
      <ModalDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'cancelled'
            ? 'Anuluj pozycję ZK'
            : 'Przywróć pozycję do otwartych'
        }
        subtitle={
          statusTarget
            ? `ZK ${statusTarget.item.zkNumber} · ${statusTarget.item.clientName}`
            : undefined
        }
        size="sm"
        onClose={() => !confirmBusy && setStatusTarget(null)}
        closeDisabled={confirmBusy}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setStatusTarget(null)}
              disabled={confirmBusy}
            >
              Wróć
            </Button>
            <Button
              type="submit"
              form="unbilled-status-change-form"
              variant={statusTarget?.nextStatus === 'cancelled' ? 'destructive' : 'primary'}
              disabled={confirmBusy}
            >
              {confirmBusy
                ? 'Zapisywanie...'
                : statusTarget?.nextStatus === 'cancelled'
                  ? 'Potwierdź anulowanie'
                  : 'Przywróć do otwartych'}
            </Button>
          </>
        }
      >
        <form
          id="unbilled-status-change-form"
          onSubmit={handleConfirmStatusChange}
          className="space-y-3"
        >
          <p className="text-[13px] text-[var(--color-add-text-secondary)]">
            {statusTarget?.nextStatus === 'cancelled'
              ? 'Anulowana pozycja otrzyma status Anulowane i nie będzie oznaczana jako Po terminie.'
              : 'Pozycja wróci do statusu Otwarte i będzie ponownie kontrolowana względem prognozowanego terminu realizacji.'}
          </p>
          <FormField
            label="Powód zmiany statusu (opcjonalnie)"
            htmlFor="unbilled-status-note"
          >
            <textarea
              id="unbilled-status-note"
              rows={2}
              maxLength={300}
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              placeholder="Wpisz uzasadnienie do historii zmian..."
              className="w-full px-3 py-2 text-sm bg-white border border-[var(--color-add-border-input)] rounded-md text-[var(--color-add-graphite)] focus:outline-none focus:border-[var(--color-add-graphite)]"
            />
          </FormField>
        </form>
      </ModalDialog>

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usuń pozycję niezafakturowanej usługi"
        description={
          deleteTarget
            ? `Czy na pewno chcesz trwale usunąć pozycję ZK ${deleteTarget.zkNumber} dla klienta ${deleteTarget.clientName}?`
            : ''
        }
        confirmLabel="Usuń pozycję"
        variant="danger"
        busy={confirmBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => !confirmBusy && setDeleteTarget(null)}
      />
    </div>
  );
}
