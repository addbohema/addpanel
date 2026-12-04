import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordAuditEvent } from '../services/auditService';
import type {
  DeliveryStatus,
  ReminderChannel,
  ReminderDispatch,
  ReminderType,
  ServiceCategory,
  ServiceLog,
  UserProfile,
  Vehicle,
  VehicleFormData,
} from '../types/fleet';
import {
  addMonthsToIso,
  buildSampleAddFleet,
  formatIsoDate,
  sanitizeVehicleForm,
} from '../utils/fleetUtils';
import {
  DEFAULT_ADMIN_DISPLAY_NAME,
  normalizeLegacyTestEmail,
} from '../utils/adminUtils';
import type { EffectivePermissions } from '../utils/rbac';

export function useFleetData(
  user: User | null,
  authReady: boolean,
  canAccessWorkspace: boolean,
  effectivePermissions?: EffectivePermissions
) {
  const canAccessFleet = effectivePermissions ? effectivePermissions.modules.fleet.view : true;
  const canCreateFleet = effectivePermissions ? effectivePermissions.modules.fleet.create : true;
  const canEditFleet = effectivePermissions ? effectivePermissions.modules.fleet.edit : true;
  const canDeleteFleet = effectivePermissions ? effectivePermissions.modules.fleet.delete : true;
  const canWriteFleetCosts = effectivePermissions
    ? effectivePermissions.modules.fleet.view &&
      (effectivePermissions.modules.fleet.create || effectivePermissions.modules.fleet.edit) &&
      effectivePermissions.canViewFleetCosts
    : false;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [reminders, setReminders] = useState<ReminderDispatch[]>([]);
  const [remindersLimit, setRemindersLimit] = useState(100);
  const [hasMoreReminders, setHasMoreReminders] = useState(false);
  const [loadingVehicles, setLoadingVehicles] = useState(true);
  const [loadingReminders, setLoadingReminders] = useState(true);

  // Ensure user profile exists & subscribe to own profile when authorized
  useEffect(() => {
    if (!authReady || !user || !canAccessWorkspace) {
      setProfile(null);
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    let cancelled = false;

    async function ensureProfile() {
      if (!user) return;
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists() && !cancelled) {
          const email = (user.email || 'flota@add-firma.pl').slice(0, 160);
          const normalizedReminderEmail = (
            normalizeLegacyTestEmail(email) || 'inna.mukha@add.pl'
          ).slice(0, 160);
          const isLegacyName = (user.displayName || '').trim().toLowerCase() === 'inna didenko';
          const initialDisplayName = isLegacyName
            ? DEFAULT_ADMIN_DISPLAY_NAME
            : (user.displayName || email.split('@')[0] || DEFAULT_ADMIN_DISPLAY_NAME).slice(0, 120);
          await setDoc(userRef, {
            ownerId: user.uid,
            email,
            displayName: initialDisplayName,
            defaultReminderEmail: normalizedReminderEmail,
            defaultDaysBefore: 14,
            emailEnabled: true,
            pushEnabled: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    }

    ensureProfile();

    const unsubProfile = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
    );

    return () => {
      cancelled = true;
      unsubProfile();
    };
  }, [authReady, user, canAccessWorkspace]);

  // Subscribe to SHARED company vehicles when authorized and permitted for Fleet
  useEffect(() => {
    if (!authReady || !user || !canAccessWorkspace || !canAccessFleet) {
      setVehicles([]);
      setLoadingVehicles(false);
      return;
    }
    setLoadingVehicles(true);

    const unsub = onSnapshot(
      query(collection(db, 'vehicles'), limit(300)),
      (snapshot) => {
        const list: Vehicle[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Vehicle, 'id'>),
        }));
        list.sort((a, b) => a.plateNumber.localeCompare(b.plateNumber, 'pl'));
        setVehicles(list);
        setLoadingVehicles(false);
      },
      (err) => {
        setLoadingVehicles(false);
        handleFirestoreError(err, OperationType.LIST, 'vehicles');
      }
    );

    return () => unsub();
  }, [authReady, user, canAccessWorkspace, canAccessFleet]);

  // Subscribe to SHARED company reminder dispatch logs (bounded & paginated for scale)
  useEffect(() => {
    if (!authReady || !user || !canAccessWorkspace || !canAccessFleet) {
      setReminders([]);
      setHasMoreReminders(false);
      setLoadingReminders(false);
      return;
    }
    setLoadingReminders(true);

    const unsub = onSnapshot(
      query(
        collection(db, 'reminders'),
        orderBy('createdAt', 'desc'),
        limit(remindersLimit + 1)
      ),
      (snapshot) => {
        setHasMoreReminders(snapshot.docs.length > remindersLimit);
        const list: ReminderDispatch[] = snapshot.docs.slice(0, remindersLimit).map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ReminderDispatch, 'id'>),
        }));
        setReminders(list);
        setLoadingReminders(false);
      },
      (err) => {
        setLoadingReminders(false);
        handleFirestoreError(err, OperationType.LIST, 'reminders');
      }
    );

    return () => unsub();
  }, [authReady, user, canAccessWorkspace, canAccessFleet, remindersLimit]);

  const loadMoreReminders = useCallback(() => {
    setRemindersLimit((prev) => Math.min(1000, prev + 100));
  }, []);

  const syncVehiclePrivateCosts = useCallback(
    async (vehicleId: string, ownerUid: string, insuranceCostPln: number) => {
      if (!canWriteFleetCosts) return;
      try {
        await setDoc(doc(db, 'vehicles', vehicleId, 'privateFinancials', 'costs'), {
          ownerId: ownerUid,
          parentId: vehicleId,
          amountNetPln: Math.min(500000, Math.max(0, Math.round(insuranceCostPln))),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Phase B dual-write vehicles/privateFinancials skipped:', err);
      }
    },
    [canWriteFleetCosts]
  );

  const createVehicle = useCallback(
    async (rawForm: VehicleFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canCreateFleet) throw new Error('Brak uprawnień do dodawania pojazdów we flocie.');
      const clean = sanitizeVehicleForm(rawForm);
      try {
        const ref = await addDoc(collection(db, 'vehicles'), {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await syncVehiclePrivateCosts(ref.id, user.uid, clean.insuranceCostPln);
        recordAuditEvent(user, {
          module: 'fleet',
          action: 'create',
          entityId: ref.id,
          entityLabel: `${clean.plateNumber} (${clean.make} ${clean.model})`,
          summary: `Dodano pojazd ${clean.plateNumber} (${clean.make} ${clean.model}).`,
        });
        return ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'vehicles');
      }
    },
    [user, canCreateFleet, syncVehiclePrivateCosts]
  );

  const updateVehicle = useCallback(
    async (vehicleId: string, rawForm: VehicleFormData): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canEditFleet) throw new Error('Brak uprawnień do edycji pojazdów we flocie.');
      const existingVeh = vehicles.find((v) => v.id === vehicleId);
      const clean = sanitizeVehicleForm(rawForm);
      // Preserve existing policy cost if editor lacks finance.fleet_costs permission
      if (!effectivePermissions?.canViewFleetCosts && existingVeh) {
        clean.insuranceCostPln = existingVeh.insuranceCostPln;
      }
      const rodoClean =
        clean.status === 'archived'
          ? {
              ...clean,
              driverName: '',
              driverEmail: '',
              additionalNotifyEmail: '',
              emailReminderEnabled: false,
              pushReminderEnabled: false,
            }
          : clean;
      try {
        await updateDoc(doc(db, 'vehicles', vehicleId), {
          ...rodoClean,
          updatedAt: serverTimestamp(),
        });
        await syncVehiclePrivateCosts(
          vehicleId,
          existingVeh?.ownerId || user.uid,
          rodoClean.insuranceCostPln
        );
        recordAuditEvent(user, {
          module: 'fleet',
          action: clean.status === 'archived' ? 'archive' : 'update',
          entityId: vehicleId,
          entityLabel: `${clean.plateNumber} (${clean.make} ${clean.model})`,
          summary:
            clean.status === 'archived'
              ? `Zarchiwizowano pojazd ${clean.plateNumber} i zanonimizowano dane kierowcy (RODO).`
              : `Zaktualizowano kartę pojazdu ${clean.plateNumber}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `vehicles/${vehicleId}`);
      }
    },
    [user, canEditFleet, vehicles, effectivePermissions?.canViewFleetCosts, syncVehiclePrivateCosts]
  );

  const updateOdometer = useCallback(
    async (vehicleId: string, mileage: number): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canEditFleet) throw new Error('Brak uprawnień do aktualizacji przebiegu.');
      const safeMileage = Math.min(2000000, Math.max(0, Math.round(mileage)));
      try {
        await updateDoc(doc(db, 'vehicles', vehicleId), {
          currentMileage: safeMileage,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `vehicles/${vehicleId}`);
      }
    },
    [user, canEditFleet]
  );

  const updateVehicleReminderSettings = useCallback(
    async (
      vehicleId: string,
      patch: {
        driverEmail: string;
        emailReminderEnabled: boolean;
        pushReminderEnabled: boolean;
        reminderDaysBefore: number;
        oilReminderKmBefore: number;
        additionalNotifyEmail: string;
      }
    ): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canEditFleet) throw new Error('Brak uprawnień do zmiany ustawień przypomnień floty.');
      const cleanDriverEmail = patch.driverEmail.trim().slice(0, 160);
      const cleanAdditionalEmail = patch.additionalNotifyEmail.trim().slice(0, 160);
      if (cleanDriverEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanDriverEmail)) {
        throw new Error('Podaj poprawny adres e-mail kierowcy lub pozostaw pole puste.');
      }
      if (cleanAdditionalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAdditionalEmail)) {
        throw new Error('Podaj poprawny dodatkowy adres e-mail (DW) lub pozostaw pole puste.');
      }
      try {
        await updateDoc(doc(db, 'vehicles', vehicleId), {
          driverEmail: cleanDriverEmail,
          emailReminderEnabled: Boolean(patch.emailReminderEnabled),
          pushReminderEnabled: Boolean(patch.pushReminderEnabled),
          reminderDaysBefore: Math.min(90, Math.max(1, Math.round(patch.reminderDaysBefore))),
          oilReminderKmBefore: Math.min(10000, Math.max(100, Math.round(patch.oilReminderKmBefore))),
          additionalNotifyEmail: cleanAdditionalEmail,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `vehicles/${vehicleId}`);
      }
    },
    [user, canEditFleet]
  );

  const bulkUpdateVehicleReminders = useCallback(
    async (patch: {
      driverEmail?: string;
      additionalNotifyEmail?: string;
      reminderDaysBefore?: number;
      oilReminderKmBefore?: number;
      emailReminderEnabled?: boolean;
      pushReminderEnabled?: boolean;
    }): Promise<number> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canEditFleet) throw new Error('Brak uprawnień do zbiorczej edycji pojazdów.');
      const targetVehicles = vehicles.filter((v) => v.status !== 'archived');
      if (targetVehicles.length === 0) return 0;

      const updatePayload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      const summaryParts: string[] = [];

      if (patch.driverEmail !== undefined) {
        const cleanDriverEmail = patch.driverEmail.trim().slice(0, 160);
        if (cleanDriverEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanDriverEmail)) {
          throw new Error('Podaj poprawny domyślny adres e-mail powiadomień.');
        }
        updatePayload.driverEmail = cleanDriverEmail;
        summaryParts.push(`e-mail: ${cleanDriverEmail || 'wyczyszczono'}`);
      }

      if (patch.additionalNotifyEmail !== undefined) {
        const cleanAdditional = patch.additionalNotifyEmail.trim().slice(0, 160);
        if (cleanAdditional && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAdditional)) {
          throw new Error('Podaj poprawny dodatkowy adres e-mail (DW).');
        }
        updatePayload.additionalNotifyEmail = cleanAdditional;
        summaryParts.push(`DW: ${cleanAdditional || 'wyczyszczono'}`);
      }

      if (patch.reminderDaysBefore !== undefined) {
        const safeDays = Math.min(90, Math.max(1, Math.round(patch.reminderDaysBefore)));
        updatePayload.reminderDaysBefore = safeDays;
        summaryParts.push(`wyprzedzenie: ${safeDays} dni`);
      }

      if (patch.oilReminderKmBefore !== undefined) {
        const safeKm = Math.min(10000, Math.max(100, Math.round(patch.oilReminderKmBefore)));
        updatePayload.oilReminderKmBefore = safeKm;
        summaryParts.push(`próg oleju: ${safeKm} km`);
      }

      if (patch.emailReminderEnabled !== undefined) {
        updatePayload.emailReminderEnabled = Boolean(patch.emailReminderEnabled);
        summaryParts.push(`E-mail: ${patch.emailReminderEnabled ? 'WŁ' : 'WYŁ'}`);
      }

      if (patch.pushReminderEnabled !== undefined) {
        updatePayload.pushReminderEnabled = Boolean(patch.pushReminderEnabled);
        summaryParts.push(`Push: ${patch.pushReminderEnabled ? 'WŁ' : 'WYŁ'}`);
      }

      if (Object.keys(updatePayload).length <= 1) return 0;

      try {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < targetVehicles.length; i += CHUNK_SIZE) {
          const chunk = targetVehicles.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const veh of chunk) {
            batch.update(doc(db, 'vehicles', veh.id), updatePayload);
          }
          await batch.commit();
        }
        recordAuditEvent(user, {
          module: 'fleet',
          action: 'update',
          entityId: 'bulk-reminders',
          entityLabel: `Reguły alertów (${targetVehicles.length} poj.)`,
          summary: `Zbiorcza aktualizacja reguł powiadomień dla ${targetVehicles.length} aktywnych pojazdów (${summaryParts.join(', ')}).`,
        });
        return targetVehicles.length;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, 'vehicles');
      }
    },
    [user, vehicles]
  );

  const completeServiceEvent = useCallback(
    async (params: {
      vehicle: Vehicle;
      category: ServiceCategory;
      date: string;
      mileage: number;
      costPln: number;
      provider: string;
      description: string;
      nextDate?: string;
      policyNumber?: string;
    }): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canEditFleet) throw new Error('Brak uprawnień do rejestrowania zdarzeń serwisowych.');
      const { vehicle, category, date, mileage, costPln, provider, description, nextDate, policyNumber } = params;
      const safeDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) ? date : formatIsoDate(new Date());
      const safeNextDate =
        nextDate && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(nextDate)
          ? nextDate
          : addMonthsToIso(safeDate, 12);
      const safeMileage = Math.min(2000000, Math.max(0, Math.round(mileage)));
      const safeCost = effectivePermissions?.canViewFleetCosts
        ? Math.min(500000, Math.max(0, Math.round(costPln)))
        : category === 'insurance'
          ? vehicle.insuranceCostPln
          : 0;

      try {
        const vehRef = doc(db, 'vehicles', vehicle.id);
        if (category === 'oil') {
          const nextKm = Math.min(2500000, safeMileage + (vehicle.oilIntervalKm || 15000));
          await updateDoc(vehRef, {
            currentMileage: Math.max(vehicle.currentMileage, safeMileage),
            oilLastDate: safeDate,
            oilNextDate: safeNextDate,
            oilLastMileage: safeMileage,
            oilIntervalKm: vehicle.oilIntervalKm || 15000,
            oilNextMileage: nextKm,
            updatedAt: serverTimestamp(),
          });
        } else if (category === 'inspection') {
          await updateDoc(vehRef, {
            inspectionLastDate: safeDate,
            inspectionNextDate: safeNextDate,
            inspectionStation: (provider || vehicle.inspectionStation).trim().slice(0, 120),
            updatedAt: serverTimestamp(),
          });
        } else if (category === 'insurance') {
          await updateDoc(vehRef, {
            insuranceProvider: (provider || vehicle.insuranceProvider).trim().slice(0, 100),
            insurancePolicyNumber: (policyNumber || vehicle.insurancePolicyNumber).trim().slice(0, 80),
            insuranceScope: vehicle.insuranceScope,
            insuranceStartDate: safeDate,
            insuranceNextDate: safeNextDate,
            insuranceCostPln: safeCost,
            updatedAt: serverTimestamp(),
          });
          await syncVehiclePrivateCosts(vehicle.id, vehicle.ownerId || user.uid, safeCost);
        }

        await addDoc(collection(db, 'vehicles', vehicle.id, 'serviceLogs'), {
          ownerId: user.uid,
          vehicleId: vehicle.id,
          category,
          date: safeDate,
          mileage: safeMileage,
          costPln: safeCost,
          provider: provider.trim().slice(0, 120),
          description: description.trim().slice(0, 500),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `vehicles/${vehicle.id}/serviceLogs`);
      }
    },
    [user, canEditFleet, effectivePermissions?.canViewFleetCosts, syncVehiclePrivateCosts]
  );

  const deleteVehicle = useCallback(
    async (vehicleId: string): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canDeleteFleet) throw new Error('Brak uprawnień do usuwania pojazdów.');
      const existingVeh = vehicles.find((v) => v.id === vehicleId);
      try {
        const logsSnap = await getDocs(collection(db, 'vehicles', vehicleId, 'serviceLogs'));
        const batch = writeBatch(db);
        logsSnap.docs.forEach((logDoc) => batch.delete(logDoc.ref));
        batch.delete(doc(db, 'vehicles', vehicleId));
        await batch.commit();
        await deleteDoc(doc(db, 'vehicles', vehicleId, 'privateFinancials', 'costs')).catch(() => {});
        recordAuditEvent(user, {
          module: 'fleet',
          action: 'delete',
          entityId: vehicleId,
          entityLabel: existingVeh
            ? `${existingVeh.plateNumber} (${existingVeh.make} ${existingVeh.model})`
            : vehicleId,
          summary: `Usunięto pojazd ${existingVeh?.plateNumber || vehicleId} wraz z historią serwisową.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `vehicles/${vehicleId}`);
      }
    },
    [user, canDeleteFleet, vehicles]
  );

  const logReminderDispatch = useCallback(
    async (entry: {
      vehicle: Vehicle;
      reminderType: ReminderType;
      channel: ReminderChannel;
      recipient: string;
      subject: string;
      message: string;
      dueDate: string;
      deliveryStatus: DeliveryStatus;
    }): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canAccessFleet) throw new Error('Brak dostępu do modułu Flota.');
      try {
        await addDoc(collection(db, 'reminders'), {
          ownerId: user.uid,
          vehicleId: entry.vehicle.id,
          vehiclePlate: entry.vehicle.plateNumber.slice(0, 20),
          vehicleLabel: `${entry.vehicle.make} ${entry.vehicle.model}`.slice(0, 120),
          reminderType: entry.reminderType,
          channel: entry.channel,
          recipient: (entry.recipient || 'Przeglądarka (Push)').slice(0, 160),
          subject: entry.subject.slice(0, 200),
          message: entry.message.slice(0, 1000),
          dueDate: entry.dueDate.slice(0, 20),
          deliveryStatus: entry.deliveryStatus,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'reminders');
      }
    },
    [user, canAccessFleet]
  );

  const deleteReminderLog = useCallback(
    async (reminderId: string): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canDeleteFleet) throw new Error('Brak uprawnień do usuwania historii powiadomień.');
      try {
        await deleteDoc(doc(db, 'reminders', reminderId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `reminders/${reminderId}`);
      }
    },
    [user, canDeleteFleet]
  );

  const updateUserPreferences = useCallback(
    async (patch: {
      displayName: string;
      defaultReminderEmail: string;
      defaultDaysBefore: number;
      emailEnabled: boolean;
      pushEnabled: boolean;
    }): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const cleanEmail = patch.defaultReminderEmail.trim().slice(0, 160);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error('Podaj poprawny domyślny adres e-mail.');
      }
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: patch.displayName.trim().slice(0, 120),
          defaultReminderEmail: cleanEmail,
          defaultDaysBefore: Math.min(90, Math.max(1, Math.round(patch.defaultDaysBefore))),
          emailEnabled: Boolean(patch.emailEnabled),
          pushEnabled: Boolean(patch.pushEnabled),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user]
  );

  const seedSampleFleet = useCallback(async (): Promise<number> => {
    if (!user) throw new Error('Wymagane logowanie.');
    if (!canCreateFleet) throw new Error('Brak uprawnień do dodawania pojazdów we flocie.');
    const existingPlates = new Set(vehicles.map((v) => v.plateNumber.toUpperCase()));
    const sampleVehicles = buildSampleAddFleet(
      normalizeLegacyTestEmail(profile?.defaultReminderEmail || user.email) || 'inna.mukha@add.pl'
    ).filter((v) => !existingPlates.has(v.plateNumber.toUpperCase()));

    if (sampleVehicles.length === 0) {
      return 0;
    }

    try {
      const batch = writeBatch(db);
      for (const raw of sampleVehicles) {
        const clean = sanitizeVehicleForm(raw);
        const ref = doc(collection(db, 'vehicles'));
        batch.set(ref, {
          ...clean,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return sampleVehicles.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'vehicles');
    }
  }, [user, canCreateFleet, profile, vehicles]);

  return {
    profile,
    vehicles,
    reminders,
    hasMoreReminders,
    loadMoreReminders,
    loadingVehicles,
    loadingReminders,
    createVehicle,
    updateVehicle,
    updateOdometer,
    updateVehicleReminderSettings,
    bulkUpdateVehicleReminders,
    completeServiceEvent,
    deleteVehicle,
    logReminderDispatch,
    deleteReminderLog,
    updateUserPreferences,
    seedSampleFleet,
  };
}

export function useVehicleServiceLogs(
  vehicleId: string | null,
  userId: string | null,
  canAccessFleet = true
) {
  const [logs, setLogs] = useState<ServiceLog[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!vehicleId || !userId || !canAccessFleet) {
      setLogs([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'vehicles', vehicleId, 'serviceLogs'),
      (snapshot) => {
        const list: ServiceLog[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServiceLog, 'id'>),
        }));
        list.sort((a, b) => b.date.localeCompare(a.date));
        setLogs(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, `vehicles/${vehicleId}/serviceLogs`);
      }
    );
    return () => unsub();
  }, [vehicleId, userId, canAccessFleet]);

  return { logs, loading };
}
