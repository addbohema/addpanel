// @vitest-environment node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServerApp, type VerifiedAuthUser } from '../../server';
import {
  checkMemberRevocationStatus,
  fetchLiveServerMemberAccess,
  resolveMemberAccessFromFirestoreDocs,
  type FirestoreRestDocument,
} from './rbacServerResolver';

const EXPECTED_DENIAL_MSG =
  'Brak dostępu do ADD Panel. Aplikacja jest przeznaczona wyłącznie dla autoryzowanych pracowników firmy ADD. Skontaktuj się z administratorem.';

const TOKENS: Record<string, VerifiedAuthUser | null> = {
  'token-unverified': null,
  'token-unknown-google': {
    uid: 'uid-stranger-google',
    email: 'stranger@gmail.com',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-unknown-email': {
    uid: 'uid-outsider',
    email: 'outsider@external.com',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-revoked-emp': {
    uid: 'uid-revoked',
    email: 'revoked.worker@add.pl',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-active-sales': {
    uid: 'uid-sales',
    email: 'handlowiec@add.pl',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-active-admin': {
    uid: 'uid-admin',
    email: 'admin.ops@add.pl',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-active-fleet': {
    uid: 'uid-fleet-1',
    email: 'flota@add.pl',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-scheduler-fleet-only': {
    uid: 'uid-sched-fleet',
    email: 'sched.fleet@add.pl',
    emailVerified: true,
    signInProvider: 'password',
  },
  'token-bootstrap-admin': {
    uid: 'uid-bootstrap',
    email: 'add.bohema@gmail.com',
    emailVerified: true,
    signInProvider: 'google.com',
  },
  'token-bootstrap-revoked': {
    uid: 'uid-bootstrap-revoked',
    email: 'inna.didenko46@gmail.com',
    emailVerified: true,
    signInProvider: 'google.com',
  },
};

const MEMBER_DOCS: Record<string, FirestoreRestDocument | null> = {
  'revoked_worker_add_pl': {
    fields: {
      email: { stringValue: 'revoked.worker@add.pl' },
      role: { stringValue: 'member' },
      roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
      status: { stringValue: 'revoked' },
    },
  },
  'handlowiec_add_pl': {
    fields: {
      email: { stringValue: 'handlowiec@add.pl' },
      role: { stringValue: 'sales' },
      roles: { arrayValue: { values: [{ stringValue: 'sales' }] } },
      status: { stringValue: 'active' },
    },
  },
  'admin_ops_add_pl': {
    fields: {
      email: { stringValue: 'admin.ops@add.pl' },
      role: { stringValue: 'admin' },
      roles: { arrayValue: { values: [{ stringValue: 'admin' }] } },
      status: { stringValue: 'active' },
    },
  },
  'flota_add_pl': {
    fields: {
      email: { stringValue: 'flota@add.pl' },
      role: { stringValue: 'member' },
      roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
      grants: { arrayValue: { values: [{ stringValue: 'fleet.view' }] } },
      status: { stringValue: 'active' },
    },
  },
  'sched_fleet_add_pl': {
    fields: {
      email: { stringValue: 'sched.fleet@add.pl' },
      role: { stringValue: 'member' },
      roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
      denies: {
        arrayValue: {
          values: [
            { stringValue: 'invoices.view' },
            { stringValue: 'hikvision.view' },
            { stringValue: 'inspections.view' },
            { stringValue: 'support.view' },
            { stringValue: 'contracts.view' },
            { stringValue: 'finance.contracts_services' },
          ],
        },
      },
      grants: {
        arrayValue: {
          values: [{ stringValue: 'fleet.view' }, { stringValue: 'admin.manage_scheduler' }],
        },
      },
      status: { stringValue: 'active' },
    },
  },
  'inna_didenko46_gmail_com': {
    fields: {
      email: { stringValue: 'inna.didenko46@gmail.com' },
      role: { stringValue: 'admin' },
      roles: { arrayValue: { values: [{ stringValue: 'admin' }] } },
      status: { stringValue: 'revoked' },
    },
  },
};

function makeFakeFirestoreFetch(docsMap: Record<string, FirestoreRestDocument | null>) {
  return async function fakeFirestoreFetch(input: RequestInfo | URL): Promise<Response> {
    const url = String(input);
    if (url.endsWith('/documents/rbacConfig/roleMatrix')) {
      return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
    }
    const match = url.match(/\/documents\/authorizedMembers\/([^/?]+)/);
    if (match) {
      const docId = decodeURIComponent(match[1]);
      const doc = docsMap[docId];
      if (!doc) {
        return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404 });
      }
      return new Response(JSON.stringify(doc), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { code: 403 } }), { status: 403 });
  };
}

const fakeFirestoreFetch = makeFakeFirestoreFetch(MEMBER_DOCS);

describe('Server API & RBAC Access Lockdown', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createServerApp({
      projectId: 'test-add-project',
      databaseId: '(default)',
      resetStateForTests: true,
      verifyToken: async (token) => TOKENS[token] ?? null,
      resolveAccess: async (params) =>
        fetchLiveServerMemberAccess({
          ...params,
          fetchFn: fakeFirestoreFetch as unknown as typeof fetch,
        }),
      checkEmailRevocationStatus: async ({ idToken, email }) =>
        checkMemberRevocationStatus({
          projectId: 'test-add-project',
          databaseId: '(default)',
          idToken,
          email,
          fetchFn: fakeFirestoreFetch as unknown as typeof fetch,
        }),
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  const privateEndpoints: Array<{ method: 'GET' | 'POST'; path: string; body?: unknown }> = [
    { method: 'GET', path: '/api/notifications/config' },
    { method: 'POST', path: '/api/push/subscribe', body: { subscription: {} } },
    { method: 'POST', path: '/api/push/send', body: { title: 't', body: 'b' } },
    { method: 'POST', path: '/api/reminders/send-email', body: { to: 'a@b.pl', subject: 's', message: 'm' } },
    { method: 'POST', path: '/api/support/parse-email', body: { emailText: 'Hello support test' } },
    { method: 'POST', path: '/api/sales/parse-offer', body: { briefText: 'Klient ABC test oferty' } },
    { method: 'POST', path: '/api/sales/parse-catalog-item', body: { rawText: 'DS-2CD2047G2H-LIU' } },
    { method: 'GET', path: '/api/reminders/background-status' },
    { method: 'POST', path: '/api/reminders/background-sync', body: { enabled: false } },
    { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
    { method: 'GET', path: '/api/nonexistent-private-route' },
  ];

  async function apiCall(
    endpoint: { method: 'GET' | 'POST'; path: string; body?: unknown },
    token?: string,
    overrideBaseUrl?: string
  ) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (endpoint.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${overrideBaseUrl || baseUrl}${endpoint.path}`, {
      method: endpoint.method,
      headers,
      body: endpoint.body !== undefined ? JSON.stringify(endpoint.body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  it('keeps /api/health accessible without auth', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
  });

  it('denies all private /api/* routes with 401 when unauthenticated or invalid token', async () => {
    for (const ep of privateEndpoints) {
      const noHeader = await apiCall(ep);
      expect(noHeader.status, `${ep.method} ${ep.path} without header`).toBe(401);

      const badToken = await apiCall(ep, 'token-unverified');
      expect(badToken.status, `${ep.method} ${ep.path} invalid token`).toBe(401);
    }
  });

  it('denies unknown Google account with 403 and exact denial message across all private API routes', async () => {
    for (const ep of privateEndpoints) {
      const res = await apiCall(ep, 'token-unknown-google');
      expect(res.status, `${ep.method} ${ep.path} unknown google`).toBe(403);
      expect(res.json.error).toBe(EXPECTED_DENIAL_MSG);
    }
  });

  it('denies unknown external email account (not in authorizedMembers) with 403 across all private API routes', async () => {
    for (const ep of privateEndpoints) {
      const res = await apiCall(ep, 'token-unknown-email');
      expect(res.status, `${ep.method} ${ep.path} unknown email`).toBe(403);
      expect(res.json.error).toBe(EXPECTED_DENIAL_MSG);
    }
  });

  it('denies blocked (status=revoked) employee AND revoked bootstrap account with 403 across all private API routes', async () => {
    for (const token of ['token-revoked-emp', 'token-bootstrap-revoked']) {
      for (const ep of privateEndpoints) {
        const res = await apiCall(ep, token);
        expect(res.status, `${token} ${ep.method} ${ep.path}`).toBe(403);
        expect(res.json.error).toBe(EXPECTED_DENIAL_MSG);
      }
    }
  });

  it('allows active sales employee only on permitted API routes and blocks restricted module/admin routes', async () => {
    const configRes = await apiCall({ method: 'GET', path: '/api/notifications/config' }, 'token-active-sales');
    expect(configRes.status).toBe(200);
    expect(configRes.json).toHaveProperty('vapidPublicKey');
    expect((configRes.json as { smtpConfigured?: boolean }).smtpConfigured).toBe(false);

    // Permitted module route passes auth & permission middleware (reaches validation 400)
    const offerRes = await apiCall(
      { method: 'POST', path: '/api/sales/parse-offer', body: { briefText: 'x' } },
      'token-active-sales'
    );
    expect(offerRes.status).toBe(400);

    // Unpermitted module/admin routes return 403
    const fleetPushRes = await apiCall(
      { method: 'POST', path: '/api/push/send', body: { title: 't', body: 'b' } },
      'token-active-sales'
    );
    expect(fleetPushRes.status).toBe(403);

    const fleetSubscribeRes = await apiCall(
      {
        method: 'POST',
        path: '/api/push/subscribe',
        body: {
          subscription: {
            endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
            keys: { p256dh: 'B'.repeat(40), auth: 'A'.repeat(16) },
          },
        },
      },
      'token-active-sales'
    );
    expect(fleetSubscribeRes.status).toBe(403);

    const supportAiRes = await apiCall(
      { method: 'POST', path: '/api/support/parse-email', body: { emailText: 'Hello support test' } },
      'token-active-sales'
    );
    expect(supportAiRes.status).toBe(403);

    const schedulerRes = await apiCall(
      { method: 'GET', path: '/api/reminders/background-status' },
      'token-active-sales'
    );
    expect(schedulerRes.status).toBe(403);

    // Unknown /api/* returns JSON 404 for authenticated users
    const unknownRes = await apiCall({ method: 'GET', path: '/api/does-not-exist' }, 'token-active-sales');
    expect(unknownRes.status).toBe(404);
  });

  it('preserves access for both regular active admin and unseeded bootstrapped admin', async () => {
    for (const adminToken of ['token-active-admin', 'token-bootstrap-admin']) {
      const configRes = await apiCall({ method: 'GET', path: '/api/notifications/config' }, adminToken);
      expect(configRes.status).toBe(200);

      const bgRes = await apiCall({ method: 'GET', path: '/api/reminders/background-status' }, adminToken);
      expect(bgRes.status).toBe(200);
    }
  });

  it('resolveMemberAccessFromFirestoreDocs refuses missing, revoked, or revoked bootstrap docs', () => {
    expect(
      resolveMemberAccessFromFirestoreDocs({
        uid: 'u1',
        email: 'stranger@x.pl',
        isBootstrappedAdmin: false,
        memberDoc: null,
        roleMatrixDoc: null,
      })
    ).toBeNull();

    expect(
      resolveMemberAccessFromFirestoreDocs({
        uid: 'u2',
        email: 'blocked@add.pl',
        isBootstrappedAdmin: false,
        memberDoc: MEMBER_DOCS['revoked_worker_add_pl'],
        roleMatrixDoc: null,
      })
    ).toBeNull();

    expect(
      resolveMemberAccessFromFirestoreDocs({
        uid: 'u-boot-revoked',
        email: 'inna.didenko46@gmail.com',
        isBootstrappedAdmin: true,
        memberDoc: MEMBER_DOCS['inna_didenko46_gmail_com'],
        roleMatrixDoc: null,
      })
    ).toBeNull();

    const activeBoot = resolveMemberAccessFromFirestoreDocs({
      uid: 'u-boot-ok',
      email: 'add.bohema@gmail.com',
      isBootstrappedAdmin: true,
      memberDoc: null,
      roleMatrixDoc: null,
    });
    expect(activeBoot?.permissions.isBootstrappedAdmin).toBe(true);
    expect(activeBoot?.permissions.canManageTeam).toBe(true);
  });

  it('hardens Web Push against SSRF, DNS rebinding, and mid-session recipient revocation', async () => {
    const mutableDocs: Record<string, FirestoreRestDocument | null> = {
      admin_ops_add_pl: MEMBER_DOCS.admin_ops_add_pl,
      flota_add_pl: {
        fields: {
          email: { stringValue: 'flota@add.pl' },
          role: { stringValue: 'member' },
          roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
          grants: { arrayValue: { values: [{ stringValue: 'fleet.view' }] } },
          status: { stringValue: 'active' },
        },
      },
    };
    let resolvedDnsIp = '142.250.190.78';
    const deliveredEndpoints: string[] = [];

    const ssrfApp = createServerApp({
      projectId: 'test-add-project',
      databaseId: '(default)',
      resetStateForTests: true,
      verifyToken: async (token) => TOKENS[token] ?? null,
      resolveAccess: async (params) =>
        fetchLiveServerMemberAccess({
          ...params,
          fetchFn: makeFakeFirestoreFetch(mutableDocs) as unknown as typeof fetch,
        }),
      dnsLookup: async () => [{ address: resolvedDnsIp, family: 4 }],
      sendWebPush: async (sub) => {
        deliveredEndpoints.push(sub.endpoint);
        return {};
      },
    });
    const ssrfServer = http.createServer(ssrfApp);
    await new Promise<void>((resolve) => ssrfServer.listen(0, '127.0.0.1', () => resolve()));
    const ssrfUrl = `http://127.0.0.1:${(ssrfServer.address() as AddressInfo).port}`;

    try {
      const validKeys = { p256dh: 'B'.repeat(40), auth: 'A'.repeat(16) };
      const forbiddenPushUrls = [
        'http://fcm.googleapis.com/fcm/send/http-not-allowed',
        'https://127.0.0.1/internal',
        'https://169.254.169.254/latest/meta-data',
        'https://localhost/admin',
        'https://fcm.googleapis.com:8443/fcm/send/custom-port',
        'https://user:pass@fcm.googleapis.com/fcm/send/creds',
      ];
      for (const badUrl of forbiddenPushUrls) {
        const res = await apiCall(
          {
            method: 'POST',
            path: '/api/push/subscribe',
            body: { subscription: { endpoint: badUrl, keys: validKeys } },
          },
          'token-active-admin',
          ssrfUrl
        );
        expect(res.status, `SSRF endpoint ${badUrl}`).toBe(400);
      }

      resolvedDnsIp = '192.168.1.50';
      const privateDnsRes = await apiCall(
        {
          method: 'POST',
          path: '/api/push/subscribe',
          body: { subscription: { endpoint: 'https://push.example.com/sub1', keys: validKeys } },
        },
        'token-active-admin',
        ssrfUrl
      );
      expect(privateDnsRes.status).toBe(400);

      resolvedDnsIp = '142.250.190.78';
      const adminSubRes = await apiCall(
        {
          method: 'POST',
          path: '/api/push/subscribe',
          body: { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/admin-sub', keys: validKeys } },
        },
        'token-active-admin',
        ssrfUrl
      );
      expect(adminSubRes.status).toBe(200);

      const fleetSubRes = await apiCall(
        {
          method: 'POST',
          path: '/api/push/subscribe',
          body: { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/fleet-sub', keys: validKeys } },
        },
        'token-active-fleet',
        ssrfUrl
      );
      expect(fleetSubRes.status).toBe(200);

      deliveredEndpoints.length = 0;
      const nonAdminSend = await apiCall(
        { method: 'POST', path: '/api/push/send', body: { title: 'Test', body: 'Body' } },
        'token-active-fleet',
        ssrfUrl
      );
      expect(nonAdminSend.status).toBe(200);
      expect(deliveredEndpoints).toEqual(['https://fcm.googleapis.com/fcm/send/fleet-sub']);

      mutableDocs.flota_add_pl = {
        fields: {
          email: { stringValue: 'flota@add.pl' },
          role: { stringValue: 'member' },
          roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
          status: { stringValue: 'revoked' },
        },
      };
      deliveredEndpoints.length = 0;
      const afterRevokeSend = await apiCall(
        { method: 'POST', path: '/api/push/send', body: { title: 'Test 2', body: 'Body 2' } },
        'token-active-admin',
        ssrfUrl
      );
      expect(afterRevokeSend.status).toBe(200);
      expect(deliveredEndpoints).toEqual(['https://fcm.googleapis.com/fcm/send/admin-sub']);

      resolvedDnsIp = '10.0.0.5';
      deliveredEndpoints.length = 0;
      const rebindSend = await apiCall(
        { method: 'POST', path: '/api/push/send', body: { title: 'Test 3', body: 'Body 3' } },
        'token-active-admin',
        ssrfUrl
      );
      expect(rebindSend.status).toBe(200);
      expect(deliveredEndpoints).toEqual([]);
      expect(rebindSend.json.registeredSubscriptions).toBe(0);
    } finally {
      await new Promise<void>((resolve) => ssrfServer.close(() => resolve()));
    }
  });

  it('blocks reminder email / scheduler recipient if revoked and scopes digest items & PLN amounts by caller perms', async () => {
    const emailRevoked = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/send-email',
        body: { to: 'revoked.worker@add.pl', subject: 'Test', message: 'Body' },
      },
      'token-active-admin'
    );
    expect(emailRevoked.status).toBe(403);

    const emailExternal = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/send-email',
        body: { to: 'serwis@external-client.pl', subject: 'Przegląd', message: 'Przypomnienie' },
      },
      'token-active-admin'
    );
    expect(emailExternal.status).toBe(200);

    const syncRevoked = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/background-sync',
        body: { enabled: true, recipientEmail: 'revoked.worker@add.pl', items: [] },
      },
      'token-active-admin'
    );
    expect(syncRevoked.status).toBe(403);

    const syncScoped = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/background-sync',
        body: {
          enabled: true,
          recipientEmail: 'admin.ops@add.pl',
          intervalHours: 24,
          sendHourLocal: 8,
          items: [
            {
              moduleKey: 'fleet',
              moduleLabel: 'Flota',
              title: 'Skoda WA 12345 — OC',
              subtitle: 'Polisa OC',
              dueDate: '2026-12-10',
              urgencyLabel: 'Za 8 dni',
              severity: 'warning',
            },
            {
              moduleKey: 'invoices',
              moduleLabel: 'Faktury',
              title: 'Faktura poufna Rockwell — 12 500,00 zł',
              subtitle: 'Kwota 12500 PLN',
              dueDate: '2026-12-05',
              urgencyLabel: 'Zaległe',
              severity: 'overdue',
            },
          ],
        },
      },
      'token-scheduler-fleet-only'
    );
    expect(syncScoped.status).toBe(200);
    const syncedStatus = syncScoped.json.status as Record<string, unknown>;
    expect(syncedStatus.digestItemCount).toBe(1);
    expect(syncedStatus.overdueCount).toBe(0);

    const statusScoped = await apiCall(
      { method: 'GET', path: '/api/reminders/background-status' },
      'token-scheduler-fleet-only'
    );
    expect(statusScoped.status).toBe(200);
    expect(statusScoped.json.digestItemCount).toBe(1);

    const sendNowScoped = await apiCall(
      { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
      'token-scheduler-fleet-only'
    );
    expect(sendNowScoped.status).toBe(200);
    expect(String(sendNowScoped.json.htmlPreview || '')).toContain('Skoda WA 12345');
    expect(String(sendNowScoped.json.htmlPreview || '')).not.toContain('Faktura poufna Rockwell');
  });

  it('verifies firestore.rules lockdown invariants and public tracker data isolation', () => {
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // Global safety net denies everything else
    expect(rulesText).toContain('allow read, write: if false;');
    // Active authorizedMembers check enforced on Firestore layer
    expect(rulesText).toContain('function isActiveMemberDoc()');
    expect(rulesText).toContain("memberData().status == 'active'");
    expect(rulesText).toContain('isAllowedAuthProvider()');
    // Self-registration / external list blocked on authorizedMembers
    expect(rulesText).toMatch(/match \/authorizedMembers\/\{memberId\}[\s\S]*allow list: if canManageTeamOrRoles\(\);/);
    expect(rulesText).toMatch(/match \/authorizedMembers\/\{memberId\}[\s\S]*allow create: if canManageTeam\(\)/);
    // Users profile creation requires isTeamMember()
    expect(rulesText).toMatch(/match \/users\/\{userId\}[\s\S]*allow create: if isTeamMember\(\)/);
    // Public order trackers deny listing and whitelist only sanitized status fields
    expect(rulesText).toMatch(/match \/publicOrderTrackers\/\{token\}[\s\S]*allow get: if isValidTrackerToken\(token\) && \(resource\.data\.active == true \|\| canViewHikvision\(\)\);/);
    expect(rulesText).toMatch(/match \/publicOrderTrackers\/\{token\}[\s\S]*allow list: if false;/);

    const trackerSchemaMatch = rulesText.match(/function isValidPublicOrderTracker\(data\) \{[\s\S]*?\n    \}/);
    expect(trackerSchemaMatch).toBeTruthy();
    const trackerSchema = trackerSchemaMatch![0];
    for (const forbiddenPrivateField of ['note', 'offerCode', 'sapNumber', 'clientName', 'clientEmail', 'nip', 'totalNet', 'unitPriceNet']) {
      expect(trackerSchema).not.toContain(`'${forbiddenPrivateField}'`);
    }
  });

  it('enforces contracts module view permission, scrubs EUR/PLN, and deduplicates milestone dedupeKey on background dispatch', async () => {
    // 1. User without contracts.view (sched_fleet_add_pl) gets contracts digest items filtered out
    const syncNoContracts = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/background-sync',
        body: {
          enabled: true,
          recipientEmail: 'admin.ops@add.pl',
          items: [
            {
              moduleKey: 'contracts',
              moduleLabel: 'Umowy i Gwarancje',
              title: 'Umowa SLA/2026/01 — 4 500,00 EUR',
              subtitle: 'Kwota 2 000 PLN',
              dueDate: '2026-12-10',
              urgencyLabel: 'Próg <= 30 dni',
              severity: 'warning',
              dedupeKey: 'contract:cnt_1:2026-12-10:30d',
            },
          ],
        },
      },
      'token-scheduler-fleet-only'
    );
    expect(syncNoContracts.status).toBe(200);
    expect((syncNoContracts.json.status as Record<string, unknown>).digestItemCount).toBe(0);

    // 2. Admin WITH admin.manage_scheduler and WITHOUT finance.contracts_services cannot leak EUR/PLN in digest;
    //    AND dedupeKey prevents re-sending the exact same milestone on repeated runs.
    const adminNoFinanceDocs: Record<string, FirestoreRestDocument | null> = {
      admin_ops_add_pl: {
        fields: {
          email: { stringValue: 'admin.ops@add.pl' },
          role: { stringValue: 'admin' },
          roles: { arrayValue: { values: [{ stringValue: 'admin' }] } },
          denies: { arrayValue: { values: [{ stringValue: 'finance.contracts_services' }] } },
          status: { stringValue: 'active' },
        },
      },
    };
    const dedupeServer = createServerApp({
      verifyToken: async (idToken) => TOKENS[idToken] ?? null,
      resolveAccess: ({ projectId, databaseId, idToken, uid, email, bootstrappedEmails }) =>
        fetchLiveServerMemberAccess({
          projectId,
          databaseId,
          idToken,
          uid,
          email,
          bootstrappedEmails,
          fetchFn: makeFakeFirestoreFetch(adminNoFinanceDocs),
        }),
      checkEmailRevocationStatus: async ({ idToken, email }) =>
        checkMemberRevocationStatus({
          projectId: 'demo-add',
          databaseId: '(default)',
          idToken,
          email,
          fetchFn: makeFakeFirestoreFetch(adminNoFinanceDocs),
        }),
      resetStateForTests: true,
    });
    const dedupeSrv = http.createServer(dedupeServer);
    await new Promise<void>((resolve) => dedupeSrv.listen(0, '127.0.0.1', () => resolve()));
    const dedupePort = (dedupeSrv.address() as AddressInfo).port;
    const dedupeUrl = `http://127.0.0.1:${dedupePort}`;

    try {
      const syncFirst = await apiCall(
        {
          method: 'POST',
          path: '/api/reminders/background-sync',
          body: {
            enabled: true,
            recipientEmail: 'admin.ops@add.pl',
            items: [
              {
                moduleKey: 'contracts',
                moduleLabel: 'Umowy i Gwarancje',
                title: 'Umowa SLA/2026/99 — 4 500,00 EUR',
                subtitle: 'Abonament 2 500 PLN',
                dueDate: '2026-12-10',
                urgencyLabel: 'Próg <= 30 dni',
                severity: 'warning',
                dedupeKey: 'contract:cnt_99:2026-12-10:30d',
              },
            ],
          },
        },
        'token-active-admin',
        dedupeUrl
      );
      expect(syncFirst.status).toBe(200);

      const firstSend = await apiCall(
        { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
        'token-active-admin',
        dedupeUrl
      );
      expect(firstSend.status).toBe(200);
      const htmlFirst = String(firstSend.json.htmlPreview || '');
      expect(htmlFirst).toContain('Umowa SLA/2026/99');
      expect(htmlFirst).toContain('[kwota ukryta]');
      expect(htmlFirst).not.toContain('4 500,00 EUR');
      expect(htmlFirst).not.toContain('2 500 PLN');

      // Second trigger for same milestone dedupeKey dispatches 0 items (deduplicated)
      const secondSend = await apiCall(
        { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
        'token-active-admin',
        dedupeUrl
      );
      expect(secondSend.status).toBe(200);
      expect(String(secondSend.json.htmlPreview || '')).not.toContain('Umowa SLA/2026/99');
    } finally {
      await new Promise<void>((resolve) => dedupeSrv.close(() => resolve()));
    }
  });

  it('persists milestone dedupeKey across server restarts on disk and blocks duplicate after reboot', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'add-dedupe-restart-'));
    const storePath = path.join(tmpDir, 'milestone-dedupe.json');
    const dedupeKey = 'contract:cnt_persist_1:2026-12-20:30d';

    const makeServer = () => {
      const appInstance = createServerApp({
        verifyToken: async (idToken) => TOKENS[idToken] ?? null,
        resolveAccess: ({ projectId, databaseId, idToken, uid, email, bootstrappedEmails }) =>
          fetchLiveServerMemberAccess({
            projectId,
            databaseId,
            idToken,
            uid,
            email,
            bootstrappedEmails,
            fetchFn: makeFakeFirestoreFetch(MEMBER_DOCS),
          }),
        checkEmailRevocationStatus: async ({ idToken, email }) =>
          checkMemberRevocationStatus({
            projectId: 'demo-add',
            databaseId: '(default)',
            idToken,
            email,
            fetchFn: makeFakeFirestoreFetch(MEMBER_DOCS),
          }),
        milestoneDedupeStorePath: storePath,
        resetStateForTests: true,
      });
      return http.createServer(appInstance);
    };

    try {
      // Boot #1: dispatch milestone and persist dedupeKey to disk
      const srv1 = makeServer();
      await new Promise<void>((resolve) => srv1.listen(0, '127.0.0.1', () => resolve()));
      const url1 = `http://127.0.0.1:${(srv1.address() as AddressInfo).port}`;
      try {
        const sync1 = await apiCall(
          {
            method: 'POST',
            path: '/api/reminders/background-sync',
            body: {
              enabled: true,
              recipientEmail: 'admin.ops@add.pl',
              items: [
                {
                  moduleKey: 'contracts',
                  moduleLabel: 'Umowy i Gwarancje',
                  title: 'Umowa SLA/PERSIST/01',
                  subtitle: 'Obiekt Centrala',
                  dueDate: '2026-12-20',
                  urgencyLabel: 'Próg <= 30 dni',
                  severity: 'warning',
                  dedupeKey,
                },
              ],
            },
          },
          'token-active-admin',
          url1
        );
        expect(sync1.status).toBe(200);

        const send1 = await apiCall(
          { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
          'token-active-admin',
          url1
        );
        expect(send1.status).toBe(200);
        expect(String(send1.json.htmlPreview || '')).toContain('Umowa SLA/PERSIST/01');
      } finally {
        await new Promise<void>((resolve) => srv1.close(() => resolve()));
      }

      expect(fs.existsSync(storePath)).toBe(true);
      const persisted = JSON.parse(fs.readFileSync(storePath, 'utf8')) as { keys: string[] };
      expect(persisted.keys).toContain(dedupeKey);

      // Boot #2: fresh server instance (wipes in-memory state, reloads storePath from disk)
      const srv2 = makeServer();
      await new Promise<void>((resolve) => srv2.listen(0, '127.0.0.1', () => resolve()));
      const url2 = `http://127.0.0.1:${(srv2.address() as AddressInfo).port}`;
      try {
        const sync2 = await apiCall(
          {
            method: 'POST',
            path: '/api/reminders/background-sync',
            body: {
              enabled: true,
              recipientEmail: 'admin.ops@add.pl',
              items: [
                {
                  moduleKey: 'contracts',
                  moduleLabel: 'Umowy i Gwarancje',
                  title: 'Umowa SLA/PERSIST/01',
                  subtitle: 'Obiekt Centrala',
                  dueDate: '2026-12-20',
                  urgencyLabel: 'Próg <= 30 dni',
                  severity: 'warning',
                  dedupeKey,
                },
              ],
            },
          },
          'token-active-admin',
          url2
        );
        expect(sync2.status).toBe(200);

        const send2 = await apiCall(
          { method: 'POST', path: '/api/reminders/background-send-now', body: {} },
          'token-active-admin',
          url2
        );
        expect(send2.status).toBe(200);
        expect(send2.json.status).toBe('skipped');
        expect(String(send2.json.htmlPreview || '')).not.toContain('Umowa SLA/PERSIST/01');
      } finally {
        await new Promise<void>((resolve) => srv2.close(() => resolve()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces unbilledServices.view permission on server background digest sync and preview', async () => {
    const syncDenied = await apiCall(
      {
        method: 'POST',
        path: '/api/reminders/background-sync',
        body: {
          enabled: true,
          recipientEmail: 'admin.ops@add.pl',
          items: [
            {
              moduleKey: 'unbilledServices',
              moduleLabel: 'Niezafakturowane usługi',
              title: 'ZK/2026/099 — Rockwell Automation',
              subtitle: 'Przekroczony termin realizacji',
              dueDate: '2026-12-01',
              urgencyLabel: 'Po terminie o 3 dni',
              severity: 'overdue',
            },
          ],
        },
      },
      'token-scheduler-fleet-only'
    );
    expect(syncDenied.status).toBe(200);
    expect((syncDenied.json.status as Record<string, unknown>).digestItemCount).toBe(0);

    const grantedMemberDocs: Record<string, FirestoreRestDocument | null> = {
      sched_fleet_add_pl: {
        fields: {
          email: { stringValue: 'sched.fleet@add.pl' },
          role: { stringValue: 'member' },
          roles: { arrayValue: { values: [{ stringValue: 'member' }] } },
          grants: {
            arrayValue: {
              values: [
                { stringValue: 'unbilledServices.view' },
                { stringValue: 'admin.manage_scheduler' },
              ],
            },
          },
          status: { stringValue: 'active' },
        },
      },
    };

    const grantedApp = createServerApp({
      verifyToken: async (idToken) => TOKENS[idToken] ?? null,
      resolveAccess: ({ projectId, databaseId, idToken, uid, email, bootstrappedEmails }) =>
        fetchLiveServerMemberAccess({
          projectId,
          databaseId,
          idToken,
          uid,
          email,
          bootstrappedEmails,
          fetchFn: makeFakeFirestoreFetch(grantedMemberDocs),
        }),
      checkEmailRevocationStatus: async ({ idToken, email }) =>
        checkMemberRevocationStatus({
          projectId: 'demo-add',
          databaseId: '(default)',
          idToken,
          email,
          fetchFn: makeFakeFirestoreFetch(grantedMemberDocs),
        }),
      resetStateForTests: true,
    });

    const grantedSrv = http.createServer(grantedApp);
    await new Promise<void>((resolve) => grantedSrv.listen(0, '127.0.0.1', () => resolve()));
    const grantedUrl = `http://127.0.0.1:${(grantedSrv.address() as AddressInfo).port}`;

    try {
      const syncAllowed = await apiCall(
        {
          method: 'POST',
          path: '/api/reminders/background-sync',
          body: {
            enabled: true,
            recipientEmail: 'admin.ops@add.pl',
            items: [
              {
                moduleKey: 'unbilledServices',
                moduleLabel: 'Niezafakturowane usługi',
                title: 'ZK/2026/099 — Rockwell Automation',
                subtitle: 'Przekroczony termin realizacji',
                dueDate: '2026-12-01',
                urgencyLabel: 'Po terminie o 3 dni',
                severity: 'overdue',
              },
            ],
          },
        },
        'token-scheduler-fleet-only',
        grantedUrl
      );
      expect(syncAllowed.status).toBe(200);
      expect((syncAllowed.json.status as Record<string, unknown>).digestItemCount).toBe(1);
    } finally {
      await new Promise<void>((resolve) => grantedSrv.close(() => resolve()));
    }
  });
});
