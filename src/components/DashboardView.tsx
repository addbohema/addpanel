import { ArrowRight, CheckCircle2, Database, Plus } from 'lucide-react';
import type { FleetDeadlineItem, ReminderType, UrgencyLevel, Vehicle } from '../types/fleet';
import {
  collectFleetDeadlines,
  formatKm,
  formatNumberPl,
  formatPlDate,
  formatPln,
  getVehicleWorstUrgency,
} from '../utils/fleetUtils';
import { FleetDeadlineRowMenu } from './FleetDeadlineRowMenu';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';
import { AddBrandLogo } from './ui';

interface DashboardViewProps {
  vehicles: Vehicle[];
  loading: boolean;
  canCreateFleet?: boolean;
  canViewFleetCosts?: boolean;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onAddVehicle: () => void;
  onSeedSampleFleet: () => Promise<void>;
  seeding: boolean;
  onNavigate: (tab: 'fleet-vehicles' | 'fleet-timeline' | 'fleet-notifications') => void;
  onSendEmail: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  onSendPush: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  busyAction: string | null;
}

function getFleetStatusBadgeClass(urgency: UrgencyLevel): string {
  switch (urgency) {
    case 'overdue':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    case 'warning':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    default:
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
  }
}

function getFleetStatusDotClass(urgency: UrgencyLevel): string {
  switch (urgency) {
    case 'overdue':
      return 'bg-[#DC2626]';
    case 'warning':
      return 'bg-[#D97706]';
    default:
      return 'bg-[#059669]';
  }
}

export function DashboardView({
  vehicles,
  loading,
  canCreateFleet = true,
  canViewFleetCosts = true,
  onSelectVehicle,
  onAddVehicle,
  onSeedSampleFleet,
  seeding,
  onNavigate,
  onSendEmail,
  onSendPush,
  busyAction,
}: DashboardViewProps) {
  const activeVehicles = vehicles.filter((v) => v.status !== 'archived');
  const allDeadlines = collectFleetDeadlines(vehicles);
  const overdueItems = allDeadlines.filter((d) => d.urgency === 'overdue');
  const warningItems = allDeadlines.filter((d) => d.urgency === 'warning');
  const urgentQueue = [...overdueItems, ...warningItems].slice(0, 8);
  const annualInsuranceTotal = activeVehicles.reduce((sum, v) => sum + (v.insuranceCostPln || 0), 0);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 bg-white border border-[#E4E5E7] rounded-lg p-5 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 h-72 bg-white border border-[#E4E5E7] rounded-lg p-6 animate-pulse" />
          <div className="xl:col-span-4 h-72 bg-white border border-[#E4E5E7] rounded-lg p-6 animate-pulse" />
        </div>
      </div>
    );
  }

  if (vehicles.length === 0) {
    return (
      <div className="bg-white border border-[var(--color-add-border)] rounded-lg p-10 max-w-2xl mx-auto mt-8 text-center">
        <AddBrandLogo variant="standalone" sizeClassName="h-9" className="mx-auto mb-6" />
        <h2 className="font-display text-2xl font-bold text-[var(--color-add-graphite)] tracking-tight">
          Rozpocznij ewidencję floty ADD
        </h2>
        <p className="text-sm text-[var(--color-add-text-muted)] mt-2 max-w-md mx-auto leading-relaxed">
          Dodaj pierwszy samochód firmowy, aby śledzić wymiany oleju, przeglądy techniczne i polisy
          OC/AC z przypomnieniami e-mail i push — lub załaduj gotową flotę przykładową.
        </p>
        {canCreateFleet ? (
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddVehicle}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold add-btn-primary rounded-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Dodaj pierwszy pojazd
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSampleFleet}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold add-btn-secondary disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Ładowanie floty...' : 'Załaduj przykładową flotę ADD (6 aut)'}
            </button>
          </div>
        ) : (
          <p className="text-xs text-[#6B7280] mt-5">
            Brak pojazdów w rejestrze. Twoja rola ma dostęp wyłącznie do odczytu.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 4-column KPI cards — strict color semantics & WCAG AA contrast */}
      <section
        aria-label="Kluczowe wskaźniki floty"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Pojazdy w eksploatacji
          </p>
          <p className="font-display text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5">
            {formatNumberPl(activeVehicles.length)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2 font-mono tabular-nums">
            Wszystkich w rejestrze: {formatNumberPl(vehicles.length)} szt.
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-[#374151] leading-snug">
              Po terminie
            </p>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-none whitespace-nowrap ${
                overdueItems.length > 0
                  ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                  : 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  overdueItems.length > 0 ? 'bg-[#DC2626]' : 'bg-[#059669]'
                }`}
                aria-hidden="true"
              />
              {overdueItems.length > 0 ? 'Pilne' : 'W normie'}
            </span>
          </div>
          <p
            className={`font-display text-[28px] leading-none font-bold font-mono tabular-nums mt-2.5 ${
              overdueItems.length > 0 ? 'text-[#B91C1C]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(overdueItems.length)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            {overdueItems.length > 0
              ? 'Wymaga natychmiastowej reakcji'
              : 'Brak zaległych terminów'}
          </p>
        </article>

        <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-[13px] font-semibold text-[#374151] leading-snug">
            Zbliżające się terminy
          </p>
          <p
            className={`font-display text-[28px] leading-none font-bold font-mono tabular-nums mt-2.5 ${
              warningItems.length > 0 ? 'text-[#B45309]' : 'text-[#1D1E20]'
            }`}
          >
            {formatNumberPl(warningItems.length)}
          </p>
          <p className="text-xs font-medium text-[#4B5563] mt-2">
            W oknie alertów (dni lub km oleju)
          </p>
        </article>

        {canViewFleetCosts ? (
          <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
            <p className="text-[13px] font-semibold text-[#374151] leading-snug">
              Roczne koszty polis OC/AC
            </p>
            <p className="font-display text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5 whitespace-nowrap">
              {formatPln(annualInsuranceTotal)}
            </p>
            <p className="text-xs font-medium text-[#4B5563] mt-2">
              Łączna składka aktywnej floty
            </p>
          </article>
        ) : (
          <article className="bg-white border border-[#E4E5E7] rounded-lg p-5">
            <p className="text-[13px] font-semibold text-[#374151] leading-snug">
              Aktywne powiadomienia
            </p>
            <p className="font-display text-[26px] sm:text-[28px] leading-none font-bold text-[#1D1E20] font-mono tabular-nums mt-2.5 whitespace-nowrap">
              {formatNumberPl(
                activeVehicles.filter((v) => v.emailReminderEnabled || v.pushReminderEnabled)
                  .length
              )}
            </p>
            <p className="text-xs font-medium text-[#4B5563] mt-2">
              Pojazdy z włączonymi alertami
            </p>
          </article>
        )}
      </section>

      {/* Main 2-column Dashboard Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left column: Urgent Deadlines Queue */}
        <section
          aria-labelledby="fleet-urgent-queue-heading"
          className="xl:col-span-8 bg-white border border-[#E4E5E7] rounded-lg overflow-hidden"
        >
          <div className="px-5 sm:px-6 py-4 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h2
                  id="fleet-urgent-queue-heading"
                  className="font-display text-base font-bold text-[#1D1E20] leading-snug"
                >
                  Kolejka pilnych i nadchodzących terminów
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F3F4F6] border border-[#E5E7EB] font-mono tabular-nums text-xs font-semibold text-[#374151]">
                  {formatNumberPl(urgentQueue.length)}
                </span>
              </div>
              <p className="text-xs font-medium text-[#4B5563] mt-1 leading-snug">
                Wymiany oleju, badania techniczne i polisy wymagające uwagi lub przypomnienia.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fleet-timeline')}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#374151] hover:text-[#1D1E20] transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <span>Pełny terminarz</span>
              <ArrowRight className="w-4 h-4 text-[#4B5563]" aria-hidden="true" />
            </button>
          </div>

          {urgentQueue.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center mb-3">
                <CheckCircle2 className="w-5 h-5 text-[#047857]" aria-hidden="true" />
              </div>
              <p className="font-display text-sm font-semibold text-[#1D1E20]">
                Wszystkie terminy floty są aktualne
              </p>
              <p className="text-xs font-medium text-[#4B5563] mt-1">
                Żaden pojazd nie przekroczył terminu ani progu ostrzegawczego.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#ECEEF1]">
              {urgentQueue.map((item: FleetDeadlineItem) => {
                const statusLabel = item.urgency === 'overdue' ? 'Po terminie' : 'Wkrótce';
                return (
                  <li
                    key={`${item.vehicle.id}-${item.type}`}
                    onClick={() => onSelectVehicle(item.vehicle)}
                    className="px-5 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 lg:gap-5 hover:bg-[#F9FAFB] transition-colors cursor-pointer group"
                  >
                    {/* Left: Thumbnail + Clear 3-line hierarchy */}
                    <div className="min-w-0 flex-1 flex items-start gap-3.5">
                      <VehiclePreviewIcon
                        make={item.vehicle.make}
                        model={item.vehicle.model}
                        color={item.vehicle.color}
                        bodyType={item.vehicle.bodyType}
                        size="sm"
                        className="hidden sm:inline-flex mt-0.5"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Primary line: Event Type + Plate Number */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-[15px] font-semibold text-[#1D1E20] leading-snug">
                            {item.label}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-xs font-bold text-[#1D1E20] whitespace-nowrap">
                            {item.vehicle.plateNumber}
                          </span>
                        </div>

                        {/* Secondary line: Vehicle Model + Driver */}
                        <p className="text-xs text-[#374151] font-medium truncate">
                          <span>
                            {item.vehicle.make} {item.vehicle.model}
                          </span>
                          <span aria-hidden="true" className="mx-1.5 text-[#9CA3AF]">
                            ·
                          </span>
                          <span className="text-[#4B5563]">
                            {item.vehicle.driverName || 'Nieprzypisany'}
                          </span>
                        </p>

                        {/* Tertiary line: Date + Semantic Countdown */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums">
                          <span className="font-semibold text-[#374151]">
                            Termin: {formatPlDate(item.dueDate)}
                          </span>
                          <span aria-hidden="true" className="text-[#9CA3AF]">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              item.urgency === 'overdue' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                            }`}
                          >
                            {item.summaryText}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Aligned Status Badge + Karta Button + Context Menu */}
                    <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
                      <div className="min-w-[106px] flex justify-start lg:justify-end">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold leading-none whitespace-nowrap ${getFleetStatusBadgeClass(
                            item.urgency
                          )}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${getFleetStatusDotClass(
                              item.urgency
                            )}`}
                            aria-hidden="true"
                          />
                          {statusLabel}
                        </span>
                      </div>

                      <FleetDeadlineRowMenu
                        item={item}
                        onSelectVehicle={onSelectVehicle}
                        onSendEmail={onSendEmail}
                        onSendPush={onSendPush}
                        busyAction={busyAction}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right column: Compact Fleet Readiness List */}
        <section
          aria-labelledby="fleet-readiness-heading"
          className="xl:col-span-4 bg-white border border-[#E4E5E7] rounded-lg overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2
                id="fleet-readiness-heading"
                className="font-display text-base font-bold text-[#1D1E20] leading-snug"
              >
                Stan floty
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F3F4F6] border border-[#E5E7EB] font-mono tabular-nums text-xs font-semibold text-[#374151]">
                {formatNumberPl(vehicles.length)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fleet-vehicles')}
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#374151] hover:text-[#1D1E20] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Wszystkie</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#4B5563]" aria-hidden="true" />
            </button>
          </div>

          <ul className="divide-y divide-[#ECEEF1]">
            {vehicles.slice(0, 7).map((vehicle) => {
              const worst = getVehicleWorstUrgency(vehicle);
              const statusLabel =
                worst === 'overdue' ? 'Pilne' : worst === 'warning' ? 'Wkrótce' : 'OK';
              return (
                <li key={vehicle.id}>
                  <button
                    type="button"
                    onClick={() => onSelectVehicle(vehicle)}
                    className="w-full px-5 py-3.5 text-left hover:bg-[#F9FAFB] transition-colors flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D1E20]/25"
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-3">
                      <VehiclePreviewIcon
                        make={vehicle.make}
                        model={vehicle.model}
                        color={vehicle.color}
                        bodyType={vehicle.bodyType}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[13px] font-bold text-[#1D1E20] whitespace-nowrap shrink-0">
                            {vehicle.plateNumber}
                          </span>
                          <span className="text-xs font-medium text-[#374151] truncate">
                            {vehicle.make} {vehicle.model}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs min-w-0">
                          <span className="font-mono tabular-nums font-medium text-[#374151] whitespace-nowrap shrink-0">
                            {formatKm(vehicle.currentMileage)}
                          </span>
                          <span aria-hidden="true" className="text-[#9CA3AF] shrink-0">
                            ·
                          </span>
                          <span className="text-[#4B5563] font-medium truncate">
                            {vehicle.driverName || 'Nieprzypisany'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold leading-none whitespace-nowrap shrink-0 ${getFleetStatusBadgeClass(
                        worst
                      )}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${getFleetStatusDotClass(
                          worst
                        )}`}
                        aria-hidden="true"
                      />
                      {statusLabel}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
