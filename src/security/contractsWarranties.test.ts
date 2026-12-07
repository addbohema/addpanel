import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBackgroundDigestItems, DEFAULT_BACKGROUND_REMINDER_SETTINGS } from '../services/backgroundReminderService';
import type { CompanyRecord, RbacRoleMatrix, SupportLog } from '../types/admin';
import {
  calculateExpiryStatus,
  computeContractSupportHoursUsage,
  getPendingReminderMilestone,
  isValidCalendarIsoDate,
  normalizeReminderThresholds,
  validateContractAnnexInput,
  validateServiceContractInput,
  validateWarrantyInput,
  type ServiceContract,
  type Warranty,
} from '../types/contracts';
import {
  ALL_PERMISSION_KEYS,
  getEffectivePermissions,
  MODULE_CATALOG,
  MODULE_KEYS,
} from '../utils/rbac';

describe('ETAP 4A.2 — Umowy serwisowe, Gwarancje, RBAC i Izolacja finansowa', () => {
  it('computes dynamic expiry status cleanly across 90/60/30/7d thresholds and terminal states', () => {
    const ref = new Date(2026, 5, 1, 14, 30, 0); // 2026-06-01

    expect(calculateExpiryStatus('2026-06-01', 'active', ref)).toMatchObject({
      status: 'expiring_7d',
      daysRemaining: 0,
      isExpired: false,
      isUrgent: true,
      label: 'Wygasa dzisiaj',
    });

    expect(calculateExpiryStatus('2026-06-06', 'active', ref)).toMatchObject({
      status: 'expiring_7d',
      daysRemaining: 5,
      isExpired: false,
      isUrgent: true,
    });

    expect(calculateExpiryStatus('2026-06-20', 'active', ref)).toMatchObject({
      status: 'expiring_30d',
      daysRemaining: 19,
      isExpired: false,
      isUrgent: true,
    });

    expect(calculateExpiryStatus('2026-07-15', 'active', ref)).toMatchObject({
      status: 'expiring_60d',
      daysRemaining: 44,
      isExpired: false,
      isUrgent: false,
    });

    expect(calculateExpiryStatus('2026-08-20', 'active', ref)).toMatchObject({
      status: 'expiring_90d',
      daysRemaining: 80,
      isExpired: false,
      isUrgent: false,
    });

    expect(calculateExpiryStatus('2026-05-25', 'active', ref)).toMatchObject({
      status: 'expired',
      daysRemaining: -7,
      isExpired: true,
      isUrgent: true,
    });

    expect(calculateExpiryStatus('2026-05-01', 'suspended', ref)).toMatchObject({
      status: 'suspended',
      isExpired: false,
      label: 'Zawieszona',
    });

    expect(calculateExpiryStatus('2027-01-01', 'terminated', ref)).toMatchObject({
      status: 'terminated',
      isExpired: true,
      label: 'Rozwiązana',
    });

    expect(calculateExpiryStatus('2027-01-01', 'voided', ref)).toMatchObject({
      status: 'voided',
      isExpired: true,
      label: 'Unieważniona',
    });
  });

  it('prevents duplicate milestone reminders and re-arms automatically after validTo annex extension', () => {
    const ref = new Date(2026, 5, 1); // 2026-06-01
    const first = getPendingReminderMilestone({
      validTo: '2026-06-25',
      baseStatus: 'active',
      thresholdsDays: [90, 60, 30, 7],
      notifiedMilestones: [],
      referenceDate: ref,
    });
    expect(first).toMatchObject({
      thresholdDays: 30,
      milestoneKey: '2026-06-25:30d',
      daysRemaining: 24,
    });

    // Once 2026-06-25:30d was sent, repeating check does NOT duplicate notification
    const duplicate = getPendingReminderMilestone({
      validTo: '2026-06-25',
      baseStatus: 'active',
      thresholdsDays: [90, 60, 30, 7],
      notifiedMilestones: ['2026-06-25:30d'],
      referenceDate: ref,
    });
    expect(duplicate).toBeNull();

    // Passing into <=7d threshold triggers new milestone for 7d
    const tighterRef = new Date(2026, 5, 20);
    const sevenDay = getPendingReminderMilestone({
      validTo: '2026-06-25',
      baseStatus: 'active',
      thresholdsDays: [90, 60, 30, 7],
      notifiedMilestones: ['2026-06-25:30d'],
      referenceDate: tighterRef,
    });
    expect(sevenDay).toMatchObject({
      thresholdDays: 7,
      milestoneKey: '2026-06-25:7d',
      daysRemaining: 5,
    });

    // Extending validTo via annex to 2026-08-15 generates fresh milestone key even though old history stays intact
    const renewed = getPendingReminderMilestone({
      validTo: '2026-08-15',
      baseStatus: 'active',
      thresholdsDays: [90, 60, 30, 7],
      notifiedMilestones: ['2026-06-25:30d', '2026-06-25:7d'],
      referenceDate: tighterRef,
    });
    expect(renewed).toMatchObject({
      thresholdDays: 60,
      milestoneKey: '2026-08-15:60d',
    });

    expect(normalizeReminderThresholds([7, 90, 7, 30, 60, 999, -5])).toEqual([90, 60, 30, 7]);
  });

  it('enforces default-deny RBAC for unauthorized roles while allowing service operational-only without finance', () => {
    const salesPerms = getEffectivePermissions({ role: 'sales' });
    expect(salesPerms.canAccessContracts).toBe(false);
    expect(salesPerms.modules.contracts).toMatchObject({
      view: false,
      create: false,
      edit: false,
      delete: false,
      export: false,
      level: 'none',
    });
    expect(salesPerms.canViewContractsFinance).toBe(false);

    const supportPerms = getEffectivePermissions({ role: 'support' });
    expect(supportPerms.canAccessContracts).toBe(false);
    expect(supportPerms.canViewContractsFinance).toBe(false);

    const servicePerms = getEffectivePermissions({ role: 'service' });
    expect(servicePerms.canAccessContracts).toBe(true);
    expect(servicePerms.modules.contracts.view).toBe(true);
    expect(servicePerms.modules.contracts.create).toBe(true);
    expect(servicePerms.modules.contracts.edit).toBe(true);
    expect(servicePerms.modules.contracts.delete).toBe(true);
    // Operational access MUST NOT grant financial access
    expect(servicePerms.canViewContractsFinance).toBe(false);

    // Deny-first overrides role grant in dynamic roleMatrix
    const dynamicMatrix: RbacRoleMatrix = {
      initialized: true,
      revision: 3,
      maxRolesPerUser: 5,
      activeRoleIds: ['admin', 'service', 'custom_auditor'],
      systemAdminRoleIds: ['admin'],
      roleNames: {
        admin: 'Administrator',
        service: 'Serwisant',
        custom_auditor: 'Audytor Umów',
      },
      permRoles: {
        'contracts.view': ['admin', 'service', 'custom_auditor'],
        'contracts.edit': ['admin', 'service'],
        'finance.contracts_services': ['admin'],
      },
    };
    const deniedService = getEffectivePermissions({
      role: 'service',
      roles: ['service'],
      denies: ['contracts.view', 'finance.contracts_services'],
      roleMatrix: dynamicMatrix,
    });
    expect(deniedService.canAccessContracts).toBe(false);
    expect(deniedService.canViewContractsFinance).toBe(false);

    const grantedFinanceService = getEffectivePermissions({
      role: 'service',
      roles: ['service'],
      grants: ['finance.contracts_services'],
      roleMatrix: dynamicMatrix,
    });
    expect(grantedFinanceService.canAccessContracts).toBe(true);
    expect(grantedFinanceService.canViewContractsFinance).toBe(true);
  });

  it('builds contract & independent warranty reminder digest items without leaking amounts and respects permissions', () => {
    const ref = new Date(2026, 5, 1);
    const sampleContracts: ServiceContract[] = [
      {
        id: 'cnt_1',
        ownerId: 'u1',
        contractNumber: 'SLA/2026/10',
        title: 'Obsługa CCTV Magazyn Północ + Biurowiec',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        siteIds: ['site_1', 'site_2'],
        siteNames: ['Magazyn Północ', 'Biurowiec'],
        systemScope: ['CCTV', 'KD'],
        validFrom: '2025-06-20',
        validTo: '2026-06-20',
        autoRenew: true,
        slaResponseHours: 4,
        slaResolutionHours: 12,
        includedSupportHoursMonth: 8,
        notes: '',
        annexes: [],
        linkedOfferId: 'off_1',
        reminderThresholdsDays: [90, 60, 30, 7],
        notifiedMilestones: [],
        status: 'active',
        createdAt: null,
        updatedAt: null,
      },
    ];
    const sampleWarranties: Warranty[] = [
      {
        id: 'war_1',
        ownerId: 'u1',
        warrantyNumber: 'GW/2026/05',
        title: 'Gwarancja wykonawcza ADD — SSWiN',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        siteId: 'site_1',
        siteName: 'Magazyn Północ',
        installationScope: 'Instalacja SSWiN Parter',
        deviceName: 'Centrala Satel Integra 128',
        serialNumber: 'SN-88991',
        warrantyType: 'add_workmanship',
        providerName: 'ADD Bohema',
        handoverDate: '2024-06-05',
        validFrom: '2024-06-05',
        validTo: '2026-06-05',
        terms: 'Wymagany przegląd co 6 m-cy.',
        requiredInspectionIntervalMonths: 6,
        notifiedMilestones: [],
        status: 'active',
        createdAt: null,
        updatedAt: null,
      },
    ];

    const authorizedItems = buildBackgroundDigestItems({
      settings: { ...DEFAULT_BACKGROUND_REMINDER_SETTINGS, includeContracts: true },
      vehicles: [],
      hikvisionOrders: [],
      recurringInvoices: [],
      serviceInspections: [],
      supportLogs: [],
      serviceContracts: sampleContracts,
      warranties: sampleWarranties,
      canAccessContracts: true,
      referenceDate: ref,
    });

    expect(authorizedItems).toHaveLength(2);
    expect(authorizedItems[0]).toMatchObject({
      moduleKey: 'contracts',
      dedupeKey: 'contract:cnt_1:2026-06-20:30d',
      dueDate: '2026-06-20',
    });
    expect(authorizedItems[1]).toMatchObject({
      moduleKey: 'contracts',
      dedupeKey: 'warranty:war_1:2026-06-05:7d',
      dueDate: '2026-06-05',
    });
    // Zero amounts anywhere in operational digest
    expect(JSON.stringify(authorizedItems)).not.toMatch(/PLN|EUR|zł/i);

    // Denied user receives ZERO contract/warranty items
    const deniedItems = buildBackgroundDigestItems({
      settings: { ...DEFAULT_BACKGROUND_REMINDER_SETTINGS, includeContracts: true },
      vehicles: [],
      hikvisionOrders: [],
      recurringInvoices: [],
      serviceInspections: [],
      supportLogs: [],
      serviceContracts: sampleContracts,
      warranties: sampleWarranties,
      canAccessContracts: false,
      referenceDate: ref,
    });
    expect(deniedItems).toEqual([]);
  });

  it('verifies firestore.rules enforces strict contracts RBAC & privateFinancials isolation', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // Operational contracts & warranties deny unauthorized/support/sales roles
    expect(rules).toContain("function canViewContracts() { return checkModView('contracts', ['admin', 'member', 'service', 'ops']); }");
    // Financial amounts strictly isolated under privateFinancials/contracts requiring finance.contracts_services ONLY
    expect(rules).toContain('function canViewStrictContractsFinance(');
    expect(rules).toMatch(/match \/serviceContracts\/\{contractId\}[\s\S]*match \/privateFinancials\/\{docId\}[\s\S]*canViewStrictContractsFinance\(/);
    // Operational serviceContracts whitelist strictly excludes all financial fields
    const serviceContractFnMatch = rules.match(/function isValidServiceContract\(data\) \{[\s\S]*?\n    \}/);
    expect(serviceContractFnMatch).toBeTruthy();
    for (const forbiddenFinField of ['monthlyFeeNetPln', 'hourlyOvertimeRateNetPln', 'billingCycle', 'currency']) {
      expect(serviceContractFnMatch![0]).not.toContain(`'${forbiddenFinField}'`);
    }
    expect(serviceContractFnMatch![0]).toContain('data.validTo >= data.validFrom');
    expect(serviceContractFnMatch![0]).toContain('data.slaResolutionHours >= data.slaResponseHours');

    const warrantyFnMatch = rules.match(/function isValidWarranty\(data\) \{[\s\S]*?\n    \}/);
    expect(warrantyFnMatch).toBeTruthy();
    expect(warrantyFnMatch![0]).toContain('data.validTo >= data.validFrom');
  });

  it('computes used and remaining monthly support hours directly from supportLogs without duplication', () => {
    const logs: SupportLog[] = [
      {
        id: 'log_1',
        ownerId: 'u1',
        date: '2026-06-05',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        employeeName: 'Jan',
        category: 'config',
        ticketRef: 'T-1',
        description: 'Konfiguracja NVR',
        hours: 2.5,
        status: 'completed',
        billingMode: 'contract',
      },
      {
        id: 'log_2',
        ownerId: 'u1',
        date: '2026-06-12',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        employeeName: 'Jan',
        category: 'remote',
        ticketRef: 'T-2',
        description: 'Planowane zdalne wsparcie',
        hours: 1,
        status: 'planned',
        billingMode: 'contract',
      },
      {
        id: 'log_paid',
        ownerId: 'u1',
        date: '2026-06-15',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        employeeName: 'Jan',
        category: 'onsite',
        ticketRef: 'T-3',
        description: 'Dodatkowe zlecenie płatne (nie obciąża limitu)',
        hours: 5,
        status: 'completed',
        billingMode: 'billable',
      },
      {
        id: 'log_prev_month',
        ownerId: 'u1',
        date: '2026-05-20',
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        employeeName: 'Jan',
        category: 'remote',
        ticketRef: 'T-4',
        description: 'Poprzedni miesiąc',
        hours: 4,
        status: 'completed',
        billingMode: 'contract',
      },
    ];

    const usageOk = computeContractSupportHoursUsage({
      contract: {
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        includedSupportHoursMonth: 5,
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        status: 'active',
      },
      supportLogs: logs,
      monthKey: '2026-06',
    });
    expect(usageOk).toMatchObject({
      monthKey: '2026-06',
      includedHours: 5,
      usedHours: 3.5,
      completedUsedHours: 2.5,
      plannedUsedHours: 1,
      remainingHours: 1.5,
      overtimeHours: 0,
      usagePercent: 70,
    });
    expect(usageOk.matchingLogs.map((l) => l.id)).toEqual(['log_2', 'log_1']);

    const usageOver = computeContractSupportHoursUsage({
      contract: {
        companyId: 'cmp_1',
        clientName: 'Logistyka Sp. z o.o.',
        includedSupportHoursMonth: 2,
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        status: 'active',
      },
      supportLogs: logs,
      monthKey: '2026-06',
    });
    expect(usageOver.remainingHours).toBe(0);
    expect(usageOver.overtimeHours).toBe(1.5);
  });

  it('validates calendar dates, client-site consistency, SLA order, annex extensions, and contracts.* RBAC visibility', () => {
    expect(isValidCalendarIsoDate('2026-02-28')).toBe(true);
    expect(isValidCalendarIsoDate('2026-02-30')).toBe(false);

    const companies: CompanyRecord[] = [
      {
        id: 'cmp_a',
        ownerId: 'u1',
        companyName: 'Firma A',
        nip: '1111111111',
        companyAddress: 'ul. A 1',
        functionalEmail: 'biuro@firmaa.pl',
        contractType: 'SLA',
        slaNotes: '',
        active: true,
        sites: [{ id: 'site_a1', name: 'Obiekt A1', address: 'ul. A 1', systemScope: 'CCTV', notes: '' }],
      },
      {
        id: 'cmp_b',
        ownerId: 'u1',
        companyName: 'Firma B',
        nip: '2222222222',
        companyAddress: 'ul. B 2',
        functionalEmail: 'biuro@firmab.pl',
        contractType: 'SLA',
        slaNotes: '',
        active: true,
        sites: [{ id: 'site_b1', name: 'Obiekt B1', address: 'ul. B 2', systemScope: 'SSWiN', notes: '' }],
      },
    ];

    expect(
      validateServiceContractInput({
        contractNumber: 'SLA/1',
        title: 'Test',
        companyId: 'cmp_a',
        siteIds: ['site_b1'],
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        slaResponseHours: 8,
        slaResolutionHours: 24,
        companies,
      })
    ).toContain('nie należy do wskazanego klienta B2B');

    expect(
      validateServiceContractInput({
        contractNumber: 'SLA/1',
        title: 'Test',
        companyId: 'cmp_a',
        siteIds: ['site_a1'],
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        slaResponseHours: 12,
        slaResolutionHours: 4,
        companies,
      })
    ).toContain('nie może być krótszy niż czas reakcji');

    // Independent warranty without linkedContractId succeeds
    expect(
      validateWarrantyInput({
        warrantyNumber: 'GW/1',
        title: 'Gwarancja niezależna',
        companyId: 'cmp_a',
        providerName: 'ADD Bohema',
        siteId: 'site_a1',
        handoverDate: '2026-03-01',
        validFrom: '2026-03-01',
        validTo: '2028-03-01',
        companies,
      })
    ).toBeNull();

    expect(
      validateWarrantyInput({
        warrantyNumber: 'GW/2',
        title: 'Błędny obiekt',
        companyId: 'cmp_a',
        providerName: 'ADD Bohema',
        siteId: 'site_b1',
        handoverDate: '2026-03-01',
        validFrom: '2026-03-01',
        validTo: '2028-03-01',
        companies,
      })
    ).toContain('nie należy do wskazanego klienta B2B');

    expect(
      validateContractAnnexInput({
        annexNumber: '1/2026',
        signedDate: '2026-11-01',
        effectiveDate: '2026-12-01',
        newValidTo: '2026-12-31',
        description: 'Próba skrócenia',
        existingContract: { validFrom: '2026-01-01', validTo: '2026-12-31', status: 'active' },
      })
    ).toContain('musi być późniejszy');

    expect(
      validateContractAnnexInput({
        annexNumber: '2/2026',
        signedDate: '2026-11-01',
        effectiveDate: '2026-12-01',
        newValidTo: '2027-12-31',
        description: 'Próba na rozwiązanej',
        existingContract: { validFrom: '2026-01-01', validTo: '2026-12-31', status: 'terminated' },
      })
    ).toContain('rozwiązanej umowy');

    // RBAC catalog & UI checks for contracts.* (10 modules incl. unbilledServices)
    expect(MODULE_KEYS).toContain('contracts');
    expect(MODULE_KEYS).toHaveLength(10);
    expect(MODULE_CATALOG.some((m) => m.key === 'contracts')).toBe(true);
    for (const perm of ['contracts.view', 'contracts.create', 'contracts.edit', 'contracts.delete', 'contracts.export']) {
      expect(ALL_PERMISSION_KEYS).toContain(perm);
    }
    const rolesUi = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/RolesPermissionsPanel.tsx'),
      'utf8'
    );
    expect(rolesUi).not.toContain('/8');
  });
});
