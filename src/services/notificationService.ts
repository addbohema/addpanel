import type {
  DeliveryStatus,
  NotificationServerConfig,
  ReminderType,
  Vehicle,
} from '../types/fleet';
import {
  evaluateInspectionDeadline,
  evaluateInsuranceDeadline,
  evaluateOilDeadline,
  formatKm,
  formatPlDate,
  getReminderTypeLabel,
} from '../utils/fleetUtils';
import { authorizedFetch } from './apiClient';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function fetchNotificationConfig(): Promise<NotificationServerConfig> {
  const res = await authorizedFetch('/api/notifications/config');
  if (!res.ok) {
    throw new Error('Nie udało się pobrać konfiguracji powiadomień.');
  }
  return res.json();
}

export async function registerWebPush(
  vapidPublicKey: string,
  userId?: string
): Promise<{ permission: NotificationPermission; subscribed: boolean; note: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      permission: 'denied',
      subscribed: false,
      note: 'Twoja przeglądarka nie obsługuje powiadomień Web Push.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      permission,
      subscribed: false,
      note: 'Brak zgody na powiadomienia w przeglądarce. Zezwól na powiadomienia w ustawieniach witryny.',
    };
  }

  let subscribed = false;
  if ('serviceWorker' in navigator && 'PushManager' in window && vapidPublicKey) {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }
      const res = await authorizedFetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: subscription.toJSON(), userId }),
      });
      subscribed = res.ok;
    } catch {
      // Sandboxed iframe environments may restrict PushManager while allowing Notification API
      subscribed = false;
    }
  }

  return {
    permission,
    subscribed,
    note: subscribed
      ? 'Subskrypcja Web Push (Service Worker + VAPID) została aktywowana.'
      : 'Powiadomienia przeglądarki zostały aktywowane.',
  };
}

export function buildReminderPayload(vehicle: Vehicle, type: ReminderType) {
  const evaluation =
    type === 'oil'
      ? evaluateOilDeadline(vehicle)
      : type === 'inspection'
        ? evaluateInspectionDeadline(vehicle)
        : evaluateInsuranceDeadline(vehicle);

  const typeLabel = getReminderTypeLabel(type);
  const urgencyLabel =
    evaluation.urgency === 'overdue'
      ? 'PILNE — PRZEKROCZONY TERMIN'
      : evaluation.urgency === 'warning'
        ? 'ZBLIŻAJĄCY SIĘ TERMIN'
        : 'INFORMACJA O TERMINIE';

  const vehicleLabel = `${vehicle.make} ${vehicle.model}`;
  const dueDateFormatted = formatPlDate(evaluation.dueDate);

  const subject = `[ADD Panel · Flota] ${typeLabel} — ${vehicle.plateNumber} (${dueDateFormatted})`;

  let message = '';
  if (type === 'oil') {
    message = `Przypomnienie o wymianie oleju dla pojazdu ${vehicleLabel} (${vehicle.plateNumber}). Zaplanowany termin: ${dueDateFormatted} lub przy przebiegu ${formatKm(vehicle.oilNextMileage)} (aktualny przebieg: ${formatKm(vehicle.currentMileage)}). Status: ${evaluation.summaryText}.`;
  } else if (type === 'inspection') {
    message = `Przypomnienie o okresowym badaniu technicznym dla pojazdu ${vehicleLabel} (${vehicle.plateNumber}). Ważność przeglądu upływa ${dueDateFormatted}. Stacja: ${vehicle.inspectionStation || 'dowolna OSKP'}. Status: ${evaluation.summaryText}.`;
  } else {
    message = `Przypomnienie o odnowieniu polisy ubezpieczeniowej (${vehicle.insuranceScope || 'OC/AC'}) w ${vehicle.insuranceProvider || 'ubezpieczyciel'} nr ${vehicle.insurancePolicyNumber || '—'} dla pojazdu ${vehicleLabel} (${vehicle.plateNumber}). Koniec ochrony: ${dueDateFormatted}. Status: ${evaluation.summaryText}.`;
  }

  return {
    evaluation,
    typeLabel,
    urgencyLabel,
    vehicleLabel,
    dueDateFormatted,
    subject,
    message,
  };
}

export interface EmailDispatchResult {
  ok: boolean;
  deliveryStatus: DeliveryStatus;
  htmlPreview?: string;
  note?: string;
  error?: string;
  recipient: string;
  subject: string;
  message: string;
  dueDate: string;
}

export async function dispatchVehicleEmailReminder(
  vehicle: Vehicle,
  type: ReminderType,
  fallbackEmail: string
): Promise<EmailDispatchResult> {
  const payload = buildReminderPayload(vehicle, type);
  const recipient = vehicle.driverEmail || vehicle.additionalNotifyEmail || fallbackEmail;
  const cc =
    vehicle.additionalNotifyEmail && vehicle.additionalNotifyEmail !== recipient
      ? vehicle.additionalNotifyEmail
      : undefined;

  const res = await authorizedFetch('/api/reminders/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: recipient,
      cc,
      subject: payload.subject,
      message: payload.message,
      plateNumber: vehicle.plateNumber,
      vehicleLabel: payload.vehicleLabel,
      driverName: vehicle.driverName,
      reminderTypeLabel: payload.typeLabel,
      dueDate: payload.dueDateFormatted,
      urgencyLabel: payload.urgencyLabel,
      currentMileage: type === 'oil' ? vehicle.currentMileage : undefined,
      targetMileage: type === 'oil' ? vehicle.oilNextMileage : undefined,
    }),
  });

  const data = await res.json();
  return {
    ok: Boolean(data.ok),
    deliveryStatus: (data.deliveryStatus as DeliveryStatus) || (res.ok ? 'preview_logged' : 'failed'),
    htmlPreview: data.htmlPreview,
    note: data.note,
    error: data.error,
    recipient,
    subject: payload.subject,
    message: payload.message,
    dueDate: payload.dueDateFormatted,
  };
}

export interface PushDispatchResult {
  ok: boolean;
  deliveryStatus: DeliveryStatus;
  subject: string;
  message: string;
  dueDate: string;
  note: string;
}

export async function dispatchVehiclePushReminder(
  vehicle: Vehicle,
  type: ReminderType
): Promise<PushDispatchResult> {
  const payload = buildReminderPayload(vehicle, type);
  const title = `ADD Panel · ${vehicle.plateNumber} — ${payload.typeLabel}`;
  const body = `${payload.evaluation.summaryText} (termin: ${payload.dueDateFormatted})`;

  // 1. Trigger server Web Push broadcast for subscribed devices
  let serverDelivered = 0;
  try {
    const res = await authorizedFetch('/api/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        body,
        vehicleId: vehicle.id,
        tag: `add-flota-${vehicle.id}-${type}`,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      serverDelivered = data.deliveredCount || 0;
    }
  } catch {
    // Continue to local Notification API check
  }

  // 2. Display immediate browser notification when permission is granted
  let localShown = false;
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {
        // Ignore if blocked in iframe
      }
    }
    if (Notification.permission === 'granted') {
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.showNotification(title, {
              body,
              icon: '/assets/aistudio/logo_add_79e45cd0.svg',
              tag: `add-flota-${vehicle.id}-${type}`,
            });
            localShown = true;
          }
        }
        if (!localShown) {
          new Notification(title, {
            body,
            icon: '/assets/aistudio/logo_add_79e45cd0.svg',
            tag: `add-flota-${vehicle.id}-${type}`,
          });
          localShown = true;
        }
      } catch {
        localShown = false;
      }
    }
  }

  const delivered = serverDelivered > 0 || localShown;
  return {
    ok: true,
    deliveryStatus: delivered ? 'delivered' : 'preview_logged',
    subject: title,
    message: payload.message,
    dueDate: payload.dueDateFormatted,
    note: delivered
      ? 'Powiadomienie push zostało dostarczone na urządzenie.'
      : 'Powiadomienie push zostało zarejestrowane w dzienniku (zezwalaj na powiadomienia w przeglądarce, aby wyświetlać alerty systemowe).',
  };
}
