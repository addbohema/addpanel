import { useEffect, useMemo, useState } from 'react';
import { BellRing, Car, Download, Edit3, ExternalLink, Mail } from 'lucide-react';
import type { UrgencyLevel, Vehicle } from '../types/fleet';
import {
  evaluateInspectionDeadline,
  evaluateInsuranceDeadline,
  evaluateOilDeadline,
  exportFleetToCsv,
  formatKm,
  formatPlDate,
  getVehicleWorstUrgency,
} from '../utils/fleetUtils';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';
import {
  EmptyState,
  LoadingState,
  PageTabs,
  PageToolbar,
  Pagination,
  SearchInput,
  SortableHeader,
  StatusBadge,
  toggleSortState,
  type SortState,
} from './ui';

interface FleetTableViewProps {
  vehicles: Vehicle[];
  loading: boolean;
  canCreateFleet?: boolean;
  canEditFleet?: boolean;
  canExportFleet?: boolean;
  canViewFleetCosts?: boolean;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onEditVehicle: (vehicle: Vehicle) => void;
  onAddVehicle: () => void;
}

type FleetSortKey =
  | 'plateNumber'
  | 'currentMileage'
  | 'oilNextDate'
  | 'inspectionNextDate'
  | 'insuranceNextDate';

export function FleetTableView({
  vehicles,
  loading,
  canCreateFleet = true,
  canEditFleet = true,
  canExportFleet = true,
  canViewFleetCosts = true,
  onSelectVehicle,
  onEditVehicle,
  onAddVehicle,
}: FleetTableViewProps) {
  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | UrgencyLevel>('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [sort, setSort] = useState<SortState<FleetSortKey> | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const departments = useMemo(() => {
    const set = new Set<string>();
    vehicles.forEach((v) => {
      if (v.department) set.add(v.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [vehicles]);

  const counts = useMemo(() => {
    let overdue = 0;
    let warning = 0;
    let ok = 0;
    for (const v of vehicles) {
      const u = getVehicleWorstUrgency(v);
      if (u === 'overdue') overdue += 1;
      else if (u === 'warning') warning += 1;
      else ok += 1;
    }
    return { all: vehicles.length, overdue, warning, ok };
  }, [vehicles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = vehicles.filter((v) => {
      if (urgencyFilter !== 'all' && getVehicleWorstUrgency(v) !== urgencyFilter) {
        return false;
      }
      if (departmentFilter !== 'all' && v.department !== departmentFilter) {
        return false;
      }
      if (!q) return true;
      return (
        v.plateNumber.toLowerCase().includes(q) ||
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.driverName.toLowerCase().includes(q) ||
        v.department.toLowerCase().includes(q) ||
        v.vin.toLowerCase().includes(q)
      );
    });

    if (!sort) return list;

    return [...list].sort((a, b) => {
      const dir = sort.direction === 'asc' ? 1 : -1;
      if (sort.key === 'currentMileage') {
        return ((a.currentMileage || 0) - (b.currentMileage || 0)) * dir;
      }
      const valA = a[sort.key] || '';
      const valB = b[sort.key] || '';
      return String(valA).localeCompare(String(valB), 'pl') * dir;
    });
  }, [vehicles, search, urgencyFilter, departmentFilter, sort]);

  useEffect(() => {
    setPage(1);
  }, [search, urgencyFilter, departmentFilter, sort]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const urgencyColor = (u: UrgencyLevel) =>
    u === 'overdue'
      ? 'text-[#B91C1C] font-semibold'
      : u === 'warning'
        ? 'text-[#B45309] font-semibold'
        : 'text-[#1D1E20]';

  const handleSort = (key: FleetSortKey) => {
    setSort((prev) => toggleSortState(prev, key));
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <PageToolbar
          left={
            <>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Szukaj rejestracji, modelu, kierowcy, VIN..."
                ariaLabel="Szukaj pojazdów"
                className="flex-1 min-w-[220px] max-w-sm"
              />
              {departments.length > 0 && (
                <select
                  value={departmentFilter}
                  onChange={(e) => setDepartmentFilter(e.target.value)}
                  aria-label="Filtruj według działu"
                  className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#333333] focus:outline-none focus:border-[#1D1E20]"
                >
                  <option value="all">Wszystkie działy</option>
                  {departments.map((dep) => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
              )}
            </>
          }
          right={
            canExportFleet ? (
              <button
                type="button"
                onClick={() => exportFleetToCsv(filtered, { canViewFleetCosts })}
                disabled={filtered.length === 0}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Eksportuj CSV
              </button>
            ) : undefined
          }
          bottom={
            <PageTabs
              ariaLabel="Filtr pilności pojazdów"
              activeId={urgencyFilter}
              onChange={setUrgencyFilter}
              tabs={[
                { id: 'all', label: 'Wszystkie', count: counts.all },
                {
                  id: 'overdue',
                  label: 'Po terminie',
                  count: counts.overdue,
                  urgent: counts.overdue > 0,
                },
                { id: 'warning', label: 'Wkrótce', count: counts.warning },
                { id: 'ok', label: 'Aktualne', count: counts.ok },
              ]}
            />
          }
        />

        {loading ? (
          <div className="p-4">
            <LoadingState variant="table" rows={5} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Car}
            title="Brak pojazdów spełniających wybrane kryteria"
            description="Zmień filtry wyszukiwania lub dodaj nowy pojazd do rejestru floty ADD."
            actions={
              <>
                {(search || urgencyFilter !== 'all' || departmentFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setUrgencyFilter('all');
                      setDepartmentFilter('all');
                    }}
                    className="h-9 px-3.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    Wyczyść filtry
                  </button>
                )}
                {canCreateFleet && (
                  <button
                    type="button"
                    onClick={onAddVehicle}
                    className="h-9 px-4 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    Dodaj pojazd
                  </button>
                )}
              </>
            }
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[880px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                    <SortableHeader
                      label="Pojazd / Rejestracja"
                      sortKey="plateNumber"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <th className="py-3 px-4 whitespace-nowrap">Kierowca / Dział</th>
                    <SortableHeader
                      label="Przebieg"
                      sortKey="currentMileage"
                      sort={sort}
                      onSort={handleSort}
                      align="right"
                      className="py-3 px-4 whitespace-nowrap text-right"
                    />
                    <SortableHeader
                      label="Wymiana oleju"
                      sortKey="oilNextDate"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <SortableHeader
                      label="Przegląd tech."
                      sortKey="inspectionNextDate"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <SortableHeader
                      label="Ubezpieczenie"
                      sortKey="insuranceNextDate"
                      sort={sort}
                      onSort={handleSort}
                      className="py-3 px-4 whitespace-nowrap"
                    />
                    <th className="py-3 px-4 whitespace-nowrap text-right">Alerty</th>
                    <th className="py-3 px-4 whitespace-nowrap text-right">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF1] text-xs">
                  {paginated.map((vehicle) => {
                    const oil = evaluateOilDeadline(vehicle);
                    const insp = evaluateInspectionDeadline(vehicle);
                    const ins = evaluateInsuranceDeadline(vehicle);
                    return (
                      <tr
                        key={vehicle.id}
                        onClick={() => onSelectVehicle(vehicle)}
                        className="hover:bg-[#FAFAFB] transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <VehiclePreviewIcon
                              make={vehicle.make}
                              model={vehicle.model}
                              color={vehicle.color}
                              bodyType={vehicle.bodyType}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-semibold text-[#1D1E20] text-sm whitespace-nowrap shrink-0">
                                  {vehicle.plateNumber}
                                </span>
                                {vehicle.status === 'service' && (
                                  <StatusBadge label="W serwisie" tone="warning" />
                                )}
                                {vehicle.status === 'archived' && (
                                  <StatusBadge label="Archiwum" tone="neutral" />
                                )}
                              </div>
                              <div className="text-[#4B5563] mt-0.5">
                                {vehicle.make} {vehicle.model} · {vehicle.year}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-medium text-[#1D1E20]">
                            {vehicle.driverName || 'Nieprzypisany'}
                          </div>
                          <div className="text-[#4B5563] mt-0.5">{vehicle.department || '—'}</div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap text-right font-mono tabular-nums text-[#1D1E20] font-medium">
                          {formatKm(vehicle.currentMileage)}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono tabular-nums">
                          <div className={urgencyColor(oil.urgency)}>
                            {formatPlDate(vehicle.oilNextDate)}
                          </div>
                          <div className="text-[11px] text-[#4B5563] font-sans mt-0.5">
                            {oil.kmRemaining !== undefined && oil.kmRemaining <= 0
                              ? `Przekr. ${formatKm(Math.abs(oil.kmRemaining))}`
                              : `Pozostało ${formatKm(oil.kmRemaining ?? 0)}`}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono tabular-nums">
                          <div className={urgencyColor(insp.urgency)}>
                            {formatPlDate(vehicle.inspectionNextDate)}
                          </div>
                          <div className="text-[11px] text-[#4B5563] font-sans mt-0.5">
                            {insp.summaryText}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap font-mono tabular-nums">
                          <div className={urgencyColor(ins.urgency)}>
                            {formatPlDate(vehicle.insuranceNextDate)}
                          </div>
                          <div className="text-[11px] text-[#4B5563] font-sans mt-0.5">
                            {vehicle.insuranceProvider || '—'} · {ins.summaryText}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-2 text-[#4B5563]">
                            <span
                              title={
                                vehicle.emailReminderEnabled
                                  ? 'Przypomnienia e-mail włączone'
                                  : 'Przypomnienia e-mail wyłączone'
                              }
                              className={
                                vehicle.emailReminderEnabled ? 'text-[#1D1E20]' : 'text-[#CBD5E1]'
                              }
                            >
                              <Mail className="w-4 h-4" />
                            </span>
                            <span
                              title={
                                vehicle.pushReminderEnabled
                                  ? 'Powiadomienia Push włączone'
                                  : 'Powiadomienia Push wyłączone'
                              }
                              className={
                                vehicle.pushReminderEnabled ? 'text-[#E22322]' : 'text-[#CBD5E1]'
                              }
                            >
                              <BellRing className="w-4 h-4" />
                            </span>
                          </div>
                        </td>

                        <td
                          className="py-2.5 px-4 whitespace-nowrap text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectVehicle(vehicle);
                              }}
                              title="Otwórz kartę"
                              aria-label={`Otwórz kartę pojazdu ${vehicle.plateNumber}`}
                              className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#D4D6DA] bg-white text-[#374151] hover:text-[#E22322] hover:border-[#E22322]/50 hover:bg-[#FDF7F7] transition-colors cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>

                            {canEditFleet && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onEditVehicle(vehicle);
                                }}
                                title="Edytuj"
                                aria-label={`Edytuj pojazd ${vehicle.plateNumber}`}
                                className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#D4D6DA] bg-white text-[#374151] hover:text-[#1D1E20] hover:border-[#1D1E20]/50 hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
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
              {paginated.map((vehicle) => {
                const oil = evaluateOilDeadline(vehicle);
                const insp = evaluateInspectionDeadline(vehicle);
                const ins = evaluateInsuranceDeadline(vehicle);
                const worst = getVehicleWorstUrgency(vehicle);
                return (
                  <div
                    key={vehicle.id}
                    onClick={() => onSelectVehicle(vehicle)}
                    className="p-4 space-y-3 hover:bg-[#FAFAFB] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <VehiclePreviewIcon
                          make={vehicle.make}
                          model={vehicle.model}
                          color={vehicle.color}
                          bodyType={vehicle.bodyType}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-[#1D1E20]">
                              {vehicle.plateNumber}
                            </span>
                            {worst === 'overdue' && (
                              <StatusBadge label="Po terminie" tone="danger" dot />
                            )}
                            {worst === 'warning' && (
                              <StatusBadge label="Wkrótce" tone="warning" dot />
                            )}
                          </div>
                          <p className="text-xs text-[#4B5563] truncate">
                            {vehicle.make} {vehicle.model} · {vehicle.driverName || 'Bez kierowcy'}
                          </p>
                        </div>
                      </div>
                      {canEditFleet && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditVehicle(vehicle);
                          }}
                          aria-label={`Edytuj pojazd ${vehicle.plateNumber}`}
                          className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-[#D4D6DA] bg-white text-[#374151] shrink-0 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F0F1F3] text-[11px]">
                      <div>
                        <span className="text-[#6B7280] block">Olej</span>
                        <span className={`font-mono tabular-nums ${urgencyColor(oil.urgency)}`}>
                          {formatPlDate(vehicle.oilNextDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block">Przegląd</span>
                        <span className={`font-mono tabular-nums ${urgencyColor(insp.urgency)}`}>
                          {formatPlDate(vehicle.inspectionNextDate)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#6B7280] block">OC/AC</span>
                        <span className={`font-mono tabular-nums ${urgencyColor(ins.urgency)}`}>
                          {formatPlDate(vehicle.insuranceNextDate)}
                        </span>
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
              itemLabel="pojazdów"
            />
          </>
        )}
      </div>
    </div>
  );
}
