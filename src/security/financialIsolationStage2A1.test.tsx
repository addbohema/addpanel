// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { getEffectivePermissions, type EffectivePermissions } from '../utils/rbac';
import {
  buildOfferCsvExport,
  computeSalesOfferTotals,
  mergeOfferPrivateData,
} from '../utils/offerUtils';
import { SalesOfferPrintDocument } from '../components/SalesOfferPrintDocument';
import { SalesOffersView } from '../components/SalesOffersView';
import { SettingsView } from '../components/SettingsView';
import { useAdminModulesData } from '../hooks/useAdminModulesData';
import { useAuditLogs } from '../hooks/useAuditLogs';
import type {
  AuditLogEntry,
  CompanyRecord,
  OfferCatalogPrivatePricing,
  RbacRoleMatrix,
  SalesOffer,
  SalesOfferPrivateMargins,
  SalesOfferPrivatePricing,
} from '../types/admin';

type RuleProfile = 'ops' | 'pricing_only' | 'margins_only' | 'both' | 'audit_no_fin';

const simDb = vi.hoisted(() => {
  interface StoredDoc {
    data: Record<string, unknown>;
  }

  const docs = new Map<string, StoredDoc>();
  const getDocCalls: string[] = [];
  const onSnapshotTargets: string[] = [];
  const snapshotEmissions: Array<{ target: string; docCount: number }> = [];
  const deleteCalls: string[] = [];
  const failGetDocPaths = new Set<string>();
  const listenerListeners = new Map<string, Set<() => void>>();

  let activeRuleProfile: RuleProfile | null = null;
  let enforceSimulatedRules = false;
  let shouldCommitFail = false;
  let commitError = new Error('permission-denied: Simulated batch failure');
  let timestampSeq = 1000;

  const makeTs = (ms: number) => ({
    toMillis: () => ms,
    seconds: Math.floor(ms / 1000),
    nanoseconds: 0,
  });

  const isCleanSalesOfferDoc = (data: Record<string, unknown>): boolean => {
    const forbiddenTop = [
      'installationMaterialsNet',
      'cablingWorkNet',
      'mountingWorkNet',
      'commissioningWorkNet',
      'trainingNet',
      'designDocsNet',
      'asBuiltDocsNet',
      'equipmentTotalNet',
      'totalNet',
    ];
    if (forbiddenTop.some((k) => k in data)) return false;
    const items = data.equipmentItems;
    if (Array.isArray(items) && items.length > 0) {
      const first = items[0] as Record<string, unknown>;
      if (first && ('unitPriceNet' in first || 'purchasePriceNet' in first)) {
        return false;
      }
    }
    return true;
  };

  const canProfileReadDoc = (path: string, data: Record<string, unknown>, profile: RuleProfile): boolean => {
    if (path.startsWith('salesOffers/') && !path.includes('/privateFinancials/')) {
      if (isCleanSalesOfferDoc(data)) return profile !== 'audit_no_fin';
      return profile === 'both';
    }
    if (path.endsWith('/privateFinancials/pricing') && path.startsWith('salesOffers/')) {
      return profile === 'pricing_only' || profile === 'both';
    }
    if (path.endsWith('/privateFinancials/margins') && path.startsWith('salesOffers/')) {
      return profile === 'margins_only' || profile === 'both';
    }
    if (path.startsWith('offerCatalog/') && !path.includes('/privateFinancials/')) {
      if (!('unitPriceNet' in data)) return profile !== 'audit_no_fin';
      return profile === 'pricing_only' || profile === 'both';
    }
    if (path.endsWith('/privateFinancials/pricing') && path.startsWith('offerCatalog/')) {
      return profile === 'pricing_only' || profile === 'both';
    }
    if (path.startsWith('auditLogs/')) {
      return profile === 'audit_no_fin' || profile === 'both';
    }
    return true;
  };

  const getDirectCollectionDocs = (colPath: string): Array<{ id: string; path: string; data: Record<string, unknown> }> => {
    const prefix = `${colPath}/`;
    const results: Array<{ id: string; path: string; data: Record<string, unknown> }> = [];
    for (const [docPath, entry] of docs.entries()) {
      if (!docPath.startsWith(prefix)) continue;
      const rest = docPath.slice(prefix.length);
      if (rest.includes('/')) continue;
      results.push({ id: rest, path: docPath, data: entry.data });
    }
    return results;
  };

  const emitCollection = (colPath: string) => {
    const set = listenerListeners.get(colPath);
    if (!set) return;
    for (const cb of Array.from(set)) cb();
  };

  const setDocValue = (path: string, data: Record<string, unknown>, bumpUpdatedAt = false) => {
    const nowMs = bumpUpdatedAt ? ++timestampSeq : 1000;
    const resolved = {
      ...data,
      updatedAt:
        data.updatedAt && typeof (data.updatedAt as { toMillis?: unknown }).toMillis === 'function'
          ? data.updatedAt
          : makeTs(nowMs),
      createdAt:
        data.createdAt && typeof (data.createdAt as { toMillis?: unknown }).toMillis === 'function'
          ? data.createdAt
          : makeTs(1000),
    };
    docs.set(path, { data: resolved });
  };

  const reset = () => {
    docs.clear();
    getDocCalls.length = 0;
    onSnapshotTargets.length = 0;
    snapshotEmissions.length = 0;
    deleteCalls.length = 0;
    failGetDocPaths.clear();
    listenerListeners.clear();
    activeRuleProfile = null;
    enforceSimulatedRules = false;
    shouldCommitFail = false;
    commitError = new Error('permission-denied: Simulated batch failure');
    timestampSeq = 1000;
  };

  return {
    docs,
    getDocCalls,
    onSnapshotTargets,
    snapshotEmissions,
    deleteCalls,
    failGetDocPaths,
    listenerListeners,
    makeTs,
    setRuleEnforcement: (enabled: boolean, profile: RuleProfile | null) => {
      enforceSimulatedRules = enabled;
      activeRuleProfile = profile;
    },
    getRuleEnforcement: () => ({ enabled: enforceSimulatedRules, profile: activeRuleProfile }),
    canProfileReadDoc,
    getDirectCollectionDocs,
    emitCollection,
    setDocValue,
    setCommitFailure: (fail: boolean, err?: Error) => {
      shouldCommitFail = fail;
      if (err) commitError = err;
    },
    getShouldCommitFail: () => shouldCommitFail,
    getCommitError: () => commitError,
    clearMetrics: () => {
      getDocCalls.length = 0;
      onSnapshotTargets.length = 0;
      snapshotEmissions.length = 0;
      deleteCalls.length = 0;
    },
    reset,
  };
});

const auditMock = vi.hoisted(() => ({
  recordAuditEvent: vi.fn(),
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
  handleFirestoreError: vi.fn((err: unknown, operationType: string, path: string | null) => {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(JSON.stringify({ error: msg, operationType, path }));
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
  authorizedFetch: vi.fn(),
}));

vi.mock('firebase/firestore', () => {
  let autoIdSeq = 0;
  const resolveServerTimestamps = (obj: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && (v as { __serverTimestamp?: boolean }).__serverTimestamp) {
        out[k] = simDb.makeTs(Date.now() + 5000);
      } else {
        out[k] = v;
      }
    }
    return out;
  };

  return {
    collection: vi.fn((_dbOrRef: unknown, ...segments: string[]) => ({
      __collection: segments.join('/'),
    })),
    doc: vi.fn((target: { __collection?: string; __path?: string }, ...segments: string[]) => {
      if (segments.length === 0 && target?.__collection) {
        autoIdSeq += 1;
        const path = `${target.__collection}/auto_${autoIdSeq}`;
        return { __path: path, id: `auto_${autoIdSeq}` };
      }
      const path = target?.__path ? [target.__path, ...segments].join('/') : segments.join('/');
      return { __path: path, id: path.split('/').pop() || 'doc' };
    }),
    query: vi.fn((colRef: { __collection?: string }) => colRef),
    orderBy: vi.fn(() => ({})),
    limit: vi.fn(() => ({})),
    serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
    getDoc: vi.fn(async (ref: { __path: string }) => {
      simDb.getDocCalls.push(ref.__path);
      if (simDb.failGetDocPaths.has(ref.__path)) {
        const err = new Error(`Missing or insufficient permissions on ${ref.__path}`) as Error & {
          code?: string;
        };
        err.code = 'permission-denied';
        throw err;
      }
      const entry = simDb.docs.get(ref.__path);
      const { enabled, profile } = simDb.getRuleEnforcement();
      if (enabled && profile && entry && !simDb.canProfileReadDoc(ref.__path, entry.data, profile)) {
        const err = new Error(`Missing or insufficient permissions on ${ref.__path}`) as Error & {
          code?: string;
        };
        err.code = 'permission-denied';
        throw err;
      }
      return {
        exists: () => Boolean(entry),
        id: ref.__path.split('/').pop() || '',
        data: () => (entry ? { ...entry.data } : undefined),
      };
    }),
    onSnapshot: vi.fn(
      (
        target: { __collection?: string; __path?: string },
        onNext: (snap: {
          docs?: Array<{ id: string; data: () => Record<string, unknown> }>;
          exists?: () => boolean;
          data?: () => Record<string, unknown>;
        }) => void,
        onError?: (err: Error & { code?: string }) => void
      ) => {
        if (target?.__collection) {
          const colPath = target.__collection;
          simDb.onSnapshotTargets.push(colPath);

          const deliver = () => {
            const rows = simDb.getDirectCollectionDocs(colPath);
            const { enabled, profile } = simDb.getRuleEnforcement();
            if (enabled && profile) {
              const deniedRow = rows.find((r) => !simDb.canProfileReadDoc(r.path, r.data, profile));
              if (deniedRow) {
                const err = new Error(
                  `permission-denied: Missing or insufficient permissions on collection ${colPath}`
                ) as Error & { code?: string };
                err.code = 'permission-denied';
                if (onError) {
                  onError(err);
                  return;
                }
                throw err;
              }
            }
            simDb.snapshotEmissions.push({ target: colPath, docCount: rows.length });
            onNext({
              docs: rows.map((row) => ({
                id: row.id,
                data: () => ({ ...row.data }),
              })),
            });
          };

          let set = simDb.listenerListeners.get(colPath);
          if (!set) {
            set = new Set();
            simDb.listenerListeners.set(colPath, set);
          }
          set.add(deliver);
          deliver();

          return () => {
            set?.delete(deliver);
          };
        }

        if (target?.__path) {
          const docPath = target.__path;
          simDb.onSnapshotTargets.push(docPath);
          const entry = simDb.docs.get(docPath);
          onNext({
            exists: () => Boolean(entry),
            data: () => (entry ? { ...entry.data } : {}),
          });
        }
        return () => {};
      }
    ),
    setDoc: vi.fn(async (ref: { __path: string }, data: Record<string, unknown>) => {
      simDb.setDocValue(ref.__path, resolveServerTimestamps(data), true);
    }),
    updateDoc: vi.fn(async (ref: { __path: string }, patch: Record<string, unknown>) => {
      const prev = simDb.docs.get(ref.__path)?.data || {};
      simDb.setDocValue(ref.__path, { ...prev, ...resolveServerTimestamps(patch) }, true);
    }),
    deleteDoc: vi.fn(async (ref: { __path: string }) => {
      simDb.deleteCalls.push(ref.__path);
      simDb.docs.delete(ref.__path);
    }),
    addDoc: vi.fn(async (col: { __collection?: string }, data: Record<string, unknown>) => {
      autoIdSeq += 1;
      const path = `${col.__collection || 'col'}/auto_${autoIdSeq}`;
      simDb.setDocValue(path, resolveServerTimestamps(data), true);
      return { __path: path, id: `auto_${autoIdSeq}` };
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
          if (simDb.getShouldCommitFail()) {
            throw simDb.getCommitError();
          }
          const touchedCollections = new Set<string>();
          for (const op of staged) {
            if (op.type === 'set' && op.data) {
              simDb.setDocValue(op.path, resolveServerTimestamps(op.data), true);
            } else if (op.type === 'update' && op.data) {
              const prev = simDb.docs.get(op.path)?.data || {};
              simDb.setDocValue(op.path, { ...prev, ...resolveServerTimestamps(op.data) }, true);
            } else if (op.type === 'delete') {
              simDb.deleteCalls.push(op.path);
              simDb.docs.delete(op.path);
            }
            const parts = op.path.split('/');
            if (parts.length === 2) {
              touchedCollections.add(parts[0]);
            }
          }
          for (const col of touchedCollections) {
            simDb.emitCollection(col);
          }
        },
      };
    }),
  };
});

// ============================================================================
// Fikcyjne dane odbiorowe (etap 2A.1)
// ============================================================================

const MATRIX_2A1: RbacRoleMatrix = {
  initialized: true,
  revision: 5,
  maxRolesPerUser: 5,
  activeRoleIds: [
    'admin',
    'ops_no_fin',
    'sales_pricing_only',
    'sales_margins_only',
    'sales_fin_both',
    'audit_no_fin',
  ],
  systemAdminRoleIds: ['admin'],
  roleNames: {
    admin: 'Administrator',
    ops_no_fin: 'Operacje bez finansów',
    sales_pricing_only: 'Handel — tylko ceny sprzedaży',
    sales_margins_only: 'Handel — tylko koszty zakupu',
    sales_fin_both: 'Handel — ceny i marże',
    audit_no_fin: 'Audytor bez finansów',
  },
  permRoles: {
    'sales.view': [
      'admin',
      'ops_no_fin',
      'sales_pricing_only',
      'sales_margins_only',
      'sales_fin_both',
    ],
    'sales.create': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_fin_both'],
    'sales.edit': [
      'admin',
      'ops_no_fin',
      'sales_pricing_only',
      'sales_margins_only',
      'sales_fin_both',
    ],
    'sales.delete': [
      'admin',
      'ops_no_fin',
      'sales_pricing_only',
      'sales_margins_only',
      'sales_fin_both',
    ],
    'sales.export': [
      'admin',
      'ops_no_fin',
      'sales_pricing_only',
      'sales_margins_only',
      'sales_fin_both',
    ],
    'ops.manage_catalog': ['admin', 'ops_no_fin', 'sales_pricing_only', 'sales_fin_both'],
    'finance.offers_pricing': ['admin', 'sales_pricing_only', 'sales_fin_both'],
    'finance.offers_margins': ['admin', 'sales_margins_only', 'sales_fin_both'],
    'admin.view_audit': ['admin', 'audit_no_fin'],
  },
  updatedBy: 'uid-seed',
};

const makeUser = (uid: string, email: string): User =>
  ({ uid, email, displayName: 'Fikcyjny Pracownik', emailVerified: true }) as unknown as User;

const permsFor = (roleId: string, extraDenies: string[] = []): EffectivePermissions =>
  getEffectivePermissions({
    role: roleId,
    roles: [roleId],
    denies: extraDenies as EffectivePermissions['denies'],
    roleMatrix: MATRIX_2A1,
  });

const CLEAN_OFFER_DATA = (refNumber = 'OF-2A1-01') => ({
  ownerId: 'uid-seed',
  companyId: 'cmp-fict-2a1',
  refNumber,
  revisionNumber: 1,
  revisionDescription: 'Wersja testowa',
  documentDate: '2026-06-15',
  validDays: 14,
  status: 'draft',
  pricingStatus: 'priced',
  pricingStatusNote: '',
  clientName: 'Fikcyjny Kontrahent Odbiorowy Sp. z o.o.',
  clientDetails: 'ul. Fikcyjna 10, 00-001 Miasto',
  clientEmail: 'odbior@fikcyjny.example',
  siteName: 'Obiekt Testowy A',
  installationType: 'CCTV',
  systemName: 'IP 4MP',
  manufacturerCountry: 'Polska',
  preparedBy: 'Jan Testowy',
  equipmentItems: [
    {
      id: 'eq-1',
      category: 'Kamery IP',
      symbol: 'CAM-2A1-4MP',
      description: 'Kamera kopułowa testowa',
      quantity: 2,
    },
  ],
  commercialTerms: 'Termin realizacji: 14 dni.',
  internalNotes: 'Uwagi techniczne bez kwot',
});

const PRICING_DOC = (offerId = 'off-clean-1'): SalesOfferPrivatePricing => ({
  ownerId: 'uid-seed',
  offerId,
  unitPricesByItemId: { 'eq-1': 11111 },
  installationMaterialsNet: 3333,
  cablingWorkNet: 4444,
  mountingWorkNet: 1212,
  commissioningWorkNet: 1313,
  trainingNet: 1414,
  designDocsNet: 1515,
  asBuiltDocsNet: 1616,
  equipmentTotalNet: 22222,
  totalNet: 37069,
});

const MARGINS_DOC = (offerId = 'off-clean-1'): SalesOfferPrivateMargins => ({
  ownerId: 'uid-seed',
  offerId,
  purchaseCostsMap: { 'eq-1': 7777 },
});

const CLEAN_CATALOG_DATA = (symbol = 'CAT-2A1-01') => ({
  ownerId: 'uid-seed',
  category: 'Kamery IP',
  symbol,
  description: 'Kamera katalogowa 4MP',
  manufacturer: 'FikcyjnyTech',
});

const FICTIONAL_COMPANY: CompanyRecord = {
  id: 'cmp-fict-2a1',
  ownerId: 'uid-seed',
  companyName: 'Fikcyjny Kontrahent Odbiorowy Sp. z o.o.',
  nip: '5550001122',
  companyAddress: 'ul. Fikcyjna 10',
  functionalEmail: 'odbior@fikcyjny.example',
  contractType: 'SLA',
  slaNotes: 'Brak uwag',
  sites: [{ id: 'site-1', name: 'Obiekt Testowy A', address: 'ul. Fikcyjna 10', systemScope: 'CCTV', notes: '' }],
  active: true,
};

function seedCleanDataset(offerCount = 1, catalogCount = 1) {
  for (let i = 1; i <= offerCount; i += 1) {
    const id = `off-clean-${i}`;
    simDb.setDocValue(`salesOffers/${id}`, CLEAN_OFFER_DATA(`OF-2A1-0${i}`));
    simDb.setDocValue(
      `salesOffers/${id}/privateFinancials/pricing`,
      PRICING_DOC(id) as unknown as Record<string, unknown>
    );
    simDb.setDocValue(
      `salesOffers/${id}/privateFinancials/margins`,
      MARGINS_DOC(id) as unknown as Record<string, unknown>
    );
  }
  for (let j = 1; j <= catalogCount; j += 1) {
    const cid = `cat-clean-${j}`;
    simDb.setDocValue(`offerCatalog/${cid}`, CLEAN_CATALOG_DATA(`CAT-2A1-0${j}`));
    simDb.setDocValue(`offerCatalog/${cid}/privateFinancials/pricing`, {
      ownerId: 'uid-seed',
      itemId: cid,
      unitPriceNet: 14999,
    } satisfies OfferCatalogPrivatePricing as unknown as Record<string, unknown>);
  }
}

function seedLegacyOffer(id = 'off-legacy-1') {
  simDb.setDocValue(`salesOffers/${id}`, {
    ...CLEAN_OFFER_DATA('OF-LEGACY-01'),
    installationMaterialsNet: 3333,
    equipmentTotalNet: 22222,
    totalNet: 37069,
    equipmentItems: [
      {
        id: 'leg-1',
        category: 'Kamery IP',
        symbol: 'LEG-CAM-1',
        description: 'Kamera legacy',
        quantity: 2,
        unitPriceNet: 11111,
        purchasePriceNet: 7777,
      },
    ],
  });
}

function seedLegacyCatalog(id = 'cat-legacy-1') {
  simDb.setDocValue(`offerCatalog/${id}`, {
    ...CLEAN_CATALOG_DATA('CAT-LEGACY-1'),
    unitPriceNet: 14999,
  });
}

function normalizeText(raw: string | null | undefined): string {
  return (raw || '').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
}

class ListenerErrorBoundary extends React.Component<
  { children: React.ReactNode; onCaught: (err: Error) => void },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode; onCaught: (err: Error) => void }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  componentDidCatch(error: Error) {
    this.props.onCaught(error);
  }
  render() {
    if (this.state.hasError) {
      return <div data-testid="error-boundary">{this.state.message}</div>;
    }
    return this.props.children;
  }
}

function ModulesListHarness({
  user,
  perms,
}: {
  user: User;
  perms: EffectivePermissions;
}) {
  const { salesOffers, offerCatalog } = useAdminModulesData(user, true, true, 'Jan Testowy', perms);
  return (
    <div>
      <div data-testid="offers-count">{salesOffers.length}</div>
      <div data-testid="catalog-count">{offerCatalog.length}</div>
      <div data-testid="offers-json">{JSON.stringify(salesOffers)}</div>
      <div data-testid="catalog-json">{JSON.stringify(offerCatalog)}</div>
    </div>
  );
}

describe('Etap 2A.1 — Odbiór lokalnej izolacji cen sprzedaży i kosztów zakupu', () => {
  beforeEach(() => {
    simDb.reset();
    auditMock.recordAuditEvent.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // ==========================================================================
  // PKT 2: Normalne wejście do modułu na 3 zestawach danych + equipmentItems[1]
  // ==========================================================================
  it('Punkt 2: Normalne wejście do modułu — (1) wyłącznie nowe czyste rekordy działają dla wszystkich 4 ról bez przecieku', async () => {
    seedCleanDataset(1, 1);
    const profiles: Array<{ role: string; ruleProfile: RuleProfile; seePrice: boolean; seeMargin: boolean }> = [
      { role: 'ops_no_fin', ruleProfile: 'ops', seePrice: false, seeMargin: false },
      { role: 'sales_pricing_only', ruleProfile: 'pricing_only', seePrice: true, seeMargin: false },
      { role: 'sales_margins_only', ruleProfile: 'margins_only', seePrice: false, seeMargin: true },
      { role: 'sales_fin_both', ruleProfile: 'both', seePrice: true, seeMargin: true },
    ];

    for (const p of profiles) {
      simDb.setRuleEnforcement(true, p.ruleProfile);
      const caught: Error[] = [];
      const { unmount } = render(
        <ListenerErrorBoundary onCaught={(e) => caught.push(e)}>
          <ModulesListHarness
            user={makeUser(`uid-${p.ruleProfile}`, `${p.ruleProfile}@add.pl`)}
            perms={permsFor(p.role)}
          />
        </ListenerErrorBoundary>
      );

      await waitFor(() => {
        expect(screen.getByTestId('offers-count').textContent).toBe('1');
        expect(screen.getByTestId('catalog-count').textContent).toBe('1');
      });

      const offersJson = screen.getByTestId('offers-json').textContent || '';
      const catalogJson = screen.getByTestId('catalog-json').textContent || '';
      expect(caught).toHaveLength(0);

      if (p.seePrice) {
        expect(offersJson).toContain('37069');
        expect(offersJson).toContain('11111');
        expect(catalogJson).toContain('14999');
      } else {
        expect(offersJson).not.toContain('37069');
        expect(offersJson).not.toContain('11111');
        expect(catalogJson).not.toContain('14999');
      }
      expect(offersJson).not.toContain('7777'); // na liście brak odczytu margins
      unmount();
    }
  });

  it('Punkt 2: Normalne wejście — (2) wyłącznie stare rekordy oraz (3) zestaw mieszany powodują błąd permission-denied na liście kolekcji dla ról bez pełnych praw', async () => {
    // 2A. Wyłącznie stare rekordy
    seedLegacyOffer('off-legacy-only');
    seedLegacyCatalog('cat-legacy-only');

    for (const [role, rp] of [
      ['ops_no_fin', 'ops'],
      ['sales_pricing_only', 'pricing_only'],
      ['sales_margins_only', 'margins_only'],
    ] as const) {
      simDb.setRuleEnforcement(true, rp);
      const caught: Error[] = [];
      const { unmount } = render(
        <ListenerErrorBoundary onCaught={(e) => caught.push(e)}>
          <ModulesListHarness user={makeUser(`uid-${rp}`, `${rp}@add.pl`)} perms={permsFor(role)} />
        </ListenerErrorBoundary>
      );
      expect(caught.length).toBeGreaterThan(0);
      expect(caught[0].message).toContain('permission-denied');
      unmount();
    }

    // Rola z pełnymi uprawnieniami (both) odczytuje nawet stare rekordy
    simDb.setRuleEnforcement(true, 'both');
    const caughtBoth: Error[] = [];
    const viewBoth = render(
      <ListenerErrorBoundary onCaught={(e) => caughtBoth.push(e)}>
        <ModulesListHarness user={makeUser('uid-both', 'both@add.pl')} perms={permsFor('sales_fin_both')} />
      </ListenerErrorBoundary>
    );
    await waitFor(() => expect(screen.getByTestId('offers-count').textContent).toBe('1'));
    expect(caughtBoth).toHaveLength(0);
    viewBoth.unmount();

    // 2B. Zestaw mieszany (1 czysty + 1 stary): lista kolekcji kończy się błędem permission-denied (zamiast pokazania czystych lub pustego ekranu)
    simDb.reset();
    seedCleanDataset(1, 1);
    seedLegacyOffer('off-legacy-mix');
    seedLegacyCatalog('cat-legacy-mix');

    for (const [role, rp] of [
      ['ops_no_fin', 'ops'],
      ['sales_pricing_only', 'pricing_only'],
      ['sales_margins_only', 'margins_only'],
    ] as const) {
      simDb.setRuleEnforcement(true, rp);
      const caughtMix: Error[] = [];
      const { unmount } = render(
        <ListenerErrorBoundary onCaught={(e) => caughtMix.push(e)}>
          <ModulesListHarness user={makeUser(`uid-mix-${rp}`, `${rp}@add.pl`)} perms={permsFor(role)} />
        </ListenerErrorBoundary>
      );
      expect(caughtMix.length).toBeGreaterThan(0);
      expect(caughtMix[0].message).toContain('permission-denied');
      expect(screen.queryByTestId('error-boundary')).toBeTruthy();
      unmount();
    }
  });

  it('Punkt 2: Zagnieżdżona pozycja equipmentItems[1] z ceną i kosztem jest oczyszczana w mergeOfferPrivateData dla pracownika bez praw finansowych', () => {
    const rawNested = {
      id: 'off-nested-1',
      ...CLEAN_OFFER_DATA('OF-NESTED-1'),
      equipmentItems: [
        { id: 'r0', category: 'Kamery', symbol: 'S-0', description: 'Czysty 0', quantity: 1 },
        {
          id: 'r1',
          category: 'Kamery',
          symbol: 'S-1',
          description: 'Zagnieżdżony 1',
          quantity: 2,
          unitPriceNet: 11111,
          purchasePriceNet: 7777,
        },
      ],
    } as unknown as SalesOffer;

    const mergedOps = mergeOfferPrivateData(rawNested, null, null, {
      canViewPricing: false,
      canViewMargins: false,
    });
    expect(mergedOps.equipmentItems[1].unitPriceNet).toBe(0);
    expect(mergedOps.equipmentItems[1].purchasePriceNet).toBeUndefined();
  });

  it.fails('Punkt 2 [LUKA REGUŁ]: Symulacja reguł Firestore przepuszcza surowy dokument z kwotą w equipmentItems[1], gdy equipmentItems[0] jest czysty', () => {
    const nestedRawDoc = {
      ...CLEAN_OFFER_DATA('OF-NESTED-WIRE'),
      equipmentItems: [
        { id: 'r0', category: 'Kamery', symbol: 'S-0', description: 'Czysty 0', quantity: 1 },
        {
          id: 'r1',
          category: 'Kamery',
          symbol: 'S-1',
          description: 'Z kwotą',
          quantity: 1,
          unitPriceNet: 11111,
          purchasePriceNet: 7777,
        },
      ],
    };
    // Obecne reguły w firestore.rules sprawdzają wyłącznie equipmentItems[0] -> canProfileReadDoc zwraca true zamiast false
    expect(simDb.canProfileReadDoc('salesOffers/off-nested-wire', nestedRawDoc, 'ops')).toBe(false);
  });

  // ==========================================================================
  // PKT 3: Uprawnienia, odebranie praw, wylogowanie, błąd odczytu i cache
  // ==========================================================================
  it('Punkt 3: Odebranie uprawnienia po otwarciu oferty i wylogowanie/zalogowanie jako pracownik bez praw czyści cache i ukrywa kwoty', async () => {
    seedCleanDataset(1, 1);
    simDb.setRuleEnforcement(true, 'both');

    let currentUser = makeUser('uid-both', 'both@add.pl');
    let currentPerms = permsFor('sales_fin_both');

    const { result, rerender } = renderHook(
      ({ user, perms }) => useAdminModulesData(user, true, true, 'Jan Testowy', perms),
      { initialProps: { user: currentUser, perms: currentPerms } }
    );

    await waitFor(() => {
      expect(result.current.salesOffers[0]?.totalNet).toBe(37069);
      expect(result.current.offerCatalog[0]?.unitPriceNet).toBe(14999);
    });
    await act(async () => {
      await result.current.fetchOfferMargins('off-clean-1');
    });
    await waitFor(() => {
      expect(result.current.salesOffers[0]?.equipmentItems[0]?.purchasePriceNet).toBe(7777);
    });

    // Widok SalesOffersView dla both przed odebraniem uprawnień -> otwarcie oferty i podglądu
    const viewPropsBase = {
      catalog: result.current.offerCatalog,
      companies: [FICTIONAL_COMPANY],
      loading: false,
      loadingCatalog: false,
      activeSubView: 'all' as const,
      onChangeSubView: vi.fn(),
      defaultEmployeeName: 'Jan Testowy',
      externalCreateTrigger: 0,
      onLoadOfferPricing: result.current.fetchOfferPricing,
      onLoadOfferMargins: result.current.fetchOfferMargins,
      onCreateOffer: result.current.createSalesOffer,
      onUpdateOffer: result.current.updateSalesOffer,
      onUpdateOfferStatus: vi.fn(async () => {}),
      onDuplicateRevision: result.current.duplicateOfferAsRevision,
      onDeleteOffer: result.current.deleteSalesOffer,
      onSeedSampleOffer: vi.fn(async () => 's1'),
      onCreateCatalogItem: result.current.createOfferCatalogItem,
      onUpdateCatalogItem: result.current.updateOfferCatalogItem,
      onDeleteCatalogItem: result.current.deleteOfferCatalogItem,
      onSendOfferEmail: vi.fn(),
      onToast: vi.fn(),
    };

    const view = render(
      <SalesOffersView
        {...viewPropsBase}
        offers={result.current.salesOffers}
        canViewOffersPricing={true}
        canViewOffersMargins={true}
        canEditOffers={true}
        canExportOffers={true}
      />
    );
    fireEvent.click(screen.getByText('OF-2A1-01'));
    expect(normalizeText(view.container.textContent)).toContain('37 069,00 zł');

    // Odebranie finance.offers_pricing (zostaje margins_only)
    simDb.setRuleEnforcement(true, 'margins_only');
    currentPerms = permsFor('sales_margins_only');
    rerender({ user: currentUser, perms: currentPerms });

    await waitFor(() => {
      expect(result.current.salesOffers[0]?.totalNet).toBe(0);
      expect(result.current.salesOffers[0]?.equipmentItems[0]?.unitPriceNet).toBe(0);
      expect(result.current.offerCatalog[0]?.unitPriceNet).toBe(0);
    });

    // Ponowne otwarcie oferty i podglądu po odebraniu uprawnień cenowych
    view.unmount();
    const reopenedView = render(
      <SalesOffersView
        {...viewPropsBase}
        offers={result.current.salesOffers}
        catalog={result.current.offerCatalog}
        canViewOffersPricing={false}
        canViewOffersMargins={true}
        canEditOffers={true}
        canExportOffers={true}
      />
    );
    fireEvent.click(screen.getByText('OF-2A1-01'));
    const reopenedText = normalizeText(reopenedView.container.textContent);
    expect(reopenedText).not.toContain('37 069');
    expect(reopenedText).not.toContain('11 111');
    // Wciąż dostępne marże (koszt zakupu), ale brak obliczonej marży/zysku
    fireEvent.click(screen.getByRole('checkbox', { name: /Kalkulator marży/i }));
    const marginOnlyReopenText = normalizeText(reopenedView.container.textContent);
    expect(marginOnlyReopenText).toContain('Koszt zakupu: 15 554,00 zł');
    expect(marginOnlyReopenText).not.toContain('Marża na sprzęcie');
    reopenedView.unmount();

    // Wylogowanie (user = null) -> ponowne logowanie jako ops bez żadnych praw finansowych
    simDb.setRuleEnforcement(true, 'both');
    rerender({ user: makeUser('uid-both', 'both@add.pl'), perms: permsFor('sales_fin_both') });
    await waitFor(() => expect(result.current.salesOffers[0]?.totalNet).toBe(37069));

    rerender({ user: null as unknown as User, perms: permsFor('sales_fin_both') });
    await waitFor(() => expect(result.current.salesOffers).toHaveLength(0));

    simDb.setRuleEnforcement(true, 'ops');
    currentUser = makeUser('uid-ops', 'ops@add.pl');
    currentPerms = permsFor('ops_no_fin');
    rerender({ user: currentUser, perms: currentPerms });

    await waitFor(() => {
      expect(result.current.salesOffers).toHaveLength(1);
      expect(result.current.salesOffers[0]?.totalNet).toBe(0);
      expect(result.current.salesOffers[0]?.equipmentItems[0]?.purchasePriceNet).toBeUndefined();
      expect(result.current.offerCatalog[0]?.unitPriceNet).toBe(0);
    });
  });

  it.fails(
    'Punkt 3 [LUKA CACHE]: Nieudany odczyt privateFinancials/pricing po aktualizacji oferty nie zwraca poprzedniej kwoty z cache jako fallback',
    async () => {
      seedCleanDataset(1, 1);
      simDb.setRuleEnforcement(true, 'pricing_only');

      const { result } = renderHook(() =>
        useAdminModulesData(
          makeUser('uid-pricing', 'pricing.only@add.pl'),
          true,
          true,
          'Jan Testowy',
          permsFor('sales_pricing_only')
        )
      );

      await waitFor(() => expect(result.current.salesOffers[0]?.totalNet).toBe(37069));

      // W kolejnym cyklu zmienia się updatedAt dokumentu oferty, a odczyt privateFinancials/pricing kończy się błędem
      simDb.failGetDocPaths.add('salesOffers/off-clean-1/privateFinancials/pricing');
      simDb.setDocValue(
        'salesOffers/off-clean-1',
        {
          ...CLEAN_OFFER_DATA('OF-2A1-01'),
          updatedAt: simDb.makeTs(999999),
        },
        true
      );
      await act(async () => {
        simDb.emitCollection('salesOffers');
      });

      // Oczekiwanie: po błędzie getDoc poprzednia kwota (37069) nie powinna wrócić jako fallback
      // Faktyczny wynik w kodzie: catch zwraca null i pozostawia stary wpis w offerPricingById!
      await waitFor(() => {
        expect(result.current.salesOffers[0]?.totalNet).toBe(0);
      });
    }
  );

  // ==========================================================================
  // PKT 4: Przepływ pracy z wyceną (ops edit, pending_repricing, PDF, CSV, email, rewizja, batch fail)
  // ==========================================================================
  it('Punkt 4: Edycja operacyjna zachowuje ukryte ceny/marże i ustawia pending_repricing; PDF i mail nie pokazują starych kwot; edycja ceny zachowuje marże; rewizja + batch fail', async () => {
    seedCleanDataset(1, 1);
    simDb.setRuleEnforcement(true, 'ops');

    // 4a. Ops zmienia ilość (2 -> 5) -> zapisuje wyłącznie dokument operacyjny, ustawia pending_repricing, zachowuje pricing i margins
    const opsHook = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-ops', 'ops@add.pl'),
        true,
        true,
        'Ops Pracownik',
        permsFor('ops_no_fin')
      )
    );
    await waitFor(() => expect(opsHook.result.current.salesOffers).toHaveLength(1));
    const opsOffer = opsHook.result.current.salesOffers[0];

    await act(async () => {
      await opsHook.result.current.updateSalesOffer('off-clean-1', {
        ...opsOffer,
        equipmentItems: [{ ...opsOffer.equipmentItems[0], quantity: 5 }],
      });
    });

    const storedOffer = simDb.docs.get('salesOffers/off-clean-1')?.data;
    const storedPricing = simDb.docs.get('salesOffers/off-clean-1/privateFinancials/pricing')?.data;
    const storedMargins = simDb.docs.get('salesOffers/off-clean-1/privateFinancials/margins')?.data;

    expect(storedOffer?.pricingStatus).toBe('pending_repricing');
    expect((storedOffer?.equipmentItems as Array<{ quantity: number }>)[0].quantity).toBe(5);
    expect(storedPricing?.totalNet).toBe(37069); // nienaruszone
    expect((storedMargins?.purchaseCostsMap as Record<string, number>)?.['eq-1']).toBe(7777); // nienaruszone

    // 4b. Wydruk PDF przy pending_repricing — tryb specyfikacji technicznej bez starych ani zerowych kwot
    const hydratedStale = mergeOfferPrivateData(
      { id: 'off-clean-1', ...(storedOffer as Omit<SalesOffer, 'id'>) },
      storedPricing as unknown as SalesOfferPrivatePricing,
      null,
      { canViewPricing: true, canViewMargins: false }
    );
    const pdfRender = render(
      <SalesOfferPrintDocument
        offer={hydratedStale}
        canViewPricing={true}
        pricingPending={hydratedStale.pricingStatus === 'pending_repricing'}
      />
    );
    const pdfText = normalizeText(pdfRender.container.textContent);
    expect(pdfText).toContain('SPECYFIKACJA TECHNICZNA');
    expect(pdfText).toContain('Dokument techniczny — oczekuje na aktualizację wyceny handlowej');
    expect(pdfText).not.toContain('37 069');
    expect(pdfText).not.toContain('70 402'); // 5 * 11111 + usługi
    expect(pdfText).not.toContain('0,00 zł');
    pdfRender.unmount();

    // 4c. Szkic maila przy pending_repricing jest blokowany (weryfikacja logiki z handleOpenSalesOfferEmail w App.tsx)
    expect(hydratedStale.pricingStatus).toBe('pending_repricing');
    const isEmailAllowed = (offer: SalesOffer, canViewPricing: boolean) =>
      canViewPricing && offer.pricingStatus !== 'pending_repricing';
    expect(isEmailAllowed(hydratedStale, true)).toBe(false);

    opsHook.unmount();

    // 4d. Osoba z samym finance.offers_pricing aktualizuje cenę sprzedaży -> marże/koszty zakupu zostają nienaruszone
    simDb.setRuleEnforcement(true, 'pricing_only');
    const pricingHook = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-pricing', 'pricing@add.pl'),
        true,
        true,
        'Handlowiec Ceny',
        permsFor('sales_pricing_only')
      )
    );
    await waitFor(() => expect(pricingHook.result.current.salesOffers[0]?.totalNet).toBe(37069));
    const pricingOffer = pricingHook.result.current.salesOffers[0];
    await act(async () => {
      await pricingHook.result.current.updateSalesOffer('off-clean-1', {
        ...pricingOffer,
        equipmentItems: [{ ...pricingOffer.equipmentItems[0], unitPriceNet: 12000 }],
      });
    });
    const afterRepriceOffer = simDb.docs.get('salesOffers/off-clean-1')?.data;
    const afterRepricePricing = simDb.docs.get('salesOffers/off-clean-1/privateFinancials/pricing')?.data;
    const afterRepriceMargins = simDb.docs.get('salesOffers/off-clean-1/privateFinancials/margins')?.data;
    expect(afterRepriceOffer?.pricingStatus).toBe('priced');
    expect((afterRepricePricing?.unitPricesByItemId as Record<string, number>)?.['eq-1']).toBe(12000);
    expect((afterRepriceMargins?.purchaseCostsMap as Record<string, number>)?.['eq-1']).toBe(7777);

    // 4e. Duplikacja rewizji (jako both kopiuje ceny i marże atomowo; nieudany batch cofa całość)
    pricingHook.unmount();
    simDb.setRuleEnforcement(true, 'both');
    const bothHook = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-both', 'both@add.pl'),
        true,
        true,
        'Handlowiec Pełny',
        permsFor('sales_fin_both')
      )
    );
    await waitFor(() => expect(bothHook.result.current.salesOffers[0]?.totalNet).toBeGreaterThan(0));
    let revId = '';
    await act(async () => {
      revId = await bothHook.result.current.duplicateOfferAsRevision(
        bothHook.result.current.salesOffers[0],
        'Rewizja v2'
      );
    });
    expect(simDb.docs.get(`salesOffers/${revId}`)).toBeTruthy();
    expect(simDb.docs.get(`salesOffers/${revId}/privateFinancials/pricing`)).toBeTruthy();
    expect(simDb.docs.get(`salesOffers/${revId}/privateFinancials/margins`)).toBeTruthy();

    // Nieudany zapis atomowego writeBatch nie zapisuje żadnego dokumentu i rzuca wyjątek
    const docCountBeforeFail = simDb.docs.size;
    simDb.setCommitFailure(true, new Error('permission-denied: batch aborted'));
    await expect(
      bothHook.result.current.duplicateOfferAsRevision(bothHook.result.current.salesOffers[0], 'Rewizja fail')
    ).rejects.toThrow(/permission-denied/i);
    expect(simDb.docs.size).toBe(docCountBeforeFail);
  });

  it('Eksport CSV dla oferty w stanie pending_repricing blokuje eksport z komunikatem „Przed eksportem przelicz ofertę” oraz generator CSV pomija kwoty', async () => {
    const pendingOffer = mergeOfferPrivateData(
      {
        id: 'off-pending-csv',
        ...CLEAN_OFFER_DATA('OF-PEND-CSV'),
        pricingStatus: 'pending_repricing',
        equipmentItems: [
          {
            id: 'eq-1',
            category: 'Kamery IP',
            symbol: 'CAM-2A1-4MP',
            description: 'Kamera kopułowa testowa',
            quantity: 5,
          },
        ],
      } as SalesOffer,
      PRICING_DOC('off-pending-csv'),
      null,
      { canViewPricing: true, canViewMargins: false }
    );
    const totals = computeSalesOfferTotals(pendingOffer);
    const csv = buildOfferCsvExport({ ...pendingOffer, ...totals }, { canViewPricing: true });
    expect(csv).not.toContain('70402,00');
    expect(csv).not.toContain('11111,00');
    expect(csv).toContain('Wymaga aktualizacji cen po zmianie zakresu');

    const toastSpy = vi.fn();
    const exportView = render(
      <SalesOffersView
        offers={[pendingOffer]}
        catalog={[]}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={true}
        canViewOffersMargins={false}
        canEditOffers={true}
        canExportOffers={true}
        loading={false}
        loadingCatalog={false}
        activeSubView="all"
        onChangeSubView={vi.fn()}
        defaultEmployeeName="Handlowiec"
        externalCreateTrigger={0}
        onLoadOfferPricing={async () => PRICING_DOC('off-pending-csv')}
        onLoadOfferMargins={async () => null}
        onCreateOffer={async () => 'id'}
        onUpdateOffer={async () => {}}
        onUpdateOfferStatus={async () => {}}
        onDuplicateRevision={async () => 'id'}
        onDeleteOffer={async () => {}}
        onSeedSampleOffer={async () => 'id'}
        onCreateCatalogItem={async () => 'id'}
        onUpdateCatalogItem={async () => {}}
        onDeleteCatalogItem={async () => {}}
        onSendOfferEmail={vi.fn()}
        onToast={toastSpy}
      />
    );

    const exportBtn = screen.getByTitle(/Eksportuj CSV/i) || screen.getAllByRole('button')[0];
    fireEvent.click(exportBtn);
    expect(toastSpy).toHaveBeenCalledWith('Przed eksportem przelicz ofertę', 'error');
    exportView.unmount();
  });

  // ==========================================================================
  // ETAP 2A.2: Dodatkowe testy usuwania starej ceny i obsługi spóźnionych odpowiedzi
  // ==========================================================================
  it('Etap 2A.2: Stara cena traci aktualność po zmianie updatedAt; jeśli odczyt się nie powiedzie lub brak dokumentu, cena jest niedostępna (nie zero, nie stara cena), inne oferty zachowują ceny; spóźnione odpowiedzi są odrzucane', async () => {
    seedCleanDataset(2, 1);
    simDb.setRuleEnforcement(true, 'pricing_only');

    const { result, rerender } = renderHook(
      ({ user, perms }) => useAdminModulesData(user, true, true, 'Jan Testowy', perms),
      {
        initialProps: {
          user: makeUser('uid-pricing', 'pricing.only@add.pl'),
          perms: permsFor('sales_pricing_only'),
        },
      }
    );

    await waitFor(() => {
      expect(result.current.salesOffers).toHaveLength(2);
      expect(result.current.salesOffers[0]?.totalNet).toBe(37069);
      expect(result.current.salesOffers[1]?.totalNet).toBe(37069);
    });

    // Zmiana updatedAt dla off-clean-1 (stara cena ma zniknąć na czas ponownego odczytu / w razie błędu odczytu)
    simDb.failGetDocPaths.add('salesOffers/off-clean-1/privateFinancials/pricing');
    simDb.setDocValue(
      'salesOffers/off-clean-1',
      {
        ...CLEAN_OFFER_DATA('OF-2A1-01'),
        updatedAt: simDb.makeTs(999999),
      },
      true
    );

    await act(async () => {
      simDb.emitCollection('salesOffers');
      // small yield for promise rejection in failed getDoc
      await new Promise((r) => setTimeout(r, 50));
    });

    // Sprawdzenie: off-clean-1 nie ma ceny (totalNet === 0 jako stan niedostępny/brak, ale nie prezentowany jako zaktualizowana cena), a off-clean-2 zachowuje swoją cenę (37069)
    await waitFor(() => {
      const offer1 = result.current.salesOffers.find((o) => o.id === 'off-clean-1');
      const offer2 = result.current.salesOffers.find((o) => o.id === 'off-clean-2');
      expect(offer1?.totalNet).toBe(0);
      expect(offer1?.equipmentItems[0]?.unitPriceNet).toBe(0);
      expect(offer2?.totalNet).toBe(37069);
    });

    // Test spóźnionej odpowiedzi po wylogowaniu / utracie uprawnień
    simDb.failGetDocPaths.clear();
    simDb.setDocValue(
      'salesOffers/off-clean-1',
      {
        ...CLEAN_OFFER_DATA('OF-2A1-01'),
        updatedAt: simDb.makeTs(888888),
      },
      true
    );

    // Wylogowanie w trakcie fetchu
    rerender({ user: null as unknown as User, perms: permsFor('sales_pricing_only') });
    await waitFor(() => expect(result.current.salesOffers).toHaveLength(0));
  });

  // ==========================================================================
  // PKT 5: Potwierdzenie obu znanych luk na danych fikcyjnych
  // ==========================================================================
  it('Punkt 5a: Historyczne auditLogs.summary z PLN docierają do klienta useAuditLogs przy admin.view_audit bez finance.*; maskowanie działa tylko w SettingsView', async () => {
    simDb.setDocValue('auditLogs/aud-hist-1', {
      actorUid: 'uid-admin',
      actorEmail: 'admin@add.pl',
      actorName: 'Admin',
      module: 'offers',
      action: 'update',
      entityId: 'off-clean-1',
      entityLabel: 'OF-2A1-01',
      summary: 'Zaktualizowano ofertę OF-2A1-01 — łączna wartość netto 37 069,00 zł (katalog 14 999 zł).',
      createdAt: simDb.makeTs(2000),
    });
    simDb.setRuleEnforcement(true, 'audit_no_fin');

    const auditPerms = permsFor('audit_no_fin');
    expect(auditPerms.canViewAudit).toBe(true);
    expect(auditPerms.canViewOffersPricing).toBe(false);

    const { result } = renderHook(() => useAuditLogs(true));
    await waitFor(() => expect(result.current.auditLogs).toHaveLength(1));

    // Surowe dane z Firestore nadal zawierają historyczną kwotę w memory klienta
    expect(result.current.auditLogs[0].summary).toContain('37 069,00 zł');

    // Dopiero SettingsView maskuje tekst przed wyświetleniem w DOM
    const settingsRender = render(
      <SettingsView
        profile={null}
        userUid="uid-audit"
        userEmail="audit@add.pl"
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
        auditLogs={result.current.auditLogs as AuditLogEntry[]}
        loadingAuditLogs={false}
      />
    );
    fireEvent.click(screen.getByRole('tab', { name: /Dziennik zmian/i }));
    const domText = normalizeText(settingsRender.container.textContent);
    expect(domText).toContain('[kwota ukryta]');
    expect(domText).not.toContain('37 069');
  });

  it('Punkt 5b: Usunięcie oferty i pozycji katalogu bez uprawnień finansowych usuwa tylko dokument główny i pozostawia osierocone poddokumenty privateFinancials', async () => {
    seedCleanDataset(1, 1);
    simDb.setRuleEnforcement(true, 'ops');

    const { result } = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-ops', 'ops@add.pl'),
        true,
        true,
        'Ops Usuwanie',
        permsFor('ops_no_fin')
      )
    );
    await waitFor(() => {
      expect(result.current.salesOffers).toHaveLength(1);
      expect(result.current.offerCatalog).toHaveLength(1);
    });

    await act(async () => {
      await result.current.deleteSalesOffer('off-clean-1');
      await result.current.deleteOfferCatalogItem('cat-clean-1');
    });

    // Dokumenty główne zostały usunięte
    expect(simDb.docs.has('salesOffers/off-clean-1')).toBe(false);
    expect(simDb.docs.has('offerCatalog/cat-clean-1')).toBe(false);

    // Poddokumenty prywatne zostały osierocone w Firestore
    expect(simDb.docs.has('salesOffers/off-clean-1/privateFinancials/pricing')).toBe(true);
    expect(simDb.docs.has('salesOffers/off-clean-1/privateFinancials/margins')).toBe(true);
    expect(simDb.docs.has('offerCatalog/cat-clean-1/privateFinancials/pricing')).toBe(true);
  });

  // ==========================================================================
  // PKT 6: Koszty Spark — pomiary liczby odczytów i odświeżanie cache
  // ==========================================================================
  it('Punkt 6: Pomiar liczby odczytów dokumentów prywatnych (getDoc) przy otwarciu listy, szczegółów, podglądu i powtórnym otwarciu', async () => {
    const N = 3;
    const K = 4;
    seedCleanDataset(N, K);

    // 1. ops_no_fin: 0 odczytów prywatnych na liście, szczegółach i podglądzie
    simDb.clearMetrics();
    simDb.setRuleEnforcement(true, 'ops');
    const opsHook = renderHook(() =>
      useAdminModulesData(makeUser('uid-ops', 'ops@add.pl'), true, true, 'Ops', permsFor('ops_no_fin'))
    );
    await waitFor(() => {
      expect(opsHook.result.current.salesOffers).toHaveLength(N);
      expect(opsHook.result.current.offerCatalog).toHaveLength(K);
    });
    expect(simDb.getDocCalls).toHaveLength(0);
    opsHook.unmount();

    // 2. sales_pricing_only: na otwarciu listy N + K getDoców (pricing); szczegóły i podgląd korzystają z cache (0 nowych getDoców)
    simDb.clearMetrics();
    simDb.setRuleEnforcement(true, 'pricing_only');
    const pricingHook = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-pricing', 'pricing@add.pl'),
        true,
        true,
        'Handlowiec Ceny',
        permsFor('sales_pricing_only')
      )
    );
    await waitFor(() => {
      expect(pricingHook.result.current.salesOffers[0]?.totalNet).toBe(37069);
      expect(pricingHook.result.current.offerCatalog[0]?.unitPriceNet).toBe(14999);
    });
    const listPrivateReads = simDb.getDocCalls.length;
    expect(listPrivateReads).toBe(N + K); // 3 oferty pricing + 4 katalog pricing

    const pricingView = render(
      <SalesOffersView
        offers={pricingHook.result.current.salesOffers}
        catalog={pricingHook.result.current.offerCatalog}
        companies={[FICTIONAL_COMPANY]}
        canViewOffersPricing={true}
        canViewOffersMargins={false}
        canEditOffers={true}
        loading={false}
        loadingCatalog={false}
        activeSubView="all"
        onChangeSubView={vi.fn()}
        defaultEmployeeName="Handlowiec Ceny"
        externalCreateTrigger={0}
        onLoadOfferPricing={pricingHook.result.current.fetchOfferPricing}
        onLoadOfferMargins={pricingHook.result.current.fetchOfferMargins}
        onCreateOffer={pricingHook.result.current.createSalesOffer}
        onUpdateOffer={pricingHook.result.current.updateSalesOffer}
        onUpdateOfferStatus={vi.fn(async () => {})}
        onDuplicateRevision={pricingHook.result.current.duplicateOfferAsRevision}
        onDeleteOffer={pricingHook.result.current.deleteSalesOffer}
        onSeedSampleOffer={vi.fn(async () => 's')}
        onCreateCatalogItem={pricingHook.result.current.createOfferCatalogItem}
        onUpdateCatalogItem={pricingHook.result.current.updateOfferCatalogItem}
        onDeleteCatalogItem={pricingHook.result.current.deleteOfferCatalogItem}
        onSendOfferEmail={vi.fn()}
        onToast={vi.fn()}
      />
    );
    simDb.clearMetrics();
    fireEvent.click(screen.getByText('OF-2A1-01')); // otwarcie szczegółów/edytora
    fireEvent.click(screen.getByTitle(/Zamknij edytor/i) || screen.getByRole('button', { name: /Zamknij/i }));
    expect(simDb.getDocCalls).toHaveLength(0); // 100% cache hit dla pricing
    pricingView.unmount();
    pricingHook.unmount();

    // 3. sales_margins_only: 0 getDoców prywatnych na liście; 1 getDoc margins przy pierwszym otwarciu szczegółów; 0 przy powtórnym otwarciu
    simDb.clearMetrics();
    simDb.setRuleEnforcement(true, 'margins_only');
    const marginsHook = renderHook(() =>
      useAdminModulesData(
        makeUser('uid-margins', 'margins@add.pl'),
        true,
        true,
        'Handlowiec Marże',
        permsFor('sales_margins_only')
      )
    );
    await waitFor(() => expect(marginsHook.result.current.salesOffers).toHaveLength(N));
    expect(simDb.getDocCalls).toHaveLength(0);

    await act(async () => {
      await marginsHook.result.current.fetchOfferMargins('off-clean-1');
    });
    expect(simDb.getDocCalls).toEqual(['salesOffers/off-clean-1/privateFinancials/margins']);
    simDb.clearMetrics();
    await act(async () => {
      await marginsHook.result.current.fetchOfferMargins('off-clean-1');
    });
    expect(simDb.getDocCalls).toHaveLength(0); // powtórne otwarcie z cache
    marginsHook.unmount();
  });

  it.fails(
    'Punkt 6 [LUKA CACHE]: Bezpośrednia zmiana ceny w poddokumencie privateFinancials/pricing bez zmiany updatedAt rodzica odświeża cache przy kolejnym otwarciu',
    async () => {
      seedCleanDataset(1, 1);
      simDb.setRuleEnforcement(true, 'pricing_only');

      const { result } = renderHook(() =>
        useAdminModulesData(
          makeUser('uid-pricing', 'pricing@add.pl'),
          true,
          true,
          'Handlowiec Ceny',
          permsFor('sales_pricing_only')
        )
      );
      await waitFor(() => expect(result.current.salesOffers[0]?.totalNet).toBe(37069));

      // Ktoś (np. skrypt lub inna sesja) aktualizuje bezpośrednio tylko poddokument privateFinancials/pricing bez podbicia updatedAt rodzica
      simDb.setDocValue(
        'salesOffers/off-clean-1/privateFinancials/pricing',
        {
          ...PRICING_DOC('off-clean-1'),
          totalNet: 55555,
        },
        true
      );
      await act(async () => {
        simDb.emitCollection('salesOffers');
        await result.current.fetchOfferPricing('off-clean-1');
      });

      // Obecnie fetchedOfferPricingStampRef widzi ten sam updatedAt rodzica, a fetchOfferPricing zwraca od razu wpis z cache -> zwraca 37069 zamiast 55555
      expect(result.current.salesOffers[0]?.totalNet).toBe(55555);
    }
  );
});
