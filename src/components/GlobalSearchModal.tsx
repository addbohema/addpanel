import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Car,
  ClipboardCheck,
  Clock,
  Cpu,
  FileCheck2,
  FileText,
  Package,
  Scale,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { RoleModulePermissions } from '../hooks/useTeamAccess';
import type { EffectivePermissions } from '../utils/rbac';
import type {
  CompanyRecord,
  ForeignPackage,
  HikvisionOrder,
  OfferCatalogItem,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
  UnbilledService,
} from '../types/admin';
import type { ServiceContract, Warranty } from '../types/contracts';
import { getEffectiveUnbilledStatusLabel } from '../utils/unbilledServicesUtils';
import type { Vehicle } from '../types/fleet';
import {
  formatHours,
  formatWeightKg,
  getPackageDirectionLabel,
} from '../utils/adminUtils';
import { formatKm, formatNumberPl, formatPlDate, formatPln } from '../utils/fleetUtils';
import { formatOfferPln } from '../utils/offerUtils';
import type { AdminNavigationTarget } from './AdminHomeView';

export type GlobalSearchModuleGroup =
  | 'all'
  | 'Oferty handlowe'
  | 'Katalog urządzeń'
  | 'Firmy i Obiekty (B2B)'
  | 'Zamówienia Hikvision'
  | 'Flota samochodowa'
  | 'Dokumenty okresowe'
  | 'Przeglądy serwisowe'
  | 'Wsparcie techniczne'
  | 'Paczki zagraniczne'
  | 'Umowy i gwarancje'
  | 'Niezafakturowane usługi';

export interface GlobalSearchResultItem {
  id: string;
  group: Exclude<GlobalSearchModuleGroup, 'all'>;
  title: string;
  subtitle: string;
  meta: string;
  icon: typeof Search;
  targetTab: AdminNavigationTarget;
  vehicle?: Vehicle;
}

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  permissions: RoleModulePermissions | EffectivePermissions;
  vehicles: Vehicle[];
  hikvisionOrders: HikvisionOrder[];
  salesOffers: SalesOffer[];
  offerCatalog: OfferCatalogItem[];
  companies: CompanyRecord[];
  recurringInvoices: RecurringInvoice[];
  serviceInspections: ServiceInspection[];
  supportLogs: SupportLog[];
  foreignPackages: ForeignPackage[];
  serviceContracts?: ServiceContract[];
  warranties?: Warranty[];
  unbilledServices?: UnbilledService[];
  onNavigate: (tab: AdminNavigationTarget) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q || !text) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'ig');
  const parts = text.split(regex);
  if (parts.length <= 1) return <>{text}</>;

  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark
            key={i}
            className="bg-[#FEF2F2] text-[#B91C1C] font-semibold px-0.5 rounded-xs"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export function GlobalSearchModal({
  open,
  onClose,
  permissions,
  vehicles,
  hikvisionOrders,
  salesOffers,
  offerCatalog,
  companies,
  recurringInvoices,
  serviceInspections,
  supportLogs,
  foreignPackages,
  serviceContracts = [],
  warranties = [],
  unbilledServices = [],
  onNavigate,
  onSelectVehicle,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [moduleFilter, setModuleFilter] = useState<GlobalSearchModuleGroup>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setModuleFilter('all');
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const availableGroups = useMemo(() => {
    const list: { id: GlobalSearchModuleGroup; label: string }[] = [
      { id: 'all', label: 'Wszystkie' },
    ];
    if (permissions.canAccessSales) {
      list.push({ id: 'Oferty handlowe', label: 'Oferty' });
      list.push({ id: 'Katalog urządzeń', label: 'Katalog' });
    }
    if (permissions.canAccessCompanies) {
      list.push({ id: 'Firmy i Obiekty (B2B)', label: 'Firmy B2B' });
    }
    if (permissions.canAccessHikvision) {
      list.push({ id: 'Zamówienia Hikvision', label: 'Hikvision' });
    }
    if (permissions.canAccessFleet) {
      list.push({ id: 'Flota samochodowa', label: 'Flota' });
    }
    if (permissions.canAccessInvoices) {
      list.push({ id: 'Dokumenty okresowe', label: 'Faktury' });
    }
    if (permissions.canAccessInspections) {
      list.push({ id: 'Przeglądy serwisowe', label: 'Przeglądy' });
    }
    if (permissions.canAccessSupport) {
      list.push({ id: 'Wsparcie techniczne', label: 'Support' });
    }
    if (permissions.canAccessPackages) {
      list.push({ id: 'Paczki zagraniczne', label: 'Paczki' });
    }
    if (permissions.canAccessContracts) {
      list.push({ id: 'Umowy i gwarancje', label: 'Umowy i Gwarancje' });
    }
    if (permissions.canAccessUnbilledServices) {
      list.push({ id: 'Niezafakturowane usługi', label: 'Niezafakturowane' });
    }
    return list;
  }, [permissions]);

  const hasEffectivePerms = 'canViewOffersPricing' in permissions;
  const canViewOffersPricing = hasEffectivePerms
    ? permissions.canViewOffersPricing
    : permissions.canViewFinancials;
  const canViewContractsFinance = hasEffectivePerms
    ? permissions.canViewContractsFinance
    : permissions.canViewFinancials;

  const allMatches = useMemo<GlobalSearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: GlobalSearchResultItem[] = [];

    if (permissions.canAccessSales) {
      for (const offer of salesOffers) {
        const eqSymbols = (offer.equipmentItems || []).map((i) => i.symbol).join(' ');
        const hay =
          `${offer.refNumber} ${offer.clientName} ${offer.siteName} ${offer.systemName} ${offer.preparedBy} ${eqSymbols}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `offer-${offer.id}`,
            group: 'Oferty handlowe',
            title: `${offer.refNumber} — ${offer.clientName}`,
            subtitle: [offer.siteName, offer.systemName, offer.preparedBy]
              .filter(Boolean)
              .join(' · '),
            meta: canViewOffersPricing
              ? formatOfferPln(offer.totalNet, false)
              : offer.status === 'accepted'
                ? 'Zaakceptowana'
                : offer.status === 'sent'
                  ? 'Wysłana'
                  : 'Robocza',
            icon: Briefcase,
            targetTab:
              offer.status === 'accepted'
                ? 'sales-accepted'
                : offer.status === 'sent'
                  ? 'sales-sent'
                  : 'sales-all',
          });
        }
      }

      for (const item of offerCatalog) {
        const hay =
          `${item.symbol} ${item.category} ${item.manufacturer} ${item.description}`.toLowerCase();
        if ((q || moduleFilter === 'Katalog urządzeń') && hay.includes(q)) {
          list.push({
            id: `cat-${item.id}`,
            group: 'Katalog urządzeń',
            title: item.symbol || item.category,
            subtitle: `${item.category}${item.manufacturer ? ` · ${item.manufacturer}` : ''}`,
            meta: canViewOffersPricing ? formatOfferPln(item.unitPriceNet, false) : item.category,
            icon: Cpu,
            targetTab: 'sales-catalog',
          });
        }
      }
    }

    if (permissions.canAccessCompanies) {
      for (const comp of companies) {
        const sitesText = (comp.sites || []).map((s) => `${s.name} ${s.address}`).join(' ');
        const hay =
          `${comp.companyName} ${comp.nip} ${comp.companyAddress} ${comp.functionalEmail} ${sitesText}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `comp-${comp.id}`,
            group: 'Firmy i Obiekty (B2B)',
            title: comp.companyName,
            subtitle: [comp.nip ? `NIP ${comp.nip}` : '', comp.companyAddress]
              .filter(Boolean)
              .join(' · '),
            meta: `${comp.sites?.length || 0} ob.`,
            icon: Building2,
            targetTab: 'companies',
          });
        }
      }
    }

    if (permissions.canAccessHikvision) {
      for (const ord of hikvisionOrders) {
        const hay = `${ord.zdNumber} ${ord.offerCode} ${ord.sapNumber} ${ord.note}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `hik-${ord.id}`,
            group: 'Zamówienia Hikvision',
            title: ord.zdNumber,
            subtitle: [ord.offerCode, ord.sapNumber ? `SAP ${ord.sapNumber}` : '', ord.note]
              .filter(Boolean)
              .join(' · '),
            meta: ord.sapAddedToZd ? 'Zakończone' : 'Aktywne',
            icon: Package,
            targetTab: ord.sapAddedToZd ? 'hikvision-completed' : 'hikvision-active',
          });
        }
      }
    }

    if (permissions.canAccessFleet) {
      for (const v of vehicles) {
        const hay =
          `${v.plateNumber} ${v.make} ${v.model} ${v.vin} ${v.driverName} ${v.department}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `veh-${v.id}`,
            group: 'Flota samochodowa',
            title: `${v.plateNumber} — ${v.make} ${v.model}`,
            subtitle: [v.driverName || 'Bez kierowcy', v.department, v.vin]
              .filter(Boolean)
              .join(' · '),
            meta: formatKm(v.currentMileage),
            icon: Car,
            targetTab: 'fleet-vehicles',
            vehicle: v,
          });
        }
      }
    }

    if (permissions.canAccessInvoices) {
      for (const inv of recurringInvoices) {
        const hay =
          `${inv.clientName} ${inv.title} ${inv.contractNumber} ${inv.lastInvoiceNumber}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `inv-${inv.id}`,
            group: 'Dokumenty okresowe',
            title: `${inv.clientName} — ${inv.title}`,
            subtitle: [inv.contractNumber, `Termin: ${formatPlDate(inv.nextDueDate)}`]
              .filter(Boolean)
              .join(' · '),
            meta: canViewContractsFinance
              ? formatPln(inv.netAmountPln)
              : formatPlDate(inv.nextDueDate),
            icon: FileText,
            targetTab: 'invoices-all',
          });
        }
      }
    }

    if (permissions.canAccessInspections) {
      for (const insp of serviceInspections) {
        const hay =
          `${insp.clientName} ${insp.siteAddress} ${insp.systemScope} ${insp.contractNumber} ${insp.assignedTechnician}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `insp-${insp.id}`,
            group: 'Przeglądy serwisowe',
            title: `${insp.clientName} — ${insp.systemScope}`,
            subtitle: [insp.siteAddress, insp.assignedTechnician].filter(Boolean).join(' · '),
            meta: formatPlDate(insp.nextDueDate),
            icon: ClipboardCheck,
            targetTab: 'inspections-all',
          });
        }
      }
    }

    if (permissions.canAccessSupport) {
      for (const log of supportLogs) {
        const hay =
          `${log.clientName} ${log.ticketRef} ${log.description} ${log.employeeName} ${log.date}`.toLowerCase();
        if ((q || moduleFilter === 'Wsparcie techniczne') && hay.includes(q)) {
          list.push({
            id: `sup-${log.id}`,
            group: 'Wsparcie techniczne',
            title: `${log.clientName}${log.ticketRef ? ` · ${log.ticketRef}` : ''}`,
            subtitle: `${formatPlDate(log.date)} · ${log.employeeName} · ${log.description.slice(0, 80)}`,
            meta: formatHours(log.hours),
            icon: Clock,
            targetTab: log.status === 'planned' ? 'support-planned' : 'support-list',
          });
        }
      }
    }

    if (permissions.canAccessPackages) {
      for (const pkg of foreignPackages) {
        const hay =
          `${pkg.trackingNumber} ${pkg.referenceCode} ${pkg.carrier} ${pkg.country} ${pkg.partnerName} ${pkg.notes} ${pkg.shipmentDate}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `pkg-${pkg.id}`,
            group: 'Paczki zagraniczne',
            title: `${pkg.trackingNumber || pkg.referenceCode || pkg.partnerName || 'Przesyłka zagraniczna'}${pkg.country ? ` · ${pkg.country}` : ''}`,
            subtitle: [
              getPackageDirectionLabel(pkg.direction),
              pkg.partnerName,
              pkg.carrier,
              `Brutto: ${formatWeightKg(pkg.grossWeightKg)} · Opak.: ${formatWeightKg(pkg.packagingWeightKg)}`,
            ]
              .filter(Boolean)
              .join(' · '),
            meta: formatWeightKg(pkg.grossWeightKg),
            icon: Scale,
            targetTab:
              pkg.status === 'archived'
                ? 'packages-archived'
                : pkg.direction === 'export'
                  ? 'packages-export'
                  : 'packages-import',
          });
        }
      }
    }

    if (permissions.canAccessContracts) {
      for (const cnt of serviceContracts) {
        const hay = `${cnt.contractNumber} ${cnt.title} ${cnt.clientName} ${(cnt.siteNames || []).join(' ')} ${cnt.systemScope.join(' ')}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `cnt-${cnt.id}`,
            group: 'Umowy i gwarancje',
            title: `${cnt.contractNumber} — ${cnt.clientName}`,
            subtitle: [cnt.title, (cnt.siteNames || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '),
            meta: `do ${formatPlDate(cnt.validTo)}`,
            icon: ShieldCheck,
            targetTab: 'service-contracts',
          });
        }
      }
      for (const war of warranties) {
        const hay = `${war.warrantyNumber} ${war.title} ${war.clientName} ${war.providerName} ${war.installationScope || ''} ${war.deviceName || ''} ${war.serialNumber || ''}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `war-${war.id}`,
            group: 'Umowy i gwarancje',
            title: `${war.warrantyNumber} — ${war.clientName}`,
            subtitle: [war.installationScope || war.deviceName || war.title, war.providerName].filter(Boolean).join(' · '),
            meta: `do ${formatPlDate(war.validTo)}`,
            icon: ShieldCheck,
            targetTab: 'service-contracts',
          });
        }
      }
    }

    if (permissions.canAccessUnbilledServices) {
      for (const item of unbilledServices) {
        const hay = `${item.zkNumber} ${item.clientName} ${item.serviceDescription} ${item.responsiblePerson} ${item.notes} ${item.invoiceNumberRef || ''}`.toLowerCase();
        if (!q || hay.includes(q)) {
          list.push({
            id: `unbilled-${item.id}`,
            group: 'Niezafakturowane usługi',
            title: `${item.zkNumber} — ${item.clientName}`,
            subtitle: [item.serviceDescription, item.responsiblePerson].filter(Boolean).join(' · '),
            meta: `${getEffectiveUnbilledStatusLabel(item)} · ${formatPlDate(item.forecastCompletionDate)}`,
            icon: FileCheck2,
            targetTab: 'unbilled-services',
          });
        }
      }
    }

    return list;
  }, [
    query,
    moduleFilter,
    permissions,
    canViewOffersPricing,
    canViewContractsFinance,
    salesOffers,
    offerCatalog,
    companies,
    hikvisionOrders,
    vehicles,
    recurringInvoices,
    serviceInspections,
    supportLogs,
    foreignPackages,
    serviceContracts,
    warranties,
    unbilledServices,
  ]);

  const results = useMemo(() => {
    const q = query.trim();
    const scoped =
      moduleFilter === 'all'
        ? allMatches
        : allMatches.filter((item) => item.group === moduleFilter);
    return scoped.slice(0, q ? 36 : 16);
  }, [allMatches, moduleFilter, query]);

  const groupedSections = useMemo(() => {
    const map = new Map<string, { group: string; items: { item: GlobalSearchResultItem; flatIdx: number }[] }>();
    results.forEach((item, flatIdx) => {
      let entry = map.get(item.group);
      if (!entry) {
        entry = { group: item.group, items: [] };
        map.set(item.group, entry);
      }
      entry.items.push({ item, flatIdx });
    });
    return Array.from(map.values());
  }, [results]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, moduleFilter]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handleSelect = (item: GlobalSearchResultItem) => {
    onClose();
    if (item.vehicle) {
      onSelectVehicle(item.vehicle);
      return;
    }
    onNavigate(item.targetTab);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0
      );
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      handleSelect(results[activeIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-[8vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Globalna wyszukiwarka ADD Panel"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="w-full max-w-2xl bg-white border border-[#E4E5E7] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E4E5E7]">
          <Search className="w-4.5 h-4.5 text-[#E22322] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj w całej aplikacji: NIP, numer ZD, SAP, symbol kamery, nr rej., klient, list przewozowy..."
            className="flex-1 text-sm text-[#1D1E20] placeholder:text-[#6B7280] bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
              aria-label="Wyczyść frazę"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-[#4B5563] bg-[#F6F6F7] border border-[#E4E5E7] rounded">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
            aria-label="Zamknij wyszukiwarkę"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Module Filter Bar */}
        {availableGroups.length > 2 && (
          <div className="px-4 py-2 bg-[#FAFAFB] border-b border-[#E4E5E7] flex items-center gap-1.5 overflow-x-auto">
            {availableGroups.map((g) => {
              const active = moduleFilter === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setModuleFilter(g.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D1E20] text-white font-semibold'
                      : 'bg-white text-[#4B5563] border border-[#E4E5E7] hover:text-[#1D1E20] hover:border-[#D4D6DA]'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="max-h-[56vh] overflow-y-auto">
          {results.length === 0 ? (
            <div className="py-12 px-6 text-center">
              <p className="text-sm font-medium text-[#1D1E20]">Brak pasujących wyników</p>
              <p className="text-xs text-[#4B5563] mt-1">
                Spróbuj wpisać fragment NIP-u, numeru rejestracyjnego, kodu ZD/SAP, symbolu urządzenia lub nazwy firmy.
              </p>
            </div>
          ) : (
            groupedSections.map((section) => (
              <div key={section.group} className="border-b border-[#F0F1F3] last:border-b-0">
                <div className="px-4 py-1.5 bg-[#FAFAFB] border-b border-[#F0F1F3] flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                    {section.group}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    {section.items.length}
                  </span>
                </div>
                <div className="divide-y divide-[#F5F6F8]">
                  {section.items.map(({ item, flatIdx }) => {
                    const Icon = item.icon;
                    const isSelected = flatIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          itemRefs.current[flatIdx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={() => handleSelect(item)}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#FDF2F2]' : 'hover:bg-[#FAFAFB]'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                              isSelected
                                ? 'bg-white border-[#E22322]/40 text-[#E22322]'
                                : 'bg-[#F6F6F7] border-[#E4E5E7] text-[#4B5563]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#1D1E20] truncate">
                              <HighlightText text={item.title} query={query} />
                            </p>
                            {item.subtitle && (
                              <p className="text-xs text-[#4B5563] truncate mt-0.5">
                                <HighlightText text={item.subtitle} query={query} />
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-mono tabular-nums font-semibold text-[#374151]">
                            {item.meta}
                          </span>
                          <ArrowRight
                            className={`w-3.5 h-3.5 ${
                              isSelected ? 'text-[#E22322]' : 'text-[#6B7280]'
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#FAFAFB] border-t border-[#E4E5E7] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4B5563]">
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1">
              <kbd className="px-1 py-0.5 font-mono bg-white border border-[#E4E5E7] rounded text-[10px]">
                ↑↓
              </kbd>
              <span>Nawiguj</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <kbd className="px-1 py-0.5 font-mono bg-white border border-[#E4E5E7] rounded text-[10px]">
                Enter
              </kbd>
              <span>Otwórz</span>
            </span>
            <span className="text-[#6B7280]">Zakres wg uprawnień roli</span>
          </div>
          <span className="font-mono tabular-nums">
            {formatNumberPl(results.length)} {results.length === 1 ? 'wynik' : 'wyników'}
          </span>
        </div>
      </div>
    </div>
  );
}
