/**
 * Isolated prototype data model and mock/helper functions for ops_no_fin sales offers list & details
 * without financial data leaks (Spark plan compliant, separate operational headers & items subcollection).
 */

export interface PrototypeOfferHeader {
  id: string;
  ownerId: string;
  refNumber: string;
  revisionNumber: number;
  revisionDescription: string;
  documentDate: string;
  validDays: number;
  status: 'draft' | 'sent' | 'accepted' | 'rejected';
  pricingStatus: 'priced' | 'pending_repricing';
  pricingStatusNote?: string;
  clientName: string;
  clientDetails: string;
  clientEmail: string;
  siteName: string;
  installationType: string;
  systemName: string;
  manufacturerCountry: string;
  preparedBy: string;
  commercialTerms: string;
  internalNotes: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PrototypeOfferItem {
  id: string;
  category: string;
  symbol: string;
  description: string;
  quantity: number;
}

/**
 * Validates that an operational offer header contains only allowed fields and no financial metrics.
 */
export function validatePrototypeHeader(data: Record<string, unknown>): boolean {
  const allowedKeys = new Set([
    'ownerId',
    'refNumber',
    'revisionNumber',
    'revisionDescription',
    'documentDate',
    'validDays',
    'status',
    'pricingStatus',
    'pricingStatusNote',
    'clientName',
    'clientDetails',
    'clientEmail',
    'siteName',
    'installationType',
    'systemName',
    'manufacturerCountry',
    'preparedBy',
    'commercialTerms',
    'internalNotes',
    'createdAt',
    'updatedAt',
  ]);
  const forbiddenKeys = [
    'installationMaterialsNet',
    'cablingWorkNet',
    'mountingWorkNet',
    'commissioningWorkNet',
    'trainingNet',
    'designDocsNet',
    'asBuiltDocsNet',
    'equipmentTotalNet',
    'totalNet',
    'equipmentItems',
  ];

  for (const key of Object.keys(data)) {
    if (!allowedKeys.has(key) || forbiddenKeys.includes(key)) {
      return false;
    }
  }
  return typeof data.refNumber === 'string' && data.refNumber.length > 0;
}

/**
 * Validates that an offer item contains strictly operational fields and NO pricing or purchase costs.
 */
export function validatePrototypeItem(data: Record<string, unknown>): boolean {
  const allowedKeys = new Set(['id', 'category', 'symbol', 'description', 'quantity']);
  const forbiddenKeys = ['unitPriceNet', 'purchasePriceNet', 'price', 'cost'];

  for (const key of Object.keys(data)) {
    if (!allowedKeys.has(key) || forbiddenKeys.includes(key)) {
      return false;
    }
  }
  const qty = Number(data.quantity);
  return Number.isInteger(qty) && qty >= 1 && qty <= 1000;
}
