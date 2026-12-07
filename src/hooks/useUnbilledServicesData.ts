import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  UnbilledService,
  UnbilledServiceFormData,
  UnbilledServiceHistoryEntry,
  UnbilledServiceStatus,
} from '../types/admin';
import type { EffectivePermissions } from '../utils/rbac';
import { recordAuditEvent } from '../services/auditService';
import {
  appendUnbilledHistory,
  UNBILLED_SERVICE_STATUS_LABELS,
  validateUnbilledServiceForm,
} from '../utils/unbilledServicesUtils';

function normalizeHistoryEntry(raw: unknown, idx: number): UnbilledServiceHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action =
    obj.action === 'created' ||
    obj.action === 'updated' ||
    obj.action === 'completion_request_sent' ||
    obj.action === 'completion_confirmed' ||
    obj.action === 'invoicing_confirmed' ||
    obj.action === 'cancelled' ||
    obj.action === 'reopened'
      ? obj.action
      : 'updated';

  const validStatus = (val: unknown): UnbilledServiceStatus | undefined =>
    val === 'open' ||
    val === 'ready_for_invoice' ||
    val === 'closed' ||
    val === 'cancelled'
      ? val
      : undefined;

  const fromStatus = validStatus(obj.fromStatus);
  const toStatus = validStatus(obj.toStatus);

  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `hist_${idx}`,
    timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : '',
    actorUid: typeof obj.actorUid === 'string' ? obj.actorUid : '',
    actorName: typeof obj.actorName === 'string' && obj.actorName ? obj.actorName : 'Pracownik ADD',
    action,
    ...(fromStatus ? { fromStatus } : {}),
    ...(toStatus ? { toStatus } : {}),
    note: typeof obj.note === 'string' ? obj.note : '',
  };
}

function normalizeUnbilledService(id: string, raw: Record<string, unknown>): UnbilledService {
  const status: UnbilledServiceStatus =
    raw.status === 'open' ||
    raw.status === 'ready_for_invoice' ||
    raw.status === 'closed' ||
    raw.status === 'cancelled'
      ? raw.status
      : 'open';

  const changeHistory = Array.isArray(raw.changeHistory)
    ? raw.changeHistory
        .map((entry, idx) => normalizeHistoryEntry(entry, idx))
        .filter((e): e is UnbilledServiceHistoryEntry => Boolean(e))
    : [];

  return {
    id,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
    zkNumber: typeof raw.zkNumber === 'string' ? raw.zkNumber : '',
    companyId: typeof raw.companyId === 'string' ? raw.companyId : '',
    clientName: typeof raw.clientName === 'string' ? raw.clientName : '',
    serviceDescription:
      typeof raw.serviceDescription === 'string' ? raw.serviceDescription : '',
    responsiblePerson:
      typeof raw.responsiblePerson === 'string' ? raw.responsiblePerson : '',
    forecastCompletionDate:
      typeof raw.forecastCompletionDate === 'string' ? raw.forecastCompletionDate : '',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    status,
    completionConfirmedAt:
      typeof raw.completionConfirmedAt === 'string' ? raw.completionConfirmedAt : '',
    completionConfirmedBy:
      typeof raw.completionConfirmedBy === 'string' ? raw.completionConfirmedBy : '',
    invoicingConfirmedAt:
      typeof raw.invoicingConfirmedAt === 'string' ? raw.invoicingConfirmedAt : '',
    invoicingConfirmedBy:
      typeof raw.invoicingConfirmedBy === 'string' ? raw.invoicingConfirmedBy : '',
    invoiceNumberRef:
      typeof raw.invoiceNumberRef === 'string' ? raw.invoiceNumberRef : '',
    changeHistory,
    createdAt: raw.createdAt as UnbilledService['createdAt'],
    updatedAt: raw.updatedAt as UnbilledService['updatedAt'],
  };
}

export function useUnbilledServicesData(
  user: User | null,
  canAccessUnbilledServices: boolean,
  effectivePermissions: EffectivePermissions,
  actorName: string
) {
  const [unbilledServices, setUnbilledServices] = useState<UnbilledService[]>([]);
  const [loadingUnbilledServices, setLoadingUnbilledServices] = useState<boolean>(true);

  useEffect(() => {
    if (!user || !canAccessUnbilledServices) {
      setUnbilledServices([]);
      setLoadingUnbilledServices(false);
      return;
    }

    setLoadingUnbilledServices(true);
    const q = query(
      collection(db, 'unbilledServices'),
      orderBy('forecastCompletionDate', 'asc'),
      limit(300)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeUnbilledService(d.id, d.data() as Record<string, unknown>)
        );
        setUnbilledServices(list);
        setLoadingUnbilledServices(false);
      },
      (err) => {
        setLoadingUnbilledServices(false);
        handleFirestoreError(err, OperationType.LIST, 'unbilledServices');
      }
    );

    return () => unsub();
  }, [user, canAccessUnbilledServices]);

  const resolveActorName = useCallback(
    () => (actorName || user?.displayName || user?.email || 'Pracownik ADD').trim().slice(0, 120),
    [actorName, user]
  );

  const createUnbilledService = useCallback(
    async (data: UnbilledServiceFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.create) {
        throw new Error('Brak uprawnień do tworzenia pozycji niezafakturowanych usług.');
      }

      const cleaned: UnbilledServiceFormData = {
        zkNumber: data.zkNumber.trim().slice(0, 60),
        companyId: data.companyId.trim().slice(0, 128),
        clientName: data.clientName.trim().slice(0, 160),
        serviceDescription: data.serviceDescription.trim().slice(0, 600),
        responsiblePerson: data.responsiblePerson.trim().slice(0, 120),
        forecastCompletionDate: data.forecastCompletionDate.trim().slice(0, 10),
        notes: (data.notes || '').trim().slice(0, 1500),
      };

      const validationError = validateUnbilledServiceForm(cleaned);
      if (validationError) throw new Error(validationError);

      const who = resolveActorName();
      const history = appendUnbilledHistory([], {
        actorUid: user.uid,
        actorName: who,
        action: 'created',
        toStatus: 'open',
        note: `Utworzono pozycję ZK ${cleaned.zkNumber} (termin: ${cleaned.forecastCompletionDate}).`,
      });

      try {
        const docRef = await addDoc(collection(db, 'unbilledServices'), {
          ownerId: user.uid,
          ...cleaned,
          status: 'open',
          completionConfirmedAt: '',
          completionConfirmedBy: '',
          invoicingConfirmedAt: '',
          invoicingConfirmedBy: '',
          invoiceNumberRef: '',
          changeHistory: history,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'create',
          entityId: docRef.id,
          entityLabel: `${cleaned.zkNumber} · ${cleaned.clientName}`,
          summary: `Dodano niezafakturowaną usługę ${cleaned.zkNumber} dla ${cleaned.clientName} (odpowiedzialny: ${cleaned.responsiblePerson}, termin: ${cleaned.forecastCompletionDate}).`,
          actorName: who,
        });

        return docRef.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'unbilledServices');
        throw err;
      }
    },
    [user, effectivePermissions.modules.unbilledServices.create, resolveActorName]
  );

  const updateUnbilledService = useCallback(
    async (
      id: string,
      data: UnbilledServiceFormData,
      existing: UnbilledService
    ): Promise<void> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.edit) {
        throw new Error('Brak uprawnień do edycji niezafakturowanych usług.');
      }

      const cleaned: UnbilledServiceFormData = {
        zkNumber: data.zkNumber.trim().slice(0, 60),
        companyId: data.companyId.trim().slice(0, 128),
        clientName: data.clientName.trim().slice(0, 160),
        serviceDescription: data.serviceDescription.trim().slice(0, 600),
        responsiblePerson: data.responsiblePerson.trim().slice(0, 120),
        forecastCompletionDate: data.forecastCompletionDate.trim().slice(0, 10),
        notes: (data.notes || '').trim().slice(0, 1500),
      };

      const validationError = validateUnbilledServiceForm(cleaned);
      if (validationError) throw new Error(validationError);

      const changedFields: string[] = [];
      if (cleaned.zkNumber !== existing.zkNumber) changedFields.push('numer ZK');
      if (cleaned.companyId !== existing.companyId) changedFields.push('klient');
      if (cleaned.serviceDescription !== existing.serviceDescription) changedFields.push('opis usługi');
      if (cleaned.responsiblePerson !== existing.responsiblePerson) changedFields.push('odpowiedzialny');
      if (cleaned.forecastCompletionDate !== existing.forecastCompletionDate) {
        changedFields.push(`prognozowany termin (${existing.forecastCompletionDate} → ${cleaned.forecastCompletionDate})`);
      }
      if (cleaned.notes !== existing.notes) changedFields.push('uwagi');

      const who = resolveActorName();
      const historyNote =
        changedFields.length > 0
          ? `Zaktualizowano: ${changedFields.join(', ')}.`
          : 'Zapisano korektę pozycji.';

      const nextHistory = appendUnbilledHistory(existing.changeHistory, {
        actorUid: user.uid,
        actorName: who,
        action: 'updated',
        fromStatus: existing.status,
        toStatus: existing.status,
        note: historyNote,
      });

      try {
        await updateDoc(doc(db, 'unbilledServices', id), {
          ...cleaned,
          changeHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'update',
          entityId: id,
          entityLabel: `${cleaned.zkNumber} · ${cleaned.clientName}`,
          summary: `${historyNote}`,
          actorName: who,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `unbilledServices/${id}`);
      }
    },
    [user, effectivePermissions.modules.unbilledServices.edit, resolveActorName]
  );

  const confirmServiceCompletion = useCallback(
    async (params: { item: UnbilledService; note?: string }): Promise<void> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.edit) {
        throw new Error('Brak uprawnień do potwierdzania realizacji usług.');
      }

      const { item, note } = params;
      if (item.status !== 'open') {
        throw new Error('Potwierdzenie realizacji dotyczy wyłącznie otwartych pozycji.');
      }

      const who = resolveActorName();
      const nowIso = new Date().toISOString();
      const cleanNote = (note || '').trim().slice(0, 300);
      const historyNote = cleanNote
        ? `Ręcznie potwierdzono realizację usługi (${cleanNote}).`
        : 'Ręcznie potwierdzono realizację usługi — przekazano do fakturowania.';

      const nextHistory = appendUnbilledHistory(item.changeHistory, {
        actorUid: user.uid,
        actorName: who,
        action: 'completion_confirmed',
        fromStatus: item.status,
        toStatus: 'ready_for_invoice',
        note: historyNote,
      });

      try {
        await updateDoc(doc(db, 'unbilledServices', item.id), {
          status: 'ready_for_invoice',
          completionConfirmedAt: nowIso,
          completionConfirmedBy: who,
          changeHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'status_change',
          entityId: item.id,
          entityLabel: `${item.zkNumber} · ${item.clientName}`,
          summary: `Potwierdzono realizację usługi ${item.zkNumber} (status: Do faktury).`,
          actorName: who,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `unbilledServices/${item.id}`);
      }
    },
    [user, effectivePermissions.modules.unbilledServices.edit, resolveActorName]
  );

  const confirmServiceInvoicing = useCallback(
    async (params: {
      item: UnbilledService;
      invoiceNumberRef?: string;
      note?: string;
    }): Promise<void> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.edit) {
        throw new Error('Brak uprawnień do potwierdzania fakturowania usług.');
      }

      const { item, invoiceNumberRef, note } = params;
      if (item.status !== 'open' && item.status !== 'ready_for_invoice') {
        throw new Error('Potwierdzenie fakturowania jest dostępne dla pozycji Otwartych lub Do faktury.');
      }

      const who = resolveActorName();
      const nowIso = new Date().toISOString();
      const cleanInvoiceRef = (invoiceNumberRef || '').trim().slice(0, 60);
      const cleanNote = (note || '').trim().slice(0, 300);

      const details: string[] = [];
      if (cleanInvoiceRef) details.push(`nr faktury: ${cleanInvoiceRef}`);
      if (cleanNote) details.push(cleanNote);
      const historyNote =
        details.length > 0
          ? `Ręcznie potwierdzono fakturowanie (${details.join(' · ')}).`
          : 'Ręcznie potwierdzono wystawienie faktury — pozycja zamknięta.';

      const nextHistory = appendUnbilledHistory(item.changeHistory, {
        actorUid: user.uid,
        actorName: who,
        action: 'invoicing_confirmed',
        fromStatus: item.status,
        toStatus: 'closed',
        note: historyNote,
      });

      try {
        await updateDoc(doc(db, 'unbilledServices', item.id), {
          status: 'closed',
          invoicingConfirmedAt: nowIso,
          invoicingConfirmedBy: who,
          invoiceNumberRef: cleanInvoiceRef,
          changeHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'status_change',
          entityId: item.id,
          entityLabel: `${item.zkNumber} · ${item.clientName}`,
          summary: `Potwierdzono zafakturowanie ${item.zkNumber}${cleanInvoiceRef ? ` (${cleanInvoiceRef})` : ''} — status: Zamknięte.`,
          actorName: who,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `unbilledServices/${item.id}`);
      }
    },
    [user, effectivePermissions.modules.unbilledServices.edit, resolveActorName]
  );

  const changeUnbilledServiceStatus = useCallback(
    async (params: {
      item: UnbilledService;
      nextStatus: 'cancelled' | 'open';
      note?: string;
    }): Promise<void> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.edit) {
        throw new Error('Brak uprawnień do zmiany statusu niezafakturowanych usług.');
      }

      const { item, nextStatus, note } = params;
      if (item.status === nextStatus) return;

      const who = resolveActorName();
      const cleanNote = (note || '').trim().slice(0, 300);
      const action = nextStatus === 'cancelled' ? 'cancelled' : 'reopened';
      const historyNote = cleanNote
        ? `${UNBILLED_SERVICE_STATUS_LABELS[item.status]} → ${UNBILLED_SERVICE_STATUS_LABELS[nextStatus]}: ${cleanNote}`
        : `Zmiana statusu: ${UNBILLED_SERVICE_STATUS_LABELS[item.status]} → ${UNBILLED_SERVICE_STATUS_LABELS[nextStatus]}.`;

      const nextHistory = appendUnbilledHistory(item.changeHistory, {
        actorUid: user.uid,
        actorName: who,
        action,
        fromStatus: item.status,
        toStatus: nextStatus,
        note: historyNote,
      });

      const resetPatch =
        nextStatus === 'open'
          ? {
              completionConfirmedAt: '',
              completionConfirmedBy: '',
              invoicingConfirmedAt: '',
              invoicingConfirmedBy: '',
              invoiceNumberRef: '',
            }
          : {};

      try {
        await updateDoc(doc(db, 'unbilledServices', item.id), {
          status: nextStatus,
          ...resetPatch,
          changeHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'status_change',
          entityId: item.id,
          entityLabel: `${item.zkNumber} · ${item.clientName}`,
          summary: historyNote,
          actorName: who,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `unbilledServices/${item.id}`);
      }
    },
    [user, effectivePermissions.modules.unbilledServices.edit, resolveActorName]
  );

  const deleteUnbilledService = useCallback(
    async (item: UnbilledService): Promise<void> => {
      if (!user) throw new Error('Wymagane zalogowanie.');
      if (!effectivePermissions.modules.unbilledServices.delete) {
        throw new Error('Brak uprawnień do usuwania pozycji niezafakturowanych usług.');
      }

      const who = resolveActorName();
      try {
        await deleteDoc(doc(db, 'unbilledServices', item.id));

        recordAuditEvent(user, {
          module: 'unbilledServices',
          action: 'delete',
          entityId: item.id,
          entityLabel: `${item.zkNumber} · ${item.clientName}`,
          summary: `Usunięto pozycję niezafakturowanej usługi ${item.zkNumber} (${item.clientName}).`,
          actorName: who,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `unbilledServices/${item.id}`);
      }
    },
    [user, effectivePermissions.modules.unbilledServices.delete, resolveActorName]
  );

  const recordUnbilledCompletionRequestSent = useCallback(
    async (item: UnbilledService, recipientEmail: string): Promise<void> => {
      if (!user || !effectivePermissions.modules.unbilledServices.edit) return;
      const who = resolveActorName();
      const cleanRecipient = (recipientEmail || '').trim().slice(0, 160);
      const historyNote = cleanRecipient
        ? `Wysłano prośbę o potwierdzenie realizacji przez Gmail na adres ${cleanRecipient}.`
        : 'Wysłano prośbę o potwierdzenie realizacji przez Gmail.';

      const nextHistory = appendUnbilledHistory(item.changeHistory, {
        actorUid: user.uid,
        actorName: who,
        action: 'completion_request_sent',
        fromStatus: item.status,
        toStatus: item.status,
        note: historyNote,
      });

      await updateDoc(doc(db, 'unbilledServices', item.id), {
        changeHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });

      recordAuditEvent(user, {
        module: 'unbilledServices',
        action: 'update',
        entityId: item.id,
        entityLabel: `${item.zkNumber} · ${item.clientName}`,
        summary: historyNote,
        actorName: who,
      });
    },
    [user, effectivePermissions.modules.unbilledServices.edit, resolveActorName]
  );

  return {
    unbilledServices,
    loadingUnbilledServices,
    createUnbilledService,
    updateUnbilledService,
    confirmServiceCompletion,
    confirmServiceInvoicing,
    changeUnbilledServiceStatus,
    deleteUnbilledService,
    recordUnbilledCompletionRequestSent,
  };
}
