import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  Edit3,
  FileText,
  Gauge,
  History,
  Mail,
  Shield,
  SlidersHorizontal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useVehicleServiceLogs } from '../hooks/useFleetData';
import type { ReminderType, ServiceCategory, Vehicle } from '../types/fleet';
import { isBootstrappedAdminEmail } from '../utils/adminUtils';
import {
  addMonthsToIso,
  evaluateInspectionDeadline,
  evaluateInsuranceDeadline,
  evaluateOilDeadline,
  formatIsoDate,
  formatKm,
  formatNumberPl,
  formatPlDate,
  formatPln,
  getFuelLabel,
  parseIsoDate,
} from '../utils/fleetUtils';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';

interface VehicleDetailDrawerProps {
  vehicle: Vehicle | null;
  userId: string;
  userEmail: string;
  onClose: () => void;
  onEdit: (vehicle: Vehicle) => void;
  onDelete: (vehicleId: string) => Promise<void>;
  onUpdateOdometer: (vehicleId: string, mileage: number) => Promise<void>;
  onUpdateReminderSettings: (
    vehicleId: string,
    patch: {
      driverEmail: string;
      emailReminderEnabled: boolean;
      pushReminderEnabled: boolean;
      reminderDaysBefore: number;
      oilReminderKmBefore: number;
      additionalNotifyEmail: string;
    }
  ) => Promise<void>;
  onCompleteService: (params: {
    vehicle: Vehicle;
    category: ServiceCategory;
    date: string;
    mileage: number;
    costPln: number;
    provider: string;
    description: string;
    nextDate?: string;
    policyNumber?: string;
  }) => Promise<void>;
  onSendEmail: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  onSendPush: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  busyAction: string | null;
  canEditFleet?: boolean;
  canDeleteRecords?: boolean;
  canViewFleetCosts?: boolean;
  canManageArchived?: boolean;
}

type DrawerTab = 'deadlines' | 'details' | 'history';

function computeDateCycleProgressPct(startIso: string, endIso: string): number {
  if (!startIso || !endIso) return 0;
  try {
    const start = parseIsoDate(startIso).getTime();
    const end = parseIsoDate(endIso).getTime();
    const now = Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 100;
    const pct = Math.round(((now - start) / (end - start)) * 100);
    return Math.max(0, Math.min(100, pct));
  } catch {
    return 0;
  }
}

export function VehicleDetailDrawer({
  vehicle,
  userId,
  userEmail,
  onClose,
  onEdit,
  onDelete,
  onUpdateOdometer,
  onUpdateReminderSettings,
  onCompleteService,
  onSendEmail,
  onSendPush,
  busyAction,
  canEditFleet = true,
  canDeleteRecords = true,
  canViewFleetCosts = true,
  canManageArchived,
}: VehicleDetailDrawerProps) {
  const { logs, loading: loadingLogs } = useVehicleServiceLogs(vehicle?.id || null, userId);

  const [activeTab, setActiveTab] = useState<DrawerTab>('deadlines');

  const [mileageInput, setMileageInput] = useState('');
  const [savingMileage, setSavingMileage] = useState(false);

  const [activeServiceForm, setActiveServiceForm] = useState<ServiceCategory | null>(null);
  const [svcDate, setSvcDate] = useState(() => formatIsoDate(new Date()));
  const [svcNextDate, setSvcNextDate] = useState(() => addMonthsToIso(formatIsoDate(new Date()), 12));
  const [svcMileage, setSvcMileage] = useState('');
  const [svcCost, setSvcCost] = useState('0');
  const [svcProvider, setSvcProvider] = useState('');
  const [svcPolicy, setSvcPolicy] = useState('');
  const [svcDesc, setSvcDesc] = useState('');
  const [savingService, setSavingService] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);

  // Per-vehicle reminder inline state
  const [remEmailEnabled, setRemEmailEnabled] = useState(true);
  const [remPushEnabled, setRemPushEnabled] = useState(true);
  const [remDays, setRemDays] = useState(14);
  const [remKm, setRemKm] = useState(1000);
  const [remDriverEmail, setRemDriverEmail] = useState('');
  const [remAdditionalEmail, setRemAdditionalEmail] = useState('');
  const [savingRem, setSavingRem] = useState(false);
  const [remSavedToast, setRemSavedToast] = useState(false);
  const [remError, setRemError] = useState<string | null>(null);

  const vehicleId = vehicle?.id ?? null;

  useEffect(() => {
    setActiveTab('deadlines');
  }, [vehicleId]);

  useEffect(() => {
    if (!vehicle) return;
    setMileageInput(String(vehicle.currentMileage));
    setActiveServiceForm(null);
    setConfirmDelete(false);
    setRemEmailEnabled(vehicle.emailReminderEnabled);
    setRemPushEnabled(vehicle.pushReminderEnabled);
    setRemDays(vehicle.reminderDaysBefore);
    setRemKm(vehicle.oilReminderKmBefore);
    setRemDriverEmail(vehicle.driverEmail);
    setRemAdditionalEmail(vehicle.additionalNotifyEmail);
    setRemSavedToast(false);
    setRemError(null);
  }, [vehicle]);

  useEffect(() => {
    if (!vehicle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [vehicle, onClose]);

  if (!vehicle) return null;

  const canEditArchived = canManageArchived ?? isBootstrappedAdminEmail(userEmail);
  const isLockedArchived = vehicle.status === 'archived' && !canEditArchived;
  const canModifyVehicle = canEditFleet && !isLockedArchived;

  const oilEval = evaluateOilDeadline(vehicle);
  const inspEval = evaluateInspectionDeadline(vehicle);
  const insEval = evaluateInsuranceDeadline(vehicle);

  const urgentDeadlinesCount = [oilEval, inspEval, insEval].filter(
    (ev) => ev.urgency !== 'ok'
  ).length;
  const hasOverdueDeadline = [oilEval, inspEval, insEval].some((ev) => ev.urgency === 'overdue');

  const kmUsed = Math.max(0, vehicle.currentMileage - vehicle.oilLastMileage);
  const oilProgressPct = Math.min(100, Math.round((kmUsed / Math.max(1, vehicle.oilIntervalKm)) * 100));
  const inspProgressPct = computeDateCycleProgressPct(
    vehicle.inspectionLastDate,
    vehicle.inspectionNextDate
  );
  const insProgressPct = computeDateCycleProgressPct(
    vehicle.insuranceStartDate,
    vehicle.insuranceNextDate
  );

  const openServiceForm = (category: ServiceCategory) => {
    const today = formatIsoDate(new Date());
    setActiveServiceForm(category);
    setSvcDate(today);
    setSvcNextDate(addMonthsToIso(today, 12));
    setSvcMileage(String(vehicle.currentMileage));
    setSvcCost(
      category === 'insurance'
        ? String(vehicle.insuranceCostPln)
        : category === 'inspection'
          ? '99'
          : category === 'oil'
            ? '650'
            : '0'
    );
    setSvcProvider(
      category === 'inspection'
        ? vehicle.inspectionStation
        : category === 'insurance'
          ? vehicle.insuranceProvider
          : 'ASO / Serwis flotowy'
    );
    setSvcPolicy(vehicle.insurancePolicyNumber);
    setSvcDesc(
      category === 'oil'
        ? 'Wymiana oleju silnikowego oraz kompletu filtrów'
        : category === 'inspection'
          ? 'Okresowe badanie techniczne — wynik pozytywny'
          : category === 'insurance'
            ? `Odnowienie polisy (${vehicle.insuranceScope})`
            : ''
    );
  };

  const handleSaveMileage = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(mileageInput);
    if (!Number.isFinite(numeric) || numeric < 0) return;
    setSavingMileage(true);
    try {
      await onUpdateOdometer(vehicle.id, numeric);
    } finally {
      setSavingMileage(false);
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeServiceForm) return;
    setSavingService(true);
    try {
      await onCompleteService({
        vehicle,
        category: activeServiceForm,
        date: svcDate,
        mileage: Number(svcMileage) || vehicle.currentMileage,
        costPln: Number(svcCost) || 0,
        provider: svcProvider,
        description: svcDesc,
        nextDate: svcNextDate,
        policyNumber: svcPolicy,
      });
      setActiveServiceForm(null);
    } finally {
      setSavingService(false);
    }
  };

  const handleSaveReminders = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRem(true);
    setRemSavedToast(false);
    setRemError(null);
    try {
      await onUpdateReminderSettings(vehicle.id, {
        driverEmail: remDriverEmail,
        emailReminderEnabled: remEmailEnabled,
        pushReminderEnabled: remPushEnabled,
        reminderDaysBefore: remDays,
        oilReminderKmBefore: remKm,
        additionalNotifyEmail: remAdditionalEmail,
      });
      setRemSavedToast(true);
      setTimeout(() => setRemSavedToast(false), 3000);
    } catch (err) {
      setRemError(err instanceof Error ? err.message : 'Nie udało się zapisać ustawień.');
    } finally {
      setSavingRem(false);
    }
  };

  const urgencyTextColor = (u: 'overdue' | 'warning' | 'ok') =>
    u === 'overdue'
      ? 'text-[#E22322] font-semibold'
      : u === 'warning'
        ? 'text-amber-700 font-semibold'
        : 'text-emerald-700 font-medium';

  const urgencyBarColor = (u: 'overdue' | 'warning' | 'ok') =>
    u === 'overdue' ? 'bg-[#E22322]' : u === 'warning' ? 'bg-amber-500' : 'bg-[#333333]';

  const urgencyPrefix = (u: 'overdue' | 'warning' | 'ok') =>
    u === 'overdue' ? 'Po terminie' : u === 'warning' ? 'Wkrótce' : 'Aktualny';

  const categoryLabel = (c: ServiceCategory) =>
    c === 'oil'
      ? 'Wymiana oleju'
      : c === 'inspection'
        ? 'Przegląd techniczny'
        : c === 'insurance'
          ? 'Ubezpieczenie'
          : 'Naprawa / Serwis';

  const statusLabel =
    vehicle.status === 'service'
      ? 'W serwisie'
      : vehicle.status === 'archived'
        ? 'Zarchiwizowany'
        : 'W eksploatacji';

  return (
    <div
      className="fixed inset-0 z-40 bg-black/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Karta pojazdu ${vehicle.plateNumber}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full border-l border-[#E4E5E7] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <VehiclePreviewIcon
              make={vehicle.make}
              model={vehicle.model}
              color={vehicle.color}
              bodyType={vehicle.bodyType}
              size="md"
              className="hidden sm:inline-flex"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#525866]">
                <span className="font-mono font-semibold text-[#1D1E20] tracking-wide whitespace-nowrap shrink-0">
                  {vehicle.plateNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span>{vehicle.department || 'Flota ADD'}</span>
                <span aria-hidden="true">·</span>
                <span>{vehicle.year}</span>
                <span aria-hidden="true">·</span>
                <span>{getFuelLabel(vehicle.fuelType)}</span>
                {vehicle.status === 'service' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-semibold">W serwisie</span>
                  </>
                )}
                {vehicle.status === 'archived' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#525866] font-semibold">Zarchiwizowany</span>
                  </>
                )}
              </div>
              <h2 className="font-display text-xl font-bold text-[#1D1E20] truncate mt-0.5">
                {vehicle.make} {vehicle.model}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canModifyVehicle && (
              <button
                type="button"
                onClick={() => onEdit(vehicle)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edytuj
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-[#525866] hover:text-[#1D1E20] rounded-md cursor-pointer"
              aria-label="Zamknij kartę pojazdu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 3-Tab Switcher directly below header */}
        <div
          role="tablist"
          aria-label="Sekcje karty pojazdu"
          className="px-6 border-b border-[#E4E5E7] bg-[#FAFAFB] flex items-center gap-6 overflow-x-auto shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'deadlines'}
            onClick={() => setActiveTab('deadlines')}
            className={`inline-flex items-center gap-2 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'deadlines'
                ? 'border-[#E22322] text-[#1D1E20]'
                : 'border-transparent text-[#525866] hover:text-[#1D1E20]'
            }`}
          >
            <CalendarClock
              className={`w-3.5 h-3.5 ${
                activeTab === 'deadlines' ? 'text-[#E22322]' : 'text-[#525866]'
              }`}
            />
            <span>Terminy</span>
            {urgentDeadlinesCount > 0 && (
              <span
                className={`font-mono tabular-nums text-[11px] font-bold ${
                  hasOverdueDeadline ? 'text-[#E22322]' : 'text-amber-700'
                }`}
              >
                ({urgentDeadlinesCount})
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'details'}
            onClick={() => setActiveTab('details')}
            className={`inline-flex items-center gap-2 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'details'
                ? 'border-[#E22322] text-[#1D1E20]'
                : 'border-transparent text-[#525866] hover:text-[#1D1E20]'
            }`}
          >
            <SlidersHorizontal
              className={`w-3.5 h-3.5 ${
                activeTab === 'details' ? 'text-[#E22322]' : 'text-[#525866]'
              }`}
            />
            <span>Dane i alerty</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'history'
                ? 'border-[#E22322] text-[#1D1E20]'
                : 'border-transparent text-[#525866] hover:text-[#1D1E20]'
            }`}
          >
            <History
              className={`w-3.5 h-3.5 ${
                activeTab === 'history' ? 'text-[#E22322]' : 'text-[#525866]'
              }`}
            />
            <span>Historia i notatki</span>
            {logs.length > 0 && (
              <span className="font-mono tabular-nums text-[11px] text-[#525866]">
                ({formatNumberPl(logs.length)})
              </span>
            )}
          </button>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {isLockedArchived && (
            <div className="p-3.5 rounded-md bg-[#F6F6F7] border border-[#D4D6DA] text-xs text-[#4B5563]">
              Ten pojazd jest zarchiwizowany (tryb tylko do odczytu). Reaktywacji może dokonać
              administrator floty.
            </div>
          )}

          {/* TAB 1: TERMINY */}
          {activeTab === 'deadlines' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                  Terminy obowiązkowe i akcje
                </h3>
                {canModifyVehicle && (
                  <button
                    type="button"
                    onClick={() => openServiceForm('repair')}
                    className="text-xs font-medium text-[#E22322] hover:text-[#C61D1C] cursor-pointer"
                  >
                    + Dodaj wpis naprawy
                  </button>
                )}
              </div>

              {/* 1. Oil Change */}
              <div className="border border-[#E4E5E7] rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <Wrench className="w-3.5 h-3.5 text-[#333333]" />
                      <span className="font-display font-semibold text-[#1D1E20]">
                        Wymiana oleju
                      </span>
                      <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                      <span className={urgencyTextColor(oilEval.urgency)}>
                        {urgencyPrefix(oilEval.urgency)}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B5563] mt-1">{oilEval.summaryText}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-[#1D1E20]">
                      {formatPlDate(vehicle.oilNextDate)}
                    </div>
                    <div className="text-[#4B5563]">Limit: {formatKm(vehicle.oilNextMileage)}</div>
                  </div>
                </div>

                {/* Mileage progress bar */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#4B5563] font-mono tabular-nums mb-1">
                    <span>Ostatnia: {formatKm(vehicle.oilLastMileage)}</span>
                    <span>
                      {formatNumberPl(kmUsed)} / {formatKm(vehicle.oilIntervalKm)} ({oilProgressPct}
                      %)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-[#ECEEEF] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${urgencyBarColor(oilEval.urgency)}`}
                      style={{ width: `${oilProgressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canEditFleet && (
                    <button
                      type="button"
                      disabled={isLockedArchived}
                      onClick={() => openServiceForm('oil')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold add-btn-secondary disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-add-red)]" />
                      Zarejestruj wymianę oleju
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction === `email-${vehicle.id}-oil`}
                    onClick={() => onSendEmail(vehicle, 'oil')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {busyAction === `email-${vehicle.id}-oil` ? 'Wysyłanie...' : 'Wyślij e-mail'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === `push-${vehicle.id}-oil`}
                    onClick={() => onSendPush(vehicle, 'oil')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Wyślij push
                  </button>
                </div>
              </div>

              {/* 2. Technical Inspection */}
              <div className="border border-[#E4E5E7] rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#333333]" />
                      <span className="font-display font-semibold text-[#1D1E20]">
                        Przegląd techniczny
                      </span>
                      <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                      <span className={urgencyTextColor(inspEval.urgency)}>
                        {urgencyPrefix(inspEval.urgency)}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B5563] mt-1">
                      {inspEval.summaryText} · {vehicle.inspectionStation || 'Brak wskazanej stacji'}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-[#1D1E20]">
                      {formatPlDate(vehicle.inspectionNextDate)}
                    </div>
                    <div className="text-[#525866]">
                      Poprzedni: {formatPlDate(vehicle.inspectionLastDate)}
                    </div>
                  </div>
                </div>

                {/* Inspection cycle progress bar */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#4B5563] font-mono tabular-nums mb-1">
                    <span>Od: {formatPlDate(vehicle.inspectionLastDate)}</span>
                    <span>Upływ okresu ({inspProgressPct}%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-[#ECEEEF] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${urgencyBarColor(inspEval.urgency)}`}
                      style={{ width: `${inspProgressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canEditFleet && (
                    <button
                      type="button"
                      disabled={isLockedArchived}
                      onClick={() => openServiceForm('inspection')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold add-btn-secondary disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-add-red)]" />
                      Zarejestruj przegląd
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction === `email-${vehicle.id}-inspection`}
                    onClick={() => onSendEmail(vehicle, 'inspection')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {busyAction === `email-${vehicle.id}-inspection`
                      ? 'Wysyłanie...'
                      : 'Wyślij e-mail'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === `push-${vehicle.id}-inspection`}
                    onClick={() => onSendPush(vehicle, 'inspection')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Wyślij push
                  </button>
                </div>
              </div>

              {/* 3. Insurance */}
              <div className="border border-[#E4E5E7] rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <Shield className="w-3.5 h-3.5 text-[#333333]" />
                      <span className="font-display font-semibold text-[#1D1E20]">
                        Ubezpieczenie {vehicle.insuranceScope || 'OC/AC'}
                      </span>
                      <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                      <span className={urgencyTextColor(insEval.urgency)}>
                        {urgencyPrefix(insEval.urgency)}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B5563] mt-1">
                      {insEval.summaryText} · {vehicle.insuranceProvider || '—'} ·{' '}
                      <span className="font-mono">{vehicle.insurancePolicyNumber || 'brak nr'}</span>
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums text-xs">
                    <div className="font-semibold text-[#1D1E20]">
                      {formatPlDate(vehicle.insuranceNextDate)}
                    </div>
                    {canViewFleetCosts && (
                      <div className="text-[#525866]">{formatPln(vehicle.insuranceCostPln)} / rok</div>
                    )}
                  </div>
                </div>

                {/* Insurance cycle progress bar */}
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#4B5563] font-mono tabular-nums mb-1">
                    <span>Start polisy: {formatPlDate(vehicle.insuranceStartDate)}</span>
                    <span>Upływ polisy ({insProgressPct}%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-[#ECEEEF] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${urgencyBarColor(insEval.urgency)}`}
                      style={{ width: `${insProgressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canEditFleet && (
                    <button
                      type="button"
                      disabled={isLockedArchived}
                      onClick={() => openServiceForm('insurance')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold add-btn-secondary disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-add-red)]" />
                      Odnów polisę
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction === `email-${vehicle.id}-insurance`}
                    onClick={() => onSendEmail(vehicle, 'insurance')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {busyAction === `email-${vehicle.id}-insurance`
                      ? 'Wysyłanie...'
                      : 'Wyślij e-mail'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === `push-${vehicle.id}-insurance`}
                    onClick={() => onSendPush(vehicle, 'insurance')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    Wyślij push
                  </button>
                </div>
              </div>

              {/* Inline Quick Service Registration Form */}
              {activeServiceForm && (
                <form
                  onSubmit={handleSaveService}
                  className="bg-[#F6F6F7] border border-[#D4D6DA] rounded-md p-4 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-semibold text-[#1D1E20]">
                      Rejestracja: {categoryLabel(activeServiceForm)}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setActiveServiceForm(null)}
                      className="text-xs text-[#525866] hover:text-[#1D1E20] cursor-pointer"
                    >
                      Anuluj
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">Data wykonania</label>
                      <input
                        type="date"
                        required
                        value={svcDate}
                        onChange={(e) => {
                          setSvcDate(e.target.value);
                          setSvcNextDate(addMonthsToIso(e.target.value, 12));
                        }}
                        className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    {activeServiceForm !== 'repair' && (
                      <div>
                        <label className="block text-xs text-[#4B5563] mb-1">
                          Nowy termin ważności
                        </label>
                        <input
                          type="date"
                          required
                          value={svcNextDate}
                          onChange={(e) => setSvcNextDate(e.target.value)}
                          className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">Przebieg (km)</label>
                      <input
                        type="number"
                        min={0}
                        max={2000000}
                        value={svcMileage}
                        onChange={(e) => setSvcMileage(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    {canViewFleetCosts && (
                      <div>
                        <label className="block text-xs text-[#4B5563] mb-1">Koszt (PLN)</label>
                        <input
                          type="number"
                          min={0}
                          max={500000}
                          value={svcCost}
                          onChange={(e) => setSvcCost(e.target.value)}
                          className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">
                        {activeServiceForm === 'insurance'
                          ? 'Ubezpieczyciel'
                          : activeServiceForm === 'inspection'
                            ? 'Stacja OSKP'
                            : 'Warsztat / Serwis'}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={svcProvider}
                        onChange={(e) => setSvcProvider(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    {activeServiceForm === 'insurance' && (
                      <div>
                        <label className="block text-xs text-[#4B5563] mb-1">Nowy nr polisy</label>
                        <input
                          type="text"
                          maxLength={80}
                          value={svcPolicy}
                          onChange={(e) => setSvcPolicy(e.target.value)}
                          className="w-full h-9 px-2.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs text-[#4B5563] mb-1">Opis / zakres prac</label>
                    <input
                      type="text"
                      maxLength={500}
                      value={svcDesc}
                      onChange={(e) => setSvcDesc(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      disabled={savingService}
                      className="px-4 py-2 text-xs font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md cursor-pointer"
                    >
                      {savingService ? 'Zapisywanie...' : 'Zatwierdź i zaktualizuj termin'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* TAB 2: DANE I ALERTY */}
          {activeTab === 'details' && (
            <div className="space-y-7">
              {/* Driver & Identification + Quick Odometer */}
              <section className="space-y-4">
                <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                  Dane pojazdu i kierowcy
                </h3>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7] text-xs">
                  <div>
                    <dt className="text-[#525866] font-medium">Kierowca</dt>
                    <dd className="text-sm font-semibold text-[#1D1E20] mt-0.5">
                      {vehicle.driverName || 'Nieprzypisany kierowca'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#525866] font-medium">Dział</dt>
                    <dd className="text-sm font-semibold text-[#1D1E20] mt-0.5">
                      {vehicle.department || 'Flota ADD'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#525866] font-medium">E-mail kierowcy</dt>
                    <dd className="font-mono text-[#374151] mt-0.5 break-all">
                      {vehicle.driverEmail || 'Brak adresu e-mail'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#525866] font-medium">Numer VIN</dt>
                    <dd className="font-mono text-[#374151] mt-0.5">
                      {vehicle.vin || 'Nie podano'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#525866] font-medium">Rocznik i paliwo</dt>
                    <dd className="text-[#1D1E20] font-medium mt-0.5">
                      {vehicle.year} · {getFuelLabel(vehicle.fuelType)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#525866] font-medium">Status pojazdu</dt>
                    <dd className="text-[#1D1E20] font-medium mt-0.5">{statusLabel}</dd>
                  </div>
                </dl>

                <form
                  onSubmit={handleSaveMileage}
                  className="p-4 rounded-md border border-[#E4E5E7] space-y-2"
                >
                  <label className="block text-xs font-semibold text-[#1D1E20]">
                    Szybka aktualizacja przebiegu (km)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Gauge className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        min={0}
                        max={2000000}
                        disabled={!canModifyVehicle}
                        value={mileageInput}
                        onChange={(e) => setMileageInput(e.target.value)}
                        className="w-full h-9 pl-9 pr-3 text-sm font-mono tabular-nums bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322] disabled:opacity-60"
                      />
                    </div>
                    {canEditFleet && (
                      <button
                        type="submit"
                        disabled={
                          !canModifyVehicle ||
                          savingMileage ||
                          Number(mileageInput) === vehicle.currentMileage
                        }
                        className="h-9 px-4 text-xs font-semibold add-btn-primary disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {savingMileage ? 'Zapis...' : 'Zapisz przebieg'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-[#525866]">
                    Aktualny przebieg: <span className="font-mono text-[#1D1E20]">{formatKm(vehicle.currentMileage)}</span>.
                    Aktualizacja przelicza natychmiast limit wymiany oleju.
                  </p>
                </form>
              </section>

              {/* Per-Vehicle Notification Settings */}
              <section className="pt-6 border-t border-[#E4E5E7] space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    Konfiguracja przypomnień dla {vehicle.plateNumber}
                  </h3>
                  {remSavedToast && (
                    <span className="text-xs font-medium text-emerald-700">Zapisano ustawienia</span>
                  )}
                </div>

                {remError && (
                  <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {remError}
                  </div>
                )}

                <form onSubmit={handleSaveReminders} className="space-y-4">
                  <fieldset disabled={!canModifyVehicle} className="space-y-4 disabled:opacity-75">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2.5 p-3 border border-[#E4E5E7] rounded-md cursor-pointer">
                      <input
                        type="checkbox"
                        checked={remEmailEnabled}
                        onChange={(e) => setRemEmailEnabled(e.target.checked)}
                        className="w-4 h-4 accent-[#E22322]"
                      />
                      <span className="text-xs font-medium text-[#1D1E20]">
                        Alerty e-mail aktywne
                      </span>
                    </label>
                    <label className="flex items-center gap-2.5 p-3 border border-[#E4E5E7] rounded-md cursor-pointer">
                      <input
                        type="checkbox"
                        checked={remPushEnabled}
                        onChange={(e) => setRemPushEnabled(e.target.checked)}
                        className="w-4 h-4 accent-[#E22322]"
                      />
                      <span className="text-xs font-medium text-[#1D1E20]">
                        Powiadomienia Push aktywne
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">E-mail kierowcy</label>
                      <input
                        type="email"
                        maxLength={160}
                        value={remDriverEmail}
                        onChange={(e) => setRemDriverEmail(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">
                        Dodatkowy e-mail (DW)
                      </label>
                      <input
                        type="email"
                        maxLength={160}
                        value={remAdditionalEmail}
                        onChange={(e) => setRemAdditionalEmail(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">
                        Wyprzedzenie (dni)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={remDays}
                        onChange={(e) => setRemDays(Number(e.target.value))}
                        className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#4B5563] mb-1">
                        Próg oleju (km przed)
                      </label>
                      <input
                        type="number"
                        min={100}
                        max={10000}
                        step={100}
                        value={remKm}
                        onChange={(e) => setRemKm(Number(e.target.value))}
                        className="w-full h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded"
                      />
                    </div>
                  </div>
                  </fieldset>

                  {canEditFleet && (
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingRem || !canModifyVehicle}
                        className="px-4 py-2 text-xs font-semibold add-btn-primary disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                      >
                        {savingRem ? 'Zapisywanie...' : 'Zapisz reguły alertów'}
                      </button>
                    </div>
                  )}
                </form>
              </section>
            </div>
          )}

          {/* TAB 3: HISTORIA I NOTATKI */}
          {activeTab === 'history' && (
            <div className="space-y-7">
              {/* Service History */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-[#4B5563]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                      Historia serwisowa i odnowień
                    </h3>
                  </div>
                  {canModifyVehicle && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('deadlines');
                        openServiceForm('repair');
                      }}
                      className="text-xs font-medium text-[#E22322] hover:text-[#C61D1C] cursor-pointer"
                    >
                      + Dodaj wpis
                    </button>
                  )}
                </div>

                {loadingLogs ? (
                  <p className="text-xs text-[#525866]">Ładowanie historii...</p>
                ) : logs.length === 0 ? (
                  <p className="text-xs text-[#525866] py-4 px-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7]">
                    Brak zapisanych wpisów serwisowych dla tego pojazdu. Zarejestruj wymianę oleju,
                    przegląd lub odnowienie polisy w zakładce „Terminy”.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E4E5E7] border-t border-b border-[#E4E5E7]">
                    {logs.map((entry) => (
                      <div
                        key={entry.id}
                        className="py-3 flex items-start justify-between gap-4 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[#1D1E20] font-medium">
                            <span>{categoryLabel(entry.category)}</span>
                            <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                            <span className="text-[#4B5563] font-normal">
                              {entry.provider || '—'}
                            </span>
                          </div>
                          {entry.description && (
                            <p className="text-[#525866] mt-0.5 leading-relaxed">
                              {entry.description}
                            </p>
                          )}
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-[#1D1E20] font-medium">
                            {formatPlDate(entry.date)}
                          </div>
                          <div className="text-[#525866]">
                            {formatKm(entry.mileage)}
                            {canViewFleetCosts ? ` · ${formatPln(entry.costPln)}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Notes */}
              <section className="pt-6 border-t border-[#E4E5E7] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#4B5563]" />
                    <h3 className="font-display text-sm font-bold text-[#1D1E20]">Notatki</h3>
                  </div>
                  {canModifyVehicle && (
                    <button
                      type="button"
                      onClick={() => onEdit(vehicle)}
                      className="text-xs font-medium text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
                    >
                      Edytuj notatki
                    </button>
                  )}
                </div>

                {vehicle.notes ? (
                  <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7] text-xs text-[#374151] leading-relaxed whitespace-pre-line">
                    {vehicle.notes}
                  </div>
                ) : (
                  <p className="text-xs text-[#525866] py-3">
                    Brak dodatkowych notatek dla tego pojazdu.
                  </p>
                )}
              </section>

              {/* Delete Vehicle Danger Zone */}
              {canDeleteRecords && !isLockedArchived && (
                <section className="pt-6 border-t border-[#E4E5E7] space-y-2">
                  <p className="text-xs font-semibold text-[#1D1E20]">Usuwanie pojazdu</p>
                  <p className="text-xs text-[#525866] leading-relaxed">
                    Trwałe usunięcie pojazdu usuwa kartę pojazdu oraz całą przypisaną historię
                    serwisową z rejestru floty.
                  </p>
                  <div className="pt-2 flex items-center justify-between gap-4">
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#525866] hover:text-[#E22322] border border-[#D4D6DA] hover:border-red-200 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Usuń pojazd z rejestru
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 p-3 rounded-md bg-red-50 border border-red-200 w-full">
                        <span className="text-xs text-[#E22322] font-medium">
                          Potwierdź trwałe usunięcie {vehicle.plateNumber}:
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await onDelete(vehicle.id);
                            onClose();
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
                        >
                          Usuń na stałe
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="text-xs text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
                        >
                          Anuluj
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
