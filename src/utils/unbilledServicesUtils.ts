import type {
  UnbilledService,
  UnbilledServiceFormData,
  UnbilledServiceHistoryAction,
  UnbilledServiceHistoryEntry,
  UnbilledServiceStatus,
} from '../types/admin';
import { getTodayIso } from './adminUtils';
import { formatPlDate, parseIsoDate } from './fleetUtils';

export const UNBILLED_SERVICE_HISTORY_LIMIT = 50;
export const UNBILLED_DEADLINE_WARNING_DAYS = 7;

export const UNBILLED_SERVICE_STATUS_LABELS: Record<UnbilledServiceStatus, string> = {
  open: 'Otwarte',
  ready_for_invoice: 'Do faktury',
  closed: 'Zamknięte',
  cancelled: 'Anulowane',
};

export const UNBILLED_HISTORY_ACTION_LABELS: Record<UnbilledServiceHistoryAction, string> = {
  created: 'Utworzono pozycję',
  updated: 'Zaktualizowano dane',
  completion_request_sent: 'Wysłano prośbę o potwierdzenie',
  completion_confirmed: 'Potwierdzono realizację',
  invoicing_confirmed: 'Potwierdzono fakturowanie',
  cancelled: 'Anulowano pozycję',
  reopened: 'Przywrócono do otwartych',
};

export interface UnbilledServiceDeadlineEvaluation {
  isOverdue: boolean;
  isWarning: boolean;
  daysRemaining: number | null;
  daysOverdue: number;
  displayLabel: string;
  summaryText: string;
}

function isValidIsoDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = parseIsoDate(value);
  if (!parsed) return false;
  const y = String(parsed.getFullYear()).padStart(4, '0');
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}` === value;
}

/**
 * Automatic „Po terminie” status applies strictly to 'open' items
 * whose forecastCompletionDate is strictly earlier than today's local date.
 */
export function isUnbilledServiceOverdue(
  item: Pick<UnbilledService, 'status' | 'forecastCompletionDate'>,
  todayIso: string = getTodayIso()
): boolean {
  if (item.status !== 'open') return false;
  const target = (item.forecastCompletionDate || '').trim();
  if (!isValidIsoDateStr(target)) return false;
  return target < todayIso;
}

export function evaluateUnbilledServiceDeadline(
  item: Pick<UnbilledService, 'status' | 'forecastCompletionDate'>,
  todayIso: string = getTodayIso()
): UnbilledServiceDeadlineEvaluation {
  const statusLabel = UNBILLED_SERVICE_STATUS_LABELS[item.status];
  if (item.status !== 'open') {
    return {
      isOverdue: false,
      isWarning: false,
      daysRemaining: null,
      daysOverdue: 0,
      displayLabel: statusLabel,
      summaryText: statusLabel,
    };
  }

  const targetDate = parseIsoDate(item.forecastCompletionDate);
  const todayDate = parseIsoDate(todayIso);
  if (!targetDate || !todayDate) {
    return {
      isOverdue: false,
      isWarning: false,
      daysRemaining: null,
      daysOverdue: 0,
      displayLabel: statusLabel,
      summaryText: 'Brak prognozowanego terminu',
    };
  }

  const diffDays = Math.round(
    (targetDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays < 0) {
    const daysOverdue = Math.abs(diffDays);
    return {
      isOverdue: true,
      isWarning: false,
      daysRemaining: diffDays,
      daysOverdue,
      displayLabel: 'Po terminie',
      summaryText:
        daysOverdue === 1 ? 'Po terminie o 1 dzień' : `Po terminie o ${daysOverdue} dni`,
    };
  }

  if (diffDays === 0) {
    return {
      isOverdue: false,
      isWarning: true,
      daysRemaining: 0,
      daysOverdue: 0,
      displayLabel: statusLabel,
      summaryText: 'Termin realizacji dzisiaj',
    };
  }

  if (diffDays <= UNBILLED_DEADLINE_WARNING_DAYS) {
    return {
      isOverdue: false,
      isWarning: true,
      daysRemaining: diffDays,
      daysOverdue: 0,
      displayLabel: statusLabel,
      summaryText: diffDays === 1 ? 'Za 1 dzień' : `Za ${diffDays} dni`,
    };
  }

  return {
    isOverdue: false,
    isWarning: false,
    daysRemaining: diffDays,
    daysOverdue: 0,
    displayLabel: statusLabel,
    summaryText: `Za ${diffDays} dni`,
  };
}

export function getEffectiveUnbilledStatusLabel(
  item: Pick<UnbilledService, 'status' | 'forecastCompletionDate'>,
  todayIso: string = getTodayIso()
): string {
  return isUnbilledServiceOverdue(item, todayIso)
    ? 'Po terminie'
    : UNBILLED_SERVICE_STATUS_LABELS[item.status];
}

export function validateUnbilledServiceForm(data: UnbilledServiceFormData): string | null {
  const zk = (data.zkNumber || '').trim();
  if (!zk) return 'Podaj numer ZK.';
  if (zk.length > 60) return 'Numer ZK nie może przekraczać 60 znaków.';

  if (!(data.companyId || '').trim() || !(data.clientName || '').trim()) {
    return 'Wybierz klienta z kartoteki firm B2B.';
  }

  const desc = (data.serviceDescription || '').trim();
  if (!desc) return 'Podaj opis usługi.';
  if (desc.length > 600) return 'Opis usługi nie może przekraczać 600 znaków.';

  const responsible = (data.responsiblePerson || '').trim();
  if (!responsible) return 'Podaj osobę odpowiedzialną.';
  if (responsible.length > 120) return 'Pole odpowiedzialny nie może przekraczać 120 znaków.';

  const forecast = (data.forecastCompletionDate || '').trim();
  if (!isValidIsoDateStr(forecast)) {
    return 'Podaj poprawny prognozowany termin realizacji (RRRR-MM-DD).';
  }

  if ((data.notes || '').length > 1500) {
    return 'Uwagi nie mogą przekraczać 1500 znaków.';
  }

  return null;
}

export function appendUnbilledHistory(
  existing: readonly UnbilledServiceHistoryEntry[] | undefined,
  entry: Omit<UnbilledServiceHistoryEntry, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): UnbilledServiceHistoryEntry[] {
  const normalizedExisting = Array.isArray(existing) ? existing.slice() : [];
  const nextEntry: UnbilledServiceHistoryEntry = {
    id:
      (entry.id || '').trim() ||
      `hist_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: (entry.timestamp || '').trim() || new Date().toISOString(),
    actorUid: (entry.actorUid || 'system').trim().slice(0, 128) || 'system',
    actorName: (entry.actorName || 'Pracownik ADD').trim().slice(0, 120) || 'Pracownik ADD',
    action: entry.action,
    ...(entry.fromStatus ? { fromStatus: entry.fromStatus } : {}),
    ...(entry.toStatus ? { toStatus: entry.toStatus } : {}),
    note: (entry.note || '').trim().slice(0, 400),
  };

  return [...normalizedExisting, nextEntry].slice(-UNBILLED_SERVICE_HISTORY_LIMIT);
}

export interface UnbilledServiceEmailDraft {
  subject: string;
  body: string;
  fullText: string;
}

/**
 * Generates email subject and body for a single unbilled service record
 * (used both for direct Gmail confirmation send and clipboard copy).
 */
export function buildUnbilledServiceEmailDraft(
  item: UnbilledService,
  options?: {
    todayIso?: string;
    senderName?: string;
  }
): UnbilledServiceEmailDraft {
  const todayIso = options?.todayIso ?? getTodayIso();
  const evaluation = evaluateUnbilledServiceDeadline(item, todayIso);
  const statusLabel = getEffectiveUnbilledStatusLabel(item, todayIso);
  const dateLabel = item.forecastCompletionDate
    ? formatPlDate(item.forecastCompletionDate)
    : 'brak terminu';

  let subjectAction = 'Prośba o status realizacji i fakturowania';
  if (evaluation.isOverdue) {
    subjectAction = `PILNE: Przekroczony termin realizacji (${evaluation.summaryText})`;
  } else if (item.status === 'ready_for_invoice') {
    subjectAction = 'Zrealizowano — do wystawienia faktury';
  } else if (item.status === 'closed') {
    subjectAction = 'Potwierdzenie zamknięcia i zafakturowania';
  } else if (item.status === 'cancelled') {
    subjectAction = 'Informacja o anulowaniu pozycji';
  }

  const subject = `[ZK ${item.zkNumber}] ${item.clientName} — ${subjectAction}`;

  const lines: string[] = [
    'Cześć,',
    '',
    evaluation.isOverdue
      ? `proszę o pilną informację w sprawie niezafakturowanej usługi, której prognozowany termin realizacji został przekroczony (${evaluation.summaryText}):`
      : item.status === 'ready_for_invoice'
        ? 'poniższa usługa została potwierdzona jako zrealizowana i oczekuje na wystawienie faktury:'
        : 'przesyłam informację dotyczącą pozycji w module Kontrola niezafakturowanych usług:',
    '',
    `• Numer ZK: ${item.zkNumber}`,
    `• Klient: ${item.clientName}`,
    `• Opis usługi: ${item.serviceDescription}`,
    `• Odpowiedzialny: ${item.responsiblePerson}`,
    `• Prognozowany termin realizacji: ${dateLabel}`,
    `• Aktualny status: ${statusLabel}${evaluation.isOverdue ? ` (${evaluation.summaryText})` : ''}`,
  ];

  if (item.invoiceNumberRef) {
    lines.push(`• Numer faktury: ${item.invoiceNumberRef}`);
  }
  if (item.notes && item.notes.trim()) {
    lines.push(`• Uwagi: ${item.notes.trim()}`);
  }

  lines.push('');
  if (item.status === 'open') {
    lines.push('Proszę o potwierdzenie terminu zakończenia prac albo informację, czy usługę można skierować do fakturowania.');
  } else if (item.status === 'ready_for_invoice') {
    lines.push('Proszę o wystawienie faktury oraz przekazanie numeru dokumentu do zamknięcia pozycji w panelu.');
  } else {
    lines.push('Wiadomość informacyjna z rejestru ADD Panel.');
  }

  if (options?.senderName && options.senderName.trim()) {
    lines.push('');
    lines.push('Pozdrawiam,');
    lines.push(options.senderName.trim());
  }

  const body = lines.join('\n');
  const fullText = `Temat: ${subject}\n\n${body}`;
  return { subject, body, fullText };
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildUnbilledServicesCsvContent(
  items: readonly UnbilledService[],
  todayIso: string = getTodayIso()
): string {
  const headers = [
    'Numer ZK',
    'Klient',
    'Status',
    'Po terminie',
    'Opis usługi',
    'Odpowiedzialny',
    'Prognozowany termin',
    'Potwierdzenie realizacji',
    'Potwierdzenie fakturowania',
    'Numer faktury',
    'Uwagi',
  ];

  const rows = items.map((item) => {
    const overdue = isUnbilledServiceOverdue(item, todayIso);
    const completionInfo = item.completionConfirmedAt
      ? `${item.completionConfirmedBy || '—'} (${item.completionConfirmedAt.slice(0, 10)})`
      : '—';
    const invoicingInfo = item.invoicingConfirmedAt
      ? `${item.invoicingConfirmedBy || '—'} (${item.invoicingConfirmedAt.slice(0, 10)})`
      : '—';

    return [
      item.zkNumber,
      item.clientName,
      UNBILLED_SERVICE_STATUS_LABELS[item.status],
      overdue ? 'TAK' : 'NIE',
      item.serviceDescription,
      item.responsiblePerson,
      item.forecastCompletionDate,
      completionInfo,
      invoicingInfo,
      item.invoiceNumberRef || '',
      item.notes || '',
    ]
      .map(escapeCsvCell)
      .join(';');
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(';'), ...rows].join('\n');
}

export function exportUnbilledServicesCsv(
  items: readonly UnbilledService[],
  todayIso: string = getTodayIso()
): void {
  const csv = buildUnbilledServicesCsvContent(items, todayIso);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `add-niezafakturowane-uslugi-${todayIso}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
