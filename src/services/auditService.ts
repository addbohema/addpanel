import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import type { AuditLogAction, AuditLogModule } from '../types/admin';

export interface AuditEventInput {
  module: AuditLogModule;
  action: AuditLogAction;
  entityId?: string;
  entityLabel: string;
  summary: string;
  actorName?: string;
}

const VALID_ID_CLEAN_RE = /[^a-zA-Z0-9_-]/g;

/**
 * Non-blocking, append-only audit trail writer.
 * Strictly truncates fields to match `firebase-blueprint.json` and `firestore.rules`.
 * Never throws so primary user operations remain resilient.
 */
export function recordAuditEvent(user: User | null | undefined, input: AuditEventInput): void {
  if (!user || !user.uid || !user.email) return;

  const actorEmail = user.email.trim().toLowerCase().slice(0, 160);
  const actorName = (
    input.actorName ||
    user.displayName ||
    actorEmail.split('@')[0] ||
    'Pracownik ADD'
  )
    .trim()
    .slice(0, 120) || 'Pracownik ADD';

  const entityId = String(input.entityId || '')
    .trim()
    .replace(VALID_ID_CLEAN_RE, '_')
    .slice(0, 128);

  const entityLabel =
    String(input.entityLabel || 'Rekord')
      .trim()
      .slice(0, 160) || 'Rekord';

  const summary =
    String(input.summary || `${getAuditActionLabel(input.action)}: ${entityLabel}`)
      .trim()
      .slice(0, 400) || 'Zdarzenie systemowe';

  void addDoc(collection(db, 'auditLogs'), {
    actorUid: user.uid,
    actorEmail,
    actorName,
    module: input.module,
    action: input.action,
    entityId,
    entityLabel,
    summary,
    createdAt: serverTimestamp(),
  }).catch((err) => {
    console.warn('Audit log write skipped:', err);
  });
}

export function getAuditModuleLabel(module: AuditLogModule): string {
  switch (module) {
    case 'offers':
      return 'Oferty handlowe';
    case 'catalog':
      return 'Katalog urządzeń';
    case 'hikvision':
      return 'Zamówienia Hikvision';
    case 'invoices':
      return 'Dokumenty okresowe';
    case 'inspections':
      return 'Przeglądy serwisowe';
    case 'support':
      return 'Wsparcie techniczne';
    case 'fleet':
      return 'Flota';
    case 'companies':
      return 'Firmy i Obiekty B2B';
    case 'packages':
      return 'Paczki zagraniczne';
    case 'contracts':
      return 'Umowy i Gwarancje';
    case 'unbilledServices':
      return 'Niezafakturowane usługi';
    case 'team':
      return 'Zespół i uprawnienia';
    case 'settings':
      return 'Ustawienia';
  }
}

export function getAuditActionLabel(action: AuditLogAction): string {
  switch (action) {
    case 'create':
      return 'Dodano';
    case 'update':
      return 'Zmieniono';
    case 'status_change':
      return 'Zmiana statusu';
    case 'price_change':
      return 'Zmiana ceny';
    case 'archive':
      return 'Archiwizacja';
    case 'delete':
      return 'Usunięto';
  }
}
