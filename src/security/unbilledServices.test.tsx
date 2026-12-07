// @vitest-environment jsdom
import '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminHomeView } from '../components/AdminHomeView';
import { CompanyDetail360Drawer } from '../components/CompanyDetail360Drawer';
import { UnbilledServicesView } from '../components/UnbilledServicesView';
import type { CompanyRecord, DynamicRoleDefinition, UnbilledService } from '../types/admin';
import {
  ALL_PERMISSION_KEYS,
  buildRoleMatrixFromRoles,
  BUILT_IN_ROLE_TEMPLATES,
  getEffectivePermissions,
  MODULE_CATALOG,
  MODULE_KEYS,
} from '../utils/rbac';
import {
  appendUnbilledHistory,
  buildUnbilledServiceEmailDraft,
  buildUnbilledServicesCsvContent,
  evaluateUnbilledServiceDeadline,
  getEffectiveUnbilledStatusLabel,
  isUnbilledServiceOverdue,
  UNBILLED_HISTORY_ACTION_LABELS,
  UNBILLED_SERVICE_HISTORY_LIMIT,
  validateUnbilledServiceForm,
} from '../utils/unbilledServicesUtils';

function makeCompany(overrides: Partial<CompanyRecord> = {}): CompanyRecord {
  return {
    id: 'comp_1',
    companyName: 'Rockwell Automation Sp. z o.o.',
    nip: '5250001122',
    companyAddress: 'ul. Przykładowa 10, Warszawa',
    functionalEmail: 'serwis@rockwell.test',
    contractType: 'Stała obsługa SLA',
    slaNotes: '',
    sites: [
      {
        id: 'site_1',
        name: 'Zakład Główny',
        address: 'Warszawa',
        systemScope: 'CCTV + SSWiN',
        notes: '',
      },
    ],
    active: true,
    ownerId: 'u_admin',
    ...overrides,
  };
}

function makeUnbilledService(overrides: Partial<UnbilledService> = {}): UnbilledService {
  return {
    id: 'us_1',
    zkNumber: 'ZK 101/2026',
    companyId: 'comp_1',
    clientName: 'Rockwell Automation Sp. z o.o.',
    serviceDescription: 'Konfiguracja kamer i wymiana zasilacza NVR',
    responsiblePerson: 'Jan Kowalski',
    forecastCompletionDate: '2026-12-01',
    notes: 'Oczekuje na protokół odbioru',
    status: 'open',
    completionConfirmedAt: '',
    completionConfirmedBy: '',
    invoicingConfirmedAt: '',
    invoicingConfirmedBy: '',
    invoiceNumberRef: '',
    changeHistory: [
      {
        id: 'hist_init',
        timestamp: '2026-11-20T09:00:00.000Z',
        actorUid: 'u_admin',
        actorName: 'Admin ADD',
        action: 'created',
        toStatus: 'open',
        note: 'Utworzono pozycję ZK 101/2026',
      },
    ],
    ownerId: 'u_admin',
    ...overrides,
  };
}

describe('Moduł Kontrola niezafakturowanych usług — logika terminów, RBAC, reguły i UI', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:00.000Z'));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ==========================================================================
  // 1. Deadline & Automatic "Po terminie" Rules
  // ==========================================================================
  describe('Reguły statusu „Po terminie” i walidacji formularza', () => {
    it('wylicza „Po terminie” automatycznie wyłącznie dla pozycji otwartych z datą sprzed dzisiaj', () => {
      const today = '2026-12-04';

      const overdueOpen = makeUnbilledService({
        status: 'open',
        forecastCompletionDate: '2026-12-01',
      });
      expect(isUnbilledServiceOverdue(overdueOpen, today)).toBe(true);
      expect(getEffectiveUnbilledStatusLabel(overdueOpen, today)).toBe('Po terminie');
      const evalOverdue = evaluateUnbilledServiceDeadline(overdueOpen, today);
      expect(evalOverdue.isOverdue).toBe(true);
      expect(evalOverdue.isWarning).toBe(false);
      expect(evalOverdue.daysOverdue).toBe(3);
      expect(evalOverdue.summaryText).toBe('Po terminie o 3 dni');

      const todayOpen = makeUnbilledService({
        status: 'open',
        forecastCompletionDate: '2026-12-04',
      });
      expect(isUnbilledServiceOverdue(todayOpen, today)).toBe(false);
      expect(getEffectiveUnbilledStatusLabel(todayOpen, today)).toBe('Otwarte');
      const evalToday = evaluateUnbilledServiceDeadline(todayOpen, today);
      expect(evalToday.isOverdue).toBe(false);
      expect(evalToday.isWarning).toBe(true);
      expect(evalToday.summaryText).toBe('Termin realizacji dzisiaj');

      const soonOpen = makeUnbilledService({
        status: 'open',
        forecastCompletionDate: '2026-12-08',
      });
      expect(isUnbilledServiceOverdue(soonOpen, today)).toBe(false);
      expect(evaluateUnbilledServiceDeadline(soonOpen, today).isWarning).toBe(true);
      expect(evaluateUnbilledServiceDeadline(soonOpen, today).summaryText).toBe('Za 4 dni');

      const futureOpen = makeUnbilledService({
        status: 'open',
        forecastCompletionDate: '2026-12-25',
      });
      expect(isUnbilledServiceOverdue(futureOpen, today)).toBe(false);
      expect(evaluateUnbilledServiceDeadline(futureOpen, today).isWarning).toBe(false);
    });

    it('NIGDY nie oznacza jako „Po terminie” statusów Do faktury, Zamknięte i Anulowane (nawet ze starą datą)', () => {
      const today = '2026-12-04';
      const nonOpenStatuses: Array<{
        status: UnbilledService['status'];
        expectedLabel: string;
      }> = [
        { status: 'ready_for_invoice', expectedLabel: 'Do faktury' },
        { status: 'closed', expectedLabel: 'Zamknięte' },
        { status: 'cancelled', expectedLabel: 'Anulowane' },
      ];

      for (const entry of nonOpenStatuses) {
        const item = makeUnbilledService({
          status: entry.status,
          forecastCompletionDate: '2025-01-15',
        });
        expect(isUnbilledServiceOverdue(item, today)).toBe(false);
        expect(getEffectiveUnbilledStatusLabel(item, today)).toBe(entry.expectedLabel);
        const evalRes = evaluateUnbilledServiceDeadline(item, today);
        expect(evalRes.isOverdue).toBe(false);
        expect(evalRes.displayLabel).toBe(entry.expectedLabel);
      }
    });

    it('waliduje wymagane pola formularza, limituje historię do 50 wpisów i generuje draft e-mail bez wysyłki', () => {
      expect(
        validateUnbilledServiceForm({
          zkNumber: '',
          companyId: 'comp_1',
          clientName: 'Klient',
          serviceDescription: 'Opis',
          responsiblePerson: 'Jan',
          forecastCompletionDate: '2026-12-10',
          notes: '',
        })
      ).toContain('numer ZK');

      expect(
        validateUnbilledServiceForm({
          zkNumber: 'ZK 1/2026',
          companyId: '',
          clientName: '',
          serviceDescription: 'Opis',
          responsiblePerson: 'Jan',
          forecastCompletionDate: '2026-12-10',
          notes: '',
        })
      ).toContain('klienta');

      expect(
        validateUnbilledServiceForm({
          zkNumber: 'ZK 1/2026',
          companyId: 'comp_1',
          clientName: 'Klient',
          serviceDescription: 'Opis usługi',
          responsiblePerson: 'Jan',
          forecastCompletionDate: '2026-02-30',
          notes: '',
        })
      ).toContain('RRRR-MM-DD');

      expect(
        validateUnbilledServiceForm({
          zkNumber: 'ZK 1/2026',
          companyId: 'comp_1',
          clientName: 'Klient',
          serviceDescription: 'Opis usługi',
          responsiblePerson: 'Jan Kowalski',
          forecastCompletionDate: '2026-12-10',
          notes: 'Uwaga',
        })
      ).toBeNull();

      let hist = makeUnbilledService().changeHistory;
      for (let i = 0; i < 65; i += 1) {
        hist = appendUnbilledHistory(hist, {
          actorUid: 'u1',
          actorName: 'User',
          action: 'updated',
          note: `Wpis ${i}`,
        });
      }
      expect(hist).toHaveLength(UNBILLED_SERVICE_HISTORY_LIMIT);
      expect(hist[hist.length - 1].note).toBe('Wpis 64');
      expect(UNBILLED_HISTORY_ACTION_LABELS.completion_request_sent).toBe(
        'Wysłano prośbę o potwierdzenie'
      );

      const draft = buildUnbilledServiceEmailDraft(
        makeUnbilledService({
          status: 'open',
          forecastCompletionDate: '2026-12-01',
        }),
        { todayIso: '2026-12-04', senderName: 'Andrzej ADD' }
      );
      expect(draft.subject).toContain('[ZK ZK 101/2026]');
      expect(draft.subject).toContain('PILNE: Przekroczony termin realizacji');
      expect(draft.body).toContain('Po terminie o 3 dni');
      expect(draft.body).toContain('Andrzej ADD');
      expect(draft.fullText).toContain(`Temat: ${draft.subject}`);

      const csv = buildUnbilledServicesCsvContent(
        [
          makeUnbilledService({
            zkNumber: '=HYPERLINK("evil")',
            forecastCompletionDate: '2026-12-01',
          }),
        ],
        '2026-12-04'
      );
      expect(csv).toContain("'=HYPERLINK");
      expect(csv).toContain('"TAK"');
    });
  });

  // ==========================================================================
  // 2. RBAC Default-Deny, Independent Read/Edit & Settings Configuration
  // ==========================================================================
  describe('Uprawnienia RBAC (default deny, niezależny odczyt/edycja, konfiguracja w ustawieniach)', () => {
    it('domyślnie odmawia dostępu (default deny) wszystkim rolom nieadministracyjnym', () => {
      expect(MODULE_KEYS).toContain('unbilledServices');
      expect(MODULE_CATALOG.some((m) => m.key === 'unbilledServices')).toBe(true);
      for (const perm of [
        'unbilledServices.view',
        'unbilledServices.create',
        'unbilledServices.edit',
        'unbilledServices.delete',
        'unbilledServices.export',
      ]) {
        expect(ALL_PERMISSION_KEYS).toContain(perm);
      }

      for (const role of ['member', 'sales', 'support', 'service'] as const) {
        expect(BUILT_IN_ROLE_TEMPLATES[role].permissions).not.toContain('unbilledServices.view');
        const resolved = getEffectivePermissions({ role });
        expect(resolved.canAccessUnbilledServices).toBe(false);
        expect(resolved.modules.unbilledServices).toEqual({
          view: false,
          create: false,
          edit: false,
          delete: false,
          export: false,
          level: 'none',
        });
      }

      const adminResolved = getEffectivePermissions({ role: 'admin' });
      expect(adminResolved.canAccessUnbilledServices).toBe(true);
      expect(adminResolved.modules.unbilledServices).toEqual({
        view: true,
        create: true,
        edit: true,
        delete: true,
        export: true,
        level: 'write',
      });
    });

    it('obsługuje niezależną konfigurację odczytu oraz edycji w ustawieniach (grants i dynamiczna rola)', () => {
      const readOnlyPerms = getEffectivePermissions({
        role: 'member',
        grants: ['unbilledServices.view'],
      });
      expect(readOnlyPerms.canAccessUnbilledServices).toBe(true);
      expect(readOnlyPerms.modules.unbilledServices.view).toBe(true);
      expect(readOnlyPerms.modules.unbilledServices.create).toBe(false);
      expect(readOnlyPerms.modules.unbilledServices.edit).toBe(false);
      expect(readOnlyPerms.modules.unbilledServices.delete).toBe(false);

      const editWithoutCreate = getEffectivePermissions({
        role: 'support',
        grants: ['unbilledServices.view', 'unbilledServices.edit'],
      });
      expect(editWithoutCreate.canAccessUnbilledServices).toBe(true);
      expect(editWithoutCreate.modules.unbilledServices.view).toBe(true);
      expect(editWithoutCreate.modules.unbilledServices.edit).toBe(true);
      expect(editWithoutCreate.modules.unbilledServices.create).toBe(false);
      expect(editWithoutCreate.modules.unbilledServices.delete).toBe(false);

      // Konfiguracja dynamicznej roli z Ustawień (RbacRoleMatrix)
      const builtInDefs: DynamicRoleDefinition[] = (
        Object.entries(BUILT_IN_ROLE_TEMPLATES) as Array<
          [keyof typeof BUILT_IN_ROLE_TEMPLATES, (typeof BUILT_IN_ROLE_TEMPLATES)[keyof typeof BUILT_IN_ROLE_TEMPLATES]]
        >
      ).map(([id, tpl]) => ({
        id,
        name: tpl.name,
        description: tpl.description,
        isSystemTemplate: true,
        isSystemAdmin: tpl.isSystemAdmin,
        archived: false,
        version: 1,
        permissions: [...tpl.permissions],
        createdBy: 'system',
        updatedBy: 'system',
      }));
      const controllerRole: DynamicRoleDefinition = {
        id: 'billing_controller',
        name: 'Kontroler fakturowania',
        description: 'Niezafakturowane usługi bez usuwania',
        isSystemTemplate: false,
        isSystemAdmin: false,
        archived: false,
        version: 1,
        permissions: [
          'unbilledServices.view',
          'unbilledServices.create',
          'unbilledServices.edit',
          'unbilledServices.export',
        ],
        createdBy: 'u_admin',
        updatedBy: 'u_admin',
      };
      const customMatrix = buildRoleMatrixFromRoles([...builtInDefs, controllerRole]);
      const controllerPerms = getEffectivePermissions({
        role: 'billing_controller',
        roleMatrix: customMatrix,
      });
      expect(controllerPerms.canAccessUnbilledServices).toBe(true);
      expect(controllerPerms.modules.unbilledServices).toEqual({
        view: true,
        create: true,
        edit: true,
        delete: false,
        export: true,
        level: 'write',
      });
    });

    it('zabezpiecza reguły Firestore i schemat blueprint (default deny w firestore.rules)', () => {
      const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
      const blueprint = fs.readFileSync(
        path.resolve(process.cwd(), 'firebase-blueprint.json'),
        'utf8'
      );

      expect(rules).toContain('function canViewUnbilledServices()');
      expect(rules).toContain('function canCreateUnbilledServices()');
      expect(rules).toContain('function canEditUnbilledServices()');
      expect(rules).toContain('function canDeleteUnbilledServices()');
      expect(rules).toContain("checkModView('unbilledServices', ['admin'])");
      expect(rules).toContain("checkModAction('unbilledServices', 'create', ['admin'])");
      expect(rules).toContain("checkModAction('unbilledServices', 'edit', ['admin'])");
      expect(rules).toContain("checkModAction('unbilledServices', 'delete', ['admin'])");
      expect(rules).toContain("'unbilledServices.view'");
      expect(rules).toContain("'unbilledServices.edit'");
      expect(rules).toContain("'module.unbilledServices'");
      expect(rules).toContain('match /unbilledServices/{serviceId}');
      expect(rules).toContain('allow get: if canViewUnbilledServices() && isValidId(serviceId);');
      expect(rules).toContain('allow list: if canViewUnbilledServices();');
      expect(rules).toContain('allow create: if canCreateUnbilledServices() &&');
      expect(rules).toContain('isValidUnbilledService(incoming()) &&');
      expect(rules).toContain('allow delete: if canDeleteUnbilledServices() && isValidId(serviceId);');
      expect(rules).toContain("'unbilledServices'"); // auditLogs enum

      expect(blueprint).toContain('"UnbilledService"');
      expect(blueprint).toContain('"/unbilledServices/{serviceId}"');
    });
  });

  // ==========================================================================
  // 3. UI & Integration Tests
  // ==========================================================================
  describe('Widok modułu, generator e-mail (tylko kopiowanie) i integracje z Pulpitem oraz Kartą 360°', () => {
    it('renderuje KPI, komunikat o przeterminowanych pozycjach, filtry i egzekwuje tryb read-only vs edycja', async () => {
      const companies = [
        makeCompany(),
        makeCompany({ id: 'comp_2', companyName: 'Orlen Serwis S.A.' }),
      ];
      const items = [
        makeUnbilledService({
          id: 'u_overdue',
          zkNumber: 'ZK 101/2026',
          status: 'open',
          forecastCompletionDate: '2026-12-01',
        }),
        makeUnbilledService({
          id: 'u_ready',
          zkNumber: 'ZK 102/2026',
          companyId: 'comp_2',
          clientName: 'Orlen Serwis S.A.',
          serviceDescription: 'Przegląd i uruchomienie KD',
          responsiblePerson: 'Anna Nowak',
          status: 'ready_for_invoice',
          forecastCompletionDate: '2026-11-28',
        }),
        makeUnbilledService({
          id: 'u_closed',
          zkNumber: 'ZK 103/2026',
          status: 'closed',
          forecastCompletionDate: '2026-11-15',
          invoiceNumberRef: 'FV 55/11/2026',
        }),
      ];

      const onConfirmCompletion = vi.fn(async () => {});
      const onConfirmInvoicing = vi.fn(async () => {});
      const onSendCompletionRequest = vi.fn();
      const noopCreate = vi.fn(async () => 'new_id');
      const noopUpdate = vi.fn(async () => {});
      const noopStatus = vi.fn(async () => {});
      const noopDelete = vi.fn(async () => {});

      // A) Tryb tylko do odczytu (view=true, create/edit/delete/export=false)
      const { rerender } = render(
        <UnbilledServicesView
          items={items}
          companies={companies}
          loading={false}
          canCreate={false}
          canEdit={false}
          canDelete={false}
          canExport={false}
          defaultResponsibleName="Czytelnik ADD"
          onCreate={noopCreate}
          onUpdate={noopUpdate}
          onConfirmCompletion={onConfirmCompletion}
          onConfirmInvoicing={onConfirmInvoicing}
          onChangeStatus={noopStatus}
          onDelete={noopDelete}
          onSendCompletionRequest={onSendCompletionRequest}
        />
      );

      expect(screen.getByText('Kontrola niezafakturowanych usług')).toBeTruthy();
      expect(
        screen.getByText(/1 otwarta pozycja przekroczyła prognozowany termin realizacji/i)
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Dodaj pozycję ZK/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Eksport CSV/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Realizacja$/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Faktura$/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Wyślij prośbę/i })).toBeNull();

      // Domyślnie aktywne (Otwarte + Do faktury)
      expect(screen.getAllByText('ZK 101/2026').length).toBeGreaterThan(0);
      expect(screen.getAllByText('ZK 102/2026').length).toBeGreaterThan(0);
      expect(screen.queryByText('ZK 103/2026')).toBeNull();

      // B) Tryb z edycją + ręczne potwierdzenie realizacji + wysyłka prośby przez Gmail i kopiowanie
      rerender(
        <UnbilledServicesView
          items={items}
          companies={companies}
          loading={false}
          canCreate={true}
          canEdit={true}
          canDelete={false}
          canExport={true}
          defaultResponsibleName="Andrzej ADD"
          onCreate={noopCreate}
          onUpdate={noopUpdate}
          onConfirmCompletion={onConfirmCompletion}
          onConfirmInvoicing={onConfirmInvoicing}
          onChangeStatus={noopStatus}
          onDelete={noopDelete}
          onSendCompletionRequest={onSendCompletionRequest}
        />
      );

      // Przycisk wysyłki prośby bezpośrednio na otwartym wierszu
      const sendReqButtons = screen.getAllByRole('button', { name: /^Wyślij prośbę$/i });
      fireEvent.click(sendReqButtons[0]);
      expect(onSendCompletionRequest).toHaveBeenCalledTimes(1);
      expect(onSendCompletionRequest).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'u_overdue' })
      );

      const realButtons = screen.getAllByRole('button', { name: /^Realizacja$/i });
      fireEvent.click(realButtons[0]);

      const dialog = screen.getByRole('dialog');
      fireEvent.change(within(dialog).getByLabelText(/Komentarz do realizacji/i), {
        target: { value: 'Prace zakończone na obiekcie' },
      });
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: /Potwierdź realizację/i }));
      });
      expect(onConfirmCompletion).toHaveBeenCalledTimes(1);
      expect(onConfirmCompletion).toHaveBeenCalledWith({
        item: expect.objectContaining({ id: 'u_overdue' }),
        note: 'Prace zakończone na obiekcie',
      });

      // Szczegóły pozycji: wysyłka prośby przez Gmail oraz opcjonalne kopiowanie do schowka
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const writeTextMock = vi.fn(async (_text: string) => {});
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: writeTextMock },
      });

      fireEvent.click(screen.getAllByText('ZK 101/2026')[0]);

      expect(
        screen.getByText(/Prośba o potwierdzenie realizacji \(e-mail\)/i)
      ).toBeTruthy();
      expect(screen.getByDisplayValue(/\[ZK ZK 101\/2026\]/)).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Wyślij prośbę przez Gmail/i }));
      expect(onSendCompletionRequest).toHaveBeenCalledTimes(2);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Kopiuj całość/i }));
        await Promise.resolve();
      });
      expect(writeTextMock).toHaveBeenCalledTimes(1);
      expect(writeTextMock.mock.calls[0]?.[0]).toContain('ZK 101/2026');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('ukrywa dane modułu na Pulpicie i w Karcie 360° bez uprawnień, a pokazuje je po nadaniu odczytu', () => {
      const companies = [makeCompany()];
      const unbilled = [
        makeUnbilledService({
          id: 'u_home',
          zkNumber: 'ZK 999/2026',
          status: 'open',
          forecastCompletionDate: '2026-12-01',
        }),
      ];

      const deniedPerms = getEffectivePermissions({
        role: 'support',
        grants: ['companies.view'],
      });
      const grantedPerms = getEffectivePermissions({
        role: 'support',
        grants: ['companies.view', 'unbilledServices.view'],
      });

      const onNavigate = vi.fn();

      // 1. Dashboard bez uprawnień nie pokazuje ZK 999/2026 ani zakładki Niezafakturowane
      const { rerender } = render(
        <AdminHomeView
          effectivePermissions={deniedPerms}
          vehicles={[]}
          hikvisionOrders={[]}
          recurringInvoices={[]}
          serviceInspections={[]}
          supportLogs={[]}
          salesOffers={[]}
          companies={companies}
          foreignPackages={[]}
          unbilledServices={unbilled}
          loading={false}
          onNavigate={onNavigate}
          onSelectVehicle={vi.fn()}
        />
      );
      expect(screen.queryByText('ZK 999/2026')).toBeNull();
      expect(screen.queryByText(/Niezafakturowane/i)).toBeNull();

      // 2. Dashboard z uprawnieniem odczytu pokazuje KPI oraz kolejkę pilnych terminów ZK
      rerender(
        <AdminHomeView
          effectivePermissions={grantedPerms}
          vehicles={[]}
          hikvisionOrders={[]}
          recurringInvoices={[]}
          serviceInspections={[]}
          supportLogs={[]}
          salesOffers={[]}
          companies={companies}
          foreignPackages={[]}
          unbilledServices={unbilled}
          loading={false}
          onNavigate={onNavigate}
          onSelectVehicle={vi.fn()}
        />
      );
      expect(screen.getByText('ZK 999/2026')).toBeTruthy();
      expect(screen.getByText(/Niezafakturowane po terminie/i)).toBeTruthy();

      cleanup();

      // 3. Karta klienta 360° ukrywa zakładkę Niezafakturowane bez zgody, a wyświetla ją po nadaniu
      const { rerender: rerenderDrawer } = render(
        <CompanyDetail360Drawer
          company={companies[0]}
          onClose={vi.fn()}
          salesOffers={[]}
          hikvisionOrders={[]}
          serviceInspections={[]}
          supportLogs={[]}
          recurringInvoices={[]}
          unbilledServices={unbilled}
          canAccessUnbilledServices={false}
          onUpdateCompany={vi.fn(async () => {})}
          onEditCompany={vi.fn()}
        />
      );
      expect(screen.queryByRole('tab', { name: /Niezafakturowane usługi/i })).toBeNull();

      rerenderDrawer(
        <CompanyDetail360Drawer
          company={companies[0]}
          onClose={vi.fn()}
          salesOffers={[]}
          hikvisionOrders={[]}
          serviceInspections={[]}
          supportLogs={[]}
          recurringInvoices={[]}
          unbilledServices={unbilled}
          canAccessUnbilledServices={true}
          onUpdateCompany={vi.fn(async () => {})}
          onEditCompany={vi.fn()}
        />
      );

      const unbilledTab = screen.getByRole('tab', { name: /Niezafakturowane usługi/i });
      fireEvent.click(unbilledTab);
      expect(screen.getByText('ZK 999/2026')).toBeTruthy();
      expect(screen.getByText('Po terminie')).toBeTruthy();
    });
  });
});
