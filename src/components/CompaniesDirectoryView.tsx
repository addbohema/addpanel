import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Database,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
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
  UnbilledService,
} from '../types/admin';
import type { ServiceContract, Warranty } from '../types/contracts';
import { formatHours, getCurrentMonthKey } from '../utils/adminUtils';
import { computeAllCompaniesProfitability } from '../utils/companyMetrics';
import { formatNumberPl, formatPln } from '../utils/fleetUtils';
import {
  CompanyDetail360Drawer,
  getProfitabilityBarClass,
} from './CompanyDetail360Drawer';
import {
  ConfirmDialog,
  EmptyState,
  KpiCard,
  LoadingState,
  PageHeader,
  PageToolbar,
  Pagination,
  SearchInput,
  SortableHeader,
  StatusBadge,
  toggleSortState,
  type SortState,
  type StatusTone,
} from './ui';

interface CompaniesDirectoryViewProps {
  companies: CompanyRecord[];
  salesOffers?: SalesOffer[];
  hikvisionOrders?: HikvisionOrder[];
  serviceInspections?: ServiceInspection[];
  supportLogs?: SupportLog[];
  recurringInvoices?: RecurringInvoice[];
  serviceContracts?: ServiceContract[];
  warranties?: Warranty[];
  unbilledServices?: UnbilledService[];
  canViewFinancials?: boolean;
  canViewOffersPricing?: boolean;
  canViewCompanyKpis?: boolean;
  canAccessSales?: boolean;
  canAccessInvoices?: boolean;
  canAccessInspections?: boolean;
  canAccessSupport?: boolean;
  canAccessHikvision?: boolean;
  canAccessContracts?: boolean;
  canAccessUnbilledServices?: boolean;
  canDeleteRecords?: boolean;
  isAdmin?: boolean;
  currentUserUid?: string;
  loading: boolean;
  externalCreateTrigger: number;
  initialSelectedCompanyId?: string | null;
  onClearInitialSelectedCompany?: () => void;
  onNavigateModule?: (tab: string) => void;
  onCreateCompany: (data: CompanyRecordFormData) => Promise<string>;
  onUpdateCompany: (companyId: string, data: CompanyRecordFormData) => Promise<void>;
  onDeleteCompany: (companyId: string) => Promise<void>;
  onSeedSamples: () => Promise<number>;
  onStartOfferForSite: (company: CompanyRecord, site?: CompanySite) => void;
  onToast: (text: string, tone?: 'info' | 'error') => void;
}

type CompanySortKey = 'companyName' | 'sites' | 'mrrNet' | 'usage';

const FUNCTIONAL_EMAIL_PREFIXES = [
  'biuro',
  'kontakt',
  'serwis',
  'administracja',
  'przetargi',
  'zakupy',
  'faktury',
  'ksiegowosc',
  'sekretariat',
  'recepcja',
  'bok',
  'info',
  'office',
  'support',
  'sales',
  'handlowy',
  'techniczny',
  'ochrona',
  'maintenance',
  'it',
  'admin',
  'zamowienia',
  'oferty',
  'facility',
  'utrzymanie',
];

function looksLikePersonalEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || !trimmed.includes('@')) return false;
  const local = trimmed.split('@')[0];
  if (
    FUNCTIONAL_EMAIL_PREFIXES.some(
      (prefix) =>
        local === prefix ||
        local.startsWith(`${prefix}.`) ||
        local.startsWith(`${prefix}_`) ||
        local.startsWith(`${prefix}-`)
    )
  ) {
    return false;
  }
  return /^[a-z]{2,}\.[a-z]{2,}$/.test(local);
}

function buildEmptySite(): CompanySite {
  return {
    id: `site_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    address: '',
    systemScope: '',
    notes: '',
  };
}

function buildEmptyCompanyForm(): CompanyRecordFormData {
  return {
    companyName: '',
    nip: '',
    companyAddress: '',
    functionalEmail: '',
    contractType: '',
    slaNotes: '',
    sites: [buildEmptySite()],
    active: true,
  };
}

function mapProfitabilityStatusToTone(status: string): StatusTone {
  if (status === 'exceeded') return 'danger';
  if (status === 'warning') return 'warning';
  return 'success';
}

export function CompaniesDirectoryView({
  companies,
  salesOffers = [],
  hikvisionOrders = [],
  serviceInspections = [],
  supportLogs = [],
  recurringInvoices = [],
  serviceContracts = [],
  warranties = [],
  unbilledServices = [],
  canViewFinancials = false,
  canViewOffersPricing,
  canViewCompanyKpis,
  canAccessSales = false,
  canAccessInvoices = false,
  canAccessInspections = false,
  canAccessSupport = false,
  canAccessHikvision = false,
  canAccessContracts = false,
  canAccessUnbilledServices = false,
  canDeleteRecords = true,
  isAdmin = false,
  currentUserUid = '',
  loading,
  externalCreateTrigger,
  initialSelectedCompanyId,
  onClearInitialSelectedCompany,
  onNavigateModule,
  onCreateCompany,
  onUpdateCompany,
  onDeleteCompany,
  onSeedSamples,
  onStartOfferForSite,
  onToast,
}: CompaniesDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState<CompanySortKey> | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CompanyRecordFormData>(() => buildEmptyCompanyForm());
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CompanyRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  const showCompanyKpis = canViewFinancials && (canViewCompanyKpis ?? canViewFinancials);
  const showSupportPackageInfo = canViewFinancials || canAccessInvoices;
  const canDeleteCompany = (company: CompanyRecord) =>
    canDeleteRecords && (isAdmin || (Boolean(currentUserUid) && company.ownerId === currentUserUid));

  const monthKey = getCurrentMonthKey();

  const isFormDirty = modalOpen && JSON.stringify(form) !== initialFormSnapshot;

  const openNewModal = () => {
    const empty = buildEmptyCompanyForm();
    setEditingId(null);
    setForm(empty);
    setInitialFormSnapshot(JSON.stringify(empty));
    setModalOpen(true);
  };

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openNewModal();
    }
  }, [externalCreateTrigger]);

  useEffect(() => {
    if (initialSelectedCompanyId) {
      const exists = companies.some((c) => c.id === initialSelectedCompanyId);
      if (exists) {
        setSelectedCompanyId(initialSelectedCompanyId);
        onClearInitialSelectedCompany?.();
      }
    }
  }, [initialSelectedCompanyId, companies, onClearInitialSelectedCompany]);

  const requestCloseModal = () => {
    if (saving) return;
    if (isFormDirty) {
      setDiscardDialogOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  useEffect(() => {
    if (!modalOpen || discardDialogOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestCloseModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen, discardDialogOpen, isFormDirty, saving]);

  const openEditModal = (company: CompanyRecord) => {
    const nextForm: CompanyRecordFormData = {
      companyName: company.companyName,
      nip: company.nip,
      companyAddress: company.companyAddress,
      functionalEmail: company.functionalEmail,
      contractType: company.contractType,
      slaNotes: company.slaNotes,
      sites:
        company.sites && company.sites.length > 0
          ? company.sites.map((s) => ({ ...s }))
          : [buildEmptySite()],
      active: company.active !== false,
    };
    setEditingId(company.id);
    setForm(nextForm);
    setInitialFormSnapshot(JSON.stringify(nextForm));
    setModalOpen(true);
  };

  const profitability = useMemo(
    () =>
      computeAllCompaniesProfitability(companies, recurringInvoices, supportLogs, monthKey),
    [companies, recurringInvoices, supportLogs, monthKey]
  );

  const selectedCompany = useMemo(
    () => (selectedCompanyId ? companies.find((c) => c.id === selectedCompanyId) || null : null),
    [selectedCompanyId, companies]
  );

  const totalSitesCount = useMemo(
    () => companies.reduce((sum, c) => sum + (c.sites?.length || 0), 0),
    [companies]
  );

  const totalMrrNet = useMemo(() => {
    let sum = 0;
    profitability.byCompanyId.forEach((m) => {
      sum += m.mrrNet;
    });
    return sum;
  }, [profitability]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter((c) => {
      if (
        c.companyName.toLowerCase().includes(q) ||
        c.nip.toLowerCase().includes(q) ||
        c.companyAddress.toLowerCase().includes(q) ||
        c.contractType.toLowerCase().includes(q)
      ) {
        return true;
      }
      return (c.sites || []).some(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.address.toLowerCase().includes(q) ||
          s.systemScope.toLowerCase().includes(q)
      );
    });
  }, [companies, search]);

  const sortedCompanies = useMemo(() => {
    if (!sort) return filteredCompanies;
    const copy = [...filteredCompanies];
    const dir = sort.direction === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      if (sort.key === 'companyName') {
        return a.companyName.localeCompare(b.companyName, 'pl') * dir;
      }
      if (sort.key === 'sites') {
        return ((a.sites?.length || 0) - (b.sites?.length || 0)) * dir;
      }
      const ma = profitability.byCompanyId.get(a.id);
      const mb = profitability.byCompanyId.get(b.id);
      if (sort.key === 'mrrNet') {
        return ((ma?.mrrNet || 0) - (mb?.mrrNet || 0)) * dir;
      }
      const ua = ma?.usagePercent ?? -1;
      const ub = mb?.usagePercent ?? -1;
      return (ua - ub) * dir;
    });
    return copy;
  }, [filteredCompanies, sort, profitability]);

  useEffect(() => {
    setPage(1);
  }, [search, sort]);

  const paginatedCompanies = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedCompanies.slice(start, start + pageSize);
  }, [sortedCompanies, page, pageSize]);

  const handleSort = (key: CompanySortKey) => {
    setSort((prev) =>
      toggleSortState(prev, key, key === 'mrrNet' || key === 'sites' || key === 'usage' ? 'desc' : 'asc')
    );
  };

  const handleUpdateSite = (siteId: string, patch: Partial<CompanySite>) => {
    setForm((prev) => ({
      ...prev,
      sites: prev.sites.map((s) => (s.id === siteId ? { ...s, ...patch } : s)),
    }));
  };

  const handleAddSiteRow = () => {
    setForm((prev) => ({
      ...prev,
      sites: [...prev.sites, buildEmptySite()].slice(0, 50),
    }));
  };

  const handleRemoveSiteRow = (siteId: string) => {
    setForm((prev) => ({
      ...prev,
      sites: prev.sites.filter((s) => s.id !== siteId),
    }));
  };

  const handleSave = async () => {
    if (!form.companyName.trim()) {
      onToast('Podaj nazwę firmy lub instytucji.', 'error');
      return;
    }
    if (looksLikePersonalEmail(form.functionalEmail)) {
      onToast(
        'Ze względów RODO kartoteka B2B nie przyjmuje imiennych adresów e-mail. Podaj ogólny adres funkcyjny (np. biuro@, serwis@) lub pozostaw pole puste.',
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await onUpdateCompany(editingId, form);
        onToast(`Zaktualizowano kartotekę: ${form.companyName.trim()}.`);
      } else {
        await onCreateCompany(form);
        onToast(`Dodano firmę do kartoteki B2B: ${form.companyName.trim()}.`);
      }
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Błąd zapisu kartoteki.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteCompany(deleteTarget.id);
      if (selectedCompanyId === deleteTarget.id) {
        setSelectedCompanyId(null);
      }
      onToast(`Usunięto firmę ${deleteTarget.companyName} z kartoteki.`);
      setDeleteTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się usunąć firmy.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const added = await onSeedSamples();
      onToast(
        added > 0
          ? `Dodano ${added} przykładowych firm i obiektów B2B.`
          : 'Przykładowe firmy znajdują się już w kartotece.'
      );
    } catch {
      onToast('Nie udało się dodać przykładowych wpisów.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const emailWarning = looksLikePersonalEmail(form.functionalEmail);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Firmy i Obiekty (B2B)"
        description={
          showCompanyKpis
            ? 'Wspólna baza kontrahentów B2B, obiektów technicznych, ryczałtów MRR oraz rentowności umów serwisowych. Kliknij firmę, aby otworzyć Kartę klienta 360°.'
            : 'Wspólna baza kontrahentów B2B, obiektów technicznych oraz przypisanych zakresów systemów. Kliknij firmę, aby otworzyć Kartę klienta 360°.'
        }
      />

      {/* KPI Strip */}
      <section
        aria-label="Wskaźniki kartoteki B2B"
        className={`grid grid-cols-1 sm:grid-cols-2 ${showCompanyKpis ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-4`}
      >
        <KpiCard
          label="Firmy B2B"
          value={loading ? '—' : formatNumberPl(companies.length)}
          helper={`Obiektów technicznych: ${formatNumberPl(totalSitesCount)}`}
        />
        {showCompanyKpis && (
          <KpiCard
            label="Łączny ryczałt (MRR)"
            value={loading ? '—' : formatPln(totalMrrNet)}
            helper="Netto / miesiąc z aktywnych umów"
            compactValue
          />
        )}
        {showSupportPackageInfo ? (
          <KpiCard
            label={`Przekroczony pakiet (${monthKey})`}
            value={loading ? '—' : formatNumberPl(profitability.exceededCompanies.length)}
            helper={`Blisko limitu: ${formatNumberPl(profitability.warningCompanies.length)}`}
            tone={profitability.exceededCompanies.length > 0 ? 'danger' : 'success'}
          />
        ) : (
          <KpiCard
            label="Aktywne obiekty B2B"
            value={loading ? '—' : formatNumberPl(totalSitesCount)}
            helper={`Aktywne firmy: ${formatNumberPl(companies.filter((c) => c.active !== false).length)}`}
          />
        )}
        <KpiCard
          label="Zgodność z RODO"
          value="Wyłącznie B2B"
          helper="Brak danych osobowych w kartotece"
          tone="success"
          compactValue
          badge={{ label: 'RODO OK', tone: 'success' }}
        />
      </section>

      {/* Search & Directory Table */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <PageToolbar
          left={
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Szukaj po nazwie firmy, NIP, obiekcie lub systemie..."
              ariaLabel="Szukaj firm i obiektów B2B"
              className="flex-1 min-w-[220px] max-w-md"
            />
          }
          right={
            <span className="text-xs font-mono tabular-nums text-[#4B5563]">
              Wyników: {formatNumberPl(sortedCompanies.length)}
            </span>
          }
        />

        {loading ? (
          <div className="p-4">
            <LoadingState variant="table" rows={5} />
          </div>
        ) : sortedCompanies.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={
              companies.length === 0
                ? 'Kartoteka „Firmy i Obiekty” jest jeszcze pusta'
                : 'Brak firm spełniających kryteria wyszukiwania'
            }
            description="Dodaj firmy i przypisane im obiekty, aby powiązać je z ofertami, przeglądami, fakturami cyklicznymi i ewidencją wsparcia."
            actions={
              <>
                {search.trim() ? (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    Wyczyść wyszukiwanie
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openNewModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Dodaj pierwszą firmę
                  </button>
                )}
                {companies.length === 0 && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={handleSeed}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    <Database className="w-3.5 h-3.5" />
                    {seeding ? 'Ładowanie...' : 'Załaduj przykładowe firmy B2B'}
                  </button>
                )}
              </>
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[840px] text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                    <SortableHeader
                      label="Firma / NIP"
                      sortKey="companyName"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <SortableHeader
                      label="Obiekty"
                      sortKey="sites"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    {showCompanyKpis && (
                      <SortableHeader
                        label="Ryczałt (MRR)"
                        sortKey="mrrNet"
                        sort={sort}
                        onSort={handleSort}
                        align="right"
                        className="py-3 px-4 whitespace-nowrap text-right"
                      />
                    )}
                    {showSupportPackageInfo ? (
                      <SortableHeader
                        label={`Pakiet wsparcia (${monthKey})`}
                        sortKey="usage"
                        sort={sort}
                        onSort={handleSort}
                        className="py-3 px-4 whitespace-nowrap"
                      />
                    ) : (
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">
                        Siedziba / uwagi SLA
                      </th>
                    )}
                    <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF1]">
                  {paginatedCompanies.map((company) => {
                    const m = profitability.byCompanyId.get(company.id);
                    const barWidth =
                      m && m.usagePercent !== null ? Math.min(100, Math.max(0, m.usagePercent)) : 0;

                    return (
                      <tr
                        key={company.id}
                        onClick={() => setSelectedCompanyId(company.id)}
                        className="hover:bg-[#F9FAFB] transition-colors cursor-pointer group"
                      >
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-start gap-2.5">
                            <Building2 className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-[#1D1E20] group-hover:text-[#E22322] transition-colors">
                                {company.companyName}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#4B5563] mt-0.5">
                                {company.nip && (
                                  <span className="font-mono tabular-nums whitespace-nowrap">
                                    NIP: {company.nip}
                                  </span>
                                )}
                                {company.contractType && (
                                  <>
                                    {company.nip && <span aria-hidden="true">·</span>}
                                    <span>{company.contractType}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <p className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                            {company.sites?.length || 0}{' '}
                            <span className="font-sans font-normal text-[#4B5563]">
                              {(company.sites?.length || 0) === 1 ? 'obiekt' : 'obiektów'}
                            </span>
                          </p>
                          {company.sites?.[0]?.name && (
                            <p className="text-[11px] text-[#4B5563] mt-0.5 truncate max-w-[220px]">
                              {company.sites[0].name}
                            </p>
                          )}
                        </td>

                        {showCompanyKpis && (
                          <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                            <p className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                              {m && m.mrrNet > 0 ? formatPln(m.mrrNet) : '—'}
                            </p>
                            {m && m.realHourlyRatePln !== null && (
                              <p className="text-[11px] font-mono tabular-nums text-[#4B5563] mt-0.5">
                                {formatPln(m.realHourlyRatePln)}/h
                              </p>
                            )}
                          </td>
                        )}

                        {showSupportPackageInfo ? (
                          <td className="py-3.5 px-4 align-top min-w-[230px]">
                            {m && m.monthlyHoursLimit > 0 ? (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono tabular-nums text-[#1D1E20] font-medium whitespace-nowrap">
                                    {formatHours(m.workedHoursThisMonth)} /{' '}
                                    {formatHours(m.monthlyHoursLimit)}
                                  </span>
                                  <StatusBadge
                                    label={m.statusLabel}
                                    tone={mapProfitabilityStatusToTone(m.status)}
                                    icon={
                                      m.status === 'exceeded' ? (
                                        <AlertTriangle className="w-3 h-3" />
                                      ) : undefined
                                    }
                                  />
                                </div>
                                <div className="w-full h-1.5 bg-[#F0F1F3] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${getProfitabilityBarClass(m.status)}`}
                                    style={{ width: `${barWidth}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#4B5563]">
                                {m && m.workedHoursThisMonth > 0
                                  ? `${formatHours(m.workedHoursThisMonth)} (brak limitu)`
                                  : 'Brak pakietu'}
                              </span>
                            )}
                          </td>
                        ) : (
                          <td className="py-3.5 px-4 align-top min-w-[220px] max-w-[300px]">
                            <p className="text-xs text-[#1D1E20] truncate">
                              {company.companyAddress || '—'}
                            </p>
                            {company.slaNotes && (
                              <p className="text-[11px] text-[#4B5563] mt-0.5 truncate">
                                {company.slaNotes}
                              </p>
                            )}
                          </td>
                        )}

                        <td
                          className="py-3.5 px-4 align-top text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedCompanyId(company.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                            >
                              Karta 360°
                              <ChevronRight className="w-3.5 h-3.5 text-[#4B5563]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(company)}
                              className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] rounded-md hover:bg-[#F3F4F6] cursor-pointer"
                              aria-label={`Edytuj firmę ${company.companyName}`}
                              title="Edytuj firmę"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteCompany(company) && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(company)}
                                className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] rounded-md hover:bg-[#FEF2F2] cursor-pointer"
                                aria-label={`Usuń firmę ${company.companyName}`}
                                title="Usuń firmę z kartoteki"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#ECEEF1]">
              {paginatedCompanies.map((company) => {
                const m = profitability.byCompanyId.get(company.id);
                const barWidth =
                  m && m.usagePercent !== null ? Math.min(100, Math.max(0, m.usagePercent)) : 0;

                return (
                  <div
                    key={company.id}
                    onClick={() => setSelectedCompanyId(company.id)}
                    className="p-4 space-y-3 hover:bg-[#F9FAFB] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1D1E20]">
                          {company.companyName}
                        </p>
                        <p className="text-[11px] text-[#4B5563] mt-0.5">
                          {company.nip ? `NIP: ${company.nip}` : 'Brak NIP'}
                          {company.contractType ? ` · ${company.contractType}` : ''}
                        </p>
                      </div>
                      {showCompanyKpis && (
                        <span className="font-mono tabular-nums text-xs font-semibold text-[#1D1E20] whitespace-nowrap shrink-0">
                          {m && m.mrrNet > 0 ? formatPln(m.mrrNet) : '—'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#4B5563] font-mono tabular-nums">
                        Obiekty: <strong className="text-[#1D1E20]">{company.sites?.length || 0}</strong>
                        {company.sites?.[0]?.name ? ` (${company.sites[0].name})` : ''}
                      </span>
                      {showSupportPackageInfo && m && m.monthlyHoursLimit > 0 && (
                        <StatusBadge
                          label={m.statusLabel}
                          tone={mapProfitabilityStatusToTone(m.status)}
                        />
                      )}
                    </div>

                    {showSupportPackageInfo && m && m.monthlyHoursLimit > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-[#4B5563] font-mono tabular-nums">
                          <span>Pakiet ({monthKey})</span>
                          <span>
                            {formatHours(m.workedHoursThisMonth)} / {formatHours(m.monthlyHoursLimit)}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-[#F0F1F3] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${getProfitabilityBarClass(m.status)}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      </div>
                    )}

                    <div
                      className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#F0F1F3]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCompanyId(company.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                      >
                        Karta 360°
                        <ChevronRight className="w-3.5 h-3.5 text-[#4B5563]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(company)}
                        className="p-2 text-[#4B5563] hover:text-[#1D1E20] rounded-md border border-[#E4E5E7] cursor-pointer"
                        aria-label={`Edytuj firmę ${company.companyName}`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {canDeleteCompany(company) && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(company)}
                          className="p-2 text-[#6B7280] hover:text-[#B91C1C] rounded-md border border-[#E4E5E7] cursor-pointer"
                          aria-label={`Usuń firmę ${company.companyName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Pagination
              totalItems={sortedCompanies.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="firm"
            />
          </>
        )}
      </section>

      {/* Client 360° Slide-Over Drawer */}
      <CompanyDetail360Drawer
        company={selectedCompany}
        onClose={() => setSelectedCompanyId(null)}
        salesOffers={salesOffers}
        hikvisionOrders={hikvisionOrders}
        serviceInspections={serviceInspections}
        supportLogs={supportLogs}
        recurringInvoices={recurringInvoices}
        serviceContracts={serviceContracts}
        warranties={warranties}
        unbilledServices={unbilledServices}
        canViewFinancials={canViewFinancials}
        canViewOffersPricing={canViewOffersPricing}
        canViewContractsFinance={canViewFinancials}
        canViewCompanyKpis={canViewCompanyKpis}
        canAccessSales={canAccessSales}
        canAccessInvoices={canAccessInvoices}
        canAccessInspections={canAccessInspections}
        canAccessSupport={canAccessSupport}
        canAccessHikvision={canAccessHikvision}
        canAccessContracts={canAccessContracts}
        canAccessUnbilledServices={canAccessUnbilledServices}
        onUpdateCompany={onUpdateCompany}
        onEditCompany={(c) => openEditModal(c)}
        onStartOfferForSite={canAccessSales ? onStartOfferForSite : undefined}
        onNavigateModule={onNavigateModule}
        onToast={onToast}
      />

      {/* Delete Company ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usunąć firmę z kartoteki B2B?"
        description={
          deleteTarget
            ? `Czy na pewno chcesz trwale usunąć kartotekę „${deleteTarget.companyName}”? Historia powiązanych ofert, faktur i przeglądów pozostanie w swoich modułach, ale utraci przypisanie do tej kartoteki.`
            : ''
        }
        confirmLabel="Usuń firmę"
        variant="danger"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />

      {/* Unsaved Changes ConfirmDialog */}
      <ConfirmDialog
        open={discardDialogOpen}
        title="Odrzucić niezapisane zmiany?"
        description="Wprowadzone dane w formularzu firmy B2B nie zostały zapisane. Czy na pewno chcesz zamknąć okno?"
        confirmLabel="Odrzuć zmiany"
        cancelLabel="Wróć do edycji"
        variant="danger"
        onConfirm={() => {
          setDiscardDialogOpen(false);
          setModalOpen(false);
        }}
        onCancel={() => setDiscardDialogOpen(false)}
      />

      {/* Create / Edit B2B Company & Sites Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 overflow-y-auto flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={requestCloseModal}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E4E5E7]">
              <div>
                <h3 className="font-display text-base font-bold text-[#1D1E20]">
                  {editingId
                    ? 'Edytuj firmę i obiekty w kartotece B2B'
                    : 'Nowa firma i obiekty w kartotece B2B'}
                </h3>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Wpisuj wyłącznie dane podmiotu prawnego/instytucji oraz obiektów technicznych (bez
                  danych osobowych).
                </p>
              </div>
              <button
                type="button"
                onClick={requestCloseModal}
                aria-label="Zamknij okno"
                className="p-1 text-[#4B5563] hover:text-[#1D1E20] rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Nazwa firmy / spółki / instytucji *
                </label>
                <input
                  type="text"
                  value={form.companyName}
                  onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))}
                  placeholder="np. Nazwa Sp. z o.o. / Szkoła Podstawowa nr 3"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">NIP</label>
                <input
                  type="text"
                  value={form.nip}
                  onChange={(e) => setForm((p) => ({ ...p, nip: e.target.value }))}
                  placeholder="np. 525-00-14-920"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Adres siedziby firmy
                </label>
                <input
                  type="text"
                  value={form.companyAddress}
                  onChange={(e) => setForm((p) => ({ ...p, companyAddress: e.target.value }))}
                  placeholder="ul. ..., kod pocztowy, miasto"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Ogólny e-mail funkcyjny (nie osobowy)
                </label>
                <input
                  type="email"
                  value={form.functionalEmail}
                  onChange={(e) => setForm((p) => ({ ...p, functionalEmail: e.target.value }))}
                  placeholder="np. biuro@firma.pl, serwis@firma.pl"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
                {emailWarning && (
                  <p className="mt-1 text-[11px] text-[#B45309] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Ten adres wygląda na imienny. Dla zgodności z RODO preferuj ogólny adres
                    funkcyjny (np. biuro@, przetargi@).
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Typ współpracy / umowy
                </label>
                <input
                  type="text"
                  value={form.contractType}
                  onChange={(e) => setForm((p) => ({ ...p, contractType: e.target.value }))}
                  placeholder="np. Umowa serwisowa SLA / Realizacja CCTV"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Uwagi techniczne / SLA (bez danych osobowych)
                </label>
                <input
                  type="text"
                  value={form.slaNotes}
                  onChange={(e) => setForm((p) => ({ ...p, slaNotes: e.target.value }))}
                  placeholder="np. Przeglądy co 6 miesięcy, wejście z przepustką"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#1D1E20]"
                />
              </div>
            </div>

            {/* Technical Sites Builder */}
            <div className="pt-3 border-t border-[#E4E5E7] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#1D1E20]">
                    Obiekty techniczne (lokalizacje instalacji)
                  </h4>
                  <p className="text-[11px] text-[#4B5563]">
                    Jedna firma może mieć wiele obiektów (np. magazyn, oddział, budynek główny).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSiteRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Dodaj obiekt
                </button>
              </div>

              <div className="space-y-3">
                {form.sites.map((site, index) => (
                  <div
                    key={site.id}
                    className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-md p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#4B5563] inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-3 h-3 text-[#047857]" aria-hidden="true" />
                        Obiekt #{index + 1}
                      </span>
                      {form.sites.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSiteRow(site.id)}
                          className="text-[11px] text-[#4B5563] hover:text-[#B91C1C] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Usuń
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={site.name}
                        onChange={(e) => handleUpdateSite(site.id, { name: e.target.value })}
                        placeholder="Nazwa obiektu (np. Hala magazynowa A)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#1D1E20]"
                      />
                      <input
                        type="text"
                        value={site.address}
                        onChange={(e) => handleUpdateSite(site.id, { address: e.target.value })}
                        placeholder="Adres obiektu"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#1D1E20]"
                      />
                      <input
                        type="text"
                        value={site.systemScope}
                        onChange={(e) => handleUpdateSite(site.id, { systemScope: e.target.value })}
                        placeholder="Systemy (np. CCTV Hikvision / KD / SSWiN)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#1D1E20]"
                      />
                      <input
                        type="text"
                        value={site.notes}
                        onChange={(e) => handleUpdateSite(site.id, { notes: e.target.value })}
                        placeholder="Uwagi obiektowe (np. szafa RACK, dostęp)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#1D1E20]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--color-add-border)]">
              <button
                type="button"
                onClick={requestCloseModal}
                className="px-3.5 py-2 text-xs font-medium add-btn-secondary rounded-md cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-4 py-2 text-xs font-semibold add-btn-primary disabled:opacity-60 rounded-md cursor-pointer"
              >
                {saving ? 'Zapisywanie...' : 'Zapisz w kartotece'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
