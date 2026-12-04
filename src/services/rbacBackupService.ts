import type {
  AuthorizedMember,
  DynamicRoleDefinition,
  PermissionKey,
  RbacAdminRegistry,
  RbacBackupSnapshot,
  RbacRoleMatrix,
} from '../types/admin';
import {
  buildAdminRegistryFromMembers,
  buildRoleMatrixFromRoles,
  computeRbacConsequences,
  MAX_ACTIVE_ROLES,
  MAX_ROLES_PER_USER,
  normalizeMemberRoles,
  sanitizeAnyPermissionKeys,
  sanitizePermissionKeys,
  type RbacMemberConsequenceDiff,
} from '../utils/rbac';

function toIsoMaybe(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    const fn = (val as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') {
      return fn().toISOString();
    }
  }
  return null;
}

export function buildRbacBackupSnapshot(params: {
  exportedBy: string;
  roleMatrix: RbacRoleMatrix | null;
  adminRegistry: RbacAdminRegistry | null;
  roles: readonly DynamicRoleDefinition[];
  authorizedMembers: readonly AuthorizedMember[];
}): RbacBackupSnapshot {
  return {
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    exportedBy: params.exportedBy.trim().toLowerCase(),
    roleMatrix: params.roleMatrix
      ? {
          initialized: Boolean(params.roleMatrix.initialized),
          revision: Number(params.roleMatrix.revision || 1),
          maxRolesPerUser: Number(params.roleMatrix.maxRolesPerUser || MAX_ROLES_PER_USER),
          activeRoleIds: [...(params.roleMatrix.activeRoleIds || [])],
          systemAdminRoleIds: [...(params.roleMatrix.systemAdminRoleIds || [])],
          roleNames: { ...(params.roleMatrix.roleNames || {}) },
          permRoles: Object.fromEntries(
            Object.entries(params.roleMatrix.permRoles || {}).map(([k, v]) => [k, [...v]])
          ),
          updatedAt: toIsoMaybe(params.roleMatrix.updatedAt) || undefined,
          updatedBy: params.roleMatrix.updatedBy,
        }
      : null,
    adminRegistry: params.adminRegistry
      ? {
          activeAdminIds: [...(params.adminRegistry.activeAdminIds || [])],
          minActiveAdmins: Number(params.adminRegistry.minActiveAdmins || 1),
          revision: Number(params.adminRegistry.revision || 1),
          updatedAt: toIsoMaybe(params.adminRegistry.updatedAt) || undefined,
          updatedBy: params.adminRegistry.updatedBy,
        }
      : null,
    roles: params.roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      permissions: sanitizePermissionKeys(r.permissions),
      isSystemAdmin: Boolean(r.isSystemAdmin),
      isSystemTemplate: Boolean(r.isSystemTemplate),
      archived: Boolean(r.archived),
      version: Number(r.version || 1),
      createdBy: r.createdBy || 'system',
      updatedBy: r.updatedBy || 'system',
      createdAt: toIsoMaybe(r.createdAt),
      updatedAt: toIsoMaybe(r.updatedAt),
    })),
    authorizedMembers: params.authorizedMembers.map((m) => ({
      id: m.id,
      email: m.email.trim().toLowerCase(),
      displayName: m.displayName,
      role: m.role,
      roles: normalizeMemberRoles({ role: m.role, roles: m.roles }),
      grants: sanitizeAnyPermissionKeys(m.grants),
      denies: sanitizeAnyPermissionKeys(m.denies),
      status: m.status === 'revoked' ? 'revoked' : 'active',
      addedBy: m.addedBy,
      createdAt: toIsoMaybe(m.createdAt),
      updatedAt: toIsoMaybe(m.updatedAt),
    })),
  };
}

export function downloadRbacBackupJson(snapshot: RbacBackupSnapshot): void {
  const json = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ADD_Panel_RBAC_Backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ValidatedRbacBackup {
  snapshot: RbacBackupSnapshot;
  roles: DynamicRoleDefinition[];
  members: AuthorizedMember[];
  compiledMatrix: RbacRoleMatrix;
  compiledAdminRegistry: RbacAdminRegistry;
}

export function parseAndValidateRbacBackup(
  rawJson: string,
  actorUid = 'backup_restore'
): { ok: true; data: ValidatedRbacBackup } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Plik nie zawiera prawidłowego formatu JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Nieprawidłowa struktura kopii zapasowej RBAC.' };
  }

  const obj = parsed as Partial<RbacBackupSnapshot>;
  if (obj.schemaVersion !== 3) {
    return {
      ok: false,
      error: `Nieobsługiwana wersja schematu kopii (${String(obj.schemaVersion)}). Wymagana wersja 3.`,
    };
  }

  if (!Array.isArray(obj.roles) || obj.roles.length === 0) {
    return { ok: false, error: 'Kopia zapasowa nie zawiera żadnej definicji roli.' };
  }
  if (!Array.isArray(obj.authorizedMembers)) {
    return { ok: false, error: 'Kopia zapasowa nie zawiera listy pracowników.' };
  }

  const roles: DynamicRoleDefinition[] = [];
  const seenRoleIds = new Set<string>();
  for (const r of obj.roles) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(r.id)) {
      return { ok: false, error: 'Nieprawidłowy identyfikator roli w pliku kopii zapasowej.' };
    }
    if (seenRoleIds.has(r.id)) {
      return { ok: false, error: `Zduplikowane ID roli w kopii zapasowej: ${r.id}` };
    }
    seenRoleIds.add(r.id);
    const permissions: PermissionKey[] = sanitizePermissionKeys(r.permissions);
    roles.push({
      id: r.id,
      name: String(r.name || r.id).trim().slice(0, 80) || r.id,
      description: String(r.description || '').trim().slice(0, 300),
      permissions,
      isSystemAdmin: Boolean(r.isSystemAdmin),
      isSystemTemplate: Boolean(r.isSystemTemplate),
      archived: Boolean(r.archived),
      version: Math.max(1, Number(r.version || 1)),
      createdBy: String(r.createdBy || actorUid).slice(0, 128),
      updatedBy: actorUid,
    });
  }

  const activeRolesCount = roles.filter((r) => !r.archived).length;
  if (activeRolesCount === 0) {
    return { ok: false, error: 'Kopia zapasowa musi zawierać co najmniej jedną aktywną rolę.' };
  }
  if (activeRolesCount > MAX_ACTIVE_ROLES) {
    return {
      ok: false,
      error: `Liczba aktywnych ról (${activeRolesCount}) przekracza limit ${MAX_ACTIVE_ROLES}.`,
    };
  }

  const members: AuthorizedMember[] = [];
  const seenMemberIds = new Set<string>();
  for (const m of obj.authorizedMembers) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || typeof m.email !== 'string') {
      return { ok: false, error: 'Nieprawidłowy rekord pracownika w kopii zapasowej.' };
    }
    if (seenMemberIds.has(m.id)) {
      return { ok: false, error: `Zduplikowany identyfikator pracownika: ${m.id}` };
    }
    seenMemberIds.add(m.id);
    const rawRoles = Array.isArray(m.roles) && m.roles.length > 0 ? m.roles : [m.role];
    if (rawRoles.length > MAX_ROLES_PER_USER) {
      return {
        ok: false,
        error: `Pracownik ${m.email} ma ${rawRoles.length} ról (limit: ${MAX_ROLES_PER_USER}).`,
      };
    }
    const normalizedRoles = normalizeMemberRoles({ role: m.role, roles: m.roles });
    members.push({
      id: m.id,
      email: m.email.trim().toLowerCase(),
      displayName: String(m.displayName || m.email).trim().slice(0, 100),
      role: normalizedRoles[0] || 'member',
      roles: normalizedRoles,
      grants: sanitizeAnyPermissionKeys(m.grants),
      denies: sanitizeAnyPermissionKeys(m.denies),
      status: m.status === 'revoked' ? 'revoked' : 'active',
      addedBy: String(m.addedBy || actorUid).slice(0, 128),
    });
  }

  const compiledMatrix = buildRoleMatrixFromRoles(
    roles,
    Number(obj.roleMatrix?.revision || 0),
    actorUid
  );
  const compiledAdminRegistry = buildAdminRegistryFromMembers(
    members,
    compiledMatrix,
    Number(obj.adminRegistry?.revision || 0),
    actorUid
  );

  if (compiledAdminRegistry.activeAdminIds.length < 1) {
    return {
      ok: false,
      error:
        'Przywrócenie kopii zablokowane: w przywracanym stanie musi pozostać co najmniej jeden aktywny regularny administrator.',
    };
  }

  return {
    ok: true,
    data: {
      snapshot: obj as RbacBackupSnapshot,
      roles,
      members,
      compiledMatrix,
      compiledAdminRegistry,
    },
  };
}

export interface BackupDryRunReport {
  rolesAdded: string[];
  rolesUpdated: string[];
  rolesArchivedOrRemoved: string[];
  membersAdded: string[];
  membersUpdated: string[];
  membersRemoved: string[];
  consequenceDiffs: RbacMemberConsequenceDiff[];
  activeAdminsAfterRestore: number;
}

export function computeBackupDryRunDiff(params: {
  currentRoles: readonly DynamicRoleDefinition[];
  currentMembers: readonly AuthorizedMember[];
  currentMatrix: RbacRoleMatrix | null;
  backup: ValidatedRbacBackup;
}): BackupDryRunReport {
  const currRolesMap = new Map(params.currentRoles.map((r) => [r.id, r]));
  const nextRolesMap = new Map(params.backup.roles.map((r) => [r.id, r]));
  const rolesAdded: string[] = [];
  const rolesUpdated: string[] = [];
  const rolesArchivedOrRemoved: string[] = [];

  for (const r of params.backup.roles) {
    const prev = currRolesMap.get(r.id);
    if (!prev) {
      rolesAdded.push(r.name);
    } else if (
      prev.name !== r.name ||
      prev.archived !== r.archived ||
      prev.permissions.join(',') !== r.permissions.join(',')
    ) {
      rolesUpdated.push(r.name);
    }
  }
  for (const r of params.currentRoles) {
    if (!nextRolesMap.has(r.id)) {
      rolesArchivedOrRemoved.push(r.name);
    }
  }

  const currMembersMap = new Map(params.currentMembers.map((m) => [m.id, m]));
  const nextMembersMap = new Map(params.backup.members.map((m) => [m.id, m]));
  const membersAdded: string[] = [];
  const membersUpdated: string[] = [];
  const membersRemoved: string[] = [];

  for (const m of params.backup.members) {
    const prev = currMembersMap.get(m.id);
    if (!prev) {
      membersAdded.push(m.email);
    } else if (
      prev.status !== m.status ||
      normalizeMemberRoles({ role: prev.role, roles: prev.roles }).join(',') !==
        normalizeMemberRoles({ role: m.role, roles: m.roles }).join(',') ||
      (prev.grants || []).join(',') !== (m.grants || []).join(',') ||
      (prev.denies || []).join(',') !== (m.denies || []).join(',')
    ) {
      membersUpdated.push(m.email);
    }
  }
  for (const m of params.currentMembers) {
    if (!nextMembersMap.has(m.id)) {
      membersRemoved.push(m.email);
    }
  }

  const consequenceDiffs = computeRbacConsequences({
    beforeMembers: params.currentMembers,
    afterMembers: params.backup.members,
    beforeMatrix: params.currentMatrix,
    afterMatrix: params.backup.compiledMatrix,
  });

  return {
    rolesAdded,
    rolesUpdated,
    rolesArchivedOrRemoved,
    membersAdded,
    membersUpdated,
    membersRemoved,
    consequenceDiffs,
    activeAdminsAfterRestore: params.backup.compiledAdminRegistry.activeAdminIds.length,
  };
}
