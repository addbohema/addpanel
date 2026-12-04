import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const EMULATOR_HOST_ENV = process.env.FIRESTORE_EMULATOR_HOST || '';
const HAS_EMULATOR = Boolean(EMULATOR_HOST_ENV);

function parseEmulatorHost(raw: string): { host: string; port: number } {
  const [host, portStr] = raw.split(':');
  return {
    host: host || '127.0.0.1',
    port: Number(portStr) || 8181,
  };
}

type CompatFirestore = ReturnType<ReturnType<RulesTestEnvironment['unauthenticatedContext']>['firestore']>;

function subscribeOnce(
  target:
    | ReturnType<CompatFirestore['collection']>
    | ReturnType<CompatFirestore['doc']>
): Promise<'allowed' | 'permission-denied'> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const unsub = (target as ReturnType<CompatFirestore['collection']>).onSnapshot(
      () => {
        if (settled) return;
        settled = true;
        unsub();
        resolve('allowed');
      },
      (err: { code?: string }) => {
        if (settled) return;
        settled = true;
        unsub();
        if (err?.code === 'permission-denied') {
          resolve('permission-denied');
        } else {
          reject(err);
        }
      }
    );
  });
}

describe.runIf(HAS_EMULATOR)('Firestore Security Rules — Live Emulator Verification', () => {
  let testEnv: RulesTestEnvironment;
  const serverTs = () => firebase.firestore.FieldValue.serverTimestamp();
  const nowTs = () => firebase.firestore.Timestamp.now();

  beforeAll(async () => {
    const { host, port } = parseEmulatorHost(EMULATOR_HOST_ENV);
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-add-panel-sec',
      firestore: {
        rules,
        host,
        port,
      },
    });
  }, 240_000);

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }, 30_000);

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = nowTs();

      await db.doc('authorizedMembers/admin_ops_add_pl').set({
        email: 'admin.ops@add.pl',
        displayName: 'Admin Ops',
        role: 'admin',
        roles: ['admin'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('authorizedMembers/handlowiec_add_pl').set({
        email: 'handlowiec@add.pl',
        displayName: 'Jan Handlowiec',
        role: 'sales',
        roles: ['sales'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('authorizedMembers/hik_add_pl').set({
        email: 'hik@add.pl',
        displayName: 'Operator Hik',
        role: 'member',
        roles: ['member'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('authorizedMembers/revoked_add_pl').set({
        email: 'revoked@add.pl',
        displayName: 'Zablokowany Admin',
        role: 'admin',
        roles: ['admin'],
        status: 'revoked',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('vehicles/veh_1').set({
        ownerId: 'uid-admin-1',
        plateNumber: 'WA 12345',
        make: 'Skoda',
        model: 'Octavia',
        year: 2023,
        vin: 'TMB123',
        fuelType: 'diesel',
        driverName: 'Jan Kierowca',
        driverEmail: 'driver@add.pl',
        department: 'Serwis',
        currentMileage: 50000,
        oilLastDate: '2026-01-01',
        oilNextDate: '2027-01-01',
        oilLastMileage: 45000,
        oilIntervalKm: 15000,
        oilNextMileage: 60000,
        inspectionLastDate: '2026-01-01',
        inspectionNextDate: '2027-01-01',
        inspectionStation: 'OSKP',
        insuranceProvider: 'PZU',
        insurancePolicyNumber: 'POL-1',
        insuranceScope: 'OC/AC',
        insuranceStartDate: '2026-01-01',
        insuranceNextDate: '2027-01-01',
        insuranceCostPln: 3200,
        emailReminderEnabled: true,
        pushReminderEnabled: true,
        reminderDaysBefore: 14,
        oilReminderKmBefore: 1000,
        additionalNotifyEmail: '',
        status: 'active',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('vehicles/veh_1/privateFinancials/costs').set({
        ownerId: 'uid-admin-1',
        parentId: 'veh_1',
        amountNetPln: 3200,
        updatedAt: now,
      });

      await db.doc('salesOffers/offer_1').set({
        ownerId: 'uid-sales-1',
        refNumber: 'OF/2026/001',
        revisionNumber: 1,
        revisionDescription: 'Wersja 1',
        documentDate: '2026-11-01',
        validDays: 30,
        status: 'draft',
        clientName: 'Colgate',
        clientDetails: 'ul. Testowa 1',
        clientEmail: 'kontakt@colgate.com',
        siteName: 'Hala A',
        installationType: 'CCTV',
        systemName: 'Hikvision',
        manufacturerCountry: 'Chiny',
        preparedBy: 'Jan Handlowiec',
        installationMaterialsNet: 1000,
        cablingWorkNet: 500,
        mountingWorkNet: 500,
        commissioningWorkNet: 300,
        trainingNet: 0,
        designDocsNet: 0,
        asBuiltDocsNet: 0,
        equipmentTotalNet: 2000,
        totalNet: 4300,
        equipmentItems: [],
        commercialTerms: '30 dni',
        internalNotes: 'Poufna marza',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('salesOffers/offer_1/privateFinancials/pricing').set({
        ownerId: 'uid-sales-1',
        offerId: 'offer_1',
        installationMaterialsNet: 1000,
        cablingWorkNet: 500,
        mountingWorkNet: 500,
        commissioningWorkNet: 300,
        trainingNet: 0,
        designDocsNet: 0,
        asBuiltDocsNet: 0,
        equipmentTotalNet: 2000,
        totalNet: 4300,
        updatedAt: now,
      });

      await db.doc('companies/comp_1').set({
        ownerId: 'uid-sales-1',
        companyName: 'Rockwell',
        nip: '1234567890',
        companyAddress: 'Warszawa',
        functionalEmail: 'biuro@rockwell.com',
        contractType: 'SLA',
        slaNotes: 'SLA 4h',
        sites: [],
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('hikvisionOrders/order_1').set({
        ownerId: 'uid-hik-1',
        zdNumber: 'ZD-1/2026',
        note: 'Tajna notatka wewnętrzna + cena 999 zł',
        offerCode: 'HIK-SECRET-99',
        offerSavedOnServer: true,
        pricesUpdatedInZd: true,
        acceptedOnHik: true,
        acceptedOnHikAt: now,
        sapNumber: 'SAP-SECRET-777',
        sapAddedToZd: false,
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('publicOrderTrackers/trk_1234567890abcdef1234567890abcdef').set({
        ownerId: 'uid-hik-1',
        orderId: 'order_1',
        zdNumber: 'ZD-1/2026',
        publicLabel: 'Kamery magazyn',
        currentStage: 3,
        statusTitle: 'Zamówienie zaakceptowane — czekamy na numer SAP',
        hasOfferCode: true,
        acceptedOnHik: true,
        hasSapNumber: false,
        completed: false,
        active: true,
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('publicOrderTrackers/trk_inactive_1234567890abcdef123456').set({
        ownerId: 'uid-hik-1',
        orderId: 'order_1',
        zdNumber: 'ZD-2/2026',
        publicLabel: 'Nieaktywny',
        currentStage: 1,
        statusTitle: 'Nieaktywny',
        hasOfferCode: false,
        acceptedOnHik: false,
        hasSapNumber: false,
        completed: false,
        active: false,
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('recurringInvoices/inv_1').set({
        ownerId: 'uid-admin-1',
        clientName: 'Rockwell',
        title: 'SLA',
        contractNumber: 'UM/1',
        invoiceCategory: 'service',
        billingCycle: 'monthly',
        netAmountPln: 5000,
        lastIssuedDate: '',
        nextDueDate: '2026-12-01',
        reminderDaysBefore: 7,
        lastInvoiceNumber: '',
        status: 'active',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('recurringInvoices/inv_1/privateFinancials/amounts').set({
        ownerId: 'uid-admin-1',
        parentId: 'inv_1',
        amountNetPln: 5000,
        updatedAt: now,
      });

      await db.doc('serviceInspections/insp_1').set({
        ownerId: 'uid-admin-1',
        clientName: 'Rockwell',
        siteAddress: 'Warszawa',
        systemScope: 'CCTV',
        billingType: 'contract',
        contractNumber: 'UM/2',
        priceNetPln: 1800,
        intervalMonths: 6,
        lastCompletedDate: '2026-06-01',
        nextDueDate: '2026-12-01',
        assignedTechnician: 'Jan Serwisant',
        reminderDaysBefore: 14,
        status: 'scheduled',
        notes: '',
        createdAt: now,
        updatedAt: now,
      });

      await db.doc('serviceInspections/insp_1/privateFinancials/amounts').set({
        ownerId: 'uid-admin-1',
        parentId: 'insp_1',
        amountNetPln: 1800,
        updatedAt: now,
      });

      await db.doc('rbacAuditLogs/rlog_1').set({
        actorUid: 'uid-admin-1',
        actorEmail: 'admin.ops@add.pl',
        actorName: 'Admin Ops',
        action: 'member_created',
        targetType: 'member',
        targetId: 'handlowiec_add_pl',
        targetLabel: 'handlowiec@add.pl',
        summary: 'Dodano konto testowe',
        createdAt: now,
      });
    });
  }, 30_000);

  it('1. Unauthenticated user cannot read, list, subscribe, or write any private collection', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    await assertFails(unauthDb.doc('vehicles/veh_1').get());
    await assertFails(unauthDb.collection('vehicles').get());
    await assertFails(unauthDb.collection('salesOffers').get());
    await assertFails(unauthDb.collection('companies').get());
    await assertFails(unauthDb.collection('hikvisionOrders').get());
    await assertFails(unauthDb.collection('recurringInvoices').get());
    await assertFails(unauthDb.collection('authorizedMembers').get());
    await assertFails(unauthDb.doc('authorizedMembers/admin_ops_add_pl').get());
    await assertFails(unauthDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());
    await assertFails(unauthDb.doc('vehicles/veh_1/privateFinancials/costs').get());

    expect(await subscribeOnce(unauthDb.collection('vehicles'))).toBe('permission-denied');
    expect(await subscribeOnce(unauthDb.collection('authorizedMembers'))).toBe('permission-denied');

    await assertFails(
      unauthDb.doc('authorizedMembers/anon_evil_pl').set({
        email: 'anon@evil.pl',
        displayName: 'Anon',
        role: 'admin',
        status: 'active',
        addedBy: 'anon',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
  });

  it('2. Unknown externally created Firebase Auth user (password or google) & unverified users get PERMISSION_DENIED everywhere', async () => {
    const unknownPasswordDb = testEnv
      .authenticatedContext('uid-ext-pass', {
        email: 'outsider@external.com',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    const unknownGoogleDb = testEnv
      .authenticatedContext('uid-ext-google', {
        email: 'stranger@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

    const unverifiedAdminDb = testEnv
      .authenticatedContext('uid-unverified-admin', {
        email: 'add.bohema@gmail.com',
        email_verified: false,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

    for (const db of [unknownPasswordDb, unknownGoogleDb, unverifiedAdminDb]) {
      await assertFails(db.doc('vehicles/veh_1').get());
      await assertFails(db.collection('vehicles').get());
      await assertFails(db.collection('salesOffers').get());
      await assertFails(db.collection('hikvisionOrders').get());
      await assertFails(db.collection('authorizedMembers').get());
      await assertFails(db.doc('rbacConfig/roleMatrix').get());
      await assertFails(db.doc('salesOffers/offer_1/privateFinancials/pricing').get());
      expect(await subscribeOnce(db.collection('salesOffers'))).toBe('permission-denied');
    }

    // Unknown verified user cannot self-provision authorizedMembers, users profile, or auditLogs
    await assertFails(
      unknownPasswordDb.doc('authorizedMembers/outsider_external_com').set({
        email: 'outsider@external.com',
        displayName: 'Outsider',
        role: 'member',
        roles: ['member'],
        status: 'active',
        addedBy: 'uid-ext-pass',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      unknownPasswordDb.doc('users/uid-ext-pass').set({
        ownerId: 'uid-ext-pass',
        email: 'outsider@external.com',
        displayName: 'Outsider',
        defaultReminderEmail: 'outsider@external.com',
        defaultDaysBefore: 14,
        emailEnabled: true,
        pushEnabled: false,
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      unknownPasswordDb.doc('auditLogs/log_ext_1').set({
        actorUid: 'uid-ext-pass',
        actorEmail: 'outsider@external.com',
        actorName: 'Outsider',
        module: 'team',
        action: 'create',
        entityId: 'x',
        entityLabel: 'x',
        summary: 'spoof',
        createdAt: serverTs(),
      })
    );
  });

  it('3. Revoked (suspended) employee cannot read/list/subscribe/write any business data or self-reactivate', async () => {
    const revokedDb = testEnv
      .authenticatedContext('uid-revoked-1', {
        email: 'revoked@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // Own member doc `get` is permitted only so client detects status == 'revoked'
    await assertSucceeds(revokedDb.doc('authorizedMembers/revoked_add_pl').get());

    // Cannot read colleagues, list team, self-reactivate, or access any business/RBAC collections
    await assertFails(revokedDb.doc('authorizedMembers/handlowiec_add_pl').get());
    await assertFails(revokedDb.collection('authorizedMembers').get());
    await assertFails(
      revokedDb.doc('authorizedMembers/revoked_add_pl').update({
        status: 'active',
        updatedAt: serverTs(),
      })
    );
    await assertFails(revokedDb.collection('vehicles').get());
    await assertFails(revokedDb.collection('salesOffers').get());
    await assertFails(revokedDb.collection('recurringInvoices').get());
    await assertFails(revokedDb.collection('rbacAuditLogs').get());
    await assertFails(revokedDb.doc('rbacConfig/roleMatrix').get());
    expect(await subscribeOnce(revokedDb.collection('vehicles'))).toBe('permission-denied');
  });

  it('4. [Pre-init] Active sales employee: read, list, subscribe, and create on salesOffers / companies / privateFinancials', async () => {
    const salesDb = testEnv
      .authenticatedContext('uid-sales-1', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertSucceeds(salesDb.doc('salesOffers/offer_1').get());
    await assertSucceeds(salesDb.collection('salesOffers').get());
    await assertSucceeds(salesDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());
    await assertSucceeds(salesDb.collection('companies').get());
    expect(await subscribeOnce(salesDb.collection('salesOffers'))).toBe('allowed');

    await assertSucceeds(
      salesDb.doc('salesOffers/offer_new_1').set({
        ownerId: 'uid-sales-1',
        refNumber: 'OF/2026/002',
        revisionNumber: 1,
        revisionDescription: '',
        documentDate: '2026-11-10',
        validDays: 30,
        status: 'draft',
        clientName: 'Test Firma',
        clientDetails: '',
        clientEmail: '',
        siteName: '',
        installationType: 'CCTV',
        systemName: 'Hikvision',
        manufacturerCountry: '',
        preparedBy: 'Jan Handlowiec',
        installationMaterialsNet: 0,
        cablingWorkNet: 0,
        mountingWorkNet: 0,
        commissioningWorkNet: 0,
        trainingNet: 0,
        designDocsNet: 0,
        asBuiltDocsNet: 0,
        equipmentTotalNet: 0,
        totalNet: 0,
        equipmentItems: [],
        commercialTerms: '',
        internalNotes: '',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
  });

  it('5. Active sales employee: unpermitted modules, self-escalation (status/role/roles/grants/denies), and Google lockdown denied', async () => {
    const salesDb = testEnv
      .authenticatedContext('uid-sales-1', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertFails(salesDb.collection('vehicles').get());
    await assertFails(salesDb.doc('vehicles/veh_1/privateFinancials/costs').get());
    await assertFails(salesDb.collection('recurringInvoices').get());
    await assertFails(salesDb.collection('foreignPackages').get());
    await assertFails(salesDb.collection('authorizedMembers').get());
    await assertFails(salesDb.doc('authorizedMembers/admin_ops_add_pl').get());
    await assertFails(salesDb.collection('roles').get());
    await assertFails(salesDb.collection('rbacAuditLogs').get());

    // Self-escalation attempts on own authorizedMembers doc
    await assertFails(
      salesDb.doc('authorizedMembers/handlowiec_add_pl').update({
        status: 'revoked',
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      salesDb.doc('authorizedMembers/handlowiec_add_pl').update({
        role: 'admin',
        roles: ['admin'],
        grants: ['fleet.view', 'admin.manage_team'],
        denies: [],
        updatedAt: serverTs(),
      })
    );
    await assertFails(salesDb.doc('authorizedMembers/handlowiec_add_pl').delete());
    await assertFails(
      salesDb.doc('roles/hacker_role').set({
        id: 'hacker_role',
        name: 'Hacker',
        description: '',
        permissions: ['admin.manage_team'],
        isSystemAdmin: false,
        isSystemTemplate: false,
        archived: false,
        version: 1,
        createdBy: 'uid-sales-1',
        updatedBy: 'uid-sales-1',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Active employee authenticating via blocked Google provider is denied while lock is enabled
    const salesGoogleDb = testEnv
      .authenticatedContext('uid-sales-google', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertFails(salesGoogleDb.collection('salesOffers').get());
    await assertFails(salesGoogleDb.doc('authorizedMembers/handlowiec_add_pl').get());
  });

  it('6. Mid-session revocation immediately blocks read and onSnapshot subscription in Firestore', async () => {
    const memberDb = testEnv
      .authenticatedContext('uid-hik-1', {
        email: 'hik@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // First verify active member reads hikvisionOrders (before revocation)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'member', 'sales', 'support', 'service'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Admin',
          member: 'Member',
          sales: 'Sales',
          support: 'Support',
          service: 'Service',
        },
        permRoles: {
          'hikvision.view': ['admin', 'member'],
          'sales.view': ['admin', 'sales'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });
    });

    await assertSucceeds(memberDb.collection('hikvisionOrders').get());
    expect(await subscribeOnce(memberDb.collection('hikvisionOrders'))).toBe('allowed');

    // Keep an active live onSnapshot stream open BEFORE revoking
    const liveStreamEvents: string[] = [];
    const liveUnsub = memberDb.collection('hikvisionOrders').onSnapshot(
      (snap) => {
        liveStreamEvents.push(snap.metadata.fromCache ? 'cache' : 'server');
      },
      (err: { code?: string }) => {
        liveStreamEvents.push(err?.code || 'error');
      }
    );
    await new Promise((r) => setTimeout(r, 250));

    // Simulate admin revoking member mid-session
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('authorizedMembers/hik_add_pl').update({
        status: 'revoked',
      });
    });

    await new Promise((r) => setTimeout(r, 400));
    liveUnsub();
    // Document whether an already-open Firestore Watch stream emits permission-denied when rules dependency changes
    // (Note: client app also subscribes directly to authorizedMembers/{id} in useTeamAccess.ts to force signOut)
    await assertFails(memberDb.collection('hikvisionOrders').get());

    // A fresh uncached client context subscribing after revocation must receive permission-denied
    const freshAfterRevokeDb = testEnv
      .authenticatedContext('uid-hik-1', {
        email: 'hik@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    expect(await subscribeOnce(freshAfterRevokeDb.collection('hikvisionOrders'))).toBe('permission-denied');
    expect(liveStreamEvents.length).toBeGreaterThanOrEqual(1);
  });

  it('7. [Pre-init] Regular admin reads & audit log immutability', async () => {
    const adminDb = testEnv
      .authenticatedContext('uid-admin-1', {
        email: 'admin.ops@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertSucceeds(adminDb.collection('authorizedMembers').get());
    await assertSucceeds(adminDb.collection('vehicles').get());
    await assertSucceeds(adminDb.collection('rbacAuditLogs').get());

    // rbacAuditLogs are immutable even for admin
    await assertFails(adminDb.doc('rbacAuditLogs/rlog_1').update({ summary: 'tampered' }));
    await assertFails(adminDb.doc('rbacAuditLogs/rlog_1').delete());
  });

  it('8. [Pre-init] Regular admin create/revoke on authorizedMembers (checks 1000-expression limit)', async () => {
    const adminDb = testEnv
      .authenticatedContext('uid-admin-1', {
        email: 'admin.ops@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertSucceeds(
      adminDb.doc('authorizedMembers/new_emp_add_pl').set({
        email: 'new.emp@add.pl',
        displayName: 'Nowy Pracownik',
        role: 'support',
        roles: ['support'],
        status: 'active',
        addedBy: 'uid-admin-1',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
    await assertSucceeds(
      adminDb.doc('authorizedMembers/new_emp_add_pl').update({
        status: 'revoked',
        updatedAt: serverTs(),
      })
    );
  });

  it('9. Bootstrapped admins preserve access only when unseeded or active, and are strictly blocked when status=revoked', async () => {
    const bootstrapPrimaryDb = testEnv
      .authenticatedContext('uid-boot-1', {
        email: 'add.bohema@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

    await assertSucceeds(bootstrapPrimaryDb.collection('authorizedMembers').get());
    await assertSucceeds(bootstrapPrimaryDb.collection('vehicles').get());
    await assertSucceeds(
      bootstrapPrimaryDb.doc('authorizedMembers/boot_emp_add_pl').set({
        email: 'boot.emp@add.pl',
        displayName: 'Boot Added',
        role: 'member',
        roles: ['member'],
        status: 'active',
        addedBy: 'uid-boot-1',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Bootstrap email explicitly marked status='revoked' in authorizedMembers MUST be blocked!
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('authorizedMembers/inna_didenko46_gmail_com').set({
        email: 'inna.didenko46@gmail.com',
        displayName: 'Bootstrapped Account',
        role: 'admin',
        roles: ['admin'],
        status: 'revoked',
        addedBy: 'uid-admin-1',
        createdAt: now,
        updatedAt: now,
      });
    });

    const bootstrapRevokedDb = testEnv
      .authenticatedContext('uid-boot-2', {
        email: 'inna.didenko46@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

    // Own doc read stays permitted only so client listener detects status == 'revoked' and signs out
    await assertSucceeds(bootstrapRevokedDb.doc('authorizedMembers/inna_didenko46_gmail_com').get());
    await assertFails(bootstrapRevokedDb.collection('vehicles').get());
    await assertFails(bootstrapRevokedDb.doc('vehicles/veh_1').get());
    await assertFails(bootstrapRevokedDb.collection('salesOffers').get());
    await assertFails(bootstrapRevokedDb.collection('authorizedMembers').get());
    await assertFails(bootstrapRevokedDb.doc('rbacConfig/roleMatrix').get());
    expect(await subscribeOnce(bootstrapRevokedDb.collection('vehicles'))).toBe('permission-denied');
  });

  it('10a. [Initialized Dynamic RBAC] sales & admin single-perm reads, admin member creation, direct deny, and fail-closed unknown role', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'member', 'sales', 'support', 'service'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Administrator',
          member: 'Członek zespołu',
          sales: 'Handlowiec',
          support: 'Support',
          service: 'Serwis',
        },
        permRoles: {
          'companies.view': ['admin', 'member', 'sales', 'service'],
          'sales.view': ['admin', 'sales'],
          'sales.create': ['admin', 'sales'],
          'sales.edit': ['admin', 'sales'],
          'sales.delete': ['admin', 'sales'],
          'finance.offers_pricing': ['admin', 'sales'],
          'finance.fleet_costs': ['admin'],
          'finance.contracts_services': ['admin'],
          'invoices.view': ['admin'],
          'fleet.view': ['admin', 'member'],
          'admin.manage_team': ['admin'],
          'admin.manage_roles': ['admin'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });

      await ctx.firestore().doc('authorizedMembers/deny_sales_add_pl').set({
        email: 'deny.sales@add.pl',
        displayName: 'Sales With Deny',
        role: 'sales',
        roles: ['sales'],
        denies: ['sales.delete', 'finance.offers_pricing'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await ctx.firestore().doc('authorizedMembers/unknown_role_add_pl').set({
        email: 'unknown.role@add.pl',
        displayName: 'Unknown Role',
        role: 'archived_custom',
        roles: ['archived_custom'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
    });

    const salesDb = testEnv
      .authenticatedContext('uid-sales-1', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertSucceeds(salesDb.collection('salesOffers').get());

    const adminDb = testEnv
      .authenticatedContext('uid-admin-1', {
        email: 'admin.ops@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertSucceeds(
      adminDb.doc('authorizedMembers/dyn_emp_add_pl').set({
        email: 'dyn.emp@add.pl',
        displayName: 'Dyn Employee',
        role: 'sales',
        roles: ['sales'],
        status: 'active',
        addedBy: 'uid-admin-1',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    const denySalesDb = testEnv
      .authenticatedContext('uid-deny-sales', {
        email: 'deny.sales@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertSucceeds(denySalesDb.collection('salesOffers').get());
    await assertFails(denySalesDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());
    await assertFails(denySalesDb.doc('salesOffers/offer_1').delete());

    const unknownRoleDb = testEnv
      .authenticatedContext('uid-unknown-role', {
        email: 'unknown.role@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertFails(unknownRoleDb.collection('vehicles').get());
    await assertFails(unknownRoleDb.collection('salesOffers').get());
  });

  it('10b. [Initialized Dynamic RBAC] privateFinancials subcollections (multi-hasPerm 1000-expression limit check)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'member', 'sales', 'support', 'service'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Administrator',
          member: 'Członek zespołu',
          sales: 'Handlowiec',
          support: 'Support',
          service: 'Serwis',
        },
        permRoles: {
          'sales.view': ['admin', 'sales'],
          'finance.offers_pricing': ['admin', 'sales'],
          'fleet.view': ['admin', 'member'],
          'finance.fleet_costs': ['admin'],
          'invoices.view': ['admin'],
          'finance.contracts_services': ['admin'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });
    });

    const salesDb = testEnv
      .authenticatedContext('uid-sales-1', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertSucceeds(salesDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());
  });

  it('11. Public order trackers allow single get of active valid token without login, block list/writes/inactive/malformed, and reject private fields', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();

    // Valid active tracker read allowed
    const snap = await assertSucceeds(
      unauthDb.doc('publicOrderTrackers/trk_1234567890abcdef1234567890abcdef').get()
    );
    expect(snap.exists).toBe(true);
    const data = snap.data()!;
    expect(data).not.toHaveProperty('note');
    expect(data).not.toHaveProperty('offerCode');
    expect(data).not.toHaveProperty('sapNumber');

    // Listing, inactive, short/malformed tokens, and writes denied
    await assertFails(unauthDb.collection('publicOrderTrackers').get());
    await assertFails(
      unauthDb.doc('publicOrderTrackers/trk_inactive_1234567890abcdef123456').get()
    );
    await assertFails(unauthDb.doc('publicOrderTrackers/short_token').get());
    await assertFails(
      unauthDb.doc('publicOrderTrackers/trk_spoof_1234567890abcdef12345678').set({
        ownerId: 'anon',
        orderId: 'order_1',
        zdNumber: 'ZD-1',
        publicLabel: 'Fake',
        currentStage: 1,
        statusTitle: 'Fake',
        hasOfferCode: false,
        acceptedOnHik: false,
        hasSapNumber: false,
        completed: false,
        active: true,
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Even authorized Hikvision editor cannot inject private fields into publicOrderTrackers
    const hikDb = testEnv
      .authenticatedContext('uid-hik-1', {
        email: 'hik@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    await assertFails(
      hikDb.doc('publicOrderTrackers/trk_private_leak_1234567890abcdef').set({
        ownerId: 'uid-hik-1',
        orderId: 'order_1',
        zdNumber: 'ZD-1/2026',
        publicLabel: 'OK',
        note: 'SECRET',
        offerCode: 'HIK-99',
        currentStage: 2,
        statusTitle: 'Status',
        hasOfferCode: true,
        acceptedOnHik: false,
        hasSapNumber: false,
        completed: false,
        active: true,
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
  });

  it('12. [Initialized Dynamic RBAC] 5-role union, grants & denies precedence, and parent .view gate', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'r_insp', 'r_fleet', 'r_inv', 'r_sales', 'r_pkg'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Admin',
          r_insp: 'Przeglądy',
          r_fleet: 'Flota',
          r_inv: 'Faktury',
          r_sales: 'Sprzedaż',
          r_pkg: 'Paczki',
        },
        permRoles: {
          'admin.manage_team': ['admin'],
          'admin.manage_roles': ['admin'],
          'inspections.view': ['admin', 'r_insp'],
          'inspections.edit': ['admin', 'r_insp'],
          'fleet.view': ['admin', 'r_fleet'],
          'fleet.create': ['admin', 'r_fleet'],
          'invoices.view': ['admin', 'r_inv'],
          'finance.contracts_services': ['admin', 'r_inv'],
          'sales.view': ['admin', 'r_sales'],
          'finance.offers_pricing': ['admin', 'r_sales'],
          'packages.view': ['admin', 'r_pkg'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });

      await ctx.firestore().doc('authorizedMembers/multi_add_pl').set({
        email: 'multi@add.pl',
        displayName: 'Multi Role Worker',
        role: 'r_fleet',
        roles: ['r_insp', 'r_fleet', 'r_inv', 'r_sales', 'r_pkg'],
        grants: ['support.view', 'finance.fleet_costs'],
        denies: ['finance.contracts_services', 'fleet.create', 'inspections.view'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await ctx.firestore().doc('authorizedMembers/nofleetview_add_pl').set({
        email: 'nofleetview@add.pl',
        displayName: 'Cost Without Fleet View',
        role: 'r_sales',
        roles: ['r_sales'],
        grants: ['finance.fleet_costs'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
    });

    const multiDb = testEnv
      .authenticatedContext('uid-multi-1', {
        email: 'multi@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // Permitted via union + grants
    await assertSucceeds(multiDb.collection('vehicles').get());
    await assertSucceeds(multiDb.collection('recurringInvoices').get());
    await assertSucceeds(multiDb.collection('salesOffers').get());
    await assertSucceeds(multiDb.collection('foreignPackages').get());
    await assertSucceeds(multiDb.collection('supportLogs').get());
    await assertSucceeds(multiDb.doc('vehicles/veh_1/privateFinancials/costs').get());
    await assertSucceeds(multiDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());

    // Blocked by denies override (wins over role & grants)
    await assertFails(multiDb.doc('recurringInvoices/inv_1/privateFinancials/amounts').get());
    await assertFails(multiDb.collection('serviceInspections').get());
    await assertFails(multiDb.collection('companies').get());

    // Parent `.view` gate: holder of finance.fleet_costs WITHOUT fleet.view MUST fail on privateFinancials/costs
    const noFleetViewDb = testEnv
      .authenticatedContext('uid-nofleetview', {
        email: 'nofleetview@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    await assertFails(noFleetViewDb.doc('vehicles/veh_1/privateFinancials/costs').get());
  });

  it('13. [Initialized Dynamic RBAC] All modules and all 4 privateFinancials subcollections work under 1000-expression limit', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'viewer_no_fin', 'fin_all'],
        systemAdminRoleIds: ['admin'],
        roleNames: {
          admin: 'Administrator',
          viewer_no_fin: 'Widok bez finansów',
          fin_all: 'Pełny dostęp',
        },
        permRoles: {
          'admin.manage_team': ['admin'],
          'admin.manage_roles': ['admin'],
          'admin.manage_scheduler': ['admin', 'fin_all'],
          'admin.view_audit': ['admin', 'fin_all'],
          'fleet.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'invoices.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'inspections.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'sales.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'hikvision.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'support.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'companies.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'packages.view': ['admin', 'viewer_no_fin', 'fin_all'],
          'finance.fleet_costs': ['admin', 'fin_all'],
          'finance.contracts_services': ['admin', 'fin_all'],
          'finance.offers_pricing': ['admin', 'fin_all'],
          'finance.offers_margins': ['admin', 'fin_all'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });

      await ctx.firestore().doc('authorizedMembers/viewer_add_pl').set({
        email: 'viewer@add.pl',
        displayName: 'Viewer No Finance',
        role: 'viewer_no_fin',
        roles: ['viewer_no_fin'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });

      await ctx.firestore().doc('authorizedMembers/fin_add_pl').set({
        email: 'fin@add.pl',
        displayName: 'Finance Full Reader',
        role: 'fin_all',
        roles: ['fin_all'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
    });

    const viewerDb = testEnv
      .authenticatedContext('uid-viewer-1', {
        email: 'viewer@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();
    const finDb = testEnv
      .authenticatedContext('uid-fin-1', {
        email: 'fin@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // Viewer without finance permissions reads parent collections cleanly...
    await assertSucceeds(viewerDb.collection('vehicles').get());
    await assertSucceeds(viewerDb.collection('recurringInvoices').get());
    await assertSucceeds(viewerDb.collection('serviceInspections').get());
    await assertSucceeds(viewerDb.collection('salesOffers').get());
    // ...and is denied on ALL 4 privateFinancials subcollections
    await assertFails(viewerDb.doc('vehicles/veh_1/privateFinancials/costs').get());
    await assertFails(viewerDb.doc('recurringInvoices/inv_1/privateFinancials/amounts').get());
    await assertFails(viewerDb.doc('serviceInspections/insp_1/privateFinancials/amounts').get());
    await assertFails(viewerDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());

    // Fin reader succeeds on ALL 4 privateFinancials subcollections + all operational collections without 1000-expression errors
    await assertSucceeds(finDb.doc('vehicles/veh_1/privateFinancials/costs').get());
    await assertSucceeds(finDb.doc('recurringInvoices/inv_1/privateFinancials/amounts').get());
    await assertSucceeds(finDb.doc('serviceInspections/insp_1/privateFinancials/amounts').get());
    await assertSucceeds(finDb.doc('salesOffers/offer_1/privateFinancials/pricing').get());
    await assertSucceeds(finDb.collection('vehicles/veh_1/serviceLogs').get());
    await assertSucceeds(finDb.collection('reminders').get());
    await assertSucceeds(finDb.collection('hikvisionOrders').get());
    await assertSucceeds(finDb.collection('supportLogs').get());
    await assertSucceeds(finDb.collection('supportClients').get());
    await assertSucceeds(finDb.collection('offerCatalog').get());
    await assertSucceeds(finDb.collection('companies').get());
    await assertSucceeds(finDb.collection('foreignPackages').get());
    await assertSucceeds(finDb.collection('auditLogs').get());
    await assertSucceeds(finDb.doc('moduleSettings/hikvision').get());
    await assertSucceeds(finDb.doc('moduleSettings/backgroundReminders').get());
  });

  it('14. Last-Admin Protection: pre-init, post-init direct writes, role edits/archiving, stale revision & 2->1 removal', async () => {
    const adminDb = testEnv
      .authenticatedContext('uid-admin-1', {
        email: 'admin.ops@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // 14a. Pre-init: single regular admin cannot self-revoke, self-demote, deny own admin perms, or self-delete
    await assertFails(
      adminDb.doc('authorizedMembers/admin_ops_add_pl').update({
        status: 'revoked',
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      adminDb.doc('authorizedMembers/admin_ops_add_pl').update({
        role: 'sales',
        roles: ['sales'],
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      adminDb.doc('authorizedMembers/admin_ops_add_pl').update({
        denies: ['admin.manage_team', 'admin.manage_roles'],
        updatedAt: serverTs(),
      })
    );
    await assertFails(adminDb.doc('authorizedMembers/admin_ops_add_pl').delete());

    // 14b. Initialize Dynamic RBAC + AdminRegistry with 1 regular admin ('admin_ops_add_pl')
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const now = nowTs();
      await ctx.firestore().doc('roles/admin').set({
        id: 'admin',
        name: 'Administrator',
        description: 'System admin',
        permissions: ['admin.manage_team', 'admin.manage_roles', 'fleet.view'],
        isSystemAdmin: true,
        isSystemTemplate: true,
        archived: false,
        version: 1,
        createdBy: 'uid-seed',
        updatedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
      await ctx.firestore().doc('roles/custom_admin').set({
        id: 'custom_admin',
        name: 'Delegowany Admin',
        description: 'Custom admin role',
        permissions: ['admin.manage_team', 'admin.manage_roles'],
        isSystemAdmin: false,
        isSystemTemplate: false,
        archived: false,
        version: 1,
        createdBy: 'uid-seed',
        updatedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
      await ctx.firestore().doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        maxRolesPerUser: 5,
        activeRoleIds: ['admin', 'custom_admin'],
        systemAdminRoleIds: ['admin'],
        roleNames: { admin: 'Administrator', custom_admin: 'Delegowany Admin' },
        permRoles: {
          'admin.manage_team': ['admin', 'custom_admin'],
          'admin.manage_roles': ['admin', 'custom_admin'],
          'fleet.view': ['admin'],
        },
        updatedAt: now,
        updatedBy: 'uid-seed',
      });
      await ctx.firestore().doc('rbacConfig/adminRegistry').set({
        activeAdminIds: ['admin_ops_add_pl'],
        minActiveAdmins: 1,
        revision: 1,
        updatedAt: now,
        updatedBy: 'uid-seed',
      });
    });

    // Direct writes removing the sole regular admin post-init fail
    await assertFails(
      adminDb.doc('authorizedMembers/admin_ops_add_pl').update({
        status: 'revoked',
        updatedAt: serverTs(),
      })
    );
    await assertFails(adminDb.doc('authorizedMembers/admin_ops_add_pl').delete());
    await assertFails(
      adminDb.doc('rbacConfig/adminRegistry').update({
        activeAdminIds: [],
        minActiveAdmins: 1,
        revision: 2,
        updatedAt: serverTs(),
        updatedBy: 'uid-admin-1',
      })
    );
    // Stale revision on adminRegistry update fails
    await assertFails(
      adminDb.doc('rbacConfig/adminRegistry').update({
        activeAdminIds: ['admin_ops_add_pl'],
        minActiveAdmins: 1,
        revision: 1,
        updatedAt: serverTs(),
        updatedBy: 'uid-admin-1',
      })
    );
    // Role update removing admin permissions on sole admin role or archiving protected role fails
    await assertFails(
      adminDb.doc('roles/admin').update({
        permissions: ['fleet.view'],
        version: 2,
        updatedBy: 'uid-admin-1',
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      adminDb.doc('roles/admin').update({
        archived: true,
        version: 2,
        updatedBy: 'uid-admin-1',
        updatedAt: serverTs(),
      })
    );

    // 14c. Add a 2nd regular admin atomically with adminRegistry update -> SUCCEEDS
    const addSecondBatch = adminDb.batch();
    addSecondBatch.set(adminDb.doc('authorizedMembers/admin2_add_pl'), {
      email: 'admin2@add.pl',
      displayName: 'Drugi Admin',
      role: 'custom_admin',
      roles: ['custom_admin'],
      status: 'active',
      addedBy: 'uid-admin-1',
      createdAt: serverTs(),
      updatedAt: serverTs(),
    });
    addSecondBatch.update(adminDb.doc('rbacConfig/adminRegistry'), {
      activeAdminIds: ['admin2_add_pl', 'admin_ops_add_pl'],
      minActiveAdmins: 1,
      revision: 2,
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-1',
    });
    await assertSucceeds(addSecondBatch.commit());

    // 14d. Valid 2 -> 1 removal (suspending admin_ops_add_pl while keeping admin2_add_pl) SUCCEEDS
    const removeFirstBatch = adminDb.batch();
    removeFirstBatch.update(adminDb.doc('authorizedMembers/admin_ops_add_pl'), {
      status: 'revoked',
      updatedAt: serverTs(),
    });
    removeFirstBatch.update(adminDb.doc('rbacConfig/adminRegistry'), {
      activeAdminIds: ['admin2_add_pl'],
      minActiveAdmins: 1,
      revision: 3,
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-1',
    });
    await assertSucceeds(removeFirstBatch.commit());

    // Now attempting to strip admin2_add_pl (remaining 1 admin) by archiving custom_admin FAILS
    const admin2Db = testEnv
      .authenticatedContext('uid-admin-2', {
        email: 'admin2@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    const archiveCustomBatch = admin2Db.batch();
    archiveCustomBatch.update(admin2Db.doc('roles/custom_admin'), {
      archived: true,
      version: 2,
      updatedBy: 'uid-admin-2',
      updatedAt: serverTs(),
    });
    archiveCustomBatch.update(admin2Db.doc('rbacConfig/roleMatrix'), {
      initialized: true,
      revision: 2,
      maxRolesPerUser: 5,
      activeRoleIds: ['admin'],
      systemAdminRoleIds: ['admin'],
      roleNames: { admin: 'Administrator' },
      permRoles: {
        'admin.manage_team': ['admin'],
        'admin.manage_roles': ['admin'],
        'fleet.view': ['admin'],
      },
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-2',
    });
    archiveCustomBatch.update(admin2Db.doc('rbacConfig/adminRegistry'), {
      activeAdminIds: ['admin2_add_pl'],
      minActiveAdmins: 1,
      revision: 4,
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-2',
    });
    await assertFails(archiveCustomBatch.commit());

    // 14e. Valid single-doc admin/role updates & 4-doc RBAC transaction (roles + roleMatrix + adminRegistry + rbacAuditLogs) SUCCEED under expression & read limits
    await assertSucceeds(
      admin2Db.doc('authorizedMembers/admin2_add_pl').update({
        displayName: 'Drugi Admin Po Edycji',
        updatedAt: serverTs(),
      })
    );

    const roleUpdateBatch = admin2Db.batch();
    roleUpdateBatch.update(admin2Db.doc('roles/custom_admin'), {
      permissions: ['admin.manage_team', 'admin.manage_roles', 'fleet.view'],
      version: 2,
      updatedBy: 'uid-admin-2',
      updatedAt: serverTs(),
    });
    roleUpdateBatch.update(admin2Db.doc('rbacConfig/roleMatrix'), {
      initialized: true,
      revision: 2,
      maxRolesPerUser: 5,
      activeRoleIds: ['admin', 'custom_admin'],
      systemAdminRoleIds: ['admin'],
      roleNames: { admin: 'Administrator', custom_admin: 'Delegowany Admin' },
      permRoles: {
        'admin.manage_team': ['admin', 'custom_admin'],
        'admin.manage_roles': ['admin', 'custom_admin'],
        'fleet.view': ['admin', 'custom_admin'],
      },
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-2',
    });
    roleUpdateBatch.update(admin2Db.doc('rbacConfig/adminRegistry'), {
      activeAdminIds: ['admin2_add_pl'],
      minActiveAdmins: 1,
      revision: 4,
      updatedAt: serverTs(),
      updatedBy: 'uid-admin-2',
    });
    roleUpdateBatch.set(admin2Db.doc('rbacAuditLogs/rlog_tx_1'), {
      actorUid: 'uid-admin-2',
      actorEmail: 'admin2@add.pl',
      actorName: 'Drugi Admin Po Edycji',
      action: 'role_updated',
      targetType: 'role',
      targetId: 'custom_admin',
      targetLabel: 'Delegowany Admin',
      summary: 'Dodano fleet.view',
      createdAt: serverTs(),
    });
    await assertSucceeds(roleUpdateBatch.commit());
  });

  it('15. Enforces ETAP 4A.2 serviceContracts, independent warranties & strict finance.contracts_services isolation', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = nowTs();
      await db.doc('authorizedMembers/serwis_op_add_pl').set({
        email: 'serwis.op@add.pl',
        displayName: 'Serwisant Operacyjny',
        role: 'service',
        roles: ['service'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
      await db.doc('authorizedMembers/support_add_pl').set({
        email: 'support@add.pl',
        displayName: 'Pracownik Support',
        role: 'support',
        roles: ['support'],
        status: 'active',
        addedBy: 'uid-seed',
        createdAt: now,
        updatedAt: now,
      });
    });

    const adminDb = testEnv
      .authenticatedContext('uid-admin-1', {
        email: 'admin.ops@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    const serviceDb = testEnv
      .authenticatedContext('uid-serwis-1', {
        email: 'serwis.op@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    const salesDb = testEnv
      .authenticatedContext('uid-sales-1', {
        email: 'handlowiec@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    const supportDb = testEnv
      .authenticatedContext('uid-support-1', {
        email: 'support@add.pl',
        email_verified: true,
        firebase: { sign_in_provider: 'password' },
      })
      .firestore();

    // Admin creates operational contract + isolated financials + independent warranty
    await assertSucceeds(
      adminDb.doc('serviceContracts/cnt_emu_1').set({
        ownerId: 'uid-admin-1',
        contractNumber: 'SLA/2026/EMU',
        title: 'Stała obsługa CCTV + KD',
        companyId: 'cmp_1',
        clientName: 'Klient Test Sp. z o.o.',
        siteIds: ['site_1', 'site_2'],
        siteNames: ['Hala 1', 'Biuro'],
        systemScope: ['CCTV', 'KD'],
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        autoRenew: true,
        slaResponseHours: 8,
        slaResolutionHours: 24,
        includedSupportHoursMonth: 4,
        notes: '',
        annexes: [],
        reminderThresholdsDays: [90, 60, 30, 7],
        notifiedMilestones: [],
        status: 'active',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Reject financial fields on operational serviceContracts doc
    await assertFails(
      adminDb.doc('serviceContracts/cnt_emu_bad').set({
        ownerId: 'uid-admin-1',
        contractNumber: 'SLA/BAD',
        title: 'Wyciek kwoty',
        companyId: 'cmp_1',
        clientName: 'Klient Test',
        siteIds: [],
        systemScope: ['CCTV'],
        validFrom: '2026-01-01',
        validTo: '2026-12-31',
        autoRenew: false,
        slaResponseHours: 8,
        includedSupportHoursMonth: 0,
        notes: '',
        annexes: [],
        monthlyFeeNetPln: 5000,
        status: 'active',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    await assertSucceeds(
      adminDb.doc('serviceContracts/cnt_emu_1/privateFinancials/contracts').set({
        ownerId: 'uid-admin-1',
        parentId: 'cnt_emu_1',
        monthlyFeeNetPln: 3200,
        hourlyOvertimeRateNetPln: 220,
        billingCycle: 'monthly',
        currency: 'PLN',
        updatedAt: serverTs(),
      })
    );

    await assertSucceeds(
      adminDb.doc('warranties/war_emu_1').set({
        ownerId: 'uid-admin-1',
        warrantyNumber: 'GW/2026/EMU',
        title: 'Gwarancja wykonawcza ADD',
        companyId: 'cmp_1',
        clientName: 'Klient Test Sp. z o.o.',
        siteId: 'site_1',
        siteName: 'Hala 1',
        installationScope: 'Instalacja CCTV',
        warrantyType: 'add_workmanship',
        providerName: 'ADD Bohema',
        handoverDate: '2026-02-01',
        validFrom: '2026-02-01',
        validTo: '2028-02-01',
        terms: 'Przegląd co 12 m-cy.',
        requiredInspectionIntervalMonths: 12,
        reminderThresholdsDays: [90, 60, 30, 7],
        notifiedMilestones: [],
        status: 'active',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Operational service user can read serviceContracts & warranties, CANNOT read/write privateFinancials/contracts
    await assertSucceeds(serviceDb.doc('serviceContracts/cnt_emu_1').get());
    await assertSucceeds(serviceDb.doc('warranties/war_emu_1').get());
    await assertFails(serviceDb.doc('serviceContracts/cnt_emu_1/privateFinancials/contracts').get());
    await assertFails(
      serviceDb.doc('serviceContracts/cnt_emu_1/privateFinancials/contracts').set({
        ownerId: 'uid-serwis-1',
        parentId: 'cnt_emu_1',
        monthlyFeeNetPln: 100,
        hourlyOvertimeRateNetPln: 50,
        billingCycle: 'monthly',
        currency: 'PLN',
        updatedAt: serverTs(),
      })
    );

    // Reject inverted chronological dates (validTo < validFrom) in contracts and warranties
    await assertFails(
      adminDb.doc('serviceContracts/cnt_emu_bad_dates').set({
        ownerId: 'uid-admin-1',
        contractNumber: 'SLA/BADDATE',
        title: 'Odwrócone daty',
        companyId: 'cmp_1',
        clientName: 'Klient Test',
        siteIds: [],
        systemScope: ['CCTV'],
        validFrom: '2026-12-31',
        validTo: '2026-01-01',
        autoRenew: false,
        slaResponseHours: 8,
        slaResolutionHours: 24,
        includedSupportHoursMonth: 0,
        notes: '',
        annexes: [],
        status: 'active',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );
    await assertFails(
      adminDb.doc('warranties/war_emu_bad_dates').set({
        ownerId: 'uid-admin-1',
        warrantyNumber: 'GW/BADDATE',
        title: 'Odwrócone daty',
        companyId: 'cmp_1',
        clientName: 'Klient Test',
        warrantyType: 'add_workmanship',
        providerName: 'ADD Bohema',
        handoverDate: '2026-02-01',
        validFrom: '2027-01-01',
        validTo: '2026-01-01',
        terms: 'Test',
        status: 'active',
        createdAt: serverTs(),
        updatedAt: serverTs(),
      })
    );

    // Support & Sales roles denied even operational access to serviceContracts and warranties
    await assertFails(supportDb.doc('serviceContracts/cnt_emu_1').get());
    await assertFails(supportDb.doc('warranties/war_emu_1').get());
    await assertFails(salesDb.doc('serviceContracts/cnt_emu_1').get());
    await assertFails(salesDb.doc('warranties/war_emu_1').get());
  });
});
