import type { AuthorizedMemberRole, PermissionKey } from '../types/admin';

export interface RoleModulePermissions {
  canAccessFleet: boolean;
  canAccessHikvision: boolean;
  canAccessSales: boolean;
  canAccessInvoices: boolean;
  canAccessInspections: boolean;
  canAccessSupport: boolean;
  canAccessCompanies: boolean;
  canAccessPackages: boolean;
  canViewMargins: boolean;
  canViewFinancials: boolean;
}

export type PermissionResolutionSource =
  | 'admin'
  | 'role'
  | 'grant'
  | 'denied_override'
  | 'module_blocked'
  | 'none';

export interface EffectivePermissions extends RoleModulePermissions {
  roles: AuthorizedMemberRole[];
  grants: PermissionKey[];
  denies: PermissionKey[];
  isEffectiveAdmin: boolean;
  grantedPermissions: Set<PermissionKey>;
  canDeleteRecords: boolean;
  canEditAcceptedOffers: boolean;
  canManageCatalog: boolean;
  canManageSupportClients: boolean;
  hasPermission: (key: PermissionKey) => boolean;
  getPermissionSource: (key: PermissionKey) => PermissionResolutionSource;
}

export type ModulePermissionKey =
  | 'module.companies'
  | 'module.sales'
  | 'module.hikvision'
  | 'module.inspections'
  | 'module.support'
  | 'module.invoices'
  | 'module.fleet'
  | 'module.packages';

export interface PermissionDefinition {
  key: PermissionKey;
  group: 'modules' | 'data' | 'operations';
  label: string;
  description: string;
  requiresModule?: ModulePermissionKey;
  requiresAnyFinancialModule?: boolean;
}

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  'module.companies',
  'module.sales',
  'module.hikvision',
  'module.inspections',
  'module.support',
  'module.invoices',
  'module.fleet',
  'module.packages',
  'data.financials',
  'data.margins',
  'ops.delete_records',
  'ops.edit_accepted_offers',
  'ops.manage_catalog',
  'ops.manage_support_clients',
];

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  // 1. Moduły
  {
    key: 'module.companies',
    group: 'modules',
    label: 'Firmy i Obiekty (B2B)',
    description: 'Kartoteka kontrahentów B2B, NIP, adresy i obiekty serwisowe.',
  },
  {
    key: 'module.sales',
    group: 'modules',
    label: 'Oferty handlowe i Katalog',
    description: 'Tworzenie ofert PDF, podgląd listy ofert oraz korzystanie z katalogu urządzeń.',
  },
  {
    key: 'module.hikvision',
    group: 'modules',
    label: 'Zamówienia Hikvision (ZD → SAP)',
    description: 'Rejestr zamówień Subiekt ZD ↔ portal Hikvision ↔ SAP oraz linki śledzenia.',
  },
  {
    key: 'module.inspections',
    group: 'modules',
    label: 'Przeglądy serwisowe',
    description: 'Harmonogram przeglądów okresowych, protokoły wykonania i przypisanie techników.',
  },
  {
    key: 'module.support',
    group: 'modules',
    label: 'Wsparcie techniczne (Support)',
    description: 'Ewidencja godzin, kalendarz calli, alerty spotkań i lista klientów supportu.',
  },
  {
    key: 'module.invoices',
    group: 'modules',
    label: 'Dokumenty okresowe',
    description: 'Harmonogram fakturowania umów ryczałtowych i przypomnienia o wystawieniu.',
  },
  {
    key: 'module.fleet',
    group: 'modules',
    label: 'Flota samochodowa',
    description: 'Rejestr aut, przebiegi, przeglądy rejestracyjne, olej i polisy OC/AC.',
  },
  {
    key: 'module.packages',
    group: 'modules',
    label: 'Paczki zagraniczne',
    description: 'Ewidencja wag brutto, netto towaru i opakowań przesyłek zagranicznych.',
  },
  // 2. Dane wrażliwe i finanse
  {
    key: 'data.financials',
    group: 'data',
    label: 'Dane finansowe (kwoty, MRR, rentowność)',
    description: 'Widoczność kwot ryczałtów, stawek godzinowych, MRR/ARR i cen przeglądów płatnych.',
    requiresAnyFinancialModule: true,
  },
  {
    key: 'data.margins',
    group: 'data',
    label: 'Ceny zakupu i marże handlowe',
    description: 'Widoczność cen zakupu netto, kalkulacji marży i zysku w ofertach (wymaga modułu Oferty).',
    requiresModule: 'module.sales',
  },
  // 3. Operacje wrażliwe
  {
    key: 'ops.delete_records',
    group: 'operations',
    label: 'Usuwanie rekordów',
    description: 'Pozwala usuwać własne wpisy w dozwolonych modułach (zakaz ukrywa i blokuje usuwanie).',
  },
  {
    key: 'ops.edit_accepted_offers',
    group: 'operations',
    label: 'Edycja zaakceptowanych ofert',
    description: 'Umożliwia bezpośrednią modyfikację ofert o statusie Zaakceptowana (wymaga modułu Oferty).',
    requiresModule: 'module.sales',
  },
  {
    key: 'ops.manage_catalog',
    group: 'operations',
    label: 'Edycja katalogu i cen bazowych',
    description: 'Dodawanie, edycja i usuwanie urządzeń w katalogu ofertowym (wymaga modułu Oferty).',
    requiresModule: 'module.sales',
  },
  {
    key: 'ops.manage_support_clients',
    group: 'operations',
    label: 'Edycja słownika klientów supportu',
    description: 'Dodawanie, ukrywanie i usuwanie klientów na liście supportu (wymaga modułu Support).',
    requiresModule: 'module.support',
  },
];

export const SELECTABLE_ROLES: Array<{
  role: Exclude<AuthorizedMemberRole, 'ops'>;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    role: 'sales',
    label: 'Handel (Oferty)',
    shortLabel: 'Handel',
    description: 'Oferty handlowe, katalog urządzeń, marże i kartoteka B2B.',
  },
  {
    role: 'support',
    label: 'Projektanci / Support',
    shortLabel: 'Support',
    description: 'Wsparcie techniczne, kalendarz calli i słownik klientów supportu.',
  },
  {
    role: 'service',
    label: 'Serwisanci',
    shortLabel: 'Serwis',
    description: 'Przeglądy serwisowe i kartoteka obiektów B2B (bez kwot).',
  },
  {
    role: 'member',
    label: 'Management (Pełny dostęp)',
    shortLabel: 'Management',
    description: 'Wszystkie moduły operacyjne i dane finansowe (bez administracji zespołem).',
  },
  {
    role: 'admin',
    label: 'Management (Administrator)',
    shortLabel: 'Admin',
    description: 'Pełny dostęp operacyjny oraz zarządzanie zespołem, harmonogramem i audytem.',
  },
];

const VALID_ROLES_SET = new Set<string>(['admin', 'member', 'sales', 'support', 'service', 'ops']);
const VALID_PERMISSIONS_SET = new Set<string>(ALL_PERMISSION_KEYS);

const ROLE_DEFAULT_PERMISSIONS: Record<Exclude<AuthorizedMemberRole, 'ops'>, PermissionKey[]> = {
  admin: [...ALL_PERMISSION_KEYS],
  member: [
    'module.companies',
    'module.sales',
    'module.hikvision',
    'module.inspections',
    'module.support',
    'module.invoices',
    'module.fleet',
    'module.packages',
    'data.financials',
    'data.margins',
    'ops.delete_records',
    'ops.manage_catalog',
    'ops.manage_support_clients',
  ],
  sales: [
    'module.companies',
    'module.sales',
    'data.margins',
    'ops.delete_records',
    'ops.manage_catalog',
  ],
  support: [
    'module.support',
    'ops.delete_records',
    'ops.manage_support_clients',
  ],
  service: [
    'module.companies',
    'module.inspections',
    'ops.delete_records',
  ],
};

export function normalizeMemberRole(raw: unknown): AuthorizedMemberRole {
  if (raw === 'ops') return 'service';
  return typeof raw === 'string' && VALID_ROLES_SET.has(raw)
    ? (raw as AuthorizedMemberRole)
    : 'member';
}

export function normalizeMemberRoles(input: {
  role?: unknown;
  roles?: unknown;
}): Exclude<AuthorizedMemberRole, 'ops'>[] {
  const result: Exclude<AuthorizedMemberRole, 'ops'>[] = [];
  const seen = new Set<string>();

  if (Array.isArray(input.roles)) {
    for (const r of input.roles) {
      const normalized = normalizeMemberRole(r) as Exclude<AuthorizedMemberRole, 'ops'>;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
  }

  if (result.length === 0) {
    const fallback = normalizeMemberRole(input.role) as Exclude<AuthorizedMemberRole, 'ops'>;
    result.push(fallback);
  }

  return result;
}

export function getPrimaryRoleFromRoles(
  roles: readonly AuthorizedMemberRole[]
): Exclude<AuthorizedMemberRole, 'ops'> {
  const normalized = normalizeMemberRoles({ roles });
  if (normalized.includes('admin')) return 'admin';
  if (normalized.includes('member')) return 'member';
  return normalized[0] || 'member';
}

export function sanitizePermissionKeys(raw: unknown): PermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const out: PermissionKey[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_PERMISSIONS_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as PermissionKey);
    }
  }
  return out;
}

export function getRoleDefaultPermissionSet(
  roles: readonly AuthorizedMemberRole[]
): Set<PermissionKey> {
  const out = new Set<PermissionKey>();
  for (const r of normalizeMemberRoles({ roles })) {
    for (const perm of ROLE_DEFAULT_PERMISSIONS[r] || []) {
      out.add(perm);
    }
  }
  return out;
}

/**
 * Resolves effective permissions strictly in the mandatory 5-step order:
 * 1. No access to parent module => no access to sub-features.
 * 2. Union permissions across all assigned roles.
 * 3. Apply individual allow overrides (grants).
 * 4. Apply individual deny overrides (denies — strictly wins over roles & grants).
 * 5. Evaluate module, financial, and operation flags independently.
 */
export function getEffectivePermissions(input: {
  role?: AuthorizedMemberRole;
  roles?: readonly AuthorizedMemberRole[];
  grants?: readonly PermissionKey[];
  denies?: readonly PermissionKey[];
  isBootstrappedAdmin?: boolean;
}): EffectivePermissions {
  const resolvedRoles = input.isBootstrappedAdmin
    ? (['admin'] as Exclude<AuthorizedMemberRole, 'ops'>[])
    : normalizeMemberRoles({ role: input.role, roles: input.roles });

  const isEffectiveAdmin = Boolean(input.isBootstrappedAdmin) || resolvedRoles.includes('admin');
  const grants = isEffectiveAdmin ? [] : sanitizePermissionKeys(input.grants);
  const denies = isEffectiveAdmin ? [] : sanitizePermissionKeys(input.denies);

  const roleUnion = getRoleDefaultPermissionSet(resolvedRoles);
  const grantSet = new Set<PermissionKey>(grants);
  const denySet = new Set<PermissionKey>(denies);

  // Step 2 + 3 + 4 (before module gate)
  const rawActive = new Set<PermissionKey>();
  if (isEffectiveAdmin) {
    for (const k of ALL_PERMISSION_KEYS) rawActive.add(k);
  } else {
    for (const k of ALL_PERMISSION_KEYS) {
      if (denySet.has(k)) continue;
      if (roleUnion.has(k) || grantSet.has(k)) {
        rawActive.add(k);
      }
    }
  }

  // Step 1: Module gates (no module access => no sub-features inside that module)
  const canAccessCompanies = rawActive.has('module.companies');
  const canAccessSales = rawActive.has('module.sales');
  const canAccessHikvision = rawActive.has('module.hikvision');
  const canAccessInspections = rawActive.has('module.inspections');
  const canAccessSupport = rawActive.has('module.support');
  const canAccessInvoices = rawActive.has('module.invoices');
  const canAccessFleet = rawActive.has('module.fleet');
  const canAccessPackages = rawActive.has('module.packages');

  const hasAnyFinancialModule =
    canAccessCompanies ||
    canAccessInvoices ||
    canAccessInspections ||
    canAccessFleet ||
    canAccessSales ||
    canAccessHikvision;

  // Step 5: Data, financial, and operation permissions evaluated independently under module gates
  const grantedPermissions = new Set<PermissionKey>();
  const moduleChecks: Record<ModulePermissionKey, boolean> = {
    'module.companies': canAccessCompanies,
    'module.sales': canAccessSales,
    'module.hikvision': canAccessHikvision,
    'module.inspections': canAccessInspections,
    'module.support': canAccessSupport,
    'module.invoices': canAccessInvoices,
    'module.fleet': canAccessFleet,
    'module.packages': canAccessPackages,
  };

  for (const def of PERMISSION_DEFINITIONS) {
    if (!rawActive.has(def.key)) continue;
    if (def.requiresModule && !moduleChecks[def.requiresModule]) continue;
    if (def.requiresAnyFinancialModule && !hasAnyFinancialModule) continue;
    grantedPermissions.add(def.key);
  }

  const getPermissionSource = (key: PermissionKey): PermissionResolutionSource => {
    if (isEffectiveAdmin) return 'admin';
    const def = PERMISSION_DEFINITIONS.find((d) => d.key === key);
    if (denySet.has(key)) return 'denied_override';
    if (def?.requiresModule && !moduleChecks[def.requiresModule]) return 'module_blocked';
    if (def?.requiresAnyFinancialModule && !hasAnyFinancialModule) return 'module_blocked';
    if (grantSet.has(key) && !roleUnion.has(key)) return 'grant';
    if (roleUnion.has(key)) return 'role';
    if (grantSet.has(key)) return 'grant';
    return 'none';
  };

  return {
    roles: resolvedRoles,
    grants,
    denies,
    isEffectiveAdmin,
    grantedPermissions,
    canAccessFleet,
    canAccessHikvision,
    canAccessSales,
    canAccessInvoices,
    canAccessInspections,
    canAccessSupport,
    canAccessCompanies,
    canAccessPackages,
    canViewFinancials: grantedPermissions.has('data.financials'),
    canViewMargins: grantedPermissions.has('data.margins'),
    canDeleteRecords: grantedPermissions.has('ops.delete_records'),
    canEditAcceptedOffers: grantedPermissions.has('ops.edit_accepted_offers'),
    canManageCatalog: grantedPermissions.has('ops.manage_catalog'),
    canManageSupportClients: grantedPermissions.has('ops.manage_support_clients'),
    hasPermission: (key: PermissionKey) => grantedPermissions.has(key),
    getPermissionSource,
  };
}

export function getRoleLabel(role: AuthorizedMemberRole): string {
  switch (role) {
    case 'admin':
      return 'Management (Administrator)';
    case 'member':
      return 'Management (Pełny dostęp)';
    case 'sales':
      return 'Handel (Oferty)';
    case 'support':
      return 'Projektanci / Support';
    case 'service':
    case 'ops':
      return 'Serwisanci';
    default:
      return 'Management';
  }
}

export function getRoleShortTag(role: AuthorizedMemberRole): string {
  switch (role) {
    case 'admin':
    case 'member':
      return 'Management';
    case 'sales':
      return 'Handel';
    case 'support':
      return 'Projektanci / Support';
    case 'service':
    case 'ops':
      return 'Serwisanci';
    default:
      return 'Management';
  }
}

export function formatRolesSummaryTag(roles: readonly AuthorizedMemberRole[]): string {
  const normalized = normalizeMemberRoles({ roles });
  if (normalized.includes('admin')) return 'Management (Admin)';
  if (normalized.includes('member')) return 'Management';
  return normalized.map((r) => getRoleShortTag(r)).join(' + ');
}

export function getRoleModulePermissions(role: AuthorizedMemberRole): RoleModulePermissions {
  const effective = getEffectivePermissions({ role });
  return {
    canAccessFleet: effective.canAccessFleet,
    canAccessHikvision: effective.canAccessHikvision,
    canAccessSales: effective.canAccessSales,
    canAccessInvoices: effective.canAccessInvoices,
    canAccessInspections: effective.canAccessInspections,
    canAccessSupport: effective.canAccessSupport,
    canAccessCompanies: effective.canAccessCompanies,
    canAccessPackages: effective.canAccessPackages,
    canViewMargins: effective.canViewMargins,
    canViewFinancials: effective.canViewFinancials,
  };
}
