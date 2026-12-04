import { describe, it, expect } from 'vitest';
import {
  generateLocalJsonBackup,
  restoreLocalJsonBackup,
  isolateFinancialFields,
  executeFinancialMigration,
  type MigrationRecord,
} from './financialMigrationTool';

describe('Financial Data Isolation & Migration (ETAP 4.1 & 4.2)', () => {
  it('generates local JSON backup with checksum', () => {
    const backup = generateLocalJsonBackup([
      { path: 'salesOffers/1', data: { totalPriceNet: 1000 } },
      { path: 'vehicles/1', data: { insuranceCostPln: 2500 } },
    ]);

    expect(backup.totalRecords).toBe(2);
    expect(backup.checksum).toMatch(/^chk_[a-f0-9]+$/);
    expect(backup.payload).toContain('totalPriceNet');
  });

  it('restores local JSON backup and validates payload integrity', () => {
    const backup = generateLocalJsonBackup([
      { path: 'salesOffers/1', data: { totalPriceNet: 1000 } },
      { path: 'vehicles/1', data: { insuranceCostPln: 2500 } },
    ]);

    const restore = restoreLocalJsonBackup(backup.payload);
    expect(restore.success).toBe(true);
    expect(restore.documents.length).toBe(2);
    expect(restore.documents[0].path).toBe('salesOffers/1');
  });

  it('separates pricing financial fields from operational data', () => {
    const { operational, financial } = isolateFinancialFields(
      { offerCode: 'OFF-1', totalPriceNet: 5000, clientName: 'Acme', totalNet: 5000 },
      'pricing'
    );

    expect(operational.offerCode).toBe('OFF-1');
    expect(operational.clientName).toBe('Acme');
    expect(operational.totalPriceNet).toBeUndefined();
    expect(operational.totalNet).toBeUndefined();
    expect(financial.totalPriceNet).toBe(5000);
    expect(financial.totalNet).toBe(5000);
  });

  it('separates margins financial fields from operational data without combining into pricing', () => {
    const { operational, financial } = isolateFinancialFields(
      { offerCode: 'OFF-1', margin: 1200, costPrice: 3800, purchaseCostsMap: { item1: 500 } },
      'margins'
    );

    expect(operational.offerCode).toBe('OFF-1');
    expect(operational.margin).toBeUndefined();
    expect(operational.purchaseCostsMap).toBeUndefined();
    expect(financial.margin).toBe(1200);
    expect(financial.costPrice).toBe(3800);
    expect(financial.purchaseCostsMap).toEqual({ item1: 500 });
  });

  it('separates fleet costs financial fields while keeping mileage operational', () => {
    const { operational, financial } = isolateFinancialFields(
      { plateNumber: 'WA123', currentMileage: 145000, insuranceCostPln: 3200 },
      'costs'
    );

    expect(operational.plateNumber).toBe('WA123');
    expect(operational.currentMileage).toBe(145000); // Przebiegi pozostają operacyjne!
    expect(operational.insuranceCostPln).toBeUndefined();
    expect(financial.insuranceCostPln).toBe(3200);
  });

  it('executes dry-run migration and estimates Starter Tier operations budget', () => {
    const mockRecords: MigrationRecord[] = [
      {
        id: 'off-1',
        collection: 'salesOffers',
        data: { refNumber: 'ADD/2026/01', totalNet: 10000, clientName: 'Klient A' },
      },
      {
        id: 'veh-1',
        collection: 'vehicles',
        data: { plateNumber: 'WA 99999', currentMileage: 50000, insuranceCostPln: 2000 },
      },
    ];

    const result = executeFinancialMigration(mockRecords, { dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.totalScanned).toBe(2);
    expect(result.migratedCount).toBe(2);
    expect(result.conflicts.length).toBe(0);
    expect(result.operationsEstimate.writes).toBe(0); // 0 writes in dry-run
    expect(result.operationsEstimate.withinStarterTierLimit).toBe(true);
  });

  it('detects conflicting financial documents and halts execution for manual review', () => {
    const mockRecords: MigrationRecord[] = [
      {
        id: 'off-conflict',
        collection: 'salesOffers',
        data: { refNumber: 'ADD/2026/02', totalNet: 15000 },
        existingFinancialDoc: { totalNet: 12000 }, // Discrepancy!
      },
    ];

    const result = executeFinancialMigration(mockRecords, { dryRun: true });
    expect(result.status).toBe('HALTED_CONFLICT');
    expect(result.conflicts.length).toBe(1);
    expect(result.conflicts[0].id).toBe('off-conflict');
  });

  it('supports interruption and resuming from checkpoint doc id', () => {
    const mockRecords: MigrationRecord[] = [
      { id: 'doc-1', collection: 'vehicles', data: { plateNumber: 'WA 1' } },
      { id: 'doc-2', collection: 'vehicles', data: { plateNumber: 'WA 2' } },
      { id: 'doc-3', collection: 'vehicles', data: { plateNumber: 'WA 3' } },
    ];

    // Batch 1: process first document
    const batch1 = executeFinancialMigration(mockRecords, { dryRun: false, batchSize: 1 });
    expect(batch1.migratedCount).toBe(1);
    expect(batch1.lastCheckpointDocId).toBe('doc-1');

    // Batch 2: resume from checkpoint 'doc-1'
    const batch2 = executeFinancialMigration(mockRecords, {
      dryRun: false,
      batchSize: 2,
      lastCheckpointDocId: batch1.lastCheckpointDocId || undefined,
    });
    expect(batch2.migratedCount).toBe(2);
    expect(batch2.lastCheckpointDocId).toBe('doc-3');
  });
});
