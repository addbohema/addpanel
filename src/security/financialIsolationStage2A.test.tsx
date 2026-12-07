// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { getEffectivePermissions } from '../utils/rbac';
import {
  buildOfferCsvExport,
  mergeCatalogPrivatePricing,
  mergeOfferPrivateData,
} from '../utils/offerUtils';
import { executeFinancialMigration, isolateFinancialFields } from './financialMigrationTool';
import { SalesOfferPrintDocument } from '../components/SalesOfferPrintDocument';
import { SalesOffersView } from '../components/SalesOffersView';
import { SettingsView } from '../components/SettingsView';
import { useAdminModulesData } from '../hooks/useAdminModulesData';
import type {
  AuditLogEntry,
  CompanyRecord,
  OfferCatalogItem,
  RbacRoleMatrix,
  SalesOffer,
  SalesOfferPrivateMargins,
  SalesOfferPrivatePricing,
} from '../types/admin';

const firestoreMocks = vi.hoisted(() => {
  const docRef = (path: string) => ({ __path: path, id: path.split('/').pop() || 'auto-id' });
  const getDocCalls: string[] = [];
  const batchWrites: Array<{ type: 'set' | 'update' | 'delete'; path: string; data?: Record<string, unknown> }> = [];
  let shouldCommitFail = false;
  let commitError = new Error('permission-denied: Simulated batch failure');

  const seededDocs = new Map<string, Record<string, unknown>>();
  const collectionData = new Map<string, Array<{ id: string; data: Record<string, unknown> }>>();

  const reset = () => {
    getDocCalls.length = 0;
    batchWrites.length = 0;
    shouldCommitFail = false;
    commitError = new Error('permission-denied: Simulated batch failure');
    seededDocs.clear();
    collectionData.clear();
  };

  return {
    docRef,
    getDocCalls,
    batchWrites,
    seededDocs,
    collectionData,
    setCommitFailure: (fail: boolean, err?: Error) => {
      shouldCommitFail = fail;
      if (err) commitError = err;
    },
    getShouldCommitFail: () => shouldCommitFail,
    getCommitError: () => commitError,
    reset,
  };
});

const auditMock = vi.hoisted(() => ({
  recordAuditEvent: vi.fn(),
}));

const apiMock = vi.hoisted(() => ({
  authorizedFetch: vi.fn(),
}));

vi.mock('../firebase', () => ({
  db: { __mockDb: true },
  auth: {},
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err instanceof Error ? err : new Error(String(err));
  }),
}));

vi.mock('../services/auditService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/auditService')>();
  return {
    ...actual,
    recordAuditEvent: auditMock.recordAuditEvent,
  };
});

vi.mock('../services/apiClient', () => ({
  authorizedFetch: apiMock.authorizedFetch,
}));

vi.mock('firebase/firestore', () => {
  let autoIdSeq = 0;
  return {
    collection: vi.fn((_dbOrRef: unknown, ...segments: string[]) => ({
      __collection: segments.join('/'),
    })),
    doc: vi.fn((target: { __collection?: string; __path?: string }, ...segments: string[]) => {
      if (segments.length === 0 && target?.__collection) {
        autoIdSeq += 1;
        return firestoreMocks.docRef(`${target.__collection}/auto_${autoIdSeq}`);
      }
      if (target?.__path) {
        return firestoreMocks.docRef([target.__path, ...segments].join('/'));
      }
      return firestoreMocks.docRef(segments.join('/'));
    }),
    query: vi.fn((colRef: { __collection?: string }) => colRef),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
    getDoc: vi.fn(async (ref: { __path: string }) => {
      firestoreMocks.getDocCalls.push(ref.__path);
      const data = firestoreMocks.seededDocs.get(ref.__path);
      return {
        exists: () => Boolean(data),
        id: ref.__path.split('/').pop() || '',
        data: () => (data ? { ...data } : undefined),
      };
    }),
    onSnapshot: vi.fn(
      (
        target: { __collection?: string; __path?: string },
        onNext: (snap: {
          docs?: Array<{ id: string; data: () => Record<string, unknown> }>;
          exists?: () => boolean;
          data?: () => Record<string, unknown>;
        }) => void
      ) => {
        if (target?.__collection) {
          const rows = firestoreMocks.collectionData.get(target.__collection) || [];
          onNext({
            docs: rows.map((row) => ({
              id: row.id,
              data: () => ({ ...row.data }),
            })),
          });
        } else if (target?.__path) {
          const data = firestoreMocks.seededDocs.get(target.__path);
          onNext({
            exists: () => Boolean(data),
            data: () => (data ? { ...data } : {}),
          });
        }
        return () => {};
      }
    ),
    setDoc: vi.fn(async (ref: { __path: string }, data: Record<string, unknown>) => {
      firestoreMocks.batchWrites.push({ type: 'set', path: ref.__path, data });
    }),
    updateDoc: vi.fn(async (ref: { __path: string }, data: Record<string, unknown>) => {
      firestoreMocks.batchWrites.push({ type: 'update', path: ref.__path, data });
    }),
    deleteDoc: vi.fn(async (ref: { __path: string }) => {
      firestoreMocks.batchWrites.push({ type: 'delete', path: ref.__path });
    }),
    writeBatch: vi.fn(() => {
      const staged: Array<{ type: 'set' | 'update' | 'delete'; path: string; data?: Record<string, unknown> }> = [];
      return {
        set: (ref: { __path: string }, data: Record<string, unknown>) => {
          staged.push({ type: 'set', path: ref.__path, data });
        },
        update: (ref: { __path: string }, data: Record<string, unknown>) => {
          staged.push({ type: 'update', path: ref.__path, data });
        },
        delete: (ref: { __path: string }) => {
          staged.push({ type: 'delete', path: ref.__path });
        },
        commit: async () => {
          if (firestoreMocks.getShouldCommitFail()) {
            throw firestoreMocks.getCommitError();
          }
          firestoreMocks.batchWrites.push(...staged);
        },
      };
    }),
  };
});

// ============================================================================
// Fikcyjne dane testowe (wyłącznie syntetyczne kwoty i podmioty)
// ============================================================================

const FICTIONAL_CLEAN_OFFER_RAW = {
  ownerId: 'uid-seed',
  companyId: 'cmp-fict-2a',
  refNumber: 'OF-2A-01',
  revisionNumber: 1,
  revisionDescription: 'Rewizja bazowa 2A',
  documentDate: '2026-06-01',
  validDays: 14,
  status: 'draft' as const,
  pricingStatus: 'priced' as const,
  clientName: 'Fikcyjny Kontrahent 2A Sp. z o.o.',
  clientDetails: 'ul. Testowa 2A, 00-001 Miasto',
  clientEmail: 'oferty@fict2a.example',
  siteName: 'Obiekt Centralny 2A',
  installationType: 'CCTV',
  systemName: 'IP 4MP',
  manufacturerCountry: 'Polska',
  preparedBy: 'Jan Testowy',
  equipmentItems: [
    {
      id: 'eq-2a-1',
      category: 'Kamery IP',
      symbol: 'CAM-2A-4MP',
      description: 'Kamera kopułowa testowa 4MP',
      quantity: 2,
    },
  ],
  commercialTerms: 'Termin realizacji: 14 dni.',
  internalNotes: 'Notatka montażowa bez kwot',
};

const FICTIONAL_PRICING_SUBDOC: SalesOfferPrivatePricing = {
  ownerId: 'uid-seed',
  offerId: 'off-2a-1',
  unitPricesByItemId: { 'eq-2a-1': 11111 },
  installationMaterialsNet: 3333,
  cablingWorkNet: 4444,
  mountingWorkNet: 1212,
  commissioningWorkNet: 1313,
  trainingNet: 1414,
  designDocsNet: 1515,
  asBuiltDocsNet: 1616,
  equipmentTotalNet: 22222,
  totalNet: 37069,
};

const FICTIONAL_MARGINS_SUBDOC: SalesOfferPrivateMargins = {
  ownerId: 'uid-seed',
  offerId: 'off-2a-1',
  purchaseCostsMap: { 'eq-2a-1': 7777 },
};

const FICTIONAL_FULL_OFFER: SalesOffer = mergeOfferPrivateData(
  {
    id: 'off-2a-1',
    ...FICTIONAL_CLEAN_OFFER_RAW,
  } as SalesOffer,
  FICTIONAL_PRICING_SUBDOC,
  FICTIONAL_MARGINS_SUBDOC,
  { canViewPricing: true, canViewMargins: true }
);

const FICTIONAL_CATALOG_RAW = {
  ownerId: 'uid-seed',
  category: 'Rejestratory NVR',
  symbol: 'CAT-2A-99',
  description: 'Rejestrator testowy 16CH 2A',
  manufacturer: 'FikcyjnyTech',
};

const FICTIONAL_CATALOG_FULL: OfferCatalogItem[] = [
  {
    id: 'cat-2a-1',
    ...FICTIONAL_CATALOG_RAW,
    unitPriceNet: 14999,
  },
];

const FICTIONAL_COMPANY: CompanyRecord = {
  id: 'cmp-fict-2a',
  ownerId: 'uid-seed',
  companyName: 'Fikcyjny Kontrahent 2A Sp. z o.o.',
  nip: '9990002211',
  companyAddress: 'ul. Testowa 2A',
  functionalEmail: 'biuro@fict2a.example',
  contractType: 'SLA',
  slaNotes: 'Brak uwag',
  sites: [],
  active: true,
};

const MOCK_USER = {
  uid: 'uid-test-2a',
  email: 'tester.2a@add.pl',
  displayName: 'Tester 2A',
} as unknown as User;

const DYNAMIC_MATRIX_2A: RbacRoleMatrix = {
  initialized: true,
  revision: 3,
  maxRolesPerUser: 5,
  activeRoleIds: ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_margins_only', 'sales_both'],
  systemAdminRoleIds: ['admin'],
  roleNames: {
    admin: 'Admin',
    ops_no_fin: 'Operacje bez finansów',
    sales_pricing_only: 'Handel tylko ceny',
    sales_margins_only: 'Handel tylko marże',
    sales_both: 'Handel ceny + marże',
  },
  permRoles: {
    'sales.view': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_margins_only', 'sales_both'],
    'sales.create': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_both'],
    'sales.edit': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_margins_only', 'sales_both'],
    'sales.export': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_both'],
    'ops.manage_catalog': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_both'],
    'finance.offers_pricing': ['admin', 'sales_pricing_only', 'sales_both'],
    'finance.offers_margins': ['admin', 'sales_margins_only', 'sales_both'],
  },
};

function normalizeText(value: string | null | undefined): string {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let lastBlobCsv = '';
const OrigBlob = globalThis.Blob;
const origCreateObjectURL = URL.createObjectURL;

beforeEach(() => {
  firestoreMocks.reset();
  auditMock.recordAuditEvent.mockClear();
  apiMock.authorizedFetch.mockReset();
  lastBlobCsv = '';
  globalThis.Blob = class MockBlob {
    constructor(parts: BlobPart[]) {
      lastBlobCsv = parts.map((p) => String(p)).join('');
    }
  } as unknown as typeof Blob;
  URL.createObjectURL = vi.fn(() => 'blob:mock-2a');
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
  vi.stubGlobal('print', vi.fn());
});

afterEach(() => {
  cleanup();
  globalThis.Blob = OrigBlob;
  URL.createObjectURL = origCreateObjectURL;
  vi.unstubAllGlobals();
});

describe('ETAP 2A — Lokalna izolacja cen sprzedaży i kosztów zakupu w ofertach i katalogu', () => {
  it('Kryterium 1 (UI): rola operacyjna widzi zakres techniczny (symbol, opis, ilość), a nie widzi cen A–G, katalogu i KPI', () => {
    const opsPerms = getEffectivePermissions({
      role: 'ops_no_fin',
      roles: ['ops_no_fin'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(opsPerms.canAccessSales).toBe(true);
    expect(opsPerms.modules.sales.edit).toBe(true);
    expect(opsPerms.canViewOffersPricing).toBe(false);
    expect(opsPerms.canViewOffersMargins).toBe(false);

    const sanitizedOffer = mergeOfferPrivateData(
      { id: 'off-2a-1', ...FICTIONAL_CLEAN_OFFER_RAW } as SalesOffer,
      null,
      null,
      { canViewPricing: opsPerms.canViewOffersPricing, canViewMargins: opsPerms.canViewOffersMargins }
    );
    const sanitizedCatalog = [
      mergeCatalogPrivatePricing({ id: 'cat-2a-1', ...FICTIONAL_CATALOG_RAW } as OfferCatalogItem, null, false),
    ];

    const { container } = render(
      <SalesOffersView
        offers={[sanitizedOffer]}
        catalog={sanitizedCatalog}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={opsPerms.canViewOffersPricing}
        canViewOffersMargins={opsPerms.canViewOffersMargins}
        canCreateOffers={opsPerms.modules.sales.create}
        canEditOffers={opsPerms.modules.sales.edit}
        canExportOffers={opsPerms.modules.sales.export}
        canManageCatalog={opsPerms.canManageCatalog}
        canDeleteRecords={false}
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

    const listText = normalizeText(container.textContent);
    expect(listText).toContain('OF-2A-01');
    expect(listText).toContain('Obiekt Centralny 2A');
    expect(listText).toContain('Ukryte');
    expect(listText).not.toContain('37 069');
    expect(listText).not.toContain('22 222');
    expect(listText).not.toContain('14 999');

    // Otwarcie edytora operacyjnego — widoczne dane techniczne bez sekcji cenowych i kosztów
    fireEvent.click(screen.getByText('OF-2A-01'));
    const editorText = normalizeText(container.textContent);
    expect(screen.getByDisplayValue('CAM-2A-4MP')).toBeTruthy();
    expect(screen.getByDisplayValue('2')).toBeTruthy();
    expect(editorText).toContain('Kamera kopułowa testowa 4MP');
    expect(editorText).not.toContain('A. Wartość całkowita oferty');
    expect(editorText).not.toContain('Cena jedn. netto');
    expect(editorText).not.toContain('Kalkulator marży');
    expect(editorText).not.toContain('11 111');
    expect(editorText).not.toContain('7 777');
  });

  it('Kryterium 1 (Hook + Batch): rola operacyjna wykonuje 0 odczytów privateFinancials, zachowuje ukryte ceny/koszty i ustawia pending_repricing przy zmianie zakresu', async () => {
    const opsPerms = getEffectivePermissions({
      role: 'ops_no_fin',
      roles: ['ops_no_fin'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    firestoreMocks.collectionData.set('salesOffers', [{ id: 'off-2a-1', data: FICTIONAL_CLEAN_OFFER_RAW }]);
    firestoreMocks.collectionData.set('offerCatalog', [{ id: 'cat-2a-1', data: FICTIONAL_CATALOG_RAW }]);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/pricing', FICTIONAL_PRICING_SUBDOC as unknown as Record<string, unknown>);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/margins', FICTIONAL_MARGINS_SUBDOC as unknown as Record<string, unknown>);
    firestoreMocks.seededDocs.set('offerCatalog/cat-2a-1/privateFinancials/pricing', {
      ownerId: 'uid-seed',
      itemId: 'cat-2a-1',
      unitPriceNet: 14999,
    });

    const { result } = renderHook(() =>
      useAdminModulesData(MOCK_USER, true, true, 'Jan Testowy', opsPerms)
    );

    await waitFor(() => expect(result.current.salesOffers.length).toBe(1));

    // Zero odczytów prywatnych podkolekcji dla roli operacyjnej
    expect(firestoreMocks.getDocCalls).toEqual([]);
    expect(result.current.salesOffers[0].totalNet).toBe(0);
    expect(result.current.salesOffers[0].equipmentItems[0].unitPriceNet).toBe(0);
    expect(result.current.salesOffers[0].equipmentItems[0].purchasePriceNet).toBeUndefined();
    expect(result.current.offerCatalog[0].unitPriceNet).toBe(0);

    // Próba bezpośredniego pobrania przez fetchOfferPricing / fetchOfferMargins zwraca null bez getDoc
    expect(await result.current.fetchOfferPricing('off-2a-1')).toBeNull();
    expect(await result.current.fetchOfferMargins('off-2a-1')).toBeNull();
    expect(firestoreMocks.getDocCalls).toEqual([]);

    // Edycja ilości i opisu przez rolę operacyjną -> NIE zeruje pricing/margins i ustawia pending_repricing
    await act(async () => {
      await result.current.updateSalesOffer('off-2a-1', {
        ...result.current.salesOffers[0],
        equipmentItems: [
          {
            ...result.current.salesOffers[0].equipmentItems[0],
            description: 'Kamera kopułowa testowa 4MP — zmieniona optyka',
            quantity: 5,
            unitPriceNet: 0,
          },
        ],
      });
    });

    const offerUpdateWrite = firestoreMocks.batchWrites.find(
      (w) => w.type === 'update' && w.path === 'salesOffers/off-2a-1'
    );
    expect(offerUpdateWrite).toBeDefined();
    expect(offerUpdateWrite?.data?.pricingStatus).toBe('pending_repricing');
    expect(offerUpdateWrite?.data?.totalNet).toBeUndefined();
    expect((offerUpdateWrite?.data?.equipmentItems as Array<Record<string, unknown>>)[0]).toEqual({
      id: 'eq-2a-1',
      category: 'Kamery IP',
      symbol: 'CAM-2A-4MP',
      description: 'Kamera kopułowa testowa 4MP — zmieniona optyka',
      quantity: 5,
    });
    // Żaden zapis nie nadpisał privateFinancials/pricing ani margins
    expect(
      firestoreMocks.batchWrites.some((w) => w.path.includes('privateFinancials'))
    ).toBe(false);

    // Edycja operacyjna pozycji katalogu bez prawa do cen NIE nadpisuje prywatnej ceny katalogowej
    firestoreMocks.batchWrites.length = 0;
    await act(async () => {
      await result.current.updateOfferCatalogItem('cat-2a-1', {
        category: 'Rejestratory NVR',
        symbol: 'CAT-2A-99',
        description: 'Rejestrator testowy 16CH 2A — opis po korekcie',
        unitPriceNet: 0,
        manufacturer: 'FikcyjnyTech',
      });
    });
    expect(firestoreMocks.batchWrites.map((w) => w.path)).toEqual(['offerCatalog/cat-2a-1']);
    expect(firestoreMocks.batchWrites[0].data?.unitPriceNet).toBeUndefined();

    // Sama zmiana statusu zachowuje istniejący status wyceny
    firestoreMocks.batchWrites.length = 0;
    await act(async () => {
      await result.current.updateSalesOfferStatus('off-2a-1', 'sent');
    });
    const statusWrite = firestoreMocks.batchWrites.find((w) => w.path === 'salesOffers/off-2a-1');
    expect(statusWrite?.data?.status).toBe('sent');
    expect(statusWrite?.data?.pricingStatus).toBeUndefined();
  });

  it('Kryterium 2: finance.offers_pricing czyta i zapisuje ceny sprzedaży oraz katalog bez dostępu do kosztów zakupu i bez nadpisywania margins', async () => {
    const pricingPerms = getEffectivePermissions({
      role: 'sales_pricing_only',
      roles: ['sales_pricing_only'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(pricingPerms.canViewOffersPricing).toBe(true);
    expect(pricingPerms.canViewOffersMargins).toBe(false);

    firestoreMocks.collectionData.set('salesOffers', [{ id: 'off-2a-1', data: FICTIONAL_CLEAN_OFFER_RAW }]);
    firestoreMocks.collectionData.set('offerCatalog', [{ id: 'cat-2a-1', data: FICTIONAL_CATALOG_RAW }]);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/pricing', FICTIONAL_PRICING_SUBDOC as unknown as Record<string, unknown>);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/margins', FICTIONAL_MARGINS_SUBDOC as unknown as Record<string, unknown>);
    firestoreMocks.seededDocs.set('offerCatalog/cat-2a-1/privateFinancials/pricing', {
      ownerId: 'uid-seed',
      itemId: 'cat-2a-1',
      unitPriceNet: 14999,
    });

    const { result } = renderHook(() =>
      useAdminModulesData(MOCK_USER, true, true, 'Jan Testowy', pricingPerms)
    );

    await waitFor(() => expect(result.current.salesOffers[0]?.totalNet).toBe(37069));
    expect(result.current.salesOffers[0].equipmentItems[0].unitPriceNet).toBe(11111);
    expect(result.current.salesOffers[0].equipmentItems[0].purchasePriceNet).toBeUndefined();
    expect(result.current.offerCatalog[0].unitPriceNet).toBe(14999);
    // Nigdy nie czyta privateFinancials/margins
    expect(firestoreMocks.getDocCalls.some((p) => p.endsWith('/margins'))).toBe(false);

    await act(async () => {
      await result.current.updateSalesOffer('off-2a-1', {
        ...result.current.salesOffers[0],
        installationMaterialsNet: 4000,
      });
    });
    expect(
      firestoreMocks.batchWrites.some((w) => w.path === 'salesOffers/off-2a-1/privateFinancials/pricing')
    ).toBe(true);
    expect(
      firestoreMocks.batchWrites.some((w) => w.path === 'salesOffers/off-2a-1/privateFinancials/margins')
    ).toBe(false);

    // W UI nie pojawia się koszt zakupu ani wyliczona marża
    const { container } = render(
      <SalesOffersView
        offers={result.current.salesOffers}
        catalog={result.current.offerCatalog}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={pricingPerms.canViewOffersPricing}
        canViewOffersMargins={pricingPerms.canViewOffersMargins}
        canCreateOffers={pricingPerms.modules.sales.create}
        canEditOffers={pricingPerms.modules.sales.edit}
        canExportOffers={pricingPerms.modules.sales.export}
        canManageCatalog={pricingPerms.canManageCatalog}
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
    const uiText = normalizeText(container.textContent);
    expect(uiText).toContain('37 736');
    expect(uiText).not.toContain('Kalkulator marży');
    expect(uiText).not.toContain('7 777');
    expect(uiText).not.toContain('6 668');
  });

  it('Kryterium 3 (założenie ostrożne): finance.offers_margins widzi koszty zakupu bez cen sprzedaży; wyliczona marża/zysk dopiero przy OBU prawach', async () => {
    const marginsOnlyPerms = getEffectivePermissions({
      role: 'sales_margins_only',
      roles: ['sales_margins_only'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(marginsOnlyPerms.canViewOffersMargins).toBe(true);
    expect(marginsOnlyPerms.canViewOffersPricing).toBe(false);

    firestoreMocks.collectionData.set('salesOffers', [{ id: 'off-2a-1', data: FICTIONAL_CLEAN_OFFER_RAW }]);
    firestoreMocks.collectionData.set('offerCatalog', [{ id: 'cat-2a-1', data: FICTIONAL_CATALOG_RAW }]);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/pricing', FICTIONAL_PRICING_SUBDOC as unknown as Record<string, unknown>);
    firestoreMocks.seededDocs.set('salesOffers/off-2a-1/privateFinancials/margins', FICTIONAL_MARGINS_SUBDOC as unknown as Record<string, unknown>);

    const { result } = renderHook(() =>
      useAdminModulesData(MOCK_USER, true, true, 'Jan Testowy', marginsOnlyPerms)
    );
    await waitFor(() => expect(result.current.salesOffers.length).toBe(1));

    // Nigdy nie pobiera cen sprzedaży
    expect(firestoreMocks.getDocCalls.some((p) => p.endsWith('/pricing'))).toBe(false);

    let loadedMargins: SalesOfferPrivateMargins | null = null;
    await act(async () => {
      loadedMargins = await result.current.fetchOfferMargins('off-2a-1');
    });
    const resolvedMargins = loadedMargins as SalesOfferPrivateMargins | null;
    expect(resolvedMargins?.purchaseCostsMap).toEqual({ 'eq-2a-1': 7777 });

    // W UI po włączeniu panelu marży dla samego finance.offers_margins: widać koszt zakupu (15 554), NIE widać cen (37 069 / 11 111) ani wyliczonej marży (6 668 / %)
    const offerWithMarginsOnly = mergeOfferPrivateData(
      result.current.salesOffers[0],
      null,
      resolvedMargins,
      { canViewPricing: false, canViewMargins: true }
    );

    const { container, unmount } = render(
      <SalesOffersView
        offers={[offerWithMarginsOnly]}
        catalog={result.current.offerCatalog}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={false}
        canViewOffersMargins={true}
        canEditOffers={true}
        canManageCatalog={false}
        loading={false}
        loadingCatalog={false}
        activeSubView="all"
        onChangeSubView={vi.fn()}
        defaultEmployeeName="Jan Testowy"
        externalCreateTrigger={0}
        onLoadOfferMargins={result.current.fetchOfferMargins}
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

    fireEvent.click(screen.getByText('OF-2A-01'));
    const marginToggle = await waitFor(() =>
      screen.getByRole('checkbox', { name: /Kalkulator marży/i })
    );
    fireEvent.click(marginToggle);

    const marginsOnlyText = normalizeText(container.textContent);
    expect(screen.getByDisplayValue('7777')).toBeTruthy();
    expect(marginsOnlyText).toContain('Koszt zakupu: 15 554,00 zł');
    expect(marginsOnlyText).not.toContain('37 069');
    expect(marginsOnlyText).not.toContain('11 111');
    expect(marginsOnlyText).not.toContain('Marża na sprzęcie');
    expect(marginsOnlyText).not.toContain('6 668');
    unmount();

    // Zapis z samym finance.offers_margins zapisuje privateFinancials/margins i nie nadpisuje privateFinancials/pricing
    await act(async () => {
      await result.current.updateSalesOffer('off-2a-1', {
        ...offerWithMarginsOnly,
        equipmentItems: [{ ...offerWithMarginsOnly.equipmentItems[0], purchasePriceNet: 8000 }],
      });
    });
    expect(
      firestoreMocks.batchWrites.some((w) => w.path === 'salesOffers/off-2a-1/privateFinancials/margins')
    ).toBe(true);
    expect(
      firestoreMocks.batchWrites.some((w) => w.path === 'salesOffers/off-2a-1/privateFinancials/pricing')
    ).toBe(false);

    // Dopiero przy OBU uprawnieniach (finance.offers_pricing && finance.offers_margins) wyświetlana jest wyliczona marża (6 668,00 zł / 30.0%)
    const bothView = render(
      <SalesOffersView
        offers={[FICTIONAL_FULL_OFFER]}
        catalog={FICTIONAL_CATALOG_FULL}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={true}
        canViewOffersMargins={true}
        canEditOffers={true}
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
    fireEvent.click(screen.getByText('OF-2A-01'));
    fireEvent.click(screen.getByRole('checkbox', { name: /Kalkulator marży/i }));
    const bothText = normalizeText(bothView.container.textContent);
    expect(bothText).toContain('Koszt zakupu: 15 554,00 zł');
    expect(bothText).toContain('Marża na sprzęcie: 6 668,00 zł (30%)');
  });

  it('Kryterium 4: deny wygrywa z inną rolą/grantem, prawa finansowe nie otwierają modułu bez sales.view, a akcje operacyjne pozostają rozdzielone', async () => {
    // 1. Multi-role union + deny nadpisuje prawo z innej roli
    const multiWithDenyPricing = getEffectivePermissions({
      role: 'sales_pricing_only',
      roles: ['sales_pricing_only', 'sales_margins_only'],
      grants: ['finance.offers_pricing'],
      denies: ['finance.offers_pricing'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(multiWithDenyPricing.canAccessSales).toBe(true);
    expect(multiWithDenyPricing.canViewOffersPricing).toBe(false);
    expect(multiWithDenyPricing.canViewOffersMargins).toBe(true);

    // 2. Same finance.offers_pricing lub finance.offers_margins bez sales.view (np. deny sales.view lub inna rola bez sales.view) NIE daje dostępu do modułu ani finansów
    const finWithoutSalesView = getEffectivePermissions({
      role: 'ops_no_fin',
      roles: ['ops_no_fin'],
      grants: ['finance.offers_pricing', 'finance.offers_margins'],
      denies: ['sales.view'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(finWithoutSalesView.canAccessSales).toBe(false);
    expect(finWithoutSalesView.canViewOffersPricing).toBe(false);
    expect(finWithoutSalesView.canViewOffersMargins).toBe(false);

    // 3. Brak ops.manage_catalog blokuje zapis katalogu w hooku nawet przy aktywnym finance.offers_pricing
    const readOnlyCatalogPerms = getEffectivePermissions({
      role: 'sales_pricing_only',
      roles: ['sales_pricing_only'],
      denies: ['ops.manage_catalog', 'sales.create', 'sales.edit'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    expect(readOnlyCatalogPerms.canViewOffersPricing).toBe(true);
    expect(readOnlyCatalogPerms.canManageCatalog).toBe(false);
    expect(readOnlyCatalogPerms.modules.sales.create).toBe(false);

    const { result } = renderHook(() =>
      useAdminModulesData(MOCK_USER, true, true, 'Jan Testowy', readOnlyCatalogPerms)
    );
    await expect(
      result.current.createOfferCatalogItem({
        category: 'Kamery',
        symbol: 'X-1',
        description: 'Kamera',
        unitPriceNet: 100,
        manufacturer: 'Test',
      })
    ).rejects.toThrow(/Brak uprawnień/i);
    await expect(
      result.current.createSalesOffer({
        ...FICTIONAL_FULL_OFFER,
      })
    ).rejects.toThrow(/Brak uprawnień/i);
  });

  it('Kryterium 5: wydruk PDF (brak 0 zł przy pending_repricing), eksport CSV, rewizje, brak PLN w auditLogs oraz propagacja błędu writeBatch', async () => {
    // 5a. Wydruk bez finance.offers_pricing oraz dla pending_repricing nigdy nie drukuje "0,00 zł" ani kwot
    const noPricingPrint = render(
      <SalesOfferPrintDocument offer={FICTIONAL_FULL_OFFER} canViewPricing={false} />
    );
    const noPricingText = normalizeText(noPricingPrint.container.textContent);
    expect(noPricingText).toContain('SPECYFIKACJA TECHNICZNA');
    expect(noPricingText).toContain('CAM-2A-4MP');
    expect(noPricingText).not.toContain('0,00 zł');
    expect(noPricingText).not.toContain('37 069');
    expect(noPricingText).not.toContain('11 111');
    noPricingPrint.unmount();

    const pendingPrint = render(
      <SalesOfferPrintDocument
        offer={{ ...FICTIONAL_FULL_OFFER, pricingStatus: 'pending_repricing' }}
        canViewPricing={true}
        pricingPending={true}
      />
    );
    const pendingPrintText = normalizeText(pendingPrint.container.textContent);
    expect(pendingPrintText).toContain('SPECYFIKACJA TECHNICZNA');
    expect(pendingPrintText).toContain('Dokument techniczny — oczekuje na aktualizację wyceny handlowej');
    expect(pendingPrintText).not.toContain('0,00 zł');
    expect(pendingPrintText).not.toContain('37 069');
    pendingPrint.unmount();

    // 5b. Eksport CSV z i bez uprawnień cenowych oraz z flagą pending_repricing
    const csvNoPricing = buildOfferCsvExport(FICTIONAL_FULL_OFFER, { canViewPricing: false });
    expect(csvNoPricing).toContain('CAM-2A-4MP');
    expect(csvNoPricing).not.toContain('37069');
    expect(csvNoPricing).not.toContain('11111');
    expect(csvNoPricing).not.toContain('7777');

    const csvPending = buildOfferCsvExport(
      { ...FICTIONAL_FULL_OFFER, pricingStatus: 'pending_repricing' },
      { canViewPricing: true }
    );
    expect(csvPending).toContain('Wymaga aktualizacji cen po zmianie zakresu');

    // 5c. Brak PLN w nowych logach audytu + redakcja historycznych wpisów w SettingsView
    const fullPerms = getEffectivePermissions({
      role: 'sales_both',
      roles: ['sales_both'],
      roleMatrix: DYNAMIC_MATRIX_2A,
    });
    const { result } = renderHook(() =>
      useAdminModulesData(MOCK_USER, true, true, 'Jan Testowy', fullPerms)
    );
    await act(async () => {
      await result.current.createSalesOffer({ ...FICTIONAL_FULL_OFFER });
      await result.current.createOfferCatalogItem({
        category: 'Kamery IP',
        symbol: 'CAT-AUDIT-1',
        description: 'Kamera testowa',
        unitPriceNet: 14999,
        manufacturer: 'FikcyjnyTech',
      });
    });
    expect(auditMock.recordAuditEvent).toHaveBeenCalled();
    for (const call of auditMock.recordAuditEvent.mock.calls) {
      const payload = call[1] as { summary: string; entityLabel: string };
      expect(payload.summary).not.toMatch(/37\s*069|37069|14\s*999|14999|11\s*111|7\s*777|zł|PLN/);
      expect(payload.entityLabel).not.toMatch(/37\s*069|14\s*999|zł|PLN/);
    }

    const legacyAudit: AuditLogEntry[] = [
      {
        id: 'aud-legacy-1',
        actorUid: 'uid-admin',
        actorEmail: 'admin@add.pl',
        actorName: 'Admin',
        module: 'offers',
        action: 'update',
        entityId: 'off-2a-1',
        entityLabel: 'OF-2A-01',
        summary: 'Zaktualizowano ofertę OF-2A-01 — suma netto 37 069,00 zł (katalog 14 999 zł).',
      },
    ];
    const settingsRender = render(
      <SettingsView
        profile={null}
        userUid="uid-aud"
        userEmail="aud@add.pl"
        isAdmin={false}
        canViewAudit={true}
        canViewOffersPricing={false}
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
        auditLogs={legacyAudit}
        loadingAuditLogs={false}
      />
    );
    fireEvent.click(screen.getByRole('tab', { name: /Dziennik zmian/i }));
    const auditText = normalizeText(settingsRender.container.textContent);
    expect(auditText).toContain('OF-2A-01');
    expect(auditText).toContain('[kwota ukryta]');
    expect(auditText).not.toContain('37 069');
    expect(auditText).not.toContain('14 999');

    // 5d. Błąd atomowego writeBatch nie może znikać po cichu
    firestoreMocks.setCommitFailure(true, new Error('permission-denied: batch failed'));
    await expect(
      result.current.createSalesOffer({ ...FICTIONAL_FULL_OFFER })
    ).rejects.toThrow(/permission-denied/i);
  });

  it('Kryterium 6: niezmigrowane dokumenty z surowymi polami kwotowymi są blokowane przed ujawnieniem i poprawnie rozdzielane przez migrator', () => {
    const legacyRawOffer = {
      id: 'off-legacy-raw',
      ...FICTIONAL_CLEAN_OFFER_RAW,
      installationMaterialsNet: 3333,
      cablingWorkNet: 4444,
      equipmentTotalNet: 22222,
      totalNet: 37069,
      equipmentItems: [
        {
          id: 'leg-1',
          category: 'Kamery IP',
          symbol: 'LEG-4MP',
          description: 'Kamera legacy',
          quantity: 2,
          unitPriceNet: 11111,
          purchasePriceNet: 7777,
        },
      ],
    } as unknown as SalesOffer;

    // 6a. Helper fail-closed nawet przy dostaniu surowego obiektu legacy z parent doc
    const mergedForOps = mergeOfferPrivateData(legacyRawOffer, null, null, {
      canViewPricing: false,
      canViewMargins: false,
    });
    expect(mergedForOps.totalNet).toBe(0);
    expect(mergedForOps.equipmentTotalNet).toBe(0);
    expect(mergedForOps.equipmentItems[0].unitPriceNet).toBe(0);
    expect(mergedForOps.equipmentItems[0].purchasePriceNet).toBeUndefined();

    const mergedForMarginsOnly = mergeOfferPrivateData(
      legacyRawOffer,
      FICTIONAL_PRICING_SUBDOC,
      { ownerId: 'uid-seed', offerId: 'off-legacy-raw', purchaseCostsMap: { 'leg-1': 7777 } },
      { canViewPricing: false, canViewMargins: true }
    );
    expect(mergedForMarginsOnly.totalNet).toBe(0);
    expect(mergedForMarginsOnly.equipmentItems[0].unitPriceNet).toBe(0);
    expect(mergedForMarginsOnly.equipmentItems[0].purchasePriceNet).toBe(7777);

    const legacyCatalogMerged = mergeCatalogPrivatePricing(
      { id: 'cat-leg', ...FICTIONAL_CATALOG_RAW, unitPriceNet: 14999 } as OfferCatalogItem,
      { ownerId: 'uid-seed', itemId: 'cat-leg', unitPriceNet: 14999 },
      false
    );
    expect(legacyCatalogMerged.unitPriceNet).toBe(0);

    // 6b. Migrator rozdziela surowe pola z equipmentItems oraz offerCatalog na pricing i margins
    const pricingIsolated = isolateFinancialFields(
      legacyRawOffer as unknown as Record<string, unknown>,
      'pricing'
    );
    expect(JSON.stringify(pricingIsolated.operational)).not.toContain('37069');
    expect(JSON.stringify(pricingIsolated.operational)).not.toContain('11111');
    expect(JSON.stringify(pricingIsolated.operational)).not.toContain('7777');
    expect(pricingIsolated.financial.unitPricesByItemId).toEqual({ 'leg-1': 11111 });

    const migration = executeFinancialMigration(
      [
        {
          id: 'off-legacy-raw',
          collection: 'salesOffers',
          data: legacyRawOffer as unknown as Record<string, unknown>,
        },
        {
          id: 'cat-legacy-raw',
          collection: 'offerCatalog',
          data: { ...FICTIONAL_CATALOG_RAW, unitPriceNet: 14999 },
        },
      ],
      { dryRun: true }
    );
    expect(migration.status).toBe('SUCCESS');
    expect(migration.migratedCount).toBe(2);
    expect(migration.migratedPayloads.map((p) => p.targetPath)).toEqual([
      'salesOffers/off-legacy-raw/privateFinancials/pricing',
      'salesOffers/off-legacy-raw/privateFinancials/margins',
      'offerCatalog/cat-legacy-raw/privateFinancials/pricing',
    ]);
    const migratedCatalogPayload = migration.migratedPayloads[2];
    expect(migratedCatalogPayload.operationalPayload.unitPriceNet).toBeUndefined();
    expect(migratedCatalogPayload.financialPayload.unitPriceNet).toBe(14999);
  });
});
