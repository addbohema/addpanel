// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  getEffectivePermissions,
  type EffectivePermissions,
} from '../utils/rbac';
import {
  resolveMemberAccessFromFirestoreDocs,
  sanitizeParsedOfferByPermissions,
  type FirestoreRestDocument,
} from '../server/rbacServerResolver';
import { isolateFinancialFields } from './financialMigrationTool';
import { buildOfferCsvExport } from '../utils/offerUtils';
import { exportFleetToCsv } from '../utils/fleetUtils';
import {
  collectAllAdminUrgentTasks,
  exportRecurringInvoicesCsv,
  exportServiceInspectionsCsv,
} from '../utils/adminUtils';
import { buildBackgroundDigestItems } from '../services/backgroundReminderService';
import { AdminHomeView } from '../components/AdminHomeView';
import { CompaniesDirectoryView } from '../components/CompaniesDirectoryView';
import { CompanyDetail360Drawer } from '../components/CompanyDetail360Drawer';
import { DashboardView } from '../components/DashboardView';
import { FleetTableView } from '../components/FleetTableView';
import { GlobalSearchModal } from '../components/GlobalSearchModal';
import { RecurringInvoicesView } from '../components/RecurringInvoicesView';
import { SalesOfferPrintDocument } from '../components/SalesOfferPrintDocument';
import { SalesOffersView } from '../components/SalesOffersView';
import { ServiceInspectionsView } from '../components/ServiceInspectionsView';
import { SettingsView } from '../components/SettingsView';
import { VehicleDetailDrawer } from '../components/VehicleDetailDrawer';
import type {
  AuditLogEntry,
  CompanyRecord,
  OfferCatalogItem,
  RbacRoleMatrix,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
} from '../types/admin';
import type { ServiceContract } from '../types/contracts';
import type { Vehicle } from '../types/fleet';

// Mock Firebase modules for UI components that subscribe to logs/audit on mount
vi.mock('../firebase', () => ({
  db: {},
  auth: {},
  handleFirestoreError: vi.fn(),
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
  onSnapshot: vi.fn((_target: unknown, onNext: (snap: { docs: Array<{ id: string; data: () => unknown }> }) => void) => {
    onNext({
      docs: [
        {
          id: 'log-fictional-1',
          data: () => ({
            vehicleId: 'veh-fictional-1',
            category: 'repair',
            date: '2026-05-12',
            mileage: 41000,
            costPln: 99999,
            provider: 'ASO Fikcyjny Serwis',
            description: 'Wymiana tarcz i klocków testowych',
          }),
        },
      ],
    });
    return () => {};
  }),
}));

vi.mock('../services/auditService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/auditService')>();
  return {
    ...actual,
    recordAuditEvent: vi.fn(),
  };
});

// ============================================================================
// Fikcyjne dane testowe z unikalnymi, rozpoznawalnymi kwotami dla 5 obszarów
// ============================================================================

const FICTIONAL_AMOUNTS = {
  // Obszar 1: Ceny sprzedaży i wartości ofert
  offerUnitPrice: 11111,
  offerEquipmentTotal: 22222,
  offerMaterials: 3333,
  offerCabling: 4444,
  offerTotalNet: 37069, // 22222 + 3333 + 4444 + 1212 + 1313 + 1414 + 1515 + 1616
  catalogUnitPrice: 14999,
  // Obszar 2: Marże i koszty zakupu
  offerPurchaseUnit: 7777,
  offerPurchaseTotal: 15554,
  offerEquipmentProfit: 6668,
  // Obszar 3: Finanse umów i usług
  invoiceNetPln: 33333,
  invoiceAnnualNetPln: 399996, // 33333 * 12
  inspectionPricePln: 44444,
  contractMonthlyFeePln: 55555,
  contractOvertimeRatePln: 666,
  // Obszar 4: Koszty floty
  vehicleInsuranceCostPln: 88888,
  vehicleServiceLogCostPln: 99999,
  // Obszar 5: KPI (MRR = 33 333, przy 10h wsparcia = 3 333,30/h)
  kpiRealHourlyPrefix: '3 333',
} as const;

const FICTIONAL_COMPANY: CompanyRecord = {
  id: 'cmp-fictional-1',
  ownerId: 'uid-seed',
  companyName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
  nip: '9990001122',
  companyAddress: 'ul. Testowa 1, 00-001 Miasto',
  functionalEmail: 'serwis@fikcyjna.example',
  contractType: 'Umowa serwisowa SLA',
  slaNotes: 'Zakres techniczny bez danych finansowych.',
  sites: [
    {
      id: 'site-fict-1',
      name: 'Obiekt Północny Testowy',
      address: 'ul. Testowa 1',
      systemScope: 'CCTV + SSWiN',
      notes: '',
    },
  ],
  active: true,
};

const FICTIONAL_OFFER: SalesOffer = {
  id: 'offer-fictional-1',
  ownerId: 'uid-seed',
  companyId: 'cmp-fictional-1',
  refNumber: 'OF-TEST-2026-01',
  revisionNumber: 1,
  revisionDescription: 'Rewizja operacyjna',
  documentDate: '2026-06-01',
  validDays: 14,
  status: 'sent',
  clientName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
  clientDetails: 'ul. Testowa 1',
  clientEmail: 'oferty@fikcyjna.example',
  siteName: 'Obiekt Północny Testowy',
  installationType: 'Telewizja dozorowa CCTV',
  systemName: 'Hikvision IP',
  manufacturerCountry: 'Chiny',
  preparedBy: 'Jan Testowy',
  installationMaterialsNet: FICTIONAL_AMOUNTS.offerMaterials,
  cablingWorkNet: FICTIONAL_AMOUNTS.offerCabling,
  mountingWorkNet: 1212,
  commissioningWorkNet: 1313,
  trainingNet: 1414,
  designDocsNet: 1515,
  asBuiltDocsNet: 1616,
  equipmentTotalNet: FICTIONAL_AMOUNTS.offerEquipmentTotal,
  totalNet: FICTIONAL_AMOUNTS.offerTotalNet,
  equipmentItems: [
    {
      id: 'eq-fict-1',
      category: 'Kamery IP',
      symbol: 'CAM-TEST-4MP',
      description: 'Kamera kopułowa testowa 4MP bez ujawniania kwot',
      quantity: 2,
      unitPriceNet: FICTIONAL_AMOUNTS.offerUnitPrice,
      purchasePriceNet: FICTIONAL_AMOUNTS.offerPurchaseUnit,
    },
  ],
  commercialTerms: 'Termin realizacji: 14 dni roboczych.',
  internalNotes: 'Notatka techniczna montażowa',
};

const FICTIONAL_CATALOG: OfferCatalogItem[] = [
  {
    id: 'cat-fictional-1',
    ownerId: 'uid-seed',
    category: 'Kamery IP',
    symbol: 'CAT-TEST-99',
    description: 'Rejestrator testowy 16CH NVR',
    unitPriceNet: FICTIONAL_AMOUNTS.catalogUnitPrice,
    manufacturer: 'Hikvision',
  },
];

const FICTIONAL_INVOICE: RecurringInvoice = {
  id: 'inv-fictional-1',
  ownerId: 'uid-seed',
  companyId: 'cmp-fictional-1',
  clientName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
  title: 'Abonament Monitoringu SLA Test',
  contractNumber: 'UM-TEST-2026',
  invoiceCategory: 'service',
  billingCycle: 'monthly',
  netAmountPln: FICTIONAL_AMOUNTS.invoiceNetPln,
  monthlySupportHoursLimit: 20,
  lastIssuedDate: '2026-05-01',
  nextDueDate: '2020-01-01', // Celowo przeterminowana do testów kolejki pilnych zadań
  reminderDaysBefore: 14,
  lastInvoiceNumber: 'FV/TEST/05/2026',
  status: 'active',
  notes: 'Harmonogram operacyjny bez kwot',
};

const FICTIONAL_INSPECTION: ServiceInspection = {
  id: 'insp-fictional-1',
  ownerId: 'uid-seed',
  companyId: 'cmp-fictional-1',
  clientName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
  siteAddress: 'ul. Testowa 1',
  systemScope: 'Przegląd SSWiN i CCTV Test',
  billingType: 'paid',
  contractNumber: '',
  priceNetPln: FICTIONAL_AMOUNTS.inspectionPricePln,
  intervalMonths: 6,
  lastCompletedDate: '2025-12-01',
  nextDueDate: '2020-02-01', // Celowo przeterminowany do testów kolejki pilnych zadań
  assignedTechnician: 'Technik Testowy',
  reminderDaysBefore: 14,
  status: 'active',
  notes: 'Wymagana drabina 4m',
};

const FICTIONAL_CONTRACT: ServiceContract = {
  id: 'cnt-fictional-1',
  ownerId: 'uid-seed',
  contractNumber: 'SLA/TEST/2026/01',
  title: 'Kontrakt Serwisowy Północ Test',
  companyId: 'cmp-fictional-1',
  clientName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
  siteIds: ['site-fict-1'],
  siteNames: ['Obiekt Północny Testowy'],
  systemScope: ['CCTV', 'SSWiN'],
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  autoRenew: true,
  slaResponseHours: 4,
  slaResolutionHours: 12,
  includedSupportHoursMonth: 20,
  notes: 'Dokument operacyjny bez kwot.',
  annexes: [],
  status: 'active',
  createdAt: { seconds: 0, nanoseconds: 0, toDate: () => new Date(), toMillis: () => 0 } as unknown as ServiceContract['createdAt'],
  updatedAt: { seconds: 0, nanoseconds: 0, toDate: () => new Date(), toMillis: () => 0 } as unknown as ServiceContract['updatedAt'],
};

const currentMonthPrefix = new Date().toISOString().slice(0, 7);
const FICTIONAL_SUPPORT_LOGS: SupportLog[] = [
  {
    id: 'sup-fict-1',
    ownerId: 'uid-seed',
    companyId: 'cmp-fictional-1',
    clientName: 'Fikcyjna Spółka Testowa Sp. z o.o.',
    date: `${currentMonthPrefix}-05`,
    hours: 10,
    category: 'remote',
    billingMode: 'contract',
    employeeName: 'Inżynier Testowy',
    description: 'Konfiguracja kamer testowych',
    ticketRef: 'SUP-901',
    status: 'completed',
  },
];

const FICTIONAL_VEHICLE: Vehicle = {
  id: 'veh-fictional-1',
  ownerId: 'uid-seed',
  plateNumber: 'WA 99881',
  make: 'Skoda',
  model: 'Octavia Test',
  year: 2024,
  vin: 'TMBTEST000001234',
  fuelType: 'diesel',
  driverName: 'Kierowca Testowy',
  driverEmail: 'kierowca@fikcyjna.example',
  department: 'Serwis',
  currentMileage: 42000,
  oilLastDate: '2026-01-10',
  oilNextDate: '2027-01-10',
  oilLastMileage: 35000,
  oilIntervalKm: 15000,
  oilNextMileage: 50000,
  inspectionLastDate: '2026-02-01',
  inspectionNextDate: '2027-02-01',
  inspectionStation: 'OSKP Testowa',
  insuranceProvider: 'TU Testowe',
  insurancePolicyNumber: 'POL-TEST-2026',
  insuranceScope: 'OC+AC+NNW',
  insuranceStartDate: '2019-03-01',
  insuranceNextDate: '2020-03-01', // Celowo przeterminowana do testów kolejki pilnych terminów
  insuranceCostPln: FICTIONAL_AMOUNTS.vehicleInsuranceCostPln,
  emailReminderEnabled: true,
  pushReminderEnabled: true,
  reminderDaysBefore: 14,
  oilReminderKmBefore: 1000,
  additionalNotifyEmail: '',
  status: 'active',
  notes: 'Karta pojazdu testowa',
};

const FICTIONAL_AUDIT_LOGS: AuditLogEntry[] = [
  {
    id: 'aud-offer-1',
    actorUid: 'uid-sales',
    actorEmail: 'handlowiec@add.pl',
    actorName: 'Handlowiec Test',
    module: 'offers',
    action: 'create',
    entityId: 'offer-fictional-1',
    entityLabel: 'OF-TEST-2026-01 — Fikcyjna Spółka Testowa Sp. z o.o.',
    summary: 'Utworzono ofertę OF-TEST-2026-01 dla Fikcyjna Spółka Testowa Sp. z o.o. (37 069 zł netto).',
  },
  {
    id: 'aud-cat-1',
    actorUid: 'uid-sales',
    actorEmail: 'handlowiec@add.pl',
    actorName: 'Handlowiec Test',
    module: 'catalog',
    action: 'create',
    entityId: 'cat-fictional-1',
    entityLabel: 'CAT-TEST-99',
    summary: 'Dodano urządzenie CAT-TEST-99 (Kamery IP) w cenie 14 999 zł netto.',
  },
];

function normalizeText(raw: string | null | undefined): string {
  return (raw || '').replace(/\u00A0/g, ' ');
}

describe('Etap 1 izolacji danych finansowych — macierz RBAC i regresja 5 obszarów', () => {
  let lastBlobText = '';
  const origBlob = globalThis.Blob;

  beforeEach(() => {
    lastBlobText = '';
    globalThis.Blob = class SpyBlob extends origBlob {
      constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
        super(parts, options);
        lastBlobText = parts.map((p) => String(p)).join('');
      }
    } as typeof Blob;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-url');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
    }
  });

  afterEach(() => {
    cleanup();
    globalThis.Blob = origBlob;
    vi.restoreAllMocks();
  });

  // ==========================================================================
  // CZĘŚĆ A: Macierz uprawnień RBAC (wszystkie warianty kombinacji i odmów)
  // ==========================================================================

  describe('Macierz uprawnień RBAC (klient + serwer)', () => {
    it('1. Dostęp operacyjny bez żadnych uprawnień finansowych: akcje operacyjne działają, wszystkie 5 flag finance.* = false', () => {
      const perms = getEffectivePermissions({
        role: 'service',
        grants: ['sales.view', 'sales.create', 'fleet.view', 'fleet.edit', 'invoices.view', 'companies.view'],
      });

      expect(perms.canAccessSales).toBe(true);
      expect(perms.modules.sales.create).toBe(true);
      expect(perms.canAccessFleet).toBe(true);
      expect(perms.modules.fleet.edit).toBe(true);
      expect(perms.canAccessInvoices).toBe(true);
      expect(perms.canAccessInspections).toBe(true);
      expect(perms.canAccessContracts).toBe(true);
      expect(perms.canAccessCompanies).toBe(true);

      expect(perms.canViewOffersPricing).toBe(false);
      expect(perms.canViewOffersMargins).toBe(false);
      expect(perms.canViewContractsFinance).toBe(false);
      expect(perms.canViewFleetCosts).toBe(false);
      expect(perms.canViewCompanyKpis).toBe(false);
    });

    it('2. Dostęp operacyjny + pojedyncze uprawnienie finansowe: rozdzielenie offers_pricing vs offers_margins, contracts_services, fleet_costs, company_kpis', () => {
      const onlyPricing = getEffectivePermissions({
        role: 'support',
        grants: ['sales.view', 'finance.offers_pricing'],
      });
      expect(onlyPricing.canViewOffersPricing).toBe(true);
      expect(onlyPricing.canViewOffersMargins).toBe(false);
      expect(onlyPricing.canViewContractsFinance).toBe(false);
      expect(onlyPricing.canViewFleetCosts).toBe(false);
      expect(onlyPricing.canViewCompanyKpis).toBe(false);

      const onlyMargins = getEffectivePermissions({
        role: 'support',
        grants: ['sales.view', 'finance.offers_margins'],
      });
      expect(onlyMargins.canViewOffersMargins).toBe(true);
      expect(onlyMargins.canViewOffersPricing).toBe(false);

      const onlyFleetCosts = getEffectivePermissions({
        role: 'support',
        grants: ['fleet.view', 'finance.fleet_costs'],
      });
      expect(onlyFleetCosts.canViewFleetCosts).toBe(true);
      expect(onlyFleetCosts.canViewContractsFinance).toBe(false);
      expect(onlyFleetCosts.canViewCompanyKpis).toBe(false);

      const onlyKpis = getEffectivePermissions({
        role: 'support',
        grants: ['companies.view', 'finance.company_kpis'],
      });
      expect(onlyKpis.canViewCompanyKpis).toBe(true);
      expect(onlyKpis.canViewContractsFinance).toBe(false);
      expect(onlyKpis.canViewOffersPricing).toBe(false);
    });

    it('3. Samo uprawnienie finansowe bez dostępu .view do modułu zostaje zablokowane dla modułów sprzedaż/flota oraz w trybie bez żadnego modułu', () => {
      const noModuleAtAll = getEffectivePermissions({
        role: 'support',
        denies: ['support.view'],
        grants: [
          'finance.offers_pricing',
          'finance.offers_margins',
          'finance.contracts_services',
          'finance.fleet_costs',
          'finance.company_kpis',
        ],
      });
      expect(noModuleAtAll.canViewOffersPricing).toBe(false);
      expect(noModuleAtAll.canViewOffersMargins).toBe(false);
      expect(noModuleAtAll.canViewFleetCosts).toBe(false);
      expect(noModuleAtAll.canViewContractsFinance).toBe(false);
      expect(noModuleAtAll.canViewCompanyKpis).toBe(false);

      // Mając tylko support.view, offers_pricing i fleet_costs są zablokowane, bo wymagają sales.view / fleet.view;
      // natomiast contracts_services i company_kpis zależą od requiresAnyFinancialModule (bez sales/fleet też false przy samym support.view)
      const supportOnlyWithFinance = getEffectivePermissions({
        role: 'support',
        grants: [
          'finance.offers_pricing',
          'finance.offers_margins',
          'finance.contracts_services',
          'finance.fleet_costs',
          'finance.company_kpis',
        ],
      });
      expect(supportOnlyWithFinance.canViewOffersPricing).toBe(false);
      expect(supportOnlyWithFinance.canViewOffersMargins).toBe(false);
      expect(supportOnlyWithFinance.canViewFleetCosts).toBe(false);
      expect(supportOnlyWithFinance.canViewContractsFinance).toBe(false);
      expect(supportOnlyWithFinance.canViewCompanyKpis).toBe(false);

      // Uwaga na lukę logiczną requiresAnyFinancialModule: samo fleet.view odblokowuje finance.contracts_services bez invoices.view/contracts.view!
      const fleetPlusContractsFin = getEffectivePermissions({
        role: 'support',
        grants: ['fleet.view', 'finance.contracts_services'],
      });
      expect(fleetPlusContractsFin.canAccessInvoices).toBe(false);
      expect(fleetPlusContractsFin.canAccessContracts).toBe(false);
      expect(fleetPlusContractsFin.canViewContractsFinance).toBe(true);
    });

    it('4. Połączenie dwóch ról daje unię uprawnień, a indywidualne deny bezwzględnie wygrywa z rolą i grantem (klient + resolver serwera)', () => {
      const roleMatrix: RbacRoleMatrix = {
        initialized: true,
        revision: 3,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'sales_ops', 'fleet_ops'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Admin',
          sales_ops: 'Handel operacyjny',
          fleet_ops: 'Flota operacyjna',
        },
        permRoles: {
          'sales.view': ['admin', 'sales_ops'],
          'sales.create': ['admin', 'sales_ops'],
          'finance.offers_pricing': ['admin', 'sales_ops'],
          'fleet.view': ['admin', 'fleet_ops'],
          'fleet.edit': ['admin', 'fleet_ops'],
          'finance.fleet_costs': ['admin', 'fleet_ops'],
        },
      };

      const matrixDoc: FirestoreRestDocument = {
        fields: {
          initialized: { booleanValue: true },
          revision: { integerValue: '3' },
          maxRolesPerUser: { integerValue: '5' },
          activeRoleIds: { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'sales_ops' }, { stringValue: 'fleet_ops' }] } },
          systemAdminRoleIds: { arrayValue: { values: [{ stringValue: 'admin' }] } },
          permRoles: {
            mapValue: {
              fields: {
                'sales.view': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'sales_ops' }] } },
                'sales.create': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'sales_ops' }] } },
                'finance.offers_pricing': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'sales_ops' }] } },
                'fleet.view': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'fleet_ops' }] } },
                'fleet.edit': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'fleet_ops' }] } },
                'finance.fleet_costs': { arrayValue: { values: [{ stringValue: 'admin' }, { stringValue: 'fleet_ops' }] } },
              },
            },
          },
        },
      };

      const memberDoc: FirestoreRestDocument = {
        fields: {
          email: { stringValue: 'combo@add.pl' },
          status: { stringValue: 'active' },
          role: { stringValue: 'sales_ops' },
          roles: { arrayValue: { values: [{ stringValue: 'sales_ops' }, { stringValue: 'fleet_ops' }] } },
          grants: { arrayValue: { values: [{ stringValue: 'finance.offers_margins' }, { stringValue: 'finance.fleet_costs' }] } },
          denies: { arrayValue: { values: [{ stringValue: 'finance.fleet_costs' }, { stringValue: 'finance.offers_pricing' }] } },
        },
      };

      const clientPerms = getEffectivePermissions({
        roles: ['sales_ops', 'fleet_ops'],
        grants: ['finance.offers_margins', 'finance.fleet_costs'],
        denies: ['finance.fleet_costs', 'finance.offers_pricing'],
        roleMatrix,
      });

      const serverResolved = resolveMemberAccessFromFirestoreDocs({
        uid: 'uid-combo',
        email: 'combo@add.pl',
        isBootstrappedAdmin: false,
        memberDoc,
        roleMatrixDoc: matrixDoc,
      });

      for (const p of [clientPerms, serverResolved!.permissions]) {
        expect(p.canAccessSales).toBe(true);
        expect(p.modules.sales.create).toBe(true);
        expect(p.canAccessFleet).toBe(true);
        expect(p.modules.fleet.edit).toBe(true);
        // Individual grant survives if not denied:
        expect(p.canViewOffersMargins).toBe(true);
        // Individual deny overrides both role (sales_ops) AND explicit grant (fleet_costs):
        expect(p.canViewOffersPricing).toBe(false);
        expect(p.canViewFleetCosts).toBe(false);
      }
    });

    it('5. Serwerowy sanitizer AI ofert zachowuje symbole/opisy/ilości, a zeruje ceny lub koszty zakupu zgodnie z uprawnieniami', () => {
      const sampleParsed = {
        installationMaterialsNet: FICTIONAL_AMOUNTS.offerMaterials,
        cablingWorkNet: FICTIONAL_AMOUNTS.offerCabling,
        mountingWorkNet: 1212,
        commissioningWorkNet: 1313,
        trainingNet: 1414,
        designDocsNet: 1515,
        asBuiltDocsNet: 1616,
        equipmentItems: [
          {
            category: 'Kamery IP',
            symbol: 'CAM-TEST-4MP',
            description: 'Kamera kopułowa testowa',
            quantity: 2,
            unitPriceNet: FICTIONAL_AMOUNTS.offerUnitPrice,
            purchasePriceNet: FICTIONAL_AMOUNTS.offerPurchaseUnit,
          },
        ],
      };

      const noFinance = sanitizeParsedOfferByPermissions(sampleParsed, {
        canViewOffersPricing: false,
        canViewOffersMargins: false,
      });
      expect(noFinance.equipmentItems[0].symbol).toBe('CAM-TEST-4MP');
      expect(noFinance.equipmentItems[0].quantity).toBe(2);
      expect(noFinance.installationMaterialsNet).toBe(0);
      expect(noFinance.equipmentItems[0].unitPriceNet).toBe(0);
      expect(noFinance.equipmentItems[0].purchasePriceNet).toBeUndefined();

      const pricingOnly = sanitizeParsedOfferByPermissions(sampleParsed, {
        canViewOffersPricing: true,
        canViewOffersMargins: false,
      });
      expect(pricingOnly.equipmentItems[0].unitPriceNet).toBe(FICTIONAL_AMOUNTS.offerUnitPrice);
      expect(pricingOnly.equipmentItems[0].purchasePriceNet).toBeUndefined();

      const marginsOnly = sanitizeParsedOfferByPermissions(sampleParsed, {
        canViewOffersPricing: false,
        canViewOffersMargins: true,
      });
      expect(marginsOnly.equipmentItems[0].unitPriceNet).toBe(0);
      expect(marginsOnly.equipmentItems[0].purchasePriceNet).toBe(FICTIONAL_AMOUNTS.offerPurchaseUnit);
    });
  });

  // ==========================================================================
  // CZĘŚĆ B: Testy działającej już izolacji (2 warunki jednocześnie)
  // ==========================================================================

  describe('Ścieżki już odizolowane w kodzie (akcja operacyjna działa + brak chronionych kwot)', () => {
    it('Obszar 1 i 2: buildOfferCsvExport bez canViewPricing zachowuje pozycje sprzętowe i nie zawiera cen (11111, 37069) ani zakupu (7777)', () => {
      const csv = buildOfferCsvExport(FICTIONAL_OFFER, { canViewPricing: false });
      expect(csv).toContain('OF-TEST-2026-01');
      expect(csv).toContain('CAM-TEST-4MP');
      expect(csv).toContain('Kamera kopułowa testowa 4MP');
      expect(csv).not.toContain('11111');
      expect(csv).not.toContain('22222');
      expect(csv).not.toContain('37069');
      expect(csv).not.toContain('3333');
      expect(csv).not.toContain('7777');
    });

    it('Obszar 1 i 3: GlobalSearchModal pozwala wyszukać ofertę, katalog i fakturę operacyjnie bez ujawniania kwot (37 069, 14 999, 33 333)', () => {
      const perms = getEffectivePermissions({
        role: 'support',
        grants: ['sales.view', 'invoices.view'],
      });
      const { container } = render(
        <GlobalSearchModal
          open
          onClose={vi.fn()}
          permissions={perms}
          vehicles={[]}
          hikvisionOrders={[]}
          salesOffers={[FICTIONAL_OFFER]}
          offerCatalog={FICTIONAL_CATALOG}
          companies={[FICTIONAL_COMPANY]}
          recurringInvoices={[FICTIONAL_INVOICE]}
          serviceInspections={[]}
          supportLogs={[]}
          foreignPackages={[]}
          onNavigate={vi.fn()}
          onSelectVehicle={vi.fn()}
        />
      );

      const text = normalizeText(container.textContent);
      expect(text).toContain('OF-TEST-2026-01');
      expect(text).toContain('Abonament Monitoringu SLA Test');
      expect(text).not.toContain('37 069');
      expect(text).not.toContain('14 999');
      expect(text).not.toContain('33 333');

      fireEvent.click(screen.getByRole('button', { name: /^Katalog$/i }));
      const catalogText = normalizeText(container.textContent);
      expect(catalogText).toContain('CAT-TEST-99');
      expect(catalogText).not.toContain('14 999');
    });

    it('Obszar 2: SalesOffersView z canViewMargins=false wyświetla ofertę i ukrywa ceny zakupu oraz marże (7 777, 15 554, 6 668)', () => {
      const { container } = render(
        <SalesOffersView
          canViewMargins={false}
          canEditAcceptedOffers={false}
          canManageCatalog={false}
          canDeleteRecords={false}
          offers={[FICTIONAL_OFFER]}
          catalog={FICTIONAL_CATALOG}
          companies={[FICTIONAL_COMPANY]}
          loading={false}
          loadingCatalog={false}
          activeSubView="all"
          onChangeSubView={vi.fn()}
          defaultEmployeeName="Jan Testowy"
          externalCreateTrigger={0}
          onCreateOffer={vi.fn(async () => 'id')}
          onUpdateOffer={vi.fn(async () => {})}
          onUpdateOfferStatus={vi.fn(async () => {})}
          onDuplicateRevision={vi.fn(async () => 'id2')}
          onDeleteOffer={vi.fn(async () => {})}
          onSeedSampleOffer={vi.fn(async () => 'id3')}
          onCreateCatalogItem={vi.fn(async () => 'c1')}
          onUpdateCatalogItem={vi.fn(async () => {})}
          onDeleteCatalogItem={vi.fn(async () => {})}
          onSendOfferEmail={vi.fn()}
          onToast={vi.fn()}
        />
      );

      const text = normalizeText(container.textContent);
      expect(text).toContain('OF-TEST-2026-01');
      expect(text).not.toContain('7 777');
      expect(text).not.toContain('15 554');
      expect(text).not.toContain('6 668');
    });

    it('Obszar 3: ServiceInspectionsView, kolejka pilnych zadań oraz digest e-mail zachowują terminy bez ujawniania 33 333 i 44 444', () => {
      const { container } = render(
        <ServiceInspectionsView
          inspections={[FICTIONAL_INSPECTION]}
          companies={[FICTIONAL_COMPANY]}
          canViewFinancials={false}
          canDeleteRecords={false}
          loading={false}
          onCreateInspection={vi.fn(async () => 'id')}
          onUpdateInspection={vi.fn(async () => {})}
          onMarkCompleted={vi.fn(async () => {})}
          onDeleteInspection={vi.fn(async () => {})}
          onSeedSamples={vi.fn(async () => {})}
          seeding={false}
        />
      );

      const text = normalizeText(container.textContent);
      expect(text).toContain('Przegląd SSWiN i CCTV Test');
      expect(text).toContain('Technik Testowy');
      expect(text).toContain('Zlecenie płatne');
      expect(text).not.toContain('44 444');

      const tasks = collectAllAdminUrgentTasks({
        vehicles: [],
        hikvisionOrders: [],
        recurringInvoices: [FICTIONAL_INVOICE],
        serviceInspections: [FICTIONAL_INSPECTION],
        canViewContractsFinance: false,
      });
      expect(tasks.length).toBe(2);
      const serializedTasks = JSON.stringify(tasks);
      expect(serializedTasks).toContain('Abonament Monitoringu SLA Test');
      expect(serializedTasks).toContain('Przegląd SSWiN i CCTV Test');
      expect(serializedTasks).not.toContain('33333');
      expect(serializedTasks).not.toContain('33 333');
      expect(serializedTasks).not.toContain('44444');
      expect(serializedTasks).not.toContain('44 444');

      const digest = buildBackgroundDigestItems({
        settings: {
          enabled: true,
          recipientEmail: 'ops@add.pl',
          ccEmail: '',
          intervalHours: 24,
          sendHourLocal: 8,
          includeFleet: false,
          includeInvoices: true,
          includeInspections: true,
          includeHikvision: false,
          includeSupportCalls: false,
          includeContracts: true,
          lastDispatchedAt: '',
        },
        vehicles: [],
        hikvisionOrders: [],
        recurringInvoices: [FICTIONAL_INVOICE],
        serviceInspections: [FICTIONAL_INSPECTION],
        supportLogs: [],
        serviceContracts: [FICTIONAL_CONTRACT],
        warranties: [],
      });
      const serializedDigest = JSON.stringify(digest);
      expect(serializedDigest).toContain('Abonament Monitoringu SLA Test');
      expect(serializedDigest).not.toContain('33333');
      expect(serializedDigest).not.toContain('44444');
      expect(serializedDigest).not.toContain('55555');
    });

    it('Obszar 4: Flota (DashboardView, FleetTableView, VehicleDetailDrawer, CSV) wyświetla nr rejestracyjny i termin polisy bez kwot 88 888 i 99 999', () => {
      const dash = render(
        <DashboardView
          vehicles={[FICTIONAL_VEHICLE]}
          loading={false}
          canCreateFleet={false}
          canViewFleetCosts={false}
          onSelectVehicle={vi.fn()}
          onAddVehicle={vi.fn()}
          onSeedSampleFleet={vi.fn(async () => {})}
          seeding={false}
          onNavigate={vi.fn()}
          onSendEmail={vi.fn(async () => {})}
          onSendPush={vi.fn(async () => {})}
          busyAction={null}
        />
      );
      const dashText = normalizeText(dash.container.textContent);
      expect(dashText).toContain('WA 99881');
      expect(dashText).toContain('01.03.2020');
      expect(dashText).not.toContain('88 888');
      expect(dashText).not.toContain('99 999');
      cleanup();

      const table = render(
        <FleetTableView
          vehicles={[FICTIONAL_VEHICLE]}
          loading={false}
          canCreateFleet={false}
          canEditFleet={false}
          canExportFleet
          canViewFleetCosts={false}
          onSelectVehicle={vi.fn()}
          onEditVehicle={vi.fn()}
          onAddVehicle={vi.fn()}
        />
      );
      const tableText = normalizeText(table.container.textContent);
      expect(tableText).toContain('WA 99881');
      expect(tableText).toContain('01.03.2020');
      expect(tableText).not.toContain('88 888');

      fireEvent.click(screen.getByRole('button', { name: /Eksportuj CSV/i }));
      expect(lastBlobText).toContain('WA 99881');
      expect(lastBlobText).toContain('POL-TEST-2026');
      expect(lastBlobText).not.toContain('88888');
      expect(lastBlobText).not.toContain('Koszt polisy');

      exportFleetToCsv([FICTIONAL_VEHICLE], { canViewFleetCosts: false });
      expect(lastBlobText).not.toContain('88888');
      cleanup();

      const drawer = render(
        <VehicleDetailDrawer
          vehicle={FICTIONAL_VEHICLE}
          userId="uid-ops"
          userEmail="ops@add.pl"
          onClose={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn(async () => {})}
          onUpdateOdometer={vi.fn(async () => {})}
          onUpdateReminderSettings={vi.fn(async () => {})}
          onCompleteService={vi.fn(async () => {})}
          onSendEmail={vi.fn(async () => {})}
          onSendPush={vi.fn(async () => {})}
          busyAction={null}
          canEditFleet={false}
          canDeleteRecords={false}
          canViewFleetCosts={false}
        />
      );
      const drawerText = normalizeText(drawer.container.textContent);
      expect(drawerText).toContain('POL-TEST-2026');
      expect(drawerText).not.toContain('88 888');

      fireEvent.click(screen.getByRole('tab', { name: /Historia i notatki/i }));
      const historyText = normalizeText(drawer.container.textContent);
      expect(historyText).toContain('ASO Fikcyjny Serwis');
      expect(historyText).not.toContain('88 888');
      expect(historyText).not.toContain('99 999');
    });

    it('Obszar 5: AdminHomeView przy samym finance.company_kpis bez invoices.view / contracts_services ukrywa MRR/ARR (33 333, 399 996) i pokazuje kafelki operacyjne', () => {
      const kpiWithoutContracts = getEffectivePermissions({
        role: 'service',
        grants: ['fleet.view', 'finance.company_kpis'],
      });
      const { container } = render(
        <AdminHomeView
          effectivePermissions={kpiWithoutContracts}
          vehicles={[FICTIONAL_VEHICLE]}
          hikvisionOrders={[]}
          recurringInvoices={[FICTIONAL_INVOICE]}
          serviceInspections={[FICTIONAL_INSPECTION]}
          supportLogs={FICTIONAL_SUPPORT_LOGS}
          salesOffers={[FICTIONAL_OFFER]}
          companies={[FICTIONAL_COMPANY]}
          foreignPackages={[]}
          serviceContracts={[FICTIONAL_CONTRACT]}
          warranties={[]}
          loading={false}
          onNavigate={vi.fn()}
          onSelectVehicle={vi.fn()}
        />
      );
      const text = normalizeText(container.textContent);
      expect(text).toContain('WA 99881');
      expect(text).not.toContain('33 333');
      expect(text).not.toContain('399 996');
      expect(text).not.toContain('37 069');
    });
  });

  // ==========================================================================
  // CZĘŚĆ C: Luki Etapu 1 — niespełnione wymagania izolacji (dokumentacja regresji)
  // Używa it.fails(...) z pełnymi, nieosłabionymi asercjami bezpieczeństwa:
  // test przechodzi TYLKO tak długo, jak długo luka faktycznie występuje w kodzie;
  // po jej naprawieniu w Etapie 2 test natychmiast zasygnalizuje konieczność zamiany na it(...).
  // ==========================================================================

  describe('[LUKA ETAP 1 — OCZEKIWANA IZOLACJA] Niespełnione wymagania izolacji w UI, raportach, audycie i migratorze', () => {
    it('Obszar 1 [NAPRAWIONE W ETAPIE 2A]: SalesOffersView bez finance.offers_pricing ukrywa wartości 37 069, 22 222 i ceny katalogowe 14 999', () => {
      const { container } = render(
        <SalesOffersView
          canViewMargins={false}
          canEditAcceptedOffers={false}
          canManageCatalog={false}
          canDeleteRecords={false}
          offers={[FICTIONAL_OFFER]}
          catalog={FICTIONAL_CATALOG}
          companies={[FICTIONAL_COMPANY]}
          loading={false}
          loadingCatalog={false}
          activeSubView="all"
          onChangeSubView={vi.fn()}
          defaultEmployeeName="Jan Testowy"
          externalCreateTrigger={0}
          onCreateOffer={vi.fn(async () => 'id')}
          onUpdateOffer={vi.fn(async () => {})}
          onUpdateOfferStatus={vi.fn(async () => {})}
          onDuplicateRevision={vi.fn(async () => 'id2')}
          onDeleteOffer={vi.fn(async () => {})}
          onSeedSampleOffer={vi.fn(async () => 'id3')}
          onCreateCatalogItem={vi.fn(async () => 'c1')}
          onUpdateCatalogItem={vi.fn(async () => {})}
          onDeleteCatalogItem={vi.fn(async () => {})}
          onSendOfferEmail={vi.fn()}
          onToast={vi.fn()}
        />
      );
      const text = normalizeText(container.textContent);
      expect(text).toContain('OF-TEST-2026-01');
      expect(text).not.toContain('37 069');
      expect(text).not.toContain('22 222');
      expect(text).not.toContain('14 999');
    });

    it('Obszar 1 [NAPRAWIONE W ETAPIE 2A]: SalesOfferPrintDocument dla pracownika bez finance.offers_pricing nie drukuje kwot 37 069 i 11 111', () => {
      const { container } = render(<SalesOfferPrintDocument offer={FICTIONAL_OFFER} />);
      const text = normalizeText(container.textContent);
      expect(text).toContain('OF-TEST-2026-01');
      expect(text).toContain('CAM-TEST-4MP');
      expect(text).not.toContain('37 069');
      expect(text).not.toContain('11 111');
    });

    it('Obszar 1 [NAPRAWIONE W ETAPIE 2A]: SettingsView (auditLogs) dla admin.view_audit bez finance.offers_pricing redaguje 37 069 i 14 999 w summary', () => {
      const auditOnlyPerms = getEffectivePermissions({
        role: 'support',
        grants: ['admin.view_audit'],
      });
      expect(auditOnlyPerms.canViewOffersPricing).toBe(false);
      const { container } = render(
        <SettingsView
          profile={null}
          userUid="uid-auditor"
          userEmail="auditor@add.pl"
          isAdmin={false}
          canViewAudit={auditOnlyPerms.canViewAudit}
          members={[]}
          loadingMembers={false}
          supportClients={[]}
          loadingSupportClients={false}
          serverConfig={null}
          gmailConnected={false}
          gmailSenderEmail={null}
          onConnectGmail={vi.fn(async () => {})}
          onDisconnectGmail={vi.fn()}
          onSaveProfile={vi.fn(async () => {})}
          onAddMember={vi.fn(async () => {})}
          onUpdateMember={vi.fn(async () => {})}
          onRemoveMember={vi.fn(async () => {})}
          onCreateSupportClient={vi.fn(async () => 'id')}
          onUpdateSupportClient={vi.fn(async () => {})}
          onDeleteSupportClient={vi.fn(async () => {})}
          onSeedSampleFleet={vi.fn(async () => {})}
          seeding={false}
          auditLogs={FICTIONAL_AUDIT_LOGS}
          loadingAuditLogs={false}
        />
      );
      fireEvent.click(screen.getByRole('tab', { name: /Dziennik zmian/i }));
      const text = normalizeText(container.textContent);
      expect(text).toContain('OF-TEST-2026-01');
      expect(text).not.toContain('37 069');
      expect(text).not.toContain('14 999');
    });

    it.fails('Obszar 3 [LUKA]: RecurringInvoicesView bez finance.contracts_services nie powinien wyświetlać kwot 33 333 i 399 996 (w tym w raporcie miesięcznym)', () => {
      const { container } = render(
        <RecurringInvoicesView
          invoices={[FICTIONAL_INVOICE]}
          companies={[FICTIONAL_COMPANY]}
          canDeleteRecords={false}
          loading={false}
          onCreateInvoice={vi.fn(async () => 'id')}
          onUpdateInvoice={vi.fn(async () => {})}
          onMarkIssued={vi.fn(async () => {})}
          onDeleteInvoice={vi.fn(async () => {})}
          onSeedSamples={vi.fn(async () => {})}
          seeding={false}
        />
      );
      const text = normalizeText(container.textContent);
      expect(text).toContain('Abonament Monitoringu SLA Test');
      expect(text).not.toContain('33 333');
      expect(text).not.toContain('399 996');
    });

    it.fails('Obszar 3 [LUKA]: InvoicesMonthlyReportModal wywoływany z RecurringInvoicesView domyślnie włącza kwoty (canViewContractsFinance=true) i ujawnia 33 333', () => {
      const { container } = render(
        <RecurringInvoicesView
          invoices={[FICTIONAL_INVOICE]}
          companies={[FICTIONAL_COMPANY]}
          canDeleteRecords={false}
          loading={false}
          onCreateInvoice={vi.fn(async () => 'id')}
          onUpdateInvoice={vi.fn(async () => {})}
          onMarkIssued={vi.fn(async () => {})}
          onDeleteInvoice={vi.fn(async () => {})}
          onSeedSamples={vi.fn(async () => {})}
          seeding={false}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /Raport miesięczny/i }));
      fireEvent.click(screen.getByRole('button', { name: /Wszystkie aktywne/i }));
      const text = normalizeText(container.textContent);
      expect(text).toContain('Zestawienie księgowe');
      expect(text).not.toContain('33 333');
    });

    it.fails('Obszar 5 [LUKA]: CompanyDetail360Drawer przy samym finance.company_kpis (bez finance.contracts_services) ujawnia MRR 33 333 i stawkę 3 333/h z faktur', () => {
      const { container } = render(
        <CompanyDetail360Drawer
          company={FICTIONAL_COMPANY}
          onClose={vi.fn()}
          salesOffers={[]}
          hikvisionOrders={[]}
          serviceInspections={[]}
          supportLogs={FICTIONAL_SUPPORT_LOGS}
          recurringInvoices={[FICTIONAL_INVOICE]}
          serviceContracts={[]}
          warranties={[]}
          canAccessInvoices
          canAccessSupport
          canViewCompanyKpis
          canViewContractsFinance={false}
          canViewOffersPricing={false}
          onUpdateCompany={vi.fn(async () => {})}
          onEditCompany={vi.fn()}
        />
      );
      const text = normalizeText(container.textContent);
      expect(text).toContain('Fikcyjna Spółka Testowa Sp. z o.o.');
      expect(text).not.toContain('33 333');
      expect(text).not.toContain(FICTIONAL_AMOUNTS.kpiRealHourlyPrefix);
    });

    it.fails('Obszar 5 [LUKA]: CompaniesDirectoryView przy finance.contracts_services bez finance.company_kpis wyświetla KPI Łączny ryczałt (MRR) i kwotę 33 333', () => {
      const { container } = render(
        <CompaniesDirectoryView
          companies={[FICTIONAL_COMPANY]}
          salesOffers={[]}
          hikvisionOrders={[]}
          serviceInspections={[]}
          supportLogs={FICTIONAL_SUPPORT_LOGS}
          recurringInvoices={[FICTIONAL_INVOICE]}
          canViewFinancials
          canViewOffersPricing={false}
          canViewCompanyKpis={false}
          canAccessSales={false}
          canAccessInvoices
          canAccessInspections={false}
          canAccessSupport
          canAccessHikvision={false}
          loading={false}
          externalCreateTrigger={0}
          onCreateCompany={vi.fn(async () => 'id')}
          onUpdateCompany={vi.fn(async () => {})}
          onDeleteCompany={vi.fn(async () => {})}
          onSeedSamples={vi.fn(async () => 0)}
          onStartOfferForSite={vi.fn()}
          onNavigateModule={vi.fn()}
          onToast={vi.fn()}
        />
      );
      const text = normalizeText(container.textContent);
      expect(text).toContain('Fikcyjna Spółka Testowa Sp. z o.o.');
      expect(text).not.toContain('Łączny ryczałt (MRR)');
      expect(text).not.toContain('33 333');
    });

    it('Narzędzie migracji [NAPRAWIONE W ETAPIE 2A]: isolateFinancialFields dla salesOffers czyści equipmentItems z ceny 11111 i kosztu zakupu 7777', () => {
      const { operational } = isolateFinancialFields(
        FICTIONAL_OFFER as unknown as Record<string, unknown>,
        'pricing'
      );
      const serializedOperational = JSON.stringify(operational);
      expect(serializedOperational).toContain('OF-TEST-2026-01');
      expect(serializedOperational).not.toContain('11111');
      expect(serializedOperational).not.toContain('7777');
    });

    it('Sprawdzenie eksportów CSV: domyślnie exportRecurringInvoicesCsv i exportServiceInspectionsCsv nie zawierają kwot 33333 / 44444 bez flagi canViewContractsFinance', () => {
      exportRecurringInvoicesCsv([FICTIONAL_INVOICE]);
      expect(lastBlobText).toContain('Abonament Monitoringu SLA Test');
      expect(lastBlobText).not.toContain('33333');

      exportServiceInspectionsCsv([FICTIONAL_INSPECTION]);
      expect(lastBlobText).toContain('Przegląd SSWiN i CCTV Test');
      expect(lastBlobText).not.toContain('44444');
    });
  });
});
