import type {
  BackgroundReminderServerStatus,
  BackgroundReminderSettings,
  HikvisionOrder,
  RecurringInvoice,
  ServiceInspection,
  SupportLog,
} from '../types/admin';
import type { Vehicle } from '../types/fleet';
import { collectAllAdminUrgentTasks, getTodayIso } from '../utils/adminUtils';
import { authorizedFetch } from './apiClient';

export interface DigestItemPayload {
  moduleLabel: string;
  title: string;
  subtitle: string;
  dueDate: string;
  urgencyLabel: string;
  severity: 'overdue' | 'warning' | 'today';
}

export const DEFAULT_BACKGROUND_REMINDER_SETTINGS: BackgroundReminderSettings = {
  enabled: false,
  recipientEmail: '',
  ccEmail: '',
  intervalHours: 24,
  sendHourLocal: 8,
  includeFleet: true,
  includeInvoices: true,
  includeInspections: true,
  includeHikvision: true,
  includeSupportCalls: true,
  lastDispatchedAt: '',
};

/**
 * Builds the sanitized operational deadline digest according to enabled module toggles.
 */
export function buildBackgroundDigestItems(params: {
  settings: BackgroundReminderSettings;
  vehicles: Vehicle[];
  hikvisionOrders: HikvisionOrder[];
  recurringInvoices: RecurringInvoice[];
  serviceInspections: ServiceInspection[];
  supportLogs: SupportLog[];
}): DigestItemPayload[] {
  const { settings } = params;
  const urgentTasks = collectAllAdminUrgentTasks({
    vehicles: settings.includeFleet ? params.vehicles : [],
    hikvisionOrders: settings.includeHikvision ? params.hikvisionOrders : [],
    recurringInvoices: settings.includeInvoices ? params.recurringInvoices : [],
    serviceInspections: settings.includeInspections ? params.serviceInspections : [],
  });

  const items: DigestItemPayload[] = urgentTasks.map((t) => ({
    moduleLabel: t.moduleLabel,
    title: t.title,
    subtitle: t.subtitle,
    dueDate: t.dueDate,
    urgencyLabel: t.summaryText,
    severity:
      t.daysRemaining < 0 ? 'overdue' : t.daysRemaining === 0 ? 'today' : 'warning',
  }));

  if (settings.includeSupportCalls) {
    const today = getTodayIso();
    const soonLimit = new Date();
    soonLimit.setDate(soonLimit.getDate() + 3);
    const soonIso = soonLimit.toISOString().slice(0, 10);

    const upcomingCalls = params.supportLogs
      .filter((l) => l.status === 'planned' && l.date >= today && l.date <= soonIso)
      .sort((a, b) => `${a.date} ${a.startTime || ''}`.localeCompare(`${b.date} ${b.startTime || ''}`));

    for (const call of upcomingCalls) {
      items.push({
        moduleLabel: 'Wsparcie',
        title: `Zaplanowany call: ${call.clientName}`,
        subtitle: `${call.startTime ? `${call.startTime}–${call.endTime || ''}` : `${call.hours}h`} · ${call.description.slice(0, 90)}`,
        dueDate: call.date,
        urgencyLabel: call.date === today ? 'Dzisiaj' : 'W najbliższych 3 dniach',
        severity: call.date === today ? 'today' : 'warning',
      });
    }
  }

  return items.slice(0, 80);
}

export async function fetchBackgroundReminderStatus(): Promise<BackgroundReminderServerStatus | null> {
  try {
    const res = await authorizedFetch('/api/reminders/background-status');
    if (!res.ok) return null;
    return (await res.json()) as BackgroundReminderServerStatus;
  } catch {
    return null;
  }
}

export async function syncBackgroundReminderSchedule(
  settings: BackgroundReminderSettings,
  items: DigestItemPayload[]
): Promise<BackgroundReminderServerStatus | null> {
  const res = await authorizedFetch('/api/reminders/background-sync', {
    method: 'POST',
    body: JSON.stringify({
      enabled: settings.enabled,
      recipientEmail: settings.recipientEmail,
      ccEmail: settings.ccEmail,
      intervalHours: settings.intervalHours,
      sendHourLocal: settings.sendHourLocal,
      items,
    }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Nie udało się zsynchronizować harmonogramu w tle.');
  }
  const data = (await res.json()) as { status?: BackgroundReminderServerStatus };
  return data.status || null;
}

export async function triggerBackgroundReminderNow(): Promise<{
  ok: boolean;
  status: 'sent' | 'preview_logged' | 'failed' | 'skipped';
  note?: string;
  htmlPreview?: string;
  statusPayload?: BackgroundReminderServerStatus;
}> {
  const res = await authorizedFetch('/api/reminders/background-send-now', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: 'sent' | 'preview_logged' | 'failed' | 'skipped';
    note?: string;
    error?: string;
    htmlPreview?: string;
    statusPayload?: BackgroundReminderServerStatus;
  };
  if (!res.ok && !data.status) {
    throw new Error(data.error || 'Nie udało się wysłać raportu w tle.');
  }
  return {
    ok: Boolean(data.ok),
    status: data.status || 'failed',
    note: data.note || data.error,
    htmlPreview: data.htmlPreview,
    statusPayload: data.statusPayload,
  };
}
