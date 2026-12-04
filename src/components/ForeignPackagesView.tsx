import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Edit3,
  Globe,
  Package,
  Plus,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompanyRecord,
  ForeignPackage,
  ForeignPackageFormData,
  ForeignPackageStatus,
  PackageDirection,
  PackagePackagingType,
} from '../types/admin';
import {
  exportForeignPackagesCsv,
  formatWeightKg,
  getForeignPackageStatusLabel,
  getPackageDirectionLabel,
  getPackagingTypeLabel,
  getTodayIso,
  roundWeightKg,
} from '../utils/adminUtils';
import { formatNumberPl, formatPlDate } from '../utils/fleetUtils';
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

export type PackageTabFilter = 'all' | 'export' | 'import' | 'archived';

type WeightCalcMode = 'gross_and_packaging' | 'gross_and_product' | 'product_and_packaging';
type PackageSortKey = 'shipmentDate' | 'grossWeightKg' | 'netProductWeightKg' | 'packagingWeightKg';

interface ForeignPackagesViewProps {
  packages: ForeignPackage[];
  companies?: CompanyRecord[];
  loading: boolean;
  defaultEmployeeName: string;
  externalFilter?: PackageTabFilter;
  onFilterChange?: (filter: PackageTabFilter) => void;
  onCreatePackage: (data: ForeignPackageFormData) => Promise<string>;
  onUpdatePackage: (id: string, data: ForeignPackageFormData) => Promise<void>;
  onUpdateStatus: (id: string, nextStatus: ForeignPackageStatus) => Promise<void>;
  onDeletePackage: (id: string) => Promise<void>;
  onSeedSamples: () => Promise<void>;
  seeding: boolean;
  canDeleteRecords?: boolean;
  openCreateTrigger?: number;
}

const COUNTRY_SUGGESTIONS = [
  'Niemcy (DE)',
  'Holandia (NL)',
  'Czechy (CZ)',
  'Słowacja (SK)',
  'Austria (AT)',
  'Francja (FR)',
  'Włochy (IT)',
  'Hiszpania (ES)',
  'Wielka Brytania (GB)',
  'Belgia (BE)',
  'Szwecja (SE)',
  'Litwa (LT)',
  'Chiny (CN)',
  'USA (US)',
];

const CARRIER_SUGGESTIONS = [
  'DHL Express',
  'UPS',
  'FedEx',
  'DPD',
  'GLS',
  'DB Schenker',
  'Raben',
  'Pocztex / EMS',
];

const PACKAGING_PRESETS: Array<{
  label: string;
  weightKg: number;
  type: PackagePackagingType;
}> = [
  { label: 'Folia + wypełniacz (0,25 kg)', weightKg: 0.25, type: 'plastic_foil' },
  { label: 'Mały karton (0,35 kg)', weightKg: 0.35, type: 'cardboard' },
  { label: 'Średni karton (0,85 kg)', weightKg: 0.85, type: 'cardboard' },
  { label: 'Duży karton 5-warstw. (1,40 kg)', weightKg: 1.4, type: 'cardboard' },
  { label: 'Europaleta EPAL (25,00 kg)', weightKg: 25.0, type: 'pallet_wood' },
];

const ALL_PACKAGING_TYPES: PackagePackagingType[] = [
  'cardboard',
  'pallet_wood',
  'plastic_foil',
  'mixed',
  'other',
];

function createEmptyPackageForm(defaultEmployeeName: string): ForeignPackageFormData {
  return {
    companyId: '',
    shipmentDate: getTodayIso(),
    direction: 'export',
    trackingNumber: '',
    referenceCode: '',
    carrier: 'DHL Express',
    country: 'Niemcy (DE)',
    partnerName: '',
    packageCount: 1,
    packagingType: 'cardboard',
    grossWeightKg: 0,
    netProductWeightKg: 0,
    packagingWeightKg: 0,
    status: 'recorded',
    notes: '',
    recordedBy: defaultEmployeeName || 'Pracownik ADD',
  };
}

function getStatusTone(status: ForeignPackageStatus): StatusTone {
  switch (status) {
    case 'verified':
      return 'success';
    case 'archived':
      return 'neutral';
    default:
      return 'warning';
  }
}

export function ForeignPackagesView({
  packages,
  companies = [],
  loading,
  defaultEmployeeName,
  externalFilter,
  onFilterChange,
  onCreatePackage,
  onUpdatePackage,
  onUpdateStatus,
  onDeletePackage,
  onSeedSamples,
  seeding,
  canDeleteRecords = true,
  openCreateTrigger,
}: ForeignPackagesViewProps) {
  const [filter, setFilter] = useState<PackageTabFilter>(externalFilter || 'all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [packagingFilter, setPackagingFilter] = useState<'all' | PackagePackagingType>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState<PackageSortKey>>({
    key: 'shipmentDate',
    direction: 'desc',
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    if (externalFilter) {
      setFilter(externalFilter);
    }
  }, [externalFilter]);

  const handleSetFilter = (next: PackageTabFilter) => {
    setFilter(next);
    onFilterChange?.(next);
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ForeignPackage | null>(null);
  const [form, setForm] = useState<ForeignPackageFormData>(() =>
    createEmptyPackageForm(defaultEmployeeName)
  );
  const [initialFormSnapshot, setInitialFormSnapshot] = useState<string>('');
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [calcMode, setCalcMode] = useState<WeightCalcMode>('gross_and_packaging');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ForeignPackage | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    const fresh = createEmptyPackageForm(defaultEmployeeName);
    setEditing(null);
    setForm(fresh);
    setInitialFormSnapshot(JSON.stringify(fresh));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  }

  const isDirty = modalOpen && JSON.stringify(form) !== initialFormSnapshot;

  const requestCloseModal = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardDialogOpen(true);
    } else {
      setModalOpen(false);
    }
  };

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !discardDialogOpen && !saving) {
        e.preventDefault();
        if (JSON.stringify(form) !== initialFormSnapshot) {
          setDiscardDialogOpen(true);
        } else {
          setModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen, discardDialogOpen, saving, form, initialFormSnapshot]);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    const currentMonth = getTodayIso().slice(0, 7);
    months.add(currentMonth);
    for (const pkg of packages) {
      if (pkg.shipmentDate && pkg.shipmentDate.length >= 7) {
        months.add(pkg.shipmentDate.slice(0, 7));
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [packages]);

  const activeNonArchived = useMemo(
    () => packages.filter((p) => p.status !== 'archived'),
    [packages]
  );

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = packages.filter((pkg) => {
      if (filter === 'archived') {
        if (pkg.status !== 'archived') return false;
      } else {
        if (pkg.status === 'archived') return false;
        if (filter === 'export' && pkg.direction !== 'export') return false;
        if (filter === 'import' && pkg.direction !== 'import') return false;
      }
      if (monthFilter !== 'all' && !pkg.shipmentDate.startsWith(monthFilter)) {
        return false;
      }
      if (packagingFilter !== 'all' && pkg.packagingType !== packagingFilter) {
        return false;
      }
      if (!q) return true;
      const hay =
        `${pkg.trackingNumber} ${pkg.referenceCode} ${pkg.carrier} ${pkg.country} ${pkg.partnerName} ${pkg.notes} ${pkg.recordedBy}`.toLowerCase();
      return hay.includes(q);
    });

    const dir = sort.direction === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sort.key === 'shipmentDate') {
        return (a.shipmentDate || '').localeCompare(b.shipmentDate || '') * dir;
      }
      return ((a[sort.key] || 0) - (b[sort.key] || 0)) * dir;
    });
  }, [packages, filter, monthFilter, packagingFilter, search, sort]);

  useEffect(() => {
    setPage(1);
  }, [filter, monthFilter, packagingFilter, search, sort]);

  const paginatedPackages = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredPackages.slice(start, start + pageSize);
  }, [filteredPackages, page, pageSize]);

  const stats = useMemo(() => {
    let totalCount = 0;
    let totalBoxCount = 0;
    let totalGrossKg = 0;
    let totalNetProductKg = 0;
    let totalPackagingKg = 0;
    let exportCount = 0;
    let importCount = 0;

    const byPackaging: Record<
      PackagePackagingType,
      { count: number; boxes: number; pkgKg: number; grossKg: number }
    > = {
      cardboard: { count: 0, boxes: 0, pkgKg: 0, grossKg: 0 },
      pallet_wood: { count: 0, boxes: 0, pkgKg: 0, grossKg: 0 },
      plastic_foil: { count: 0, boxes: 0, pkgKg: 0, grossKg: 0 },
      mixed: { count: 0, boxes: 0, pkgKg: 0, grossKg: 0 },
      other: { count: 0, boxes: 0, pkgKg: 0, grossKg: 0 },
    };

    for (const pkg of filteredPackages) {
      totalCount += 1;
      totalBoxCount += pkg.packageCount || 1;
      totalGrossKg += pkg.grossWeightKg || 0;
      totalNetProductKg += pkg.netProductWeightKg || 0;
      totalPackagingKg += pkg.packagingWeightKg || 0;
      if (pkg.direction === 'export') exportCount += 1;
      else importCount += 1;

      const bucket = byPackaging[pkg.packagingType] || byPackaging.other;
      bucket.count += 1;
      bucket.boxes += pkg.packageCount || 1;
      bucket.pkgKg += pkg.packagingWeightKg || 0;
      bucket.grossKg += pkg.grossWeightKg || 0;
    }

    const packagingSharePct =
      totalGrossKg > 0 ? (totalPackagingKg / totalGrossKg) * 100 : 0;

    return {
      totalCount,
      totalBoxCount,
      totalGrossKg: roundWeightKg(totalGrossKg),
      totalNetProductKg: roundWeightKg(totalNetProductKg),
      totalPackagingKg: roundWeightKg(totalPackagingKg),
      packagingSharePct,
      exportCount,
      importCount,
      byPackaging,
    };
  }, [filteredPackages]);

  const tabCounts = useMemo(
    () => ({
      all: activeNonArchived.length,
      export: activeNonArchived.filter((p) => p.direction === 'export').length,
      import: activeNonArchived.filter((p) => p.direction === 'import').length,
      archived: packages.filter((p) => p.status === 'archived').length,
    }),
    [packages, activeNonArchived]
  );

  const openCreateModal = () => {
    const fresh = createEmptyPackageForm(defaultEmployeeName);
    setEditing(null);
    setForm(fresh);
    setInitialFormSnapshot(JSON.stringify(fresh));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (pkg: ForeignPackage) => {
    const nextForm: ForeignPackageFormData = {
      companyId: pkg.companyId || '',
      shipmentDate: pkg.shipmentDate,
      direction: pkg.direction,
      trackingNumber: pkg.trackingNumber,
      referenceCode: pkg.referenceCode,
      carrier: pkg.carrier,
      country: pkg.country,
      partnerName: pkg.partnerName,
      packageCount: pkg.packageCount,
      packagingType: pkg.packagingType,
      grossWeightKg: pkg.grossWeightKg,
      netProductWeightKg: pkg.netProductWeightKg,
      packagingWeightKg: pkg.packagingWeightKg,
      status: pkg.status,
      notes: pkg.notes,
      recordedBy: pkg.recordedBy,
    };
    setEditing(pkg);
    setForm(nextForm);
    setInitialFormSnapshot(JSON.stringify(nextForm));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  };

  const openDuplicateModal = (pkg: ForeignPackage) => {
    const nextForm: ForeignPackageFormData = {
      companyId: pkg.companyId || '',
      shipmentDate: getTodayIso(),
      direction: pkg.direction,
      trackingNumber: `${pkg.trackingNumber}-KOPIA`.slice(0, 100),
      referenceCode: pkg.referenceCode,
      carrier: pkg.carrier,
      country: pkg.country,
      partnerName: pkg.partnerName,
      packageCount: pkg.packageCount,
      packagingType: pkg.packagingType,
      grossWeightKg: pkg.grossWeightKg,
      netProductWeightKg: pkg.netProductWeightKg,
      packagingWeightKg: pkg.packagingWeightKg,
      status: 'recorded',
      notes: pkg.notes,
      recordedBy: defaultEmployeeName || pkg.recordedBy,
    };
    setEditing(null);
    setForm(nextForm);
    setInitialFormSnapshot(JSON.stringify(nextForm));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  };

  const applyWeightChange = (
    field: 'grossWeightKg' | 'netProductWeightKg' | 'packagingWeightKg',
    rawValue: number
  ) => {
    const val = Math.max(0, roundWeightKg(Number.isFinite(rawValue) ? rawValue : 0));
    setForm((prev) => {
      let gross = prev.grossWeightKg;
      let product = prev.netProductWeightKg;
      let packaging = prev.packagingWeightKg;

      if (calcMode === 'gross_and_packaging') {
        if (field === 'grossWeightKg') {
          gross = val;
          product = roundWeightKg(Math.max(0, gross - packaging));
        } else if (field === 'packagingWeightKg') {
          packaging = val;
          if (gross < packaging) {
            gross = roundWeightKg(product + packaging);
          } else {
            product = roundWeightKg(Math.max(0, gross - packaging));
          }
        }
      } else if (calcMode === 'gross_and_product') {
        if (field === 'grossWeightKg') {
          gross = val;
          packaging = roundWeightKg(Math.max(0, gross - product));
        } else if (field === 'netProductWeightKg') {
          product = val;
          if (gross < product) {
            gross = roundWeightKg(product + packaging);
          } else {
            packaging = roundWeightKg(Math.max(0, gross - product));
          }
        }
      } else {
        if (field === 'netProductWeightKg') {
          product = val;
        } else if (field === 'packagingWeightKg') {
          packaging = val;
        }
        gross = roundWeightKg(product + packaging);
      }

      return {
        ...prev,
        grossWeightKg: gross,
        netProductWeightKg: product,
        packagingWeightKg: packaging,
      };
    });
  };

  const applyPackagingPreset = (weightKg: number, type: PackagePackagingType) => {
    setForm((prev) => {
      const packaging = roundWeightKg(weightKg);
      if (calcMode === 'product_and_packaging') {
        return {
          ...prev,
          packagingType: type,
          packagingWeightKg: packaging,
          grossWeightKg: roundWeightKg(prev.netProductWeightKg + packaging),
        };
      }
      const nextGross =
        prev.grossWeightKg >= packaging
          ? prev.grossWeightKg
          : roundWeightKg(prev.netProductWeightKg + packaging);
      return {
        ...prev,
        packagingType: type,
        packagingWeightKg: packaging,
        grossWeightKg: nextGross,
        netProductWeightKg: roundWeightKg(Math.max(0, nextGross - packaging)),
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.trackingNumber.trim()) {
      setFormError('Podaj numer listu przewozowego lub dokumentu paczki.');
      return;
    }
    if (!form.country.trim()) {
      setFormError('Podaj kraj docelowy lub kraj pochodzenia.');
      return;
    }
    if (!form.partnerName.trim()) {
      setFormError('Podaj nazwę kontrahenta zagranicznego.');
      return;
    }
    if (form.grossWeightKg <= 0) {
      setFormError('Waga brutto paczki musi być większa od 0 kg.');
      return;
    }
    if (form.packagingWeightKg > form.grossWeightKg + 0.001) {
      setFormError('Waga netto opakowania nie może być większa niż waga brutto paczki.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await onUpdatePackage(editing.id, form);
      } else {
        await onCreatePackage(form);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać wpisu paczki.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]';

  const modalPackagingPct =
    form.grossWeightKg > 0
      ? Math.min(100, Math.round((form.packagingWeightKg / form.grossWeightKg) * 1000) / 10)
      : 0;

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Paczki zagraniczne"
          description="Ewidencja wag przesyłek zagranicznych: waga brutto, netto towaru oraz masa netto opakowań (tary) do rozliczeń i BDO."
        />
        <LoadingState variant="kpi-table" rows={5} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Paczki zagraniczne"
        description="Ewidencja wag przesyłek zagranicznych: waga brutto, netto towaru oraz masa netto opakowań (tary) do rozliczeń i BDO."
      />

      {/* 4 KPI Summary Cards */}
      <section
        aria-label="Podsumowanie wag paczek zagranicznych"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <KpiCard
          label="Przesyłki i paczki"
          value={formatNumberPl(stats.totalCount)}
          helper={`${formatNumberPl(stats.totalBoxCount)} szt. · Eksport: ${formatNumberPl(
            stats.exportCount
          )} · Import: ${formatNumberPl(stats.importCount)}`}
        />
        <KpiCard
          label="Łączna waga brutto"
          value={formatWeightKg(stats.totalGrossKg)}
          helper="Towar + opakowania razem (brutto)"
        />
        <KpiCard
          label="Waga netto towaru"
          value={formatWeightKg(stats.totalNetProductKg)}
          tone="success"
          helper="Czysta masa urządzeń i towaru"
        />
        <KpiCard
          label="Waga netto opakowań (tara)"
          value={formatWeightKg(stats.totalPackagingKg)}
          tone="danger"
          badge={{
            label: `${stats.packagingSharePct.toFixed(1).replace('.', ',')}%`,
            tone: 'danger',
          }}
          helper="Suma mas opakowań do rozliczeń / BDO"
        />
      </section>

      {/* Packaging Material Breakdown Strip */}
      {stats.totalCount > 0 && (
        <section
          aria-label="Rozbicie wag opakowań według materiału"
          className="bg-white border border-[#E4E5E7] rounded-lg p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#E22322]" aria-hidden="true" />
              <h2 className="font-display text-sm font-bold text-[#1D1E20]">
                Zestawienie wag opakowań według rodzaju materiału
              </h2>
            </div>
            <span className="text-xs text-[#6B7280]">
              Kliknij kafelek, aby przefiltrować listę po typie opakowania
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {ALL_PACKAGING_TYPES.map((type) => {
              const bucket = stats.byPackaging[type];
              const isSelected = packagingFilter === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setPackagingFilter(isSelected ? 'all' : type)}
                  className={`text-left rounded-md border p-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#FEF2F2] border-[#E22322]'
                      : 'bg-[#FAFAFB] border-[#E4E5E7] hover:border-[#B9BDC4]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#1D1E20] truncate">
                    {getPackagingTypeLabel(type)}
                  </p>
                  <p className="font-mono tabular-nums text-sm font-bold text-[#1D1E20] mt-1">
                    {formatWeightKg(roundWeightKg(bucket.pkgKg))}
                  </p>
                  <p className="text-[11px] text-[#6B7280] font-mono tabular-nums mt-0.5">
                    {formatNumberPl(bucket.count)} wpis. · {formatNumberPl(bucket.boxes)} szt.
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main List Card */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <PageToolbar
          left={
            <>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Szukaj po nr listu, referencji ZD/FV, kraju, kontrahencie..."
                ariaLabel="Szukaj paczek zagranicznych"
                className="flex-1 min-w-[220px] max-w-md"
              />

              <select
                aria-label="Filtruj według miesiąca"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
              >
                <option value="all">Wszystkie miesiące</option>
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    Okres: {ym}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtruj według rodzaju opakowania"
                value={packagingFilter}
                onChange={(e) =>
                  setPackagingFilter(e.target.value as 'all' | PackagePackagingType)
                }
                className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
              >
                <option value="all">Wszystkie opakowania</option>
                {ALL_PACKAGING_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {getPackagingTypeLabel(t)}
                  </option>
                ))}
              </select>
            </>
          }
          right={
            <>
              {packages.length === 0 && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSamples}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  {seeding ? 'Dodawanie...' : 'Przykładowe paczki'}
                </button>
              )}
              <button
                type="button"
                disabled={filteredPackages.length === 0}
                onClick={() => exportForeignPackagesCsv(filteredPackages)}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Eksport CSV
              </button>
            </>
          }
          bottom={
            <PageTabs
              ariaLabel="Filtr kierunku i statusu paczek"
              activeId={filter}
              onChange={handleSetFilter}
              tabs={[
                { id: 'all', label: 'Wszystkie aktywne', count: tabCounts.all },
                { id: 'export', label: 'Eksport (wysyłki)', count: tabCounts.export },
                { id: 'import', label: 'Import (przychodzące)', count: tabCounts.import },
                { id: 'archived', label: 'Archiwum', count: tabCounts.archived },
              ]}
            />
          }
        />

        {filteredPackages.length === 0 ? (
          <EmptyState
            icon={Globe}
            title={
              packages.length === 0
                ? 'Brak zarejestrowanych paczek zagranicznych'
                : 'Brak paczek spełniających wybrane filtry'
            }
            description="Dodaj pierwszą przesyłkę zagraniczną z wagą brutto oraz wagą netto opakowania (tarą), aby prowadzić ewidencję mas do sprawozdań i logistyki."
            actions={
              <>
                {packages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setMonthFilter('all');
                      setPackagingFilter('all');
                      handleSetFilter('all');
                    }}
                    className="h-9 px-3.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    Wyczyść filtry
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Dodaj paczkę
                </button>
                {packages.length === 0 && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={onSeedSamples}
                    className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Załaduj przykłady
                  </button>
                )}
              </>
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[920px] text-left border-collapse">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E5E7] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                    <SortableHeader
                      label="Data / Kierunek"
                      sortKey="shipmentDate"
                      sort={sort}
                      onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <th className="py-3 px-4 whitespace-nowrap">Nr listu / Przewoźnik</th>
                    <th className="py-3 px-4 whitespace-nowrap">Kraj / Kontrahent</th>
                    <th className="py-3 px-4 whitespace-nowrap">Opakowanie</th>
                    <SortableHeader
                      label="Waga brutto"
                      sortKey="grossWeightKg"
                      sort={sort}
                      onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                      align="right"
                      className="py-3 px-4 text-right whitespace-nowrap"
                    />
                    <SortableHeader
                      label="Netto towar"
                      sortKey="netProductWeightKg"
                      sort={sort}
                      onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                      align="right"
                      className="py-3 px-4 text-right whitespace-nowrap"
                    />
                    <SortableHeader
                      label="Netto opakowania"
                      sortKey="packagingWeightKg"
                      sort={sort}
                      onSort={(k) => setSort((prev) => toggleSortState(prev, k, 'desc'))}
                      align="right"
                      className="py-3 px-4 text-right whitespace-nowrap"
                    />
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF1] text-xs">
                  {paginatedPackages.map((pkg) => {
                    const sharePct =
                      pkg.grossWeightKg > 0
                        ? ((pkg.packagingWeightKg / pkg.grossWeightKg) * 100)
                            .toFixed(1)
                            .replace('.', ',')
                        : '0,0';
                    const isBusy = busyId === pkg.id;

                    return (
                      <tr key={pkg.id} className="hover:bg-[#FAFAFB] align-top transition-colors">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                            {formatPlDate(pkg.shipmentDate)}
                          </p>
                          <div className="mt-1">
                            <StatusBadge
                              label={pkg.direction === 'export' ? 'Eksport' : 'Import'}
                              tone={pkg.direction === 'export' ? 'info' : 'neutral'}
                              icon={
                                pkg.direction === 'export' ? (
                                  <ArrowUpRight className="w-3 h-3" />
                                ) : (
                                  <ArrowDownLeft className="w-3 h-3" />
                                )
                              }
                            />
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="font-mono font-semibold text-[#1D1E20]">
                            {pkg.trackingNumber}
                          </p>
                          <p className="text-[#4B5563] mt-0.5">
                            {pkg.carrier}
                            {pkg.referenceCode ? (
                              <>
                                {' · '}
                                <span className="font-mono text-[#1D1E20]">{pkg.referenceCode}</span>
                              </>
                            ) : null}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 max-w-[240px]">
                          <p className="font-semibold text-[#1D1E20]">{pkg.country}</p>
                          <p className="text-[#4B5563] truncate mt-0.5" title={pkg.partnerName}>
                            {pkg.partnerName}
                          </p>
                          {pkg.notes && (
                            <p className="text-[11px] text-[#6B7280] line-clamp-2 mt-1">
                              {pkg.notes}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <p className="font-medium text-[#1D1E20]">
                            {getPackagingTypeLabel(pkg.packagingType)}
                          </p>
                          <p className="text-[11px] text-[#6B7280] font-mono tabular-nums mt-0.5">
                            {formatNumberPl(pkg.packageCount)} szt. · {pkg.recordedBy}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-bold text-[#1D1E20]">
                          {formatWeightKg(pkg.grossWeightKg)}
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums font-semibold text-[#047857]">
                          {formatWeightKg(pkg.netProductWeightKg)}
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <p className="font-mono tabular-nums font-bold text-[#B91C1C]">
                            {formatWeightKg(pkg.packagingWeightKg)}
                          </p>
                          <p className="font-mono tabular-nums text-[11px] text-[#6B7280] mt-0.5">
                            {sharePct}% tary
                          </p>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusBadge
                            label={getForeignPackageStatusLabel(pkg.status)}
                            tone={getStatusTone(pkg.status)}
                            dot
                          />
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {pkg.status === 'recorded' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                title="Oznacz jako zweryfikowana"
                                aria-label={`Zweryfikuj paczkę ${pkg.trackingNumber}`}
                                onClick={async () => {
                                  setBusyId(pkg.id);
                                  try {
                                    await onUpdateStatus(pkg.id, 'verified');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="p-1.5 text-[#047857] hover:bg-[#ECFDF5] rounded-md cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Edytuj wpis"
                              aria-label={`Edytuj paczkę ${pkg.trackingNumber}`}
                              onClick={() => openEditModal(pkg)}
                              className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Duplikuj jako nową paczkę"
                              aria-label={`Duplikuj paczkę ${pkg.trackingNumber}`}
                              onClick={() => openDuplicateModal(pkg)}
                              className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {pkg.status !== 'archived' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                title="Archiwizuj"
                                aria-label={`Archiwizuj paczkę ${pkg.trackingNumber}`}
                                onClick={async () => {
                                  setBusyId(pkg.id);
                                  try {
                                    await onUpdateStatus(pkg.id, 'archived');
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteRecords && (
                              <button
                                type="button"
                                title="Usuń wpis"
                                aria-label={`Usuń paczkę ${pkg.trackingNumber}`}
                                onClick={() => setDeleteTarget(pkg)}
                                className="p-1.5 text-[#6B7280] hover:text-[#E22322] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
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

            {/* Mobile Card Layout (< md) */}
            <div className="md:hidden divide-y divide-[#ECEEF1]">
              {paginatedPackages.map((pkg) => {
                const isBusy = busyId === pkg.id;
                return (
                  <div key={pkg.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-sm text-[#1D1E20]">
                            {pkg.trackingNumber}
                          </span>
                          <StatusBadge
                            label={pkg.direction === 'export' ? 'Eksport' : 'Import'}
                            tone={pkg.direction === 'export' ? 'info' : 'neutral'}
                          />
                          <StatusBadge
                            label={getForeignPackageStatusLabel(pkg.status)}
                            tone={getStatusTone(pkg.status)}
                            dot
                          />
                        </div>
                        <p className="text-xs text-[#4B5563] mt-1">
                          {formatPlDate(pkg.shipmentDate)} · {pkg.country} · {pkg.partnerName}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F0F1F3] text-xs font-mono tabular-nums">
                      <div>
                        <span className="text-[11px] font-sans text-[#6B7280] block">Brutto</span>
                        <span className="font-bold text-[#1D1E20]">
                          {formatWeightKg(pkg.grossWeightKg)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-[#6B7280] block">Netto towar</span>
                        <span className="font-semibold text-[#047857]">
                          {formatWeightKg(pkg.netProductWeightKg)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-[#6B7280] block">Opak.</span>
                        <span className="font-bold text-[#B91C1C]">
                          {formatWeightKg(pkg.packagingWeightKg)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#F5F6F8] text-xs">
                      <span className="text-[#4B5563]">
                        {getPackagingTypeLabel(pkg.packagingType)} ({pkg.packageCount} szt.)
                      </span>
                      <div className="inline-flex items-center gap-1">
                        {pkg.status === 'recorded' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(pkg.id);
                              try {
                                await onUpdateStatus(pkg.id, 'verified');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="p-1.5 text-[#047857] hover:bg-[#ECFDF5] rounded-md cursor-pointer"
                            aria-label="Zweryfikuj"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(pkg)}
                          className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] rounded-md cursor-pointer"
                          aria-label="Edytuj"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(pkg)}
                            className="p-1.5 text-[#6B7280] hover:text-[#E22322] rounded-md cursor-pointer"
                            aria-label="Usuń"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <Pagination
              totalItems={filteredPackages.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="przesyłek"
            />
          </>
        )}
      </section>

      {/* Confirm Delete Package */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usunąć wpis paczki zagranicznej?"
        description={
          deleteTarget
            ? `Czy na pewno chcesz trwale usunąć przesyłkę ${deleteTarget.trackingNumber} (${deleteTarget.partnerName}) z ewidencji wag? Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel="Usuń wpis"
        busy={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusyId(deleteTarget.id);
          try {
            await onDeletePackage(deleteTarget.id);
            setDeleteTarget(null);
          } finally {
            setBusyId(null);
          }
        }}
      />

      {/* Confirm Discard Unsaved Edits */}
      <ConfirmDialog
        open={discardDialogOpen}
        title="Porzucić niezapisane zmiany?"
        description="W formularzu paczki zagranicznej wprowadzono zmiany, które nie zostały zapisane. Czy na pewno chcesz zamknąć okno?"
        confirmLabel="Odrzuć zmiany"
        cancelLabel="Wróć do edycji"
        onCancel={() => setDiscardDialogOpen(false)}
        onConfirm={() => {
          setDiscardDialogOpen(false);
          setModalOpen(false);
        }}
      />

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Edytuj wpis wagi paczki zagranicznej' : 'Dodaj paczkę zagraniczną'}
          onClick={requestCloseModal}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-2xl my-8 overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center">
                  <Package className="w-4 h-4 text-[#E22322]" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#1D1E20]">
                    {editing ? 'Edytuj wagę paczki zagranicznej' : 'Nowa paczka zagraniczna'}
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Ewidencja wagi brutto przesyłki, netto towaru oraz netto opakowania (tary).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={requestCloseModal}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
                >
                  {formError}
                </div>
              )}

              {/* Direction + Date + Count */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Kierunek przesyłki
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['export', 'import'] as PackageDirection[]).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, direction: dir }))}
                        className={`h-10 px-2.5 text-xs font-semibold rounded-md border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          form.direction === dir
                            ? 'bg-[#1D1E20] text-white border-[#1D1E20]'
                            : 'bg-white text-[#374151] border-[#D4D6DA] hover:bg-[#F6F6F7]'
                        }`}
                      >
                        {dir === 'export' ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        )}
                        {dir === 'export' ? 'Eksport' : 'Import'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Data wysyłki / odbioru *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.shipmentDate}
                    onChange={(e) => setForm((f) => ({ ...f, shipmentDate: e.target.value }))}
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Liczba paczek / szt. *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    required
                    value={form.packageCount}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        packageCount: Math.max(1, Math.min(999, Math.round(Number(e.target.value) || 1))),
                      }))
                    }
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              {/* Tracking + Reference + Carrier */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Nr listu przewozowego *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="np. DHL-4829104721"
                    value={form.trackingNumber}
                    onChange={(e) => setForm((f) => ({ ...f, trackingNumber: e.target.value }))}
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Nr ZD / WZ / Faktury
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="np. ZD 124/2026"
                    value={form.referenceCode}
                    onChange={(e) => setForm((f) => ({ ...f, referenceCode: e.target.value }))}
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Przewoźnik *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    list="add-package-carriers"
                    value={form.carrier}
                    onChange={(e) => setForm((f) => ({ ...f, carrier: e.target.value }))}
                    className={inputClass}
                  />
                  <datalist id="add-package-carriers">
                    {CARRIER_SUGGESTIONS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Country + Partner */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Kraj (docelowy / pochodzenia) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    list="add-package-countries"
                    placeholder="np. Niemcy (DE)"
                    value={form.country}
                    onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                    className={inputClass}
                  />
                  <datalist id="add-package-countries">
                    {COUNTRY_SUGGESTIONS.map((country) => (
                      <option key={country} value={country} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Kontrahent zagraniczny *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    placeholder="Nazwa firmy odbiorcy lub nadawcy"
                    value={form.partnerName}
                    onChange={(e) => setForm((f) => ({ ...f, partnerName: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              {companies.length > 0 && (
                <CompanySelectField
                  companies={companies}
                  companyId={form.companyId || ''}
                  clientName={form.partnerName}
                  allowEmpty
                  emptyLabel="— Brak powiązania z firmą B2B —"
                  onChange={({ companyId, clientName }) => {
                    setForm((f) => ({
                      ...f,
                      companyId,
                      partnerName: f.partnerName.trim() ? f.partnerName : clientName,
                    }));
                  }}
                  label="Powiązana firma z kartoteki B2B (opcjonalnie)"
                />
              )}

              {/* Interactive Weights & Packaging Calculator */}
              <div className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[#1D1E20]">
                      Kalkulator wag: Brutto + Netto opakowania (kg)
                    </h3>
                    <p className="text-[11px] text-[#6B7280] mt-0.5">
                      Wybierz, które dwie wartości wpisujesz — trzecia wyliczy się automatycznie.
                    </p>
                  </div>
                  <select
                    aria-label="Tryb wyliczania wagi"
                    value={calcMode}
                    onChange={(e) => setCalcMode(e.target.value as WeightCalcMode)}
                    className="h-8 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
                  >
                    <option value="gross_and_packaging">Wpisuję: Brutto + Netto opakowania</option>
                    <option value="gross_and_product">Wpisuję: Brutto + Netto towaru</option>
                    <option value="product_and_packaging">Wpisuję: Netto towaru + Netto opakowania</option>
                  </select>
                </div>

                {/* Packaging Type & Quick Presets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                      Rodzaj opakowania (materiał)
                    </label>
                    <select
                      value={form.packagingType}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          packagingType: e.target.value as PackagePackagingType,
                        }))
                      }
                      className={inputClass}
                    >
                      {ALL_PACKAGING_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {getPackagingTypeLabel(t)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <span className="block text-xs font-medium text-[#4B5563] mb-1.5">
                      Szybki preset wagi opakowania
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {PACKAGING_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyPackagingPreset(preset.weightKg, preset.type)}
                          className="px-2 py-1 text-[11px] font-medium bg-white border border-[#D4D6DA] hover:border-[#E22322] hover:text-[#B91C1C] rounded text-[#374151] cursor-pointer transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Three Weight Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                      Waga brutto (kg) {calcMode === 'product_and_packaging' ? '· auto' : '*'}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      max={100000}
                      readOnly={calcMode === 'product_and_packaging'}
                      value={form.grossWeightKg}
                      onChange={(e) => applyWeightChange('grossWeightKg', Number(e.target.value))}
                      className={`${inputClass} font-mono tabular-nums font-bold ${
                        calcMode === 'product_and_packaging' ? 'bg-[#F3F4F6] text-[#4B5563]' : ''
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#047857] mb-1.5">
                      Waga netto towaru (kg) {calcMode === 'gross_and_packaging' ? '· auto' : '*'}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      max={100000}
                      readOnly={calcMode === 'gross_and_packaging'}
                      value={form.netProductWeightKg}
                      onChange={(e) =>
                        applyWeightChange('netProductWeightKg', Number(e.target.value))
                      }
                      className={`${inputClass} font-mono tabular-nums font-semibold ${
                        calcMode === 'gross_and_packaging' ? 'bg-[#F3F4F6] text-[#047857]' : ''
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#B91C1C] mb-1.5">
                      Waga netto opakowania (kg) {calcMode === 'gross_and_product' ? '· auto' : '*'}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      max={100000}
                      readOnly={calcMode === 'gross_and_product'}
                      value={form.packagingWeightKg}
                      onChange={(e) =>
                        applyWeightChange('packagingWeightKg', Number(e.target.value))
                      }
                      className={`${inputClass} font-mono tabular-nums font-bold ${
                        calcMode === 'gross_and_product' ? 'bg-[#F3F4F6] text-[#B91C1C]' : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Ratio Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#4B5563]">
                    <span>
                      Towar netto: {formatWeightKg(form.netProductWeightKg)} (
                      {(100 - modalPackagingPct).toFixed(1).replace('.', ',')}%)
                    </span>
                    <span className="text-[#B91C1C] font-semibold">
                      Opakowanie netto: {formatWeightKg(form.packagingWeightKg)} (
                      {modalPackagingPct.toFixed(1).replace('.', ',')}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#E5E7EB] overflow-hidden flex">
                    <div
                      className="h-full bg-[#059669] transition-all"
                      style={{ width: `${Math.max(0, 100 - modalPackagingPct)}%` }}
                    />
                    <div
                      className="h-full bg-[#E22322] transition-all"
                      style={{ width: `${Math.min(100, modalPackagingPct)}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Status + Recorded By + Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, status: e.target.value as ForeignPackageStatus }))
                    }
                    className={inputClass}
                  >
                    <option value="recorded">Zarejestrowana (robocza)</option>
                    <option value="verified">Zweryfikowana (zatwierdzona)</option>
                    <option value="archived">Archiwalna</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                    Osoba rejestrująca *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={form.recordedBy}
                    onChange={(e) => setForm((f) => ({ ...f, recordedBy: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1.5">
                  Uwagi (np. wymiary, skład opakowania)
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="np. 2x karton 5-warstwowy, folia bąbelkowa, taśma PP..."
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
                />
              </div>

              <div className="pt-2 border-t border-[#E4E5E7] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={requestCloseModal}
                  className="px-4 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md cursor-pointer"
                >
                  {saving ? 'Zapisywanie...' : editing ? 'Zapisz zmiany' : 'Dodaj wpis'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
