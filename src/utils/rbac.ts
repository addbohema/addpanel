import type {
  AdminPermissionKey,
  AnyPermissionKey,
  AuthorizedMember,
  AuthorizedMemberRole,
  BuiltInRoleId,
  DynamicRoleDefinition,
  FinancialPermissionKey,
  LegacyPermissionKey,
  ModuleAccessLevel,
  ModuleAction,
  ModuleKey,
  ModulePermissionKey,
  OperationPermissionKey,
  PermissionKey,
  RbacAdminRegistry,
  RbacRoleMatrix,
} from '../types/admin.ts';

export const MAX_ROLES_PER_USER = 5;
export const MAX_ACTIVE_ROLES = 40;

export const MODULE_KEYS: readonly ModuleKey[] = [
  'companies',
  'sales',
  'hikvision',
  'inspections',
  'support',
  'invoices',
  'fleet',
  'packages',
  'contracts',
  'unbilledServices',
] as const;

export const MODULE_ACTIONS: readonly ModuleAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'export',
] as const;

export const FINANCIAL_PERMISSION_KEYS: readonly FinancialPermissionKey[] = [
  'finance.offers_pricing',
  'finance.offers_margins',
  'finance.contracts_services',
  'finance.fleet_costs',
  'finance.company_kpis',
] as const;

export const OPERATION_PERMISSION_KEYS: readonly OperationPermissionKey[] = [
  'ops.edit_accepted_offers',
  'ops.manage_catalog',
  'ops.manage_support_clients',
  'ops.manage_public_tracking',
  'ops.edit_company_sites',
] as const;

export const ADMIN_PERMISSION_KEYS: readonly AdminPermissionKey[] = [
  'admin.manage_team',
  'admin.manage_roles',
  'admin.manage_scheduler',
  'admin.view_audit',
] as const;

export const MODULE_PERMISSION_KEYS: readonly ModulePermissionKey[] = MODULE_KEYS.flatMap((mod) =>
  MODULE_ACTIONS.map((action) => `${mod}.${action}` as ModulePermissionKey)
);

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  ...MODULE_PERMISSION_KEYS,
  ...FINANCIAL_PERMISSION_KEYS,
  ...OPERATION_PERMISSION_KEYS,
  ...ADMIN_PERMISSION_KEYS,
];

export const LEGACY_PERMISSION_KEYS: readonly LegacyPermissionKey[] = [
  'module.companies',
  'module.sales',
  'module.hikvision',
  'module.inspections',
  'module.support',
  'module.invoices',
  'module.fleet',
  'module.packages',
  'module.contracts',
  'module.unbilledServices',
  'data.financials',
  'data.margins',
  'ops.delete_records',
];

const VALID_PERMISSION_SET = new Set<string>(ALL_PERMISSION_KEYS);
const VALID_ANY_PERMISSION_SET = new Set<string>([
  ...ALL_PERMISSION_KEYS,
  ...LEGACY_PERMISSION_KEYS,
]);

export type PermissionCategoryId =
  | 'modules'
  | 'offers_finance'
  | 'margins'
  | 'contracts_finance'
  | 'fleet_finance'
  | 'kpis'
  | 'operations'
  | 'administration';

export interface PermissionDefinition {
  key: PermissionKey;
  category: PermissionCategoryId;
  moduleKey?: ModuleKey;
  action?: ModuleAction;
  label: string;
  description: string;
  requiresModule?: ModuleKey;
  requiresAnyFinancialModule?: boolean;
}

export interface ModuleCatalogMeta {
  key: ModuleKey;
  label: string;
  shortLabel: string;
  description: string;
  specialOps: OperationPermissionKey[];
}

export const MODULE_CATALOG: readonly ModuleCatalogMeta[] = [
  {
    key: 'companies',
    label: 'Firmy i Obiekty (B2B)',
    shortLabel: 'Firmy B2B',
    description: 'Kartoteka kontrahentów B2B, NIP, adresy oraz obiekty techniczne.',
    specialOps: ['ops.edit_company_sites'],
  },
  {
    key: 'sales',
    label: 'Oferty handlowe i Katalog',
    shortLabel: 'Oferty',
    description: 'Generator ofert PDF, rewizje, statusy ofert i katalog urządzeń.',
    specialOps: ['ops.manage_catalog', 'ops.edit_accepted_offers'],
  },
  {
    key: 'hikvision',
    label: 'Zamówienia Hikvision (ZD → SAP)',
    shortLabel: 'Hikvision',
    description: 'Rejestr zamówień Subiekt ZD ↔ Portal Hikvision ↔ SAP.',
    specialOps: ['ops.manage_public_tracking'],
  },
  {
    key: 'inspections',
    label: 'Przeglądy serwisowe',
    shortLabel: 'Przeglądy',
    description: 'Harmonogram przeglądów okresowych, protokoły i przypisanie techników.',
    specialOps: [],
  },
  {
    key: 'support',
    label: 'Wsparcie techniczne (Support)',
    shortLabel: 'Support',
    description: 'Ewidencja roboczogodzin, kalendarz calli, import e-mail i słownik klientów.',
    specialOps: ['ops.manage_support_clients'],
  },
  {
    key: 'invoices',
    label: 'Dokumenty okresowe',
    shortLabel: 'Faktury',
    description: 'Harmonogram fakturowania umów ryczałtowych i przypomnienia o wystawieniu.',
    specialOps: [],
  },
  {
    key: 'fleet',
    label: 'Flota samochodowa',
    shortLabel: 'Flota',
    description: 'Rejestr pojazdów, przebiegi, przeglądy, wymiany oleju i polisy OC/AC.',
    specialOps: [],
  },
  {
    key: 'packages',
    label: 'Paczki zagraniczne',
    shortLabel: 'Paczki',
    description: 'Ewidencja wag brutto, netto towaru i opakowań przesyłek zagranicznych.',
    specialOps: [],
  },
  {
    key: 'contracts',
    label: 'Umowy serwisowe i Gwarancje',
    shortLabel: 'Umowy i Gwarancje',
    description: 'Rejestr umów serwisowych SLA, gwarancji wykonawczych ADD i producenta.',
    specialOps: [],
  },
  {
    key: 'unbilledServices',
    label: 'Kontrola niezafakturowanych usług',
    shortLabel: 'Niezafakturowane',
    description: 'Rejestr ZK niezafakturowanych usług, kontrola terminów, potwierdzenia realizacji i fakturowania.',
    specialOps: [],
  },
];

export const ACTION_LABELS_PL: Record<ModuleAction, string> = {
  view: 'Odczyt',
  create: 'Tworzenie',
  edit: 'Edycja',
  delete: 'Usuwanie',
  export: 'Eksport CSV/JSON',
};

export const PERMISSION_CATEGORY_META: ReadonlyArray<{
  id: PermissionCategoryId;
  label: string;
  description: string;
}> = [
  {
    id: 'modules',
    label: 'Dostęp do modułów i operacje na rekordach',
    description: 'Niezależny poziom dostępu (Brak / Odczyt / Edycja) oraz szczegółowe akcje per moduł.',
  },
  {
    id: 'offers_finance',
    label: 'Finanse ofertowe',
    description: 'Ceny sprzedaży netto, sekcje C–G, sumy ofert oraz eksport kwot ofertowych.',
  },
  {
    id: 'margins',
    label: 'Marże i ceny zakupu',
    description: 'Poufne ceny zakupu netto, marża handlowa i kalkulacja zysku w ofertach.',
  },
  {
    id: 'contracts_finance',
    label: 'Finanse kontraktów i usług',
    description: 'Kwoty ryczałtów w Dokumentach okresowych oraz ceny płatnych przeglądów serwisowych.',
  },
  {
    id: 'fleet_finance',
    label: 'Finanse floty',
    description: 'Koszty składek OC/AC, koszty przeglądów oraz wydatki w dziennikach serwisowych floty.',
  },
  {
    id: 'kpis',
    label: 'Globalne KPI zarządcze',
    description: 'Zbiorcze wskaźniki MRR/ARR, łączne przychody firmy na Pulpicie i raporty miesięczne.',
  },
  {
    id: 'operations',
    label: 'Operacje wrażliwe',
    description: 'Operacje specjalne w obrębie dozwolonych modułów (katalog, obiekty, linki, zaakceptowane oferty).',
  },
  {
    id: 'administration',
    label: 'Administracja systemem',
    description: 'Zarządzanie rolami, zespołem, harmonogramem oraz audytem (nie nadaje dostępu do biznesu).',
  },
];

const MODULE_PERMISSION_DEFINITIONS: PermissionDefinition[] = MODULE_CATALOG.flatMap((mod) =>
  MODULE_ACTIONS.map((action) => ({
    key: `${mod.key}.${action}` as ModulePermissionKey,
    category: 'modules' as const,
    moduleKey: mod.key,
    action,
    label: `${mod.shortLabel}: ${ACTION_LABELS_PL[action]}`,
    description: `${ACTION_LABELS_PL[action]} w module ${mod.label}.`,
    ...(action !== 'view' ? { requiresModule: mod.key } : {}),
  }))
);

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  ...MODULE_PERMISSION_DEFINITIONS,
  {
    key: 'finance.offers_pricing',
    category: 'offers_finance',
    label: 'Ceny sprzedaży i wyceny ofert (A–G)',
    description: 'Widoczność cen jednostkowych sprzedaży, kosztów C–G oraz sum netto w ofertach.',
    requiresModule: 'sales',
  },
  {
    key: 'finance.offers_margins',
    category: 'margins',
    label: 'Ceny zakupu i marże handlowe',
    description: 'Widoczność cen zakupu netto, kwoty zysku i procentu marży na pozycjach ofert.',
    requiresModule: 'sales',
  },
  {
    key: 'finance.contracts_services',
    category: 'contracts_finance',
    label: 'Kwoty umów SLA, faktur okresowych i przeglądów płatnych',
    description:
      'Widoczność abonamentów i stawek umów serwisowych SLA, kwot netto faktur okresowych oraz cen przeglądów serwisowych.',
    requiresAnyFinancialModule: true,
  },
  {
    key: 'finance.fleet_costs',
    category: 'fleet_finance',
    label: 'Koszty polis i serwisu floty',
    description: 'Widoczność kosztów polis OC/AC oraz kosztów napraw i przeglądów pojazdów.',
    requiresModule: 'fleet',
  },
  {
    key: 'finance.company_kpis',
    category: 'kpis',
    label: 'Globalne wskaźniki finansowe i MRR/ARR',
    description: 'Widoczność zagregowanych przychodów, MRR/ARR oraz podsumowań finansowych na Pulpicie.',
    requiresAnyFinancialModule: true,
  },
  {
    key: 'ops.edit_accepted_offers',
    category: 'operations',
    label: 'Edycja zaakceptowanych ofert',
    description: 'Pozwala modyfikować oferty o statusie Zaakceptowana (wymaga dostępu do Ofert).',
    requiresModule: 'sales',
  },
  {
    key: 'ops.manage_catalog',
    category: 'operations',
    label: 'Edycja katalogu i cen bazowych',
    description: 'Dodawanie, edycja i usuwanie urządzeń w katalogu ofertowym (wymaga Ofert).',
    requiresModule: 'sales',
  },
  {
    key: 'ops.manage_support_clients',
    category: 'operations',
    label: 'Edycja słownika klientów supportu',
    description: 'Dodawanie, ukrywanie i usuwanie klientów w module Support (wymaga Supportu).',
    requiresModule: 'support',
  },
  {
    key: 'ops.manage_public_tracking',
    category: 'operations',
    label: 'Publiczne linki śledzenia Hikvision',
    description: 'Generowanie i unieważnianie publicznych linków śledzenia (wymaga Hikvision).',
    requiresModule: 'hikvision',
  },
  {
    key: 'ops.edit_company_sites',
    category: 'operations',
    label: 'Edycja obiektów technicznych firm',
    description: 'Dodawanie i modyfikacja obiektów serwisowych B2B (wymaga Firmy i Obiekty).',
    requiresModule: 'companies',
  },
  {
    key: 'admin.manage_team',
    category: 'administration',
    label: 'Zarządzanie pracownikami i wyjątkami',
    description: 'Dodawanie pracowników, przypisywanie ról oraz indywidualnych zezwoleń i zakazów.',
  },
  {
    key: 'admin.manage_roles',
    category: 'administration',
    label: 'Zarządzanie rolami i macierzą RBAC',
    description: 'Tworzenie, edycja, duplikowanie, archiwizowanie ról i obsługa kopii zapasowych RBAC.',
  },
  {
    key: 'admin.manage_scheduler',
    category: 'administration',
    label: 'Harmonogram raportów e-mail w tle',
    description: 'Konfiguracja i ręczne uruchamianie cyklicznych raportów e-mail po stronie serwera.',
  },
  {
    key: 'admin.view_audit',
    category: 'administration',
    label: 'Dziennik audytu i historia zmian',
    description: 'Podgląd rejestru zdarzeń systemowych oraz historii zmian uprawnień RBAC.',
  },
];

const PERM_DEF_MAP = new Map<PermissionKey, PermissionDefinition>(
  PERMISSION_DEFINITIONS.map((d) => [d.key, d])
);

function fullModulePerms(mod: ModuleKey): ModulePermissionKey[] {
  return MODULE_ACTIONS.map((a) => `${mod}.${a}` as ModulePermissionKey);
}

export const BUILT_IN_ROLE_TEMPLATES: Record<
  BuiltInRoleId,
  {
    id: BuiltInRoleId;
    name: string;
    shortLabel: string;
    description: string;
    isSystemAdmin: boolean;
    permissions: PermissionKey[];
  }
> = {
  admin: {
    id: 'admin',
    name: 'Management (Administrator)',
    shortLabel: 'Admin',
    description: 'Pełny dostęp operacyjny, finansowy oraz administracja zespołem, rolami i audytem.',
    isSystemAdmin: true,
    permissions: [...ALL_PERMISSION_KEYS],
  },
  member: {
    id: 'member',
    name: 'Management (Pełny dostęp)',
    shortLabel: 'Management',
    description: 'Wszystkie moduły operacyjne i dane finansowe (bez administracji rolami i zespołem).',
    isSystemAdmin: false,
    permissions: [
      ...MODULE_PERMISSION_KEYS.filter((k) => !k.startsWith('unbilledServices.')),
      ...FINANCIAL_PERMISSION_KEYS,
      'ops.manage_catalog',
      'ops.manage_support_clients',
      'ops.manage_public_tracking',
      'ops.edit_company_sites',
    ],
  },
  sales: {
    id: 'sales',
    name: 'Handel (Oferty)',
    shortLabel: 'Handel',
    description: 'Oferty handlowe, katalog urządzeń, finanse ofertowe, marże i kartoteka B2B.',
    isSystemAdmin: false,
    permissions: [
      ...fullModulePerms('companies'),
      ...fullModulePerms('sales'),
      'finance.offers_pricing',
      'finance.offers_margins',
      'ops.manage_catalog',
      'ops.edit_company_sites',
    ],
  },
  support: {
    id: 'support',
    name: 'Projektanci / Support',
    shortLabel: 'Support',
    description: 'Wsparcie techniczne, kalendarz calli i słownik klientów supportu.',
    isSystemAdmin: false,
    permissions: [...fullModulePerms('support'), 'ops.manage_support_clients'],
  },
  service: {
    id: 'service',
    name: 'Serwisanci',
    shortLabel: 'Serwis',
    description: 'Przeglądy serwisowe i kartoteka obiektów B2B (bez kwot i marż).',
    isSystemAdmin: false,
    permissions: [
      ...fullModulePerms('companies'),
      ...fullModulePerms('inspections'),
      ...fullModulePerms('contracts'),
      'ops.edit_company_sites',
    ],
  },
};

export const SELECTABLE_ROLES: Array<{
  role: BuiltInRoleId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    role: 'sales',
    label: BUILT_IN_ROLE_TEMPLATES.sales.name,
    shortLabel: BUILT_IN_ROLE_TEMPLATES.sales.shortLabel,
    description: BUILT_IN_ROLE_TEMPLATES.sales.description,
  },
  {
    role: 'support',
    label: BUILT_IN_ROLE_TEMPLATES.support.name,
    shortLabel: BUILT_IN_ROLE_TEMPLATES.support.shortLabel,
    description: BUILT_IN_ROLE_TEMPLATES.support.description,
  },
  {
    role: 'service',
    label: BUILT_IN_ROLE_TEMPLATES.service.name,
    shortLabel: BUILT_IN_ROLE_TEMPLATES.service.shortLabel,
    description: BUILT_IN_ROLE_TEMPLATES.service.description,
  },
  {
    role: 'member',
    label: BUILT_IN_ROLE_TEMPLATES.member.name,
    shortLabel: BUILT_IN_ROLE_TEMPLATES.member.shortLabel,
    description: BUILT_IN_ROLE_TEMPLATES.member.description,
  },
  {
    role: 'admin',
    label: BUILT_IN_ROLE_TEMPLATES.admin.name,
    shortLabel: BUILT_IN_ROLE_TEMPLATES.admin.shortLabel,
    description: BUILT_IN_ROLE_TEMPLATES.admin.description,
  },
];

export function buildInitialDynamicRoleDefinitions(actorUid = 'system'): DynamicRoleDefinition[] {
  return (Object.keys(BUILT_IN_ROLE_TEMPLATES) as BuiltInRoleId[]).map((id) => {
    const tpl = BUILT_IN_ROLE_TEMPLATES[id];
    return {
      id: tpl.id,
      name: tpl.name,
      description: tpl.description,
      permissions: [...tpl.permissions],
      isSystemAdmin: tpl.isSystemAdmin,
      isSystemTemplate: true,
      archived: false,
      version: 1,
      createdBy: actorUid,
      updatedBy: actorUid,
    };
  });
}

export function slugifyRoleId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return base || `role_${Date.now().toString(36)}`;
}

export function normalizeMemberRole(raw: unknown): AuthorizedMemberRole {
  if (raw === 'ops') return 'service';
  if (typeof raw === 'string') {
    const cleaned = raw.trim();
    if (/^[a-zA-Z0-9_-]{1,64}$/.test(cleaned)) {
      return cleaned;
    }
  }
  return 'member';
}

export function normalizeMemberRoles(input: {
  role?: unknown;
  roles?: unknown;
  maxRoles?: number;
}): AuthorizedMemberRole[] {
  const limit = input.maxRoles ?? MAX_ROLES_PER_USER;
  const result: AuthorizedMemberRole[] = [];
  const seen = new Set<string>();

  if (Array.isArray(input.roles)) {
    for (const r of input.roles) {
      if (typeof r !== 'string' || !r.trim()) continue;
      const normalized = normalizeMemberRole(r);
      if (!seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
        if (result.length >= limit) break;
      }
    }
  }

  if (result.length === 0) {
    const fallback = normalizeMemberRole(input.role);
    result.push(fallback);
  }

  return result;
}

export function getPrimaryRoleFromRoles(roles: readonly AuthorizedMemberRole[]): AuthorizedMemberRole {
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
    if (typeof item === 'string' && VALID_PERMISSION_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as PermissionKey);
    }
  }
  return out;
}

export function sanitizeAnyPermissionKeys(raw: unknown): AnyPermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const out: AnyPermissionKey[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_ANY_PERMISSION_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as AnyPermissionKey);
    }
  }
  return out;
}

/**
 * Expands legacy V2 permission keys (`module.*`, `data.financials`, `data.margins`, `ops.delete_records`)
 * into canonical Etap 3 granular keys. Used for:
 * - Pre-init fallback compatibility (preserving exact current effective permissions)
 * - Migrating/normalizing `grants` and `denies` arrays cleanly
 */
export function expandAnyPermissionsToGranular(
  keys: readonly AnyPermissionKey[],
  contextAllowedModules?: ReadonlySet<ModuleKey>
): Set<PermissionKey> {
  const out = new Set<PermissionKey>();

  const legacyModuleMap: Record<string, ModuleKey> = {
    'module.companies': 'companies',
    'module.sales': 'sales',
    'module.hikvision': 'hikvision',
    'module.inspections': 'inspections',
    'module.support': 'support',
    'module.invoices': 'invoices',
    'module.fleet': 'fleet',
    'module.packages': 'packages',
    'module.contracts': 'contracts',
    'module.unbilledServices': 'unbilledServices',
  };

  for (const k of keys) {
    if (VALID_PERMISSION_SET.has(k)) {
      out.add(k as PermissionKey);
      continue;
    }

    const mod = legacyModuleMap[k];
    if (mod) {
      for (const action of MODULE_ACTIONS) {
        out.add(`${mod}.${action}` as ModulePermissionKey);
      }
      if (mod === 'companies') out.add('ops.edit_company_sites');
      if (mod === 'hikvision') out.add('ops.manage_public_tracking');
      continue;
    }

    if (k === 'data.financials') {
      out.add('finance.offers_pricing');
      out.add('finance.contracts_services');
      out.add('finance.fleet_costs');
      out.add('finance.company_kpis');
      continue;
    }

    if (k === 'data.margins') {
      out.add('finance.offers_margins');
      continue;
    }

    if (k === 'ops.delete_records') {
      const targetMods = contextAllowedModules
        ? Array.from(contextAllowedModules)
        : [...MODULE_KEYS];
      for (const m of targetMods) {
        out.add(`${m}.delete` as ModulePermissionKey);
      }
    }
  }

  return out;
}

export function buildRoleMatrixFromRoles(
  roles: readonly DynamicRoleDefinition[],
  previousRevision = 0,
  updatedBy = 'system'
): RbacRoleMatrix {
  const activeRoles = roles.filter((r) => !r.archived).slice(0, MAX_ACTIVE_ROLES);
  const activeRoleIds = activeRoles.map((r) => r.id);
  const systemAdminRoleIds = activeRoles.filter((r) => r.isSystemAdmin).map((r) => r.id);
  const roleNames: Record<string, string> = {};
  const permRoles: Record<string, string[]> = {};

  for (const perm of ALL_PERMISSION_KEYS) {
    permRoles[perm] = [];
  }

  for (const role of activeRoles) {
    roleNames[role.id] = role.name;
    const rolePerms = new Set(sanitizePermissionKeys(role.permissions));
    for (const perm of rolePerms) {
      if (!permRoles[perm].includes(role.id)) {
        permRoles[perm].push(role.id);
      }
    }
  }

  return {
    initialized: true,
    revision: Math.max(1, previousRevision + 1),
    maxRolesPerUser: MAX_ROLES_PER_USER,
    activeRoleIds,
    systemAdminRoleIds,
    roleNames,
    permRoles,
    updatedBy,
  };
}

export function isMemberActiveAdmin(
  member: Pick<AuthorizedMember, 'role' | 'roles' | 'denies' | 'grants' | 'status'>,
  roleMatrix?: RbacRoleMatrix | null
): boolean {
  if (member.status !== 'active') return false;
  const eff = getEffectivePermissions({
    role: member.role,
    roles: member.roles,
    grants: member.grants,
    denies: member.denies,
    roleMatrix,
  });
  return (
    eff.hasPermission('admin.manage_roles') ||
    eff.hasPermission('admin.manage_team')
  );
}

export function buildAdminRegistryFromMembers(
  members: readonly AuthorizedMember[],
  roleMatrix?: RbacRoleMatrix | null,
  previousRevision = 0,
  updatedBy = 'system'
): RbacAdminRegistry {
  const activeAdminIds = members
    .filter((m) => isMemberActiveAdmin(m, roleMatrix))
    .map((m) => m.id)
    .sort();

  return {
    activeAdminIds,
    minActiveAdmins: 1,
    revision: Math.max(1, previousRevision + 1),
    updatedBy,
  };
}

export function getRoleDefaultPermissionSet(
  roles: readonly AuthorizedMemberRole[],
  roleMatrix?: RbacRoleMatrix | null
): Set<PermissionKey> {
  const out = new Set<PermissionKey>();
  const normalized = normalizeMemberRoles({ roles });

  // CRITICAL FAIL-CLOSED INVARIANT:
  // Once dynamic RBAC (`roleMatrix.initialized === true`) is active,
  // NEVER fall back to hardcoded BUILT_IN_ROLE_TEMPLATES.
  if (roleMatrix?.initialized) {
    const activeSet = new Set(roleMatrix.activeRoleIds || []);
    for (const perm of ALL_PERMISSION_KEYS) {
      const holders = roleMatrix.permRoles?.[perm];
      if (!Array.isArray(holders)) continue;
      if (normalized.some((r) => activeSet.has(r) && holders.includes(r))) {
        out.add(perm);
      }
    }
    return out;
  }

  // Pre-init legacy mode: use built-in role templates preserving exact legacy defaults
  for (const r of normalized) {
    if (r in BUILT_IN_ROLE_TEMPLATES) {
      for (const perm of BUILT_IN_ROLE_TEMPLATES[r as BuiltInRoleId].permissions) {
        out.add(perm);
      }
    }
  }
  return out;
}

export interface ModuleCapabilities {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  export: boolean;
  level: ModuleAccessLevel;
}

export interface RoleModulePermissions {
  canAccessFleet: boolean;
  canAccessHikvision: boolean;
  canAccessSales: boolean;
  canAccessInvoices: boolean;
  canAccessInspections: boolean;
  canAccessSupport: boolean;
  canAccessCompanies: boolean;
  canAccessPackages: boolean;
  canAccessContracts: boolean;
  canAccessUnbilledServices: boolean;
  canViewMargins: boolean;
  canViewFinancials: boolean;
}

export type PermissionResolutionSource =
  | 'bootstrapped_admin'
  | 'role'
  | 'grant'
  | 'denied_override'
  | 'module_blocked'
  | 'none';

export interface EffectivePermissions extends RoleModulePermissions {
  roles: AuthorizedMemberRole[];
  grants: AnyPermissionKey[];
  denies: AnyPermissionKey[];
  isBootstrappedAdmin: boolean;
  /** True when user holds admin capabilities (manage team or manage roles). Does NOT grant business/finance modules by itself. */
  isEffectiveAdmin: boolean;
  grantedPermissions: Set<PermissionKey>;
  modules: Record<ModuleKey, ModuleCapabilities>;
  // Granular financial capabilities
  canViewOffersPricing: boolean;
  canViewOffersMargins: boolean;
  canViewContractsFinance: boolean;
  canViewFleetCosts: boolean;
  canViewCompanyKpis: boolean;
  // Granular operation capabilities
  canDeleteRecords: boolean;
  canEditAcceptedOffers: boolean;
  canManageCatalog: boolean;
  canManageSupportClients: boolean;
  canManagePublicTracking: boolean;
  canEditCompanySites: boolean;
  // Admin capabilities
  canManageTeam: boolean;
  canManageRoles: boolean;
  canManageScheduler: boolean;
  canViewAudit: boolean;
  hasPermission: (key: PermissionKey) => boolean;
  canModule: (mod: ModuleKey, action: ModuleAction) => boolean;
  getPermissionSource: (key: PermissionKey) => PermissionResolutionSource;
}

/**
 * Resolves effective permissions strictly in the mandatory 5-step order:
 * 1. No access to parent module (`.view`) => no access to sub-features/actions inside that module.
 * 2. Union permissions across all assigned roles (fail-closed once dynamic RBAC is initialized).
 * 3. Apply individual allow overrides (`grants`).
 * 4. Apply individual deny overrides (`denies` — strictly wins over roles & grants).
 * 5. Evaluate module, financial, operation, and admin flags independently.
 *    Admin permissions (`admin.*`) NEVER implicitly grant business or financial modules!
 */
export function getEffectivePermissions(input: {
  role?: AuthorizedMemberRole;
  roles?: readonly AuthorizedMemberRole[];
  grants?: readonly AnyPermissionKey[];
  denies?: readonly AnyPermissionKey[];
  isBootstrappedAdmin?: boolean;
  roleMatrix?: RbacRoleMatrix | null;
}): EffectivePermissions {
  const isBootstrappedAdmin = Boolean(input.isBootstrappedAdmin);
  const resolvedRoles = isBootstrappedAdmin
    ? ['admin']
    : normalizeMemberRoles({ role: input.role, roles: input.roles });

  const rawGrants = isBootstrappedAdmin ? [] : sanitizeAnyPermissionKeys(input.grants);
  const rawDenies = isBootstrappedAdmin ? [] : sanitizeAnyPermissionKeys(input.denies);

  const roleUnion = getRoleDefaultPermissionSet(resolvedRoles, input.roleMatrix);

  // Detect modules enabled via roles or explicit module grants (to resolve legacy `ops.delete_records` cleanly)
  const preDeleteAllowedModules = new Set<ModuleKey>();
  for (const mod of MODULE_KEYS) {
    const viewKey = `${mod}.view` as ModulePermissionKey;
    const legacyModKey = `module.${mod}` as LegacyPermissionKey;
    if (
      roleUnion.has(viewKey) ||
      rawGrants.includes(viewKey) ||
      rawGrants.includes(legacyModKey)
    ) {
      preDeleteAllowedModules.add(mod);
    }
  }

  const grantSet = expandAnyPermissionsToGranular(rawGrants, preDeleteAllowedModules);
  const denySet = expandAnyPermissionsToGranular(rawDenies);

  // Step 2 + 3 + 4 (Role union + Grants − Denies)
  const rawActive = new Set<PermissionKey>();
  if (isBootstrappedAdmin) {
    for (const k of ALL_PERMISSION_KEYS) rawActive.add(k);
  } else {
    for (const k of ALL_PERMISSION_KEYS) {
      if (denySet.has(k)) continue;
      if (roleUnion.has(k) || grantSet.has(k)) {
        rawActive.add(k);
      }
    }
  }

  // Step 1: Parent module `.view` gate
  const moduleViewActive: Record<ModuleKey, boolean> = {
    companies: rawActive.has('companies.view'),
    sales: rawActive.has('sales.view'),
    hikvision: rawActive.has('hikvision.view'),
    inspections: rawActive.has('inspections.view'),
    support: rawActive.has('support.view'),
    invoices: rawActive.has('invoices.view'),
    fleet: rawActive.has('fleet.view'),
    packages: rawActive.has('packages.view'),
    contracts: rawActive.has('contracts.view'),
    unbilledServices: rawActive.has('unbilledServices.view'),
  };

  const hasAnyFinancialModule =
    moduleViewActive.companies ||
    moduleViewActive.invoices ||
    moduleViewActive.inspections ||
    moduleViewActive.fleet ||
    moduleViewActive.sales ||
    moduleViewActive.hikvision ||
    moduleViewActive.contracts;

  // Step 5: Independent evaluation under module gates
  const grantedPermissions = new Set<PermissionKey>();
  for (const def of PERMISSION_DEFINITIONS) {
    if (!rawActive.has(def.key)) continue;
    if (def.requiresModule && !moduleViewActive[def.requiresModule]) continue;
    if (def.requiresAnyFinancialModule && !hasAnyFinancialModule) continue;
    grantedPermissions.add(def.key);
  }

  const modules = {} as Record<ModuleKey, ModuleCapabilities>;
  for (const mod of MODULE_KEYS) {
    const view = grantedPermissions.has(`${mod}.view` as ModulePermissionKey);
    const create = view && grantedPermissions.has(`${mod}.create` as ModulePermissionKey);
    const edit = view && grantedPermissions.has(`${mod}.edit` as ModulePermissionKey);
    const del = view && grantedPermissions.has(`${mod}.delete` as ModulePermissionKey);
    const exp = view && grantedPermissions.has(`${mod}.export` as ModulePermissionKey);
    const level: ModuleAccessLevel = !view ? 'none' : create || edit ? 'write' : 'read';
    modules[mod] = { view, create, edit, delete: del, export: exp, level };
  }

  const canManageTeam = grantedPermissions.has('admin.manage_team');
  const canManageRoles = grantedPermissions.has('admin.manage_roles');
  const canManageScheduler = grantedPermissions.has('admin.manage_scheduler');
  const canViewAudit = grantedPermissions.has('admin.view_audit');

  const isEffectiveAdmin = isBootstrappedAdmin || canManageTeam || canManageRoles;

  const canViewOffersPricing = grantedPermissions.has('finance.offers_pricing');
  const canViewOffersMargins = grantedPermissions.has('finance.offers_margins');
  const canViewContractsFinance = grantedPermissions.has('finance.contracts_services');
  const canViewFleetCosts = grantedPermissions.has('finance.fleet_costs');
  const canViewCompanyKpis = grantedPermissions.has('finance.company_kpis');

  const canDeleteAnyModule = MODULE_KEYS.some((m) => modules[m].delete);

  const getPermissionSource = (key: PermissionKey): PermissionResolutionSource => {
    if (isBootstrappedAdmin) return 'bootstrapped_admin';
    const def = PERM_DEF_MAP.get(key);
    if (denySet.has(key)) return 'denied_override';
    if (def?.requiresModule && !moduleViewActive[def.requiresModule]) return 'module_blocked';
    if (def?.requiresAnyFinancialModule && !hasAnyFinancialModule) return 'module_blocked';
    if (roleUnion.has(key)) return 'role';
    if (grantSet.has(key)) return 'grant';
    return 'none';
  };

  return {
    roles: resolvedRoles,
    grants: rawGrants,
    denies: rawDenies,
    isBootstrappedAdmin,
    isEffectiveAdmin,
    grantedPermissions,
    modules,
    // Legacy convenience module accessors mapped cleanly to `.view`
    canAccessCompanies: modules.companies.view,
    canAccessSales: modules.sales.view,
    canAccessHikvision: modules.hikvision.view,
    canAccessInspections: modules.inspections.view,
    canAccessSupport: modules.support.view,
    canAccessInvoices: modules.invoices.view,
    canAccessFleet: modules.fleet.view,
    canAccessPackages: modules.packages.view,
    canAccessContracts: modules.contracts.view,
    canAccessUnbilledServices: modules.unbilledServices.view,
    // Financial gates (strictly separated; `canViewFinancials` maps to contracts/KPIs compatibility ONLY where non-specific)
    canViewOffersPricing,
    canViewOffersMargins,
    canViewContractsFinance,
    canViewFleetCosts,
    canViewCompanyKpis,
    canViewFinancials: canViewContractsFinance || canViewCompanyKpis,
    canViewMargins: canViewOffersMargins,
    // Operations
    canDeleteRecords: canDeleteAnyModule,
    canEditAcceptedOffers: grantedPermissions.has('ops.edit_accepted_offers'),
    canManageCatalog: grantedPermissions.has('ops.manage_catalog'),
    canManageSupportClients: grantedPermissions.has('ops.manage_support_clients'),
    canManagePublicTracking: grantedPermissions.has('ops.manage_public_tracking'),
    canEditCompanySites: grantedPermissions.has('ops.edit_company_sites'),
    // Admin (separated)
    canManageTeam,
    canManageRoles,
    canManageScheduler,
    canViewAudit,
    hasPermission: (key: PermissionKey) => grantedPermissions.has(key),
    canModule: (mod: ModuleKey, action: ModuleAction) => modules[mod][action],
    getPermissionSource,
  };
}

export function getModuleAccessLevelFromPermissions(
  perms: ReadonlySet<PermissionKey>,
  mod: ModuleKey
): ModuleAccessLevel {
  const hasView = perms.has(`${mod}.view` as ModulePermissionKey);
  if (!hasView) return 'none';
  const hasWrite =
    perms.has(`${mod}.create` as ModulePermissionKey) ||
    perms.has(`${mod}.edit` as ModulePermissionKey);
  return hasWrite ? 'write' : 'read';
}

export function applyModuleAccessLevelToPermissions(
  current: readonly PermissionKey[],
  mod: ModuleKey,
  level: ModuleAccessLevel
): PermissionKey[] {
  const set = new Set<PermissionKey>(sanitizePermissionKeys(current));
  const modMeta = MODULE_CATALOG.find((m) => m.key === mod);

  if (level === 'none') {
    for (const action of MODULE_ACTIONS) {
      set.delete(`${mod}.${action}` as ModulePermissionKey);
    }
    if (modMeta) {
      for (const op of modMeta.specialOps) {
        set.delete(op);
      }
    }
    return Array.from(set);
  }

  if (level === 'read') {
    set.add(`${mod}.view` as ModulePermissionKey);
    set.delete(`${mod}.create` as ModulePermissionKey);
    set.delete(`${mod}.edit` as ModulePermissionKey);
    set.delete(`${mod}.delete` as ModulePermissionKey);
    set.delete(`${mod}.export` as ModulePermissionKey);
    return Array.from(set);
  }

  // 'write' -> view, create, edit, export (keep existing delete state or don't auto-grant delete unless selected? Wait: preserve existing delete, or enable create+edit+export; let's enable view, create, edit, export so daily staff workflow matches existing behavior and keep delete controllable in advanced!)
  set.add(`${mod}.view` as ModulePermissionKey);
  set.add(`${mod}.create` as ModulePermissionKey);
  set.add(`${mod}.edit` as ModulePermissionKey);
  set.add(`${mod}.export` as ModulePermissionKey);
  return Array.from(set);
}

export function getRoleLabel(
  role: AuthorizedMemberRole,
  roleNames?: Record<string, string>
): string {
  if (roleNames && roleNames[role]) return roleNames[role];
  if (role in BUILT_IN_ROLE_TEMPLATES) {
    return BUILT_IN_ROLE_TEMPLATES[role as BuiltInRoleId].name;
  }
  if (role === 'ops') return BUILT_IN_ROLE_TEMPLATES.service.name;
  return role;
}

export function getRoleShortTag(
  role: AuthorizedMemberRole,
  roleNames?: Record<string, string>
): string {
  if (role in BUILT_IN_ROLE_TEMPLATES) {
    return BUILT_IN_ROLE_TEMPLATES[role as BuiltInRoleId].shortLabel;
  }
  if (role === 'ops') return BUILT_IN_ROLE_TEMPLATES.service.shortLabel;
  if (roleNames && roleNames[role]) return roleNames[role];
  return role;
}

export function formatRolesSummaryTag(
  roles: readonly AuthorizedMemberRole[],
  roleNames?: Record<string, string>
): string {
  const normalized = normalizeMemberRoles({ roles });
  return normalized.map((r) => getRoleShortTag(r, roleNames)).join(' + ');
}

export function getRoleModulePermissions(
  role: AuthorizedMemberRole,
  roleMatrix?: RbacRoleMatrix | null
): RoleModulePermissions {
  const effective = getEffectivePermissions({ role, roleMatrix });
  return {
    canAccessFleet: effective.canAccessFleet,
    canAccessHikvision: effective.canAccessHikvision,
    canAccessSales: effective.canAccessSales,
    canAccessInvoices: effective.canAccessInvoices,
    canAccessInspections: effective.canAccessInspections,
    canAccessSupport: effective.canAccessSupport,
    canAccessCompanies: effective.canAccessCompanies,
    canAccessPackages: effective.canAccessPackages,
    canAccessContracts: effective.canAccessContracts,
    canAccessUnbilledServices: effective.canAccessUnbilledServices,
    canViewMargins: effective.canViewMargins,
    canViewFinancials: effective.canViewFinancials,
  };
}

export interface RbacMemberConsequenceDiff {
  memberId: string;
  email: string;
  displayName: string;
  gained: PermissionKey[];
  lost: PermissionKey[];
  gainedAdmin: boolean;
  lostAdmin: boolean;
}

export function computeRbacConsequences(params: {
  beforeMembers: readonly AuthorizedMember[];
  afterMembers: readonly AuthorizedMember[];
  beforeMatrix?: RbacRoleMatrix | null;
  afterMatrix?: RbacRoleMatrix | null;
}): RbacMemberConsequenceDiff[] {
  const diffs: RbacMemberConsequenceDiff[] = [];
  const afterById = new Map(params.afterMembers.map((m) => [m.id, m]));
  const beforeById = new Map(params.beforeMembers.map((m) => [m.id, m]));
  const allIds = Array.from(new Set([...beforeById.keys(), ...afterById.keys()]));

  for (const id of allIds) {
    const beforeM = beforeById.get(id);
    const afterM = afterById.get(id);
    const email = afterM?.email || beforeM?.email || id;
    const displayName = afterM?.displayName || beforeM?.displayName || email;

    const beforeEff =
      beforeM && beforeM.status === 'active'
        ? getEffectivePermissions({
            role: beforeM.role,
            roles: beforeM.roles,
            grants: beforeM.grants,
            denies: beforeM.denies,
            roleMatrix: params.beforeMatrix,
          })
        : null;

    const afterEff =
      afterM && afterM.status === 'active'
        ? getEffectivePermissions({
            role: afterM.role,
            roles: afterM.roles,
            grants: afterM.grants,
            denies: afterM.denies,
            roleMatrix: params.afterMatrix,
          })
        : null;

    const beforeSet = beforeEff?.grantedPermissions ?? new Set<PermissionKey>();
    const afterSet = afterEff?.grantedPermissions ?? new Set<PermissionKey>();

    const gained = ALL_PERMISSION_KEYS.filter((k) => !beforeSet.has(k) && afterSet.has(k));
    const lost = ALL_PERMISSION_KEYS.filter((k) => beforeSet.has(k) && !afterSet.has(k));
    const wasAdmin = Boolean(beforeEff?.canManageTeam || beforeEff?.canManageRoles);
    const isAdminNow = Boolean(afterEff?.canManageTeam || afterEff?.canManageRoles);

    if (gained.length > 0 || lost.length > 0 || wasAdmin !== isAdminNow) {
      diffs.push({
        memberId: id,
        email,
        displayName,
        gained,
        lost,
        gainedAdmin: !wasAdmin && isAdminNow,
        lostAdmin: wasAdmin && !isAdminNow,
      });
    }
  }

  return diffs;
}

export function getPermissionLabel(key: AnyPermissionKey): string {
  const found = PERM_DEF_MAP.get(key as PermissionKey);
  if (found) return found.label;
  return key;
}
