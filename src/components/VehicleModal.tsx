import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  FuelType,
  Vehicle,
  VehicleBodyType,
  VehicleFormData,
  VehicleStatus,
} from '../types/fleet';
import {
  BODY_TYPE_LABELS,
  createEmptyVehicleForm,
  EMAIL_REGEX,
  FLEET_COLOR_OPTIONS,
  getColorLabel,
  PLATE_REGEX,
  resolveVehicleBodyType,
} from '../utils/fleetUtils';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';

interface VehicleModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (data: VehicleFormData) => Promise<void>;
  initialVehicle?: Vehicle | null;
  defaultEmail: string;
  canViewFleetCosts?: boolean;
}

type ModalTab = 'general' | 'deadlines' | 'reminders';

export function VehicleModal({
  open,
  onClose,
  onSave,
  initialVehicle,
  defaultEmail,
  canViewFleetCosts = true,
}: VehicleModalProps) {
  const [tab, setTab] = useState<ModalTab>('general');
  const [form, setForm] = useState<VehicleFormData>(() => createEmptyVehicleForm(defaultEmail));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab('general');
    setError(null);
    if (initialVehicle) {
      const { id: _id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = initialVehicle;
      setForm(rest);
    } else {
      setForm(createEmptyVehicleForm(defaultEmail));
    }
  }, [open, initialVehicle, defaultEmail]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateField = <K extends keyof VehicleFormData>(key: K, value: VehicleFormData[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'oilLastMileage' || key === 'oilIntervalKm') {
        const lastKm = key === 'oilLastMileage' ? Number(value) : prev.oilLastMileage;
        const interval = key === 'oilIntervalKm' ? Number(value) : prev.oilIntervalKm;
        if (Number.isFinite(lastKm) && Number.isFinite(interval)) {
          next.oilNextMileage = lastKm + interval;
        }
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedPlate = form.plateNumber.toUpperCase().trim();
    if (normalizedPlate.length < 2 || !PLATE_REGEX.test(normalizedPlate)) {
      setTab('general');
      setError('Podaj poprawny numer rejestracyjny (np. WA 8421K — wielkie litery, cyfry, spacje lub myślnik).');
      return;
    }
    if (!form.make.trim() || !form.model.trim()) {
      setTab('general');
      setError('Podaj markę oraz model pojazdu.');
      return;
    }
    if (form.driverEmail.trim() && !EMAIL_REGEX.test(form.driverEmail.trim())) {
      setTab('general');
      setError('Podaj poprawny adres e-mail kierowcy lub pozostaw pole puste.');
      return;
    }
    if (form.additionalNotifyEmail.trim() && !EMAIL_REGEX.test(form.additionalNotifyEmail.trim())) {
      setTab('reminders');
      setError('Podaj poprawny dodatkowy adres e-mail (DW) lub pozostaw pole puste.');
      return;
    }

    setSaving(true);
    try {
      await onSave({ ...form, plateNumber: normalizedPlate });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać pojazdu.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] focus:ring-1 focus:ring-[#E22322]';
  const labelClass = 'block text-xs font-medium text-[#4B5563] mb-1.5';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initialVehicle ? 'Edytuj pojazd' : 'Dodaj nowy pojazd'}
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1D1E20]">
              {initialVehicle ? `Edycja pojazdu · ${initialVehicle.plateNumber}` : 'Dodaj pojazd do floty ADD'}
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Uzupełnij dane techniczne, terminy serwisowe oraz indywidualne reguły powiadomień.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md cursor-pointer"
            aria-label="Zamknij"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-6 pt-3 pb-3 bg-[#F6F6F7] border-b border-[#E4E5E7] flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'general', label: '1. Pojazd i kierowca' },
              { id: 'deadlines', label: '2. Olej, przegląd i polisa' },
              { id: 'reminders', label: '3. Przypomnienia e-mail i push' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-[#333333] text-white'
                  : 'text-[#4B5563] hover:text-[#1D1E20] hover:bg-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {error && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {error}
              </div>
            )}

            {tab === 'general' && (
              <div className="space-y-5">
                {/* Live Car Preview Strip */}
                <div className="p-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <VehiclePreviewIcon
                    make={form.make}
                    model={form.model}
                    color={form.color}
                    bodyType={form.bodyType}
                    size="lg"
                    showBrandTag
                  />
                  <div className="text-left sm:text-right min-w-0">
                    <p className="font-mono text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                      {form.plateNumber || 'NR REJESTRACYJNY'}
                    </p>
                    <p className="text-xs text-[#4B5563] truncate mt-0.5">
                      {form.make || 'Marka'} {form.model || 'Model'} · {form.year}
                    </p>
                    <p className="text-[11px] text-[#525866] mt-1">
                      Podgląd aktualizuje się automatycznie wg marki, modelu i koloru.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>Nr rejestracyjny *</label>
                    <input
                      type="text"
                      required
                      maxLength={20}
                      placeholder="np. WA 8421K"
                      value={form.plateNumber}
                      onChange={(e) => updateField('plateNumber', e.target.value.toUpperCase())}
                      className={`${inputClass} font-mono uppercase`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Marka *</label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      placeholder="np. Škoda"
                      value={form.make}
                      onChange={(e) => updateField('make', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Model *</label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      placeholder="np. Octavia Combi 2.0 TDI"
                      value={form.model}
                      onChange={(e) => updateField('model', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                {/* Color & Body Type Selection */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-[#4B5563]">
                        Kolor lakieru
                      </label>
                      <span className="text-xs text-[#6B7280] font-mono">
                        {getColorLabel(form.color)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {FLEET_COLOR_OPTIONS.map((swatch) => {
                        const selected =
                          (form.color || '#5A606B').toUpperCase() === swatch.hex.toUpperCase();
                        return (
                          <button
                            key={swatch.hex}
                            type="button"
                            onClick={() => updateField('color', swatch.hex)}
                            title={swatch.label}
                            aria-label={`Kolor ${swatch.label}`}
                            aria-pressed={selected}
                            className={`w-7 h-7 rounded-full border transition-transform cursor-pointer ${
                              selected
                                ? 'ring-2 ring-offset-2 ring-[#E22322] border-[#1D1E20] scale-105'
                                : 'border-[#9CA3AF]/70 hover:scale-105'
                            }`}
                            style={{ backgroundColor: swatch.hex }}
                          />
                        );
                      })}
                      <label
                        className="inline-flex items-center gap-1.5 h-7 px-2 text-[11px] font-medium text-[#4B5563] border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
                        title="Wybierz własny kolor lakieru"
                      >
                        <input
                          type="color"
                          value={form.color || '#5A606B'}
                          onChange={(e) => updateField('color', e.target.value.toUpperCase())}
                          className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                        />
                        <span>Inny</span>
                      </label>
                    </div>
                  </div>

                  <div className="sm:col-span-5">
                    <label className={labelClass}>
                      Typ nadwozia{' '}
                      <span className="text-[#9CA3AF] font-normal">
                        ({BODY_TYPE_LABELS[resolveVehicleBodyType(form.make, form.model, form.bodyType)]})
                      </span>
                    </label>
                    <select
                      value={form.bodyType || 'auto'}
                      onChange={(e) => updateField('bodyType', e.target.value as VehicleBodyType)}
                      className={inputClass}
                    >
                      {(Object.keys(BODY_TYPE_LABELS) as VehicleBodyType[]).map((bt) => (
                        <option key={bt} value={bt}>
                          {BODY_TYPE_LABELS[bt]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div>
                    <label className={labelClass}>Rocznik</label>
                    <input
                      type="number"
                      min={1980}
                      max={2035}
                      value={form.year}
                      onChange={(e) => updateField('year', Number(e.target.value))}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Paliwo</label>
                    <select
                      value={form.fuelType}
                      onChange={(e) => updateField('fuelType', e.target.value as FuelType)}
                      className={inputClass}
                    >
                      <option value="diesel">Diesel</option>
                      <option value="benzyna">Benzyna</option>
                      <option value="hybryda">Hybryda</option>
                      <option value="elektryczny">Elektryczny</option>
                      <option value="lpg">LPG</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Aktualny przebieg (km)</label>
                    <input
                      type="number"
                      min={0}
                      max={2000000}
                      value={form.currentMileage}
                      onChange={(e) => updateField('currentMileage', Number(e.target.value))}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Status operacyjny</label>
                    <select
                      value={form.status}
                      onChange={(e) => updateField('status', e.target.value as VehicleStatus)}
                      className={inputClass}
                    >
                      <option value="active">Aktywny</option>
                      <option value="service">W serwisie</option>
                      <option value="archived">Zarchiwizowany</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>Numer VIN</label>
                    <input
                      type="text"
                      maxLength={25}
                      placeholder="17 znaków VIN"
                      value={form.vin}
                      onChange={(e) => updateField('vin', e.target.value.toUpperCase())}
                      className={`${inputClass} font-mono uppercase`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Dział firmy</label>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="np. Dział Handlowy, Serwis, Zarząd"
                      value={form.department}
                      onChange={(e) => updateField('department', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E4E5E7]">
                  <div>
                    <label className={labelClass}>Przypisany kierowca</label>
                    <input
                      type="text"
                      maxLength={100}
                      placeholder="Imię i nazwisko"
                      value={form.driverName}
                      onChange={(e) => updateField('driverName', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>E-mail kierowcy (do przypomnień)</label>
                    <input
                      type="email"
                      maxLength={160}
                      placeholder="kierowca@add-firma.pl"
                      value={form.driverEmail}
                      onChange={(e) => updateField('driverEmail', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Notatki serwisowe</label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    placeholder="Dodatkowe uwagi (np. opony, leasing, karta paliwowa)..."
                    value={form.notes}
                    onChange={(e) => updateField('notes', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] focus:ring-1 focus:ring-[#E22322]"
                  />
                </div>
              </div>
            )}

            {tab === 'deadlines' && (
              <div className="space-y-6">
                {/* Oil Change */}
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#1D1E20] mb-3">
                    Wymiana oleju i filtrów
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelClass}>Ostatnia wymiana (data)</label>
                      <input
                        type="date"
                        value={form.oilLastDate}
                        onChange={(e) => updateField('oilLastDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Następna wymiana (data) *</label>
                      <input
                        type="date"
                        required
                        value={form.oilNextDate}
                        onChange={(e) => updateField('oilNextDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Interwał (km)</label>
                      <input
                        type="number"
                        min={1000}
                        max={100000}
                        step={1000}
                        value={form.oilIntervalKm}
                        onChange={(e) => updateField('oilIntervalKm', Number(e.target.value))}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Przebieg przy ostatniej wymianie</label>
                      <input
                        type="number"
                        min={0}
                        max={2000000}
                        value={form.oilLastMileage}
                        onChange={(e) => updateField('oilLastMileage', Number(e.target.value))}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Limit przebiegu następnej wymiany (km)</label>
                      <input
                        type="number"
                        min={0}
                        max={2500000}
                        value={form.oilNextMileage}
                        onChange={(e) => updateField('oilNextMileage', Number(e.target.value))}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                </div>

                {/* Inspection */}
                <div className="pt-5 border-t border-[#E4E5E7]">
                  <h3 className="font-display text-sm font-semibold text-[#1D1E20] mb-3">
                    Przegląd techniczny (Badanie okresowe)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelClass}>Data ostatniego badania</label>
                      <input
                        type="date"
                        value={form.inspectionLastDate}
                        onChange={(e) => updateField('inspectionLastDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Termin następnego przeglądu *</label>
                      <input
                        type="date"
                        required
                        value={form.inspectionNextDate}
                        onChange={(e) => updateField('inspectionNextDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Stacja diagnostyczna (OSKP)</label>
                      <input
                        type="text"
                        maxLength={120}
                        placeholder="np. OSKP Mokotów"
                        value={form.inspectionStation}
                        onChange={(e) => updateField('inspectionStation', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>

                {/* Insurance */}
                <div className="pt-5 border-t border-[#E4E5E7]">
                  <h3 className="font-display text-sm font-semibold text-[#1D1E20] mb-3">
                    Ubezpieczenie komunikacyjne (OC / AC)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelClass}>Towarzystwo ubezpieczeniowe</label>
                      <input
                        type="text"
                        maxLength={100}
                        placeholder="np. PZU, Warta, Allianz"
                        value={form.insuranceProvider}
                        onChange={(e) => updateField('insuranceProvider', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Numer polisy</label>
                      <input
                        type="text"
                        maxLength={80}
                        placeholder="np. PZU/FL/2026/001"
                        value={form.insurancePolicyNumber}
                        onChange={(e) => updateField('insurancePolicyNumber', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Zakres ochrony</label>
                      <input
                        type="text"
                        maxLength={60}
                        placeholder="OC + AC + NNW + Assistance"
                        value={form.insuranceScope}
                        onChange={(e) => updateField('insuranceScope', e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Początek polisy</label>
                      <input
                        type="date"
                        value={form.insuranceStartDate}
                        onChange={(e) => updateField('insuranceStartDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Koniec polisy (termin odnowienia) *</label>
                      <input
                        type="date"
                        required
                        value={form.insuranceNextDate}
                        onChange={(e) => updateField('insuranceNextDate', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    {canViewFleetCosts && (
                      <div>
                        <label className={labelClass}>Składka roczna (PLN)</label>
                        <input
                          type="number"
                          min={0}
                          max={500000}
                          value={form.insuranceCostPln}
                          onChange={(e) => updateField('insuranceCostPln', Number(e.target.value))}
                          className={`${inputClass} font-mono tabular-nums`}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'reminders' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex items-start gap-3 p-4 border border-[#E4E5E7] rounded-md cursor-pointer hover:bg-[#F6F6F7] transition-colors">
                    <input
                      type="checkbox"
                      checked={form.emailReminderEnabled}
                      onChange={(e) => updateField('emailReminderEnabled', e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#E22322]"
                    />
                    <div>
                      <span className="block text-sm font-semibold text-[#1D1E20]">
                        Przypomnienia e-mail dla tego pojazdu
                      </span>
                      <span className="block text-xs text-[#6B7280] mt-1">
                        Wysyłaj powiadomienia e-mail do kierowcy i opiekuna floty przed upływem
                        terminu oleju, przeglądu lub polisy.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 p-4 border border-[#E4E5E7] rounded-md cursor-pointer hover:bg-[#F6F6F7] transition-colors">
                    <input
                      type="checkbox"
                      checked={form.pushReminderEnabled}
                      onChange={(e) => updateField('pushReminderEnabled', e.target.checked)}
                      className="mt-1 w-4 h-4 accent-[#E22322]"
                    />
                    <div>
                      <span className="block text-sm font-semibold text-[#1D1E20]">
                        Powiadomienia Push dla tego pojazdu
                      </span>
                      <span className="block text-xs text-[#6B7280] mt-1">
                        Wyświetlaj systemowe alerty Push w przeglądarce dla pilnych zdarzeń tego
                        samochodu.
                      </span>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>Wyprzedzenie przypomnienia (dni przed terminem)</label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={form.reminderDaysBefore}
                      onChange={(e) => updateField('reminderDaysBefore', Number(e.target.value))}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Próg alarmowy wymiany oleju (km przed limitem)</label>
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      step={100}
                      value={form.oilReminderKmBefore}
                      onChange={(e) => updateField('oilReminderKmBefore', Number(e.target.value))}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>Dodatkowy odbiorca e-mail (DW / opiekun floty)</label>
                  <input
                    type="email"
                    maxLength={160}
                    placeholder="opiekun.floty@add-firma.pl"
                    value={form.additionalNotifyEmail}
                    onChange={(e) => updateField('additionalNotifyEmail', e.target.value)}
                    className={inputClass}
                  />
                  <p className="text-xs text-[#6B7280] mt-1.5">
                    Oprócz kierowcy ({form.driverEmail || 'brak adresu'}) kopię przypomnienia otrzyma
                    wskazany adres firmowy.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-[#F6F6F7] border-t border-[#E4E5E7] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {tab !== 'general' && (
                <button
                  type="button"
                  onClick={() => setTab(tab === 'reminders' ? 'deadlines' : 'general')}
                  className="px-3.5 py-2 text-xs font-medium text-[#333333] hover:text-[#1D1E20] cursor-pointer"
                >
                  Wstecz
                </button>
              )}
              {tab !== 'reminders' && (
                <button
                  type="button"
                  onClick={() => setTab(tab === 'general' ? 'deadlines' : 'reminders')}
                  className="px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  Dalej
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-sm font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {saving
                  ? 'Zapisywanie...'
                  : initialVehicle
                    ? 'Zapisz zmiany'
                    : 'Dodaj pojazd'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
