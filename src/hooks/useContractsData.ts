import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordAuditEvent } from '../services/auditService';
import {
  DEFAULT_CONTRACT_REMINDER_THRESHOLDS,
  normalizeReminderThresholds,
  validateContractAnnexInput,
  validateServiceContractInput,
  validateWarrantyInput,
  type ContractAnnex,
  type ContractFormData,
  type ServiceContract,
  type ServiceContractFinancials,
  type Warranty,
  type WarrantyFormData,
} from '../types/contracts';
import type { CompanyRecord } from '../types/admin';
import type { EffectivePermissions } from '../utils/rbac';

function sanitizeIdList(raw?: unknown, max = 50): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item ?? '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 128);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= max) break;
    }
  }
  return out;
}

function sanitizeOptionalId(raw?: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
}

export function useContractsData(
  user: User | null,
  canAccessContracts: boolean = true,
  effectivePermissions?: EffectivePermissions,
  companies: readonly CompanyRecord[] = []
) {
  const [contracts, setContracts] = useState<ServiceContract[]>([]);
  const [warranties, setWarranties] = useState<Warranty[]>([]);
  const [loadingContracts, setLoadingContracts] = useState(true);
  const [loadingWarranties, setLoadingWarranties] = useState(true);
  const [contractFinancialsMap, setContractFinancialsMap] = useState<
    Record<string, ServiceContractFinancials>
  >({});

  const canViewFinance = Boolean(effectivePermissions?.canViewContractsFinance);

  // Clear cached financials immediately if permission is revoked
  useEffect(() => {
    if (!canViewFinance) {
      setContractFinancialsMap({});
    }
  }, [canViewFinance]);

  // 1. Subscribe to serviceContracts (strictly operational, zero financial fields)
  useEffect(() => {
    if (!user || !canAccessContracts) {
      setContracts([]);
      setLoadingContracts(false);
      return;
    }

    setLoadingContracts(true);
    const q = query(collection(db, 'serviceContracts'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ServiceContract, 'id'>),
        }));
        setContracts(items);
        setLoadingContracts(false);
      },
      (err) => {
        setLoadingContracts(false);
        handleFirestoreError(err, OperationType.LIST, 'serviceContracts');
      }
    );

    return () => unsubscribe();
  }, [user, canAccessContracts]);

  // 2. Subscribe to warranties (strictly operational, independent from contracts)
  useEffect(() => {
    if (!user || !canAccessContracts) {
      setWarranties([]);
      setLoadingWarranties(false);
      return;
    }

    setLoadingWarranties(true);
    const q = query(collection(db, 'warranties'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Warranty, 'id'>),
        }));
        setWarranties(items);
        setLoadingWarranties(false);
      },
      (err) => {
        setLoadingWarranties(false);
        handleFirestoreError(err, OperationType.LIST, 'warranties');
      }
    );

    return () => unsubscribe();
  }, [user, canAccessContracts]);

  // 3. Isolated Financials Fetcher & Writer (Only with finance.contracts_services)
  const fetchContractFinancials = useCallback(
    async (contractId: string): Promise<ServiceContractFinancials | null> => {
      if (!user || !canViewFinance) return null;
      try {
        const snap = await getDoc(
          doc(db, 'serviceContracts', contractId, 'privateFinancials', 'contracts')
        );
        if (snap.exists()) {
          const finData = snap.data() as ServiceContractFinancials;
          setContractFinancialsMap((prev) => ({ ...prev, [contractId]: finData }));
          return finData;
        }
      } catch (err) {
        console.warn('Brak dostępu do podkolekcji finansowej umowy:', err);
      }
      return null;
    },
    [user, canViewFinance]
  );

  const saveContractFinancials = useCallback(
    async (contractId: string, financials: Partial<ServiceContractFinancials>): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      if (!canViewFinance) {
        throw new Error('Brak uprawnień finansowych (finance.contracts_services) do zapisu kwot umowy.');
      }
      const finRef = doc(db, 'serviceContracts', contractId, 'privateFinancials', 'contracts');
      const payload = {
        ownerId: user.uid,
        parentId: contractId,
        monthlyFeeNetPln: Math.max(0, Number(financials.monthlyFeeNetPln) || 0),
        hourlyOvertimeRateNetPln: Math.max(0, Number(financials.hourlyOvertimeRateNetPln) || 0),
        billingCycle:
          financials.billingCycle === 'quarterly' || financials.billingCycle === 'annual'
            ? financials.billingCycle
            : 'monthly',
        currency: financials.currency === 'EUR' ? 'EUR' : 'PLN',
        updatedAt: serverTimestamp(),
      } as const;

      await setDoc(finRef, payload, { merge: true });
      setContractFinancialsMap((prev) => ({
        ...prev,
        [contractId]: {
          ...(prev[contractId] || {}),
          ...payload,
        } as ServiceContractFinancials,
      }));
    },
    [user, canViewFinance]
  );

  // 4. Contract Mutations
  const createServiceContract = useCallback(
    async (formData: ContractFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');

      const sanitizedCompanyId = sanitizeOptionalId(formData.companyId);
      const sanitizedSiteIds = sanitizeIdList(formData.siteIds, 50);
      const slaResp = Math.max(1, Math.min(720, Number(formData.slaResponseHours) || 24));
      const slaResol = Math.max(
        1,
        Math.min(720, Number(formData.slaResolutionHours ?? Math.max(slaResp, 48)))
      );

      const validationError = validateServiceContractInput({
        contractNumber: formData.contractNumber,
        title: formData.title,
        companyId: sanitizedCompanyId,
        siteIds: sanitizedSiteIds,
        validFrom: formData.validFrom,
        validTo: formData.validTo,
        slaResponseHours: slaResp,
        slaResolutionHours: slaResol,
        companies,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      const matchedComp = companies.find((c) => c.id === sanitizedCompanyId);
      const contractId = `cnt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const contractRef = doc(db, 'serviceContracts', contractId);

      // Operational document — strictly free of financial fields
      const operationalPayload = {
        ownerId: user.uid,
        contractNumber: formData.contractNumber.trim().slice(0, 80),
        title: formData.title.trim().slice(0, 160),
        companyId: sanitizedCompanyId,
        clientName: (matchedComp?.companyName || formData.clientName).trim().slice(0, 160),
        siteIds: sanitizedSiteIds,
        siteNames: (
          matchedComp && sanitizedSiteIds.length > 0
            ? sanitizedSiteIds.map(
                (sid) => matchedComp.sites.find((s) => s.id === sid)?.name || sid
              )
            : formData.siteNames || []
        )
          .map((s) => String(s).trim().slice(0, 160))
          .slice(0, 50),
        systemScope: (formData.systemScope || []).map((s) => String(s).trim().slice(0, 60)).slice(0, 20),
        validFrom: formData.validFrom,
        validTo: formData.validTo,
        autoRenew: Boolean(formData.autoRenew),
        slaResponseHours: slaResp,
        slaResolutionHours: slaResol,
        includedSupportHoursMonth: Math.max(
          0,
          Math.min(1000, Number(formData.includedSupportHoursMonth) || 0)
        ),
        notes: (formData.notes || '').trim().slice(0, 2000),
        annexes: [],
        linkedOfferId: sanitizeOptionalId(formData.linkedOfferId),
        linkedInspectionIds: sanitizeIdList(formData.linkedInspectionIds, 50),
        linkedInvoiceIds: sanitizeIdList(formData.linkedInvoiceIds, 50),
        reminderThresholdsDays: normalizeReminderThresholds(
          formData.reminderThresholdsDays ?? DEFAULT_CONTRACT_REMINDER_THRESHOLDS
        ),
        notifiedMilestones: [],
        status: formData.status || 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(contractRef, operationalPayload);

      // Financial document — strictly isolated in privateFinancials/contracts
      if (
        canViewFinance &&
        (formData.monthlyFeeNetPln !== undefined ||
          formData.hourlyOvertimeRateNetPln !== undefined ||
          formData.billingCycle !== undefined ||
          formData.currency !== undefined)
      ) {
        try {
          await saveContractFinancials(contractId, {
            monthlyFeeNetPln: formData.monthlyFeeNetPln,
            hourlyOvertimeRateNetPln: formData.hourlyOvertimeRateNetPln,
            billingCycle: formData.billingCycle,
            currency: formData.currency,
          });
        } catch (err) {
          console.warn('Błąd zapisu podkolekcji finansowej umowy:', err);
        }
      }

      recordAuditEvent(user, {
        module: 'contracts',
        action: 'create',
        entityId: contractId,
        entityLabel: `${operationalPayload.contractNumber} · ${operationalPayload.clientName}`,
        summary: `Utworzono umowę serwisową "${operationalPayload.title}" (${operationalPayload.validFrom} – ${operationalPayload.validTo}).`,
      });

      return contractId;
    },
    [user, canViewFinance, saveContractFinancials, companies]
  );

  const updateServiceContract = useCallback(
    async (contractId: string, formData: Partial<ContractFormData>): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const contractRef = doc(db, 'serviceContracts', contractId);
      const existing =
        contracts.find((c) => c.id === contractId) ||
        ((await getDoc(contractRef)).data() as ServiceContract | undefined);
      if (!existing) {
        throw new Error('Nie znaleziono umowy serwisowej.');
      }

      const mergedCompanyId =
        formData.companyId !== undefined
          ? sanitizeOptionalId(formData.companyId)
          : existing.companyId;
      const mergedSiteIds =
        formData.siteIds !== undefined ? sanitizeIdList(formData.siteIds, 50) : existing.siteIds;
      const mergedValidFrom = formData.validFrom ?? existing.validFrom;
      const mergedValidTo = formData.validTo ?? existing.validTo;
      const mergedSlaResp =
        formData.slaResponseHours !== undefined
          ? Math.max(1, Math.min(720, Number(formData.slaResponseHours) || 24))
          : existing.slaResponseHours;
      const mergedSlaResol =
        formData.slaResolutionHours !== undefined
          ? Math.max(1, Math.min(720, Number(formData.slaResolutionHours) || 48))
          : existing.slaResolutionHours ?? Math.max(mergedSlaResp, 48);

      const validationError = validateServiceContractInput({
        contractNumber: formData.contractNumber ?? existing.contractNumber,
        title: formData.title ?? existing.title,
        companyId: mergedCompanyId,
        siteIds: mergedSiteIds,
        validFrom: mergedValidFrom,
        validTo: mergedValidTo,
        slaResponseHours: mergedSlaResp,
        slaResolutionHours: mergedSlaResol,
        companies,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      const matchedComp = companies.find((c) => c.id === mergedCompanyId);

      const updateData: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };

      if (formData.contractNumber !== undefined)
        updateData.contractNumber = formData.contractNumber.trim().slice(0, 80);
      if (formData.title !== undefined) updateData.title = formData.title.trim().slice(0, 160);
      if (formData.companyId !== undefined) updateData.companyId = mergedCompanyId;
      if (formData.clientName !== undefined || matchedComp)
        updateData.clientName = (matchedComp?.companyName || formData.clientName || existing.clientName)
          .trim()
          .slice(0, 160);
      if (formData.siteIds !== undefined) {
        updateData.siteIds = mergedSiteIds;
        if (matchedComp) {
          updateData.siteNames = mergedSiteIds
            .map((sid) => matchedComp.sites.find((s) => s.id === sid)?.name || sid)
            .map((s) => String(s).trim().slice(0, 160))
            .slice(0, 50);
        }
      }
      if (formData.siteNames !== undefined && !matchedComp)
        updateData.siteNames = formData.siteNames.map((s) => String(s).trim().slice(0, 160)).slice(0, 50);
      if (formData.systemScope !== undefined)
        updateData.systemScope = formData.systemScope.map((s) => String(s).trim().slice(0, 60)).slice(0, 20);
      if (formData.validFrom !== undefined) updateData.validFrom = formData.validFrom;
      if (formData.validTo !== undefined) updateData.validTo = formData.validTo;
      if (formData.autoRenew !== undefined) updateData.autoRenew = Boolean(formData.autoRenew);
      if (formData.slaResponseHours !== undefined) updateData.slaResponseHours = mergedSlaResp;
      if (formData.slaResolutionHours !== undefined) updateData.slaResolutionHours = mergedSlaResol;
      if (formData.includedSupportHoursMonth !== undefined)
        updateData.includedSupportHoursMonth = Math.max(
          0,
          Math.min(1000, Number(formData.includedSupportHoursMonth) || 0)
        );
      if (formData.notes !== undefined) updateData.notes = formData.notes.trim().slice(0, 2000);
      if (formData.linkedOfferId !== undefined)
        updateData.linkedOfferId = sanitizeOptionalId(formData.linkedOfferId);
      if (formData.linkedInspectionIds !== undefined)
        updateData.linkedInspectionIds = sanitizeIdList(formData.linkedInspectionIds, 50);
      if (formData.linkedInvoiceIds !== undefined)
        updateData.linkedInvoiceIds = sanitizeIdList(formData.linkedInvoiceIds, 50);
      if (formData.reminderThresholdsDays !== undefined)
        updateData.reminderThresholdsDays = normalizeReminderThresholds(formData.reminderThresholdsDays);
      if (formData.status !== undefined) updateData.status = formData.status;

      await updateDoc(contractRef, updateData);

      // Update isolated financials ONLY if provided AND user holds finance.contracts_services
      if (
        canViewFinance &&
        (formData.monthlyFeeNetPln !== undefined ||
          formData.hourlyOvertimeRateNetPln !== undefined ||
          formData.billingCycle !== undefined ||
          formData.currency !== undefined)
      ) {
        await saveContractFinancials(contractId, {
          monthlyFeeNetPln: formData.monthlyFeeNetPln,
          hourlyOvertimeRateNetPln: formData.hourlyOvertimeRateNetPln,
          billingCycle: formData.billingCycle,
          currency: formData.currency,
        });
      }

      recordAuditEvent(user, {
        module: 'contracts',
        action: formData.status && formData.status !== existing.status ? 'status_change' : 'update',
        entityId: contractId,
        entityLabel: `${formData.contractNumber || existing.contractNumber || contractId} · ${formData.clientName || existing.clientName || ''}`.trim(),
        summary: `Zaktualizowano umowę serwisową ${formData.contractNumber || existing.contractNumber || contractId}.`,
      });
    },
    [user, canViewFinance, saveContractFinancials, contracts, companies]
  );

  const addContractAnnex = useCallback(
    async (
      contractId: string,
      annexData: Omit<ContractAnnex, 'id' | 'recordedBy' | 'createdAt'>
    ): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const contractRef = doc(db, 'serviceContracts', contractId);
      const existing =
        contracts.find((c) => c.id === contractId) ||
        ((await getDoc(contractRef)).data() as ServiceContract | undefined);
      if (!existing) throw new Error('Nie znaleziono umowy.');

      const validationError = validateContractAnnexInput({
        annexNumber: annexData.annexNumber,
        signedDate: annexData.signedDate,
        effectiveDate: annexData.effectiveDate,
        newValidTo: annexData.newValidTo,
        description: annexData.description,
        existingContract: existing,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      const cleanNewValidTo = annexData.newValidTo ? annexData.newValidTo.trim() : undefined;
      const newAnnex: ContractAnnex = {
        id: `anx_${Date.now()}`,
        annexNumber: annexData.annexNumber.trim(),
        signedDate: annexData.signedDate,
        effectiveDate: annexData.effectiveDate,
        newValidTo: cleanNewValidTo || undefined,
        description: annexData.description.trim(),
        changeSummary: annexData.changeSummary.trim(),
        recordedBy: user.displayName || user.email || 'Admin',
        createdAt: new Date().toISOString(),
      };

      const updatedAnnexes = [...(existing.annexes || []), newAnnex];
      const updatePayload: Record<string, unknown> = {
        annexes: updatedAnnexes,
        updatedAt: serverTimestamp(),
      };

      // Extending validTo updates validity and preserves history; milestone keys include validTo so new reminders arm cleanly
      if (newAnnex.newValidTo && newAnnex.newValidTo > existing.validTo) {
        updatePayload.validTo = newAnnex.newValidTo;
      }

      await updateDoc(contractRef, updatePayload);

      recordAuditEvent(user, {
        module: 'contracts',
        action: 'update',
        entityId: contractId,
        entityLabel: `${existing.contractNumber} · ${existing.clientName}`,
        summary: `Dodano aneks ${newAnnex.annexNumber}${newAnnex.newValidTo ? ` (przedłużenie do ${newAnnex.newValidTo})` : ''}: ${newAnnex.changeSummary}`,
      });
    },
    [user, contracts]
  );

  const deleteServiceContract = useCallback(
    async (contractId: string): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const existing = contracts.find((c) => c.id === contractId);
      await deleteDoc(doc(db, 'serviceContracts', contractId));
      if (canViewFinance) {
        await deleteDoc(doc(db, 'serviceContracts', contractId, 'privateFinancials', 'contracts')).catch(
          () => {}
        );
      }
      recordAuditEvent(user, {
        module: 'contracts',
        action: 'delete',
        entityId: contractId,
        entityLabel: existing ? `${existing.contractNumber} · ${existing.clientName}` : contractId,
        summary: `Usunięto umowę serwisową ${existing?.contractNumber || contractId}.`,
      });
    },
    [user, canViewFinance, contracts]
  );

  // 5. Warranty Mutations (independent of contracts, assignable to site / installation / device)
  const createWarranty = useCallback(
    async (formData: WarrantyFormData): Promise<string> => {
      if (!user) throw new Error('Wymagane logowanie.');

      const sanitizedCompanyId = sanitizeOptionalId(formData.companyId);
      const sanitizedSiteId = sanitizeOptionalId(formData.siteId);
      const sanitizedLinkedContractId = sanitizeOptionalId(formData.linkedContractId);
      const linkedContract = sanitizedLinkedContractId
        ? contracts.find((c) => c.id === sanitizedLinkedContractId)
        : undefined;

      const validationError = validateWarrantyInput({
        warrantyNumber: formData.warrantyNumber,
        title: formData.title,
        companyId: sanitizedCompanyId,
        providerName: formData.providerName,
        siteId: sanitizedSiteId,
        handoverDate: formData.handoverDate,
        validFrom: formData.validFrom,
        validTo: formData.validTo,
        companies,
        linkedContractId: sanitizedLinkedContractId,
        linkedContractCompanyId: linkedContract?.companyId,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      const matchedComp = companies.find((c) => c.id === sanitizedCompanyId);
      const matchedSite =
        matchedComp && sanitizedSiteId
          ? matchedComp.sites.find((s) => s.id === sanitizedSiteId)
          : undefined;
      const warrantyId = `war_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const warrantyRef = doc(db, 'warranties', warrantyId);

      const payload = {
        ownerId: user.uid,
        warrantyNumber: formData.warrantyNumber.trim().slice(0, 80),
        title: formData.title.trim().slice(0, 160),
        companyId: sanitizedCompanyId,
        clientName: (matchedComp?.companyName || formData.clientName).trim().slice(0, 160),
        siteId: sanitizedSiteId,
        siteName: (matchedSite?.name || formData.siteName || '').trim().slice(0, 160),
        installationScope: (formData.installationScope || '').trim().slice(0, 200),
        deviceName: (formData.deviceName || '').trim().slice(0, 160),
        serialNumber: (formData.serialNumber || '').trim().slice(0, 120),
        warrantyType: formData.warrantyType,
        providerName: formData.providerName.trim().slice(0, 120),
        handoverDate: formData.handoverDate,
        validFrom: formData.validFrom,
        validTo: formData.validTo,
        terms: (formData.terms || '').trim().slice(0, 2000),
        requiredInspectionIntervalMonths: Math.max(
          0,
          Math.min(120, Number(formData.requiredInspectionIntervalMonths) || 0)
        ),
        linkedContractId: sanitizedLinkedContractId,
        linkedOfferId: sanitizeOptionalId(formData.linkedOfferId),
        reminderThresholdsDays: normalizeReminderThresholds(
          formData.reminderThresholdsDays ?? DEFAULT_CONTRACT_REMINDER_THRESHOLDS
        ),
        notifiedMilestones: [],
        status: formData.status || 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(warrantyRef, payload);

      recordAuditEvent(user, {
        module: 'contracts',
        action: 'create',
        entityId: warrantyId,
        entityLabel: `${payload.warrantyNumber} · ${payload.clientName}`,
        summary: `Dodano gwarancję (${payload.warrantyType === 'add_workmanship' ? 'Wykonawcza ADD' : 'Producenta'}) "${payload.title}" (odbiór ${payload.handoverDate}, ważna do ${payload.validTo}).`,
      });

      return warrantyId;
    },
    [user, companies, contracts]
  );

  const updateWarranty = useCallback(
    async (warrantyId: string, formData: Partial<WarrantyFormData>): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const warrantyRef = doc(db, 'warranties', warrantyId);
      const existing =
        warranties.find((w) => w.id === warrantyId) ||
        ((await getDoc(warrantyRef)).data() as Warranty | undefined);
      if (!existing) {
        throw new Error('Nie znaleziono karty gwarancyjnej.');
      }

      const mergedCompanyId =
        formData.companyId !== undefined
          ? sanitizeOptionalId(formData.companyId)
          : existing.companyId;
      const mergedSiteId =
        formData.siteId !== undefined ? sanitizeOptionalId(formData.siteId) : existing.siteId;
      const mergedLinkedContractId =
        formData.linkedContractId !== undefined
          ? sanitizeOptionalId(formData.linkedContractId)
          : existing.linkedContractId;
      const linkedContract = mergedLinkedContractId
        ? contracts.find((c) => c.id === mergedLinkedContractId)
        : undefined;

      const validationError = validateWarrantyInput({
        warrantyNumber: formData.warrantyNumber ?? existing.warrantyNumber,
        title: formData.title ?? existing.title,
        companyId: mergedCompanyId,
        providerName: formData.providerName ?? existing.providerName,
        siteId: mergedSiteId,
        handoverDate: formData.handoverDate ?? existing.handoverDate,
        validFrom: formData.validFrom ?? existing.validFrom,
        validTo: formData.validTo ?? existing.validTo,
        companies,
        linkedContractId: mergedLinkedContractId,
        linkedContractCompanyId: linkedContract?.companyId,
      });
      if (validationError) {
        throw new Error(validationError);
      }

      const matchedComp = companies.find((c) => c.id === mergedCompanyId);
      const matchedSite =
        matchedComp && mergedSiteId
          ? matchedComp.sites.find((s) => s.id === mergedSiteId)
          : undefined;

      const updateData: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };

      if (formData.warrantyNumber !== undefined)
        updateData.warrantyNumber = formData.warrantyNumber.trim().slice(0, 80);
      if (formData.title !== undefined) updateData.title = formData.title.trim().slice(0, 160);
      if (formData.companyId !== undefined) updateData.companyId = mergedCompanyId;
      if (formData.clientName !== undefined || matchedComp)
        updateData.clientName = (matchedComp?.companyName || formData.clientName || existing.clientName)
          .trim()
          .slice(0, 160);
      if (formData.siteId !== undefined) {
        updateData.siteId = mergedSiteId;
        updateData.siteName = (matchedSite?.name || formData.siteName || '').trim().slice(0, 160);
      } else if (formData.siteName !== undefined) {
        updateData.siteName = formData.siteName.trim().slice(0, 160);
      }
      if (formData.installationScope !== undefined)
        updateData.installationScope = formData.installationScope.trim().slice(0, 200);
      if (formData.deviceName !== undefined) updateData.deviceName = formData.deviceName.trim().slice(0, 160);
      if (formData.serialNumber !== undefined)
        updateData.serialNumber = formData.serialNumber.trim().slice(0, 120);
      if (formData.warrantyType !== undefined) updateData.warrantyType = formData.warrantyType;
      if (formData.providerName !== undefined)
        updateData.providerName = formData.providerName.trim().slice(0, 120);
      if (formData.handoverDate !== undefined) updateData.handoverDate = formData.handoverDate;
      if (formData.validFrom !== undefined) updateData.validFrom = formData.validFrom;
      if (formData.validTo !== undefined) updateData.validTo = formData.validTo;
      if (formData.terms !== undefined) updateData.terms = formData.terms.trim().slice(0, 2000);
      if (formData.requiredInspectionIntervalMonths !== undefined)
        updateData.requiredInspectionIntervalMonths = Math.max(
          0,
          Math.min(120, Number(formData.requiredInspectionIntervalMonths) || 0)
        );
      if (formData.linkedContractId !== undefined)
        updateData.linkedContractId = mergedLinkedContractId;
      if (formData.linkedOfferId !== undefined)
        updateData.linkedOfferId = sanitizeOptionalId(formData.linkedOfferId);
      if (formData.reminderThresholdsDays !== undefined)
        updateData.reminderThresholdsDays = normalizeReminderThresholds(formData.reminderThresholdsDays);
      if (formData.status !== undefined) updateData.status = formData.status;

      await updateDoc(warrantyRef, updateData);

      recordAuditEvent(user, {
        module: 'contracts',
        action: formData.status && formData.status !== existing.status ? 'status_change' : 'update',
        entityId: warrantyId,
        entityLabel: `${formData.warrantyNumber || existing.warrantyNumber || warrantyId} · ${formData.clientName || existing.clientName || ''}`.trim(),
        summary: `Zaktualizowano gwarancję ${formData.warrantyNumber || existing.warrantyNumber || warrantyId}.`,
      });
    },
    [user, warranties, companies, contracts]
  );

  const deleteWarranty = useCallback(
    async (warrantyId: string): Promise<void> => {
      if (!user) throw new Error('Wymagane logowanie.');
      const existing = warranties.find((w) => w.id === warrantyId);
      await deleteDoc(doc(db, 'warranties', warrantyId));
      recordAuditEvent(user, {
        module: 'contracts',
        action: 'delete',
        entityId: warrantyId,
        entityLabel: existing ? `${existing.warrantyNumber} · ${existing.clientName}` : warrantyId,
        summary: `Usunięto gwarancję ${existing?.warrantyNumber || warrantyId}.`,
      });
    },
    [user, warranties]
  );

  const markReminderMilestoneSent = useCallback(
    async (kind: 'contract' | 'warranty', id: string, milestoneKey: string): Promise<void> => {
      if (!user || !milestoneKey) return;
      const colName = kind === 'contract' ? 'serviceContracts' : 'warranties';
      await updateDoc(doc(db, colName, id), {
        notifiedMilestones: arrayUnion(milestoneKey.slice(0, 32)),
        updatedAt: serverTimestamp(),
      });
    },
    [user]
  );

  return {
    contracts,
    warranties,
    loadingContracts,
    loadingWarranties,
    contractFinancialsMap,
    fetchContractFinancials,
    saveContractFinancials,
    createServiceContract,
    updateServiceContract,
    addContractAnnex,
    deleteServiceContract,
    createWarranty,
    updateWarranty,
    deleteWarranty,
    markReminderMilestoneSent,
  };
}

