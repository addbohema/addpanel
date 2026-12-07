/**
 * ADD Panel — Financial Data Isolation Migrator & Local JSON Backup Tool (ETAP 4.1 & 4.2)
 *
 * Implements:
 * 1. Local JSON backup generator & restorer (offline backup for Starter Tier).
 * 2. Idempotent dry-run migrator with checkpoints, conflict detection, and resume capability.
 * 3. Daily read/write operation budget calculator for Firebase Starter Tier limits.
 * 4. Isolation logic for the 5 independent financial domains:
 *    - finance.offers_pricing
 *    - finance.offers_margins
 *    - finance.contracts_services
 *    - finance.fleet_costs
 *    - finance.company_kpis
 */

export interface MigrationConfig {
  dryRun: boolean;
  batchSize?: number;
  lastCheckpointDocId?: string;
  forceOverwriteOnConflict?: boolean;
}

export interface MigrationRecord {
  id: string;
  collection:
    | 'salesOffers'
    | 'offerCatalog'
    | 'vehicles'
    | 'recurringInvoices'
    | 'serviceInspections'
    | 'companyKpis';
  data: Record<string, unknown>;
  existingFinancialDoc?: Record<string, unknown>;
}

export interface MigrationResult {
  timestamp: string;
  dryRun: boolean;
  totalScanned: number;
  migratedCount: number;
  skippedCount: number;
  conflicts: Array<{ id: string; reason: string }>;
  lastCheckpointDocId: string | null;
  operationsEstimate: {
    reads: number;
    writes: number;
    withinStarterTierLimit: boolean;
  };
  migratedPayloads: Array<{
    targetPath: string;
    operationalPayload: Record<string, unknown>;
    financialPayload: Record<string, unknown>;
  }>;
  status: 'SUCCESS' | 'WARN' | 'HALTED_CONFLICT' | 'FAIL';
}

export function generateLocalJsonBackup(documents: Array<{ path: string; data: Record<string, unknown> }>): {
  timestamp: string;
  totalRecords: number;
  checksum: string;
  payload: string;
} {
  const payload = JSON.stringify(documents, null, 2);
  let checksum = 0;
  for (let i = 0; i < payload.length; i++) {
    checksum = (checksum + payload.charCodeAt(i)) % 1000000007;
  }
  return {
    timestamp: new Date().toISOString(),
    totalRecords: documents.length,
    checksum: `chk_${checksum.toString(16)}`,
    payload,
  };
}

export function restoreLocalJsonBackup(backupPayload: string): {
  success: boolean;
  documents: Array<{ path: string; data: Record<string, unknown> }>;
  error?: string;
} {
  try {
    const parsed = JSON.parse(backupPayload);
    if (!Array.isArray(parsed)) {
      return { success: false, documents: [], error: 'Nieprawidłowy format kopii zapasowej (oczekiwano tablicy).' };
    }
    return { success: true, documents: parsed };
  } catch (err: unknown) {
    return { success: false, documents: [], error: (err as Error)?.message || 'Błąd parsowania JSON' };
  }
}

export function isolateFinancialFields(
  sourceData: Record<string, unknown>,
  domain: 'pricing' | 'margins' | 'contracts' | 'costs' | 'kpis'
): { operational: Record<string, unknown>; financial: Record<string, unknown> } {
  const operational = { ...sourceData };
  const financial: Record<string, unknown> = {};

  if (domain === 'pricing') {
    const pricingKeys = [
      'totalPriceNet',
      'totalPriceGross',
      'items',
      'netPrice',
      'grossPrice',
      'unitPriceNet',
      'discount',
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
    for (const key of pricingKeys) {
      if (key in operational) {
        financial[key] = operational[key];
        delete operational[key];
      }
    }
    if (Array.isArray(operational.equipmentItems)) {
      const unitPricesByItemId: Record<string, number> = {};
      operational.equipmentItems = operational.equipmentItems.map((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object') return rawItem;
        const itemObj = rawItem as Record<string, unknown>;
        const itemId = typeof itemObj.id === 'string' && itemObj.id.trim() ? itemObj.id : `item_${idx}`;
        if (typeof itemObj.unitPriceNet === 'number' && Number.isFinite(itemObj.unitPriceNet)) {
          unitPricesByItemId[itemId] = itemObj.unitPriceNet;
        }
        const cleaned = { ...itemObj };
        delete cleaned.unitPriceNet;
        delete cleaned.purchasePriceNet;
        return cleaned;
      });
      if (Object.keys(unitPricesByItemId).length > 0) {
        financial.unitPricesByItemId = unitPricesByItemId;
      }
    }
  } else if (domain === 'margins') {
    const marginKeys = ['margin', 'costPrice', 'markup', 'profit', 'netMarginPct', 'purchaseCostsMap'];
    for (const key of marginKeys) {
      if (key in operational) {
        financial[key] = operational[key];
        delete operational[key];
      }
    }
    if (Array.isArray(operational.equipmentItems)) {
      const existingMap =
        financial.purchaseCostsMap && typeof financial.purchaseCostsMap === 'object'
          ? { ...(financial.purchaseCostsMap as Record<string, number>) }
          : {};
      let foundRowCost = false;
      operational.equipmentItems = operational.equipmentItems.map((rawItem, idx) => {
        if (!rawItem || typeof rawItem !== 'object') return rawItem;
        const itemObj = rawItem as Record<string, unknown>;
        const itemId = typeof itemObj.id === 'string' && itemObj.id.trim() ? itemObj.id : `item_${idx}`;
        if (typeof itemObj.purchasePriceNet === 'number' && Number.isFinite(itemObj.purchasePriceNet)) {
          existingMap[itemId] = itemObj.purchasePriceNet;
          foundRowCost = true;
        }
        const cleaned = { ...itemObj };
        delete cleaned.purchasePriceNet;
        return cleaned;
      });
      if (foundRowCost || Object.keys(existingMap).length > 0) {
        financial.purchaseCostsMap = existingMap;
      }
    }
  } else if (domain === 'contracts') {
    const contractKeys = ['amountPln', 'hourlyRate', 'billingCycle', 'invoiceTemplate', 'contractValue', 'netAmountPln', 'priceNetPln'];
    for (const key of contractKeys) {
      if (key in operational) {
        financial[key] = operational[key];
        delete operational[key];
      }
    }
  } else if (domain === 'costs') {
    const costKeys = ['insuranceCostPln', 'costPln', 'repairCostPln', 'maintenanceBudget'];
    for (const key of costKeys) {
      if (key in operational) {
        financial[key] = operational[key];
        delete operational[key];
      }
    }
  } else if (domain === 'kpis') {
    const kpiKeys = ['revenue', 'totalCosts', 'operatingProfit', 'ebitda'];
    for (const key of kpiKeys) {
      if (key in operational) {
        financial[key] = operational[key];
        delete operational[key];
      }
    }
  }

  return { operational, financial };
}

export function executeFinancialMigration(
  records: MigrationRecord[],
  config: MigrationConfig
): MigrationResult {
  const conflicts: Array<{ id: string; reason: string }> = [];
  const migratedPayloads: MigrationResult['migratedPayloads'] = [];
  let migratedRecordsCount = 0;
  let startIndex = 0;

  if (config.lastCheckpointDocId) {
    const foundIdx = records.findIndex((r) => r.id === config.lastCheckpointDocId);
    if (foundIdx >= 0) {
      startIndex = foundIdx + 1;
    }
  }

  const batchLimit = config.batchSize || records.length;
  let processed = 0;
  let lastCheckpoint: string | null = null;

  for (let i = startIndex; i < records.length && processed < batchLimit; i++) {
    const rec = records[i];
    processed += 1;
    lastCheckpoint = rec.id;

    if (rec.collection === 'salesOffers') {
      const { operational: opsAfterPricing, financial: pricingFin } = isolateFinancialFields(
        rec.data,
        'pricing'
      );
      const { financial: marginsFin } = isolateFinancialFields(rec.data, 'margins');
      const { operational: cleanOperational } = isolateFinancialFields(opsAfterPricing, 'margins');

      if (rec.existingFinancialDoc && !config.forceOverwriteOnConflict) {
        const hasConflict =
          Object.keys(pricingFin).some(
            (k) => rec.existingFinancialDoc![k] !== undefined && rec.existingFinancialDoc![k] !== pricingFin[k]
          ) ||
          Object.keys(marginsFin).some(
            (k) => rec.existingFinancialDoc![k] !== undefined && rec.existingFinancialDoc![k] !== marginsFin[k]
          );
        if (hasConflict) {
          conflicts.push({
            id: rec.id,
            reason: `Wykryto konflikt wartości w podkolekcji finansowej dla dokumentu ${rec.id}. Wymagane potwierdzenie.`,
          });
          continue;
        }
      }

      migratedRecordsCount += 1;
      migratedPayloads.push({
        targetPath: `salesOffers/${rec.id}/privateFinancials/pricing`,
        operationalPayload: cleanOperational,
        financialPayload: pricingFin,
      });
      if (Object.keys(marginsFin).length > 0) {
        migratedPayloads.push({
          targetPath: `salesOffers/${rec.id}/privateFinancials/margins`,
          operationalPayload: cleanOperational,
          financialPayload: marginsFin,
        });
      }
      continue;
    }

    let domain: 'pricing' | 'margins' | 'contracts' | 'costs' | 'kpis' = 'pricing';
    if (rec.collection === 'vehicles') domain = 'costs';
    else if (rec.collection === 'recurringInvoices' || rec.collection === 'serviceInspections') domain = 'contracts';
    else if (rec.collection === 'companyKpis') domain = 'kpis';

    const { operational, financial } = isolateFinancialFields(rec.data, domain);

    // Conflict detection: target financial subcollection already contains different conflicting amounts
    if (rec.existingFinancialDoc && !config.forceOverwriteOnConflict) {
      const hasConflict = Object.keys(financial).some(
        (k) => rec.existingFinancialDoc![k] !== undefined && rec.existingFinancialDoc![k] !== financial[k]
      );
      if (hasConflict) {
        conflicts.push({
          id: rec.id,
          reason: `Wykryto konflikt wartości w podkolekcji finansowej dla dokumentu ${rec.id}. Wymagane potwierdzenie.`,
        });
        continue;
      }
    }

    migratedRecordsCount += 1;
    migratedPayloads.push({
      targetPath: `${rec.collection}/${rec.id}/privateFinancials/${domain}`,
      operationalPayload: operational,
      financialPayload: financial,
    });
  }

  // Starter Tier free daily quotas: 50,000 reads, 20,000 writes.
  const estimatedReads = records.length;
  const estimatedWrites = config.dryRun ? 0 : migratedRecordsCount + migratedPayloads.length;
  const withinStarterTierLimit = estimatedReads <= 50000 && estimatedWrites <= 20000;

  return {
    timestamp: new Date().toISOString(),
    dryRun: config.dryRun,
    totalScanned: records.length,
    migratedCount: migratedRecordsCount,
    skippedCount: records.length - migratedRecordsCount - conflicts.length,
    conflicts,
    lastCheckpointDocId: lastCheckpoint,
    operationsEstimate: {
      reads: estimatedReads,
      writes: estimatedWrites,
      withinStarterTierLimit,
    },
    migratedPayloads,
    status: conflicts.length > 0 ? 'HALTED_CONFLICT' : 'SUCCESS',
  };
}
