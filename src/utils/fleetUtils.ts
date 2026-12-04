import type {
  DeadlineEvaluation,
  FleetDeadlineItem,
  FuelType,
  ReminderType,
  UrgencyLevel,
  Vehicle,
  VehicleBodyType,
  VehicleFormData,
} from '../types/fleet';

// ============================================================================
// Validation Constants (synchronized verbatim with firebase-blueprint.json)
// ============================================================================

export const PLATE_REGEX = /^[A-Z0-9 -]+$/;
export const DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export interface FleetColorOption {
  hex: string;
  label: string;
}

export const FLEET_COLOR_OPTIONS: FleetColorOption[] = [
  { hex: '#FFFFFF', label: 'Biały' },
  { hex: '#D4D7DD', label: 'Srebrny' },
  { hex: '#5A606B', label: 'Grafitowy' },
  { hex: '#1F2125', label: 'Czarny' },
  { hex: '#E22322', label: 'Czerwony ADD' },
  { hex: '#1E3A8A', label: 'Granatowy' },
  { hex: '#2563EB', label: 'Niebieski' },
  { hex: '#166534', label: 'Zielony' },
  { hex: '#78350F', label: 'Brązowy' },
  { hex: '#D97706', label: 'Złoty' },
];

export const BODY_TYPE_LABELS: Record<VehicleBodyType, string> = {
  auto: 'Automatycznie z modelu',
  sedan: 'Sedan / Liftback',
  kombi: 'Kombi',
  suv: 'SUV / Crossover',
  hatchback: 'Hatchback',
  van: 'Dostawczy / Van',
};

export function resolveVehicleBodyType(
  make: string,
  model: string,
  explicit?: VehicleBodyType
): Exclude<VehicleBodyType, 'auto'> {
  if (explicit && explicit !== 'auto') return explicit;
  const text = `${make} ${model}`.toLowerCase();

  // Vans & commercial vehicles
  if (
    /(transit|sprinter|crafter|master|ducato|boxer|jumper|daily|movano|vivaro|trafic|transporter|caravelle|multivan|caddy|berlingo|partner|rifter|doblo|combo|kangoo|proace|vito|viano|cargo|l1h1|l2h1|l2h2|l3h2|l4h2|furgon|van|bus|doka)/i.test(
      text
    )
  ) {
    return 'van';
  }

  // SUVs & Crossovers
  if (
    /(xc40|xc60|xc90|tiguan|touareg|t-roc|t-cross|taigo|kodiaq|karoq|kamiq|enyaq|rav4|c-hr|highlander|yaris cross|corolla cross|q2|q3|q5|q7|q8|x1|x2|x3|x4|x5|x6|x7|gla|glb|glc|gle|gls|tucson|kona|santa fe|sportage|sorento|niro|stonic|xceed|duster|qashqai|x-trail|juke|kuga|puma|explorer|captur|austral|arkana|koleos|3008|5008|2008|cx-3|cx-30|cx-5|cx-60|outlander|forester|cr-v|hr-v|ateca|arona|tarraco|formentor|grandland|mokka|crossland|suv|crossover|awd|4x4)/i.test(
      text
    )
  ) {
    return 'suv';
  }

  // Station wagons / Kombi
  if (
    /(combi|kombi|variant|touring|avant|estate|wagon|sportstourer|shooting brake| sw\b|alltrack|scout|v60|v90)/i.test(
      text
    )
  ) {
    return 'kombi';
  }

  // Hatchbacks / compact city cars
  if (
    /(golf|polo|fabia|scala|yaris|aygo|clio|megane|corsa|astra|focus|fiesta|ceed|i20|i30|a1|a3|leon|ibiza|208|308|c3|c4|civic|swift|sandero|fabia|micra|mini|500|panda|type r|hatch)/i.test(
      text
    )
  ) {
    return 'hatchback';
  }

  return 'sedan';
}

export function getBrandBadgeCode(make: string): string {
  const clean = make.trim();
  if (!clean) return 'ADD';
  const normalized = clean.toLowerCase();
  const known: Record<string, string> = {
    volkswagen: 'VW',
    vw: 'VW',
    'mercedes-benz': 'MB',
    mercedes: 'MB',
    bmw: 'BMW',
    audi: 'AUDI',
    skoda: 'ŠK',
    škoda: 'ŠK',
    toyota: 'TOY',
    ford: 'FORD',
    volvo: 'VOL',
    opel: 'OPEL',
    renault: 'REN',
    peugeot: 'PEU',
    citroen: 'CIT',
    citroën: 'CIT',
    hyundai: 'HYU',
    kia: 'KIA',
    fiat: 'FIAT',
    iveco: 'IVC',
    dacia: 'DAC',
    seat: 'SEAT',
    cupra: 'CUP',
    mazda: 'MAZ',
    honda: 'HON',
    nissan: 'NIS',
    tesla: 'TSL',
    lexus: 'LEX',
    porsche: 'POR',
  };
  if (known[normalized]) return known[normalized];
  const letters = clean.replace(/[^A-Za-zÀ-ž0-9]/g, '').toUpperCase();
  return letters.slice(0, 3) || 'ADD';
}

export function getColorLabel(hex?: string): string {
  if (!hex) return 'Grafitowy';
  const match = FLEET_COLOR_OPTIONS.find((c) => c.hex.toUpperCase() === hex.toUpperCase());
  return match ? match.label : hex.toUpperCase();
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(baseDate: Date, days: number): string {
  const next = new Date(baseDate);
  next.setDate(next.getDate() + days);
  return formatIsoDate(next);
}

export function addMonthsToIso(isoDate: string, months: number): string {
  const parsed = parseIsoDate(isoDate);
  parsed.setMonth(parsed.getMonth() + months);
  return formatIsoDate(parsed);
}

export function parseIsoDate(isoDate?: string): Date {
  if (!isoDate || typeof isoDate !== 'string') return new Date();
  const parts = isoDate.split('-');
  const y = Number(parts[0]) || new Date().getFullYear();
  const m = Number(parts[1]) || 1;
  const d = Number(parts[2]) || 1;
  return new Date(y, m - 1, d);
}

export function getDaysUntil(isoDate: string): number {
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = parseIsoDate(isoDate);
  const diffMs = target.getTime() - startOfToday.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function formatPlDate(isoDate: string): string {
  if (!isoDate || !DATE_REGEX.test(isoDate)) return '—';
  const date = parseIsoDate(isoDate);
  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatNumberPl(
  value: number,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const minFrac = Math.max(0, options?.minimumFractionDigits ?? 0);
  const maxFrac = Math.max(minFrac, options?.maximumFractionDigits ?? minFrac);
  const fixed = safe.toFixed(maxFrac);
  const [intRaw, fracRaw] = fixed.split('.');
  const sign = intRaw.startsWith('-') ? '-' : '';
  const digits = sign ? intRaw.slice(1) : intRaw;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  if (!fracRaw || maxFrac === 0) {
    return `${sign}${grouped}`;
  }
  let trimmedFrac = fracRaw;
  while (trimmedFrac.length > minFrac && trimmedFrac.endsWith('0')) {
    trimmedFrac = trimmedFrac.slice(0, -1);
  }
  return trimmedFrac.length > 0 ? `${sign}${grouped},${trimmedFrac}` : `${sign}${grouped}`;
}

export function formatKm(km: number): string {
  return `${formatNumberPl(Math.round(km))} km`;
}

export function formatPln(amount: number): string {
  return `${formatNumberPl(Math.round(amount))} zł`;
}

export function getFuelLabel(fuel: FuelType): string {
  const map: Record<FuelType, string> = {
    diesel: 'Diesel',
    benzyna: 'Benzyna',
    hybryda: 'Hybryda',
    elektryczny: 'Elektryczny',
    lpg: 'LPG',
  };
  return map[fuel] || fuel;
}

export function getReminderTypeLabel(type: ReminderType): string {
  const map: Record<ReminderType, string> = {
    oil: 'Wymiana oleju',
    inspection: 'Przegląd techniczny',
    insurance: 'Ubezpieczenie OC/AC',
  };
  return map[type];
}

export function evaluateOilDeadline(vehicle: Vehicle): DeadlineEvaluation {
  const daysRemaining = getDaysUntil(vehicle.oilNextDate);
  const kmRemaining = vehicle.oilNextMileage - vehicle.currentMileage;
  const daysThreshold = vehicle.reminderDaysBefore || 14;
  const kmThreshold = vehicle.oilReminderKmBefore || 1000;

  let urgency: UrgencyLevel = 'ok';
  if (daysRemaining < 0 || kmRemaining <= 0) {
    urgency = 'overdue';
  } else if (daysRemaining <= daysThreshold || kmRemaining <= kmThreshold) {
    urgency = 'warning';
  }

  let summaryText = '';
  if (kmRemaining <= 0 && daysRemaining < 0) {
    summaryText = `Po terminie (${formatNumberPl(Math.abs(daysRemaining))} dni · ${formatKm(Math.abs(kmRemaining))} ponad limit)`;
  } else if (kmRemaining <= 0) {
    summaryText = `Przekroczono przebieg o ${formatKm(Math.abs(kmRemaining))}`;
  } else if (daysRemaining < 0) {
    summaryText = `Po terminie o ${formatNumberPl(Math.abs(daysRemaining))} dni`;
  } else if (daysRemaining === 0) {
    summaryText = `Termin dzisiaj · pozostało ${formatKm(kmRemaining)}`;
  } else if (kmRemaining <= kmThreshold && daysRemaining > daysThreshold) {
    summaryText = `Pozostało ${formatKm(kmRemaining)}`;
  } else {
    summaryText = `Za ${formatNumberPl(daysRemaining)} dni · ${formatKm(kmRemaining)}`;
  }

  return {
    type: 'oil',
    label: 'Wymiana oleju',
    dueDate: vehicle.oilNextDate,
    daysRemaining,
    kmRemaining,
    urgency,
    summaryText,
  };
}

export function evaluateInspectionDeadline(vehicle: Vehicle): DeadlineEvaluation {
  const daysRemaining = getDaysUntil(vehicle.inspectionNextDate);
  const daysThreshold = vehicle.reminderDaysBefore || 14;

  let urgency: UrgencyLevel = 'ok';
  if (daysRemaining < 0) {
    urgency = 'overdue';
  } else if (daysRemaining <= daysThreshold) {
    urgency = 'warning';
  }

  const summaryText =
    daysRemaining < 0
      ? `Po terminie o ${Math.abs(daysRemaining)} dni`
      : daysRemaining === 0
        ? 'Termin dzisiaj'
        : `Za ${daysRemaining} dni`;

  return {
    type: 'inspection',
    label: 'Przegląd techniczny',
    dueDate: vehicle.inspectionNextDate,
    daysRemaining,
    urgency,
    summaryText,
  };
}

export function evaluateInsuranceDeadline(vehicle: Vehicle): DeadlineEvaluation {
  const daysRemaining = getDaysUntil(vehicle.insuranceNextDate);
  const daysThreshold = vehicle.reminderDaysBefore || 14;

  let urgency: UrgencyLevel = 'ok';
  if (daysRemaining < 0) {
    urgency = 'overdue';
  } else if (daysRemaining <= daysThreshold) {
    urgency = 'warning';
  }

  const summaryText =
    daysRemaining < 0
      ? `Polisa wygasła ${Math.abs(daysRemaining)} dni temu`
      : daysRemaining === 0
        ? 'Wygasa dzisiaj'
        : `Za ${daysRemaining} dni`;

  return {
    type: 'insurance',
    label: 'Ubezpieczenie OC/AC',
    dueDate: vehicle.insuranceNextDate,
    daysRemaining,
    urgency,
    summaryText,
  };
}

export function getVehicleWorstUrgency(vehicle: Vehicle): UrgencyLevel {
  const evals = [
    evaluateOilDeadline(vehicle),
    evaluateInspectionDeadline(vehicle),
    evaluateInsuranceDeadline(vehicle),
  ];
  if (evals.some((e) => e.urgency === 'overdue')) return 'overdue';
  if (evals.some((e) => e.urgency === 'warning')) return 'warning';
  return 'ok';
}

export function collectFleetDeadlines(vehicles: Vehicle[]): FleetDeadlineItem[] {
  const items: FleetDeadlineItem[] = [];
  for (const vehicle of vehicles) {
    if (vehicle.status === 'archived') continue;
    items.push({ ...evaluateOilDeadline(vehicle), vehicle });
    items.push({ ...evaluateInspectionDeadline(vehicle), vehicle });
    items.push({ ...evaluateInsuranceDeadline(vehicle), vehicle });
  }
  const rank: Record<UrgencyLevel, number> = { overdue: 0, warning: 1, ok: 2 };
  return items.sort((a, b) => {
    if (rank[a.urgency] !== rank[b.urgency]) {
      return rank[a.urgency] - rank[b.urgency];
    }
    return a.daysRemaining - b.daysRemaining;
  });
}

// ============================================================================
// Defensive Payload Sanitization (strictly matches firebase-blueprint.json)
// ============================================================================

export function sanitizeVehicleForm(raw: VehicleFormData): VehicleFormData {
  const plate = raw.plateNumber
    .toUpperCase()
    .replace(/[^A-Z0-9 -]/g, '')
    .trim()
    .slice(0, 20);

  const clampNum = (n: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(n) ? Math.round(n) : min));

  const safeDate = (d: string, fallback: string) => (DATE_REGEX.test(d) ? d : fallback);
  const today = formatIsoDate(new Date());
  const nextYear = addDays(new Date(), 365);

  const safeEmail = (e: string) => {
    const trimmed = e.trim().slice(0, 160);
    return trimmed && EMAIL_REGEX.test(trimmed) ? trimmed : '';
  };

  const oilLastMileage = clampNum(raw.oilLastMileage, 0, 2000000);
  const oilIntervalKm = clampNum(raw.oilIntervalKm, 1000, 100000);
  const oilNextMileage = clampNum(
    raw.oilNextMileage > 0 ? raw.oilNextMileage : oilLastMileage + oilIntervalKm,
    0,
    2500000
  );

  const safeColor =
    raw.color && HEX_COLOR_REGEX.test(raw.color.trim()) ? raw.color.trim().toUpperCase() : '#5A606B';
  const allowedBodies: VehicleBodyType[] = ['auto', 'sedan', 'kombi', 'suv', 'hatchback', 'van'];
  const safeBodyType: VehicleBodyType =
    raw.bodyType && allowedBodies.includes(raw.bodyType) ? raw.bodyType : 'auto';

  return {
    plateNumber: plate.length >= 2 ? plate : 'ADD 001',
    make: raw.make.trim().slice(0, 60) || 'Marka',
    model: raw.model.trim().slice(0, 80) || 'Model',
    year: clampNum(raw.year, 1980, 2035),
    vin: raw.vin.toUpperCase().trim().slice(0, 25),
    fuelType: raw.fuelType,
    color: safeColor,
    bodyType: safeBodyType,
    driverName: raw.driverName.trim().slice(0, 100),
    driverEmail: safeEmail(raw.driverEmail),
    department: raw.department.trim().slice(0, 80),
    currentMileage: clampNum(raw.currentMileage, 0, 2000000),
    oilLastDate: safeDate(raw.oilLastDate, today),
    oilNextDate: safeDate(raw.oilNextDate, nextYear),
    oilLastMileage,
    oilIntervalKm,
    oilNextMileage,
    inspectionLastDate: safeDate(raw.inspectionLastDate, today),
    inspectionNextDate: safeDate(raw.inspectionNextDate, nextYear),
    inspectionStation: raw.inspectionStation.trim().slice(0, 120),
    insuranceProvider: raw.insuranceProvider.trim().slice(0, 100),
    insurancePolicyNumber: raw.insurancePolicyNumber.trim().slice(0, 80),
    insuranceScope: raw.insuranceScope.trim().slice(0, 60),
    insuranceStartDate: safeDate(raw.insuranceStartDate, today),
    insuranceNextDate: safeDate(raw.insuranceNextDate, nextYear),
    insuranceCostPln: clampNum(raw.insuranceCostPln, 0, 500000),
    emailReminderEnabled: Boolean(raw.emailReminderEnabled),
    pushReminderEnabled: Boolean(raw.pushReminderEnabled),
    reminderDaysBefore: clampNum(raw.reminderDaysBefore, 1, 90),
    oilReminderKmBefore: clampNum(raw.oilReminderKmBefore, 100, 10000),
    additionalNotifyEmail: safeEmail(raw.additionalNotifyEmail),
    status: raw.status,
    notes: raw.notes.trim().slice(0, 1000),
  };
}

export function createEmptyVehicleForm(defaultEmail: string): VehicleFormData {
  const today = new Date();
  const todayIso = formatIsoDate(today);
  const plusYear = addDays(today, 365);

  return {
    plateNumber: '',
    make: '',
    model: '',
    year: today.getFullYear(),
    vin: '',
    fuelType: 'diesel',
    color: '#FFFFFF',
    bodyType: 'auto',
    driverName: '',
    driverEmail: defaultEmail,
    department: 'Dział Handlowy',
    currentMileage: 45000,
    oilLastDate: todayIso,
    oilNextDate: plusYear,
    oilLastMileage: 45000,
    oilIntervalKm: 15000,
    oilNextMileage: 60000,
    inspectionLastDate: todayIso,
    inspectionNextDate: plusYear,
    inspectionStation: 'OSKP Warszawa',
    insuranceProvider: 'PZU',
    insurancePolicyNumber: '',
    insuranceScope: 'OC + AC + NNW + Assistance',
    insuranceStartDate: todayIso,
    insuranceNextDate: plusYear,
    insuranceCostPln: 3400,
    emailReminderEnabled: true,
    pushReminderEnabled: true,
    reminderDaysBefore: 14,
    oilReminderKmBefore: 1000,
    additionalNotifyEmail: defaultEmail,
    status: 'active',
    notes: '',
  };
}

export function buildSampleAddFleet(userEmail: string): VehicleFormData[] {
  const now = new Date();
  return [
    {
      plateNumber: 'WA 8421K',
      make: 'Škoda',
      model: 'Octavia Combi 2.0 TDI',
      year: 2023,
      vin: 'TMBJJ7NX6PY048219',
      fuelType: 'diesel',
      color: '#FFFFFF',
      bodyType: 'kombi',
      driverName: 'Marek Kowalski',
      driverEmail: userEmail,
      department: 'Dział Handlowy',
      currentMileage: 119650,
      oilLastDate: addDays(now, -340),
      oilNextDate: addDays(now, 8),
      oilLastMileage: 105000,
      oilIntervalKm: 15000,
      oilNextMileage: 120000,
      inspectionLastDate: addDays(now, -320),
      inspectionNextDate: addDays(now, 45),
      inspectionStation: 'OSKP Mokotów',
      insuranceProvider: 'PZU',
      insurancePolicyNumber: 'PZU/FL/2026/88412',
      insuranceScope: 'OC + AC + NNW + Assistance',
      insuranceStartDate: addDays(now, -210),
      insuranceNextDate: addDays(now, 155),
      insuranceCostPln: 3890,
      emailReminderEnabled: true,
      pushReminderEnabled: true,
      reminderDaysBefore: 14,
      oilReminderKmBefore: 1000,
      additionalNotifyEmail: userEmail,
      status: 'active',
      notes: 'Opony zimowe założone w listopadzie. Rezerwacja serwisu olejowego w ASO.',
    },
    {
      plateNumber: 'KR 4092T',
      make: 'Volkswagen',
      model: 'Passat Variant 2.0 TDI',
      year: 2022,
      vin: 'WVWZZZ3CZNE021944',
      fuelType: 'diesel',
      color: '#5A606B',
      bodyType: 'kombi',
      driverName: 'Anna Nowak',
      driverEmail: userEmail,
      department: 'Zarząd',
      currentMileage: 94200,
      oilLastDate: addDays(now, -180),
      oilNextDate: addDays(now, 185),
      oilLastMileage: 85000,
      oilIntervalKm: 15000,
      oilNextMileage: 100000,
      inspectionLastDate: addDays(now, -369),
      inspectionNextDate: addDays(now, -4),
      inspectionStation: 'SKP Kraków Południe',
      insuranceProvider: 'Allianz',
      insurancePolicyNumber: 'ALZ-994120-PL',
      insuranceScope: 'OC + AC + NNW + Auto Zastępcze',
      insuranceStartDate: addDays(now, -356),
      insuranceNextDate: addDays(now, 9),
      insuranceCostPln: 4620,
      emailReminderEnabled: true,
      pushReminderEnabled: true,
      reminderDaysBefore: 14,
      oilReminderKmBefore: 1500,
      additionalNotifyEmail: userEmail,
      status: 'active',
      notes: 'Pilne badanie okresowe oraz odnowienie pakietu flotowego Allianz.',
    },
    {
      plateNumber: 'GD 7718E',
      make: 'Ford',
      model: 'Transit Custom L2H1',
      year: 2021,
      vin: 'WF0YXXTTGYMA51029',
      fuelType: 'diesel',
      color: '#E22322',
      bodyType: 'van',
      driverName: 'Piotr Zieliński',
      driverEmail: userEmail,
      department: 'Serwis Terenowy',
      currentMileage: 166400,
      oilLastDate: addDays(now, -372),
      oilNextDate: addDays(now, -7),
      oilLastMileage: 150000,
      oilIntervalKm: 15000,
      oilNextMileage: 165000,
      inspectionLastDate: addDays(now, -250),
      inspectionNextDate: addDays(now, 115),
      inspectionStation: 'OSKP Gdańsk Oliwa',
      insuranceProvider: 'Ergo Hestia',
      insurancePolicyNumber: 'EH/7712/2026',
      insuranceScope: 'OC + AC + NNW + Assistance Cargo',
      insuranceStartDate: addDays(now, -90),
      insuranceNextDate: addDays(now, 275),
      insuranceCostPln: 4150,
      emailReminderEnabled: true,
      pushReminderEnabled: true,
      reminderDaysBefore: 21,
      oilReminderKmBefore: 1500,
      additionalNotifyEmail: userEmail,
      status: 'service',
      notes: 'Przekroczony interwał olejowy — zaplanowany przegląd filtrowo-olejowy + klocki tył.',
    },
    {
      plateNumber: 'PO 5129M',
      make: 'Toyota',
      model: 'Corolla Touring Sports 1.8 Hybrid',
      year: 2024,
      vin: 'SB1Z93BE00E312809',
      fuelType: 'hybryda',
      color: '#D4D7DD',
      bodyType: 'kombi',
      driverName: 'Katarzyna Wiśniewska',
      driverEmail: userEmail,
      department: 'Dział Handlowy',
      currentMileage: 44100,
      oilLastDate: addDays(now, -240),
      oilNextDate: addDays(now, 125),
      oilLastMileage: 30000,
      oilIntervalKm: 15000,
      oilNextMileage: 45000,
      inspectionLastDate: addDays(now, -120),
      inspectionNextDate: addDays(now, 245),
      inspectionStation: 'ASO Toyota Poznań',
      insuranceProvider: 'Warta',
      insurancePolicyNumber: 'WRT/2026/51290',
      insuranceScope: 'OC + AC + NNW + Szyby',
      insuranceStartDate: addDays(now, -354),
      insuranceNextDate: addDays(now, 11),
      insuranceCostPln: 3250,
      emailReminderEnabled: true,
      pushReminderEnabled: true,
      reminderDaysBefore: 14,
      oilReminderKmBefore: 1000,
      additionalNotifyEmail: userEmail,
      status: 'active',
      notes: 'Zbliża się przegląd 45 000 km oraz przedłużenie polisy Warta.',
    },
    {
      plateNumber: 'DW 3304N',
      make: 'Volvo',
      model: 'XC60 B4 AWD',
      year: 2024,
      vin: 'YV1UZK5VCM1784301',
      fuelType: 'hybryda',
      color: '#1F2125',
      bodyType: 'suv',
      driverName: 'Tomasz Kamiński',
      driverEmail: userEmail,
      department: 'Zarząd',
      currentMileage: 28400,
      oilLastDate: addDays(now, -95),
      oilNextDate: addDays(now, 270),
      oilLastMileage: 20000,
      oilIntervalKm: 15000,
      oilNextMileage: 35000,
      inspectionLastDate: addDays(now, -160),
      inspectionNextDate: addDays(now, 205),
      inspectionStation: 'OSKP Wrocław Bielany',
      insuranceProvider: 'PZU',
      insurancePolicyNumber: 'PZU/VIP/2026/3304',
      insuranceScope: 'OC + AC + NNW + GAP',
      insuranceStartDate: addDays(now, -140),
      insuranceNextDate: addDays(now, 225),
      insuranceCostPln: 6480,
      emailReminderEnabled: true,
      pushReminderEnabled: false,
      reminderDaysBefore: 30,
      oilReminderKmBefore: 2000,
      additionalNotifyEmail: userEmail,
      status: 'active',
      notes: 'Wszystkie terminy aktualne. Pakiet serwisowy ASO aktywny.',
    },
    {
      plateNumber: 'WR 9045C',
      make: 'Mercedes-Benz',
      model: 'Sprinter 317 CDI',
      year: 2023,
      vin: 'W1V9076331P449812',
      fuelType: 'diesel',
      color: '#1E3A8A',
      bodyType: 'van',
      driverName: 'Łukasz Lewandowski',
      driverEmail: userEmail,
      department: 'Logistyka',
      currentMileage: 132500,
      oilLastDate: addDays(now, -110),
      oilNextDate: addDays(now, 255),
      oilLastMileage: 120000,
      oilIntervalKm: 20000,
      oilNextMileage: 140000,
      inspectionLastDate: addDays(now, -352),
      inspectionNextDate: addDays(now, 13),
      inspectionStation: 'OSKP Radom Północ',
      insuranceProvider: 'Ergo Hestia',
      insurancePolicyNumber: 'EH/LOG/2026/9045',
      insuranceScope: 'OC + AC + NNW + Assistance EU',
      insuranceStartDate: addDays(now, -200),
      insuranceNextDate: addDays(now, 165),
      insuranceCostPln: 5320,
      emailReminderEnabled: true,
      pushReminderEnabled: true,
      reminderDaysBefore: 14,
      oilReminderKmBefore: 2000,
      additionalNotifyEmail: userEmail,
      status: 'active',
      notes: 'Trasy międzynarodowe — wymagane ważne badanie techniczne przed wyjazdem.',
    },
  ];
}

export function exportFleetToCsv(
  vehicles: Vehicle[],
  options?: { canViewFleetCosts?: boolean }
): void {
  const showCosts = Boolean(options?.canViewFleetCosts);
  const headers = [
    'Nr rejestracyjny',
    'Marka',
    'Model',
    'Rok',
    'Kierowca',
    'E-mail kierowcy',
    'Dział',
    'Przebieg (km)',
    'Nast. wymiana oleju (data)',
    'Nast. wymiana oleju (km)',
    'Nast. przegląd techniczny',
    'Ubezpieczyciel',
    'Nr polisy',
    'Koniec ubezpieczenia',
    ...(showCosts ? ['Koszt polisy (PLN)'] : []),
    'Alerty e-mail',
    'Alerty push',
  ];

  const escapeCell = (val: string | number | boolean) => {
    const str = String(val ?? '');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = vehicles.map((v) => [
    v.plateNumber,
    v.make,
    v.model,
    v.year,
    v.driverName,
    v.driverEmail,
    v.department,
    v.currentMileage,
    v.oilNextDate,
    v.oilNextMileage,
    v.inspectionNextDate,
    v.insuranceProvider,
    v.insurancePolicyNumber,
    v.insuranceNextDate,
    ...(showCosts ? [v.insuranceCostPln] : []),
    v.emailReminderEnabled ? 'TAK' : 'NIE',
    v.pushReminderEnabled ? 'TAK' : 'NIE',
  ]);

  const csvContent =
    '\uFEFF' + [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ADD_Panel_Flota_${formatIsoDate(new Date())}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ============================================================================
// RFC-5545 iCalendar (.ics) Export for Google Calendar / Outlook / Apple
// ============================================================================

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function buildIcsEventBlock(item: FleetDeadlineItem): string {
  const dateCompact = item.dueDate.replace(/-/g, '');
  const nextDayCompact = addDays(parseIsoDate(item.dueDate), 1).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const uid = `add-flota-${item.vehicle.id}-${item.type}-${dateCompact}@add-flota`;

  const summary = `[ADD Panel · Flota] ${item.label} — ${item.vehicle.plateNumber}`;
  const descriptionParts = [
    `Pojazd: ${item.vehicle.make} ${item.vehicle.model} (${item.vehicle.plateNumber})`,
    `Kierowca: ${item.vehicle.driverName || 'Nieprzypisany'}`,
    `Dział: ${item.vehicle.department || '—'}`,
    `Status: ${item.summaryText}`,
  ];
  if (item.type === 'oil') {
    descriptionParts.push(
      `Przebieg: ${formatKm(item.vehicle.currentMileage)} / Limit: ${formatKm(item.vehicle.oilNextMileage)}`
    );
  } else if (item.type === 'inspection' && item.vehicle.inspectionStation) {
    descriptionParts.push(`Stacja OSKP: ${item.vehicle.inspectionStation}`);
  } else if (item.type === 'insurance') {
    descriptionParts.push(
      `Polisa: ${item.vehicle.insuranceProvider || '—'} ${item.vehicle.insurancePolicyNumber || ''} (${item.vehicle.insuranceScope || 'OC/AC'})`
    );
  }

  const triggerDays = Math.max(1, item.vehicle.reminderDaysBefore || 14);

  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${dateCompact}`,
    `DTEND;VALUE=DATE:${nextDayCompact}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(summary)}`,
    `TRIGGER:-P${triggerDays}D`,
    'END:VALARM',
    'END:VEVENT',
  ].join('\r\n');
}

function triggerIcsDownload(events: FleetDeadlineItem[], filename: string): void {
  if (events.length === 0) return;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ADD Panel//Moduł Flota//PL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events.map(buildIcsEventBlock),
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadDeadlineIcs(item: FleetDeadlineItem): void {
  const safePlate = item.vehicle.plateNumber.replace(/\s+/g, '_');
  triggerIcsDownload([item], `ADD_Panel_Flota_${safePlate}_${item.type}_${item.dueDate}.ics`);
}

export function downloadMonthDeadlinesIcs(
  items: FleetDeadlineItem[],
  year: number,
  monthIndex: number
): void {
  const mm = String(monthIndex + 1).padStart(2, '0');
  triggerIcsDownload(items, `ADD_Panel_Flota_Terminarz_${year}-${mm}.ics`);
}

