// @vitest-environment jsdom
import '@testing-library/react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const EXPECTED_DENIAL_MSG =
  'Brak dostępu do ADD Panel. Aplikacja jest przeznaczona wyłącznie dla autoryzowanych pracowników firmy ADD. Skontaktuj się z administratorem.';

// ============================================================================
// Controlled Firebase Auth & Firestore Test Harness
// ============================================================================

type SnapshotCallback = (snap: unknown) => void;

interface SubscriptionRecord {
  path: string;
  onNext: SnapshotCallback;
  active: boolean;
}

const harness = vi.hoisted(() => {
  const authListeners = new Set<(user: User | null) => void | Promise<void>>();
  const subscriptions = new Map<string, Set<SubscriptionRecord>>();
  const docsStore = new Map<string, Record<string, unknown>>();
  const collectionDocsStore = new Map<string, Array<{ id: string; data: Record<string, unknown> }>>();
  const listCalls: string[] = [];
  const getCalls: string[] = [];
  const writeCalls: Array<{ op: string; path: string; payload?: unknown }> = [];

  let currentUser: User | null = null;
  let popupUser: User | null = null;

  const mockAuth = {
    get currentUser() {
      return currentUser;
    },
  };

  function emitDoc(path: string, data: Record<string, unknown> | null) {
    if (data) {
      docsStore.set(path, data);
    } else {
      docsStore.delete(path);
    }
    const listeners = subscriptions.get(path);
    if (listeners) {
      for (const rec of listeners) {
        if (!rec.active) continue;
        rec.onNext({
          id: path.split('/').pop() || '',
          exists: () => Boolean(data),
          data: () => data ?? undefined,
        });
      }
    }
  }

  function emitAuth(user: User | null) {
    currentUser = user;
    for (const cb of authListeners) {
      void cb(user);
    }
  }

  function reset() {
    authListeners.clear();
    subscriptions.clear();
    docsStore.clear();
    collectionDocsStore.clear();
    listCalls.length = 0;
    getCalls.length = 0;
    writeCalls.length = 0;
    currentUser = null;
    popupUser = null;
  }

  const signOutMock = vi.fn(async () => {
    emitAuth(null);
  });
  const signInWithPopupMock = vi.fn(async () => {
    const user = popupUser;
    if (!user) throw new Error('No popup user configured');
    emitAuth(user);
    return { user };
  });
  const signInWithEmailAndPasswordMock = vi.fn(async () => ({ user: currentUser }));

  return {
    authListeners,
    subscriptions,
    docsStore,
    collectionDocsStore,
    listCalls,
    getCalls,
    writeCalls,
    mockAuth,
    signOutMock,
    signInWithPopupMock,
    signInWithEmailAndPasswordMock,
    getCurrentUser: () => currentUser,
    setCurrentUser: (u: User | null) => {
      currentUser = u;
    },
    setPopupUser: (u: User | null) => {
      popupUser = u;
    },
    getPopupUser: () => popupUser,
    emitDoc,
    emitAuth,
    reset,
  };
});

vi.mock('../firebase', () => ({
  db: { __type: 'mockDb' },
  auth: harness.mockAuth,
  googleProvider: { providerId: 'google.com' },
  createGmailConsentProvider: () => ({ providerId: 'google.com' }),
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: (err: unknown) => {
    throw err instanceof Error ? err : new Error(String(err));
  },
}));

vi.mock('firebase/auth', () => {
  class MockGoogleAuthProvider {
    static credentialFromResult() {
      return { accessToken: 'mock-gmail-token' };
    }
    addScope() {}
    setCustomParameters() {}
  }
  return {
    GoogleAuthProvider: MockGoogleAuthProvider,
    onAuthStateChanged: (_auth: unknown, cb: (u: User | null) => void) => {
      harness.authListeners.add(cb);
      void cb(harness.getCurrentUser());
      return () => {
        harness.authListeners.delete(cb);
      };
    },
    signInWithPopup: harness.signInWithPopupMock,
    signInWithEmailAndPassword: harness.signInWithEmailAndPasswordMock,
    sendPasswordResetEmail: vi.fn(async () => {}),
    sendEmailVerification: vi.fn(async () => {}),
    signOut: harness.signOutMock,
  };
});

vi.mock('firebase/firestore', () => {
  const makeRef = (kind: 'doc' | 'collection' | 'query', path: string) => ({
    __kind: kind,
    path,
  });

  return {
    doc: (_db: unknown, ...segments: string[]) => makeRef('doc', segments.join('/')),
    collection: (_db: unknown, ...segments: string[]) => makeRef('collection', segments.join('/')),
    query: (colRef: { path: string }) => makeRef('query', colRef.path),
    orderBy: () => ({}),
    limit: () => ({}),
    serverTimestamp: () => ({ __serverTimestamp: true }),
    getDocFromServer: vi.fn(async () => ({ exists: () => false, data: () => undefined })),
    getDoc: vi.fn(async (ref: { path: string }) => {
      harness.getCalls.push(ref.path);
      const data = harness.docsStore.get(ref.path);
      return {
        id: ref.path.split('/').pop() || '',
        exists: () => Boolean(data),
        data: () => data,
      };
    }),
    getDocs: vi.fn(async (ref: { path: string }) => {
      harness.listCalls.push(ref.path);
      const list = harness.collectionDocsStore.get(ref.path) || [];
      return {
        docs: list.map((d) => ({
          id: d.id,
          data: () => d.data,
        })),
      };
    }),
    setDoc: vi.fn(async (ref: { path: string }, payload: unknown) => {
      harness.writeCalls.push({ op: 'setDoc', path: ref.path, payload });
    }),
    addDoc: vi.fn(async (ref: { path: string }, payload: unknown) => {
      harness.writeCalls.push({ op: 'addDoc', path: ref.path, payload });
      return { id: `mock_${Date.now()}` };
    }),
    updateDoc: vi.fn(async (ref: { path: string }, payload: unknown) => {
      harness.writeCalls.push({ op: 'updateDoc', path: ref.path, payload });
    }),
    deleteDoc: vi.fn(async (ref: { path: string }) => {
      harness.writeCalls.push({ op: 'deleteDoc', path: ref.path });
    }),
    writeBatch: vi.fn(() => ({
      set: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      commit: vi.fn(async () => {}),
    })),
    runTransaction: vi.fn(async (_db: unknown, fn: (tx: unknown) => Promise<void>) => {
      await fn({
        get: vi.fn(async (ref: { path: string }) => {
          const data = harness.docsStore.get(ref.path);
          return {
            id: ref.path.split('/').pop() || '',
            exists: () => Boolean(data),
            data: () => data,
          };
        }),
        set: vi.fn((ref: { path: string }, payload: unknown) => {
          harness.writeCalls.push({ op: 'tx.set', path: ref.path, payload });
        }),
        update: vi.fn((ref: { path: string }, payload: unknown) => {
          harness.writeCalls.push({ op: 'tx.update', path: ref.path, payload });
        }),
        delete: vi.fn((ref: { path: string }) => {
          harness.writeCalls.push({ op: 'tx.delete', path: ref.path });
        }),
      });
    }),
    onSnapshot: (
      ref: { __kind?: string; path: string },
      onNext: SnapshotCallback
    ) => {
      const path = ref.path;
      const isDoc = ref.__kind === 'doc';
      if (isDoc) {
        harness.getCalls.push(path);
      } else {
        harness.listCalls.push(path);
      }

      const rec: SubscriptionRecord = { path, onNext, active: true };
      const set = harness.subscriptions.get(path) || new Set<SubscriptionRecord>();
      set.add(rec);
      harness.subscriptions.set(path, set);

      queueMicrotask(() => {
        if (!rec.active) return;
        if (isDoc) {
          const data = harness.docsStore.get(path);
          onNext({
            id: path.split('/').pop() || '',
            exists: () => Boolean(data),
            data: () => data,
          });
        } else {
          const items = harness.collectionDocsStore.get(path) || [];
          onNext({
            docs: items.map((item) => ({
              id: item.id,
              data: () => item.data,
            })),
          });
        }
      });

      return () => {
        rec.active = false;
        set.delete(rec);
      };
    },
  };
});

import App from '../App';
import { SettingsView } from '../components/SettingsView';
import { getEffectivePermissions } from '../utils/rbac';

function makeFirebaseUser(params: {
  uid: string;
  email: string;
  displayName?: string;
  emailVerified?: boolean;
  signInProvider?: string;
}): User {
  const providerId = params.signInProvider || 'password';
  return {
    uid: params.uid,
    email: params.email,
    displayName: params.displayName || params.email.split('@')[0],
    emailVerified: params.emailVerified ?? true,
    isAnonymous: false,
    providerData: [{ providerId, uid: params.uid, displayName: null, email: params.email, phoneNumber: null, photoURL: null }],
    getIdToken: vi.fn(async () => `token-${params.uid}`),
    getIdTokenResult: vi.fn(async () => ({ signInProvider: providerId })),
    reload: vi.fn(async () => {}),
  } as unknown as User;
}

const BUSINESS_COLLECTION_PATHS = [
  'vehicles',
  'reminders',
  'hikvisionOrders',
  'recurringInvoices',
  'serviceInspections',
  'supportLogs',
  'supportClients',
  'salesOffers',
  'offerCatalog',
  'companies',
  'foreignPackages',
  'auditLogs',
];

function getBusinessSubscriptionPaths(): string[] {
  return [...harness.listCalls, ...harness.getCalls].filter((p) =>
    BUSINESS_COLLECTION_PATHS.some((col) => p === col || p.startsWith(`${col}/`))
  );
}

describe('Client Auth Gate, Live Revocation & Lockdown Tests', () => {
  const fetchSpy = vi.fn(async () =>
    new Response(
      JSON.stringify({
        smtpConfigured: false,
        smtpHost: null,
        smtpFrom: null,
        vapidPublicKey: 'test-vapid',
        activePushSubscriptions: 0,
      }),
      { status: 200 }
    )
  );

  beforeEach(() => {
    harness.reset();
    harness.signOutMock.mockClear();
    harness.signInWithPopupMock.mockClear();
    harness.signInWithEmailAndPasswordMock.mockClear();
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('1. Unauthenticated user sees LoginScreen without self-registration and zero business data/API calls', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Zaloguj się do ADD Panel')).toBeTruthy();
    });

    // Self-registration is completely disabled
    expect(screen.queryByText(/Załóż konto/i)).toBeNull();
    expect(screen.queryByText(/Pierwsze logowanie/i)).toBeNull();

    // Zero business Firestore reads/subscriptions and zero /api/* fetches
    expect(getBusinessSubscriptionPaths()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('2. Unknown Google account is denied, terminated via signOut, fetches zero business data, and shows exact message', async () => {
    const unknownGoogle = makeFirebaseUser({
      uid: 'uid-google-stranger',
      email: 'stranger@gmail.com',
      signInProvider: 'google.com',
    });
    harness.setPopupUser(unknownGoogle);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('Kontynuuj przez Google')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('Kontynuuj przez Google'));

    await waitFor(() => {
      expect(harness.signOutMock).toHaveBeenCalled();
      expect(screen.getByText(EXPECTED_DENIAL_MSG)).toBeTruthy();
    });

    expect(getBusinessSubscriptionPaths()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('3. Unknown email/password account is never auto-provisioned, is signed out, and shows exact message', async () => {
    const unknownEmailUser = makeFirebaseUser({
      uid: 'uid-unknown-email',
      email: 'outsider@external.com',
      signInProvider: 'password',
    });
    harness.setCurrentUser(unknownEmailUser);

    render(<App />);

    await waitFor(() => {
      expect(harness.signOutMock).toHaveBeenCalled();
      expect(screen.getByText(EXPECTED_DENIAL_MSG)).toBeTruthy();
    });

    // Must not auto-create authorizedMembers or users documents or fetch business collections
    expect(harness.writeCalls).toEqual([]);
    expect(getBusinessSubscriptionPaths()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('4. Blocked (status=revoked) employee is denied, signed out, shows exact message, and loads zero business data', async () => {
    harness.docsStore.set('authorizedMembers/blocked_add_pl', {
      email: 'blocked@add.pl',
      displayName: 'Zablokowany Pracownik',
      role: 'member',
      roles: ['member'],
      status: 'revoked',
    });

    const blockedUser = makeFirebaseUser({
      uid: 'uid-blocked',
      email: 'blocked@add.pl',
      signInProvider: 'password',
    });
    harness.setCurrentUser(blockedUser);

    render(<App />);

    await waitFor(() => {
      expect(harness.signOutMock).toHaveBeenCalled();
      expect(screen.getByText(EXPECTED_DENIAL_MSG)).toBeTruthy();
    });

    expect(getBusinessSubscriptionPaths()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('5. Authorized active employee is granted access strictly to permitted modules', async () => {
    harness.docsStore.set('authorizedMembers/handlowiec_add_pl', {
      email: 'handlowiec@add.pl',
      displayName: 'Jan Handlowiec',
      role: 'sales',
      roles: ['sales'],
      status: 'active',
    });

    const activeSales = makeFirebaseUser({
      uid: 'uid-sales-1',
      email: 'handlowiec@add.pl',
      displayName: 'Jan Handlowiec',
      signInProvider: 'password',
    });
    harness.setCurrentUser(activeSales);

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText('Oferty handlowe').length).toBeGreaterThan(0);
    });

    expect(harness.signOutMock).not.toHaveBeenCalled();
    expect(screen.queryByText(EXPECTED_DENIAL_MSG)).toBeNull();
    // Sales employee sees permitted modules but NOT unpermitted Fleet/Packages
    expect(screen.queryByText('Flota')).toBeNull();
    expect(screen.queryByText('Paczki zagraniczne')).toBeNull();
  });

  it('6. Blocking an employee mid-session immediately revokes access, terminates session, and shows denial message', async () => {
    harness.docsStore.set('authorizedMembers/pracownik_add_pl', {
      email: 'pracownik@add.pl',
      displayName: 'Aktywny Pracownik',
      role: 'sales',
      roles: ['sales'],
      status: 'active',
    });

    const liveUser = makeFirebaseUser({
      uid: 'uid-live-emp',
      email: 'pracownik@add.pl',
      displayName: 'Aktywny Pracownik',
      signInProvider: 'password',
    });
    harness.setCurrentUser(liveUser);

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText('Oferty handlowe').length).toBeGreaterThan(0);
    });
    expect(harness.signOutMock).not.toHaveBeenCalled();

    // Admin blocks employee in Firestore while session is active -> live onSnapshot update
    act(() => {
      harness.emitDoc('authorizedMembers/pracownik_add_pl', {
        email: 'pracownik@add.pl',
        displayName: 'Aktywny Pracownik',
        role: 'sales',
        roles: ['sales'],
        status: 'revoked',
      });
    });

    await waitFor(() => {
      expect(harness.signOutMock).toHaveBeenCalled();
      expect(screen.getByText(EXPECTED_DENIAL_MSG)).toBeTruthy();
    });

    // Workspace shell must no longer be mounted
    expect(screen.queryByText('Oferty handlowe')).toBeNull();
  });

  it('7. Administrator preserves full access and can add, block, and activate employees from Settings -> Zespól', async () => {
    harness.docsStore.set('authorizedMembers/admin_add_pl', {
      email: 'admin@add.pl',
      displayName: 'Admin ADD',
      role: 'admin',
      roles: ['admin'],
      status: 'active',
    });

    const adminUser = makeFirebaseUser({
      uid: 'uid-admin-1',
      email: 'admin@add.pl',
      displayName: 'Admin ADD',
      signInProvider: 'password',
    });
    harness.setCurrentUser(adminUser);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Ustawienia')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('Ustawienia'));

    await waitFor(() => {
      expect(screen.getByText('Zespół i uprawnienia')).toBeTruthy();
    });
    expect(harness.signOutMock).not.toHaveBeenCalled();

    // Also verify team add / suspend / activate callbacks directly in SettingsView -> Zespół i uprawnienia
    cleanup();
    const onAddMember = vi.fn(async () => {});
    const onUpdateMember = vi.fn(async () => {});
    const adminPerms = getEffectivePermissions({ role: 'admin', roles: ['admin'] });

    render(
      <SettingsView
        profile={null}
        userUid="uid-admin-1"
        userEmail="admin@add.pl"
        isAdmin={adminPerms.isEffectiveAdmin}
        canManageTeam={adminPerms.canManageTeam}
        canManageRoles={adminPerms.canManageRoles}
        canViewAudit={adminPerms.canViewAudit}
        canManageScheduler={adminPerms.canManageScheduler}
        canAccessSupport={adminPerms.canAccessSupport}
        canManageSupportClients={adminPerms.canManageSupportClients}
        canDeleteSupportClients={false}
        canDeleteRecords={adminPerms.canDeleteRecords}
        canAccessFleet={adminPerms.canAccessFleet}
        canCreateFleet={adminPerms.modules.fleet.create}
        members={[
          {
            id: 'admin_add_pl',
            email: 'admin@add.pl',
            displayName: 'Admin ADD',
            role: 'admin',
            roles: ['admin'],
            status: 'active',
            addedBy: 'uid-admin-1',
          },
          {
            id: 'worker_add_pl',
            email: 'worker@add.pl',
            displayName: 'Pracownik Testowy',
            role: 'member',
            roles: ['member'],
            status: 'active',
            addedBy: 'uid-admin-1',
          },
          {
            id: 'blocked2_add_pl',
            email: 'blocked2@add.pl',
            displayName: 'Konto Zawieszone',
            role: 'member',
            roles: ['member'],
            status: 'revoked',
            addedBy: 'uid-admin-1',
          },
        ]}
        loadingMembers={false}
        roles={[]}
        roleMatrix={null}
        adminRegistry={null}
        rbacAuditLogs={[]}
        loadingRoles={false}
        isDynamicRbacInitialized={false}
        onInitializeDynamicRbac={vi.fn(async () => {})}
        onCreateRole={vi.fn(async () => 'r1')}
        onUpdateRole={vi.fn(async () => {})}
        onDuplicateRole={vi.fn(async () => 'r2')}
        onArchiveRole={vi.fn(async () => {})}
        onRestoreRole={vi.fn(async () => {})}
        onRestoreFromBackup={vi.fn(async () => {})}
        supportClients={[]}
        loadingSupportClients={false}
        serverConfig={null}
        gmailConnected={false}
        gmailSenderEmail={null}
        onConnectGmail={vi.fn(async () => {})}
        onDisconnectGmail={vi.fn()}
        onSaveProfile={vi.fn(async () => {})}
        onAddMember={onAddMember}
        onUpdateMember={onUpdateMember}
        onRemoveMember={vi.fn(async () => {})}
        onCreateSupportClient={vi.fn(async () => 'c1')}
        onUpdateSupportClient={vi.fn(async () => {})}
        onDeleteSupportClient={vi.fn(async () => {})}
        onSeedSampleFleet={vi.fn(async () => {})}
        seeding={false}
        backgroundReminderSettings={{
          enabled: false,
          recipientEmail: '',
          ccEmail: '',
          intervalHours: 24,
          sendHourLocal: 8,
          includeFleet: true,
          includeInvoices: true,
          includeInspections: true,
          includeHikvision: true,
          includeSupportCalls: true,
          lastDispatchedAt: '',
        }}
        backgroundStatus={null}
        backgroundTrackedItemsCount={0}
        onSaveBackgroundSettings={vi.fn(async () => {})}
        onTriggerBackgroundNow={vi.fn(async () => {})}
        onPreviewBackgroundEmail={vi.fn()}
        auditLogs={[]}
        loadingAuditLogs={false}
        hasMoreAuditLogs={false}
        onLoadMoreAuditLogs={vi.fn()}
        onToast={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('Zespół i uprawnienia'));
    await waitFor(() => {
      expect(screen.getByPlaceholderText('np. Jan Kowalski')).toBeTruthy();
    });

    // Add new employee
    fireEvent.change(screen.getByPlaceholderText('np. Jan Kowalski'), {
      target: { value: 'Nowy Pracownik' },
    });
    fireEvent.change(screen.getByPlaceholderText('jan.kowalski@firma.pl'), {
      target: { value: 'nowy@add.pl' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Dodaj/i }));

    await waitFor(() => {
      expect(onAddMember).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: 'Nowy Pracownik',
          email: 'nowy@add.pl',
        })
      );
    });

    // Suspend active employee -> confirmation dialog -> status: 'revoked'
    const workerRow = screen.getByText('worker@add.pl').closest('tr');
    expect(workerRow).not.toBeNull();
    fireEvent.click(within(workerRow!).getByRole('button', { name: /Zawieś/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Zawieś konto/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Zawieś konto/i }));

    await waitFor(() => {
      expect(onUpdateMember).toHaveBeenCalledWith('worker_add_pl', { status: 'revoked' });
    });

    // Activate suspended employee -> confirmation dialog -> status: 'active'
    const blockedRow = screen.getByText('blocked2@add.pl').closest('tr');
    expect(blockedRow).not.toBeNull();
    fireEvent.click(within(blockedRow!).getByRole('button', { name: /Aktywuj/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Aktywuj konto/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Aktywuj konto/i }));

    await waitFor(() => {
      expect(onUpdateMember).toHaveBeenCalledWith('blocked2_add_pl', { status: 'active' });
    });
  });

  it('8. Public order tracker remains accessible without login and exposes zero private company data', async () => {
    const token = 'trk_1234567890abcdef1234567890abcdef';
    harness.docsStore.set(`publicOrderTrackers/${token}`, {
      ownerId: 'uid-sales-1',
      orderId: 'order_123',
      zdNumber: 'ZD-2026-0099',
      publicLabel: 'Kamery magazyn',
      currentStage: 3,
      statusTitle: 'Zaakceptowano w Hikvision — oczekiwanie na nr SAP',
      hasOfferCode: true,
      acceptedOnHik: true,
      hasSapNumber: false,
      completed: false,
      active: true,
    });

    window.history.replaceState(null, '', `/?track=${token}`);
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('ZD-2026-0099')).toBeTruthy();
    });
    expect(screen.getByText('Kamery magazyn')).toBeTruthy();
    expect(screen.getByText('Zaakceptowano w Hikvision — oczekiwanie na nr SAP')).toBeTruthy();
    // Ensure it never queried authorizedMembers or any private business collection
    expect(getBusinessSubscriptionPaths()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('9. Revoked bootstrap admin in authorizedMembers is denied, signed out immediately & mid-session', async () => {
    // 9a. Initially unseeded bootstrap account is allowed
    const bootUser = makeFirebaseUser({
      uid: 'uid-boot-2',
      email: 'inna.didenko46@gmail.com',
      displayName: 'Boot Admin 2',
      signInProvider: 'google.com',
    });
    harness.setCurrentUser(bootUser);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('Ustawienia')).toBeTruthy();
    });
    expect(harness.signOutMock).not.toHaveBeenCalled();

    // 9b. Mid-session revocation of bootstrap account immediately signs out & blocks UI
    act(() => {
      harness.emitDoc('authorizedMembers/inna_didenko46_gmail_com', {
        email: 'inna.didenko46@gmail.com',
        displayName: 'Boot Admin 2',
        role: 'admin',
        roles: ['admin'],
        status: 'revoked',
      });
    });

    await waitFor(() => {
      expect(harness.signOutMock).toHaveBeenCalled();
      expect(screen.getByText(EXPECTED_DENIAL_MSG)).toBeTruthy();
    });
    expect(screen.queryByText('Ustawienia')).toBeNull();
  });
});
