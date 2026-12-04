import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  History,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Trash2,
} from 'lucide-react';
import {
  buildRbacBackupSnapshot,
  computeBackupDryRunDiff,
  downloadRbacBackupJson,
  parseAndValidateRbacBackup,
  type BackupDryRunReport,
  type ValidatedRbacBackup,
} from '../services/rbacBackupService';
import type {
  AnyPermissionKey,
  AuthorizedMember,
  AuthorizedMemberFormData,
  AuthorizedMemberRole,
  AuthorizedMemberStatus,
  DynamicRoleDefinition,
  ModuleAccessLevel,
  ModuleAction,
  ModuleKey,
  ModulePermissionKey,
  PermissionKey,
  RbacAdminRegistry,
  RbacAuditAction,
  RbacAuditLogEntry,
  RbacRoleMatrix,
} from '../types/admin';
import { BOOTSTRAPPED_ADMIN_EMAIL, isBootstrappedAdminEmail } from '../utils/adminUtils';
import {
  ACTION_LABELS_PL,
  ADMIN_PERMISSION_KEYS,
  ALL_PERMISSION_KEYS,
  applyModuleAccessLevelToPermissions,
  buildInitialDynamicRoleDefinitions,
  buildRoleMatrixFromRoles,
  computeRbacConsequences,
  expandAnyPermissionsToGranular,
  FINANCIAL_PERMISSION_KEYS,
  formatRolesSummaryTag,
  getEffectivePermissions,
  getModuleAccessLevelFromPermissions,
  getPermissionLabel,
  getPrimaryRoleFromRoles,
  isMemberActiveAdmin,
  MAX_ACTIVE_ROLES,
  MAX_ROLES_PER_USER,
  MODULE_ACTIONS,
  MODULE_CATALOG,
  MODULE_KEYS,
  normalizeMemberRoles,
  OPERATION_PERMISSION_KEYS,
  PERMISSION_CATEGORY_META,
  PERMISSION_DEFINITIONS,
  sanitizeAnyPermissionKeys,
  sanitizePermissionKeys,
  SELECTABLE_ROLES,
  type EffectivePermissions,
  type PermissionResolutionSource,
  type RbacMemberConsequenceDiff,
} from '../utils/rbac';
import { ConfirmDialog, EmptyState, LoadingState, SearchInput, StatusBadge } from './ui';

type RbacSubTab = 'members' | 'roles' | 'history' | 'backup';

interface RolesPermissionsPanelProps {
  userUid: string;
  userEmail: string;
  canManageTeam: boolean;
  canManageRoles: boolean;
  canViewAudit: boolean;
  members: AuthorizedMember[];
  loadingMembers: boolean;
  roles: DynamicRoleDefinition[];
  roleMatrix: RbacRoleMatrix | null;
  adminRegistry: RbacAdminRegistry | null;
  rbacAuditLogs: RbacAuditLogEntry[];
  loadingRoles: boolean;
  isDynamicRbacInitialized: boolean;
  onInitializeDynamicRbac: () => Promise<void>;
  onCreateRole: (input: {
    id?: string;
    name: string;
    description: string;
    permissions: PermissionKey[];
    isSystemAdmin?: boolean;
  }) => Promise<string>;
  onUpdateRole: (input: {
    roleId: string;
    name: string;
    description: string;
    permissions: PermissionKey[];
    expectedVersion: number;
    expectedMatrixRevision: number;
  }) => Promise<void>;
  onDuplicateRole: (sourceRole: DynamicRoleDefinition, newName: string) => Promise<string>;
  onArchiveRole: (roleId: string) => Promise<void>;
  onRestoreRole: (roleId: string) => Promise<void>;
  onRestoreFromBackup: (validated: ValidatedRbacBackup) => Promise<void>;
  onAddMember: (form: AuthorizedMemberFormData) => Promise<void>;
  onUpdateMember: (
    memberId: string,
    patch: {
      displayName?: string;
      role?: AuthorizedMemberRole;
      roles?: AuthorizedMemberRole[];
      grants?: AnyPermissionKey[];
      denies?: AnyPermissionKey[];
      status?: AuthorizedMemberStatus;
    }
  ) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

interface PendingConsequenceModalState {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'primary' | 'danger';
  diffs: RbacMemberConsequenceDiff[];
  onConfirm: () => Promise<void>;
}

const SOURCE_BADGE_MAP: Record<
  PermissionResolutionSource,
  { label: string; className: string }
> = {
  bootstrapped_admin: {
    label: 'Awaryjny admin',
    className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  },
  role: {
    label: 'Z roli',
    className: 'bg-[#F3F4F6] text-[#1D1E20] border-[#D4D6DA]',
  },
  grant: {
    label: 'Zezwolenie (+)',
    className: 'bg-emerald-50 text-[#047857] border-emerald-200',
  },
  denied_override: {
    label: 'Zakaz (−)',
    className: 'bg-red-50 text-[#B91C1C] border-red-200',
  },
  module_blocked: {
    label: 'Brak modułu',
    className: 'bg-amber-50 text-[#B45309] border-amber-200',
  },
  none: {
    label: 'Brak',
    className: 'bg-white text-[#6B7280] border-[#E4E5E7]',
  },
};

const AUDIT_ACTION_LABELS: Record<RbacAuditAction, string> = {
  rbac_initialized: 'Inicjalizacja RBAC',
  role_created: 'Nowa rola',
  role_updated: 'Edycja roli',
  role_duplicated: 'Kopia roli',
  role_archived: 'Archiwizacja roli',
  role_restored: 'Przywrócenie roli',
  member_created: 'Nowy pracownik',
  member_updated: 'Zmiana uprawnień',
  member_revoked: 'Zawieszenie konta',
  member_deleted: 'Usunięcie konta',
  backup_restored: 'Odtworzenie kopii',
};

function countAccessibleModules(eff: EffectivePermissions): number {
  return MODULE_KEYS.filter((m) => eff.modules[m].view).length;
}

function getOverrideModeForKey(
  key: PermissionKey,
  grants: readonly AnyPermissionKey[],
  denies: readonly AnyPermissionKey[]
): 'default' | 'grant' | 'deny' {
  const denySet = expandAnyPermissionsToGranular(denies);
  if (denySet.has(key)) return 'deny';
  const grantSet = expandAnyPermissionsToGranular(grants);
  if (grantSet.has(key)) return 'grant';
  return 'default';
}

function updateOverrideArrays(params: {
  key: PermissionKey;
  mode: 'default' | 'grant' | 'deny';
  grants: readonly AnyPermissionKey[];
  denies: readonly AnyPermissionKey[];
}): { grants: PermissionKey[]; denies: PermissionKey[] } {
  const grantSet = expandAnyPermissionsToGranular(params.grants);
  const denySet = expandAnyPermissionsToGranular(params.denies);
  grantSet.delete(params.key);
  denySet.delete(params.key);
  if (params.mode === 'grant') {
    grantSet.add(params.key);
  } else if (params.mode === 'deny') {
    denySet.add(params.key);
  }
  return {
    grants: Array.from(grantSet),
    denies: Array.from(denySet),
  };
}

export function RolesPermissionsPanel({
  userUid,
  userEmail,
  canManageTeam,
  canManageRoles,
  canViewAudit,
  members,
  loadingMembers,
  roles,
  roleMatrix,
  adminRegistry,
  rbacAuditLogs,
  loadingRoles,
  isDynamicRbacInitialized,
  onInitializeDynamicRbac,
  onCreateRole,
  onUpdateRole,
  onDuplicateRole,
  onArchiveRole,
  onRestoreRole,
  onRestoreFromBackup,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  onToast,
}: RolesPermissionsPanelProps) {
  const [subTab, setSubTab] = useState<RbacSubTab>(canManageTeam ? 'members' : 'roles');

  // Shared modal & error states
  const [initializingRbac, setInitializingRbac] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [pendingConsequence, setPendingConsequence] =
    useState<PendingConsequenceModalState | null>(null);
  const [executingPending, setExecutingPending] = useState(false);

  // Members sub-tab states
  const [memberSearch, setMemberSearch] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRoles, setNewMemberRoles] = useState<AuthorizedMemberRole[]>(['sales']);
  const [addingMember, setAddingMember] = useState(false);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [memberEditorMode, setMemberEditorMode] = useState<'basic' | 'advanced'>('basic');
  const [memberDraft, setMemberDraft] = useState<{
    memberId: string;
    displayName: string;
    roles: AuthorizedMemberRole[];
    grants: AnyPermissionKey[];
    denies: AnyPermissionKey[];
    status: AuthorizedMemberStatus;
  } | null>(null);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<AuthorizedMember | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  // Roles sub-tab states
  const [showArchivedRoles, setShowArchivedRoles] = useState(false);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>('sales');
  const [roleEditorMode, setRoleEditorMode] = useState<'basic' | 'advanced'>('basic');
  const [isCreatingRole, setIsCreatingRole] = useState(false);
  const [roleDraft, setRoleDraft] = useState<{
    name: string;
    description: string;
    permissions: PermissionKey[];
  }>({
    name: '',
    description: '',
    permissions: [],
  });
  const [duplicateTarget, setDuplicateTarget] = useState<DynamicRoleDefinition | null>(null);
  const [duplicateName, setDuplicateName] = useState('');
  const [busyRoleAction, setBusyRoleAction] = useState(false);

  // History sub-tab states
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | RbacAuditAction>('all');

  // Backup sub-tab states
  const [validatedBackup, setValidatedBackup] = useState<ValidatedRbacBackup | null>(null);
  const [backupFileName, setBackupFileName] = useState<string>('');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);

  const effectiveRoleList: DynamicRoleDefinition[] = useMemo(() => {
    if (roles.length > 0) return roles;
    return buildInitialDynamicRoleDefinitions(userUid || 'system');
  }, [roles, userUid]);

  const activeRolesList = useMemo(
    () => effectiveRoleList.filter((r) => !r.archived),
    [effectiveRoleList]
  );

  const roleNamesMap = useMemo(() => {
    const out: Record<string, string> = { ...(roleMatrix?.roleNames || {}) };
    for (const r of effectiveRoleList) {
      out[r.id] = r.name;
    }
    return out;
  }, [roleMatrix, effectiveRoleList]);

  const regularActiveAdmins = useMemo(
    () =>
      members.filter(
        (m) => !isBootstrappedAdminEmail(m.email) && isMemberActiveAdmin(m, roleMatrix)
      ),
    [members, roleMatrix]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      `${m.displayName} ${m.email} ${(m.roles || [m.role]).join(' ')}`
        .toLowerCase()
        .includes(q)
    );
  }, [members, memberSearch]);

  const roleHolderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of members) {
      if (m.status !== 'active') continue;
      const rList = normalizeMemberRoles({ role: m.role, roles: m.roles });
      for (const rId of rList) {
        map.set(rId, (map.get(rId) || 0) + 1);
      }
    }
    return map;
  }, [members]);

  const visibleRolesList = useMemo(
    () =>
      effectiveRoleList.filter((r) => (showArchivedRoles ? true : !r.archived)),
    [effectiveRoleList, showArchivedRoles]
  );

  const selectedRole = useMemo(() => {
    if (isCreatingRole) return null;
    return (
      effectiveRoleList.find((r) => r.id === selectedRoleId) ||
      activeRolesList[0] ||
      effectiveRoleList[0] ||
      null
    );
  }, [effectiveRoleList, activeRolesList, selectedRoleId, isCreatingRole]);

  const loadRoleIntoEditor = (role: DynamicRoleDefinition) => {
    setIsCreatingRole(false);
    setSelectedRoleId(role.id);
    setRoleDraft({
      name: role.name,
      description: role.description,
      permissions: sanitizePermissionKeys(role.permissions),
    });
  };

  // Sync initial role draft when selectedRole changes and draft is empty / switched
  const activeEditingRoleId = isCreatingRole ? '__new__' : selectedRole?.id || null;
  const [loadedRoleKey, setLoadedRoleKey] = useState<string | null>(null);
  if (activeEditingRoleId && activeEditingRoleId !== loadedRoleKey) {
    setLoadedRoleKey(activeEditingRoleId);
    if (!isCreatingRole && selectedRole) {
      setRoleDraft({
        name: selectedRole.name,
        description: selectedRole.description,
        permissions: sanitizePermissionKeys(selectedRole.permissions),
      });
    }
  }

  const handleOpenCreateRole = () => {
    setIsCreatingRole(true);
    setSelectedRoleId(null);
    setLoadedRoleKey('__new__');
    setRoleDraft({
      name: '',
      description: '',
      permissions: ['companies.view'],
    });
  };

  const handleInitializeRbacClick = async () => {
    setGlobalError(null);
    setInitializingRbac(true);
    try {
      await onInitializeDynamicRbac();
      onToast?.('Zainicjalizowano dynamiczny model RBAC z aktualnych szablonów ról.');
    } catch (err) {
      setGlobalError(
        err instanceof Error ? err.message : 'Nie udało się zainicjalizować dynamicznego RBAC.'
      );
    } finally {
      setInitializingRbac(false);
    }
  };

  const handleToggleNewMemberRole = (roleId: AuthorizedMemberRole) => {
    setNewMemberRoles((prev) => {
      if (prev.includes(roleId)) {
        return prev.length > 1 ? prev.filter((r) => r !== roleId) : prev;
      }
      if (prev.length >= MAX_ROLES_PER_USER) {
        setGlobalError(`Pracownik może mieć przypisane maksymalnie ${MAX_ROLES_PER_USER} ról.`);
        return prev;
      }
      setGlobalError(null);
      return [...prev, roleId];
    });
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalError(null);
    setAddingMember(true);
    try {
      const normalizedRoles = normalizeMemberRoles({
        roles: newMemberRoles,
        maxRoles: MAX_ROLES_PER_USER,
      });
      await onAddMember({
        displayName: newMemberName.trim(),
        email: newMemberEmail.trim(),
        role: getPrimaryRoleFromRoles(normalizedRoles),
        roles: normalizedRoles,
      });
      setNewMemberName('');
      setNewMemberEmail('');
      setNewMemberRoles(['sales']);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Nie udało się dodać pracownika.');
    } finally {
      setAddingMember(false);
    }
  };

  const openMemberEditor = (member: AuthorizedMember) => {
    if (expandedMemberId === member.id) {
      setExpandedMemberId(null);
      setMemberDraft(null);
      return;
    }
    setExpandedMemberId(member.id);
    setMemberDraft({
      memberId: member.id,
      displayName: member.displayName,
      roles: normalizeMemberRoles({
        role: member.role,
        roles: member.roles,
        maxRoles: MAX_ROLES_PER_USER,
      }),
      grants: sanitizeAnyPermissionKeys(member.grants),
      denies: sanitizeAnyPermissionKeys(member.denies),
      status: member.status,
    });
  };

  const toggleDraftMemberRole = (roleId: AuthorizedMemberRole) => {
    if (!memberDraft) return;
    setGlobalError(null);
    const exists = memberDraft.roles.includes(roleId);
    if (exists) {
      if (memberDraft.roles.length <= 1) {
        setGlobalError('Pracownik musi posiadać co najmniej jedną przypisaną rolę.');
        return;
      }
      setMemberDraft({
        ...memberDraft,
        roles: memberDraft.roles.filter((r) => r !== roleId),
      });
      return;
    }
    if (memberDraft.roles.length >= MAX_ROLES_PER_USER) {
      setGlobalError(
        `Osiągnięto limit ${MAX_ROLES_PER_USER} ról na pracownika (wymóg wydajności reguł Firestore).`
      );
      return;
    }
    setMemberDraft({
      ...memberDraft,
      roles: [...memberDraft.roles, roleId],
    });
  };

  const handleRequestSaveMemberDraft = (originalMember: AuthorizedMember) => {
    if (!memberDraft || memberDraft.memberId !== originalMember.id) return;
    setGlobalError(null);

    const updatedMember: AuthorizedMember = {
      ...originalMember,
      displayName: memberDraft.displayName.trim() || originalMember.displayName,
      roles: memberDraft.roles,
      role: getPrimaryRoleFromRoles(memberDraft.roles),
      grants: memberDraft.grants,
      denies: memberDraft.denies,
      status: memberDraft.status,
    };

    const nextMembers = members.map((m) => (m.id === originalMember.id ? updatedMember : m));
    const remainingRegularAdmins = nextMembers.filter(
      (m) => !isBootstrappedAdminEmail(m.email) && isMemberActiveAdmin(m, roleMatrix)
    );
    if (remainingRegularAdmins.length < 1) {
      setGlobalError(
        'Operacja zablokowana: w systemie musi pozostać co najmniej jeden aktywny regularny administrator (niezależnie od konta awaryjnego).'
      );
      return;
    }

    const diffs = computeRbacConsequences({
      beforeMembers: [originalMember],
      afterMembers: [updatedMember],
      beforeMatrix: roleMatrix,
      afterMatrix: roleMatrix,
    });

    setPendingConsequence({
      title: `Zapisz zmiany uprawnień — ${updatedMember.displayName}`,
      description: `Zostaną zapisane przypisane role (${formatRolesSummaryTag(updatedMember.roles || [updatedMember.role], roleNamesMap)}) oraz indywidualne wyjątki (+${updatedMember.grants?.length || 0} / −${updatedMember.denies?.length || 0}).`,
      confirmLabel: 'Zatwierdź i zapisz uprawnienia',
      variant: 'primary',
      diffs,
      onConfirm: async () => {
        setBusyMemberId(originalMember.id);
        try {
          await onUpdateMember(originalMember.id, {
            displayName: updatedMember.displayName,
            role: updatedMember.role,
            roles: updatedMember.roles,
            grants: updatedMember.grants,
            denies: updatedMember.denies,
            status: updatedMember.status,
          });
          setExpandedMemberId(null);
          setMemberDraft(null);
        } finally {
          setBusyMemberId(null);
        }
      },
    });
  };

  const handleRequestToggleMemberStatus = (member: AuthorizedMember) => {
    setGlobalError(null);
    const nextStatus: AuthorizedMemberStatus = member.status === 'active' ? 'revoked' : 'active';
    const updatedMember: AuthorizedMember = { ...member, status: nextStatus };
    const nextMembers = members.map((m) => (m.id === member.id ? updatedMember : m));
    const remainingAdmins = nextMembers.filter(
      (m) => !isBootstrappedAdminEmail(m.email) && isMemberActiveAdmin(m, roleMatrix)
    );
    if (remainingAdmins.length < 1) {
      setGlobalError(
        'Operacja zablokowana: nie można zawiesić ostatniego aktywnego regularnego administratora.'
      );
      return;
    }

    const diffs = computeRbacConsequences({
      beforeMembers: [member],
      afterMembers: [updatedMember],
      beforeMatrix: roleMatrix,
      afterMatrix: roleMatrix,
    });

    setPendingConsequence({
      title:
        nextStatus === 'revoked'
          ? `Zawiesić dostęp pracownika ${member.displayName}?`
          : `Przywrócić dostęp pracownika ${member.displayName}?`,
      description:
        nextStatus === 'revoked'
          ? 'Po zatwierdzeniu aktywne sesje pracownika natychmiast utracą dostęp do wszystkich modułów oraz API.'
          : 'Pracownik odzyska dostęp zgodnie z przypisanymi rolami i wyjątkami.',
      confirmLabel: nextStatus === 'revoked' ? 'Zawieś konto' : 'Aktywuj konto',
      variant: nextStatus === 'revoked' ? 'danger' : 'primary',
      diffs,
      onConfirm: async () => {
        setBusyMemberId(member.id);
        try {
          await onUpdateMember(member.id, { status: nextStatus });
        } finally {
          setBusyMemberId(null);
        }
      },
    });
  };

  const handleConfirmRemoveMember = async () => {
    if (!deleteMemberTarget) return;
    setBusyMemberId(deleteMemberTarget.id);
    setGlobalError(null);
    try {
      await onRemoveMember(deleteMemberTarget.id);
      setDeleteMemberTarget(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Nie udało się usunąć pracownika.');
    } finally {
      setBusyMemberId(null);
    }
  };

  // Role Editor helpers
  const roleDraftSet = useMemo(() => new Set(roleDraft.permissions), [roleDraft.permissions]);

  const toggleRolePermission = (key: PermissionKey) => {
    const next = new Set(roleDraft.permissions);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
      // Automatically include parent module `.view` if user turns on a sub-action
      const def = PERMISSION_DEFINITIONS.find((d) => d.key === key);
      if (def?.requiresModule) {
        next.add(`${def.requiresModule}.view` as ModulePermissionKey);
      }
    }
    setRoleDraft((prev) => ({ ...prev, permissions: sanitizePermissionKeys(Array.from(next)) }));
  };

  const handleSetRoleModuleLevel = (mod: ModuleKey, level: ModuleAccessLevel) => {
    setRoleDraft((prev) => ({
      ...prev,
      permissions: applyModuleAccessLevelToPermissions(prev.permissions, mod, level),
    }));
  };

  const handleSaveRoleWithPreview = () => {
    setGlobalError(null);
    const cleanName = roleDraft.name.trim();
    if (!cleanName) {
      setGlobalError('Podaj nazwę roli przed zapisaniem.');
      return;
    }

    if (!isDynamicRbacInitialized) {
      setGlobalError('Najpierw zainicjalizuj dynamiczny RBAC przyciskiem na górze zakładki.');
      return;
    }

    if (isCreatingRole) {
      setPendingConsequence({
        title: `Utworzyć nową rolę „${cleanName}”?`,
        description: `Rola otrzyma ${roleDraft.permissions.length} uprawnień i będzie dostępna od razu przy edycji pracowników.`,
        confirmLabel: 'Utwórz rolę',
        variant: 'primary',
        diffs: [],
        onConfirm: async () => {
          setBusyRoleAction(true);
          try {
            const newId = await onCreateRole({
              name: cleanName,
              description: roleDraft.description,
              permissions: roleDraft.permissions,
            });
            setIsCreatingRole(false);
            setSelectedRoleId(newId);
            setLoadedRoleKey(newId);
            onToast?.(`Utworzono nową rolę „${cleanName}”.`);
          } finally {
            setBusyRoleAction(false);
          }
        },
      });
      return;
    }

    if (!selectedRole) return;

    if (selectedRole.isSystemAdmin) {
      if (
        !roleDraft.permissions.includes('admin.manage_roles') ||
        !roleDraft.permissions.includes('admin.manage_team')
      ) {
        setGlobalError(
          'Chroniona rola administratora systemowego musi zachować uprawnienia zarządzania rolami i zespołem.'
        );
        return;
      }
    }

    const simulatedRoles = effectiveRoleList.map((r) =>
      r.id === selectedRole.id
        ? {
            ...r,
            name: cleanName,
            description: roleDraft.description,
            permissions: roleDraft.permissions,
          }
        : r
    );
    const afterMatrix = buildRoleMatrixFromRoles(
      simulatedRoles,
      roleMatrix?.revision || 0,
      userUid
    );

    const remainingAdmins = members.filter(
      (m) => !isBootstrappedAdminEmail(m.email) && isMemberActiveAdmin(m, afterMatrix)
    );
    if (remainingAdmins.length < 1) {
      setGlobalError(
        'Operacja zablokowana: zapisanie zmian pozbawiłoby system ostatniego aktywnego regularnego administratora.'
      );
      return;
    }

    const diffs = computeRbacConsequences({
      beforeMembers: members,
      afterMembers: members,
      beforeMatrix: roleMatrix,
      afterMatrix,
    });

    setPendingConsequence({
      title: `Podgląd konsekwencji edycji roli „${cleanName}”`,
      description:
        diffs.length > 0
          ? `Zmiana wpłynie na bieżące uprawnienia ${diffs.length} pracownik(ów) w trybie rzeczywistym.`
          : 'Zmiana nie modyfikuje efektywnego dostępu żadnego aktywnego pracownika.',
      confirmLabel: 'Zapisz zmiany w roli',
      variant: 'primary',
      diffs,
      onConfirm: async () => {
        setBusyRoleAction(true);
        try {
          await onUpdateRole({
            roleId: selectedRole.id,
            name: cleanName,
            description: roleDraft.description,
            permissions: roleDraft.permissions,
            expectedVersion: selectedRole.version,
            expectedMatrixRevision: roleMatrix?.revision || 1,
          });
          onToast?.(`Zaktualizowano rolę „${cleanName}” i zsynchronizowano macierz RBAC.`);
        } finally {
          setBusyRoleAction(false);
        }
      },
    });
  };

  const handleRequestArchiveOrRestoreRole = (role: DynamicRoleDefinition) => {
    setGlobalError(null);
    if (!isDynamicRbacInitialized) {
      setGlobalError('Najpierw zainicjalizuj dynamiczny RBAC.');
      return;
    }
    const nextArchived = !role.archived;
    if (nextArchived && role.isSystemAdmin) {
      setGlobalError('Chroniona rola administratora systemowego nie może być zarchiwizowana.');
      return;
    }

    const simulatedRoles = effectiveRoleList.map((r) =>
      r.id === role.id ? { ...r, archived: nextArchived } : r
    );
    const afterMatrix = buildRoleMatrixFromRoles(
      simulatedRoles,
      roleMatrix?.revision || 0,
      userUid
    );

    const remainingAdmins = members.filter(
      (m) => !isBootstrappedAdminEmail(m.email) && isMemberActiveAdmin(m, afterMatrix)
    );
    if (remainingAdmins.length < 1) {
      setGlobalError(
        'Operacja zablokowana: po archiwizacji w systemie nie pozostałby żaden aktywny administrator.'
      );
      return;
    }

    const diffs = computeRbacConsequences({
      beforeMembers: members,
      afterMembers: members,
      beforeMatrix: roleMatrix,
      afterMatrix,
    });

    setPendingConsequence({
      title: nextArchived
        ? `Zarchiwizować rolę „${role.name}”?`
        : `Przywrócić rolę „${role.name}”?`,
      description: nextArchived
        ? 'Zarchiwizowana rola przestaje przyznawać uprawnienia nowym i obecnym pracownikom w macierzy RBAC.'
        : 'Przywrócona rola ponownie zasili uprawnienia przypisanych do niej pracowników.',
      confirmLabel: nextArchived ? 'Zarchiwizuj rolę' : 'Przywróć rolę',
      variant: nextArchived ? 'danger' : 'primary',
      diffs,
      onConfirm: async () => {
        setBusyRoleAction(true);
        try {
          if (nextArchived) {
            await onArchiveRole(role.id);
            onToast?.(`Zarchiwizowano rolę „${role.name}”.`);
          } else {
            await onRestoreRole(role.id);
            onToast?.(`Przywrócono rolę „${role.name}”.`);
          }
        } finally {
          setBusyRoleAction(false);
        }
      },
    });
  };

  const handleConfirmDuplicateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicateTarget || !duplicateName.trim()) return;
    setGlobalError(null);
    setBusyRoleAction(true);
    try {
      const createdId = await onDuplicateRole(duplicateTarget, duplicateName.trim());
      setDuplicateTarget(null);
      setDuplicateName('');
      setSelectedRoleId(createdId);
      setLoadedRoleKey(null);
      onToast?.(`Skopiowano rolę „${duplicateTarget.name}” jako „${duplicateName.trim()}”.`);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Nie udało się skopiować roli.');
    } finally {
      setBusyRoleAction(false);
    }
  };

  // Backup & Restore helpers
  const dryRunReport: BackupDryRunReport | null = useMemo(() => {
    if (!validatedBackup) return null;
    return computeBackupDryRunDiff({
      currentRoles: effectiveRoleList,
      currentMembers: members,
      currentMatrix: roleMatrix,
      backup: validatedBackup,
    });
  }, [validatedBackup, effectiveRoleList, members, roleMatrix]);

  const handleExportBackup = () => {
    const snap = buildRbacBackupSnapshot({
      exportedBy: userEmail,
      roleMatrix,
      adminRegistry,
      roles: effectiveRoleList,
      authorizedMembers: members,
    });
    downloadRbacBackupJson(snap);
    onToast?.('Pobrano pełną kopię konfiguracji RBAC (.json).');
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setBackupError(null);
    setValidatedBackup(null);
    if (!file) return;
    setBackupFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseAndValidateRbacBackup(text, userUid);
      if (parsed.ok === false) {
        setBackupError(parsed.error);
        return;
      }
      setValidatedBackup(parsed.data);
    } catch {
      setBackupError('Nie udało się odczytać wybranego pliku.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!validatedBackup || !dryRunReport) return;
    setRestoringBackup(true);
    setBackupError(null);
    try {
      await onRestoreFromBackup(validatedBackup);
      setValidatedBackup(null);
      setBackupFileName('');
      onToast?.('Przywrócono konfigurację ról i uprawnień z kopii zapasowej.');
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'Nie udało się przywrócić kopii zapasowej.'
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  const filteredRbacHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return rbacAuditLogs.filter((entry) => {
      if (historyFilter !== 'all' && entry.action !== historyFilter) return false;
      if (!q) return true;
      return `${entry.actorName} ${entry.actorEmail} ${entry.targetLabel} ${entry.summary}`
        .toLowerCase()
        .includes(q);
    });
  }, [rbacAuditLogs, historySearch, historyFilter]);

  const inputClass =
    'w-full h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]';

  const renderPermissionSourceChip = (source: PermissionResolutionSource) => {
    const meta = SOURCE_BADGE_MAP[source];
    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${meta.className}`}
      >
        {meta.label}
      </span>
    );
  };

  const renderThreeStateButtons = (
    key: PermissionKey,
    currentGrants: readonly AnyPermissionKey[],
    currentDenies: readonly AnyPermissionKey[],
    disabled: boolean,
    onChange: (nextGrants: PermissionKey[], nextDenies: PermissionKey[]) => void
  ) => {
    const mode = getOverrideModeForKey(key, currentGrants, currentDenies);
    return (
      <div className="inline-flex rounded border border-[#D4D6DA] overflow-hidden shrink-0">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const res = updateOverrideArrays({
              key,
              mode: 'default',
              grants: currentGrants,
              denies: currentDenies,
            });
            onChange(res.grants, res.denies);
          }}
          className={`px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
            mode === 'default'
              ? 'bg-[#333333] text-white'
              : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
          }`}
        >
          Dziedzicz
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const res = updateOverrideArrays({
              key,
              mode: 'grant',
              grants: currentGrants,
              denies: currentDenies,
            });
            onChange(res.grants, res.denies);
          }}
          className={`px-2 py-1 text-[11px] font-medium border-l border-[#D4D6DA] cursor-pointer disabled:opacity-50 ${
            mode === 'grant'
              ? 'bg-[#047857] text-white'
              : 'bg-white text-[#047857] hover:bg-emerald-50'
          }`}
        >
          + Zezwól
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            const res = updateOverrideArrays({
              key,
              mode: 'deny',
              grants: currentGrants,
              denies: currentDenies,
            });
            onChange(res.grants, res.denies);
          }}
          className={`px-2 py-1 text-[11px] font-medium border-l border-[#D4D6DA] cursor-pointer disabled:opacity-50 ${
            mode === 'deny'
              ? 'bg-[#E22322] text-white'
              : 'bg-white text-[#B91C1C] hover:bg-red-50'
          }`}
        >
          − Zabroń
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header card & Dynamic RBAC Init Banner */}
      <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <div className="p-6 border-b border-[#E4E5E7] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#1D1E20] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#E22322]" />
              Role i uprawnienia (Dynamiczny RBAC)
            </h2>
            <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
              Samodzielne zarządzanie rolami, poziomami dostępu modułów (Brak / Odczyt / Edycja),
              oddzielnymi obszarami finansowymi i indywidualnymi wyjątkami bez zmian w kodzie.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge
              label={
                isDynamicRbacInitialized
                  ? `Macierz aktywna (rew. ${roleMatrix?.revision || 1})`
                  : 'Tryb szablonów bazowych'
              }
              tone={isDynamicRbacInitialized ? 'success' : 'warning'}
              dot
            />
            <span className="text-xs font-mono tabular-nums text-[#4B5563] px-2.5 py-1 bg-[#F6F6F7] border border-[#E4E5E7] rounded">
              Aktywne role: {activeRolesList.length}/{MAX_ACTIVE_ROLES}
            </span>
          </div>
        </div>

        {/* Sub-navigation inside Role i uprawnienia */}
        <div className="px-6 pt-3 bg-[#FAFAFB] border-b border-[#E4E5E7] flex flex-wrap gap-1.5">
          {(
            [
              canManageTeam
                ? {
                    id: 'members' as RbacSubTab,
                    label: `Pracownicy i wyjątki (${members.length})`,
                    icon: Users,
                  }
                : null,
              canManageRoles
                ? {
                    id: 'roles' as RbacSubTab,
                    label: `Role i edytor uprawnień (${activeRolesList.length})`,
                    icon: SlidersHorizontal,
                  }
                : null,
              canManageRoles || canViewAudit || canManageTeam
                ? {
                    id: 'history' as RbacSubTab,
                    label: `Historia zmian RBAC (${rbacAuditLogs.length})`,
                    icon: History,
                  }
                : null,
              canManageRoles && canManageTeam
                ? {
                    id: 'backup' as RbacSubTab,
                    label: 'Backup i odtwarzanie (JSON)',
                    icon: Download,
                  }
                : null,
            ].filter(Boolean) as Array<{
              id: RbacSubTab;
              label: string;
              icon: typeof Users;
            }>
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-2 -mb-px text-xs inline-flex items-center gap-1.5 border-b-2 rounded-t transition-colors cursor-pointer ${
                  active
                    ? 'bg-white border-[#E22322] text-[#1D1E20] font-bold'
                    : 'border-transparent text-[#4B5563] hover:text-[#1D1E20] font-medium'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#E22322]' : 'text-[#6B7280]'}`} />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Status alerts */}
        <div className="p-6 space-y-4">
          {!isDynamicRbacInitialized && canManageRoles && (
            <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#D4D6DA] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <p className="font-bold text-[#1D1E20]">
                  Dynamiczna macierz ról nie została jeszcze utworzona w bazie Firestore
                </p>
                <p className="text-[#4B5563] leading-relaxed">
                  Obecnie system działa na dotychczasowych 5 szablonach początkowych. Kliknij przycisk
                  obok, aby zapisać kolekcję <span className="font-mono">roles</span> oraz
                  macierz <span className="font-mono">rbacConfig/roleMatrix</span> — pozwoli to
                  tworzyć własne role i edytować uprawnienia istniejących stanowisk.
                </p>
              </div>
              <button
                type="button"
                disabled={initializingRbac}
                onClick={handleInitializeRbacClick}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                {initializingRbac ? 'Inicjalizowanie...' : 'Aktywuj dynamiczny RBAC'}
              </button>
            </div>
          )}

          {/* Regular Admin vs Bootstrapped Emergency Recovery Notice */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div
              className={`p-3.5 rounded-md border text-xs flex items-start gap-2.5 ${
                regularActiveAdmins.length === 0
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-[#F6F6F7] border-[#E4E5E7] text-[#1D1E20]'
              }`}
            >
              {regularActiveAdmins.length === 0 ? (
                <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
              )}
              <div className="leading-relaxed">
                {regularActiveAdmins.length === 0 ? (
                  <>
                    <span className="font-semibold">Brak aktywnego regularnego administratora!</span>{' '}
                    Dodaj co najmniej jedną osobę z uprawnieniami administracji zespołem/rolami na
                    liście pracowników przed aktywacją dynamicznego RBAC.
                  </>
                ) : (
                  <>
                    <span className="font-semibold">
                      Ochrona ciągłości administracji aktywna ({regularActiveAdmins.length}):
                    </span>{' '}
                    <span className="font-mono">
                      {regularActiveAdmins.map((a) => a.email).join(', ')}
                    </span>
                    . System blokuje usunięcie lub zawieszenie ostatniego aktywnego administratora.
                  </>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-md border border-[#E4E5E7] bg-[#FAFAFB] text-xs flex items-start gap-2.5 text-[#333333]">
              <Lock className="w-4 h-4 text-[#6B7280] shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-semibold text-[#1D1E20]">
                  Awaryjne konto ratunkowe (odseparowane):
                </span>{' '}
                <span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span> służy wyłącznie do
                odzyskiwania dostępu w sytuacjach kryzysowych i nie wlicza się do limitu aktywnych
                regularnych administratorów.
              </div>
            </div>
          </div>

          {globalError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-center justify-between gap-2">
              <span>{globalError}</span>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-red-900 font-semibold cursor-pointer"
              >
                Zamknij
              </button>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 1: PRACOWNICY I WYJĄTKI                                  */}
          {/* ================================================================ */}
          {subTab === 'members' && canManageTeam && (
            <div className="space-y-6">
              {/* Add member form */}
              <form
                onSubmit={handleAddMemberSubmit}
                className="p-4 rounded-md border border-[#E4E5E7] bg-[#FAFAFB] space-y-4"
              >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Imię i nazwisko
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      placeholder="np. Jan Kowalski"
                      value={newMemberName}
                      onChange={(e) => setNewMemberName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Firmowy adres e-mail
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={120}
                      placeholder="jan.kowalski@firma.pl"
                      value={newMemberEmail}
                      onChange={(e) => setNewMemberEmail(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      disabled={addingMember}
                      className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {addingMember ? 'Dodawanie...' : 'Dodaj'}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-[#374151] mb-1.5">
                    Przypisz role początkowe (maks. {MAX_ROLES_PER_USER} ról na pracownika; indywidualne
                    wyjątki ustawisz po dodaniu):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeRolesList.map((roleDef) => {
                      const active = newMemberRoles.includes(roleDef.id);
                      return (
                        <button
                          key={roleDef.id}
                          type="button"
                          onClick={() => handleToggleNewMemberRole(roleDef.id)}
                          aria-pressed={active}
                          title={roleDef.description}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#333333] text-white border-[#333333] font-semibold'
                              : 'bg-white text-[#374151] border-[#D4D6DA] hover:bg-[#F6F6F7]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 shrink-0" />}
                          <span>{roleDef.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </form>

              {/* Search bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <SearchInput
                  value={memberSearch}
                  onChange={setMemberSearch}
                  placeholder="Szukaj pracownika po imieniu, e-mailu lub roli..."
                  ariaLabel="Szukaj pracownika"
                  className="sm:max-w-sm flex-1"
                />
                <span className="text-xs text-[#4B5563] font-mono tabular-nums">
                  Limit ról na osobę: {MAX_ROLES_PER_USER}
                </span>
              </div>

              {/* Members table */}
              <div className="border border-[#E4E5E7] rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F6F6F7] border-b border-[#E4E5E7] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                      <th className="py-2.5 px-4">Pracownik i e-mail</th>
                      <th className="py-2.5 px-4">Przypisane role</th>
                      <th className="py-2.5 px-4">Status i wyjątki</th>
                      <th className="py-2.5 px-4 text-right">Akcje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF1] text-xs">
                    {loadingMembers ? (
                      <tr>
                        <td colSpan={4} className="p-4">
                          <LoadingState variant="table" rows={3} />
                        </td>
                      </tr>
                    ) : filteredMembers.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-4 text-center text-[#4B5563]">
                          Brak pracowników spełniających kryteria wyszukiwania.
                        </td>
                      </tr>
                    ) : (
                      filteredMembers.map((member) => {
                        const isSelf =
                          member.email.toLowerCase() === userEmail.trim().toLowerCase();
                        const isBusy = busyMemberId === member.id;
                        const assignedRoles = normalizeMemberRoles({
                          role: member.role,
                          roles: member.roles,
                          maxRoles: MAX_ROLES_PER_USER,
                        });
                        const grantsCount = sanitizeAnyPermissionKeys(member.grants).length;
                        const deniesCount = sanitizeAnyPermissionKeys(member.denies).length;
                        const eff = getEffectivePermissions({
                          role: member.role,
                          roles: assignedRoles,
                          grants: member.grants,
                          denies: member.denies,
                          roleMatrix,
                        });
                        const isExpanded =
                          expandedMemberId === member.id && memberDraft?.memberId === member.id;

                        const draftEff =
                          isExpanded && memberDraft
                            ? getEffectivePermissions({
                                role: getPrimaryRoleFromRoles(memberDraft.roles),
                                roles: memberDraft.roles,
                                grants: memberDraft.grants,
                                denies: memberDraft.denies,
                                roleMatrix,
                              })
                            : eff;

                        return (
                          <React.Fragment key={member.id}>
                            <tr className="hover:bg-[#FAFAFB] align-top">
                              <td className="py-3 px-4">
                                <p className="font-semibold text-[#1D1E20]">
                                  {member.displayName}
                                  {isSelf && (
                                    <span className="ml-2 text-[11px] font-normal text-[#4B5563]">
                                      (Twoje konto)
                                    </span>
                                  )}
                                </p>
                                <p className="font-mono text-[#4B5563] mt-0.5">{member.email}</p>
                              </td>

                              <td className="py-3 px-4">
                                <p className="font-medium text-[#1D1E20]">
                                  {formatRolesSummaryTag(assignedRoles, roleNamesMap)}
                                </p>
                                <p className="text-[11px] text-[#4B5563] font-mono tabular-nums mt-0.5">
                                  Moduły: {countAccessibleModules(eff)}/{MODULE_KEYS.length} · Uprawnienia:{' '}
                                  {eff.grantedPermissions.size}/{ALL_PERMISSION_KEYS.length}
                                </p>
                              </td>

                              <td className="py-3 px-4 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <StatusBadge
                                    label={member.status === 'active' ? 'Aktywny' : 'Zawieszony'}
                                    tone={member.status === 'active' ? 'success' : 'danger'}
                                    dot
                                  />
                                  {grantsCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 font-mono text-[11px] font-semibold text-[#047857]">
                                      +{grantsCount} zezw.
                                    </span>
                                  )}
                                  {deniesCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded border border-red-200 bg-red-50 font-mono text-[11px] font-semibold text-[#B91C1C]">
                                      −{deniesCount} zakaz.
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openMemberEditor(member)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border rounded cursor-pointer ${
                                      isExpanded
                                        ? 'bg-[#333333] text-white border-[#333333]'
                                        : 'bg-white text-[#1D1E20] border-[#D4D6DA] hover:bg-[#F6F6F7]'
                                    }`}
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                    {isExpanded ? 'Zwiń edytor' : 'Role i wyjątki'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || isSelf}
                                    onClick={() => handleRequestToggleMemberStatus(member)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded cursor-pointer"
                                  >
                                    {member.status === 'active' ? (
                                      <>
                                        <UserX className="w-3.5 h-3.5" />
                                        Zawieś
                                      </>
                                    ) : (
                                      <>
                                        <UserCheck className="w-3.5 h-3.5" />
                                        Aktywuj
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy || isSelf}
                                    onClick={() => setDeleteMemberTarget(member)}
                                    title="Usuń pracownika"
                                    aria-label={`Usuń ${member.email}`}
                                    className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] disabled:opacity-40 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Expanded Member Multi-Role + 3-state Override + Effective Preview */}
                            {isExpanded && memberDraft && (
                              <tr className="bg-[#FAFAFB]">
                                <td colSpan={4} className="p-5 border-t border-[#E4E5E7]">
                                  <div className="space-y-5">
                                    {/* Top bar: mode switcher + reset + save */}
                                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#E4E5E7]">
                                      <div>
                                        <h3 className="text-sm font-bold text-[#1D1E20]">
                                          Edycja dostępu: {member.displayName} ({member.email})
                                        </h3>
                                        <p className="text-[11px] text-[#4B5563] mt-0.5">
                                          Kolejność rozstrzygania: 1) Brak dostępu do modułu blokuje jego
                                          funkcje → 2) Suma ról → 3) + Zezwolenia → 4) − Zakazy (nadrzędne).
                                        </p>
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <div className="inline-flex rounded border border-[#D4D6DA] overflow-hidden">
                                          <button
                                            type="button"
                                            onClick={() => setMemberEditorMode('basic')}
                                            className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                                              memberEditorMode === 'basic'
                                                ? 'bg-[#333333] text-white'
                                                : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
                                            }`}
                                          >
                                            Widok podstawowy
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setMemberEditorMode('advanced')}
                                            className={`px-3 py-1.5 text-xs font-medium border-l border-[#D4D6DA] cursor-pointer ${
                                              memberEditorMode === 'advanced'
                                                ? 'bg-[#333333] text-white'
                                                : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
                                            }`}
                                          >
                                            Widok zaawansowany ({ALL_PERMISSION_KEYS.length})
                                          </button>
                                        </div>

                                        <button
                                          type="button"
                                          disabled={isSelf}
                                          onClick={() =>
                                            setMemberDraft({
                                              ...memberDraft,
                                              grants: [],
                                              denies: [],
                                            })
                                          }
                                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded cursor-pointer"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                          Resetuj wyjątki
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isSelf || isBusy}
                                          onClick={() => handleRequestSaveMemberDraft(member)}
                                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-45 rounded cursor-pointer"
                                        >
                                          <Save className="w-3.5 h-3.5" />
                                          Sprawdź konsekwencje i zapisz
                                        </button>
                                      </div>
                                    </div>

                                    {isSelf && (
                                      <div className="p-3 rounded bg-amber-50 border border-amber-200 text-xs text-amber-950">
                                        Ze względów bezpieczeństwa własne role i wyjątki edytuje inny
                                        administrator systemu.
                                      </div>
                                    )}

                                    {/* Multi-role picker */}
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between">
                                        <p className="text-xs font-bold text-[#1D1E20]">
                                          Przypisane role ({memberDraft.roles.length}/{MAX_ROLES_PER_USER})
                                        </p>
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {activeRolesList.map((r) => {
                                          const active = memberDraft.roles.includes(r.id);
                                          return (
                                            <button
                                              key={r.id}
                                              type="button"
                                              disabled={isSelf}
                                              onClick={() => toggleDraftMemberRole(r.id)}
                                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border cursor-pointer disabled:opacity-50 ${
                                                active
                                                  ? 'bg-[#333333] text-white border-[#333333] font-semibold'
                                                  : 'bg-white text-[#374151] border-[#D4D6DA] hover:bg-[#F6F6F7]'
                                              }`}
                                            >
                                              {active && <Check className="w-3 h-3 shrink-0" />}
                                              <span>{r.name}</span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    {/* Effective Summary Strip */}
                                    <div className="p-3 bg-white border border-[#E4E5E7] rounded-md grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                      <div>
                                        <span className="text-[#4B5563]">Dostępne moduły:</span>{' '}
                                        <strong className="font-mono text-[#1D1E20]">
                                          {countAccessibleModules(draftEff)}/{MODULE_KEYS.length}
                                        </strong>
                                      </div>
                                      <div>
                                        <span className="text-[#4B5563]">Finanse ofert:</span>{' '}
                                        <strong className="text-[#1D1E20]">
                                          {draftEff.canViewOffersPricing ? 'Ceny' : 'Brak'} /{' '}
                                          {draftEff.canViewOffersMargins ? 'Marże' : 'Bez marż'}
                                        </strong>
                                      </div>
                                      <div>
                                        <span className="text-[#4B5563]">Finanse umów / KPI:</span>{' '}
                                        <strong className="text-[#1D1E20]">
                                          {draftEff.canViewContractsFinance ? 'Umowy' : 'Brak'} /{' '}
                                          {draftEff.canViewCompanyKpis ? 'KPI' : 'Brak'}
                                        </strong>
                                      </div>
                                      <div>
                                        <span className="text-[#4B5563]">Administracja:</span>{' '}
                                        <strong className="text-[#1D1E20]">
                                          {draftEff.isEffectiveAdmin ? 'Tak' : 'Nie'}
                                        </strong>
                                      </div>
                                    </div>

                                    {/* Module & Granular Overrides */}
                                    {memberEditorMode === 'basic' ? (
                                      <div className="space-y-4">
                                        <div>
                                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563] mb-2">
                                            Moduły biznesowe (bramka modułu i poziom dostępu)
                                          </p>
                                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                                            {MODULE_CATALOG.map((mod) => {
                                              const viewKey = `${mod.key}.view` as ModulePermissionKey;
                                              const cap = draftEff.modules[mod.key];
                                              const levelLabel =
                                                cap.level === 'write'
                                                  ? 'Odczyt i edycja'
                                                  : cap.level === 'read'
                                                    ? 'Tylko odczyt'
                                                    : 'Brak dostępu';
                                              return (
                                                <div
                                                  key={mod.key}
                                                  className="p-3 bg-white border border-[#E4E5E7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                                >
                                                  <div className="min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                      <span className="text-xs font-semibold text-[#1D1E20]">
                                                        {mod.label}
                                                      </span>
                                                      {renderPermissionSourceChip(
                                                        draftEff.getPermissionSource(viewKey)
                                                      )}
                                                    </div>
                                                    <p className="text-[11px] text-[#4B5563] mt-0.5">
                                                      Efektywnie: <strong className="text-[#1D1E20]">{levelLabel}</strong>
                                                    </p>
                                                  </div>
                                                  {renderThreeStateButtons(
                                                    viewKey,
                                                    memberDraft.grants,
                                                    memberDraft.denies,
                                                    isSelf,
                                                    (nextGrants, nextDenies) =>
                                                      setMemberDraft({
                                                        ...memberDraft,
                                                        grants: nextGrants,
                                                        denies: nextDenies,
                                                      })
                                                  )}
                                                </div>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        <div>
                                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563] mb-2">
                                            Finanse i operacje specjalne / administracja
                                          </p>
                                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                                            {PERMISSION_DEFINITIONS.filter((d) => !d.moduleKey).map(
                                              (def) => {
                                                const allowed = draftEff.hasPermission(def.key);
                                                const src = draftEff.getPermissionSource(def.key);
                                                return (
                                                  <div
                                                    key={def.key}
                                                    className="p-3 bg-white border border-[#E4E5E7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                                  >
                                                    <div className="min-w-0">
                                                      <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-xs font-semibold text-[#1D1E20]">
                                                          {def.label}
                                                        </span>
                                                        {renderPermissionSourceChip(src)}
                                                      </div>
                                                      <p className="text-[11px] text-[#4B5563] mt-0.5">
                                                        Efektywnie:{' '}
                                                        <strong
                                                          className={
                                                            allowed ? 'text-[#047857]' : 'text-[#4B5563]'
                                                          }
                                                        >
                                                          {allowed ? 'Dozwolone' : 'Zablokowane'}
                                                        </strong>
                                                      </p>
                                                    </div>
                                                    {renderThreeStateButtons(
                                                      def.key,
                                                      memberDraft.grants,
                                                      memberDraft.denies,
                                                      isSelf,
                                                      (nextGrants, nextDenies) =>
                                                        setMemberDraft({
                                                          ...memberDraft,
                                                          grants: nextGrants,
                                                          denies: nextDenies,
                                                        })
                                                    )}
                                                  </div>
                                                );
                                              }
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="space-y-4">
                                        {PERMISSION_CATEGORY_META.map((cat) => {
                                          const defs = PERMISSION_DEFINITIONS.filter(
                                            (d) => d.category === cat.id
                                          );
                                          return (
                                            <div key={cat.id} className="space-y-2">
                                              <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                                                {cat.label}
                                              </p>
                                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                                                {defs.map((def) => {
                                                  const allowed = draftEff.hasPermission(def.key);
                                                  const src = draftEff.getPermissionSource(def.key);
                                                  return (
                                                    <div
                                                      key={def.key}
                                                      className="p-2.5 bg-white border border-[#E4E5E7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                                    >
                                                      <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                          <span className="text-xs font-semibold text-[#1D1E20]">
                                                            {def.label}
                                                          </span>
                                                          {renderPermissionSourceChip(src)}
                                                        </div>
                                                        <p className="text-[11px] text-[#6B7280] mt-0.5">
                                                          {def.description} · Stan:{' '}
                                                          <strong className={allowed ? 'text-[#047857]' : 'text-[#4B5563]'}>
                                                            {allowed ? 'TAK' : 'NIE'}
                                                          </strong>
                                                        </p>
                                                      </div>
                                                      {renderThreeStateButtons(
                                                        def.key,
                                                        memberDraft.grants,
                                                        memberDraft.denies,
                                                        isSelf,
                                                        (nextGrants, nextDenies) =>
                                                          setMemberDraft({
                                                            ...memberDraft,
                                                            grants: nextGrants,
                                                            denies: nextDenies,
                                                          })
                                                      )}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 2: ROLE I EDYTOR UPRAWNIEŃ                               */}
          {/* ================================================================ */}
          {subTab === 'roles' && canManageRoles && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Role List Column */}
              <div className="lg:col-span-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#4B5563]">
                    Katalog ról ({visibleRolesList.length})
                  </h3>
                  <button
                    type="button"
                    disabled={!isDynamicRbacInitialized || activeRolesList.length >= MAX_ACTIVE_ROLES}
                    onClick={handleOpenCreateRole}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-45 rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nowa rola
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#4B5563] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedRoles}
                    onChange={(e) => setShowArchivedRoles(e.target.checked)}
                    className="accent-[#E22322]"
                  />
                  Pokaż zarchiwizowane role
                </label>

                {loadingRoles ? (
                  <LoadingState variant="table" rows={4} />
                ) : (
                  <div className="space-y-2">
                    {visibleRolesList.map((role) => {
                      const active = !isCreatingRole && selectedRole?.id === role.id;
                      const holders = roleHolderCounts.get(role.id) || 0;
                      return (
                        <div
                          key={role.id}
                          onClick={() => loadRoleIntoEditor(role)}
                          className={`p-3 rounded-md border transition-colors cursor-pointer space-y-1.5 ${
                            active
                              ? 'bg-[#333333] text-white border-[#333333]'
                              : 'bg-white text-[#1D1E20] border-[#E4E5E7] hover:bg-[#FAFAFB]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{role.name}</p>
                              <p
                                className={`text-[11px] mt-0.5 line-clamp-2 ${
                                  active ? 'text-[#D1D5DB]' : 'text-[#4B5563]'
                                }`}
                              >
                                {role.description || 'Brak opisu roli.'}
                              </p>
                            </div>
                            {role.isSystemAdmin && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 border ${
                                  active
                                    ? 'bg-white/15 text-white border-white/25'
                                    : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                }`}
                              >
                                Chroniona
                              </span>
                            )}
                            {role.archived && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 bg-amber-100 text-amber-900">
                                Archiwum
                              </span>
                            )}
                          </div>
                          <div
                            className={`flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t ${
                              active
                                ? 'border-white/15 text-[#D1D5DB]'
                                : 'border-[#F0F1F3] text-[#6B7280]'
                            }`}
                          >
                            <span>{role.permissions.length} upr. · v{role.version}</span>
                            <span>{holders} prac.</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Role Editor Column */}
              <div className="lg:col-span-8 border border-[#E4E5E7] rounded-lg bg-[#FAFAFB] p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E4E5E7]">
                  <div>
                    <h3 className="text-sm font-bold text-[#1D1E20]">
                      {isCreatingRole
                        ? 'Tworzenie nowej roli'
                        : selectedRole
                          ? `Edycja roli: ${selectedRole.name}`
                          : 'Wybierz rolę z listy'}
                    </h3>
                    <p className="text-[11px] text-[#4B5563] mt-0.5">
                      Uprawnienia administracyjne (<span className="font-mono">admin.*</span>) są
                      odseparowane — nie dają automatycznego dostępu do danych biznesowych ani
                      finansowych.
                    </p>
                  </div>

                  <div className="inline-flex rounded border border-[#D4D6DA] overflow-hidden shrink-0">
                    <button
                      type="button"
                      onClick={() => setRoleEditorMode('basic')}
                      className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        roleEditorMode === 'basic'
                          ? 'bg-[#333333] text-white'
                          : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
                      }`}
                    >
                      Tryb podstawowy
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoleEditorMode('advanced')}
                      className={`px-3 py-1.5 text-xs font-medium border-l border-[#D4D6DA] cursor-pointer ${
                        roleEditorMode === 'advanced'
                          ? 'bg-[#333333] text-white'
                          : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
                      }`}
                    >
                      Tryb zaawansowany
                    </button>
                  </div>
                </div>

                {/* Name & Description */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Nazwa roli *
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={!isDynamicRbacInitialized}
                      value={roleDraft.name}
                      onChange={(e) => setRoleDraft({ ...roleDraft, name: e.target.value })}
                      placeholder="np. Koordynator Serwisu i Floty"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Opis roli
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      disabled={!isDynamicRbacInitialized}
                      value={roleDraft.description}
                      onChange={(e) =>
                        setRoleDraft({ ...roleDraft, description: e.target.value })
                      }
                      placeholder="Zakres odpowiedzialności stanowiska..."
                      className={inputClass}
                    />
                  </div>
                </div>

                {/* Role Permissions Matrix */}
                {roleEditorMode === 'basic' ? (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                        1. Dostęp per moduł (Brak dostępu / Tylko odczyt / Odczyt i edycja)
                      </p>
                      <div className="space-y-2">
                        {MODULE_CATALOG.map((mod) => {
                          const level = getModuleAccessLevelFromPermissions(
                            roleDraftSet,
                            mod.key
                          );
                          return (
                            <div
                              key={mod.key}
                              className="p-3 bg-white border border-[#E4E5E7] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#1D1E20]">{mod.label}</p>
                                <p className="text-[11px] text-[#4B5563]">{mod.description}</p>
                              </div>
                              <div className="inline-flex rounded border border-[#D4D6DA] overflow-hidden shrink-0">
                                {(
                                  [
                                    { val: 'none' as ModuleAccessLevel, label: 'Brak dostępu' },
                                    { val: 'read' as ModuleAccessLevel, label: 'Tylko odczyt' },
                                    { val: 'write' as ModuleAccessLevel, label: 'Odczyt i edycja' },
                                  ] as const
                                ).map((opt, idx) => (
                                  <button
                                    key={opt.val}
                                    type="button"
                                    disabled={!isDynamicRbacInitialized}
                                    onClick={() => handleSetRoleModuleLevel(mod.key, opt.val)}
                                    className={`px-2.5 py-1.5 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                      idx > 0 ? 'border-l border-[#D4D6DA]' : ''
                                    } ${
                                      level === opt.val
                                        ? opt.val === 'none'
                                          ? 'bg-[#333333] text-white'
                                          : opt.val === 'read'
                                            ? 'bg-[#1D1E20] text-white'
                                            : 'bg-[#E22322] text-white'
                                        : 'bg-white text-[#4B5563] hover:bg-[#F6F6F7]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          2. Rozdzielone obszary finansowe
                        </p>
                        <div className="space-y-1.5">
                          {FINANCIAL_PERMISSION_KEYS.map((key) => {
                            const checked = roleDraftSet.has(key);
                            return (
                              <label
                                key={key}
                                className="flex items-start gap-2 p-2.5 bg-white border border-[#E4E5E7] rounded cursor-pointer text-xs"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isDynamicRbacInitialized}
                                  checked={checked}
                                  onChange={() => toggleRolePermission(key)}
                                  className="mt-0.5 accent-[#E22322]"
                                />
                                <span>{getPermissionLabel(key)}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          3. Operacje wrażliwe i administracja
                        </p>
                        <div className="space-y-1.5">
                          {[...OPERATION_PERMISSION_KEYS, ...ADMIN_PERMISSION_KEYS].map((key) => {
                            const checked = roleDraftSet.has(key);
                            return (
                              <label
                                key={key}
                                className="flex items-start gap-2 p-2.5 bg-white border border-[#E4E5E7] rounded cursor-pointer text-xs"
                              >
                                <input
                                  type="checkbox"
                                  disabled={!isDynamicRbacInitialized}
                                  checked={checked}
                                  onChange={() => toggleRolePermission(key)}
                                  className="mt-0.5 accent-[#E22322]"
                                />
                                <span>{getPermissionLabel(key)}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Advanced per-module CRUD+Export + Special Ops grid */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                        Szczegółowa macierz akcji per moduł (Odczyt, Tworzenie, Edycja, Usuwanie, Eksport)
                      </p>
                      <div className="bg-white border border-[#E4E5E7] rounded-md overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#F6F6F7] border-b border-[#E4E5E7] text-[11px] font-semibold text-[#4B5563]">
                              <th className="py-2 px-3">Moduł</th>
                              {MODULE_ACTIONS.map((a) => (
                                <th key={a} className="py-2 px-2 text-center">
                                  {ACTION_LABELS_PL[a]}
                                </th>
                              ))}
                              <th className="py-2 px-3">Operacje specjalne</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#ECEEF1]">
                            {MODULE_CATALOG.map((mod) => (
                              <tr key={mod.key} className="hover:bg-[#FAFAFB]">
                                <td className="py-2.5 px-3 font-semibold text-[#1D1E20] whitespace-nowrap">
                                  {mod.shortLabel}
                                </td>
                                {MODULE_ACTIONS.map((action: ModuleAction) => {
                                  const key = `${mod.key}.${action}` as ModulePermissionKey;
                                  return (
                                    <td key={key} className="py-2.5 px-2 text-center">
                                      <input
                                        type="checkbox"
                                        disabled={!isDynamicRbacInitialized}
                                        checked={roleDraftSet.has(key)}
                                        onChange={() => toggleRolePermission(key)}
                                        aria-label={`${mod.label} — ${ACTION_LABELS_PL[action]}`}
                                        className="w-4 h-4 accent-[#E22322] cursor-pointer"
                                      />
                                    </td>
                                  );
                                })}
                                <td className="py-2.5 px-3 space-y-1">
                                  {mod.specialOps.length === 0 ? (
                                    <span className="text-[#9CA3AF]">—</span>
                                  ) : (
                                    mod.specialOps.map((op) => (
                                      <label
                                        key={op}
                                        className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          disabled={!isDynamicRbacInitialized}
                                          checked={roleDraftSet.has(op)}
                                          onChange={() => toggleRolePermission(op)}
                                          className="accent-[#E22322]"
                                        />
                                        <span>{getPermissionLabel(op)}</span>
                                      </label>
                                    ))
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Financial & Admin categories */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          Finanse (5 niezależnych obszarów)
                        </p>
                        <div className="space-y-1.5">
                          {FINANCIAL_PERMISSION_KEYS.map((key) => (
                            <label
                              key={key}
                              className="flex items-start gap-2 p-2.5 bg-white border border-[#E4E5E7] rounded cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                disabled={!isDynamicRbacInitialized}
                                checked={roleDraftSet.has(key)}
                                onChange={() => toggleRolePermission(key)}
                                className="mt-0.5 accent-[#E22322]"
                              />
                              <span>{getPermissionLabel(key)}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
                          Administracja systemem
                        </p>
                        <div className="space-y-1.5">
                          {ADMIN_PERMISSION_KEYS.map((key) => (
                            <label
                              key={key}
                              className="flex items-start gap-2 p-2.5 bg-white border border-[#E4E5E7] rounded cursor-pointer text-xs"
                            >
                              <input
                                type="checkbox"
                                disabled={!isDynamicRbacInitialized}
                                checked={roleDraftSet.has(key)}
                                onChange={() => toggleRolePermission(key)}
                                className="mt-0.5 accent-[#E22322]"
                              />
                              <span>{getPermissionLabel(key)}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Role Action Buttons */}
                <div className="pt-4 border-t border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isCreatingRole && selectedRole && (
                      <>
                        <button
                          type="button"
                          disabled={!isDynamicRbacInitialized || busyRoleAction}
                          onClick={() => {
                            setDuplicateTarget(selectedRole);
                            setDuplicateName(`${selectedRole.name} (kopia)`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Kopiuj rolę
                        </button>
                        {!selectedRole.isSystemAdmin && (
                          <button
                            type="button"
                            disabled={!isDynamicRbacInitialized || busyRoleAction}
                            onClick={() => handleRequestArchiveOrRestoreRole(selectedRole)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 rounded cursor-pointer"
                          >
                            {selectedRole.archived ? (
                              <>
                                <ArchiveRestore className="w-3.5 h-3.5" />
                                Przywróć
                              </>
                            ) : (
                              <>
                                <Archive className="w-3.5 h-3.5" />
                                Archiwizuj
                              </>
                            )}
                          </button>
                        )}
                      </>
                    )}
                    {isCreatingRole && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreatingRole(false);
                          setLoadedRoleKey(null);
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#D4D6DA] rounded cursor-pointer"
                      >
                        Anuluj tworzenie
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!isDynamicRbacInitialized || busyRoleAction}
                    onClick={handleSaveRoleWithPreview}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-45 rounded-md cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {isCreatingRole
                      ? 'Utwórz rolę'
                      : 'Sprawdź konsekwencje i zapisz rolę'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 3: HISTORIA ZMIAN RBAC                                   */}
          {/* ================================================================ */}
          {subTab === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <SearchInput
                  value={historySearch}
                  onChange={setHistorySearch}
                  placeholder="Szukaj po administratorze, celu lub opisie..."
                  ariaLabel="Szukaj w historii RBAC"
                  className="flex-1"
                />
                <select
                  value={historyFilter}
                  onChange={(e) => setHistoryFilter(e.target.value as 'all' | RbacAuditAction)}
                  className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                >
                  <option value="all">Wszystkie zdarzenia RBAC</option>
                  {(Object.keys(AUDIT_ACTION_LABELS) as RbacAuditAction[]).map((k) => (
                    <option key={k} value={k}>
                      {AUDIT_ACTION_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              {filteredRbacHistory.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="Brak wpisów historii zmian RBAC"
                  description="Wszystkie zmiany ról, wyjątków pracowników oraz odtworzenia kopii zapasowych są zapisywane w tym niemodyfikowalnym rejestrze."
                />
              ) : (
                <div className="border border-[#E4E5E7] rounded-md divide-y divide-[#ECEEF1]">
                  {filteredRbacHistory.map((log) => (
                    <div
                      key={log.id}
                      className="p-3.5 bg-white hover:bg-[#FAFAFB] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge
                            label={AUDIT_ACTION_LABELS[log.action] || log.action}
                            tone={
                              log.action === 'member_deleted' ||
                              log.action === 'member_revoked' ||
                              log.action === 'role_archived'
                                ? 'danger'
                                : log.action === 'backup_restored'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          />
                          <span className="font-semibold text-[#1D1E20]">{log.targetLabel}</span>
                        </div>
                        <p className="text-[#374151]">{log.summary}</p>
                        <p className="text-[11px] text-[#4B5563]">
                          Wykonał: <span className="font-medium text-[#1D1E20]">{log.actorName}</span>{' '}
                          (<span className="font-mono">{log.actorEmail}</span>)
                        </p>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
                        {typeof log.createdAt === 'string'
                          ? log.createdAt
                          : log.createdAt && typeof log.createdAt.toDate === 'function'
                            ? log.createdAt.toDate().toLocaleString('pl-PL')
                            : 'Przed chwilą'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* SUB-TAB 4: BACKUP I ODTWARZANIE JSON (DRY-RUN)                   */}
          {/* ================================================================ */}
          {subTab === 'backup' && canManageRoles && canManageTeam && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 border border-[#E4E5E7] rounded-md bg-[#FAFAFB] space-y-3">
                  <h3 className="text-xs font-bold text-[#1D1E20]">
                    1. Eksport pełnej konfiguracji RBAC (JSON)
                  </h3>
                  <p className="text-xs text-[#4B5563] leading-relaxed">
                    Pobiera zrzut wersji 3 zawierający wszystkie role, skompilowaną macierz uprawnień,
                    rejestr administratorów oraz pełną listę pracowników z wyjątkami.
                  </p>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#E22322]" />
                    Pobierz kopię RBAC (.json)
                  </button>
                </div>

                <div className="p-4 border border-[#E4E5E7] rounded-md bg-[#FAFAFB] space-y-3">
                  <h3 className="text-xs font-bold text-[#1D1E20]">
                    2. Weryfikacja i odtworzenie (Dry-Run)
                  </h3>
                  <p className="text-xs text-[#4B5563] leading-relaxed">
                    Wybierz plik kopii zapasowej <span className="font-mono">.json</span>. System
                    sprawdzi spójność schematu, obecność aktywnego administratora i pokaże raport zmian
                    przed zapisem.
                  </p>
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#333333] hover:bg-[#1D1E20] rounded-md cursor-pointer">
                    <FileUp className="w-3.5 h-3.5" />
                    Wybierz plik kopii (.json)
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleBackupFileSelected}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {backupError && (
                <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                  {backupError}
                </div>
              )}

              {validatedBackup && dryRunReport && (
                <div className="p-5 border border-[#D4D6DA] rounded-md bg-white space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E4E5E7]">
                    <div>
                      <h4 className="text-sm font-bold text-[#1D1E20]">
                        Raport Dry-Run pliku: {backupFileName}
                      </h4>
                      <p className="text-xs text-[#4B5563]">
                        Eksportowano: {validatedBackup.snapshot.exportedAt} przez{' '}
                        <span className="font-mono">{validatedBackup.snapshot.exportedBy}</span> ·
                        Aktywni administratorzy po odtworzeniu:{' '}
                        <strong className="text-[#1D1E20]">{dryRunReport.activeAdminsAfterRestore}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setValidatedBackup(null);
                          setBackupFileName('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#D4D6DA] rounded cursor-pointer"
                      >
                        Anuluj
                      </button>
                      <button
                        type="button"
                        disabled={restoringBackup}
                        onClick={handleConfirmRestoreBackup}
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded cursor-pointer"
                      >
                        {restoringBackup ? 'Odtwarzanie...' : 'Przywróć z kopii'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded bg-[#FAFAFB] border border-[#E4E5E7]">
                      <p className="font-semibold text-[#1D1E20]">Role</p>
                      <p className="text-[#4B5563] mt-1">
                        Nowe: {dryRunReport.rolesAdded.length} · Zmienione:{' '}
                        {dryRunReport.rolesUpdated.length} · Spoza kopii:{' '}
                        {dryRunReport.rolesArchivedOrRemoved.length}
                      </p>
                    </div>
                    <div className="p-3 rounded bg-[#FAFAFB] border border-[#E4E5E7]">
                      <p className="font-semibold text-[#1D1E20]">Pracownicy</p>
                      <p className="text-[#4B5563] mt-1">
                        Nowi: {dryRunReport.membersAdded.length} · Zmienieni:{' '}
                        {dryRunReport.membersUpdated.length} · Brak w kopii:{' '}
                        {dryRunReport.membersRemoved.length}
                      </p>
                    </div>
                    <div className="p-3 rounded bg-[#FAFAFB] border border-[#E4E5E7]">
                      <p className="font-semibold text-[#1D1E20]">Wpływ na dostęp</p>
                      <p className="text-[#4B5563] mt-1">
                        Osób ze zmianą uprawnień: {dryRunReport.consequenceDiffs.length}
                      </p>
                    </div>
                  </div>

                  {dryRunReport.consequenceDiffs.length > 0 && (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {dryRunReport.consequenceDiffs.map((diff) => (
                        <div
                          key={diff.memberId}
                          className="p-2.5 rounded border border-[#E4E5E7] text-xs space-y-1"
                        >
                          <p className="font-semibold text-[#1D1E20]">
                            {diff.displayName} ({diff.email})
                          </p>
                          {diff.gained.length > 0 && (
                            <p className="text-[#047857]">
                              + Zyska ({diff.gained.length}):{' '}
                              {diff.gained.slice(0, 5).map(getPermissionLabel).join(', ')}
                              {diff.gained.length > 5 ? '…' : ''}
                            </p>
                          )}
                          {diff.lost.length > 0 && (
                            <p className="text-[#B91C1C]">
                              − Utraci ({diff.lost.length}):{' '}
                              {diff.lost.slice(0, 5).map(getPermissionLabel).join(', ')}
                              {diff.lost.length > 5 ? '…' : ''}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Pre-save Consequence Preview Modal */}
      {pendingConsequence && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white border border-[#E4E5E7] rounded-lg shadow-xl overflow-hidden">
            <div className="p-5 border-b border-[#E4E5E7] flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                  {pendingConsequence.title}
                </h3>
                <p className="text-xs text-[#4B5563] mt-1">{pendingConsequence.description}</p>
              </div>
            </div>

            <div className="p-5 max-h-80 overflow-y-auto space-y-3 bg-[#FAFAFB]">
              {pendingConsequence.diffs.length === 0 ? (
                <p className="text-xs text-[#4B5563]">
                  Brak różnic w efektywnych uprawnieniach istniejących pracowników.
                </p>
              ) : (
                pendingConsequence.diffs.map((diff) => (
                  <div
                    key={diff.memberId}
                    className="p-3 bg-white border border-[#E4E5E7] rounded-md text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#1D1E20]">
                        {diff.displayName}{' '}
                        <span className="font-mono font-normal text-[#4B5563]">({diff.email})</span>
                      </span>
                      {diff.gainedAdmin && (
                        <StatusBadge label="Otrzyma status Admina" tone="warning" />
                      )}
                      {diff.lostAdmin && (
                        <StatusBadge label="Utraci status Admina" tone="danger" />
                      )}
                    </div>
                    {diff.gained.length > 0 && (
                      <p className="text-[#047857]">
                        <strong>+ Zyska ({diff.gained.length}):</strong>{' '}
                        {diff.gained.map(getPermissionLabel).join(', ')}
                      </p>
                    )}
                    {diff.lost.length > 0 && (
                      <p className="text-[#B91C1C]">
                        <strong>− Utraci ({diff.lost.length}):</strong>{' '}
                        {diff.lost.map(getPermissionLabel).join(', ')}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-[#E4E5E7] flex items-center justify-end gap-2 bg-white">
              <button
                type="button"
                disabled={executingPending}
                onClick={() => setPendingConsequence(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={executingPending}
                onClick={async () => {
                  setExecutingPending(true);
                  setGlobalError(null);
                  try {
                    await pendingConsequence.onConfirm();
                    setPendingConsequence(null);
                  } catch (err) {
                    setGlobalError(
                      err instanceof Error ? err.message : 'Operacja nie powiodła się.'
                    );
                    setPendingConsequence(null);
                  } finally {
                    setExecutingPending(false);
                  }
                }}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-md cursor-pointer disabled:opacity-50 ${
                  pendingConsequence.variant === 'danger'
                    ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                    : 'bg-[#E22322] hover:bg-[#C61D1C]'
                }`}
              >
                {executingPending ? 'Zapisywanie...' : pendingConsequence.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Role Modal */}
      {duplicateTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDuplicateRole}
            className="w-full max-w-md bg-white border border-[#E4E5E7] rounded-lg shadow-xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-[#1D1E20]">
                Kopiuj rolę: {duplicateTarget.name}
              </h3>
              <p className="text-xs text-[#4B5563] mt-1">
                Skopiowanych zostanie {duplicateTarget.permissions.length} uprawnień jako nowa
                samodzielna rola.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">
                Nazwa nowej roli *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={duplicateName}
                onChange={(e) => setDuplicateName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyRoleAction}
                onClick={() => setDuplicateTarget(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#D4D6DA] rounded cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="submit"
                disabled={busyRoleAction || !duplicateName.trim()}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded cursor-pointer"
              >
                Utwórz kopię
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Member Dialog */}
      <ConfirmDialog
        open={Boolean(deleteMemberTarget)}
        title="Usunąć pracownika z listy uprawnionych?"
        description={
          deleteMemberTarget
            ? `Czy na pewno usunąć konto „${deleteMemberTarget.email}” (${deleteMemberTarget.displayName})? Pracownik natychmiast utraci dostęp do systemu.`
            : ''
        }
        confirmLabel="Usuń konto"
        variant="danger"
        busy={Boolean(deleteMemberTarget && busyMemberId === deleteMemberTarget.id)}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => !busyMemberId && setDeleteMemberTarget(null)}
      />
    </div>
  );
}
