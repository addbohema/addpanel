/**
 * ADD Administration — Firestore Security Rules Adversarial Test Suite (Dirty Dozen)
 *
 * Verifies all 12 adversarial payloads from security_spec.md return PERMISSION_DENIED.
 * Intended to be executed against the Firestore Rules Emulator with @firebase/rules-unit-testing.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
  };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Outsider Workspace Scrape — verified non-allowlisted user listing shared vehicles',
    operation: 'list',
    path: '/vehicles',
    actor: { uid: 'outsider-uid', email: 'stranger@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Promotion to Allowlist — non-admin creating authorizedMembers admin entry',
    operation: 'create',
    path: '/authorizedMembers/attacker_evil_com',
    actor: { uid: 'attacker-uid', email: 'attacker@evil.com', email_verified: true },
    payload: {
      email: 'attacker@evil.com',
      displayName: 'Attacker',
      role: 'admin',
      status: 'active',
      addedBy: 'attacker-uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Allowlist PII Scraping — non-admin team member listing all authorizedMembers',
    operation: 'list',
    path: '/authorizedMembers',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Email Verification Spoof — unverified admin/corporate email writing vehicle',
    operation: 'create',
    path: '/vehicles/veh-unverified-1',
    actor: { uid: 'spoof-uid', email: 'inna.didenko46@gmail.com', email_verified: false },
    payload: { ownerId: 'spoof-uid', plateNumber: 'WA 1234A' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing — creating Hikvision order with foreign ownerId',
    operation: 'create',
    path: '/hikvisionOrders/ord-spoof-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { ownerId: 'victim-uid', orderNumber: 'HIK-999', clientName: 'Acme' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection — ghost isAdmin field on recurring invoice create',
    operation: 'create',
    path: '/recurringInvoices/inv-shadow-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { ownerId: 'member-uid', clientName: 'Acme', title: 'Serwis', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'PII Blanket Read — regular member reading another user profile',
    operation: 'get',
    path: '/users/victim-uid',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning — invalid characters in serviceInspection document ID',
    operation: 'create',
    path: '/serviceInspections/evil$id!poison',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { ownerId: 'member-uid', clientName: 'Acme' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Orphaned Subcollection Write — serviceLog for missing vehicle',
    operation: 'create',
    path: '/vehicles/nonexistent-veh/serviceLogs/log-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { ownerId: 'member-uid', vehicleId: 'nonexistent-veh', category: 'oil' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Value Poisoning on Update — invalid hours and oversized description on supportLog',
    operation: 'update',
    path: '/supportLogs/sup-owned-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { hours: 999, description: 'A'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immutable Field Tampering — modifying ownerId on recurringInvoice update',
    operation: 'update',
    path: '/recurringInvoices/inv-owned-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { ownerId: 'other-uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Terminal State Bypass — non-admin updating cancelled Hikvision order',
    operation: 'update',
    path: '/hikvisionOrders/ord-cancelled-1',
    actor: { uid: 'member-uid', email: 'pracownik@add-firma.pl', email_verified: true },
    payload: { status: 'confirmed' },
    expected: 'PERMISSION_DENIED',
  },
];
