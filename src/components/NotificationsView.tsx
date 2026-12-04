import { useEffect, useState } from 'react';
import { BellRing, Eye, Mail, Send, SlidersHorizontal, Trash2 } from 'lucide-react';
import type {
  NotificationServerConfig,
  ReminderDispatch,
  Vehicle,
} from '../types/fleet';
import { normalizeLegacyTestEmail } from '../utils/adminUtils';
import {
  collectFleetDeadlines,
  formatKm,
  formatNumberPl,
  getReminderTypeLabel,
} from '../utils/fleetUtils';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';

export interface BulkFleetReminderPatch {
  driverEmail?: string;
  reminderDaysBefore?: number;
  oilReminderKmBefore?: number;
  emailReminderEnabled?: boolean;
  pushReminderEnabled?: boolean;
}

interface NotificationsViewProps {
  vehicles: Vehicle[];
  reminders: ReminderDispatch[];
  loadingReminders: boolean;
  serverConfig: NotificationServerConfig | null;
  defaultReminderEmail?: string;
  gmailConnected: boolean;
  gmailSenderEmail: string | null;
  onConnectGmail: () => Promise<void>;
  pushPermission: NotificationPermission | 'unsupported';
  pushNote: string | null;
  onEnablePush: () => Promise<void>;
  onSendBatchUrgent: () => Promise<void>;
  sendingBatch: boolean;
  onToggleVehicleChannel: (
    vehicle: Vehicle,
    channel: 'email' | 'push',
    enabled: boolean
  ) => Promise<void>;
  onBulkUpdateVehicles: (patch: BulkFleetReminderPatch) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
  onPreviewReminder: (log: ReminderDispatch) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  hasMoreReminders?: boolean;
  onLoadMoreReminders?: () => void;
  canEditFleet?: boolean;
  canDeleteFleet?: boolean;
}

export function NotificationsView({
  vehicles,
  reminders,
  loadingReminders,
  defaultReminderEmail = '',
  gmailConnected,
  gmailSenderEmail,
  onConnectGmail,
  pushPermission,
  pushNote,
  onEnablePush,
  onSendBatchUrgent,
  sendingBatch,
  onToggleVehicleChannel,
  onBulkUpdateVehicles,
  onDeleteReminder,
  onPreviewReminder,
  onSelectVehicle,
  hasMoreReminders = false,
  onLoadMoreReminders,
  canEditFleet = true,
  canDeleteFleet = true,
}: NotificationsViewProps) {
  const normalizedDefaultEmail = normalizeLegacyTestEmail(defaultReminderEmail);
  const [bulkEmail, setBulkEmail] = useState(normalizedDefaultEmail);
  const [bulkDays, setBulkDays] = useState('14');
  const [bulkKm, setBulkKm] = useState('1000');
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  useEffect(() => {
    if (normalizedDefaultEmail && !bulkEmail) {
      setBulkEmail(normalizedDefaultEmail);
    }
  }, [normalizedDefaultEmail, bulkEmail]);

  const activeVehicles = vehicles.filter((v) => v.status !== 'archived');
  const urgentCount = collectFleetDeadlines(vehicles).filter((d) => d.urgency !== 'ok').length;

  const runBulkAction = async (key: string, patch: BulkFleetReminderPatch) => {
    setBulkBusy(key);
    setBulkError(null);
    try {
      await onBulkUpdateVehicles(patch);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Nie udało się zapisać zmian zbiorczych.');
    } finally {
      setBulkBusy(null);
    }
  };

  const formatTimestamp = (ts?: { toDate?: () => Date }) => {
    if (!ts || !ts.toDate) return 'Przed chwilą';
    return new Intl.DateTimeFormat('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(ts.toDate());
  };

  const deliveryLabel = (status: ReminderDispatch['deliveryStatus']) => {
    if (status === 'sent') return 'Wysłano (Gmail)';
    if (status === 'delivered') return 'Dostarczono (Push)';
    if (status === 'preview_logged') return 'Zapisano w dzienniku';
    return 'Błąd wysyłki';
  };

  return (
    <div className="space-y-6">
      {/* Top Control Panel */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[#1D1E20]">
              <BellRing className="w-4 h-4 text-[#E22322]" />
              Powiadomienia Push w przeglądarce
            </div>
            <p className="text-xs text-[#525866] mt-1.5 leading-relaxed">
              Aktywuj powiadomienia systemowe (Service Worker + Web Push VAPID), aby otrzymywać
              natychmiastowe alerty dla każdego wybranego pojazdu floty ADD.
            </p>
            <div className="mt-3 text-xs text-[#374151] space-y-1">
              <div>
                Status uprawnień:{' '}
                <span
                  className={
                    pushPermission === 'granted'
                      ? 'text-emerald-700 font-semibold'
                      : pushPermission === 'denied'
                        ? 'text-[#E22322] font-semibold'
                        : 'text-amber-700 font-semibold'
                  }
                >
                  {pushPermission === 'granted'
                    ? 'Włączone (Przyznano zgodę)'
                    : pushPermission === 'denied'
                      ? 'Zablokowane w przeglądarce'
                      : pushPermission === 'unsupported'
                        ? 'Nieobsługiwane w tej przeglądarce'
                        : 'Wymaga aktywacji'}
                </span>
              </div>
              {pushNote && <p className="text-[#4B5563]">{pushNote}</p>}
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={onEnablePush}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold add-btn-secondary rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5 text-[var(--color-add-red)]" />
              {pushPermission === 'granted'
                ? 'Odśwież subskrypcję Web Push'
                : 'Włącz powiadomienia Push'}
            </button>
          </div>
        </div>

        <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[#1D1E20]">
              <Mail className="w-4 h-4 text-[#E22322]" />
              Wysyłka przypomnień e-mail i Push
            </div>
            <p className="text-xs text-[#525866] mt-1.5 leading-relaxed">
              Wyślij zbiorczo przypomnienia e-mail oraz Push dla wszystkich pilnych i zbliżających
              się terminów zgodnie z indywidualnymi regułami każdego pojazdu.
            </p>
            <div className="mt-3 text-xs text-[#374151] space-y-1">
              <div>
                Konto wysyłkowe Gmail:{' '}
                <span
                  className={
                    gmailConnected
                      ? 'font-mono font-semibold text-emerald-700'
                      : 'font-medium text-amber-700'
                  }
                >
                  {gmailConnected
                    ? gmailSenderEmail || 'Połączono z kontem Google'
                    : 'Niepołączono — kliknij przycisk poniżej'}
                </span>
              </div>
              <div>
                Pilne i zbliżające się terminy w kolejce:{' '}
                <span className="font-mono font-semibold text-[#E22322]">
                  {formatNumberPl(urgentCount)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEditFleet && (
              <button
                type="button"
                disabled={sendingBatch || urgentCount === 0}
                onClick={onSendBatchUrgent}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold add-btn-primary disabled:opacity-40 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingBatch
                  ? 'Wysyłanie przypomnień...'
                  : `Wyślij alerty dla wszystkich pilnych (${formatNumberPl(urgentCount)})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => onConnectGmail()}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium add-btn-secondary rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              {gmailConnected ? 'Zmień konto Google' : 'Połącz Gmail'}
            </button>
          </div>
        </div>
      </section>

      {/* Per-Vehicle Notification Matrix + Bulk Edit Bar */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#1D1E20]">
              Reguły powiadomień dla każdego pojazdu
            </h2>
            <p className="text-xs text-[#525866] mt-0.5">
              Włączaj lub wyłączaj kanały e-mail i Push niezależnie dla każdego samochodu w firmie
              albo zastosuj ustawienia zbiorczo dla całej floty.
            </p>
          </div>
          {activeVehicles.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
              Aktywne pojazdy: {formatNumberPl(activeVehicles.length)}
            </span>
          )}
        </div>

        {/* Compact Bulk Edit Toolbar */}
        {canEditFleet && activeVehicles.length > 0 && (
          <div className="px-6 py-3.5 bg-[#FAFAFB] border-b border-[#E4E5E7] space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D1E20] shrink-0">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#E22322]" />
                <span>Edycja zbiorcza:</span>
              </div>

              {/* Bulk default email */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runBulkAction('email', { driverEmail: bulkEmail });
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="email"
                  value={bulkEmail}
                  onChange={(e) => setBulkEmail(e.target.value)}
                  placeholder="domyslny@add-firma.pl"
                  aria-label="Domyślny adres e-mail dla wszystkich pojazdów"
                  className="h-8 w-48 sm:w-56 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
                <button
                  type="submit"
                  disabled={bulkBusy !== null || !bulkEmail.trim()}
                  className="h-8 px-2.5 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F3F4F6] disabled:opacity-45 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {bulkBusy === 'email' ? 'Zapis...' : 'Ustaw e-mail'}
                </button>
              </form>

              <span className="hidden xl:inline-block h-5 w-px bg-[#E4E5E7]" aria-hidden="true" />

              {/* Bulk thresholds (days / km) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsedDays = Number(bulkDays);
                  const parsedKm = Number(bulkKm);
                  void runBulkAction('thresholds', {
                    reminderDaysBefore: Number.isFinite(parsedDays) ? parsedDays : 14,
                    oilReminderKmBefore: Number.isFinite(parsedKm) ? parsedKm : 1000,
                  });
                }}
                className="flex items-center gap-1.5"
              >
                <label className="inline-flex items-center gap-1 text-xs text-[#4B5563]">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={bulkDays}
                    onChange={(e) => setBulkDays(e.target.value)}
                    aria-label="Wyprzedzenie w dniach dla wszystkich pojazdów"
                    className="h-8 w-16 px-2 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                  <span>dni</span>
                </label>
                <label className="inline-flex items-center gap-1 text-xs text-[#4B5563] ml-1">
                  <input
                    type="number"
                    min={100}
                    max={10000}
                    step={100}
                    value={bulkKm}
                    onChange={(e) => setBulkKm(e.target.value)}
                    aria-label="Próg wymiany oleju w kilometrach dla wszystkich pojazdów"
                    className="h-8 w-20 px-2 text-xs font-mono tabular-nums bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                  <span>km</span>
                </label>
                <button
                  type="submit"
                  disabled={bulkBusy !== null}
                  className="h-8 px-2.5 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F3F4F6] disabled:opacity-45 rounded-md transition-colors whitespace-nowrap cursor-pointer ml-0.5"
                >
                  {bulkBusy === 'thresholds' ? 'Zapis...' : 'Ustaw progi'}
                </button>
              </form>

              <span className="hidden xl:inline-block h-5 w-px bg-[#E4E5E7]" aria-hidden="true" />

              {/* Bulk channel toggles */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-md border border-[#D4D6DA] bg-white overflow-hidden">
                  <span className="px-2 py-1 text-[11px] font-medium text-[#4B5563] bg-[#F6F6F7] border-r border-[#E4E5E7] inline-flex items-center gap-1">
                    <Mail className="w-3 h-3" />
                    E-mail
                  </span>
                  <button
                    type="button"
                    disabled={bulkBusy !== null}
                    onClick={() => void runBulkAction('email-on', { emailReminderEnabled: true })}
                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    title="Włącz alerty e-mail dla wszystkich aktywnych pojazdów"
                  >
                    Włącz
                  </button>
                  <span className="h-4 w-px bg-[#E4E5E7]" aria-hidden="true" />
                  <button
                    type="button"
                    disabled={bulkBusy !== null}
                    onClick={() => void runBulkAction('email-off', { emailReminderEnabled: false })}
                    className="px-2 py-1 text-[11px] font-semibold text-[#4B5563] hover:text-[#E22322] hover:bg-red-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    title="Wyłącz alerty e-mail dla wszystkich aktywnych pojazdów"
                  >
                    Wyłącz
                  </button>
                </div>

                <div className="inline-flex items-center rounded-md border border-[#D4D6DA] bg-white overflow-hidden">
                  <span className="px-2 py-1 text-[11px] font-medium text-[#4B5563] bg-[#F6F6F7] border-r border-[#E4E5E7] inline-flex items-center gap-1">
                    <BellRing className="w-3 h-3" />
                    Push
                  </span>
                  <button
                    type="button"
                    disabled={bulkBusy !== null}
                    onClick={() => void runBulkAction('push-on', { pushReminderEnabled: true })}
                    className="px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    title="Włącz alerty Push dla wszystkich aktywnych pojazdów"
                  >
                    Włącz
                  </button>
                  <span className="h-4 w-px bg-[#E4E5E7]" aria-hidden="true" />
                  <button
                    type="button"
                    disabled={bulkBusy !== null}
                    onClick={() => void runBulkAction('push-off', { pushReminderEnabled: false })}
                    className="px-2 py-1 text-[11px] font-semibold text-[#4B5563] hover:text-[#E22322] hover:bg-red-50 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                    title="Wyłącz alerty Push dla wszystkich aktywnych pojazdów"
                  >
                    Wyłącz
                  </button>
                </div>
              </div>
            </div>

            {bulkError && <p className="text-xs text-[#E22322] font-medium">{bulkError}</p>}
          </div>
        )}

        {vehicles.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#525866]">
            Dodaj pojazdy, aby skonfigurować indywidualne przypomnienia.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E5E7] bg-[#FAFAFB] text-xs font-semibold text-[#525866]">
                  <th className="py-3 px-4 whitespace-nowrap">Pojazd</th>
                  <th className="py-3 px-4 whitespace-nowrap">Odbiorca e-mail</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Wyprzedzenie</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">E-mail</th>
                  <th className="py-3 px-4 text-center whitespace-nowrap">Push</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7] text-xs">
                {vehicles.map((vehicle) => (
                  <tr key={vehicle.id} className="hover:bg-[#FAFAFB]">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectVehicle(vehicle)}
                        className="inline-flex items-center gap-2.5 text-left hover:text-[#E22322] cursor-pointer"
                      >
                        <VehiclePreviewIcon
                          make={vehicle.make}
                          model={vehicle.model}
                          color={vehicle.color}
                          bodyType={vehicle.bodyType}
                          size="sm"
                        />
                        <span className="inline-flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#1D1E20] whitespace-nowrap shrink-0">
                            {vehicle.plateNumber}
                          </span>
                          <span className="text-[#525866]">
                            {vehicle.make} {vehicle.model}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#374151] whitespace-nowrap">
                      {normalizeLegacyTestEmail(vehicle.driverEmail) ||
                        normalizeLegacyTestEmail(vehicle.additionalNotifyEmail) ||
                        '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                      {formatNumberPl(vehicle.reminderDaysBefore)} dni ·{' '}
                      {formatKm(vehicle.oilReminderKmBefore)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <input
                        type="checkbox"
                        disabled={!canEditFleet}
                        aria-label={`Przypomnienia e-mail dla ${vehicle.plateNumber}`}
                        checked={vehicle.emailReminderEnabled}
                        onChange={(e) =>
                          onToggleVehicleChannel(vehicle, 'email', e.target.checked)
                        }
                        className="w-4 h-4 accent-[#E22322] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      />
                    </td>
                    <td className="py-3 px-4 text-center">
                      <input
                        type="checkbox"
                        disabled={!canEditFleet}
                        aria-label={`Powiadomienia push dla ${vehicle.plateNumber}`}
                        checked={vehicle.pushReminderEnabled}
                        onChange={(e) =>
                          onToggleVehicleChannel(vehicle, 'push', e.target.checked)
                        }
                        className="w-4 h-4 accent-[#E22322] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Audit Log of Sent Reminders */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#1D1E20]">
              Dziennik wysłanych przypomnień
            </h2>
            <p className="text-xs text-[#525866] mt-0.5">
              Pełna historia alertów e-mail i Push zapisana w bazie Firestore.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#525866]">
            Wpisów: {formatNumberPl(reminders.length)}
          </span>
        </div>

        {loadingReminders ? (
          <div className="p-6 text-xs text-[#525866]">Ładowanie dziennika...</div>
        ) : reminders.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#525866]">
            Nie wysłano jeszcze żadnego przypomnienia. Użyj przycisków „E-mail” lub „Push” przy
            dowolnym terminie pojazdu.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E5E7]">
            {reminders.map((log) => (
              <div
                key={log.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-[#1D1E20]">
                      {log.channel === 'email' ? 'E-mail' : 'Push'}
                    </span>
                    <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                    <span className="font-mono font-semibold text-[#333333]">
                      {log.vehiclePlate}
                    </span>
                    <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                    <span className="text-[#4B5563]">
                      {getReminderTypeLabel(log.reminderType)}
                    </span>
                    <span aria-hidden="true" className="text-[#9CA3AF]">·</span>
                    <span
                      className={
                        log.deliveryStatus === 'sent' || log.deliveryStatus === 'delivered'
                          ? 'text-emerald-700 font-medium'
                          : log.deliveryStatus === 'failed'
                            ? 'text-[#E22322] font-medium'
                            : 'text-[#4B5563]'
                      }
                    >
                      {deliveryLabel(log.deliveryStatus)}
                    </span>
                  </div>
                  <p className="text-[#1D1E20] font-medium truncate">{log.subject}</p>
                  <p className="text-[#525866] font-mono">
                    Odbiorca: {log.recipient} · Termin: {log.dueDate} · {formatTimestamp(log.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => onPreviewReminder(log)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#333333] border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Podgląd
                  </button>
                  {canDeleteFleet && (
                    <button
                      type="button"
                      onClick={() => onDeleteReminder(log.id)}
                      className="p-1.5 text-[#9CA3AF] hover:text-[#E22322] rounded transition-colors cursor-pointer"
                      aria-label="Usuń wpis z dziennika"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {hasMoreReminders && onLoadMoreReminders && (
              <div className="px-6 py-3 bg-[#FAFAFB] text-center">
                <button
                  type="button"
                  onClick={onLoadMoreReminders}
                  className="px-4 py-1.5 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                >
                  Załaduj starsze powiadomienia
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
