import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Building2,
  Calendar,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  List,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { parseSupportEmailWithAi } from '../services/supportAiService';
import type {
  CompanyRecord,
  SupportBillingMode,
  SupportCategory,
  SupportClient,
  SupportLog,
  SupportLogFormData,
  SupportLogStatus,
} from '../types/admin';
import {
  downloadSupportLogIcs,
  exportSupportLogsCsv,
  formatHourOption,
  formatHours,
  getCurrentMonthKey,
  getCurrentRoundedStartHour,
  getMeetingPlatformLabel,
  getSupportBillingLabel,
  getSupportCategoryLabel,
  getSupportStatusLabel,
  getTodayIso,
  isSafeHttpUrl,
  parseHourNumber,
} from '../utils/adminUtils';
import { resolveCompanyIdByName } from '../utils/companyMetrics';
import { addDays, formatPlDate } from '../utils/fleetUtils';
import { CompanySelectField } from './CompanySelectField';
import { SupportMonthlyReportModal } from './MonthlyReportModals';

export type SupportSubView = 'list' | 'calendar' | 'planned' | 'clients';

interface SupportHoursViewProps {
  logs: SupportLog[];
  supportClients: SupportClient[];
  companies?: CompanyRecord[];
  loading: boolean;
  defaultEmployeeName: string;
  activeSubView?: SupportSubView;
  onSubViewChange?: (subView: SupportSubView) => void;
  externalFocusAddTrigger?: number;
  callAlertsEnabled: boolean;
  onToggleCallAlerts: (enabled: boolean) => void;
  onTestCallAlert: () => void;
  onSendReminderEmail?: (log: SupportLog) => void;
  onCreateLog: (data: SupportLogFormData) => Promise<string>;
  onUpdateLog: (id: string, data: SupportLogFormData) => Promise<void>;
  onUpdateLogStatus: (id: string, status: SupportLogStatus) => Promise<void>;
  onDeleteLog: (id: string) => Promise<void>;
  onSeedSamples: () => Promise<void>;
  onOpenSettings: () => void;
  seeding: boolean;
  canDeleteRecords?: boolean;
  hasMoreLogs?: boolean;
  onLoadMoreLogs?: () => void;
}

const START_HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 06:00 .. 22:00
const DURATION_PRESETS = [1, 2, 3, 4];

const QUICK_TEMPLATES: {
  id: string;
  label: string;
  category: SupportCategory;
  description: string;
}[] = [
  {
    id: 'call',
    label: 'Call techniczny',
    category: 'remote',
    description: 'Call techniczny z klientem — konsultacja i bieżące wsparcie systemu.',
  },
  {
    id: 'config',
    label: 'Konfiguracja zdalna',
    category: 'config',
    description: 'Zdalna konfiguracja systemu, uprawnień i parametrów pracy.',
  },
  {
    id: 'incident',
    label: 'Obsługa awarii',
    category: 'incident',
    description: 'Diagnoza i usunięcie zgłoszonej usterki technicznej.',
  },
  {
    id: 'users',
    label: 'Pomoc użytkownikom',
    category: 'phone',
    description: 'Konsultacja z użytkownikami i wsparcie w obsłudze aplikacji.',
  },
  {
    id: 'onsite',
    label: 'Wizyta na obiekcie',
    category: 'onsite',
    description: 'Wsparcie techniczne i prace serwisowe na obiekcie klienta.',
  },
];

const WEEKDAYS_PL = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function buildCalendarCells(monthKey: string): { iso: string; day: number; inMonth: boolean }[] {
  const [y, m] = monthKey.split('-').map(Number);
  const firstDay = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7;

  const cells: { iso: string; day: number; inMonth: boolean }[] = [];

  // Leading days from previous month
  const prevMonthDays = new Date(y, m - 1, 0).getDate();
  for (let i = startOffset - 1; i >= 0; i--) {
    const dayNum = prevMonthDays - i;
    const d = new Date(y, m - 2, dayNum);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    cells.push({ iso, day: dayNum, inMonth: false });
  }

  // Current month days
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    cells.push({ iso, day: dayNum, inMonth: true });
  }

  // Trailing days to complete 5 or 6 full weeks
  const remainder = cells.length % 7;
  if (remainder !== 0) {
    const needed = 7 - remainder;
    for (let dayNum = 1; dayNum <= needed; dayNum++) {
      const d = new Date(y, m, dayNum);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cells.push({ iso, day: dayNum, inMonth: false });
    }
  }

  return cells;
}

function getEffectiveStatus(log: SupportLog): SupportLogStatus {
  return log.status === 'planned' ? 'planned' : 'completed';
}

function formatTimeRange(log: SupportLog): string {
  if (log.startTime && log.endTime) {
    return `${log.startTime}–${log.endTime}`;
  }
  return formatHours(log.hours);
}

type SupportBadgeTone = 'danger' | 'warning' | 'success' | 'neutral';

function getSupportBadgeClass(tone: SupportBadgeTone): string {
  switch (tone) {
    case 'danger':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    case 'warning':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    case 'success':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
    default:
      return 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]';
  }
}

function getSupportDotClass(tone: SupportBadgeTone): string {
  switch (tone) {
    case 'danger':
      return 'bg-[#DC2626]';
    case 'warning':
      return 'bg-[#D97706]';
    case 'success':
      return 'bg-[#059669]';
    default:
      return 'bg-[#6B7280]';
  }
}

function getLogStatusMeta(
  log: SupportLog,
  todayIso: string
): { label: string; tone: SupportBadgeTone; isOverdue: boolean } {
  if (getEffectiveStatus(log) === 'planned') {
    if (log.date && log.date < todayIso) {
      return { label: 'Po terminie', tone: 'danger', isOverdue: true };
    }
    if (log.date === todayIso) {
      return { label: 'Dziś · Plan', tone: 'warning', isOverdue: false };
    }
    return { label: getSupportStatusLabel('planned'), tone: 'warning', isOverdue: false };
  }
  return { label: getSupportStatusLabel('completed'), tone: 'success', isOverdue: false };
}

export function SupportHoursView({
  logs,
  supportClients,
  companies = [],
  loading,
  defaultEmployeeName,
  activeSubView,
  onSubViewChange,
  externalFocusAddTrigger = 0,
  callAlertsEnabled,
  onToggleCallAlerts,
  onTestCallAlert,
  onSendReminderEmail,
  onCreateLog,
  onUpdateLog,
  onUpdateLogStatus,
  onDeleteLog,
  onSeedSamples,
  onOpenSettings,
  seeding,
  canDeleteRecords = true,
  hasMoreLogs = false,
  onLoadMoreLogs,
}: SupportHoursViewProps) {
  const todayIso = getTodayIso();
  const activeClients = useMemo(
    () => supportClients.filter((c) => c.active),
    [supportClients]
  );

  // Active client names for dropdown (fallback to Rockwell/Colgate while bootstrapping)
  const dropdownClients = useMemo(() => {
    if (activeClients.length > 0) return activeClients;
    return [
      {
        id: 'rockwell',
        name: 'Rockwell',
        defaultBillingMode: 'contract' as SupportBillingMode,
        notes: '',
        active: true,
        ownerId: '',
      },
      {
        id: 'colgate',
        name: 'Colgate',
        defaultBillingMode: 'contract' as SupportBillingMode,
        notes: '',
        active: true,
        ownerId: '',
      },
    ];
  }, [activeClients]);

  // Top-level horizontal tabs (3 tabs: Rejestr godzin | Kalendarz spotkań | Zestawienie klientów)
  const [subView, setSubView] = useState<'list' | 'calendar' | 'clients'>(() =>
    activeSubView === 'calendar' || activeSubView === 'clients' ? activeSubView : 'list'
  );

  // Form ref for scrolling when user clicks "+ Dodaj wpis" or "+ Dodaj na ten dzień"
  const formSectionRef = useRef<HTMLDivElement | null>(null);

  // Quick-add form state
  const defaultStart = getCurrentRoundedStartHour();
  const [clientName, setClientName] = useState<string>(dropdownClients[0]?.name || 'Rockwell');
  const [companyId, setCompanyId] = useState<string>('');
  const [date, setDate] = useState<string>(todayIso);
  const [requestDate, setRequestDate] = useState<string>('');
  const [startHour, setStartHour] = useState<number>(defaultStart);
  const [endHour, setEndHour] = useState<number>(Math.min(23, defaultStart + 1));
  const [status, setStatus] = useState<SupportLogStatus>('completed');
  const [category, setCategory] = useState<SupportCategory>('remote');
  const [billingMode, setBillingMode] = useState<SupportBillingMode>('contract');
  const [meetingUrl, setMeetingUrl] = useState<string>('');
  const [ticketRef, setTicketRef] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [sourceEmailSnippet, setSourceEmailSnippet] = useState<string>('');
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);

  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  // Email paste AI panel state
  const [emailPanelOpen, setEmailPanelOpen] = useState(false);
  const [emailText, setEmailText] = useState('');
  const [parsingEmail, setParsingEmail] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseSummary, setParseSummary] = useState<string | null>(null);

  // List filters
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey());
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportLogStatus>(() =>
    activeSubView === 'planned' ? 'planned' : 'all'
  );
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!activeSubView) return;
    if (activeSubView === 'planned') {
      setSubView('list');
      setStatusFilter('planned');
    } else if (activeSubView === 'calendar' || activeSubView === 'clients') {
      setSubView(activeSubView);
    } else {
      setSubView('list');
    }
  }, [activeSubView]);

  useEffect(() => {
    if (externalFocusAddTrigger > 0) {
      if (subView === 'clients') {
        setSubView('list');
        onSubViewChange?.('list');
      }
      window.requestAnimationFrame(() => {
        formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalFocusAddTrigger]);

  const handleSetSubView = (next: 'list' | 'calendar' | 'clients') => {
    setSubView(next);
    onSubViewChange?.(next);
  };

  // Calendar state
  const [calendarMonth, setCalendarMonth] = useState<string>(getCurrentMonthKey());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(todayIso);

  // Edit modal & quick actions state
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<SupportLog | null>(null);
  const [editStartHour, setEditStartHour] = useState<number>(9);
  const [editEndHour, setEditEndHour] = useState<number>(10);
  const [editForm, setEditForm] = useState<SupportLogFormData | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Keep client dropdown & B2B companyId synced when data loads
  useEffect(() => {
    if (dropdownClients.length === 0) return;
    const exists = dropdownClients.some((c) => c.name === clientName);
    if (!exists && !clientName) {
      setClientName(dropdownClients[0].name);
      setBillingMode(dropdownClients[0].defaultBillingMode);
    }
  }, [dropdownClients, clientName]);

  useEffect(() => {
    if (!companyId && clientName && companies.length > 0) {
      const resolved = resolveCompanyIdByName(clientName, companies);
      if (resolved) setCompanyId(resolved);
    }
  }, [companies, clientName, companyId]);

  const computedHours = Math.max(1, endHour - startHour);

  const handleSelectClient = (nextName: string, explicitCompanyId?: string) => {
    setClientName(nextName);
    const resolvedId =
      explicitCompanyId !== undefined
        ? explicitCompanyId
        : resolveCompanyIdByName(nextName, companies) || '';
    setCompanyId(resolvedId);
    const matched = dropdownClients.find(
      (c) => c.name.toLowerCase() === nextName.trim().toLowerCase()
    );
    if (matched) {
      setBillingMode(matched.defaultBillingMode);
    }
  };

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (nextDate > todayIso) {
      setStatus('planned');
    } else if (nextDate <= todayIso && status === 'planned') {
      // Keep planned if today, auto-switch to completed if past
      if (nextDate < todayIso) {
        setStatus('completed');
      }
    }
  };

  const handleStartHourChange = (nextStart: number) => {
    const currentDuration = Math.max(1, endHour - startHour);
    setStartHour(nextStart);
    setEndHour(Math.min(23, nextStart + currentDuration));
  };

  const handleDurationPreset = (hoursToAdd: number) => {
    setEndHour(Math.min(23, startHour + hoursToAdd));
  };

  const handleSetNow = () => {
    const rounded = getCurrentRoundedStartHour();
    setDate(todayIso);
    setStartHour(rounded);
    setEndHour(Math.min(23, rounded + 1));
  };

  const handleApplyTemplate = (tpl: (typeof QUICK_TEMPLATES)[number]) => {
    setCategory(tpl.category);
    setDescription(tpl.description);
  };

  const handleRepeatLastEntry = () => {
    if (logs.length === 0) return;
    const latest = logs[0];
    const parsedStart = parseHourNumber(latest.startTime);
    const parsedEnd = parseHourNumber(latest.endTime);
    const s = parsedStart !== null && parsedStart >= 6 && parsedStart <= 22 ? parsedStart : defaultStart;
    const e =
      parsedEnd !== null && parsedEnd > s && parsedEnd <= 23
        ? parsedEnd
        : Math.min(23, s + Math.max(1, Math.round(latest.hours || 1)));
    const wasPlanned = getEffectiveStatus(latest) === 'planned';
    const nextDate = wasPlanned ? addDays(new Date(), 7) : todayIso;

    handleSelectClient(
      latest.clientName,
      latest.companyId || resolveCompanyIdByName(latest.clientName, companies) || ''
    );
    setDate(nextDate);
    setStartHour(s);
    setEndHour(e);
    setStatus(wasPlanned ? 'planned' : 'completed');
    setCategory(latest.category);
    setBillingMode(latest.billingMode);
    setMeetingUrl(latest.meetingUrl || '');
    setDescription(latest.description);
    setTicketRef('');
    setRequestDate('');
    setParseSummary(
      `Skopiowano ostatni wpis (${latest.clientName}, ${formatHourOption(s)}–${formatHourOption(e)}). Sprawdź datę (${formatPlDate(nextDate)}) i kliknij Zapisz.`
    );
  };

  const handleParseEmail = async () => {
    if (emailText.trim().length < 5) {
      setParseError('Wklej treść wiadomości e-mail przed analizą.');
      return;
    }
    setParsingEmail(true);
    setParseError(null);
    setParseSummary(null);
    try {
      const clientNames = Array.from(
        new Set([...companies.map((c) => c.companyName), ...dropdownClients.map((c) => c.name)])
      );
      const parsed = await parseSupportEmailWithAi(emailText, clientNames);

      const appliedLabels: string[] = [];

      // Match client against B2B directory or dropdown
      if (parsed.clientName) {
        const resolvedId = resolveCompanyIdByName(parsed.clientName, companies);
        const matchedCompany = resolvedId
          ? companies.find((c) => c.id === resolvedId)
          : undefined;
        const exact = dropdownClients.find(
          (c) =>
            c.name.toLowerCase() === parsed.clientName.toLowerCase() ||
            parsed.clientName.toLowerCase().includes(c.name.toLowerCase()) ||
            c.name.toLowerCase().includes(parsed.clientName.toLowerCase())
        );
        if (matchedCompany) {
          handleSelectClient(matchedCompany.companyName, matchedCompany.id);
          appliedLabels.push(`Klient B2B: ${matchedCompany.companyName}`);
        } else if (exact) {
          handleSelectClient(exact.name);
          appliedLabels.push(`Klient: ${exact.name}`);
        } else {
          appliedLabels.push(`Wykryty klient spoza listy: ${parsed.clientName}`);
        }
      }

      if (parsed.date) {
        setDate(parsed.date);
        appliedLabels.push(`Termin: ${formatPlDate(parsed.date)}`);
      }
      if (parsed.requestDate) {
        setRequestDate(parsed.requestDate);
        setShowAdvancedFields(true);
        appliedLabels.push(`Data zgłoszenia: ${formatPlDate(parsed.requestDate)}`);
      }
      if (parsed.startHour >= 6 && parsed.startHour <= 22) {
        const clampedEnd =
          parsed.endHour > parsed.startHour && parsed.endHour <= 23
            ? parsed.endHour
            : Math.min(23, parsed.startHour + 1);
        setStartHour(parsed.startHour);
        setEndHour(clampedEnd);
        appliedLabels.push(
          `Godziny: ${formatHourOption(parsed.startHour)}–${formatHourOption(clampedEnd)}`
        );
      }
      if (parsed.status) {
        setStatus(parsed.status);
      }
      if (parsed.category) {
        setCategory(parsed.category);
      }
      if (parsed.billingMode) {
        setBillingMode(parsed.billingMode);
      }
      if (parsed.meetingUrl && isSafeHttpUrl(parsed.meetingUrl)) {
        setMeetingUrl(parsed.meetingUrl);
        appliedLabels.push(`Link: ${getMeetingPlatformLabel(parsed.meetingUrl)}`);
      }
      if (parsed.ticketRef) {
        setTicketRef(parsed.ticketRef);
        setShowAdvancedFields(true);
        appliedLabels.push(`Zgłoszenie: ${parsed.ticketRef}`);
      }
      if (parsed.description) {
        setDescription(parsed.description);
      }
      setSourceEmailSnippet(emailText.trim().slice(0, 600));

      setParseSummary(
        appliedLabels.length > 0
          ? `Uzupełniono automatycznie: ${appliedLabels.join(' · ')}`
          : 'Przeanalizowano wiadomość i uzupełniono opis zgłoszenia.'
      );
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Nie udało się przeanalizować wiadomości e-mail.'
      );
    } finally {
      setParsingEmail(false);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim()) {
      setQuickError('Wybierz klienta z listy rozwijanej.');
      return;
    }
    if (!description.trim()) {
      setQuickError('Wpisz krótki opis lub wybierz gotowy szablon powyżej.');
      return;
    }
    if (meetingUrl.trim() && !isSafeHttpUrl(meetingUrl)) {
      setQuickError('Link do calla musi zaczynać się od https:// lub http://.');
      return;
    }

    setQuickError(null);
    setQuickSaving(true);
    try {
      await onCreateLog({
        companyId: companyId || resolveCompanyIdByName(clientName.trim(), companies) || undefined,
        clientName: clientName.trim(),
        date,
        hours: computedHours,
        startTime: formatHourOption(startHour),
        endTime: formatHourOption(endHour),
        requestDate: requestDate || '',
        status,
        meetingUrl: meetingUrl.trim(),
        sourceEmailSnippet,
        category,
        billingMode,
        employeeName: defaultEmployeeName,
        description: description.trim(),
        ticketRef: ticketRef.trim(),
      });
      setDescription('');
      setTicketRef('');
      setMeetingUrl('');
      setRequestDate('');
      setSourceEmailSnippet('');
      setEmailText('');
      setParseSummary(null);
      setEmailPanelOpen(false);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : 'Nie udało się zapisać wpisu.');
    } finally {
      setQuickSaving(false);
    }
  };

  const openEditModal = (log: SupportLog) => {
    setEditingLog(log);
    const parsedStart = parseHourNumber(log.startTime);
    const parsedEnd = parseHourNumber(log.endTime);
    const s = parsedStart !== null && parsedStart >= 6 && parsedStart <= 22 ? parsedStart : 9;
    const e =
      parsedEnd !== null && parsedEnd > s && parsedEnd <= 23
        ? parsedEnd
        : Math.min(23, s + Math.max(1, Math.round(log.hours || 1)));
    setEditStartHour(s);
    setEditEndHour(e);
    setEditForm({
      companyId: log.companyId || resolveCompanyIdByName(log.clientName, companies) || '',
      clientName: log.clientName,
      date: log.date,
      hours: e - s,
      startTime: formatHourOption(s),
      endTime: formatHourOption(e),
      requestDate: log.requestDate || '',
      status: getEffectiveStatus(log),
      meetingUrl: log.meetingUrl || '',
      sourceEmailSnippet: log.sourceEmailSnippet || '',
      category: log.category,
      billingMode: log.billingMode,
      employeeName: log.employeeName,
      description: log.description,
      ticketRef: log.ticketRef,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog || !editForm) return;
    setSavingEdit(true);
    try {
      await onUpdateLog(editingLog.id, {
        ...editForm,
        companyId:
          editForm.companyId || resolveCompanyIdByName(editForm.clientName, companies) || undefined,
        startTime: formatHourOption(editStartHour),
        endTime: formatHourOption(editEndHour),
        hours: Math.max(1, editEndHour - editStartHour),
      });
      setEditingLog(null);
      setEditForm(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleComplete = async (log: SupportLog) => {
    const nextStatus: SupportLogStatus =
      getEffectiveStatus(log) === 'planned' ? 'completed' : 'planned';
    setBusyId(log.id);
    try {
      await onUpdateLogStatus(log.id, nextStatus);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (log: SupportLog) => {
    setBusyId(log.id);
    try {
      await onDeleteLog(log.id);
    } finally {
      setBusyId(null);
    }
  };

  const handlePlanForDay = (isoDate: string) => {
    setDate(isoDate);
    setStatus(isoDate >= todayIso ? 'planned' : 'completed');
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Available months for list selector
  const availableMonths = useMemo(() => {
    const set = new Set<string>([getCurrentMonthKey()]);
    for (const l of logs) {
      if (l.date && l.date.length >= 7) set.add(l.date.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [logs]);

  // Upcoming planned calls/sessions (across all future & today)
  const upcomingPlanned = useMemo(() => {
    return logs
      .filter((l) => getEffectiveStatus(l) === 'planned')
      .sort((a, b) => {
        const dCmp = a.date.localeCompare(b.date);
        if (dCmp !== 0) return dCmp;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
  }, [logs]);

  // Month-filtered logs (Lista view)
  const monthLogs = useMemo(() => {
    if (selectedMonth === 'all') return logs;
    return logs.filter((l) => l.date.startsWith(selectedMonth));
  }, [logs, selectedMonth]);

  const filterClientOptions = useMemo(() => {
    const set = new Set<string>();
    dropdownClients.forEach((c) => set.add(c.name));
    monthLogs.forEach((l) => set.add(l.clientName));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [dropdownClients, monthLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monthLogs.filter((l) => {
      if (clientFilter !== 'all' && l.clientName !== clientFilter) return false;
      if (statusFilter !== 'all' && getEffectiveStatus(l) !== statusFilter) return false;
      if (q) {
        const hay = `${l.clientName} ${l.description} ${l.ticketRef} ${l.employeeName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monthLogs, clientFilter, statusFilter, search]);

  const stats = useMemo(() => {
    let total = 0;
    let completed = 0;
    let planned = 0;
    let completedCount = 0;
    let plannedCount = 0;
    let overduePlannedCount = 0;
    let contract = 0;
    let billable = 0;
    const byClient = new Map<string, { hours: number; count: number; billableHours: number }>();

    for (const l of monthLogs) {
      total += l.hours;
      if (getEffectiveStatus(l) === 'planned') {
        planned += l.hours;
        plannedCount += 1;
        if (l.date && l.date < todayIso) overduePlannedCount += 1;
      } else {
        completed += l.hours;
        completedCount += 1;
      }
      if (l.billingMode === 'contract') contract += l.hours;
      if (l.billingMode === 'billable') billable += l.hours;

      const curr = byClient.get(l.clientName) || { hours: 0, count: 0, billableHours: 0 };
      curr.hours += l.hours;
      curr.count += 1;
      if (l.billingMode === 'billable') curr.billableHours += l.hours;
      byClient.set(l.clientName, curr);
    }

    const clientBreakdown = Array.from(byClient.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.hours - a.hours);

    return {
      total,
      completed,
      planned,
      completedCount,
      plannedCount,
      overduePlannedCount,
      contract,
      billable,
      clientBreakdown,
    };
  }, [monthLogs, todayIso]);

  const overduePlannedTotal = useMemo(
    () => upcomingPlanned.filter((item) => item.date && item.date < todayIso).length,
    [upcomingPlanned, todayIso]
  );

  const yesterdayIso = useMemo(() => addDays(new Date(), -1), []);
  const tomorrowIso = useMemo(() => addDays(new Date(), 1), []);

  // Calendar indexed map: YYYY-MM-DD -> SupportLog[]
  const logsByDate = useMemo(() => {
    const map = new Map<string, SupportLog[]>();
    for (const l of logs) {
      const list = map.get(l.date) || [];
      list.push(l);
      map.set(l.date, list);
    }
    for (const [, list] of map.entries()) {
      list.sort((a, b) => (a.startTime || '00:00').localeCompare(b.startTime || '00:00'));
    }
    return map;
  }, [logs]);

  const calendarCells = useMemo(() => buildCalendarCells(calendarMonth), [calendarMonth]);
  const selectedDayLogs = useMemo(
    () => logsByDate.get(selectedCalendarDate) || [],
    [logsByDate, selectedCalendarDate]
  );

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10 transition-shadow';
  const selectClass =
    'w-full h-10 px-2.5 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10 transition-shadow';

  if (loading) {
    return (
      <div className="bg-white border border-[#E4E5E7] rounded-lg p-10 text-center text-sm text-[#4B5563]">
        Ładowanie ewidencji godzin supportu...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Module Header + Period / Reports Toolbar */}
      <div className="space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#1D1E20] leading-tight">
              Wsparcie techniczne
            </h1>
            <p className="text-sm text-[#4B5563] mt-1">
              Ewidencja godzin pracy, kalendarz spotkań i rozliczenia klientów B2B.
            </p>
          </div>

          {/* Period & Export Cluster */}
          <div className="flex flex-wrap items-center gap-2">
            {(subView === 'list' || subView === 'clients') && (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="Wybierz miesiąc rozliczeniowy"
                className="h-9 px-3 text-xs font-semibold bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20] capitalize"
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
                <option value="all">Wszystkie miesiące</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              disabled={logs.length === 0}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:border-[#9CA3AF] disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              title="Generuj miesięczny raport godzin (Timesheet PDF / CSV)"
            >
              <FileText className="w-3.5 h-3.5 text-[#4B5563]" />
              Raport miesięczny (PDF)
            </button>

            <button
              type="button"
              onClick={() => exportSupportLogsCsv(filteredLogs, selectedMonth)}
              disabled={filteredLogs.length === 0}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] disabled:opacity-40 rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#4B5563]" />
              Eksport CSV
            </button>

            {logs.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={onSeedSamples}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Database className="w-3.5 h-3.5 text-[#4B5563]" />
                {seeding ? 'Dodawanie...' : 'Dodaj przykładowe'}
              </button>
            )}
          </div>
        </div>

        {/* Sub-view Navigation Tabs + Call Alert Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <div
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F4F5F7] border border-[#E4E5E7] rounded-lg"
            role="tablist"
            aria-label="Widoki modułu Wsparcie techniczne"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'list'}
              onClick={() => handleSetSubView('list')}
              className={`h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                subView === 'list'
                  ? 'bg-white text-[#1D1E20] shadow-xs border border-[#E4E5E7]'
                  : 'text-[#4B5563] hover:text-[#1D1E20] border border-transparent'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Rejestr godzin
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums leading-none ${
                  subView === 'list'
                    ? 'bg-[#1D1E20] text-white'
                    : 'bg-[#E5E7EB] text-[#374151]'
                }`}
              >
                {monthLogs.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subView === 'calendar'}
              onClick={() => handleSetSubView('calendar')}
              className={`h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                subView === 'calendar'
                  ? 'bg-white text-[#1D1E20] shadow-xs border border-[#E4E5E7]'
                  : 'text-[#4B5563] hover:text-[#1D1E20] border border-transparent'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Kalendarz spotkań
              {upcomingPlanned.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums leading-none ${
                    overduePlannedTotal > 0
                      ? 'bg-[#FEF2F2] text-[#B91C1C]'
                      : subView === 'calendar'
                        ? 'bg-[#FFFBEB] text-[#B45309]'
                        : 'bg-[#E5E7EB] text-[#374151]'
                  }`}
                >
                  {upcomingPlanned.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subView === 'clients'}
              onClick={() => handleSetSubView('clients')}
              className={`h-9 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
                subView === 'clients'
                  ? 'bg-white text-[#1D1E20] shadow-xs border border-[#E4E5E7]'
                  : 'text-[#4B5563] hover:text-[#1D1E20] border border-transparent'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Zestawienie klientów
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums leading-none ${
                  subView === 'clients'
                    ? 'bg-[#1D1E20] text-white'
                    : 'bg-[#E5E7EB] text-[#374151]'
                }`}
              >
                {stats.clientBreakdown.length}
              </span>
            </button>
          </div>

          {/* Pre-Call Alert Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleCallAlerts(!callAlertsEnabled)}
              aria-pressed={callAlertsEnabled}
              className={`h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold border rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                callAlertsEnabled
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857] hover:bg-[#D1FAE5]'
                  : 'bg-white border-[#D4D6DA] text-[#374151] hover:bg-[#F3F4F6]'
              }`}
              title="Automatyczne przypomnienie dźwiękowe i Push na 10 minut przed zaplanowanym callem"
            >
              {callAlertsEnabled ? (
                <Bell className="w-3.5 h-3.5 text-[#047857]" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-[#4B5563]" />
              )}
              Alert 10 min: {callAlertsEnabled ? 'Włączony' : 'Wyłączony'}
            </button>

            <button
              type="button"
              onClick={onTestCallAlert}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] rounded-md cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              title="Sprawdź sygnał dźwiękowy przypomnienia przed callem"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#4B5563]" />
              Testuj alert
            </button>
          </div>
        </div>
      </div>

      {/* Fast Entry & AI Email Auto-Fill Card */}
      <section
        ref={formSectionRef}
        className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden"
      >
        {/* Header Bar with Repeat Last Entry & AI Email Paste Toggle */}
        <div className="px-5 py-4 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#1D1E20]">
              Dodaj wpis supportu lub zaplanuj call
            </h2>
            <p className="text-xs text-[#4B5563] mt-0.5">
              Rozliczenie w pełnych godzinach (od–do) · Pracownik:{' '}
              <span className="font-semibold text-[#1D1E20]">{defaultEmployeeName}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {logs.length > 0 && (
              <button
                type="button"
                onClick={handleRepeatLastEntry}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Wypełnij formularz na podstawie ostatniego zapisanego wpisu"
              >
                <Copy className="w-3.5 h-3.5 text-[#4B5563]" />
                Powtórz ostatni wpis
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEmailPanelOpen((prev) => !prev);
                setParseError(null);
              }}
              aria-expanded={emailPanelOpen}
              className={`h-9 inline-flex items-center gap-2 px-3.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                emailPanelOpen
                  ? 'bg-[#1D1E20] text-white border-[#1D1E20]'
                  : 'bg-white text-[#1D1E20] border-[#D4D6DA] hover:bg-[#F3F4F6] hover:border-[#9CA3AF]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {emailPanelOpen ? 'Ukryj analizę maila' : 'Wklej maila (auto-uzupełnianie)'}
            </button>
          </div>
        </div>

        {/* Collapsible Email Paste AI Extraction Panel */}
        {emailPanelOpen && (
          <div className="px-5 py-4 bg-[#F9FAFB] border-b border-[#E4E5E7] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#1D1E20] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#374151]" />
                Wklej treść maila lub zaproszenia na spotkanie (Teams / Meet / Outlook)
              </label>
              <span className="text-xs text-[#4B5563]">
                Automatyczne rozpoznanie klienta, daty, godzin, linku i tematu
              </span>
            </div>

            <textarea
              rows={4}
              value={emailText}
              onChange={(e) => setEmailText(e.target.value)}
              placeholder="Wklej tutaj maila od klienta, np. nagłówek z datą wysłania, opis problemu, proponowaną godzinę calla i link do Microsoft Teams / Google Meet..."
              className="w-full p-3 text-xs leading-relaxed bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
            />

            {parseError && (
              <div className="px-3.5 py-2.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                {parseError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={parsingEmail || emailText.trim().length < 5}
                onClick={handleParseEmail}
                className="h-9 inline-flex items-center gap-2 px-4 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {parsingEmail ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Analizowanie maila...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Wykryj szczegóły i uzupełnij formularz
                  </>
                )}
              </button>

              {emailText && (
                <button
                  type="button"
                  onClick={() => {
                    setEmailText('');
                    setParseError(null);
                    setParseSummary(null);
                  }}
                  className="text-xs font-medium text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
                >
                  Wyczyść tekst
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main Structured 3-Zone Form */}
        <form onSubmit={handleQuickAdd} className="p-5 space-y-5">
          {parseSummary && (
            <div className="px-3.5 py-2.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-medium text-[#047857] flex items-center justify-between gap-2">
              <span>{parseSummary}</span>
              <button
                type="button"
                onClick={() => setParseSummary(null)}
                className="p-0.5 text-[#047857] hover:text-[#064E3B] cursor-pointer"
                aria-label="Zamknij komunikat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {quickError && (
            <div className="px-3.5 py-2.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
              {quickError}
            </div>
          )}

          {/* ZONE 1: Klient & Status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Client Select + Quick Client Chips */}
            <div className="lg:col-span-7 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1D1E20]">
                  Klient (B2B) <span className="text-[#B91C1C]">*</span>
                </label>
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                      billingMode === 'billable'
                        ? getSupportBadgeClass('warning')
                        : getSupportBadgeClass('neutral')
                    }`}
                  >
                    {getSupportBillingLabel(billingMode)}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5563] hover:text-[#1D1E20] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Zarządzaj
                  </button>
                </div>
              </div>

              <CompanySelectField
                companies={companies}
                companyId={companyId}
                clientName={clientName}
                extraNames={dropdownClients.map((c) => c.name)}
                required
                className={selectClass}
                onChange={({ companyId: nextId, clientName: nextName }) =>
                  handleSelectClient(nextName, nextId)
                }
              />

              {dropdownClients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-xs font-medium text-[#4B5563] mr-1">Szybki wybór:</span>
                  {dropdownClients.slice(0, 5).map((c) => {
                    const selected = clientName === c.name;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectClient(c.name)}
                        aria-pressed={selected}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          selected
                            ? 'bg-[#1D1E20] text-white border-[#1D1E20]'
                            : 'bg-white text-[#374151] border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F9FAFB]'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Status Segmented Control */}
            <div className="lg:col-span-5 space-y-2">
              <label className="block text-xs font-semibold text-[#1D1E20]">Status wpisu</label>
              <div
                className="grid grid-cols-2 h-10 p-1 bg-[#F4F5F7] border border-[#D4D6DA] rounded-md gap-1"
                role="group"
                aria-label="Status wpisu supportu"
              >
                <button
                  type="button"
                  onClick={() => setStatus('completed')}
                  aria-pressed={status === 'completed'}
                  className={`text-xs font-semibold rounded transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    status === 'completed'
                      ? 'bg-white text-[#047857] border border-[#A7F3D0] shadow-xs'
                      : 'text-[#4B5563] hover:text-[#1D1E20] border border-transparent'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      status === 'completed' ? 'bg-[#059669]' : 'bg-[#9CA3AF]'
                    }`}
                  />
                  Wykonane
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('planned')}
                  aria-pressed={status === 'planned'}
                  className={`text-xs font-semibold rounded transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    status === 'planned'
                      ? 'bg-white text-[#B45309] border border-[#FDE68A] shadow-xs'
                      : 'text-[#4B5563] hover:text-[#1D1E20] border border-transparent'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      status === 'planned' ? 'bg-[#D97706]' : 'bg-[#9CA3AF]'
                    }`}
                  />
                  Zaplanowane
                </button>
              </div>
              <p className="text-xs text-[#4B5563]">
                {status === 'planned'
                  ? 'Pojawi się na liście zaplanowanych spotkań oraz w kalendarzu.'
                  : 'Zostanie od razu zliczone do zrealizowanych godzin w okresie.'}
              </p>
            </div>
          </div>

          {/* ZONE 2: Termin i przedział godzinowy */}
          <div className="bg-[#F9FAFB] border border-[#ECEEF1] rounded-lg p-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Date + Quick Day Pills */}
            <div className="lg:col-span-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1D1E20]">
                  Data wsparcia <span className="text-[#B91C1C]">*</span>
                </label>
                <div className="inline-flex items-center gap-1">
                  {[
                    { label: 'Wczoraj', iso: yesterdayIso },
                    { label: 'Dziś', iso: todayIso },
                    { label: 'Jutro', iso: tomorrowIso },
                  ].map((shortcut) => {
                    const isCurrent = date === shortcut.iso;
                    return (
                      <button
                        key={shortcut.label}
                        type="button"
                        onClick={() => handleDateChange(shortcut.iso)}
                        className={`px-2 py-0.5 text-xs rounded border transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                            : 'bg-white text-[#374151] border-[#D4D6DA] hover:border-[#1D1E20] font-medium'
                        }`}
                      >
                        {shortcut.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => handleDateChange(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            {/* Hours From–To + Duration Presets */}
            <div className="lg:col-span-7 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#1D1E20] inline-flex items-center gap-2">
                  Godziny pracy (od – do)
                  <span className="px-2 py-0.5 rounded bg-[#1D1E20] text-white font-mono text-xs font-bold tabular-nums">
                    {computedHours} h
                  </span>
                </label>
                <div className="inline-flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={handleSetNow}
                    className="px-2 py-0.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] rounded transition-colors cursor-pointer"
                    title="Ustaw bieżącą datę i najbliższą pełną godzinę"
                  >
                    Teraz
                  </button>
                  {DURATION_PRESETS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => handleDurationPreset(h)}
                      aria-pressed={computedHours === h}
                      className={`px-2 py-0.5 text-xs rounded border font-mono tabular-nums transition-colors cursor-pointer ${
                        computedHours === h
                          ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                          : 'bg-white text-[#374151] border-[#D4D6DA] hover:border-[#1D1E20] font-medium'
                      }`}
                    >
                      +{h}h
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  aria-label="Godzina rozpoczęcia"
                  value={startHour}
                  onChange={(e) => handleStartHourChange(Number(e.target.value))}
                  className={`${selectClass} font-mono tabular-nums`}
                >
                  {START_HOURS.map((h) => (
                    <option key={h} value={h}>
                      Od {formatHourOption(h)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Godzina zakończenia"
                  value={endHour}
                  onChange={(e) => setEndHour(Number(e.target.value))}
                  className={`${selectClass} font-mono tabular-nums`}
                >
                  {Array.from({ length: 23 - startHour }, (_, idx) => startHour + idx + 1).map(
                    (h) => (
                      <option key={h} value={h}>
                        Do {formatHourOption(h)}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* ZONE 3: Zakres zgłoszenia, szablon i link do spotkania */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-[#4B5563] mr-1">Szybki szablon:</span>
              {QUICK_TEMPLATES.map((tpl) => {
                const isApplied = description === tpl.description && category === tpl.category;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      isApplied
                        ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                        : 'text-[#374151] bg-white hover:bg-[#F3F4F6] border-[#D4D6DA] hover:border-[#9CA3AF]'
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-7 space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1E20]">
                  Opis udzielonej pomocy / temat calla <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={1000}
                  placeholder="Wybierz gotowy szablon powyżej lub opisz zakres prac..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="lg:col-span-5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#1D1E20]">
                    Link do calla (Teams / Meet / Zoom)
                  </label>
                  {isSafeHttpUrl(meetingUrl) && (
                    <a
                      href={meetingUrl.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D1E20] hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Otwórz ({getMeetingPlatformLabel(meetingUrl)})
                    </a>
                  )}
                </div>
                <input
                  type="url"
                  maxLength={500}
                  placeholder="https://teams.microsoft.com/... lub meet.google.com/..."
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Advanced Fields Collapsible Area */}
          {showAdvancedFields && (
            <div className="p-4 bg-[#F9FAFB] border border-[#ECEEF1] rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#1D1E20]">Data zgłoszenia</label>
                  <button
                    type="button"
                    onClick={() => setRequestDate(todayIso)}
                    className="text-xs font-semibold text-[#374151] hover:text-[#1D1E20] hover:underline cursor-pointer"
                  >
                    Ustaw dziś
                  </button>
                </div>
                <input
                  type="date"
                  value={requestDate}
                  onChange={(e) => setRequestDate(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1E20]">
                  Rodzaj zgłoszenia
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SupportCategory)}
                  className={selectClass}
                >
                  <option value="remote">Zdalne wsparcie</option>
                  <option value="phone">Konsultacja tel.</option>
                  <option value="config">Konfiguracja / zmiany</option>
                  <option value="incident">Obsługa awarii</option>
                  <option value="onsite">Wizyta u klienta</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1E20]">
                  Tryb rozliczenia
                </label>
                <select
                  value={billingMode}
                  onChange={(e) => setBillingMode(e.target.value as SupportBillingMode)}
                  className={selectClass}
                >
                  <option value="contract">W ramach umowy</option>
                  <option value="billable">Płatne dodatkowo</option>
                  <option value="warranty">Gwarancyjne</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1E20]">
                  Nr zgłoszenia / Ticket
                </label>
                <input
                  type="text"
                  maxLength={60}
                  placeholder="np. INC-2026-412"
                  value={ticketRef}
                  onChange={(e) => setTicketRef(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
          )}

          {/* Form Action Footer */}
          <div className="pt-4 border-t border-[#ECEEF1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShowAdvancedFields((prev) => !prev)}
              aria-expanded={showAdvancedFields}
              className="text-xs font-semibold text-[#374151] hover:text-[#1D1E20] inline-flex flex-wrap items-center gap-1.5 cursor-pointer text-left"
            >
              <ChevronDown
                className={`w-4 h-4 text-[#4B5563] transition-transform ${
                  showAdvancedFields ? 'rotate-180' : ''
                }`}
              />
              <span>
                {showAdvancedFields
                  ? 'Ukryj dodatkowe pola'
                  : 'Dodatkowe szczegóły (kategoria, rozliczenie, ticket)'}
              </span>
              {!showAdvancedFields && (
                <span className="font-normal text-[#4B5563]">
                  · {getSupportCategoryLabel(category)} · {getSupportBillingLabel(billingMode)}
                  {requestDate ? ` · Zgł. ${formatPlDate(requestDate)}` : ''}
                  {ticketRef ? ` · ${ticketRef}` : ''}
                </span>
              )}
            </button>

            <button
              type="submit"
              disabled={quickSaving}
              className="h-10 px-5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              <Plus className="w-4 h-4 shrink-0" />
              {quickSaving
                ? 'Zapisywanie...'
                : status === 'planned'
                  ? `Zaplanuj spotkanie (${computedHours} h)`
                  : `Zapisz wpis (${computedHours} h)`}
            </button>
          </div>
        </form>
      </section>

      {/* ==================================================================== */}
      {/* VIEW 1: CALENDAR VIEW (Zaplanowane i Wykonane spotkania / support)   */}
      {/* ==================================================================== */}
      {subView === 'calendar' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Calendar Grid */}
          <section className="xl:col-span-8 bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCalendarMonth((m) => shiftMonthKey(m, -1))}
                  className="w-8 h-8 inline-flex items-center justify-center text-[#374151] hover:text-[#1D1E20] hover:bg-[#F3F4F6] border border-[#D4D6DA] rounded-md cursor-pointer transition-colors"
                  aria-label="Poprzedni miesiąc"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <h2 className="font-display text-base font-bold text-[#1D1E20] capitalize min-w-[164px] text-center">
                  {formatMonthLabel(calendarMonth)}
                </h2>
                <button
                  type="button"
                  onClick={() => setCalendarMonth((m) => shiftMonthKey(m, 1))}
                  className="w-8 h-8 inline-flex items-center justify-center text-[#374151] hover:text-[#1D1E20] hover:bg-[#F3F4F6] border border-[#D4D6DA] rounded-md cursor-pointer transition-colors"
                  aria-label="Następny miesiąc"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalendarMonth(getCurrentMonthKey());
                    setSelectedCalendarDate(todayIso);
                  }}
                  className="ml-1 h-8 px-3 text-xs font-semibold text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] rounded-md cursor-pointer transition-colors"
                >
                  Dzisiaj
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#374151]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" />
                  Zaplanowane
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]" />
                  Po terminie
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#059669]" />
                  Wykonane
                </span>
              </div>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 border-b border-[#E4E5E7] bg-[#F9FAFB]">
              {WEEKDAYS_PL.map((dayLabel) => (
                <div
                  key={dayLabel}
                  className="py-2.5 px-2 text-center text-xs font-semibold text-[#4B5563]"
                >
                  {dayLabel}
                </div>
              ))}
            </div>

            {/* Day Cells */}
            <div className="grid grid-cols-7 divide-x divide-y divide-[#E4E5E7]">
              {calendarCells.map((cell) => {
                const dayEntries = logsByDate.get(cell.iso) || [];
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedCalendarDate;
                const dayHours = dayEntries.reduce((s, item) => s + item.hours, 0);

                return (
                  <div
                    key={cell.iso}
                    onClick={() => setSelectedCalendarDate(cell.iso)}
                    className={`min-h-[96px] p-1.5 cursor-pointer transition-colors ${
                      !cell.inMonth
                        ? 'bg-[#FAFAFB] text-[#6B7280]'
                        : isSelected
                          ? 'bg-[#F3F4F6]'
                          : 'bg-white hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                          isToday
                            ? 'bg-[#1D1E20] text-white font-bold'
                            : isSelected
                              ? 'bg-[#E5E7EB] text-[#1D1E20] font-bold'
                              : cell.inMonth
                                ? 'text-[#1D1E20] font-semibold'
                                : 'text-[#6B7280]'
                        }`}
                      >
                        {cell.day}
                      </span>
                      {dayHours > 0 && (
                        <span className="text-[11px] font-mono tabular-nums font-medium text-[#4B5563]">
                          {formatHours(dayHours)}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1">
                      {dayEntries.slice(0, 3).map((entry) => {
                        const statusMeta = getLogStatusMeta(entry, todayIso);
                        const barStyle =
                          statusMeta.tone === 'danger'
                            ? 'border-[#DC2626] bg-[#FEF2F2] text-[#1D1E20]'
                            : statusMeta.tone === 'warning'
                              ? 'border-[#D97706] bg-[#FFFBEB] text-[#1D1E20]'
                              : 'border-[#059669] bg-[#ECFDF5] text-[#1D1E20]';
                        return (
                          <div
                            key={entry.id}
                            className={`px-1.5 py-1 text-[11px] leading-tight rounded-r border-l-2 truncate ${barStyle}`}
                            title={`${formatTimeRange(entry)} · ${entry.clientName} — ${entry.description}`}
                          >
                            <span className="font-mono tabular-nums text-[10px] text-[#374151] mr-1">
                              {entry.startTime ? entry.startTime.slice(0, 5) : `${entry.hours}h`}
                            </span>
                            <span className="font-semibold">{entry.clientName}</span>
                          </div>
                        );
                      })}
                      {dayEntries.length > 3 && (
                        <div className="text-[11px] font-medium text-[#4B5563] pl-1">
                          +{dayEntries.length - 3} więcej
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Selected Day Detail Sidebar */}
          <aside className="xl:col-span-4 bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D1E20] font-mono tabular-nums">
                  {formatPlDate(selectedCalendarDate)}
                </h3>
                <p className="text-xs text-[#4B5563] mt-0.5 font-mono tabular-nums">
                  {selectedDayLogs.length}{' '}
                  {selectedDayLogs.length === 1 ? 'wpis' : 'wpisów'} ·{' '}
                  {formatHours(selectedDayLogs.reduce((s, l) => s + l.hours, 0))}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handlePlanForDay(selectedCalendarDate)}
                className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] rounded-md cursor-pointer whitespace-nowrap transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Dodaj na ten dzień
              </button>
            </div>

            {selectedDayLogs.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <CalendarClock className="w-6 h-6 text-[#6B7280] mx-auto" />
                <p className="text-xs text-[#4B5563]">
                  Brak zaplanowanych ani wykonanych wpisów supportu tego dnia.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#ECEEF1]">
                {selectedDayLogs.map((log) => {
                  const isPlanned = getEffectiveStatus(log) === 'planned';
                  const statusMeta = getLogStatusMeta(log, todayIso);
                  const hasCallLink = isSafeHttpUrl(log.meetingUrl);
                  return (
                    <div key={log.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-[#1D1E20]">
                              {log.clientName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSupportBadgeClass(
                                statusMeta.tone
                              )}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${getSupportDotClass(
                                  statusMeta.tone
                                )}`}
                              />
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="text-xs font-mono tabular-nums text-[#374151]">
                            {formatTimeRange(log)} ({formatHours(log.hours)})
                            {log.ticketRef ? ` · ${log.ticketRef}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(log)}
                            className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] border border-[#E4E5E7] rounded-md cursor-pointer transition-colors"
                            title="Edytuj wpis"
                            aria-label="Edytuj wpis"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              disabled={busyId === log.id}
                              onClick={() => handleDelete(log)}
                              className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] border border-[#E4E5E7] disabled:opacity-40 rounded-md cursor-pointer transition-colors"
                              title="Usuń wpis"
                              aria-label="Usuń wpis"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#374151] leading-relaxed">{log.description}</p>

                      {log.requestDate && (
                        <p className="text-xs text-[#4B5563]">
                          Data zgłoszenia:{' '}
                          <span className="font-mono tabular-nums font-medium text-[#1D1E20]">
                            {formatPlDate(log.requestDate)}
                          </span>
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {hasCallLink && (
                          <a
                            href={log.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] rounded-md transition-colors whitespace-nowrap"
                          >
                            <Video className="w-3.5 h-3.5" />
                            Dołącz ({getMeetingPlatformLabel(log.meetingUrl)})
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={busyId === log.id}
                          onClick={() => handleToggleComplete(log)}
                          className={`h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-semibold border rounded-md cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors ${
                            isPlanned
                              ? 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0] hover:bg-[#D1FAE5]'
                              : 'text-[#374151] bg-white border-[#D4D6DA] hover:bg-[#F3F4F6]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isPlanned ? 'Oznacz jako wykonane' : 'Przywróć do planu'}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadSupportLogIcs(log)}
                          className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                          title="Pobierz zaproszenie .ics do Outlook / Google Calendar"
                        >
                          <CalendarPlus className="w-3.5 h-3.5" />
                          .ics
                        </button>
                        {onSendReminderEmail && (
                          <button
                            type="button"
                            onClick={() => onSendReminderEmail(log)}
                            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                            title="Wyślij przypomnienie e-mail (Gmail)"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            E-mail
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 3: CLIENTS BREAKDOWN VIEW (Zestawienie klientów)                */}
      {/* ==================================================================== */}
      {subView === 'clients' && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Zestawienie godzin supportu wg klientów (
                {selectedMonth === 'all' ? 'wszystkie miesiące' : formatMonthLabel(selectedMonth)})
              </h3>
              <p className="text-xs text-[#4B5563] mt-0.5">
                Podział na godziny w ramach umowy i płatne dodatkowo · Aktywni klienci na liście:{' '}
                <span className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                  {dropdownClients.length}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] rounded-md cursor-pointer whitespace-nowrap transition-colors"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#4B5563]" />
              Zarządzaj klientami w Ustawieniach
            </button>
          </div>

          {stats.clientBreakdown.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#4B5563]">
              Brak zarejestrowanych godzin w wybranym okresie.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                    <th className="py-3 px-5">Klient</th>
                    <th className="py-3 px-5 text-right">Liczba wpisów</th>
                    <th className="py-3 px-5 text-right">Łącznie godzin</th>
                    <th className="py-3 px-5 text-right">Płatne dodatkowo</th>
                    <th className="py-3 px-5 text-right">Akcja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF1] text-sm">
                  {stats.clientBreakdown.map((item) => (
                    <tr key={item.name} className="hover:bg-[#F9FAFB] transition-colors">
                      <td className="py-4 px-5 font-semibold text-[#1D1E20]">{item.name}</td>
                      <td className="py-4 px-5 text-right font-mono tabular-nums text-xs text-[#374151]">
                        {item.count}
                      </td>
                      <td className="py-4 px-5 text-right font-mono tabular-nums font-bold text-[#1D1E20]">
                        {formatHours(item.hours)}
                      </td>
                      <td className="py-4 px-5 text-right font-mono tabular-nums">
                        {item.billableHours > 0 ? (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border ${getSupportBadgeClass(
                              'warning'
                            )}`}
                          >
                            {formatHours(item.billableHours)}
                          </span>
                        ) : (
                          <span className="text-xs text-[#4B5563]">—</span>
                        )}
                      </td>
                      <td className="py-4 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setClientFilter(item.name);
                            handleSetSubView('list');
                          }}
                          className="text-xs font-semibold text-[#1D1E20] hover:text-[#E22322] transition-colors cursor-pointer"
                        >
                          Pokaż wpisy →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* VIEW 4: LIST & MONTHLY SUMMARY VIEW                                  */}
      {/* ==================================================================== */}
      {subView === 'list' && (
        <>
          {/* Upcoming Planned Calls Strip (One-Click Join + Status + Utilities) */}
          {upcomingPlanned.length > 0 && (
            <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="w-7 h-7 rounded-md bg-[#F4F5F7] border border-[#E4E5E7] inline-flex items-center justify-center shrink-0">
                    <CalendarClock className="w-4 h-4 text-[#4B5563]" />
                  </span>
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    Zaplanowane spotkania i calle
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-xs font-mono tabular-nums font-semibold bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB]">
                    {upcomingPlanned.length}
                  </span>
                  {overduePlannedTotal > 0 && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold border tabular-nums ${getSupportBadgeClass(
                        'danger'
                      )}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
                      Po terminie: {overduePlannedTotal}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleSetSubView('calendar')}
                  className="text-xs font-semibold text-[#374151] hover:text-[#1D1E20] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Otwórz kalendarz →
                </button>
              </div>

              <div className="divide-y divide-[#ECEEF1]">
                {upcomingPlanned.slice(0, 5).map((item) => {
                  const hasCallLink = isSafeHttpUrl(item.meetingUrl);
                  const statusMeta = getLogStatusMeta(item, todayIso);
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F9FAFB] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#1D1E20]">
                            {item.clientName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSupportBadgeClass(
                              statusMeta.tone
                            )}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${getSupportDotClass(
                                statusMeta.tone
                              )}`}
                            />
                            {statusMeta.label}
                          </span>
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              statusMeta.isOverdue ? 'text-[#B91C1C]' : 'text-[#1D1E20]'
                            }`}
                          >
                            {formatPlDate(item.date)} · {formatTimeRange(item)}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-[#4B5563]">
                            ({formatHours(item.hours)})
                          </span>
                          {item.ticketRef && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-[11px] font-medium text-[#374151]">
                              {item.ticketRef}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#4B5563] leading-relaxed truncate">
                          {item.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {hasCallLink && (
                          <a
                            href={item.meetingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] rounded-md transition-colors whitespace-nowrap"
                          >
                            <Video className="w-3.5 h-3.5" />
                            Dołącz ({getMeetingPlatformLabel(item.meetingUrl)})
                          </a>
                        )}

                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggleComplete(item)}
                          className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] hover:bg-[#D1FAE5] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Wykonano
                        </button>

                        <span
                          className="hidden sm:inline-block w-px h-5 bg-[#E4E5E7] mx-0.5"
                          aria-hidden="true"
                        />

                        <button
                          type="button"
                          onClick={() => downloadSupportLogIcs(item)}
                          className="h-8 inline-flex items-center gap-1.5 px-2.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] rounded-md cursor-pointer whitespace-nowrap transition-colors"
                          title="Pobierz zaproszenie .ics do kalendarza"
                        >
                          <CalendarPlus className="w-3.5 h-3.5 text-[#4B5563]" />
                          .ics
                        </button>

                        {onSendReminderEmail && (
                          <button
                            type="button"
                            onClick={() => onSendReminderEmail(item)}
                            className="w-8 h-8 inline-flex items-center justify-center text-[#374151] hover:text-[#1D1E20] hover:bg-[#F3F4F6] border border-[#D4D6DA] bg-white rounded-md cursor-pointer transition-colors"
                            title="Wyślij przypomnienie e-mail (Gmail)"
                            aria-label="Wyślij przypomnienie e-mail"
                          >
                            <Mail className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Monthly KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Łącznie w okresie */}
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
              <p className="text-xs font-semibold text-[#4B5563]">Łącznie w okresie</p>
              <p className="font-display text-2xl font-bold text-[#1D1E20] font-mono tabular-nums mt-2">
                {formatHours(stats.total)}
              </p>
              <p className="text-xs text-[#4B5563] mt-2 font-mono tabular-nums">
                {monthLogs.length} {monthLogs.length === 1 ? 'wpis' : 'wpisów'} supportu
              </p>
            </div>

            {/* KPI 2: Zrealizowane / Zaplanowane */}
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#4B5563]">Wykonane godziny</p>
                {stats.overduePlannedCount > 0 ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border tabular-nums ${getSupportBadgeClass(
                      'danger'
                    )}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
                    Zaległe: {stats.overduePlannedCount}
                  </span>
                ) : stats.planned > 0 ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border tabular-nums ${getSupportBadgeClass(
                      'warning'
                    )}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D97706]" />
                    Plan: {formatHours(stats.planned)}
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSupportBadgeClass(
                      'neutral'
                    )}`}
                  >
                    0 h w planie
                  </span>
                )}
              </div>
              <p
                className={`font-display text-2xl font-bold font-mono tabular-nums mt-2 ${
                  stats.completed > 0 ? 'text-[#047857]' : 'text-[#1D1E20]'
                }`}
              >
                {formatHours(stats.completed)}
              </p>
              <p className="text-xs text-[#4B5563] mt-2 tabular-nums">
                Zrealizowane: {stats.completedCount} · Zaplanowane: {stats.plannedCount}
              </p>
            </div>

            {/* KPI 3: W ramach umowy */}
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
              <p className="text-xs font-semibold text-[#4B5563]">W ramach umowy</p>
              <p className="font-display text-2xl font-bold text-[#1D1E20] font-mono tabular-nums mt-2">
                {formatHours(stats.contract)}
              </p>
              <p className="text-xs text-[#4B5563] mt-2">Ryczałt / pakiet SLA</p>
            </div>

            {/* KPI 4: Płatne dodatkowo */}
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#4B5563]">Płatne dodatkowo</p>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSupportBadgeClass(
                    stats.billable > 0 ? 'warning' : 'neutral'
                  )}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${getSupportDotClass(
                      stats.billable > 0 ? 'warning' : 'neutral'
                    )}`}
                  />
                  {stats.billable > 0 ? 'Do refaktury' : 'Brak nadgodzin'}
                </span>
              </div>
              <p
                className={`font-display text-2xl font-bold font-mono tabular-nums mt-2 ${
                  stats.billable > 0 ? 'text-[#B45309]' : 'text-[#1D1E20]'
                }`}
              >
                {formatHours(stats.billable)}
              </p>
              <p className="text-xs text-[#4B5563] mt-2">Rozliczenie pozapakietowe</p>
            </div>
          </section>

          {/* Per-Client Summary */}
          {stats.clientBreakdown.length > 0 && (
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    Podsumowanie wg klientów (
                    {selectedMonth === 'all' ? 'wszystkie miesiące' : formatMonthLabel(selectedMonth)})
                  </h3>
                  <p className="text-xs text-[#4B5563] mt-0.5">
                    Kliknij kartę klienta, aby zawęzić tabelę wpisów poniżej.
                  </p>
                </div>
                {clientFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setClientFilter('all')}
                    className="h-8 px-3 text-xs font-semibold text-[#1D1E20] bg-[#F3F4F6] hover:bg-[#E5E7EB] border border-[#D4D6DA] rounded-md cursor-pointer transition-colors"
                  >
                    Wyczyść filtr klienta ({clientFilter})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {stats.clientBreakdown.map((item) => {
                  const isActive = clientFilter === item.name;
                  return (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() => setClientFilter(isActive ? 'all' : item.name)}
                      aria-pressed={isActive}
                      className={`text-left p-4 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                        isActive
                          ? 'border-[#1D1E20] bg-[#F9FAFB] ring-1 ring-[#1D1E20]'
                          : 'border-[#E4E5E7] bg-white hover:border-[#9CA3AF] hover:bg-[#FAFAFB]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-[#1D1E20] truncate">{item.name}</p>
                        {isActive && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#1D1E20] text-white shrink-0">
                            Filtr
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono tabular-nums text-lg font-bold text-[#1D1E20]">
                          {formatHours(item.hours)}
                        </span>
                        <span className="text-xs text-[#4B5563] font-mono tabular-nums">
                          {item.count} {item.count === 1 ? 'wpis' : 'wpisów'}
                        </span>
                      </div>

                      {item.billableHours > 0 ? (
                        <span
                          className={`self-start inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border font-mono tabular-nums ${getSupportBadgeClass(
                            'warning'
                          )}`}
                        >
                          Płatne dodatkowo: {formatHours(item.billableHours)}
                        </span>
                      ) : (
                        <span className="text-xs text-[#4B5563]">W ramach umowy / SLA</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Unified Filter Toolbar + Support Logs Table Card */}
          <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
            {/* 2-Tier Responsive Filter & Search Header */}
            <div className="px-5 py-4 border-b border-[#E4E5E7] bg-[#FAFAFB] space-y-3">
              {/* Row 1: Search + Client Select + Summary Count */}
              <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-[#4B5563] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Szukaj klienta, opisu, numeru zgłoszenia..."
                      className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
                    />
                  </div>
                  <select
                    value={clientFilter}
                    onChange={(e) => setClientFilter(e.target.value)}
                    aria-label="Filtruj wpisy wg klienta"
                    className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
                  >
                    <option value="all">Wszyscy klienci</option>
                    {filterClientOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="text-xs font-medium text-[#4B5563] tabular-nums whitespace-nowrap">
                  Wyświetlono <span className="font-semibold text-[#1D1E20]">{filteredLogs.length}</span>{' '}
                  z <span className="font-semibold text-[#1D1E20]">{monthLogs.length}</span> wpisów
                </p>
              </div>

              {/* Row 2: High-Contrast Status Filter Pills */}
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filtr statusu wpisów supportu"
              >
                {(
                  [
                    { id: 'all', label: 'Wszystkie', count: monthLogs.length },
                    { id: 'planned', label: 'Zaplanowane', count: stats.plannedCount },
                    { id: 'completed', label: 'Wykonane', count: stats.completedCount },
                  ] as const
                ).map((item) => {
                  const isActive = statusFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStatusFilter(item.id)}
                      aria-pressed={isActive}
                      className={`h-8 px-3 rounded-md text-xs border inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-[#1D1E20] text-white border-[#1D1E20] font-semibold'
                          : 'bg-white text-[#374151] border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20] font-medium'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums leading-none ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-[#F3F4F6] text-[#374151]'
                        }`}
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Table Body / Empty State */}
            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="w-10 h-10 rounded-lg bg-[#F4F5F7] border border-[#E4E5E7] mx-auto flex items-center justify-center">
                  <Clock className="w-5 h-5 text-[#4B5563]" />
                </div>
                <p className="text-sm font-semibold text-[#1D1E20]">
                  Brak wpisów spełniających kryteria
                </p>
                <p className="text-xs text-[#4B5563]">
                  Dodaj wpis powyżej, wklej treść maila ze zgłoszeniem albo zmień filtry lub okres.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E5E7] bg-[#F9FAFB] text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                        <th className="py-3 px-5">Data i godziny</th>
                        <th className="py-3 px-5">Klient i status</th>
                        <th className="py-3 px-5">Opis i szczegóły</th>
                        <th className="py-3 px-5">Spotkanie</th>
                        <th className="py-3 px-5 text-right">Akcje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEEF1] text-xs">
                      {filteredLogs.map((log) => {
                        const isPlanned = getEffectiveStatus(log) === 'planned';
                        const statusMeta = getLogStatusMeta(log, todayIso);
                        const hasCallLink = isSafeHttpUrl(log.meetingUrl);
                        return (
                          <tr key={log.id} className="hover:bg-[#F9FAFB] transition-colors">
                            <td className="py-4 px-5 align-top whitespace-nowrap">
                              <p className="text-sm font-mono font-semibold text-[#1D1E20] tabular-nums">
                                {formatPlDate(log.date)}
                              </p>
                              <p className="font-mono text-xs text-[#374151] tabular-nums mt-1">
                                {log.startTime && log.endTime
                                  ? `${log.startTime}–${log.endTime} · `
                                  : ''}
                                <span className="font-bold text-[#1D1E20]">
                                  {formatHours(log.hours)}
                                </span>
                              </p>
                              {log.requestDate && (
                                <p className="text-xs text-[#4B5563] font-mono tabular-nums mt-1">
                                  Zgł. {formatPlDate(log.requestDate)}
                                </p>
                              )}
                            </td>

                            <td className="py-4 px-5 align-top">
                              <p className="text-sm font-semibold text-[#1D1E20]">
                                {log.clientName}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getSupportBadgeClass(
                                    statusMeta.tone
                                  )}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${getSupportDotClass(
                                      statusMeta.tone
                                    )}`}
                                  />
                                  {statusMeta.label}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                                    log.billingMode === 'billable'
                                      ? getSupportBadgeClass('warning')
                                      : getSupportBadgeClass('neutral')
                                  }`}
                                >
                                  {getSupportBillingLabel(log.billingMode)}
                                </span>
                              </div>
                            </td>

                            <td className="py-4 px-5 align-top max-w-md">
                              <p className="text-[13px] text-[#1D1E20] leading-relaxed">
                                {log.description}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#4B5563] mt-1.5">
                                <span>{getSupportCategoryLabel(log.category)}</span>
                                <span aria-hidden="true">·</span>
                                <span>{log.employeeName}</span>
                                {log.ticketRef && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-[11px] font-medium text-[#374151]">
                                    {log.ticketRef}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-4 px-5 align-top whitespace-nowrap">
                              {hasCallLink ? (
                                <a
                                  href={log.meetingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#374151] rounded-md transition-colors"
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  {getMeetingPlatformLabel(log.meetingUrl)}
                                </a>
                              ) : (
                                <span className="text-xs text-[#4B5563]">—</span>
                              )}
                            </td>

                            <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busyId === log.id}
                                  onClick={() => handleToggleComplete(log)}
                                  className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                                    isPlanned
                                      ? 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0] hover:bg-[#D1FAE5]'
                                      : 'text-[#374151] bg-white border-[#D4D6DA] hover:bg-[#F3F4F6] hover:text-[#1D1E20]'
                                  }`}
                                  title={
                                    isPlanned
                                      ? 'Oznacz jako wykonane'
                                      : 'Zmień status na zaplanowane'
                                  }
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isPlanned ? 'Wykonano' : 'Plan'}</span>
                                </button>

                                <span className="w-px h-5 bg-[#E4E5E7]" aria-hidden="true" />

                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => downloadSupportLogIcs(log)}
                                    className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                    title="Eksportuj spotkanie do kalendarza (.ics)"
                                    aria-label="Eksportuj do kalendarza (.ics)"
                                  >
                                    <CalendarPlus className="w-3.5 h-3.5" />
                                  </button>

                                  {onSendReminderEmail && (
                                    <button
                                      type="button"
                                      onClick={() => onSendReminderEmail(log)}
                                      className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                      title="Wyślij przypomnienie e-mail (Gmail)"
                                      aria-label="Wyślij przypomnienie e-mail"
                                    >
                                      <Mail className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => openEditModal(log)}
                                    className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] bg-white border border-[#E4E5E7] rounded-md transition-colors cursor-pointer"
                                    title="Edytuj wpis"
                                    aria-label="Edytuj wpis"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>

                                  {canDeleteRecords && (
                                    <button
                                      type="button"
                                      disabled={busyId === log.id}
                                      onClick={() => handleDelete(log)}
                                      className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#B91C1C] hover:border-[#FECACA] hover:bg-[#FEF2F2] bg-white border border-[#E4E5E7] disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                                      title="Usuń wpis"
                                      aria-label="Usuń wpis"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {hasMoreLogs && onLoadMoreLogs && (
                  <div className="px-5 py-3.5 border-t border-[#E4E5E7] bg-[#FAFAFB] text-center">
                    <button
                      type="button"
                      onClick={onLoadMoreLogs}
                      className="h-9 px-4 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer transition-colors"
                    >
                      Załaduj starsze wpisy supportu
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </>
      )}

      {/* Edit Support Log Modal */}
      {editingLog && editForm && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Edytuj wpis supportu
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingLog(null);
                  setEditForm(null);
                }}
                className="w-8 h-8 inline-flex items-center justify-center text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                aria-label="Zamknij okno edycji"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Klient (B2B) <span className="text-[#B91C1C]">*</span>
                  </label>
                  <CompanySelectField
                    companies={companies}
                    companyId={editForm.companyId || ''}
                    clientName={editForm.clientName}
                    extraNames={dropdownClients.map((c) => c.name)}
                    required
                    className={selectClass}
                    onChange={({ companyId: nextId, clientName: nextName }) =>
                      setEditForm({ ...editForm, companyId: nextId, clientName: nextName })
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Status
                  </label>
                  <select
                    value={editForm.status || 'completed'}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as SupportLogStatus })
                    }
                    className={selectClass}
                  >
                    <option value="completed">Wykonane</option>
                    <option value="planned">Zaplanowane</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Data wsparcia <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={editForm.date}
                    onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Od godz.
                  </label>
                  <select
                    value={editStartHour}
                    onChange={(e) => {
                      const nextS = Number(e.target.value);
                      setEditStartHour(nextS);
                      if (editEndHour <= nextS) setEditEndHour(Math.min(23, nextS + 1));
                    }}
                    className={`${selectClass} font-mono tabular-nums`}
                  >
                    {START_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatHourOption(h)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Do godz. ({Math.max(1, editEndHour - editStartHour)} h)
                  </label>
                  <select
                    value={editEndHour}
                    onChange={(e) => setEditEndHour(Number(e.target.value))}
                    className={`${selectClass} font-mono tabular-nums`}
                  >
                    {Array.from(
                      { length: 23 - editStartHour },
                      (_, idx) => editStartHour + idx + 1
                    ).map((h) => (
                      <option key={h} value={h}>
                        {formatHourOption(h)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Data zgłoszenia
                  </label>
                  <input
                    type="date"
                    value={editForm.requestDate || ''}
                    onChange={(e) => setEditForm({ ...editForm, requestDate: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Link do calla
                  </label>
                  <input
                    type="url"
                    maxLength={500}
                    placeholder="https://teams.microsoft.com/..."
                    value={editForm.meetingUrl || ''}
                    onChange={(e) => setEditForm({ ...editForm, meetingUrl: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Kategoria
                  </label>
                  <select
                    value={editForm.category}
                    onChange={(e) =>
                      setEditForm({ ...editForm, category: e.target.value as SupportCategory })
                    }
                    className={selectClass}
                  >
                    <option value="remote">Zdalne wsparcie</option>
                    <option value="phone">Konsultacja tel.</option>
                    <option value="config">Konfiguracja / zmiany</option>
                    <option value="incident">Obsługa awarii</option>
                    <option value="onsite">Wizyta u klienta</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Rozliczenie
                  </label>
                  <select
                    value={editForm.billingMode}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        billingMode: e.target.value as SupportBillingMode,
                      })
                    }
                    className={selectClass}
                  >
                    <option value="contract">W ramach umowy</option>
                    <option value="billable">Płatne dodatkowo</option>
                    <option value="warranty">Gwarancyjne</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                    Nr zgłoszenia
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={editForm.ticketRef}
                    onChange={(e) => setEditForm({ ...editForm, ticketRef: e.target.value })}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                  Pracownik
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={editForm.employeeName}
                  onChange={(e) => setEditForm({ ...editForm, employeeName: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1.5">
                  Opis udzielonej pomocy <span className="text-[#B91C1C]">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={1000}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full p-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#6B7280] focus:outline-none focus:border-[#1D1E20] focus:ring-2 focus:ring-[#1D1E20]/10"
                />
              </div>

              <div className="pt-3 border-t border-[var(--color-add-border)] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingLog(null);
                    setEditForm(null);
                  }}
                  className="h-9 px-4 text-xs font-medium add-btn-secondary rounded-md cursor-pointer transition-colors"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 text-xs font-semibold add-btn-primary disabled:opacity-50 rounded-md cursor-pointer transition-colors"
                >
                  {savingEdit ? 'Zapisywanie...' : 'Zapisz zmiany'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SupportMonthlyReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        logs={logs}
        initialMonth={selectedMonth}
        initialClient={clientFilter}
      />
    </div>
  );
}
