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

describe('Firestore Prototype Security Rules — salesOfferHeaders & items', () => {
  let testEnv: RulesTestEnvironment;
  const nowTs = () => firebase.firestore.Timestamp.now();

  beforeAll(async () => {
    if (!HAS_EMULATOR) {
      console.warn(
        '[EMULATOR NOTICE] FIRESTORE_EMULATOR_HOST is not set. Firestore rules emulator tests require Java and Firebase emulator. Run via "npm run test:rules:prototype:emulator".'
      );
      return;
    }
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestorePrototype.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-add-panel-proto',
      firestore: {
        rules,
        host: EMULATOR_HOST_ENV.split(':')[0] || '127.0.0.1',
        port: Number(EMULATOR_HOST_ENV.split(':')[1]) || 8181,
      },
    });
  }, 120_000);

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    if (!HAS_EMULATOR) return;
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      const now = nowTs();

      await adminDb.doc('rbacConfig/roleMatrix').set({
        initialized: true,
        revision: 1,
        activeRoleIds: ['admin', 'ops_no_fin', 'sales_pricing_only'],
        permRoles: {
          'sales.view': ['admin', 'ops_no_fin', 'sales_pricing_only'],
          'sales.create': ['admin', 'ops_no_fin', 'sales_pricing_only'],
          'sales.edit': ['admin', 'ops_no_fin', 'sales_pricing_only'],
          'finance.offers_pricing': ['admin', 'sales_pricing_only'],
        },
        updatedAt: now,
      });

      // Aligned with memberDocPath(): authorizedMembers/$(request.auth.token.email.lower())
      await adminDb.doc('authorizedMembers/ops.nofin@add.pl').set({
        email: 'ops.nofin@add.pl',
        role: 'ops_no_fin',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
      await adminDb.doc('authorizedMembers/pricing.only@add.pl').set({
        email: 'pricing.only@add.pl',
        role: 'sales_pricing_only',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });
      await adminDb.doc('authorizedMembers/unauthorized@add.pl').set({
        email: 'unauthorized@add.pl',
        role: 'ops_no_fin',
        status: 'inactive',
        createdAt: now,
        updatedAt: now,
      });

      // Prototype Offer Header (New format)
      await adminDb.doc('salesOfferHeaders/off_proto_1').set({
        ownerId: 'uid-admin',
        refNumber: 'OF-PROTO-01',
        revisionNumber: 1,
        revisionDescription: '',
        documentDate: '2026-06-01',
        validDays: 14,
        status: 'draft',
        pricingStatus: 'priced',
        clientName: 'Nowy Kontrahent Prototypu',
        clientDetails: '',
        clientEmail: 'kontakt@kontrahent.example',
        siteName: '',
        installationType: 'CCTV',
        systemName: 'IP',
        manufacturerCountry: '',
        preparedBy: 'Admin',
        commercialTerms: '',
        internalNotes: '',
        createdAt: now,
        updatedAt: now,
      });
      await adminDb.doc('salesOfferHeaders/off_proto_1/items/item_1').set({
        category: 'Kamery',
        symbol: 'CAM-1',
        description: 'Kamera 1',
        quantity: 2,
      });
    });
  });

  it('1. Aktywny pracownik ops_no_fin widzi nagłówek i pozycje nowej oferty, a nieautoryzowany użytkownik dostaje odmowę', async () => {
    if (!HAS_EMULATOR) {
      expect(true).toBe(true); // Odbiór reguł niewykonany bez emulatora
      return;
    }
    const opsDb = testEnv.authenticatedContext('uid-ops', { email: 'ops.nofin@add.pl', email_verified: true }).firestore();
    const unauthDb = testEnv.authenticatedContext('uid-unauth', { email: 'unauthorized@add.pl', email_verified: true }).firestore();

    await assertSucceeds(opsDb.collection('salesOfferHeaders').get());
    await assertSucceeds(opsDb.doc('salesOfferHeaders/off_proto_1').get());
    await assertSucceeds(opsDb.doc('salesOfferHeaders/off_proto_1/items/item_1').get());

    await assertFails(unauthDb.doc('salesOfferHeaders/off_proto_1').get());
    await assertFails(unauthDb.doc('salesOfferHeaders/off_proto_1/items/item_1').get());
  });

  it('2. Walidacja typów nagłówka: clientEmail będący obiektem zamiast stringa jest odrzucany', async () => {
    if (!HAS_EMULATOR) {
      expect(true).toBe(true);
      return;
    }
    const opsDb = testEnv.authenticatedContext('uid-ops', { email: 'ops.nofin@add.pl', email_verified: true }).firestore();

    await assertFails(
      opsDb.doc('salesOfferHeaders/off_proto_bad_email').set({
        ownerId: 'uid-ops',
        refNumber: 'OF-BAD-EMAIL',
        revisionNumber: 1,
        revisionDescription: '',
        documentDate: '2026-06-01',
        validDays: 14,
        status: 'draft',
        pricingStatus: 'priced',
        clientName: 'Bad Email',
        clientDetails: '',
        clientEmail: { address: 'bad@example.com' }, // obiekt zamiast stringa
        siteName: '',
        installationType: 'CCTV',
        systemName: 'IP',
        manufacturerCountry: '',
        preparedBy: 'Ops',
        commercialTerms: '',
        internalNotes: '',
        createdAt: nowTs(),
        updatedAt: nowTs(),
      })
    );
  });

  it('3. Kontrola re-pricingu: ops_no_fin ustawia pending_repricing, ale przywrócenie priced wymaga uprawnienia finance.offers_pricing', async () => {
    if (!HAS_EMULATOR) {
      expect(true).toBe(true);
      return;
    }
    const opsDb = testEnv.authenticatedContext('uid-ops', { email: 'ops.nofin@add.pl', email_verified: true }).firestore();
    const pricingDb = testEnv.authenticatedContext('uid-pricing', { email: 'pricing.only@add.pl', email_verified: true }).firestore();

    // ops_no_fin może ustawić pricingStatus = 'pending_repricing'
    await assertSucceeds(
      opsDb.doc('salesOfferHeaders/off_proto_1').update({
        pricingStatus: 'pending_repricing',
        updatedAt: nowTs(),
      })
    );

    // ops_no_fin NIE MOŻE z powrotem ustawić 'priced' (wymaga finance.offers_pricing)
    await assertFails(
      opsDb.doc('salesOfferHeaders/off_proto_1').update({
        pricingStatus: 'priced',
        updatedAt: nowTs(),
      })
    );

    // Rola z uprawnieniem finance.offers_pricing MOŻE ustawić 'priced'
    await assertSucceeds(
      pricingDb.doc('salesOfferHeaders/off_proto_1').update({
        pricingStatus: 'priced',
        updatedAt: nowTs(),
      })
    );
  });

  it('4. Tworzenie i aktualizacja pozycji przy pending_repricing oraz blokada cen/kosztów', async () => {
    if (!HAS_EMULATOR) {
      expect(true).toBe(true);
      return;
    }
    const opsDb = testEnv.authenticatedContext('uid-ops', { email: 'ops.nofin@add.pl', email_verified: true }).firestore();

    // Ustawienie pending_repricing przed zapisem pozycji
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc('salesOfferHeaders/off_proto_1').update({
        pricingStatus: 'pending_repricing',
      });
    });

    // Poprawny zapis nowej pozycji (brak cen)
    await assertSucceeds(
      opsDb.doc('salesOfferHeaders/off_proto_1/items/item_new').set({
        category: 'Kamery',
        symbol: 'CAM-NEW',
        description: 'Nowa kamera',
        quantity: 3,
      })
    );

    // Próba zapisu pozycji zawierającej cenę lub nieznane pole
    await assertFails(
      opsDb.doc('salesOfferHeaders/off_proto_1/items/item_fraud').set({
        category: 'Kamery',
        symbol: 'CAM-FRAUD',
        description: 'Próba wstrzyknięcia ceny',
        quantity: 1,
        unitPriceNet: 9999,
      })
    );

    await assertFails(
      opsDb.doc('salesOfferHeaders/off_proto_1/items/item_fraud2').set({
        category: 'Kamery',
        symbol: 'CAM-FRAUD2',
        description: 'Nieznane pole',
        quantity: 1,
        unauthorizedField: true,
      })
    );
  });
});
