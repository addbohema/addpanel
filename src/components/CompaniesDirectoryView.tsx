import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronRight,
  Database,
  Edit3,
  Plus,
  Search,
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
} from '../types/admin';
import { formatHours, getCurrentMonthKey } from '../utils/adminUtils';
import { computeAllCompaniesProfitability } from '../utils/companyMetrics';
import { formatPln } from '../utils/fleetUtils';
import {
  CompanyDetail360Drawer,
  getProfitabilityBadgeClass,
  getProfitabilityBarClass,
} from './CompanyDetail360Drawer';

interface CompaniesDirectoryViewProps {
  companies: CompanyRecord[];
  salesOffers?: SalesOffer[];
  hikvisionOrders?: HikvisionOrder[];
  serviceInspections?: ServiceInspection[];
  supportLogs?: SupportLog[];
  recurringInvoices?: RecurringInvoice[];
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

export function CompaniesDirectoryView({
  companies,
  salesOffers = [],
  hikvisionOrders = [],
  serviceInspections = [],
  supportLogs = [],
  recurringInvoices = [],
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
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<CompanyRecordFormData>(() => buildEmptyCompanyForm());
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const monthKey = getCurrentMonthKey();

  const openNewModal = () => {
    setEditingId(null);
    setForm(buildEmptyCompanyForm());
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

  const openEditModal = (company: CompanyRecord) => {
    setEditingId(company.id);
    setForm({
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
    });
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
      {/* Header — no duplicate red button (topbar owns "+ Dodaj firmę B2B") */}
      <section>
        <h1 className="font-display text-2xl font-bold text-[#1D1E20] tracking-tight">
          Firmy i Obiekty (B2B)
        </h1>
        <p className="text-sm text-[#525866] mt-1">
          Wspólna baza kontrahentów B2B, obiektów technicznych, ryczałtów MRR oraz rentowności umów
          serwisowych. Kliknij firmę, aby otworzyć Kartę klienta 360°.
        </p>
      </section>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E4E5E7] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E4E5E7]">
        <div className="p-4">
          <p className="text-xs font-medium text-[#525866]">Firmy B2B</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20] mt-1">
            {loading ? '—' : companies.length}
          </p>
          <p className="text-[11px] text-[#525866] mt-0.5 font-mono tabular-nums">
            Obiektów: {totalSitesCount}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#525866]">Łączny ryczałt (MRR)</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20] mt-1 whitespace-nowrap">
            {loading ? '—' : formatPln(totalMrrNet)}
          </p>
          <p className="text-[11px] text-[#525866] mt-0.5">Netto / miesiąc z umów</p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#525866]">Przekroczony pakiet ({monthKey})</p>
          <p
            className={`font-display text-2xl font-bold font-mono tabular-nums mt-1 ${
              profitability.exceededCompanies.length > 0 ? 'text-[#E22322]' : 'text-emerald-700'
            }`}
          >
            {loading ? '—' : profitability.exceededCompanies.length}
          </p>
          <p className="text-[11px] text-[#525866] mt-0.5">
            Blisko limitu: {profitability.warningCompanies.length}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[#525866]">Zgodność z RODO</p>
          <p className="font-display text-xl font-bold text-emerald-700 mt-1.5 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Wyłącznie B2B
          </p>
          <p className="text-[11px] text-[#525866] mt-0.5">Bez danych osobowych</p>
        </div>
      </section>

      {/* Search & Directory Table */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Szukaj po nazwie firmy, NIP, obiekcie lub systemie..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
            />
          </div>
          <span className="text-xs font-mono tabular-nums text-[#525866]">
            Wyników: {filteredCompanies.length}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 bg-[#FAFAFB] rounded animate-pulse" />
            ))}
          </div>
        ) : filteredCompanies.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#1D1E20]">
              {companies.length === 0
                ? 'Kartoteka „Firmy i Obiekty” jest jeszcze pusta.'
                : 'Brak firm spełniających kryteria wyszukiwania.'}
            </p>
            <p className="text-xs text-[#525866] max-w-md mx-auto">
              Dodaj firmy i przypisane im obiekty, aby powiązać je z ofertami, przeglądami,
              fakturami cyklicznymi i ewidencją wsparcia.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={openNewModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Dodaj pierwszą firmę
              </button>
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
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E4E5E7] bg-[#FAFAFB] text-[#525866]">
                  <th className="py-3 px-4 font-medium">Firma / NIP</th>
                  <th className="py-3 px-4 font-medium">Obiekty</th>
                  <th className="py-3 px-4 font-medium text-right">Ryczałt (MRR)</th>
                  <th className="py-3 px-4 font-medium">Pakiet wsparcia ({monthKey})</th>
                  <th className="py-3 px-4 font-medium text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7]">
                {filteredCompanies.map((company) => {
                  const m = profitability.byCompanyId.get(company.id);
                  const barWidth =
                    m && m.usagePercent !== null ? Math.min(100, Math.max(0, m.usagePercent)) : 0;

                  return (
                    <tr
                      key={company.id}
                      onClick={() => setSelectedCompanyId(company.id)}
                      className="hover:bg-[#FAFAFB] transition-colors cursor-pointer group"
                    >
                      <td className="py-3.5 px-4 align-top">
                        <div className="flex items-start gap-2.5">
                          <Building2 className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-[#1D1E20] group-hover:text-[#E22322] transition-colors">
                              {company.companyName}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#525866] mt-0.5">
                              {company.nip && (
                                <span className="font-mono tabular-nums whitespace-nowrap">
                                  NIP: {company.nip}
                                </span>
                              )}
                              {company.contractType && (
                                <>
                                  <span>·</span>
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
                          <span className="font-sans font-normal text-[#525866]">
                            {(company.sites?.length || 0) === 1 ? 'obiekt' : 'obiektów'}
                          </span>
                        </p>
                        {company.sites?.[0]?.name && (
                          <p className="text-[11px] text-[#525866] mt-0.5 truncate max-w-[220px]">
                            {company.sites[0].name}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <p className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                          {m && m.mrrNet > 0 ? formatPln(m.mrrNet) : '—'}
                        </p>
                        {m && m.realHourlyRatePln !== null && (
                          <p className="text-[11px] font-mono tabular-nums text-[#525866] mt-0.5">
                            {formatPln(m.realHourlyRatePln)}/h
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top min-w-[230px]">
                        {m && m.monthlyHoursLimit > 0 ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono tabular-nums text-[#1D1E20] font-medium whitespace-nowrap">
                                {formatHours(m.workedHoursThisMonth)} /{' '}
                                {formatHours(m.monthlyHoursLimit)}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded whitespace-nowrap ${getProfitabilityBadgeClass(m.status)}`}
                              >
                                {m.status === 'exceeded' && <AlertTriangle className="w-2.5 h-2.5" />}
                                {m.statusLabel}
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-[#F0F1F3] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${getProfitabilityBarClass(m.status)}`}
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#6B7280]">
                            {m && m.workedHoursThisMonth > 0
                              ? `${formatHours(m.workedHoursThisMonth)} (brak limitu)`
                              : 'Brak pakietu'}
                          </span>
                        )}
                      </td>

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
                            <ChevronRight className="w-3.5 h-3.5 text-[#525866]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(company)}
                            className="p-1.5 text-[#525866] hover:text-[#1D1E20] rounded cursor-pointer"
                            aria-label="Edytuj firmę"
                            title="Edytuj firmę"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === company.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteCompany(company.id);
                                  setConfirmDeleteId(null);
                                  if (selectedCompanyId === company.id) {
                                    setSelectedCompanyId(null);
                                  }
                                  onToast(`Usunięto firmę ${company.companyName} z kartoteki.`);
                                }}
                                className="px-2 py-1 text-xs font-semibold text-white bg-[#E22322] rounded cursor-pointer"
                              >
                                Usuń
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-1 text-xs text-[#525866] cursor-pointer"
                              >
                                Anuluj
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(company.id)}
                              className="p-1.5 text-[#9CA3AF] hover:text-[#E22322] rounded cursor-pointer"
                              aria-label="Usuń firmę"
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
        onUpdateCompany={onUpdateCompany}
        onEditCompany={(c) => openEditModal(c)}
        onStartOfferForSite={onStartOfferForSite}
        onNavigateModule={onNavigateModule}
        onToast={onToast}
      />

      {/* Create / Edit B2B Company & Sites Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 overflow-y-auto flex items-center justify-center p-4">
          <div className="bg-white border border-[#E4E5E7] rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E4E5E7]">
              <div>
                <h3 className="font-display text-base font-bold text-[#1D1E20]">
                  {editingId
                    ? 'Edytuj firmę i obiekty w kartotece B2B'
                    : 'Nowa firma i obiekty w kartotece B2B'}
                </h3>
                <p className="text-xs text-[#525866] mt-0.5">
                  Wpisuj wyłącznie dane podmiotu prawnego/instytucji oraz obiektów technicznych (bez
                  danych osobowych).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#525866] hover:text-[#1D1E20] cursor-pointer"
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
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">NIP</label>
                <input
                  type="text"
                  value={form.nip}
                  onChange={(e) => setForm((p) => ({ ...p, nip: e.target.value }))}
                  placeholder="np. 525-00-14-920"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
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
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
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
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
                {emailWarning && (
                  <p className="mt-1 text-[11px] text-amber-700 flex items-center gap-1">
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
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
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
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>
            </div>

            {/* Technical Sites Builder */}
            <div className="pt-3 border-t border-[#E4E5E7] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-[#1D1E20]">
                    Obiekty techniczne (lokalizacje instalacji)
                  </h4>
                  <p className="text-[11px] text-[#525866]">
                    Jedna firma może mieć wiele obiektów (np. magazyn, oddział, budynek główny).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSiteRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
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
                      <span className="text-[11px] font-semibold text-[#4B5563]">
                        Obiekt #{index + 1}
                      </span>
                      {form.sites.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSiteRow(site.id)}
                          className="text-[11px] text-[#525866] hover:text-[#E22322] inline-flex items-center gap-1 cursor-pointer"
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
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                      />
                      <input
                        type="text"
                        value={site.address}
                        onChange={(e) => handleUpdateSite(site.id, { address: e.target.value })}
                        placeholder="Adres obiektu"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                      />
                      <input
                        type="text"
                        value={site.systemScope}
                        onChange={(e) => handleUpdateSite(site.id, { systemScope: e.target.value })}
                        placeholder="Systemy (np. CCTV Hikvision / KD / SSWiN)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                      />
                      <input
                        type="text"
                        value={site.notes}
                        onChange={(e) => handleUpdateSite(site.id, { notes: e.target.value })}
                        placeholder="Uwagi obiektowe (np. szafa RACK, dostęp)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E5E7]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] disabled:opacity-60 rounded-md cursor-pointer"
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
