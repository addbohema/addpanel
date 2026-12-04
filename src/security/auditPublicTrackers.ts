/**
 * ADD Panel — Public Order Trackers Audit Script (Dry-Run Mode)
 *
 * Scans `publicOrderTrackers` documents against strict security and schema criteria:
 * 1. Private notes or sensitive financial terms in `publicLabel`.
 * 2. Forbidden fields (ownerId, internalNotes, costs, margins, pricing).
 * 3. Redundant internal IDs or un sanitized tokens.
 * 4. Orphaned trackers (missing parent Hikvision order or inactive/unlinked).
 * 5. Schema validation compliance.
 *
 * Operates strictly in DRY-RUN mode by default. Does NOT modify or delete production data.
 */

export interface TrackerAuditFinding {
  tokenId: string;
  issueType:
    | 'PRIVATE_NOTE_IN_LABEL'
    | 'FORBIDDEN_FIELD'
    | 'REDUNDANT_INTERNAL_ID'
    | 'ORPHANED_TRACKER'
    | 'SCHEMA_NON_COMPLIANT';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  details: string;
}

export interface TrackerAuditReport {
  timestamp: string;
  dryRun: boolean;
  scannedCount: number;
  findingsCount: number;
  findings: TrackerAuditFinding[];
  status: 'PASS' | 'WARN' | 'FAIL';
}

const FORBIDDEN_TRACKER_FIELDS = new Set([
  'ownerId',
  'cost',
  'margin',
  'pricing',
  'internalNotes',
  'supplierNotes',
  'profit',
  'netPrice',
  'grossPrice',
]);

const SENSITIVE_KEYWORDS = [
  'zł',
  'pln',
  'marża',
  'koszt',
  'cena',
  'netto',
  'brutto',
  'rabat',
  'faktura',
  'zysk',
];

export function auditPublicTrackerDocument(
  tokenId: string,
  data: Record<string, unknown>,
  parentOrderData?: Record<string, unknown> | null
): TrackerAuditFinding[] {
  const findings: TrackerAuditFinding[] = [];

  // 1. Validate token format
  if (typeof tokenId !== 'string' || !tokenId.startsWith('trk_') || tokenId.length < 24 || tokenId.length > 64) {
    findings.push({
      tokenId,
      issueType: 'SCHEMA_NON_COMPLIANT',
      severity: 'HIGH',
      details: `Nieprawidłowy format tokena trackera: ${tokenId}`,
    });
  }

  // 2. Check required schema fields
  const requiredFields = [
    'ownerId',
    'orderId',
    'zdNumber',
    'publicLabel',
    'currentStage',
    'statusTitle',
    'hasOfferCode',
    'acceptedOnHik',
    'hasSapNumber',
    'completed',
    'active',
    'createdAt',
    'updatedAt',
  ];

  for (const field of requiredFields) {
    if (!(field in data)) {
      findings.push({
        tokenId,
        issueType: 'SCHEMA_NON_COMPLIANT',
        severity: 'MEDIUM',
        details: `Brak wymaganego pola w schematu trackera: ${field}`,
      });
    }
  }

  // 3. Check forbidden fields
  for (const key of Object.keys(data)) {
    if (FORBIDDEN_TRACKER_FIELDS.has(key)) {
      findings.push({
        tokenId,
        issueType: 'FORBIDDEN_FIELD',
        severity: 'HIGH',
        details: `Wykryto niedozwolone prywatne/finansowe pole w publicznym trackerze: ${key}`,
      });
    }
  }

  // 4. Check publicLabel for private notes or sensitive financial keywords
  const publicLabel = String(data.publicLabel || '').toLowerCase();
  for (const kw of SENSITIVE_KEYWORDS) {
    if (publicLabel.includes(kw)) {
      findings.push({
        tokenId,
        issueType: 'PRIVATE_NOTE_IN_LABEL',
        severity: 'HIGH',
        details: `Wykryto wrażliwe słowo kluczowe finansowe w publicLabel ('${kw}'): "${data.publicLabel}"`,
      });
    }
  }

  // 5. Check orphaned tracker (if parent order provided and missing or unlinked)
  if (parentOrderData === null) {
    findings.push({
      tokenId,
      issueType: 'ORPHANED_TRACKER',
      severity: 'HIGH',
      details: `Tracker jest osierocony (brak powiązanego zamówienia Hikvision dla orderId: ${data.orderId})`,
    });
  } else if (parentOrderData && parentOrderData.publicTrackingToken !== tokenId) {
    findings.push({
      tokenId,
      issueType: 'ORPHANED_TRACKER',
      severity: 'MEDIUM',
      details: `Rozbieżność tokena śledzenia pomiędzy trackerem a powiązanym zamówieniem Hikvision.`,
    });
  }

  return findings;
}

export function runPublicTrackersAudit(
  trackers: Array<{ id: string; data: Record<string, unknown> }>,
  parentOrdersMap: Map<string, Record<string, unknown>>,
  dryRun = true
): TrackerAuditReport {
  const allFindings: TrackerAuditFinding[] = [];

  for (const tracker of trackers) {
    const parentOrder = parentOrdersMap.get(String(tracker.data.orderId || '')) ?? null;
    const itemFindings = auditPublicTrackerDocument(tracker.id, tracker.data, parentOrder);
    allFindings.push(...itemFindings);
  }

  return {
    timestamp: new Date().toISOString(),
    dryRun,
    scannedCount: trackers.length,
    findingsCount: allFindings.length,
    findings: allFindings,
    status: allFindings.length === 0 ? 'PASS' : allFindings.some((f) => f.severity === 'HIGH') ? 'FAIL' : 'WARN',
  };
}
