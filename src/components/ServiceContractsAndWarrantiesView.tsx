import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Filter,
  History,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompanyRecord,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
} from '../types/admin';
import {
  calculateExpiryStatus,
  computeContractSupportHoursUsage,
  DEFAULT_CONTRACT_REMINDER_THRESHOLDS,
  getPendingReminderMilestone,
  normalizeReminderThresholds,
  validateContractAnnexInput,
  validateServiceContractInput,
  validateWarrantyInput,
  type BaseContractStatus,
  type BaseWarrantyStatus,
  type ContractAnnex,
  type ContractFormData,
  type ServiceContract,
  type ServiceContractFinancials,
  type Warranty,
  type WarrantyFormData,
  type WarrantyType,
} from '../types/contracts';
import { formatPln } from '../utils/fleetUtils';
import { ConfirmDialog } from './ui';

interface ServiceContractsAndWarrantiesViewProps {
  contracts: ServiceContract[];
  warranties: Warranty[];
  companies: CompanyRecord[];
  salesOffers?: SalesOffer[];
  serviceInspections?: ServiceInspection[];
  recurringInvoices?: RecurringInvoice[];
  supportLogs?: SupportLog[];
  canAccessSupport?: boolean;
  loading: boolean;
  canCreateContracts?: boolean;
  canEditContracts?: boolean;
  canDeleteContracts?: boolean;
  canViewContractsFinance?: boolean;
  contractFinancialsMap: Record<string, ServiceContractFinancials>;
  onFetchFinancials: (contractId: string) => Promise<ServiceContractFinancials | null>;
  onCreateContract: (data: ContractFormData) => Promise<string>;
  onUpdateContract: (id: string, data: Partial<ContractFormData>) => Promise<void>;
  onAddAnnex: (
    id: string,
    annex: Omit<ContractAnnex, 'id' | 'recordedBy' | 'createdAt'>
  ) => Promise<void>;
  onDeleteContract: (id: string) => Promise<void>;
  onCreateWarranty: (data: WarrantyFormData) => Promise<string>;
  onUpdateWarranty: (id: string, data: Partial<WarrantyFormData>) => Promise<void>;
  onDeleteWarranty: (id: string) => Promise<void>;
  onMarkReminderSent?: (
    kind: 'contract' | 'warranty',
    id: string,
    milestoneKey: string
  ) => Promise<void>;
  onSelectCompany?: (companyId: string) => void;
  openCreateTrigger?: number;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

type ExpiryFilter =
  | 'all'
  | 'active'
  | 'expiring_7d'
  | 'expiring_30d'
  | 'expiring_60d'
  | 'expiring_90d'
  | 'expired';

const SYSTEM_SCOPE_OPTIONS = [
  'CCTV',
  'SSWiN',
  'KD',
  'PPOŻ',
  'LAN / Sieć',
  'Domofon / Wideodomofon',
  'BMS / Automatyka',
];

const REMINDER_THRESHOLD_PRESETS = [90, 60, 30, 7] as const;

function getDefaultDates(yearsAhead: number): { today: string; future: string } {
  const now = new Date();
  const future = new Date(now);
  future.setFullYear(future.getFullYear() + yearsAhead);
  return {
    today: now.toISOString().split('T')[0],
    future: future.toISOString().split('T')[0],
  };
}

function buildEmptyContractForm(includeFinanceDefaults: boolean): ContractFormData {
  const { today, future } = getDefaultDates(1);
  return {
    contractNumber: '',
    title: '',
    companyId: '',
    clientName: '',
    siteIds: [],
    siteNames: [],
    systemScope: ['CCTV', 'SSWiN'],
    validFrom: today,
    validTo: future,
    autoRenew: true,
    slaResponseHours: 8,
    slaResolutionHours: 24,
    includedSupportHoursMonth: 2,
    notes: '',
    linkedOfferId: '',
    linkedInspectionIds: [],
    linkedInvoiceIds: [],
    reminderThresholdsDays: [...DEFAULT_CONTRACT_REMINDER_THRESHOLDS],
    status: 'active',
    ...(includeFinanceDefaults
      ? {
          monthlyFeeNetPln: 0,
          hourlyOvertimeRateNetPln: 150,
          billingCycle: 'monthly' as const,
          currency: 'PLN' as const,
        }
      : {}),
  };
}

function buildEmptyWarrantyForm(): WarrantyFormData {
  const { today, future } = getDefaultDates(2);
  return {
    warrantyNumber: '',
    title: '',
    companyId: '',
    clientName: '',
    siteId: '',
    siteName: '',
    installationScope: '',
    deviceName: '',
    serialNumber: '',
    warrantyType: 'add_workmanship',
    providerName: 'ADD Bohema',
    handoverDate: today,
    validFrom: today,
    validTo: future,
    terms: 'Gwarancja obejmuje prawidłowy montaż, okablowanie oraz integralność instalacji.',
    requiredInspectionIntervalMonths: 12,
    linkedContractId: '',
    linkedOfferId: '',
    reminderThresholdsDays: [...DEFAULT_CONTRACT_REMINDER_THRESHOLDS],
    status: 'active',
  };
}

function formatContractMoney(amount: number, currency: 'PLN' | 'EUR' = 'PLN'): string {
  if (currency === 'EUR') {
    return `${amount.toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} EUR`;
  }
  return formatPln(amount);
}

export function ServiceContractsAndWarrantiesView({
  contracts,
  warranties,
  companies,
  salesOffers = [],
  serviceInspections = [],
  recurringInvoices = [],
  supportLogs = [],
  canAccessSupport = false,
  loading,
  canCreateContracts = true,
  canEditContracts = true,
  canDeleteContracts = true,
  canViewContractsFinance = false,
  contractFinancialsMap,
  onFetchFinancials,
  onCreateContract,
  onUpdateContract,
  onAddAnnex,
  onDeleteContract,
  onCreateWarranty,
  onUpdateWarranty,
  onDeleteWarranty,
  onMarkReminderSent,
  onSelectCompany,
  openCreateTrigger = 0,
  onToast,
}: ServiceContractsAndWarrantiesViewProps) {
  const [activeTab, setActiveTab] = useState<'contracts' | 'warranties'>('contracts');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ExpiryFilter>('all');
  const [warrantyTypeFilter, setWarrantyTypeFilter] = useState<'all' | WarrantyType>('all');

  // Selection by ID keeps drawers live when Firestore updates arrive
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [selectedWarrantyId, setSelectedWarrantyId] = useState<string | null>(null);

  // Modals & Delete Confirmation
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [isWarrantyModalOpen, setIsWarrantyModalOpen] = useState(false);
  const [isAnnexModalOpen, setIsAnnexModalOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<ServiceContract | null>(null);
  const [editingWarranty, setEditingWarranty] = useState<Warranty | null>(null);
  const [customSystemInput, setCustomSystemInput] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'contract' | 'warranty';
    id: string;
    label: string;
  } | null>(null);
  const [deletingTarget, setDeletingTarget] = useState(false);
  const [markingMilestoneKey, setMarkingMilestoneKey] = useState<string | null>(null);

  const [contractForm, setContractForm] = useState<ContractFormData>(() =>
    buildEmptyContractForm(canViewContractsFinance)
  );
  const [warrantyForm, setWarrantyForm] = useState<WarrantyFormData>(() => buildEmptyWarrantyForm());
  const [annexForm, setAnnexForm] = useState({
    annexNumber: '',
    signedDate: new Date().toISOString().split('T')[0],
    effectiveDate: new Date().toISOString().split('T')[0],
    newValidTo: '',
    description: '',
    changeSummary: '',
  });

  const selectedContract = useMemo(
    () => contracts.find((c) => c.id === selectedContractId) || null,
    [contracts, selectedContractId]
  );
  const selectedWarranty = useMemo(
    () => warranties.find((w) => w.id === selectedWarrantyId) || null,
    [warranties, selectedWarrantyId]
  );

  const activeSupportPoolCountByCompany = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cnt of contracts) {
      const exp = calculateExpiryStatus(cnt.validTo, cnt.status);
      if (!exp.isExpired && cnt.status === 'active' && cnt.includedSupportHoursMonth > 0 && cnt.companyId) {
        counts.set(cnt.companyId, (counts.get(cnt.companyId) || 0) + 1);
      }
    }
    return counts;
  }, [contracts]);

  const selectedContractSupportUsage = useMemo(() => {
    if (!selectedContract || !canAccessSupport) return null;
    return computeContractSupportHoursUsage({
      contract: selectedContract,
      supportLogs,
    });
  }, [selectedContract, canAccessSupport, supportLogs]);

  // Open contract creation modal when triggered externally from topbar CTA
  useEffect(() => {
    if (openCreateTrigger > 0 && canCreateContracts) {
      setActiveTab('contracts');
      setEditingContract(null);
      setContractForm(buildEmptyContractForm(canViewContractsFinance));
      setFormError(null);
      setIsContractModalOpen(true);
    }
  }, [openCreateTrigger, canCreateContracts, canViewContractsFinance]);

  // Dashboard stats + Pending reminder milestones (90/60/30/7d)
  const dashboardStats = useMemo(() => {
    let activeCount = 0;
    let expiring7d = 0;
    let expiring30d = 0;
    let expiring60d = 0;
    let expiring90d = 0;
    let expiredCount = 0;

    const pendingReminders: Array<{
      kind: 'contract' | 'warranty';
      id: string;
      number: string;
      clientName: string;
      title: string;
      validTo: string;
      milestoneKey: string;
      thresholdDays: number;
      daysRemaining: number;
    }> = [];

    for (const c of contracts) {
      const exp = calculateExpiryStatus(c.validTo, c.status);
      if (exp.isExpired) {
        expiredCount += 1;
      } else if (c.status === 'active') {
        activeCount += 1;
        if (exp.daysRemaining <= 7) expiring7d += 1;
        if (exp.daysRemaining <= 30) expiring30d += 1;
        if (exp.daysRemaining <= 60) expiring60d += 1;
        if (exp.daysRemaining <= 90) expiring90d += 1;
      }
      const pending = getPendingReminderMilestone({
        validTo: c.validTo,
        baseStatus: c.status,
        thresholdsDays: c.reminderThresholdsDays,
        notifiedMilestones: c.notifiedMilestones,
      });
      if (pending) {
        pendingReminders.push({
          kind: 'contract',
          id: c.id,
          number: c.contractNumber,
          clientName: c.clientName,
          title: c.title,
          validTo: c.validTo,
          milestoneKey: pending.milestoneKey,
          thresholdDays: pending.thresholdDays,
          daysRemaining: pending.daysRemaining,
        });
      }
    }

    for (const w of warranties) {
      const exp = calculateExpiryStatus(w.validTo, w.status);
      if (exp.isExpired) {
        expiredCount += 1;
      } else if (w.status === 'active') {
        activeCount += 1;
        if (exp.daysRemaining <= 7) expiring7d += 1;
        if (exp.daysRemaining <= 30) expiring30d += 1;
        if (exp.daysRemaining <= 60) expiring60d += 1;
        if (exp.daysRemaining <= 90) expiring90d += 1;
      }
      const pending = getPendingReminderMilestone({
        validTo: w.validTo,
        baseStatus: w.status,
        thresholdsDays: w.reminderThresholdsDays,
        notifiedMilestones: w.notifiedMilestones,
      });
      if (pending) {
        pendingReminders.push({
          kind: 'warranty',
          id: w.id,
          number: w.warrantyNumber,
          clientName: w.clientName,
          title: w.title,
          validTo: w.validTo,
          milestoneKey: pending.milestoneKey,
          thresholdDays: pending.thresholdDays,
          daysRemaining: pending.daysRemaining,
        });
      }
    }

    pendingReminders.sort((a, b) => a.daysRemaining - b.daysRemaining);

    return {
      activeCount,
      expiring7d,
      expiring30d,
      expiring60d,
      expiring90d,
      expiredCount,
      pendingReminders,
    };
  }, [contracts, warranties]);

  const matchesExpiryFilter = (validTo: string, baseStatus: string): boolean => {
    const exp = calculateExpiryStatus(validTo, baseStatus);
    switch (statusFilter) {
      case 'active':
        return !exp.isExpired && baseStatus === 'active';
      case 'expiring_7d':
        return !exp.isExpired && baseStatus === 'active' && exp.daysRemaining <= 7;
      case 'expiring_30d':
        return !exp.isExpired && baseStatus === 'active' && exp.daysRemaining <= 30;
      case 'expiring_60d':
        return !exp.isExpired && baseStatus === 'active' && exp.daysRemaining <= 60;
      case 'expiring_90d':
        return !exp.isExpired && baseStatus === 'active' && exp.daysRemaining <= 90;
      case 'expired':
        return exp.isExpired;
      default:
        return true;
    }
  };

  const filteredContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contracts.filter((c) => {
      if (q) {
        const siteHit = (c.siteNames || []).some((s) => s.toLowerCase().includes(q));
        const sysHit = (c.systemScope || []).some((s) => s.toLowerCase().includes(q));
        const matchSearch =
          c.contractNumber.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.clientName.toLowerCase().includes(q) ||
          siteHit ||
          sysHit;
        if (!matchSearch) return false;
      }
      return matchesExpiryFilter(c.validTo, c.status);
    });
  }, [contracts, searchQuery, statusFilter]);

  const filteredWarranties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return warranties.filter((w) => {
      if (q) {
        const matchSearch =
          w.warrantyNumber.toLowerCase().includes(q) ||
          w.title.toLowerCase().includes(q) ||
          w.clientName.toLowerCase().includes(q) ||
          (w.siteName && w.siteName.toLowerCase().includes(q)) ||
          (w.installationScope && w.installationScope.toLowerCase().includes(q)) ||
          (w.deviceName && w.deviceName.toLowerCase().includes(q)) ||
          (w.serialNumber && w.serialNumber.toLowerCase().includes(q)) ||
          (w.providerName && w.providerName.toLowerCase().includes(q));
        if (!matchSearch) return false;
      }
      if (warrantyTypeFilter !== 'all' && w.warrantyType !== warrantyTypeFilter) return false;
      return matchesExpiryFilter(w.validTo, w.status);
    });
  }, [warranties, searchQuery, statusFilter, warrantyTypeFilter]);

  const selectedCompanyForContract = useMemo(
    () => companies.find((c) => c.id === contractForm.companyId) || null,
    [companies, contractForm.companyId]
  );

  const selectedCompanyForWarranty = useMemo(
    () => companies.find((c) => c.id === warrantyForm.companyId) || null,
    [companies, warrantyForm.companyId]
  );

  const companyOffersForContract = useMemo(() => {
    if (!contractForm.companyId) return salesOffers;
    return salesOffers.filter(
      (o) =>
        o.companyId === contractForm.companyId ||
        o.clientName.toLowerCase() === contractForm.clientName.toLowerCase()
    );
  }, [salesOffers, contractForm.companyId, contractForm.clientName]);

  const companyInspectionsForContract = useMemo(() => {
    if (!contractForm.companyId) return serviceInspections;
    return serviceInspections.filter(
      (i) =>
        i.companyId === contractForm.companyId ||
        i.clientName.toLowerCase() === contractForm.clientName.toLowerCase()
    );
  }, [serviceInspections, contractForm.companyId, contractForm.clientName]);

  const companyInvoicesForContract = useMemo(() => {
    if (!contractForm.companyId) return recurringInvoices;
    return recurringInvoices.filter(
      (inv) =>
        inv.companyId === contractForm.companyId ||
        inv.clientName.toLowerCase() === contractForm.clientName.toLowerCase()
    );
  }, [recurringInvoices, contractForm.companyId, contractForm.clientName]);

  const resolveSiteNames = (cnt: ServiceContract): string[] => {
    if (cnt.siteNames && cnt.siteNames.length > 0) return cnt.siteNames;
    const comp = companies.find((c) => c.id === cnt.companyId);
    if (!comp || !cnt.siteIds || cnt.siteIds.length === 0) return [];
    return cnt.siteIds
      .map((sid) => comp.sites.find((s) => s.id === sid)?.name || sid)
      .filter(Boolean);
  };

  const handleOpenContractDetails = (contract: ServiceContract) => {
    setSelectedWarrantyId(null);
    setSelectedContractId(contract.id);
    if (canViewContractsFinance) {
      void onFetchFinancials(contract.id);
    }
  };

  const handleOpenNewContract = () => {
    setEditingContract(null);
    setContractForm(buildEmptyContractForm(canViewContractsFinance));
    setFormError(null);
    setIsContractModalOpen(true);
  };

  const handleOpenEditContract = async (cnt: ServiceContract) => {
    setEditingContract(cnt);
    setFormError(null);
    const existingFin = canViewContractsFinance ? contractFinancialsMap[cnt.id] : undefined;
    setContractForm({
      contractNumber: cnt.contractNumber,
      title: cnt.title,
      companyId: cnt.companyId,
      clientName: cnt.clientName,
      siteIds: cnt.siteIds || [],
      siteNames: resolveSiteNames(cnt),
      systemScope: cnt.systemScope || [],
      validFrom: cnt.validFrom,
      validTo: cnt.validTo,
      autoRenew: cnt.autoRenew,
      slaResponseHours: cnt.slaResponseHours,
      slaResolutionHours: cnt.slaResolutionHours || 24,
      includedSupportHoursMonth: cnt.includedSupportHoursMonth,
      notes: cnt.notes || '',
      linkedOfferId: cnt.linkedOfferId || '',
      linkedInspectionIds: cnt.linkedInspectionIds || [],
      linkedInvoiceIds: cnt.linkedInvoiceIds || [],
      reminderThresholdsDays: normalizeReminderThresholds(cnt.reminderThresholdsDays),
      status: cnt.status || 'active',
      ...(canViewContractsFinance
        ? {
            monthlyFeeNetPln: existingFin?.monthlyFeeNetPln ?? 0,
            hourlyOvertimeRateNetPln: existingFin?.hourlyOvertimeRateNetPln ?? 0,
            billingCycle: existingFin?.billingCycle ?? 'monthly',
            currency: existingFin?.currency ?? 'PLN',
          }
        : {}),
    });
    setIsContractModalOpen(true);
    if (canViewContractsFinance && !existingFin) {
      const fetched = await onFetchFinancials(cnt.id);
      if (fetched) {
        setContractForm((prev) => ({
          ...prev,
          monthlyFeeNetPln: fetched.monthlyFeeNetPln,
          hourlyOvertimeRateNetPln: fetched.hourlyOvertimeRateNetPln,
          billingCycle: fetched.billingCycle,
          currency: fetched.currency || 'PLN',
        }));
      }
    }
  };

  const handleOpenNewWarranty = () => {
    setEditingWarranty(null);
    setWarrantyForm(buildEmptyWarrantyForm());
    setFormError(null);
    setIsWarrantyModalOpen(true);
  };

  const handleOpenEditWarranty = (war: Warranty) => {
    setEditingWarranty(war);
    setFormError(null);
    setWarrantyForm({
      warrantyNumber: war.warrantyNumber,
      title: war.title,
      companyId: war.companyId,
      clientName: war.clientName,
      siteId: war.siteId || '',
      siteName: war.siteName || '',
      installationScope: war.installationScope || '',
      deviceName: war.deviceName || '',
      serialNumber: war.serialNumber || '',
      warrantyType: war.warrantyType,
      providerName: war.providerName,
      handoverDate: war.handoverDate,
      validFrom: war.validFrom,
      validTo: war.validTo,
      terms: war.terms || '',
      requiredInspectionIntervalMonths: war.requiredInspectionIntervalMonths ?? 0,
      linkedContractId: war.linkedContractId || '',
      linkedOfferId: war.linkedOfferId || '',
      reminderThresholdsDays: normalizeReminderThresholds(war.reminderThresholdsDays),
      status: war.status || 'active',
    });
    setIsWarrantyModalOpen(true);
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const linkedOffer = contractForm.linkedOfferId
      ? salesOffers.find((o) => o.id === contractForm.linkedOfferId)
      : undefined;
    const linkedInspectionCompanyIds = (contractForm.linkedInspectionIds || []).map(
      (id) => serviceInspections.find((insp) => insp.id === id)?.companyId
    );
    const linkedInvoiceCompanyIds = (contractForm.linkedInvoiceIds || []).map(
      (id) => recurringInvoices.find((inv) => inv.id === id)?.companyId
    );
    const validationError = validateServiceContractInput({
      contractNumber: contractForm.contractNumber,
      title: contractForm.title,
      companyId: contractForm.companyId,
      siteIds: contractForm.siteIds,
      validFrom: contractForm.validFrom,
      validTo: contractForm.validTo,
      slaResponseHours: contractForm.slaResponseHours,
      slaResolutionHours: contractForm.slaResolutionHours,
      companies,
      linkedOfferId: contractForm.linkedOfferId,
      linkedOfferCompanyId: linkedOffer?.companyId,
      linkedInspectionCompanyIds,
      linkedInvoiceCompanyIds,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setSavingForm(true);
    try {
      const payload: ContractFormData = {
        ...contractForm,
        reminderThresholdsDays: normalizeReminderThresholds(contractForm.reminderThresholdsDays),
      };
      if (!canViewContractsFinance) {
        delete payload.monthlyFeeNetPln;
        delete payload.hourlyOvertimeRateNetPln;
        delete payload.billingCycle;
        delete payload.currency;
      }
      if (editingContract) {
        await onUpdateContract(editingContract.id, payload);
        onToast?.(`Zaktualizowano umowę serwisową ${payload.contractNumber}.`);
      } else {
        await onCreateContract(payload);
        onToast?.(`Dodano umowę serwisową ${payload.contractNumber}.`);
      }
      setIsContractModalOpen(false);
      setEditingContract(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać umowy.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleSaveWarranty = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const linkedContract = warrantyForm.linkedContractId
      ? contracts.find((c) => c.id === warrantyForm.linkedContractId)
      : undefined;
    const linkedOffer = warrantyForm.linkedOfferId
      ? salesOffers.find((o) => o.id === warrantyForm.linkedOfferId)
      : undefined;
    const validationError = validateWarrantyInput({
      warrantyNumber: warrantyForm.warrantyNumber,
      title: warrantyForm.title,
      companyId: warrantyForm.companyId,
      providerName: warrantyForm.providerName,
      siteId: warrantyForm.siteId,
      handoverDate: warrantyForm.handoverDate,
      validFrom: warrantyForm.validFrom,
      validTo: warrantyForm.validTo,
      companies,
      linkedContractId: warrantyForm.linkedContractId,
      linkedContractCompanyId: linkedContract?.companyId,
      linkedOfferId: warrantyForm.linkedOfferId,
      linkedOfferCompanyId: linkedOffer?.companyId,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setSavingForm(true);
    try {
      const payload: WarrantyFormData = {
        ...warrantyForm,
        reminderThresholdsDays: normalizeReminderThresholds(warrantyForm.reminderThresholdsDays),
      };
      if (editingWarranty) {
        await onUpdateWarranty(editingWarranty.id, payload);
        onToast?.(`Zaktualizowano gwarancję ${payload.warrantyNumber}.`);
      } else {
        await onCreateWarranty(payload);
        onToast?.(`Dodano gwarancję ${payload.warrantyNumber}.`);
      }
      setIsWarrantyModalOpen(false);
      setEditingWarranty(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się zapisać gwarancji.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleSaveAnnex = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedContract) return;
    const validationError = validateContractAnnexInput({
      annexNumber: annexForm.annexNumber,
      signedDate: annexForm.signedDate,
      effectiveDate: annexForm.effectiveDate,
      newValidTo: annexForm.newValidTo,
      description: annexForm.description,
      existingContract: selectedContract,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setSavingForm(true);
    try {
      await onAddAnnex(selectedContract.id, {
        ...annexForm,
        changeSummary:
          annexForm.changeSummary.trim() ||
          (annexForm.newValidTo ? `Przedłużenie do ${annexForm.newValidTo}` : annexForm.description.trim()),
      });
      onToast?.(`Dodano aneks ${annexForm.annexNumber} do umowy ${selectedContract.contractNumber}.`);
      setIsAnnexModalOpen(false);
      setAnnexForm({
        annexNumber: '',
        signedDate: new Date().toISOString().split('T')[0],
        effectiveDate: new Date().toISOString().split('T')[0],
        newValidTo: '',
        description: '',
        changeSummary: '',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nie udało się dodać aneksu.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingTarget(true);
    try {
      if (deleteTarget.kind === 'contract') {
        await onDeleteContract(deleteTarget.id);
        if (selectedContractId === deleteTarget.id) setSelectedContractId(null);
        onToast?.(`Usunięto umowę ${deleteTarget.label}.`);
      } else {
        await onDeleteWarranty(deleteTarget.id);
        if (selectedWarrantyId === deleteTarget.id) setSelectedWarrantyId(null);
        onToast?.(`Usunięto gwarancję ${deleteTarget.label}.`);
      }
      setDeleteTarget(null);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Nie udało się usunąć rekordu.',
        'error'
      );
    } finally {
      setDeletingTarget(false);
    }
  };

  const handleMarkMilestone = async (
    kind: 'contract' | 'warranty',
    id: string,
    milestoneKey: string
  ) => {
    if (!onMarkReminderSent || !canEditContracts) return;
    const lockId = `${kind}:${id}:${milestoneKey}`;
    setMarkingMilestoneKey(lockId);
    try {
      await onMarkReminderSent(kind, id, milestoneKey);
      onToast?.('Oznaczono próg przypomnienia jako obsłużony (ochrona przed duplikatami).');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Nie udało się zapisać statusu przypomnienia.',
        'error'
      );
    } finally {
      setMarkingMilestoneKey(null);
    }
  };

  const toggleContractSite = (siteId: string, siteName: string) => {
    const exists = contractForm.siteIds.includes(siteId);
    const nextIds = exists
      ? contractForm.siteIds.filter((id) => id !== siteId)
      : [...contractForm.siteIds, siteId];
    const companySites = selectedCompanyForContract?.sites || [];
    const nextNames = nextIds.map(
      (id) => companySites.find((s) => s.id === id)?.name || (id === siteId ? siteName : id)
    );
    setContractForm({ ...contractForm, siteIds: nextIds, siteNames: nextNames });
  };

  const toggleThreshold = (list: number[] | undefined, day: number): number[] => {
    const current = normalizeReminderThresholds(list);
    if (current.includes(day)) {
      const next = current.filter((d) => d !== day);
      return next.length > 0 ? next : [day];
    }
    return normalizeReminderThresholds([...current, day]);
  };

  const addCustomSystemScope = () => {
    const clean = customSystemInput.trim();
    if (!clean) return;
    if (!contractForm.systemScope.includes(clean)) {
      setContractForm({
        ...contractForm,
        systemScope: [...contractForm.systemScope, clean],
      });
    }
    setCustomSystemInput('');
  };

  return (
    <div className="space-y-6">
      {/* Header and Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E5E7EB] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1D1E20] font-display">
            Umowy serwisowe i Gwarancje
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            Zarządzanie umowami SLA, zakresem wieloobiektowym, aneksami oraz gwarancjami ADD i producenta.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-[#E5E7EB] p-1 bg-[#F9FAFB]">
            <button
              type="button"
              onClick={() => setActiveTab('contracts')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeTab === 'contracts'
                  ? 'bg-white text-[#1D1E20] shadow-sm font-bold'
                  : 'text-[#6B7280] hover:text-[#1D1E20]'
              }`}
            >
              Umowy SLA ({contracts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('warranties')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                activeTab === 'warranties'
                  ? 'bg-white text-[#1D1E20] shadow-sm font-bold'
                  : 'text-[#6B7280] hover:text-[#1D1E20]'
              }`}
            >
              Gwarancje ({warranties.length})
            </button>
          </div>
          {canCreateContracts && activeTab === 'warranties' && (
            <button
              type="button"
              onClick={handleOpenNewWarranty}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C91D1C] rounded-md shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nowa gwarancja
            </button>
          )}
          {canCreateContracts && activeTab === 'contracts' && (
            <button
              type="button"
              onClick={handleOpenNewContract}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F9FAFB] rounded-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#E22322]" />
              Nowa umowa SLA
            </button>
          )}
        </div>
      </div>

      {/* Dashboard terminów (90 / 60 / 30 / 7 dni + Wygasłe) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            key: 'active' as ExpiryFilter,
            label: 'Aktywne łącznie',
            value: dashboardStats.activeCount,
            tone: 'text-[#047857]',
            border: 'border-[#E5E7EB]',
          },
          {
            key: 'expiring_7d' as ExpiryFilter,
            label: 'Pilne ≤ 7 dni',
            value: dashboardStats.expiring7d,
            tone: dashboardStats.expiring7d > 0 ? 'text-[#B91C1C]' : 'text-[#1D1E20]',
            border: dashboardStats.expiring7d > 0 ? 'border-red-200 bg-red-50/40' : 'border-[#E5E7EB]',
          },
          {
            key: 'expiring_30d' as ExpiryFilter,
            label: 'Do 30 dni',
            value: dashboardStats.expiring30d,
            tone: dashboardStats.expiring30d > 0 ? 'text-[#B45309]' : 'text-[#1D1E20]',
            border: dashboardStats.expiring30d > 0 ? 'border-amber-200 bg-amber-50/40' : 'border-[#E5E7EB]',
          },
          {
            key: 'expiring_60d' as ExpiryFilter,
            label: 'Do 60 dni',
            value: dashboardStats.expiring60d,
            tone: 'text-[#1D1E20]',
            border: 'border-[#E5E7EB]',
          },
          {
            key: 'expiring_90d' as ExpiryFilter,
            label: 'Do 90 dni',
            value: dashboardStats.expiring90d,
            tone: 'text-[#1D1E20]',
            border: 'border-[#E5E7EB]',
          },
          {
            key: 'expired' as ExpiryFilter,
            label: 'Wygasłe / po term.',
            value: dashboardStats.expiredCount,
            tone: dashboardStats.expiredCount > 0 ? 'text-[#B91C1C]' : 'text-[#6B7280]',
            border: dashboardStats.expiredCount > 0 ? 'border-red-200' : 'border-[#E5E7EB]',
          },
        ].map((card) => {
          const activeCard = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(activeCard ? 'all' : card.key)}
              className={`text-left p-3 rounded-lg border bg-white transition-all cursor-pointer ${
                activeCard
                  ? 'ring-2 ring-[#E22322] border-[#E22322]'
                  : `${card.border} hover:border-[#9CA3AF]`
              }`}
            >
              <p className="text-[11px] font-medium text-[#6B7280]">{card.label}</p>
              <p className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${card.tone}`}>
                {card.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Pending Reminder Milestones (anti-duplicate 90/60/30/7d alert queue) */}
      {dashboardStats.pendingReminders.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Bell className="w-4 h-4 text-amber-600" />
              Oczekujące przypomnienia progowe ({dashboardStats.pendingReminders.length})
            </div>
            <span className="text-[11px] text-amber-800">
              Progi: 90 / 60 / 30 / 7 dni (zabezpieczenie przed wielokrotną wysyłką)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {dashboardStats.pendingReminders.slice(0, 6).map((item) => {
              const lockId = `${item.kind}:${item.id}:${item.milestoneKey}`;
              return (
                <div
                  key={lockId}
                  className="bg-white border border-amber-200 rounded-md px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1D1E20] truncate">
                      {item.kind === 'contract' ? 'Umowa' : 'Gwarancja'} {item.number} ·{' '}
                      {item.clientName}
                    </p>
                    <p className="text-[11px] text-[#6B7280] truncate">
                      Próg {item.thresholdDays === 0 ? 'po terminie' : `≤ ${item.thresholdDays} dni`} ·
                      koniec: <span className="font-mono">{item.validTo}</span>
                    </p>
                  </div>
                  {canEditContracts && onMarkReminderSent && (
                    <button
                      type="button"
                      disabled={markingMilestoneKey === lockId}
                      onClick={() => handleMarkMilestone(item.kind, item.id, item.milestoneKey)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-amber-100 hover:bg-amber-200 text-amber-900 rounded cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      {markingMilestoneKey === lockId ? 'Zapis...' : 'Oznacz obsłużone'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-white p-3 rounded-lg border border-[#E5E7EB]">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder={
              activeTab === 'contracts'
                ? 'Szukaj po numerze umowy, kliencie, obiekcie, systemie...'
                : 'Szukaj po numerze gwarancji, obiekcie, urządzeniu, SN, producencie...'
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#E5E7EB] rounded-md focus:outline-none focus:border-[#E22322]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#6B7280] font-medium flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" /> Status:
          </span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ExpiryFilter)}
            className="text-xs border border-[#E5E7EB] rounded-md px-2.5 py-1.5 bg-white text-[#374151] focus:outline-none focus:border-[#E22322]"
          >
            <option value="all">Wszystkie statusy</option>
            <option value="active">Tylko aktywne</option>
            <option value="expiring_7d">Pilne ≤ 7 dni</option>
            <option value="expiring_30d">Wygasające za ≤ 30 dni</option>
            <option value="expiring_60d">Wygasające za ≤ 60 dni</option>
            <option value="expiring_90d">Wygasające za ≤ 90 dni</option>
            <option value="expired">Wygasłe / po terminie</option>
          </select>
          {activeTab === 'warranties' && (
            <select
              value={warrantyTypeFilter}
              onChange={(e) => setWarrantyTypeFilter(e.target.value as 'all' | WarrantyType)}
              className="text-xs border border-[#E5E7EB] rounded-md px-2.5 py-1.5 bg-white text-[#374151] focus:outline-none focus:border-[#E22322]"
            >
              <option value="all">Wszystkie typy gwarancji</option>
              <option value="add_workmanship">Wykonawcza ADD</option>
              <option value="manufacturer">Producenta</option>
            </select>
          )}
        </div>
      </div>

      {/* Contracts Tab Table */}
      {activeTab === 'contracts' && (
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563] font-semibold">
                  <th className="py-3 px-4">Numer umowy</th>
                  <th className="py-3 px-4">Klient i Obiekty</th>
                  <th className="py-3 px-4">Zakres systemów</th>
                  <th className="py-3 px-4">SLA / Limit h</th>
                  <th className="py-3 px-4">Okres ważności</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9CA3AF]">
                      Ładowanie umów serwisowych...
                    </td>
                  </tr>
                ) : filteredContracts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9CA3AF]">
                      Brak umów spełniających kryteria.
                    </td>
                  </tr>
                ) : (
                  filteredContracts.map((cnt) => {
                    const expiry = calculateExpiryStatus(cnt.validTo, cnt.status);
                    const siteList = resolveSiteNames(cnt);
                    return (
                      <tr
                        key={cnt.id}
                        className="hover:bg-[#F9FAFB] transition-colors cursor-pointer"
                        onClick={() => handleOpenContractDetails(cnt)}
                      >
                        <td className="py-3 px-4 font-mono font-bold text-[#1D1E20]">
                          {cnt.contractNumber}
                          {cnt.autoRenew && (
                            <span className="text-[10px] text-[#6B7280] font-normal flex items-center gap-1 mt-0.5 font-sans">
                              <RefreshCw className="w-2.5 h-2.5" /> Autoodnowienie
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#1D1E20]">{cnt.clientName}</p>
                          <p className="text-[#6B7280] text-[11px] truncate max-w-xs">{cnt.title}</p>
                          {siteList.length > 0 && (
                            <p className="text-[10px] text-[#4B5563] mt-0.5 truncate max-w-xs">
                              Obiekty ({siteList.length}): {siteList.join(', ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            {cnt.systemScope.slice(0, 3).map((s) => (
                              <span
                                key={s}
                                className="px-1.5 py-0.5 rounded bg-[#F3F4F6] text-[#374151] text-[10px] font-medium"
                              >
                                {s}
                              </span>
                            ))}
                            {cnt.systemScope.length > 3 && (
                              <span className="text-[10px] text-[#6B7280]">
                                +{cnt.systemScope.length - 3}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-[#1D1E20]">
                            {cnt.slaResponseHours}h
                          </span>{' '}
                          reakcji
                          {cnt.slaResolutionHours ? ` / ${cnt.slaResolutionHours}h naprawy` : ''}
                          <p className="text-[11px] text-[#6B7280]">
                            Limit: {cnt.includedSupportHoursMonth}h / m-c
                          </p>
                          {canAccessSupport && cnt.includedSupportHoursMonth > 0 && (() => {
                            const usage = computeContractSupportHoursUsage({
                              contract: cnt,
                              supportLogs,
                            });
                            const sharedPool =
                              (activeSupportPoolCountByCompany.get(cnt.companyId) || 0) > 1;
                            return (
                              <p
                                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                  usage.overtimeHours > 0
                                    ? 'text-[#B91C1C] font-semibold'
                                    : 'text-[#047857]'
                                }`}
                              >
                                Wyk. {usage.usedHours}h ·{' '}
                                {usage.overtimeHours > 0
                                  ? `Przekr. +${usage.overtimeHours}h`
                                  : `Poz. ${usage.remainingHours}h`}
                                {sharedPool ? ' (pula klienta)' : ''}
                              </p>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {cnt.validFrom} → {cnt.validTo}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              expiry.isExpired
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : expiry.isUrgent
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {expiry.isExpired ? (
                              <AlertCircle className="w-3 h-3 text-red-500" />
                            ) : expiry.isUrgent ? (
                              <AlertTriangle className="w-3 h-3 text-amber-500" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                            )}
                            {expiry.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenContractDetails(cnt)}
                              className="px-2 py-1 text-xs text-[#374151] hover:bg-[#E5E7EB] rounded transition-colors cursor-pointer"
                            >
                              Szczegóły
                            </button>
                            {canEditContracts && (
                              <button
                                type="button"
                                title="Edytuj umowę"
                                onClick={() => void handleOpenEditContract(cnt)}
                                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteContracts && (
                              <button
                                type="button"
                                title="Usuń umowę"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'contract',
                                    id: cnt.id,
                                    label: `${cnt.contractNumber} (${cnt.clientName})`,
                                  })
                                }
                                className="p-1 text-[#9CA3AF] hover:text-[#DC2626] rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Warranties Tab Table */}
      {activeTab === 'warranties' && (
        <div className="bg-white border border-[#E5E7EB] rounded-lg overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E5E7EB] text-[#4B5563] font-semibold">
                  <th className="py-3 px-4">Numer gwarancji</th>
                  <th className="py-3 px-4">Klient, Obiekt i Urządzenie</th>
                  <th className="py-3 px-4">Typ i Gwarant</th>
                  <th className="py-3 px-4">Odbiór instalacji</th>
                  <th className="py-3 px-4">Ważność</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Akcje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9CA3AF]">
                      Ładowanie gwarancji...
                    </td>
                  </tr>
                ) : filteredWarranties.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9CA3AF]">
                      Brak gwarancji spełniających kryteria.
                    </td>
                  </tr>
                ) : (
                  filteredWarranties.map((war) => {
                    const expiry = calculateExpiryStatus(war.validTo, war.status);
                    return (
                      <tr
                        key={war.id}
                        className="hover:bg-[#F9FAFB] transition-colors cursor-pointer"
                        onClick={() => {
                          setSelectedContractId(null);
                          setSelectedWarrantyId(war.id);
                        }}
                      >
                        <td className="py-3 px-4 font-mono font-bold text-[#1D1E20]">
                          {war.warrantyNumber}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#1D1E20]">{war.clientName}</p>
                          <p className="text-[#6B7280] text-[11px] truncate max-w-xs">
                            {war.installationScope || war.deviceName || war.title}
                          </p>
                          <div className="flex flex-wrap gap-2 text-[10px] text-[#9CA3AF] mt-0.5">
                            {war.siteName && <span>Obiekt: {war.siteName}</span>}
                            {war.serialNumber && (
                              <span className="font-mono">SN: {war.serialNumber}</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              war.warrantyType === 'add_workmanship'
                                ? 'bg-[#FEF2F2] text-[#B91C1C]'
                                : 'bg-[#EFF6FF] text-[#1D4ED8]'
                            }`}
                          >
                            <Shield className="w-2.5 h-2.5" />
                            {war.warrantyType === 'add_workmanship'
                              ? 'Wykonawcza ADD'
                              : 'Producenta'}
                          </span>
                          <p className="text-[11px] text-[#4B5563] mt-0.5">{war.providerName}</p>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#374151]">
                          {war.handoverDate}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {war.validFrom} → {war.validTo}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              expiry.isExpired
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : expiry.isUrgent
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {expiry.isExpired ? (
                              <ShieldAlert className="w-3 h-3 text-red-500" />
                            ) : (
                              <ShieldCheck className="w-3 h-3 text-emerald-500" />
                            )}
                            {expiry.label}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedContractId(null);
                                setSelectedWarrantyId(war.id);
                              }}
                              className="px-2 py-1 text-xs text-[#374151] hover:bg-[#E5E7EB] rounded transition-colors cursor-pointer"
                            >
                              Szczegóły
                            </button>
                            {canEditContracts && (
                              <button
                                type="button"
                                title="Edytuj gwarancję"
                                onClick={() => handleOpenEditWarranty(war)}
                                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteContracts && (
                              <button
                                type="button"
                                title="Usuń gwarancję"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'warranty',
                                    id: war.id,
                                    label: `${war.warrantyNumber} (${war.clientName})`,
                                  })
                                }
                                className="p-1 text-[#9CA3AF] hover:text-[#DC2626] rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Contract Detail Drawer */}
      {selectedContract && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-xs flex justify-end z-50"
          onClick={() => setSelectedContractId(null)}
        >
          <div
            className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col p-6 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#E5E7EB] pb-4 gap-3">
              <div>
                <span className="text-xs text-[#6B7280] font-mono">Umowa serwisowa SLA</span>
                <h2 className="text-lg font-bold text-[#1D1E20] font-display">
                  {selectedContract.contractNumber} — {selectedContract.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {canEditContracts && (
                  <button
                    type="button"
                    onClick={() => void handleOpenEditContract(selectedContract)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#1D1E20] border border-[#D4D6DA] rounded-md hover:bg-[#F9FAFB] cursor-pointer inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edytuj
                  </button>
                )}
                {canDeleteContracts && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'contract',
                        id: selectedContract.id,
                        label: `${selectedContract.contractNumber} (${selectedContract.clientName})`,
                      })
                    }
                    className="p-1.5 text-[#DC2626] hover:bg-red-50 rounded-md cursor-pointer"
                    title="Usuń umowę"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedContractId(null)}
                  className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-5 mt-4">
              {/* Client & SLA Summary */}
              <div className="bg-[#F9FAFB] p-4 rounded-lg border border-[#E5E7EB] space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6B7280]">Klient B2B:</span>
                  {onSelectCompany && selectedContract.companyId ? (
                    <button
                      type="button"
                      onClick={() => onSelectCompany(selectedContract.companyId)}
                      className="font-bold text-[#E22322] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      {selectedContract.clientName}
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  ) : (
                    <span className="font-bold text-[#1D1E20]">{selectedContract.clientName}</span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Okres obowiązywania:</span>
                  <span className="font-mono font-semibold text-[#1D1E20]">
                    {selectedContract.validFrom} do {selectedContract.validTo}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Status wygasania:</span>
                  <span className="font-semibold text-[#1D1E20]">
                    {calculateExpiryStatus(selectedContract.validTo, selectedContract.status).label}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">SLA (reakcja / naprawa):</span>
                  <span className="font-bold text-[#E22322]">
                    {selectedContract.slaResponseHours}h reakcji /{' '}
                    {selectedContract.slaResolutionHours || 24}h usunięcia
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Pakiet godzin wsparcia:</span>
                  <span className="font-semibold text-[#1D1E20]">
                    {selectedContract.includedSupportHoursMonth}h / miesiąc
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Progi przypomnień:</span>
                  <span className="font-mono text-[11px] text-[#374151]">
                    {normalizeReminderThresholds(selectedContract.reminderThresholdsDays).join(' / ')} dni
                  </span>
                </div>
              </div>

              {/* Multi-site & System Scope */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 border border-[#E5E7EB] rounded-lg bg-white">
                  <p className="font-bold text-[#1D1E20] mb-1.5">Objęte obiekty</p>
                  {resolveSiteNames(selectedContract).length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {resolveSiteNames(selectedContract).map((name) => (
                        <span
                          key={name}
                          className="px-2 py-0.5 rounded bg-[#F3F4F6] text-[#1D1E20] text-[11px]"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[#9CA3AF] italic">Brak przypisanych obiektów.</p>
                  )}
                </div>
                <div className="p-3 border border-[#E5E7EB] rounded-lg bg-white">
                  <p className="font-bold text-[#1D1E20] mb-1.5">Zakres instalacji</p>
                  <div className="flex flex-wrap gap-1">
                    {selectedContract.systemScope.map((s) => (
                      <span
                        key={s}
                        className="px-2 py-0.5 rounded bg-red-50 text-[#B91C1C] text-[11px] font-medium"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Cross-module ID links (without financial leakage) */}
              {(selectedContract.linkedOfferId ||
                (selectedContract.linkedInspectionIds?.length || 0) > 0 ||
                (selectedContract.linkedInvoiceIds?.length || 0) > 0) && (
                <div className="p-3.5 border border-[#E5E7EB] rounded-lg bg-white space-y-2 text-xs">
                  <p className="font-bold text-[#1D1E20] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#E22322]" /> Powiązania operacyjne (ID)
                  </p>
                  {selectedContract.linkedOfferId && (
                    <p className="text-[#374151]">
                      Oferta:{' '}
                      <span className="font-mono font-semibold">
                        {salesOffers.find((o) => o.id === selectedContract.linkedOfferId)?.refNumber ||
                          selectedContract.linkedOfferId}
                      </span>
                    </p>
                  )}
                  {selectedContract.linkedInspectionIds &&
                    selectedContract.linkedInspectionIds.length > 0 && (
                      <p className="text-[#374151]">
                        Przeglądy:{' '}
                        {selectedContract.linkedInspectionIds
                          .map(
                            (id) =>
                              serviceInspections.find((i) => i.id === id)?.systemScope || id
                          )
                          .join(', ')}
                      </p>
                    )}
                  {selectedContract.linkedInvoiceIds &&
                    selectedContract.linkedInvoiceIds.length > 0 && (
                      <p className="text-[#374151]">
                        Harmonogramy dokumentów:{' '}
                        {selectedContract.linkedInvoiceIds
                          .map((id) => recurringInvoices.find((inv) => inv.id === id)?.title || id)
                          .join(', ')}
                      </p>
                    )}
                </div>
              )}

              {/* Support Logs Monthly Consumption (live lookup without data duplication) */}
              {canAccessSupport && selectedContractSupportUsage ? (
                <div className="p-3.5 border border-[#E5E7EB] rounded-lg bg-white space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-[#1D1E20] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#E22322]" /> Wykorzystanie godzin wsparcia (
                      {selectedContractSupportUsage.monthKey})
                    </p>
                    <span
                      className={`font-mono font-semibold text-[11px] ${
                        selectedContractSupportUsage.overtimeHours > 0
                          ? 'text-[#B91C1C]'
                          : 'text-[#047857]'
                      }`}
                    >
                      {selectedContractSupportUsage.overtimeHours > 0
                        ? `Przekroczenie +${selectedContractSupportUsage.overtimeHours}h`
                        : `Pozostało ${selectedContractSupportUsage.remainingHours}h`}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#F9FAFB] p-2 rounded border border-[#E5E7EB]">
                    <div>
                      <span className="text-[#6B7280] block">Limit umowy</span>
                      <strong className="font-mono text-[#1D1E20]">
                        {selectedContractSupportUsage.includedHours}h / m-c
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block">Wykorzystane</span>
                      <strong className="font-mono text-[#1D1E20]">
                        {selectedContractSupportUsage.usedHours}h
                      </strong>
                      {selectedContractSupportUsage.plannedUsedHours > 0 && (
                        <span className="block text-[10px] text-[#6B7280]">
                          (w tym plan.: {selectedContractSupportUsage.plannedUsedHours}h)
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[#6B7280] block">Pozostałe</span>
                      <strong
                        className={`font-mono ${
                          selectedContractSupportUsage.overtimeHours > 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#047857]'
                        }`}
                      >
                        {selectedContractSupportUsage.remainingHours}h
                      </strong>
                    </div>
                  </div>
                  {selectedContractSupportUsage.usagePercent !== null && (
                    <div className="w-full h-1.5 bg-[#F0F1F3] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          selectedContractSupportUsage.overtimeHours > 0
                            ? 'bg-[#E22322]'
                            : selectedContractSupportUsage.usagePercent >= 80
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, selectedContractSupportUsage.usagePercent))}%`,
                        }}
                      />
                    </div>
                  )}
                  {(activeSupportPoolCountByCompany.get(selectedContract.companyId) || 0) > 1 && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                      Klient ma wiele aktywnych umów SLA — wpisy Support (tryb „W ramach umowy”) sumują
                      się dla całego klienta w bieżącym miesiącu.
                    </p>
                  )}
                  {selectedContractSupportUsage.matchingLogs.length > 0 ? (
                    <div className="space-y-1 max-h-32 overflow-y-auto pt-1">
                      {selectedContractSupportUsage.matchingLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[#F3F4F6] last:border-b-0"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[#6B7280] mr-1.5">{log.date}</span>
                            <span className="text-[#1D1E20] truncate">{log.description}</span>
                          </div>
                          <span className="font-mono font-semibold text-[#1D1E20] whitespace-nowrap">
                            {log.hours}h
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#9CA3AF] italic">
                      Brak wpisów Support (tryb „W ramach umowy”) dla tego klienta w bieżącym miesiącu.
                    </p>
                  )}
                </div>
              ) : (
                <div className="p-3 border border-[#E5E7EB] rounded-lg bg-[#F9FAFB] text-[11px] text-[#6B7280]">
                  Podgląd wykorzystanych godzin wsparcia wymaga dostępu do modułu Support (support.view).
                </div>
              )}

              {/* Isolated Financial Information (Strictly guarded by finance.contracts_services) */}
              {canViewContractsFinance ? (
                <div className="bg-emerald-50/60 p-4 rounded-lg border border-emerald-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-emerald-600" /> Finanse umowy (Poufne)
                    </span>
                    <span className="text-[10px] text-emerald-600 uppercase font-semibold">
                      finance.contracts_services
                    </span>
                  </div>
                  {contractFinancialsMap[selectedContract.id] ? (
                    <div className="grid grid-cols-2 gap-3 text-xs mt-2">
                      <div>
                        <span className="text-[#4B5563] text-[11px]">Abonament netto:</span>
                        <p className="font-bold font-mono text-emerald-900 text-sm">
                          {formatContractMoney(
                            contractFinancialsMap[selectedContract.id].monthlyFeeNetPln,
                            contractFinancialsMap[selectedContract.id].currency
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#4B5563] text-[11px]">Nadgodzina ponad limit:</span>
                        <p className="font-bold font-mono text-emerald-900 text-sm">
                          {formatContractMoney(
                            contractFinancialsMap[selectedContract.id].hourlyOvertimeRateNetPln,
                            contractFinancialsMap[selectedContract.id].currency
                          )}
                          /h
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-emerald-700 italic">
                      Brak zapisanych kwot lub trwa odczyt z izolowanej podkolekcji...
                    </p>
                  )}
                </div>
              ) : (
                <div className="bg-[#F3F4F6] p-3 rounded-lg border border-[#E5E7EB] text-center text-xs text-[#6B7280]">
                  <Lock className="w-3.5 h-3.5 mx-auto mb-1 text-[#9CA3AF]" />
                  Dane finansowe umowy są ukryte. Wymagane uprawnienie: finance.contracts_services.
                </div>
              )}

              {/* Annexes History */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold text-[#1D1E20] uppercase tracking-wider flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#E22322]" /> Aneksy i Przedłużenia (
                    {selectedContract.annexes?.length || 0})
                  </h3>
                  {canEditContracts && (
                    <button
                      type="button"
                      onClick={() => {
                        const today = new Date().toISOString().split('T')[0];
                        setFormError(null);
                        setAnnexForm({
                          annexNumber: '',
                          signedDate: today,
                          effectiveDate: today,
                          newValidTo: '',
                          description: '',
                          changeSummary: '',
                        });
                        setIsAnnexModalOpen(true);
                      }}
                      className="text-xs text-[#E22322] hover:underline font-semibold cursor-pointer"
                    >
                      + Dodaj aneks
                    </button>
                  )}
                </div>
                {!selectedContract.annexes || selectedContract.annexes.length === 0 ? (
                  <p className="text-xs text-[#9CA3AF] italic bg-white p-3 border border-[#E5E7EB] rounded-md">
                    Brak aneksów do umowy.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedContract.annexes.map((anx) => (
                      <div
                        key={anx.id}
                        className="p-3 bg-white border border-[#E5E7EB] rounded-md text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between font-semibold text-[#1D1E20]">
                          <span>Aneks nr {anx.annexNumber}</span>
                          <span className="text-[#6B7280] font-mono text-[10px]">
                            Podpisano: {anx.signedDate}
                            {anx.effectiveDate ? ` · Obow. od: ${anx.effectiveDate}` : ''}
                          </span>
                        </div>
                        {anx.changeSummary && (
                          <p className="font-medium text-[#1D1E20] text-[11px]">
                            {anx.changeSummary}
                          </p>
                        )}
                        <p className="text-[#4B5563] text-[11px]">{anx.description}</p>
                        {anx.newValidTo && (
                          <p className="text-[#047857] font-semibold text-[10px]">
                            Przedłużono termin do: {anx.newValidTo}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes */}
              {selectedContract.notes && (
                <div>
                  <h3 className="text-xs font-bold text-[#1D1E20] uppercase tracking-wider mb-1">
                    Uwagi
                  </h3>
                  <p className="text-xs text-[#4B5563] bg-white p-3 border border-[#E5E7EB] rounded-md">
                    {selectedContract.notes}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Warranty Detail Drawer */}
      {selectedWarranty && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-xs flex justify-end z-50"
          onClick={() => setSelectedWarrantyId(null)}
        >
          <div
            className="bg-white w-full max-w-xl h-full shadow-2xl flex flex-col p-6 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#E5E7EB] pb-4 gap-3">
              <div>
                <span className="text-xs text-[#6B7280] font-mono">
                  {selectedWarranty.warrantyType === 'add_workmanship'
                    ? 'Gwarancja wykonawcza ADD'
                    : 'Gwarancja producenta'}
                </span>
                <h2 className="text-lg font-bold text-[#1D1E20] font-display">
                  {selectedWarranty.warrantyNumber} — {selectedWarranty.title}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {canEditContracts && (
                  <button
                    type="button"
                    onClick={() => handleOpenEditWarranty(selectedWarranty)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#1D1E20] border border-[#D4D6DA] rounded-md hover:bg-[#F9FAFB] cursor-pointer inline-flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edytuj
                  </button>
                )}
                {canDeleteContracts && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'warranty',
                        id: selectedWarranty.id,
                        label: `${selectedWarranty.warrantyNumber} (${selectedWarranty.clientName})`,
                      })
                    }
                    className="p-1.5 text-[#DC2626] hover:bg-red-50 rounded-md cursor-pointer"
                    title="Usuń gwarancję"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedWarrantyId(null)}
                  className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-4 mt-4 text-xs">
              <div className="bg-[#F9FAFB] p-4 rounded-lg border border-[#E5E7EB] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Klient B2B:</span>
                  <span className="font-bold text-[#1D1E20]">{selectedWarranty.clientName}</span>
                </div>
                {selectedWarranty.siteName && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#6B7280]">Obiekt:</span>
                    <span className="font-semibold text-[#1D1E20]">
                      {selectedWarranty.siteName}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Gwarant:</span>
                  <span className="font-semibold text-[#1D1E20]">
                    {selectedWarranty.providerName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Data odbioru instalacji:</span>
                  <span className="font-mono font-semibold text-[#1D1E20]">
                    {selectedWarranty.handoverDate}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Okres gwarancji:</span>
                  <span className="font-mono font-semibold text-[#1D1E20]">
                    {selectedWarranty.validFrom} do {selectedWarranty.validTo}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Status:</span>
                  <span className="font-semibold text-[#1D1E20]">
                    {calculateExpiryStatus(selectedWarranty.validTo, selectedWarranty.status).label}
                  </span>
                </div>
                {(selectedWarranty.requiredInspectionIntervalMonths || 0) > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#6B7280]">Wymagany przegląd utrzymujący:</span>
                    <span className="font-semibold text-[#B45309]">
                      co {selectedWarranty.requiredInspectionIntervalMonths} m-cy
                    </span>
                  </div>
                )}
              </div>

              {(selectedWarranty.installationScope ||
                selectedWarranty.deviceName ||
                selectedWarranty.serialNumber) && (
                <div className="p-3.5 border border-[#E5E7EB] rounded-lg bg-white space-y-1.5">
                  <p className="font-bold text-[#1D1E20]">Przedmiot gwarancji</p>
                  {selectedWarranty.installationScope && (
                    <p className="text-[#374151]">
                      Instalacja: <span className="font-medium">{selectedWarranty.installationScope}</span>
                    </p>
                  )}
                  {selectedWarranty.deviceName && (
                    <p className="text-[#374151]">
                      Urządzenie: <span className="font-medium">{selectedWarranty.deviceName}</span>
                    </p>
                  )}
                  {selectedWarranty.serialNumber && (
                    <p className="text-[#374151]">
                      Nr seryjny (SN):{' '}
                      <span className="font-mono font-semibold">{selectedWarranty.serialNumber}</span>
                    </p>
                  )}
                </div>
              )}

              {(selectedWarranty.linkedContractId || selectedWarranty.linkedOfferId) && (
                <div className="p-3.5 border border-[#E5E7EB] rounded-lg bg-white space-y-1">
                  <p className="font-bold text-[#1D1E20] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#E22322]" /> Powiązania (opcjonalne)
                  </p>
                  {selectedWarranty.linkedContractId && (
                    <p className="text-[#374151]">
                      Powiązana umowa SLA:{' '}
                      <span className="font-mono font-semibold">
                        {contracts.find((c) => c.id === selectedWarranty.linkedContractId)
                          ?.contractNumber || selectedWarranty.linkedContractId}
                      </span>
                    </p>
                  )}
                  {selectedWarranty.linkedOfferId && (
                    <p className="text-[#374151]">
                      Powiązana oferta:{' '}
                      <span className="font-mono font-semibold">
                        {salesOffers.find((o) => o.id === selectedWarranty.linkedOfferId)
                          ?.refNumber || selectedWarranty.linkedOfferId}
                      </span>
                    </p>
                  )}
                </div>
              )}

              <div>
                <h3 className="text-xs font-bold text-[#1D1E20] uppercase tracking-wider mb-1">
                  Warunki gwarancji
                </h3>
                <p className="text-xs text-[#4B5563] bg-white p-3 border border-[#E5E7EB] rounded-md whitespace-pre-wrap">
                  {selectedWarranty.terms || 'Brak dodatkowych warunków.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Contract Create/Edit Modal */}
      {isContractModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3 mb-4">
              <h2 className="text-lg font-bold text-[#1D1E20]">
                {editingContract ? 'Edytuj umowę SLA' : 'Nowa umowa serwisowa SLA'}
              </h2>
              <button
                type="button"
                onClick={() => setIsContractModalOpen(false)}
                className="text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveContract} className="space-y-4 text-xs">
              {formError && (
                <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-red-800 font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Numer umowy *</label>
                  <input
                    type="text"
                    required
                    value={contractForm.contractNumber}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, contractNumber: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none"
                    placeholder="np. SLA/2026/01"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Klient B2B *</label>
                  <select
                    required
                    value={contractForm.companyId}
                    onChange={(e) => {
                      const sel = companies.find((c) => c.id === e.target.value);
                      setContractForm({
                        ...contractForm,
                        companyId: e.target.value,
                        clientName: sel?.companyName || '',
                        siteIds: sel?.sites?.map((s) => s.id) || [],
                        siteNames: sel?.sites?.map((s) => s.name) || [],
                        linkedOfferId: '',
                        linkedInspectionIds: [],
                        linkedInvoiceIds: [],
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none bg-white"
                  >
                    <option value="">Wybierz firmę</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1">Tytuł umowy *</label>
                <input
                  type="text"
                  required
                  value={contractForm.title}
                  onChange={(e) => setContractForm({ ...contractForm, title: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none"
                  placeholder="np. Stała obsługa serwisowa CCTV i KD"
                />
              </div>

              {/* Multi-site Coverage */}
              {selectedCompanyForContract && selectedCompanyForContract.sites.length > 0 && (
                <div>
                  <label className="block font-semibold text-[#374151] mb-1.5">
                    Obiekty objęte umową (wiele lokalizacji)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5 bg-[#F9FAFB] border border-[#E5E7EB] rounded-md max-h-32 overflow-y-auto">
                    {selectedCompanyForContract.sites.map((site) => {
                      const checked = contractForm.siteIds.includes(site.id);
                      return (
                        <label
                          key={site.id}
                          className="inline-flex items-center gap-2 cursor-pointer text-[#374151]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleContractSite(site.id, site.name)}
                            className="rounded border-[#D1D5DB] text-[#E22322]"
                          />
                          <span className="truncate">{site.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* System Scope */}
              <div>
                <label className="block font-semibold text-[#374151] mb-1.5">
                  Zakres instalacji / systemów
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {SYSTEM_SCOPE_OPTIONS.map((sys) => {
                    const active = contractForm.systemScope.includes(sys);
                    return (
                      <button
                        key={sys}
                        type="button"
                        onClick={() =>
                          setContractForm({
                            ...contractForm,
                            systemScope: active
                              ? contractForm.systemScope.filter((x) => x !== sys)
                              : [...contractForm.systemScope, sys],
                          })
                        }
                        className={`px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer ${
                          active
                            ? 'bg-[#FEF2F2] border-[#E22322] text-[#B91C1C]'
                            : 'bg-white border-[#E5E7EB] text-[#4B5563]'
                        }`}
                      >
                        {sys}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customSystemInput}
                    onChange={(e) => setCustomSystemInput(e.target.value)}
                    placeholder="Dodaj inny system (opcjonalnie)"
                    className="flex-1 px-2.5 py-1 border border-[#E5E7EB] rounded-md text-xs"
                  />
                  <button
                    type="button"
                    onClick={addCustomSystemScope}
                    className="px-3 py-1 border border-[#E5E7EB] rounded-md text-xs font-medium hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    Dodaj
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Ważna od</label>
                  <input
                    type="date"
                    required
                    value={contractForm.validFrom}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, validFrom: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Ważna do</label>
                  <input
                    type="date"
                    required
                    value={contractForm.validTo}
                    onChange={(e) => setContractForm({ ...contractForm, validTo: e.target.value })}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Status bazowy</label>
                  <select
                    value={contractForm.status}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        status: e.target.value as BaseContractStatus,
                      })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="active">Aktywna</option>
                    <option value="suspended">Zawieszona</option>
                    <option value="terminated">Rozwiązana</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Czas reakcji SLA (h)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={contractForm.slaResponseHours}
                    onChange={(e) =>
                      setContractForm({ ...contractForm, slaResponseHours: Number(e.target.value) })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Czas naprawy SLA (h)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={contractForm.slaResolutionHours ?? 24}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        slaResolutionHours: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Pakiet godzin/m-c
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={contractForm.includedSupportHoursMonth}
                    onChange={(e) =>
                      setContractForm({
                        ...contractForm,
                        includedSupportHoursMonth: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#374151]">
                    <input
                      type="checkbox"
                      checked={contractForm.autoRenew}
                      onChange={(e) =>
                        setContractForm({ ...contractForm, autoRenew: e.target.checked })
                      }
                      className="rounded border-[#D1D5DB] text-[#E22322]"
                    />
                    Autoodnowienie
                  </label>
                </div>
              </div>

              {/* Configurable Reminder Thresholds */}
              <div>
                <label className="block font-semibold text-[#374151] mb-1">
                  Progi przypomnień przed wygaśnięciem
                </label>
                <div className="flex flex-wrap gap-3">
                  {REMINDER_THRESHOLD_PRESETS.map((day) => {
                    const active = normalizeReminderThresholds(
                      contractForm.reminderThresholdsDays
                    ).includes(day);
                    return (
                      <label key={day} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() =>
                            setContractForm({
                              ...contractForm,
                              reminderThresholdsDays: toggleThreshold(
                                contractForm.reminderThresholdsDays,
                                day
                              ),
                            })
                          }
                        />
                        <span>{day} dni</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Cross-module ID-only links */}
              <div className="p-3 bg-[#F9FAFB] rounded border border-[#E5E7EB] space-y-2.5">
                <p className="font-semibold text-[#1D1E20] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#E22322]" /> Powiązania między modułami (wyłącznie po ID)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#4B5563] mb-1">Powiązana oferta</label>
                    <select
                      value={contractForm.linkedOfferId || ''}
                      onChange={(e) =>
                        setContractForm({ ...contractForm, linkedOfferId: e.target.value })
                      }
                      className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                    >
                      <option value="">Brak powiązanej oferty</option>
                      {companyOffersForContract.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.refNumber} · {o.systemName || o.clientName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#4B5563] mb-1">
                      Powiązane harmonogramy faktur ({contractForm.linkedInvoiceIds?.length || 0})
                    </label>
                    <div className="max-h-20 overflow-y-auto border border-[#E5E7EB] rounded-md bg-white p-1.5 space-y-1">
                      {companyInvoicesForContract.length === 0 ? (
                        <span className="text-[11px] text-[#9CA3AF]">Brak dokumentów klienta</span>
                      ) : (
                        companyInvoicesForContract.map((inv) => {
                          const checked = (contractForm.linkedInvoiceIds || []).includes(inv.id);
                          return (
                            <label
                              key={inv.id}
                              className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const curr = contractForm.linkedInvoiceIds || [];
                                  setContractForm({
                                    ...contractForm,
                                    linkedInvoiceIds: checked
                                      ? curr.filter((x) => x !== inv.id)
                                      : [...curr, inv.id],
                                  });
                                }}
                              />
                              <span className="truncate">
                                {inv.title} ({inv.contractNumber || inv.billingCycle})
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
                {companyInspectionsForContract.length > 0 && (
                  <div>
                    <label className="block text-[11px] text-[#4B5563] mb-1">
                      Powiązane przeglądy serwisowe ({contractForm.linkedInspectionIds?.length || 0})
                    </label>
                    <div className="flex flex-wrap gap-2 max-h-20 overflow-y-auto border border-[#E5E7EB] rounded-md bg-white p-1.5">
                      {companyInspectionsForContract.map((insp) => {
                        const checked = (contractForm.linkedInspectionIds || []).includes(insp.id);
                        return (
                          <label
                            key={insp.id}
                            className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const curr = contractForm.linkedInspectionIds || [];
                                setContractForm({
                                  ...contractForm,
                                  linkedInspectionIds: checked
                                    ? curr.filter((x) => x !== insp.id)
                                    : [...curr, insp.id],
                                });
                              }}
                            />
                            <span>
                              {insp.systemScope} ({insp.nextDueDate})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Financial Section (strictly guarded in form) */}
              {canViewContractsFinance && (
                <div className="p-3 bg-emerald-50 rounded border border-emerald-200 space-y-3">
                  <p className="font-bold text-emerald-800 text-[11px] flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" /> Warunki finansowe (izolowane: finance.contracts_services)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#374151] mb-1">
                        Abonament netto
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={contractForm.monthlyFeeNetPln ?? 0}
                        onChange={(e) =>
                          setContractForm({
                            ...contractForm,
                            monthlyFeeNetPln: Number(e.target.value),
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#374151] mb-1">
                        Nadgodzina netto
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={contractForm.hourlyOvertimeRateNetPln ?? 0}
                        onChange={(e) =>
                          setContractForm({
                            ...contractForm,
                            hourlyOvertimeRateNetPln: Number(e.target.value),
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded-md bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#374151] mb-1">Cykl</label>
                      <select
                        value={contractForm.billingCycle || 'monthly'}
                        onChange={(e) =>
                          setContractForm({
                            ...contractForm,
                            billingCycle: e.target.value as 'monthly' | 'quarterly' | 'annual',
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded-md bg-white"
                      >
                        <option value="monthly">Miesięczny</option>
                        <option value="quarterly">Kwartalny</option>
                        <option value="annual">Roczny</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#374151] mb-1">Waluta</label>
                      <select
                        value={contractForm.currency || 'PLN'}
                        onChange={(e) =>
                          setContractForm({
                            ...contractForm,
                            currency: e.target.value as 'PLN' | 'EUR',
                          })
                        }
                        className="w-full px-2.5 py-1.5 border border-emerald-300 rounded-md bg-white"
                      >
                        <option value="PLN">PLN</option>
                        <option value="EUR">EUR</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#374151] mb-1">Uwagi</label>
                <textarea
                  rows={2}
                  value={contractForm.notes}
                  onChange={(e) => setContractForm({ ...contractForm, notes: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md focus:border-[#E22322] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsContractModalOpen(false)}
                  className="px-4 py-2 border border-[#E5E7EB] text-[#374151] rounded-md hover:bg-[#F3F4F6] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 bg-[#E22322] text-white rounded-md hover:bg-[#C91D1C] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingForm ? 'Zapisywanie...' : 'Zapisz umowę'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Warranty Create/Edit Modal */}
      {isWarrantyModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-[#1D1E20]">
                  {editingWarranty ? 'Edytuj gwarancję' : 'Nowa gwarancja'}
                </h2>
                <p className="text-[11px] text-[#6B7280]">
                  Gwarancja jest niezależna od umowy serwisowej (może dotyczyć obiektu, instalacji lub urządzenia).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsWarrantyModalOpen(false)}
                className="text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveWarranty} className="space-y-4 text-xs">
              {formError && (
                <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-red-800 font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Numer gwarancji *</label>
                  <input
                    type="text"
                    required
                    value={warrantyForm.warrantyNumber}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, warrantyNumber: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="np. GW/2026/01"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Typ gwarancji *</label>
                  <select
                    value={warrantyForm.warrantyType}
                    onChange={(e) => {
                      const nextType = e.target.value as WarrantyType;
                      setWarrantyForm({
                        ...warrantyForm,
                        warrantyType: nextType,
                        providerName:
                          nextType === 'add_workmanship'
                            ? warrantyForm.providerName === '' ||
                              warrantyForm.providerName === 'Hikvision'
                              ? 'ADD Bohema'
                              : warrantyForm.providerName
                            : warrantyForm.providerName === 'ADD Bohema'
                              ? ''
                              : warrantyForm.providerName,
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="add_workmanship">Wykonawcza ADD</option>
                    <option value="manufacturer">Producenta</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Gwarant *</label>
                  <input
                    type="text"
                    required
                    value={warrantyForm.providerName}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, providerName: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="ADD Bohema lub np. Hikvision"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Klient B2B *</label>
                  <select
                    required
                    value={warrantyForm.companyId}
                    onChange={(e) => {
                      const sel = companies.find((c) => c.id === e.target.value);
                      const firstSite = sel?.sites?.[0];
                      setWarrantyForm({
                        ...warrantyForm,
                        companyId: e.target.value,
                        clientName: sel?.companyName || '',
                        siteId: firstSite?.id || '',
                        siteName: firstSite?.name || '',
                        linkedContractId: '',
                        linkedOfferId: '',
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="">Wybierz firmę</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Obiekt klienta (opcjonalnie)
                  </label>
                  <select
                    value={warrantyForm.siteId || ''}
                    onChange={(e) => {
                      const site = selectedCompanyForWarranty?.sites?.find(
                        (s) => s.id === e.target.value
                      );
                      setWarrantyForm({
                        ...warrantyForm,
                        siteId: e.target.value,
                        siteName: site?.name || '',
                      });
                    }}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="">Cały klient / Nieprzypisano obiektu</option>
                    {(selectedCompanyForWarranty?.sites || []).map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Tytuł gwarancji *
                  </label>
                  <input
                    type="text"
                    required
                    value={warrantyForm.title}
                    onChange={(e) => setWarrantyForm({ ...warrantyForm, title: e.target.value })}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="np. Gwarancja wykonawcza na system SSWiN"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Zakres instalacji (opcjonalnie)
                  </label>
                  <input
                    type="text"
                    value={warrantyForm.installationScope || ''}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, installationScope: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="np. Instalacja CCTV Hala A"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Urządzenie (opcjonalnie)
                  </label>
                  <input
                    type="text"
                    value={warrantyForm.deviceName || ''}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, deviceName: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="np. Kamera Hikvision DS-2CD2143G2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Numer seryjny (SN)
                  </label>
                  <input
                    type="text"
                    value={warrantyForm.serialNumber || ''}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, serialNumber: e.target.value })
                    }
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                    placeholder="np. SN987654321"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label
                    className="block font-semibold text-[#374151] mb-1"
                    title="Data odbioru instalacji / uruchomienia (niezależna od daty akceptacji oferty)"
                  >
                    Data odbioru *
                  </label>
                  <input
                    type="date"
                    required
                    value={warrantyForm.handoverDate}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, handoverDate: e.target.value })
                    }
                    className="w-full px-2 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Ważna od *</label>
                  <input
                    type="date"
                    required
                    value={warrantyForm.validFrom}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, validFrom: e.target.value })
                    }
                    className="w-full px-2 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Ważna do *</label>
                  <input
                    type="date"
                    required
                    value={warrantyForm.validTo}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, validTo: e.target.value })
                    }
                    className="w-full px-2 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">Status</label>
                  <select
                    value={warrantyForm.status}
                    onChange={(e) =>
                      setWarrantyForm({
                        ...warrantyForm,
                        status: e.target.value as BaseWarrantyStatus,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="active">Aktywna</option>
                    <option value="voided">Unieważniona</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Wymagany przegląd (co ile m-cy)
                  </label>
                  <select
                    value={warrantyForm.requiredInspectionIntervalMonths ?? 0}
                    onChange={(e) =>
                      setWarrantyForm({
                        ...warrantyForm,
                        requiredInspectionIntervalMonths: Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value={0}>Brak wymogu przeglądu</option>
                    <option value={3}>Co 3 miesiące</option>
                    <option value={6}>Co 6 miesięcy</option>
                    <option value={12}>Co 12 miesięcy</option>
                    <option value={24}>Co 24 miesiące</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Umowa SLA (opcjonalnie)
                  </label>
                  <select
                    value={warrantyForm.linkedContractId || ''}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, linkedContractId: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="">Brak (gwarancja niezależna)</option>
                    {contracts
                      .filter(
                        (c) => !warrantyForm.companyId || c.companyId === warrantyForm.companyId
                      )
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.contractNumber} · {c.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Powiązana oferta (opcjonalnie)
                  </label>
                  <select
                    value={warrantyForm.linkedOfferId || ''}
                    onChange={(e) =>
                      setWarrantyForm({ ...warrantyForm, linkedOfferId: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 border border-[#E5E7EB] rounded-md bg-white"
                  >
                    <option value="">Brak</option>
                    {salesOffers
                      .filter(
                        (o) => !warrantyForm.companyId || o.companyId === warrantyForm.companyId
                      )
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.refNumber} · {o.systemName || o.clientName}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1">
                  Progi przypomnień przed wygaśnięciem
                </label>
                <div className="flex flex-wrap gap-3">
                  {REMINDER_THRESHOLD_PRESETS.map((day) => {
                    const active = normalizeReminderThresholds(
                      warrantyForm.reminderThresholdsDays
                    ).includes(day);
                    return (
                      <label key={day} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() =>
                            setWarrantyForm({
                              ...warrantyForm,
                              reminderThresholdsDays: toggleThreshold(
                                warrantyForm.reminderThresholdsDays,
                                day
                              ),
                            })
                          }
                        />
                        <span>{day} dni</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#374151] mb-1">
                  Warunki gwarancji
                </label>
                <textarea
                  rows={2}
                  value={warrantyForm.terms}
                  onChange={(e) => setWarrantyForm({ ...warrantyForm, terms: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsWarrantyModalOpen(false)}
                  className="px-4 py-2 border border-[#E5E7EB] text-[#374151] rounded-md hover:bg-[#F3F4F6] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 bg-[#E22322] text-white rounded-md hover:bg-[#C91D1C] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingForm ? 'Zapisywanie...' : 'Zapisz gwarancję'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Annex Modal */}
      {isAnnexModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3 mb-4">
              <h2 className="text-base font-bold text-[#1D1E20]">Dodaj aneks do umowy</h2>
              <button
                type="button"
                onClick={() => setIsAnnexModalOpen(false)}
                className="text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAnnex} className="space-y-3 text-xs">
              {formError && (
                <div className="p-2.5 rounded-md bg-red-50 border border-red-200 text-red-800 font-medium">
                  {formError}
                </div>
              )}
              {selectedContract && (
                <div className="p-2.5 rounded-md bg-[#F9FAFB] border border-[#E5E7EB] text-[11px] text-[#4B5563]">
                  Umowa <strong className="font-mono text-[#1D1E20]">{selectedContract.contractNumber}</strong>
                  {' · '}obecny okres:{' '}
                  <span className="font-mono text-[#1D1E20]">
                    {selectedContract.validFrom} → {selectedContract.validTo}
                  </span>
                </div>
              )}
              <div>
                <label className="block font-semibold text-[#374151] mb-1">Numer aneksu *</label>
                <input
                  type="text"
                  required
                  value={annexForm.annexNumber}
                  onChange={(e) => setAnnexForm({ ...annexForm, annexNumber: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  placeholder="np. 1/2027"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Data podpisania
                  </label>
                  <input
                    type="date"
                    required
                    value={annexForm.signedDate}
                    onChange={(e) => setAnnexForm({ ...annexForm, signedDate: e.target.value })}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Data wejścia w życie
                  </label>
                  <input
                    type="date"
                    required
                    value={annexForm.effectiveDate}
                    onChange={(e) => setAnnexForm({ ...annexForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#374151] mb-1">
                    Nowy termin (opcjonalnie)
                  </label>
                  <input
                    type="date"
                    value={annexForm.newValidTo}
                    onChange={(e) => setAnnexForm({ ...annexForm, newValidTo: e.target.value })}
                    className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#374151] mb-1">
                  Podsumowanie zmiany
                </label>
                <input
                  type="text"
                  value={annexForm.changeSummary}
                  onChange={(e) => setAnnexForm({ ...annexForm, changeSummary: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  placeholder="np. Przedłużenie o 12 m-cy i nowy obiekt"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#374151] mb-1">Opis zmian *</label>
                <textarea
                  rows={3}
                  required
                  value={annexForm.description}
                  onChange={(e) => setAnnexForm({ ...annexForm, description: e.target.value })}
                  className="w-full px-3 py-1.5 border border-[#E5E7EB] rounded-md"
                  placeholder="np. Przedłużenie obowiązywania umowy o kolejny rok i objęcie nowej hali magazynowej."
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setIsAnnexModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E5E7EB] text-[#374151] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-1.5 bg-[#E22322] text-white rounded-md font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingForm ? 'Zapisywanie...' : 'Zapisz aneks'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'contract'
            ? 'Usunąć umowę serwisową?'
            : 'Usunąć gwarancję?'
        }
        description={
          deleteTarget
            ? `Czy na pewno chcesz trwale usunąć "${deleteTarget.label}"? Operacja zostanie zapisana w dzienniku audytu.`
            : ''
        }
        confirmLabel="Usuń trwale"
        busy={deletingTarget}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
