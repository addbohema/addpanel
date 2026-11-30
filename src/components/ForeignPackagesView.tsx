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
  Search,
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

export type PackageTabFilter = 'all' | 'export' | 'import' | 'archived';

type WeightCalcMode = 'gross_and_packaging' | 'gross_and_product' | 'product_and_packaging';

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

function getStatusBadgeClass(status: ForeignPackageStatus): string {
  switch (status) {
    case 'verified':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
    case 'archived':
      return 'bg-[#F3F4F6] text-[#4B5563] border-[#E5E7EB]';
    default:
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  }
}

function getStatusDotClass(status: ForeignPackageStatus): string {
  switch (status) {
    case 'verified':
      return 'bg-[#059669]';
    case 'archived':
      return 'bg-[#6B7280]';
    default:
      return 'bg-[#D97706]';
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
  openCreateTrigger,
}: ForeignPackagesViewProps) {
  const [filter, setFilter] = useState<PackageTabFilter>(externalFilter || 'all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [packagingFilter, setPackagingFilter] = useState<'all' | PackagePackagingType>('all');
  const [search, setSearch] = useState('');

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
  const [calcMode, setCalcMode] = useState<WeightCalcMode>('gross_and_packaging');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [lastTrigger, setLastTrigger] = useState(openCreateTrigger || 0);
  if (openCreateTrigger && openCreateTrigger !== lastTrigger) {
    setLastTrigger(openCreateTrigger);
    setEditing(null);
    setForm(createEmptyPackageForm(defaultEmployeeName));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  }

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
    return packages.filter((pkg) => {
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
  }, [packages, filter, monthFilter, packagingFilter, search]);

  const stats = useMemo(() => {
    let totalCount = 0;
    let totalBoxCount = 0;
    let totalGrossKg = 0;
    let totalNetProductKg = 0;
    let totalPackagingKg = 0;
    let exportCount = 0;
    let importCount = 0;

    const byPackaging: Record<PackagePackagingType, { count: number; boxes: number; pkgKg: number; grossKg: number }> = {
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
    setEditing(null);
    setForm(createEmptyPackageForm(defaultEmployeeName));
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (pkg: ForeignPackage) => {
    setEditing(pkg);
    setForm({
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
    });
    setCalcMode('gross_and_packaging');
    setFormError(null);
    setModalOpen(true);
  };

  const openDuplicateModal = (pkg: ForeignPackage) => {
    setEditing(null);
    setForm({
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
    });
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
        // product_and_packaging -> gross = product + packaging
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
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]';

  const modalPackagingPct =
    form.grossWeightKg > 0
      ? Math.min(100, Math.round((form.packagingWeightKg / form.grossWeightKg) * 1000) / 10)
      : 0;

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
      {/* 4 KPI Summary Cards */}
      <section
        aria-label="Podsumowanie wag paczek zagranicznych"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Przesyłki i paczki
          </p>
          <p className="font-display text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5">
            {formatNumberPl(stats.totalCount)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2 font-mono tabular-nums">
            {formatNumberPl(stats.totalBoxCount)} szt. · Eksport: {formatNumberPl(stats.exportCount)} · Import: {formatNumberPl(stats.importCount)}
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Łączna waga brutto
          </p>
          <p className="font-display text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5">
            {formatWeightKg(stats.totalGrossKg)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            Towar + opakowania razem (brutto)
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Waga netto towaru
          </p>
          <p className="font-display text-[28px] leading-none font-bold text-[#047857] font-mono tabular-nums mt-2.5">
            {formatWeightKg(stats.totalNetProductKg)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            Czysta masa urządzeń i towaru
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-[#374151] leading-snug">
              Waga netto opakowań (tara)
            </p>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] font-mono tabular-nums text-[11px] font-semibold leading-none">
              {stats.packagingSharePct.toFixed(1).replace('.', ',')}%
            </span>
          </div>
          <p className="font-display text-[28px] leading-none font-bold text-[#B91C1C] font-mono tabular-nums mt-2.5">
            {formatWeightKg(stats.totalPackagingKg)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            Suma mas opakowań do rozliczeń / BDO
          </p>
        </article>
      </section>

      {/* Packaging Material Breakdown Strip */}
      {stats.totalCount > 0 && (
        <section
          aria-label="Rozbicie wag opakowań według materiału"
          className="bg-white border border-[#E4E5E7] rounded-lg p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#E22322]" />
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
        <div className="p-4 sm:p-5 border-b border-[#E4E5E7] space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filtr kierunku i statusu paczek"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { id: 'all', label: 'Wszystkie aktywne', count: tabCounts.all },
                  { id: 'export', label: 'Eksport (wysyłki)', count: tabCounts.export },
                  { id: 'import', label: 'Import (przychodzące)', count: tabCounts.import },
                  { id: 'archived', label: 'Archiwum', count: tabCounts.archived },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSetFilter(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                        : 'bg-white text-[#374151] border-[#D4D6DA] font-medium hover:bg-[#F4F5F7]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono tabular-nums text-[11px] leading-none ${
                        active ? 'bg-white/20 text-white' : 'bg-[#F3F4F6] text-[#4B5563]'
                      }`}
                    >
                      {formatNumberPl(tab.count)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {packages.length === 0 && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSamples}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  {seeding ? 'Dodawanie...' : 'Przykładowe paczki'}
                </button>
              )}
              <button
                type="button"
                disabled={filteredPackages.length === 0}
                onClick={() => exportForeignPackagesCsv(filteredPackages)}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Eksport CSV
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Dodaj paczkę
              </button>
            </div>
          </div>

          {/* Search + Month + Material Filters */}
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Szukaj po nr listu, referencji ZD/FV, kraju, kontrahencie, przewoźniku..."
                className="w-full h-9 pl-8 pr-3 text-xs bg-[#FAFAFB] border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:bg-white focus:border-[#E22322]"
              />
            </div>

            <select
              aria-label="Filtruj według miesiąca"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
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
              className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
            >
              <option value="all">Wszystkie opakowania</option>
              {ALL_PACKAGING_TYPES.map((t) => (
                <option key={t} value={t}>
                  {getPackagingTypeLabel(t)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Empty State or Data Table */}
        {filteredPackages.length === 0 ? (
          <div className="px-6 py-14 text-center max-w-md mx-auto">
            <div className="w-11 h-11 mx-auto rounded-lg bg-[#F6F6F7] border border-[#E4E5E7] flex items-center justify-center mb-4">
              <Globe className="w-5 h-5 text-[#4B5563]" />
            </div>
            <p className="font-display text-base font-semibold text-[#1D1E20]">
              {packages.length === 0
                ? 'Brak zarejestrowanych paczek zagranicznych'
                : 'Brak paczek spełniających wybrane filtry'}
            </p>
            <p className="text-sm text-[#4B5563] mt-2 leading-relaxed">
              Dodaj pierwszą przesyłkę zagraniczną z wagą brutto oraz wagą netto opakowania (tarą),
              aby prowadzić ewidencję mas do sprawozdań i logistyki.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Dodaj pierwszą paczkę
              </button>
              {packages.length === 0 && (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedSamples}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  Załaduj przykłady
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFAFB] border-b border-[#E4E5E7] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                  <th className="py-3 px-4">Data / Kierunek</th>
                  <th className="py-3 px-4">Nr listu / Przewoźnik</th>
                  <th className="py-3 px-4">Kraj / Kontrahent</th>
                  <th className="py-3 px-4">Opakowanie</th>
                  <th className="py-3 px-4 text-right">Waga brutto</th>
                  <th className="py-3 px-4 text-right">Netto towar</th>
                  <th className="py-3 px-4 text-right">Netto opakowania</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7] text-xs">
                {filteredPackages.map((pkg) => {
                  const sharePct =
                    pkg.grossWeightKg > 0
                      ? ((pkg.packagingWeightKg / pkg.grossWeightKg) * 100).toFixed(1).replace('.', ',')
                      : '0,0';
                  const isBusy = busyId === pkg.id;
                  const isDeleting = confirmDeleteId === pkg.id;

                  return (
                    <tr key={pkg.id} className="hover:bg-[#FAFAFB] align-top">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                          {formatPlDate(pkg.shipmentDate)}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${
                            pkg.direction === 'export'
                              ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                              : 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]'
                          }`}
                        >
                          {pkg.direction === 'export' ? (
                            <ArrowUpRight className="w-3 h-3" />
                          ) : (
                            <ArrowDownLeft className="w-3 h-3" />
                          )}
                          {pkg.direction === 'export' ? 'Eksport' : 'Import'}
                        </span>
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
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-none ${getStatusBadgeClass(
                            pkg.status
                          )}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStatusDotClass(
                              pkg.status
                            )}`}
                            aria-hidden="true"
                          />
                          {getForeignPackageStatusLabel(pkg.status)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {isDeleting ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyId(pkg.id);
                                try {
                                  await onDeletePackage(pkg.id);
                                  setConfirmDeleteId(null);
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded cursor-pointer"
                            >
                              Potwierdź
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-medium text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
                            >
                              Anuluj
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {pkg.status === 'recorded' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                title="Oznacz jako zweryfikowana"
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
                              onClick={() => openEditModal(pkg)}
                              className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Duplikuj jako nową paczkę"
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
                            <button
                              type="button"
                              title="Usuń wpis"
                              onClick={() => setConfirmDeleteId(pkg.id)}
                              className="p-1.5 text-[#6B7280] hover:text-[#E22322] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Edytuj wpis wagi paczki zagranicznej' : 'Dodaj paczkę zagraniczną'}
        >
          <div className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-2xl my-8 overflow-hidden shadow-xl">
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
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md cursor-pointer"
                aria-label="Zamknij okno"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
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

              {/* Country + Partner + Optional B2B Company */}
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
                    className="h-8 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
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
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="pt-2 border-t border-[#E4E5E7] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
