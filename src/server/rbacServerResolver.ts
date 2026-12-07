import type {
  AuthorizedMemberRole,
  RbacRoleMatrix,
} from '../types/admin.ts';
import {
  getEffectivePermissions,
  MAX_ROLES_PER_USER,
  normalizeMemberRole,
  normalizeMemberRoles,
  sanitizeAnyPermissionKeys,
  type EffectivePermissions,
} from '../utils/rbac.ts';

export interface FirestoreStringValue {
  stringValue?: string;
}

export interface FirestoreArrayValue {
  arrayValue?: {
    values?: FirestoreStringValue[];
  };
}

export interface FirestoreRestDocument {
  fields?: Record<string, {
    stringValue?: string;
    booleanValue?: boolean;
    integerValue?: string | number;
    doubleValue?: number;
    arrayValue?: { values?: FirestoreStringValue[] };
    mapValue?: { fields?: Record<string, FirestoreArrayValue & FirestoreStringValue> };
  }>;
}

export interface ResolvedServerAccess {
  uid: string;
  email: string;
  rbacRevision: number;
  isDynamicInitialized: boolean;
  permissions: EffectivePermissions;
}

export function extractFirestoreStringArray(field?: FirestoreArrayValue): string[] {
  const values = field?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => (typeof v?.stringValue === 'string' ? v.stringValue.trim() : ''))
    .filter(Boolean);
}

export function parseFirestoreRoleMatrixDoc(docJson: FirestoreRestDocument | null): RbacRoleMatrix | null {
  const fields = docJson?.fields;
  if (!fields) return null;

  const initialized = Boolean(fields.initialized?.booleanValue);
  const revisionRaw = Number(fields.revision?.integerValue ?? fields.revision?.doubleValue ?? 0);
  const maxRolesRaw = Number(
    fields.maxRolesPerUser?.integerValue ?? fields.maxRolesPerUser?.doubleValue ?? MAX_ROLES_PER_USER
  );

  const activeRoleIds = extractFirestoreStringArray(fields.activeRoleIds);
  const systemAdminRoleIds = extractFirestoreStringArray(fields.systemAdminRoleIds);

  const roleNames: Record<string, string> = {};
  const roleNamesFields = fields.roleNames?.mapValue?.fields;
  if (roleNamesFields) {
    for (const [roleId, val] of Object.entries(roleNamesFields)) {
      if (typeof val?.stringValue === 'string') {
        roleNames[roleId] = val.stringValue;
      }
    }
  }

  const permRoles: Record<string, string[]> = {};
  const permRolesFields = fields.permRoles?.mapValue?.fields;
  if (permRolesFields) {
    for (const [permKey, val] of Object.entries(permRolesFields)) {
      permRoles[permKey] = extractFirestoreStringArray(val);
    }
  }

  return {
    initialized,
    revision: Number.isFinite(revisionRaw) ? revisionRaw : 0,
    maxRolesPerUser: Number.isFinite(maxRolesRaw) && maxRolesRaw > 0 ? maxRolesRaw : MAX_ROLES_PER_USER,
    activeRoleIds,
    systemAdminRoleIds,
    roleNames,
    permRoles,
  };
}

export function resolveMemberAccessFromFirestoreDocs(params: {
  uid: string;
  email: string;
  isBootstrappedAdmin: boolean;
  memberDoc: FirestoreRestDocument | null;
  roleMatrixDoc: FirestoreRestDocument | null;
}): ResolvedServerAccess | null {
  const roleMatrix = parseFirestoreRoleMatrixDoc(params.roleMatrixDoc);
  const rbacRevision = roleMatrix?.revision ?? 0;
  const isDynamicInitialized = Boolean(roleMatrix?.initialized);

  if (params.isBootstrappedAdmin) {
    const fields = params.memberDoc?.fields;
    if (fields && fields.status?.stringValue !== 'active') {
      return null;
    }
    return {
      uid: params.uid,
      email: params.email,
      rbacRevision,
      isDynamicInitialized,
      permissions: getEffectivePermissions({
        role: 'admin',
        roles: ['admin'],
        isBootstrappedAdmin: true,
        roleMatrix,
      }),
    };
  }

  const fields = params.memberDoc?.fields;
  if (!fields) return null;

  const statusVal = fields.status?.stringValue;
  if (statusVal !== 'active') return null;

  const rawRole = fields.role?.stringValue || '';
  const rawRoles = extractFirestoreStringArray(fields.roles);
  const resolvedRoles: AuthorizedMemberRole[] = normalizeMemberRoles({
    role: rawRole ? normalizeMemberRole(rawRole) : undefined,
    roles: rawRoles,
    maxRoles: roleMatrix?.maxRolesPerUser || MAX_ROLES_PER_USER,
  });

  if (resolvedRoles.length === 0) return null;

  const grants = sanitizeAnyPermissionKeys(extractFirestoreStringArray(fields.grants));
  const denies = sanitizeAnyPermissionKeys(extractFirestoreStringArray(fields.denies));

  const permissions = getEffectivePermissions({
    role: resolvedRoles[0],
    roles: resolvedRoles,
    grants,
    denies,
    isBootstrappedAdmin: false,
    roleMatrix,
  });

  return {
    uid: params.uid,
    email: params.email,
    rbacRevision,
    isDynamicInitialized,
    permissions,
  };
}

export async function fetchLiveServerMemberAccess(params: {
  fetchFn?: typeof fetch;
  projectId: string;
  databaseId: string;
  idToken: string;
  uid: string;
  email: string;
  bootstrappedEmails: ReadonlySet<string>;
}): Promise<ResolvedServerAccess | null> {
  const fetcher = params.fetchFn ?? fetch;
  const normalizedEmail = params.email.trim().toLowerCase();
  const isBootstrapped = params.bootstrappedEmails.has(normalizedEmail);
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId
  )}/databases/${encodeURIComponent(params.databaseId)}/documents`;
  const headers = { Authorization: `Bearer ${params.idToken}` };

  const matrixPromise = fetcher(`${baseUrl}/rbacConfig/roleMatrix`, {
    method: 'GET',
    headers,
  }).then(async (res) => {
    if (res.status === 404 || res.status === 403) return null;
    if (!res.ok) throw new Error(`Firestore roleMatrix lookup failed (${res.status})`);
    return (await res.json()) as FirestoreRestDocument;
  });

  const memberId = normalizedEmail.replace(/[^a-z0-9_-]/g, '_');
  const memberPromise = fetcher(`${baseUrl}/authorizedMembers/${encodeURIComponent(memberId)}`, {
    method: 'GET',
    headers,
  }).then(async (res) => {
    if (res.status === 404 || res.status === 403) return null;
    if (!res.ok) throw new Error(`Firestore authorizedMembers lookup failed (${res.status})`);
    return (await res.json()) as FirestoreRestDocument;
  });

  const [memberDoc, matrixDoc] = await Promise.all([
    memberPromise.catch((err) => {
      if (isBootstrapped) return null;
      throw err;
    }),
    matrixPromise.catch((err) => {
      if (isBootstrapped) return null;
      throw err;
    }),
  ]);

  return resolveMemberAccessFromFirestoreDocs({
    uid: params.uid,
    email: normalizedEmail,
    isBootstrappedAdmin: isBootstrapped,
    memberDoc,
    roleMatrixDoc: matrixDoc,
  });
}

export async function checkMemberRevocationStatus(params: {
  fetchFn?: typeof fetch;
  projectId: string;
  databaseId: string;
  idToken: string;
  email: string;
}): Promise<'active' | 'revoked' | 'not_a_member' | 'unknown'> {
  const fetcher = params.fetchFn ?? fetch;
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail || !params.projectId) return 'unknown';

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId
  )}/databases/${encodeURIComponent(params.databaseId)}/documents`;
  const memberId = normalizedEmail.replace(/[^a-z0-9_-]/g, '_');

  try {
    const res = await fetcher(`${baseUrl}/authorizedMembers/${encodeURIComponent(memberId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.idToken}` },
    });
    if (res.status === 404) return 'not_a_member';
    if (res.status === 403) return 'unknown';
    if (!res.ok) return 'unknown';
    const docJson = (await res.json()) as FirestoreRestDocument;
    const status = docJson?.fields?.status?.stringValue;
    return status === 'active' ? 'active' : 'revoked';
  } catch {
    return 'unknown';
  }
}

export function sanitizeParsedOfferByPermissions<
  T extends {
    installationMaterialsNet: number;
    cablingWorkNet: number;
    mountingWorkNet: number;
    commissioningWorkNet: number;
    trainingNet: number;
    designDocsNet: number;
    asBuiltDocsNet: number;
    equipmentItems: Array<{
      category: string;
      symbol: string;
      description: string;
      quantity: number;
      unitPriceNet: number;
      purchasePriceNet?: number;
    }>;
  }
>(result: T, permissions: Pick<EffectivePermissions, 'canViewOffersPricing' | 'canViewOffersMargins'>): T {
  const canPrice = permissions.canViewOffersPricing;
  const canMargin = permissions.canViewOffersMargins;

  return {
    ...result,
    installationMaterialsNet: canPrice ? result.installationMaterialsNet : 0,
    cablingWorkNet: canPrice ? result.cablingWorkNet : 0,
    mountingWorkNet: canPrice ? result.mountingWorkNet : 0,
    commissioningWorkNet: canPrice ? result.commissioningWorkNet : 0,
    trainingNet: canPrice ? result.trainingNet : 0,
    designDocsNet: canPrice ? result.designDocsNet : 0,
    asBuiltDocsNet: canPrice ? result.asBuiltDocsNet : 0,
    equipmentItems: result.equipmentItems.map((item) => {
      const next = {
        category: item.category,
        symbol: item.symbol,
        description: item.description,
        quantity: item.quantity,
        unitPriceNet: canPrice ? item.unitPriceNet : 0,
      } as T['equipmentItems'][number];
      if (canMargin && typeof item.purchasePriceNet === 'number' && item.purchasePriceNet > 0) {
        next.purchasePriceNet = item.purchasePriceNet;
      }
      return next;
    }),
  };
}
