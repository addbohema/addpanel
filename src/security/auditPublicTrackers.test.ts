import { describe, it, expect } from 'vitest';
import { auditPublicTrackerDocument } from './auditPublicTrackers';

describe('Public Order Trackers Dry-Run Audit Script', () => {
  it('detects sensitive financial terms in publicLabel', () => {
    const findings = auditPublicTrackerDocument('trk_1234567890abcdef1234567890abcdef', {
      ownerId: 'usr-1',
      orderId: 'ord-1',
      zdNumber: 'ZD/123',
      publicLabel: 'Zamówienie brutto z marżą 20% i rabatem',
      currentStage: 'wysłane',
      statusTitle: 'Wysłane',
      hasOfferCode: true,
      acceptedOnHik: true,
      hasSapNumber: true,
      completed: false,
      active: true,
      createdAt: { seconds: 0 },
      updatedAt: { seconds: 0 },
    });

    expect(findings.some((f) => f.issueType === 'PRIVATE_NOTE_IN_LABEL')).toBe(true);
  });

  it('detects forbidden financial fields', () => {
    const findings = auditPublicTrackerDocument('trk_1234567890abcdef1234567890abcdef', {
      ownerId: 'usr-1',
      orderId: 'ord-1',
      zdNumber: 'ZD/123',
      publicLabel: 'Standardowy status',
      currentStage: 'wysłane',
      statusTitle: 'Wysłane',
      hasOfferCode: true,
      acceptedOnHik: true,
      hasSapNumber: true,
      completed: false,
      active: true,
      createdAt: { seconds: 0 },
      updatedAt: { seconds: 0 },
      cost: 1500,
      margin: 200,
      pricing: 3000,
      profit: 500,
    });

    expect(findings.filter((f) => f.issueType === 'FORBIDDEN_FIELD').length).toBeGreaterThan(0);
  });

  it('detects orphaned trackers', () => {
    const findings = auditPublicTrackerDocument('trk_1234567890abcdef1234567890abcdef', {
      ownerId: 'usr-1',
      orderId: 'nonexistent-order',
      zdNumber: 'ZD/123',
      publicLabel: 'Standardowy status',
      currentStage: 'wysłane',
      statusTitle: 'Wysłane',
      hasOfferCode: true,
      acceptedOnHik: true,
      hasSapNumber: true,
      completed: false,
      active: true,
      createdAt: { seconds: 0 },
      updatedAt: { seconds: 0 },
    }, null);

    expect(findings.some((f) => f.issueType === 'ORPHANED_TRACKER')).toBe(true);
  });
});
