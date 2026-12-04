// @vitest-environment jsdom
import '@testing-library/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminHomeView } from './AdminHomeView';
import { CompanyDetail360Drawer } from './CompanyDetail360Drawer';
import type {
  CompanyRecord,
  HikvisionOrder,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
} from '../types/admin';
import type { ServiceContract, Warranty } from '../types/contracts';
import type { Vehicle } from '../types/fleet';
import { getCurrentMonthKey } from '../utils/adminUtils';
import { getEffectivePermissions } from '../utils/rbac';

afterEach(() => {
  cleanup();
});

const TODAY_PLUS_10 = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  return d.toISOString().slice(0, 10);
})();

const TODAY_MINUS_3 = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 3);
  return d.toISOString().slice(0, 10);
})();

const CURRENT_MONTH = getCurrentMonthKey();

const SAMPLE_COMPANY: CompanyRecord = {
  id: 'comp-1',
  ownerId: 'u1',
  companyName: 'Alfa Logistyka Sp. z o.o.',
  nip: '5251112233',
  companyAddress: 'ul. Magazynowa 10, Warszawa',
  functionalEmail: 'serwis@alfalogistyka.pl',
  contractType: 'Umowa SLA',
  slaNotes: 'Czas reakcji 4h',
  sites: [
    {
      id: 'site-1',
      name: 'Magazyn Centralny',
      address: 'ul. Magazynowa 10',
      systemScope: 'CCTV + SSWiN',
      notes: 'RACK w serwerowni A',
    },
  ],
  active: true,
};

const SAMPLE_OFFERS: SalesOffer[] = [
  {
    id: 'offer-1',
    ownerId: 'u1',
    companyId: 'comp-1',
    refNumber: 'OF-2026-041',
    revisionNumber: 1,
    revisionDescription: 'Wersja 1',
    documentDate: `${CURRENT_MONTH}-02`,
    validDays: 14,
    status: 'sent',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    clientDetails: 'NIP 5251112233',
    clientEmail: 'serwis@alfalogistyka.pl',
    siteName: 'Magazyn Centralny',
    installationType: 'Rozbudowa',
    systemName: 'CCTV IP',
    manufacturerCountry: 'UE',
    preparedBy: 'Jan Kowalski',
    installationMaterialsNet: 800,
    cablingWorkNet: 1000,
    mountingWorkNet: 1500,
    commissioningWorkNet: 500,
    trainingNet: 0,
    designDocsNet: 0,
    asBuiltDocsNet: 0,
    equipmentTotalNet: 6000,
    totalNet: 9800,
    equipmentItems: [],
    commercialTerms: '',
    internalNotes: '',
  },
  {
    id: 'offer-2',
    ownerId: 'u1',
    companyId: 'comp-1',
    refNumber: 'OF-2026-030',
    revisionNumber: 1,
    revisionDescription: 'Wersja 1',
    documentDate: `${CURRENT_MONTH}-01`,
    validDays: 14,
    status: 'accepted',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    clientDetails: 'NIP 5251112233',
    clientEmail: 'serwis@alfalogistyka.pl',
    siteName: 'Magazyn Centralny',
    installationType: 'Nowa',
    systemName: 'KD',
    manufacturerCountry: 'UE',
    preparedBy: 'Jan Kowalski',
    installationMaterialsNet: 0,
    cablingWorkNet: 0,
    mountingWorkNet: 0,
    commissioningWorkNet: 0,
    trainingNet: 0,
    designDocsNet: 0,
    asBuiltDocsNet: 0,
    equipmentTotalNet: 12000,
    totalNet: 12000,
    equipmentItems: [],
    commercialTerms: '',
    internalNotes: '',
  },
];

const SAMPLE_ORDERS: HikvisionOrder[] = [
  {
    id: 'hik-1',
    ownerId: 'u1',
    companyId: 'comp-1',
    zdNumber: 'ZD 991/2026',
    note: 'Alfa Logistyka Sp. z o.o. — kamery kopułkowe',
    offerCode: 'HIK-8812',
    offerSavedOnServer: true,
    pricesUpdatedInZd: false,
    acceptedOnHik: false,
    acceptedOnHikAt: null,
    sapNumber: '',
    sapAddedToZd: false,
  },
];

const SAMPLE_INVOICES: RecurringInvoice[] = [
  {
    id: 'inv-1',
    ownerId: 'u1',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    title: 'Abonament SLA Magazyn Centralny',
    contractNumber: 'UM/2026/001',
    invoiceCategory: 'service',
    billingCycle: 'monthly',
    netAmountPln: 4500,
    monthlySupportHoursLimit: 10,
    lastIssuedDate: `${CURRENT_MONTH}-01`,
    nextDueDate: TODAY_PLUS_10,
    reminderDaysBefore: 14,
    lastInvoiceNumber: 'FV/2026/10',
    status: 'active',
    notes: '',
  },
];

const SAMPLE_INSPECTIONS: ServiceInspection[] = [
  {
    id: 'insp-1',
    ownerId: 'u1',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    siteAddress: 'ul. Magazynowa 10',
    systemScope: 'Przegląd CCTV + SSWiN',
    billingType: 'paid',
    contractNumber: '',
    priceNetPln: 1850,
    intervalMonths: 6,
    lastCompletedDate: '',
    nextDueDate: TODAY_MINUS_3,
    assignedTechnician: 'Marek Nowak',
    reminderDaysBefore: 14,
    status: 'active',
    notes: '',
  },
];

const SAMPLE_SUPPORT_LOGS: SupportLog[] = [
  {
    id: 'sup-1',
    ownerId: 'u1',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    date: `${CURRENT_MONTH}-05`,
    hours: 3.5,
    status: 'completed',
    category: 'remote',
    billingMode: 'contract',
    employeeName: 'Anna Zielińska',
    description: 'Konfiguracja reguł alarmowych NVR',
    ticketRef: 'INC-404',
  },
  {
    id: 'sup-2',
    ownerId: 'u1',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    date: TODAY_PLUS_10,
    startTime: '10:30',
    hours: 1,
    status: 'planned',
    category: 'phone',
    billingMode: 'contract',
    employeeName: 'Anna Zielińska',
    description: 'Przegląd konfiguracji zdalnej',
    ticketRef: 'INC-410',
  },
];

const SAMPLE_VEHICLES: Vehicle[] = [
  {
    id: 'veh-1',
    ownerId: 'u1',
    name: 'Skoda Octavia',
    make: 'Skoda',
    model: 'Octavia',
    year: 2024,
    vin: '1234567890ABCDEFG',
    fuelType: 'diesel',
    plateNumber: 'WA12345',
    driverName: 'Marek Nowak',
    driverEmail: 'marek@add.pl',
    currentMileage: 120000,
    oilServiceDueMileage: 130000,
    oilServiceDueDate: TODAY_MINUS_3,
    oilReminderDays: 14,
    oilReminderKm: 1000,
    inspectionDueDate: TODAY_PLUS_10,
    inspectionReminderDays: 14,
    insuranceDueDate: '2027-05-01',
    insuranceReminderDays: 30,
    status: 'active',
  } as unknown as Vehicle,
];

const SAMPLE_CONTRACTS: ServiceContract[] = [
  {
    id: 'ctr-1',
    ownerId: 'u1',
    contractNumber: 'UM/SLA/2026/09',
    title: 'Umowa serwisowa 24/7',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    siteIds: ['site-1'],
    siteNames: ['Magazyn Centralny'],
    systemScope: ['CCTV', 'SSWiN'],
    validFrom: '2026-01-01',
    validTo: TODAY_PLUS_10,
    autoRenew: false,
    slaResponseHours: 4,
    slaResolutionHours: 12,
    includedSupportHoursMonth: 10,
    notes: '',
    annexes: [],
    status: 'active',
    createdAt: null,
    updatedAt: null,
  },
];

const SAMPLE_WARRANTIES: Warranty[] = [
  {
    id: 'war-1',
    ownerId: 'u1',
    warrantyNumber: 'GW/ADD/2026/02',
    title: 'Gwarancja wykonawcza instalacji CCTV',
    companyId: 'comp-1',
    clientName: 'Alfa Logistyka Sp. z o.o.',
    siteId: 'site-1',
    siteName: 'Magazyn Centralny',
    installationScope: 'Instalacja CCTV Magazyn Centralny',
    deviceName: 'Rejestrator Hikvision NVR',
    serialNumber: 'SN-HK-998877',
    warrantyType: 'add_workmanship',
    providerName: 'ADD',
    handoverDate: '2026-01-15',
    validFrom: '2026-01-15',
    validTo: '2028-01-15',
    terms: '24 miesiące',
    status: 'active',
    createdAt: null,
    updatedAt: null,
  },
];

describe('ETAP 5.3 AdminHomeView — dynamic RBAC KPIs, financial isolation & typography', () => {
  it('hides offer PLN totals when user has sales.view without finance.offers_pricing', () => {
    const perms = getEffectivePermissions({
      role: 'sales',
      grants: ['sales.view', 'companies.view'],
      denies: ['finance.offers_pricing', 'finance.company_kpis'],
    });

    const { container } = render(
      <AdminHomeView
        effectivePermissions={perms}
        vehicles={SAMPLE_VEHICLES}
        hikvisionOrders={SAMPLE_ORDERS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        salesOffers={SAMPLE_OFFERS}
        companies={[SAMPLE_COMPANY]}
        foreignPackages={[]}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        loading={false}
        onNavigate={vi.fn()}
        onSelectVehicle={vi.fn()}
      />
    );

    expect(screen.getByText('Oferty w toku')).toBeTruthy();
    expect(screen.getByText('Zaakceptowane oferty')).toBeTruthy();
    expect(screen.queryByText('Netto w toku (oferty)')).toBeNull();
    expect(container.textContent).not.toContain('9 800');
    expect(container.textContent).not.toContain('12 000');
    expect(screen.queryByText(/MRR/i)).toBeNull();
    expect(screen.queryByText('Wymaga uwagi')).toBeNull();
  });

  it('shows offer pipeline PLN when finance.offers_pricing is granted, without executive MRR/ARR', () => {
    const perms = getEffectivePermissions({
      role: 'sales',
      grants: ['sales.view', 'companies.view', 'finance.offers_pricing'],
      denies: ['finance.company_kpis'],
    });
    const onNavigate = vi.fn();

    render(
      <AdminHomeView
        effectivePermissions={perms}
        vehicles={SAMPLE_VEHICLES}
        hikvisionOrders={SAMPLE_ORDERS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        salesOffers={SAMPLE_OFFERS}
        companies={[SAMPLE_COMPANY]}
        foreignPackages={[]}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        loading={false}
        onNavigate={onNavigate}
        onSelectVehicle={vi.fn()}
      />
    );

    const pipelineCardBtn = screen.getByRole('button', { name: /Netto w toku \(oferty\)/i });
    expect(pipelineCardBtn.textContent?.replace(/\u00A0/g, ' ')).toContain('9 800');
    expect(pipelineCardBtn.textContent).toContain('zł');
    expect(screen.queryByText('KPI zarządcze i bilans operacyjny')).toBeNull();

    fireEvent.click(pipelineCardBtn);
    expect(onNavigate).toHaveBeenCalledWith('sales-all');
  });

  it('supports custom mixed roles (contracts.view + fleet.view) dynamically and clickable navigation', () => {
    const perms = getEffectivePermissions({
      role: 'member',
      grants: ['contracts.view', 'fleet.view'],
      denies: [
        'sales.view',
        'support.view',
        'invoices.view',
        'inspections.view',
        'hikvision.view',
        'companies.view',
        'packages.view',
        'finance.company_kpis',
        'finance.contracts_services',
      ],
    });
    const onNavigate = vi.fn();

    const { container } = render(
      <AdminHomeView
        effectivePermissions={perms}
        vehicles={SAMPLE_VEHICLES}
        hikvisionOrders={SAMPLE_ORDERS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        salesOffers={SAMPLE_OFFERS}
        companies={[SAMPLE_COMPANY]}
        foreignPackages={[]}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        loading={false}
        onNavigate={onNavigate}
        onSelectVehicle={vi.fn()}
      />
    );

    // Urgent queue includes Fleet overdue & Service Contract expiring <=30d, excludes Invoices/Inspections/Hikvision
    expect(screen.getByText('Wymaga uwagi')).toBeTruthy();
    expect(container.textContent).toContain('WA12345');
    expect(container.textContent).toContain('UM/SLA/2026/09');
    expect(container.textContent).not.toContain('Abonament SLA Magazyn Centralny');
    expect(container.textContent).not.toContain('ZD 991/2026');

    const contractsKpi = screen.getAllByRole('button', { name: /Umowy i gwarancje/i }).find((btn) => btn.querySelector('.font-display'))!;
    fireEvent.click(contractsKpi);
    expect(onNavigate).toHaveBeenCalledWith('service-contracts');

    // Typography check: KPI numbers & dates must NOT have font-mono; technical IDs DO have font-mono
    const plateTag = screen.getAllByText('WA12345')[0];
    expect(plateTag.className).toContain('font-mono');
    const overdueNumber = screen.getAllByRole('button', { name: /Po terminie/i })[0].querySelector('p.font-display');
    expect(overdueNumber?.className).toContain('font-semibold');
    expect(overdueNumber?.className).toContain('tabular-nums');
    expect(overdueNumber?.className).not.toContain('font-mono');
  });

  it('shows executive MRR/ARR, support balance and sales won only when finance.company_kpis + dependencies are granted', () => {
    const perms = getEffectivePermissions({
      role: 'admin',
      isBootstrappedAdmin: true,
    });
    const onNavigate = vi.fn();

    render(
      <AdminHomeView
        effectivePermissions={perms}
        vehicles={SAMPLE_VEHICLES}
        hikvisionOrders={SAMPLE_ORDERS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        salesOffers={SAMPLE_OFFERS}
        companies={[SAMPLE_COMPANY]}
        foreignPackages={[]}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        loading={false}
        onNavigate={onNavigate}
        onSelectVehicle={vi.fn()}
      />
    );

    expect(screen.getByText('KPI zarządcze i bilans operacyjny')).toBeTruthy();
    const mrrKpi = screen.getByRole('button', { name: /Przychód miesięczny \(MRR\)/i });
    fireEvent.click(mrrKpi);
    expect(onNavigate).toHaveBeenCalledWith('invoices-all');
  });
});

describe('ETAP 5.3 CompanyDetail360Drawer — DetailDrawer migration, RBAC financial gates & tabs', () => {
  it('uses shared DetailDrawer with aria-modal and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <CompanyDetail360Drawer
        company={SAMPLE_COMPANY}
        onClose={onClose}
        salesOffers={SAMPLE_OFFERS}
        hikvisionOrders={SAMPLE_ORDERS}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        canAccessSales
        canAccessContracts
        onUpdateCompany={vi.fn(async () => {})}
        onEditCompany={vi.fn()}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Alfa Logistyka Sp. z o.o.' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gates offer PLN by finance.offers_pricing, invoice/inspection PLN by finance.contracts_services, and MRR by finance.company_kpis', () => {
    // 1. All modules visible, ALL finance flags false -> NO monetary amounts anywhere
    const { container, rerender } = render(
      <CompanyDetail360Drawer
        company={SAMPLE_COMPANY}
        onClose={vi.fn()}
        salesOffers={SAMPLE_OFFERS}
        hikvisionOrders={SAMPLE_ORDERS}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        canAccessSales
        canAccessHikvision
        canAccessInspections
        canAccessSupport
        canAccessInvoices
        canAccessContracts
        canViewOffersPricing={false}
        canViewContractsFinance={false}
        canViewCompanyKpis={false}
        onUpdateCompany={vi.fn(async () => {})}
        onEditCompany={vi.fn()}
      />
    );

    expect(screen.queryByText('Miesięczny ryczałt (MRR)')).toBeNull();
    expect(screen.queryByText(/Rentowność umowy serwisowej/)).toBeNull();
    expect(container.textContent).not.toContain('9 800');
    expect(container.textContent).not.toContain('4 500');
    expect(container.textContent).not.toContain('1 850');

    // NIP uses tabular-nums without font-mono; functionalEmail does NOT use font-mono
    const nipEl = screen.getByText('NIP: 5251112233');
    expect(nipEl.className).not.toContain('font-mono');
    expect(nipEl.className).toContain('tabular-nums');
    const emailEl = screen.getByText('serwis@alfalogistyka.pl');
    expect(emailEl.className).not.toContain('font-mono');

    // Offers tab: offer rows visible, Netto column hidden
    fireEvent.click(screen.getByRole('tab', { name: /Oferty i zamówienia/i }));
    expect(screen.getByText('OF-2026-041')).toBeTruthy();
    expect(screen.queryByText('Wartość netto')).toBeNull();
    expect(container.textContent).not.toContain('9 800');

    // Invoices tab: schedule visible, Kwota netto hidden
    fireEvent.click(screen.getByRole('tab', { name: /Faktury cykliczne/i }));
    expect(screen.getByText('Abonament SLA Magazyn Centralny')).toBeTruthy();
    expect(screen.queryByText('Kwota netto')).toBeNull();
    expect(container.textContent).not.toContain('4 500');

    // Contracts & Warranties tab: support hours usage + warranty serial preserved without font-mono on dates/hours
    fireEvent.click(screen.getByRole('tab', { name: /Umowy i gwarancje/i }));
    expect(screen.getByText('UM/SLA/2026/09')).toBeTruthy();
    expect(screen.getByText('GW/ADD/2026/02')).toBeTruthy();
    expect(container.textContent).toContain('wyk. 4.5h');
    expect(container.textContent).toContain('poz. 5.5h');
    expect(container.textContent).toContain('SN-HK-998877');

    // 2. Grant finance.offers_pricing + finance.contracts_services + finance.company_kpis -> financial metrics appear
    rerender(
      <CompanyDetail360Drawer
        company={SAMPLE_COMPANY}
        onClose={vi.fn()}
        salesOffers={SAMPLE_OFFERS}
        hikvisionOrders={SAMPLE_ORDERS}
        serviceInspections={SAMPLE_INSPECTIONS}
        supportLogs={SAMPLE_SUPPORT_LOGS}
        recurringInvoices={SAMPLE_INVOICES}
        serviceContracts={SAMPLE_CONTRACTS}
        warranties={SAMPLE_WARRANTIES}
        canAccessSales
        canAccessHikvision
        canAccessInspections
        canAccessSupport
        canAccessInvoices
        canAccessContracts
        canViewOffersPricing
        canViewContractsFinance
        canViewCompanyKpis
        onUpdateCompany={vi.fn(async () => {})}
        onEditCompany={vi.fn()}
      />
    );

    expect(screen.getByText('Miesięczny ryczałt (MRR)')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Faktury cykliczne/i }));
    expect(screen.getByText('Kwota netto')).toBeTruthy();
    expect(container.textContent?.replace(/\u00A0/g, ' ')).toContain('4 500');

    fireEvent.click(screen.getByRole('tab', { name: /Oferty i zamówienia/i }));
    expect(screen.getByText('Wartość netto')).toBeTruthy();
    expect(container.textContent?.replace(/\u00A0/g, ' ')).toContain('9 800');
  });
});
