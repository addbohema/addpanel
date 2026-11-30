import { useMemo, useState } from 'react';
import { BellRing, Download, Edit3, ExternalLink, Mail, Search } from 'lucide-react';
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

interface FleetTableViewProps {
  vehicles: Vehicle[];
  loading: boolean;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onEditVehicle: (vehicle: Vehicle) => void;
  onAddVehicle: () => void;
}

export function FleetTableView({
  vehicles,
  loading,
  onSelectVehicle,
  onEditVehicle,
  onAddVehicle,
}: FleetTableViewProps) {
  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | UrgencyLevel>('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');

  const departments = useMemo(() => {
    const set = new Set<string>();
    vehicles.forEach((v) => {
      if (v.department) set.add(v.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [vehicles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicles.filter((v) => {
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
  }, [vehicles, search, urgencyFilter, departmentFilter]);

  const urgencyColor = (u: UrgencyLevel) =>
    u === 'overdue'
      ? 'text-[#E22322] font-semibold'
      : u === 'warning'
        ? 'text-amber-700 font-semibold'
        : 'text-[#1D1E20]';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Szukaj rejestracji, modelu, kierowcy, VIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F6F6F7] border border-[#E4E5E7] rounded-md">
            {(
              [
                { id: 'all', label: 'Wszystkie' },
                { id: 'overdue', label: 'Po terminie' },
                { id: 'warning', label: 'Wkrótce' },
                { id: 'ok', label: 'Aktualne' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setUrgencyFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  urgencyFilter === tab.id
                    ? 'bg-white text-[#1D1E20] shadow-xs'
                    : 'text-[#525866] hover:text-[#1D1E20]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {departments.length > 0 && (
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filtruj według działu"
              className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#333333] focus:outline-none focus:border-[#E22322]"
            >
              <option value="all">Wszystkie działy</option>
              {departments.map((dep) => (
                <option key={dep} value={dep}>
                  {dep}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          type="button"
          onClick={() => exportFleetToCsv(filtered)}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Eksportuj CSV
        </button>
      </div>

      {/* High-density Table */}
      <div className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        {loading ? (
          <div className="divide-y divide-[#E4E5E7]">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="px-4 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="h-4 w-44 bg-[#ECEEEF] rounded" />
                <div className="h-4 w-32 bg-[#ECEEEF] rounded hidden sm:block" />
                <div className="h-4 w-24 bg-[#ECEEEF] rounded hidden md:block" />
                <div className="h-4 w-28 bg-[#ECEEEF] rounded" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#1D1E20]">
              Brak pojazdów spełniających wybrane kryteria.
            </p>
            <p className="text-xs text-[#525866] mt-1">
              Zmień filtry wyszukiwania lub dodaj nowy pojazd do rejestru floty ADD.
            </p>
            <button
              type="button"
              onClick={onAddVehicle}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
            >
              Dodaj pojazd
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E5E7] bg-[#FAFAFB] text-xs font-semibold text-[#525866]">
                  <th className="py-3 px-4 whitespace-nowrap">Pojazd / Rejestracja</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kierowca / Dział</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Przebieg</th>
                  <th className="py-3 px-4 whitespace-nowrap">Wymiana oleju</th>
                  <th className="py-3 px-4 whitespace-nowrap">Przegląd tech.</th>
                  <th className="py-3 px-4 whitespace-nowrap">Ubezpieczenie</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Alerty</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7] text-xs">
                {filtered.map((vehicle) => {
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
                                <span className="text-[11px] font-medium text-amber-700">
                                  · W serwisie
                                </span>
                              )}
                              {vehicle.status === 'archived' && (
                                <span className="text-[11px] font-medium text-[#525866]">
                                  · Archiwum
                                </span>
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
                        <div className="text-[#525866] mt-0.5">{vehicle.department || '—'}</div>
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
                        <div className="text-[11px] text-[#525866] font-sans mt-0.5">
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
                            className="relative group/btn w-9 h-9 inline-flex items-center justify-center rounded-md border border-[#D4D6DA] bg-white text-[#374151] hover:text-[#E22322] hover:border-[#E22322]/50 hover:bg-[#FDF7F7] transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-4 h-4" />
                            <span
                              role="tooltip"
                              className="pointer-events-none opacity-0 group-hover/btn:opacity-100 group-focus-visible/btn:opacity-100 transition-opacity absolute bottom-full right-0 mb-1.5 px-2 py-1 text-[11px] font-medium text-white bg-[#1D1E20] rounded shadow-md whitespace-nowrap z-20"
                            >
                              Otwórz kartę
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditVehicle(vehicle);
                            }}
                            title="Edytuj"
                            aria-label={`Edytuj pojazd ${vehicle.plateNumber}`}
                            className="relative group/btn w-9 h-9 inline-flex items-center justify-center rounded-md border border-[#D4D6DA] bg-white text-[#374151] hover:text-[#1D1E20] hover:border-[#1D1E20]/50 hover:bg-[#F3F4F6] transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                            <span
                              role="tooltip"
                              className="pointer-events-none opacity-0 group-hover/btn:opacity-100 group-focus-visible/btn:opacity-100 transition-opacity absolute bottom-full right-0 mb-1.5 px-2 py-1 text-[11px] font-medium text-white bg-[#1D1E20] rounded shadow-md whitespace-nowrap z-20"
                            >
                              Edytuj
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
