import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AuthorizedMember,
  DynamicRoleDefinition,
  PermissionKey,
  RbacAdminRegistry,
  RbacAuditAction,
  RbacAuditLogEntry,
  RbacRoleMatrix,
} from '../types/admin';
import type { ValidatedRbacBackup } from '../services/rbacBackupService';
import {
  buildAdminRegistryFromMembers,
  buildInitialDynamicRoleDefinitions,
  buildRoleMatrixFromRoles,
  MAX_ACTIVE_ROLES,
  MAX_ROLES_PER_USER,
  normalizeMemberRoles,
  sanitizeAnyPermissionKeys,
  sanitizePermissionKeys,
  slugifyRoleId,
} from '../utils/rbac';

function makeRbacLogId(prefix = 'rbac'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function resolveActorFields(user: User) {
  const actorEmail = (user.email || 'system@add.pl').trim().toLowerCase().slice(0, 160);
  const actorName = (user.displayName || actorEmail.split('@')[0] || 'Administrator ADD')
    .trim()
    .slice(0, 120);
  return { actorUid: user.uid, actorEmail, actorName };
}

type FirestoreTx = Parameters<Parameters<typeof runTransaction>[1]>[0];

async function loadLiveRolesInTx(params: {
  tx: FirestoreTx;
  matrix: RbacRoleMatrix | null;
  rolesState: readonly DynamicRoleDefinition[];
  excludeRoleId?: string;
}): Promise<DynamicRoleDefinition[]> {
  const { tx, matrix, rolesState, excludeRoleId } = params;
  const candidateIds = Array.from(
    new Set([
      ...(matrix?.activeRoleIds || []),
      ...rolesState.map((r) => r.id),
    ])
  ).filter((id) => id && id !== excludeRoleId);

  const snaps = await Promise.all(
    candidateIds.map((id) => tx.get(doc(db, 'roles', id)))
  );
  const out: DynamicRoleDefinition[] = [];
  for (const snap of snaps) {
    if (!snap.exists()) continue;
    out.push({
      id: snap.id,
      ...(snap.data() as Omit<DynamicRoleDefinition, 'id'>),
    });
  }
  return out;
}

async function loadLiveMembersInTx(params: {
  tx: FirestoreTx;
  registry: RbacAdminRegistry | null;
  membersState: readonly AuthorizedMember[];
}): Promise<AuthorizedMember[]> {
  const { tx, registry, membersState } = params;
  const candidateIds = Array.from(
    new Set([
      ...(registry?.activeAdminIds || []),
      ...membersState.map((m) => m.id),
    ])
  ).filter(Boolean);

  const snaps = await Promise.all(
    candidateIds.map((id) => tx.get(doc(db, 'authorizedMembers', id)))
  );
  const out: AuthorizedMember[] = [];
  for (const snap of snaps) {
    if (!snap.exists()) continue;
    out.push({
      id: snap.id,
      ...(snap.data() as Omit<AuthorizedMember, 'id'>),
    });
  }
  return out;
}

export function useRolesRegistry(params: {
  user: User | null;
  isAuthorized: boolean;
  canManageRoles: boolean;
  canManageTeam: boolean;
  canViewAudit: boolean;
  members: readonly AuthorizedMember[];
}) {
  const { user, isAuthorized, canManageRoles, canManageTeam, canViewAudit, members } = params;
  const [roles, setRoles] = useState<DynamicRoleDefinition[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<RbacRoleMatrix | null>(null);
  const [adminRegistry, setAdminRegistry] = useState<RbacAdminRegistry | null>(null);
  const [rbacAuditLogs, setRbacAuditLogs] = useState<RbacAuditLogEntry[]>([]);
  const [loadingRoles, setLoadingRoles] = useState(false);

  // Subscribe to roleMatrix for all authorized workspace members (realtime permission updates)
  useEffect(() => {
    if (!isAuthorized) {
      setRoleMatrix(null);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'rbacConfig', 'roleMatrix'),
      (snap) => {
        if (snap.exists()) {
          setRoleMatrix(snap.data() as RbacRoleMatrix);
        } else {
          setRoleMatrix(null);
        }
      },
      (err) => {
        console.warn('roleMatrix subscription error:', err);
      }
    );

    return () => unsub();
  }, [isAuthorized]);

  // Subscribe to full roles catalog & adminRegistry for team/role managers
  useEffect(() => {
    if (!isAuthorized || (!canManageRoles && !canManageTeam)) {
      setRoles([]);
      setAdminRegistry(null);
      setLoadingRoles(false);
      return;
    }

    setLoadingRoles(true);
    const unsubRoles = onSnapshot(
      collection(db, 'roles'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DynamicRoleDefinition, 'id'>),
        }));
        list.sort((a, b) => {
          if (a.archived !== b.archived) return a.archived ? 1 : -1;
          if (a.isSystemAdmin !== b.isSystemAdmin) return a.isSystemAdmin ? -1 : 1;
          return a.name.localeCompare(b.name, 'pl');
        });
        setRoles(list);
        setLoadingRoles(false);
      },
      (err) => {
        setLoadingRoles(false);
        handleFirestoreError(err, OperationType.LIST, 'roles');
      }
    );

    const unsubRegistry = onSnapshot(
      doc(db, 'rbacConfig', 'adminRegistry'),
      (snap) => {
        setAdminRegistry(snap.exists() ? (snap.data() as RbacAdminRegistry) : null);
      },
      (err) => {
        console.warn('adminRegistry subscription error:', err);
      }
    );

    return () => {
      unsubRoles();
      unsubRegistry();
    };
  }, [isAuthorized, canManageRoles, canManageTeam]);

  // Subscribe to immutable RBAC audit log for audit/role managers
  useEffect(() => {
    if (!isAuthorized || (!canManageRoles && !canViewAudit && !canManageTeam)) {
      setRbacAuditLogs([]);
      return;
    }

    const q = query(
      collection(db, 'rbacAuditLogs'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRbacAuditLogs(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RbacAuditLogEntry, 'id'>),
          }))
        );
      },
      (err) => {
        console.warn('rbacAuditLogs subscription error:', err);
      }
    );

    return () => unsub();
  }, [isAuthorized, canManageRoles, canViewAudit, canManageTeam]);

  const initializeDynamicRbac = useCallback(async () => {
    if (!user || !canManageRoles) {
      throw new Error('Brak uprawnień do inicjalizacji dynamicznego RBAC.');
    }

    const templates = buildInitialDynamicRoleDefinitions(user.uid);
    const actor = resolveActorFields(user);
    const logId = makeRbacLogId('init');

    await runTransaction(db, async (tx) => {
      const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
      const registryRef = doc(db, 'rbacConfig', 'adminRegistry');
      const [matrixSnap, registrySnap, ...templateSnaps] = await Promise.all([
        tx.get(matrixRef),
        tx.get(registryRef),
        ...templates.map((tpl) => tx.get(doc(db, 'roles', tpl.id))),
      ]);
      const existingMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
      if (existingMatrix?.initialized) {
        throw new Error('Dynamiczny RBAC został już zainicjalizowany.');
      }
      const existingReg = registrySnap.exists()
        ? (registrySnap.data() as RbacAdminRegistry)
        : null;

      const liveMembers = await loadLiveMembersInTx({
        tx,
        registry: existingReg,
        membersState: members,
      });

      const matrix = buildRoleMatrixFromRoles(templates, existingMatrix?.revision || 0, user.uid);
      const computedRegistry = buildAdminRegistryFromMembers(
        liveMembers,
        matrix,
        existingReg?.revision || 0,
        user.uid
      );
      if (computedRegistry.activeAdminIds.length < 1) {
        throw new Error(
          'Przed włączeniem dynamicznego RBAC dodaj co najmniej jednego aktywnego regularnego administratora na liście pracowników (niezależnie od kont awaryjnych).'
        );
      }

      templates.forEach((tpl, idx) => {
        const existingRoleSnap = templateSnaps[idx];
        const roleRef = doc(db, 'roles', tpl.id);
        if (existingRoleSnap?.exists()) {
          const prev = existingRoleSnap.data() as Omit<DynamicRoleDefinition, 'id'>;
          tx.update(roleRef, {
            name: tpl.name,
            description: tpl.description,
            permissions: tpl.permissions,
            archived: false,
            version: (prev.version || 1) + 1,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(roleRef, {
            ...tpl,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });

      tx.set(matrixRef, {
        ...matrix,
        updatedAt: serverTimestamp(),
      });

      tx.set(registryRef, {
        ...computedRegistry,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'rbacAuditLogs', logId), {
        ...actor,
        action: 'rbac_initialized' satisfies RbacAuditAction,
        targetType: 'system',
        targetId: 'roleMatrix',
        targetLabel: 'Dynamiczny RBAC (Etap 3)',
        summary: `Zainicjalizowano dynamiczny RBAC z ${templates.length} rolami bazowymi i ${computedRegistry.activeAdminIds.length} aktywnymi administratorami.`,
        createdAt: serverTimestamp(),
      });
    });
  }, [user, canManageRoles, members]);

  const createRole = useCallback(
    async (input: {
      id?: string;
      name: string;
      description: string;
      permissions: PermissionKey[];
      isSystemAdmin?: boolean;
    }) => {
      if (!user || !canManageRoles) {
        throw new Error('Brak uprawnień do tworzenia ról.');
      }
      const cleanName = input.name.trim().slice(0, 80);
      if (!cleanName) throw new Error('Podaj nazwę nowej roli.');
      const roleId = (input.id ? slugifyRoleId(input.id) : slugifyRoleId(cleanName)).slice(0, 64);
      const perms = sanitizePermissionKeys(input.permissions);
      const actor = resolveActorFields(user);

      await runTransaction(db, async (tx) => {
        const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
        const roleRef = doc(db, 'roles', roleId);
        const [matrixSnap, roleSnap] = await Promise.all([tx.get(matrixRef), tx.get(roleRef)]);

        if (roleSnap.exists()) {
          throw new Error(`Rola o identyfikatorze "${roleId}" już istnieje.`);
        }

        const currentMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
        if (!currentMatrix?.initialized) {
          throw new Error('Najpierw zainicjalizuj dynamiczną macierz RBAC.');
        }
        if ((currentMatrix.activeRoleIds || []).length >= MAX_ACTIVE_ROLES) {
          throw new Error(`Osiągnięto maksymalny limit aktywnych ról (${MAX_ACTIVE_ROLES}).`);
        }

        // Read all existing active roles in transaction BEFORE writes
        const liveRoles = await loadLiveRolesInTx({
          tx,
          matrix: currentMatrix,
          rolesState: roles,
          excludeRoleId: roleId,
        });

        const newRole: DynamicRoleDefinition = {
          id: roleId,
          name: cleanName,
          description: input.description.trim().slice(0, 300),
          permissions: perms,
          isSystemAdmin: Boolean(input.isSystemAdmin),
          isSystemTemplate: false,
          archived: false,
          version: 1,
          createdBy: user.uid,
          updatedBy: user.uid,
        };

        const mergedRoles: DynamicRoleDefinition[] = [...liveRoles, newRole];
        const nextMatrix = buildRoleMatrixFromRoles(
          mergedRoles,
          currentMatrix.revision,
          user.uid
        );

        tx.set(roleRef, {
          ...newRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(matrixRef, {
          ...nextMatrix,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('role_create')), {
          ...actor,
          action: 'role_created' satisfies RbacAuditAction,
          targetType: 'role',
          targetId: roleId,
          targetLabel: cleanName,
          summary: `Utworzono rolę "${cleanName}" (${perms.length} uprawnień).`,
          afterSnapshot: { name: cleanName, permissions: perms },
          createdAt: serverTimestamp(),
        });
      });

      return roleId;
    },
    [user, canManageRoles, roles]
  );

  const updateRole = useCallback(
    async (input: {
      roleId: string;
      name: string;
      description: string;
      permissions: PermissionKey[];
      expectedVersion: number;
      expectedMatrixRevision: number;
    }) => {
      if (!user || !canManageRoles) {
        throw new Error('Brak uprawnień do edycji ról.');
      }
      const cleanName = input.name.trim().slice(0, 80);
      if (!cleanName) throw new Error('Nazwa roli nie może być pusta.');
      const perms = sanitizePermissionKeys(input.permissions);
      const actor = resolveActorFields(user);

      await runTransaction(db, async (tx) => {
        const roleRef = doc(db, 'roles', input.roleId);
        const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
        const registryRef = doc(db, 'rbacConfig', 'adminRegistry');

        const [roleSnap, matrixSnap, registrySnap] = await Promise.all([
          tx.get(roleRef),
          tx.get(matrixRef),
          tx.get(registryRef),
        ]);

        if (!roleSnap.exists()) {
          throw new Error('Rola nie istnieje lub została usunięta.');
        }
        const existingRole = {
          id: roleSnap.id,
          ...(roleSnap.data() as Omit<DynamicRoleDefinition, 'id'>),
        };
        if (existingRole.version !== input.expectedVersion) {
          throw new Error(
            'Konflikt współbieżnej edycji: rola została zmodyfikowana przez innego administratora. Odśwież widok i spróbuj ponownie.'
          );
        }

        const existingMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
        if (!existingMatrix?.initialized) {
          throw new Error('Dynamiczna macierz RBAC nie jest zainicjalizowana.');
        }
        if (existingMatrix.revision !== input.expectedMatrixRevision) {
          throw new Error(
            'Konflikt wersji macierzy RBAC: inny administrator zapisał zmiany w rolach. Odśwież dane i ponów zapis.'
          );
        }

        if (existingRole.isSystemAdmin) {
          if (!perms.includes('admin.manage_roles') || !perms.includes('admin.manage_team')) {
            throw new Error(
              'Chroniona rola administratora systemowego musi zachować uprawnienia zarządzania rolami i zespołem.'
            );
          }
        }

        const existingReg = registrySnap.exists()
          ? (registrySnap.data() as RbacAdminRegistry)
          : null;

        // Read live roles and candidate members inside transaction BEFORE writes
        const [liveOtherRoles, liveMembers] = await Promise.all([
          loadLiveRolesInTx({
            tx,
            matrix: existingMatrix,
            rolesState: roles,
            excludeRoleId: input.roleId,
          }),
          loadLiveMembersInTx({
            tx,
            registry: existingReg,
            membersState: members,
          }),
        ]);

        const updatedRole: DynamicRoleDefinition = {
          ...existingRole,
          name: cleanName,
          description: input.description.trim().slice(0, 300),
          permissions: perms,
          version: existingRole.version + 1,
          updatedBy: user.uid,
        };

        const mergedRoles = [...liveOtherRoles, updatedRole];
        const nextMatrix = buildRoleMatrixFromRoles(
          mergedRoles,
          existingMatrix.revision,
          user.uid
        );
        const nextRegistry = buildAdminRegistryFromMembers(
          liveMembers,
          nextMatrix,
          existingReg?.revision || 0,
          user.uid
        );

        if (nextRegistry.activeAdminIds.length < 1) {
          throw new Error(
            'Operacja zablokowana: modyfikacja tej roli pozbawiłaby system ostatniego aktywnego regularnego administratora.'
          );
        }

        tx.update(roleRef, {
          name: updatedRole.name,
          description: updatedRole.description,
          permissions: updatedRole.permissions,
          version: updatedRole.version,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        tx.set(matrixRef, {
          ...nextMatrix,
          updatedAt: serverTimestamp(),
        });
        tx.set(registryRef, {
          ...nextRegistry,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('role_upd')), {
          ...actor,
          action: 'role_updated' satisfies RbacAuditAction,
          targetType: 'role',
          targetId: input.roleId,
          targetLabel: updatedRole.name,
          summary: `Zaktualizowano rolę "${updatedRole.name}" (v${updatedRole.version}, ${perms.length} uprawnień).`,
          beforeSnapshot: {
            name: existingRole.name,
            permissions: existingRole.permissions,
          },
          afterSnapshot: {
            name: updatedRole.name,
            permissions: updatedRole.permissions,
          },
          createdAt: serverTimestamp(),
        });
      });
    },
    [user, canManageRoles, roles, members]
  );

  const duplicateRole = useCallback(
    async (sourceRole: DynamicRoleDefinition, newName: string) => {
      if (!user || !canManageRoles) {
        throw new Error('Brak uprawnień do kopiowania ról.');
      }
      const cleanName = newName.trim().slice(0, 80);
      if (!cleanName) throw new Error('Podaj nazwę skopiowanej roli.');
      const uniqueSuffix = Date.now().toString(36).slice(-4);
      const baseSlug = slugifyRoleId(cleanName);
      const roleId = roles.some((r) => r.id === baseSlug)
        ? `${baseSlug.slice(0, 34)}_${uniqueSuffix}`
        : baseSlug;

      return createRole({
        id: roleId,
        name: cleanName,
        description: sourceRole.description
          ? `${sourceRole.description} (kopia)`
          : `Kopia roli ${sourceRole.name}`,
        permissions: sanitizePermissionKeys(sourceRole.permissions),
        isSystemAdmin: false,
      });
    },
    [user, canManageRoles, roles, createRole]
  );

  const setRoleArchived = useCallback(
    async (roleId: string, archived: boolean) => {
      if (!user || !canManageRoles) {
        throw new Error('Brak uprawnień do archiwizacji ról.');
      }
      const actor = resolveActorFields(user);

      await runTransaction(db, async (tx) => {
        const roleRef = doc(db, 'roles', roleId);
        const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
        const registryRef = doc(db, 'rbacConfig', 'adminRegistry');
        const [roleSnap, matrixSnap, registrySnap] = await Promise.all([
          tx.get(roleRef),
          tx.get(matrixRef),
          tx.get(registryRef),
        ]);

        if (!roleSnap.exists()) throw new Error('Nie znaleziono wskazanej roli.');
        const existingRole = {
          id: roleSnap.id,
          ...(roleSnap.data() as Omit<DynamicRoleDefinition, 'id'>),
        };
        if (archived && existingRole.isSystemAdmin) {
          throw new Error('Chroniona rola administratora systemowego nie może być zarchiwizowana.');
        }

        const existingMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
        if (!existingMatrix?.initialized) {
          throw new Error('Dynamiczna macierz RBAC nie jest zainicjalizowana.');
        }

        if (!archived && (existingMatrix.activeRoleIds || []).length >= MAX_ACTIVE_ROLES) {
          throw new Error(`Osiągnięto limit aktywnych ról (${MAX_ACTIVE_ROLES}).`);
        }

        const existingReg = registrySnap.exists()
          ? (registrySnap.data() as RbacAdminRegistry)
          : null;

        // Read live roles and candidate members inside transaction BEFORE writes
        const [liveOtherRoles, liveMembers] = await Promise.all([
          loadLiveRolesInTx({
            tx,
            matrix: existingMatrix,
            rolesState: roles,
            excludeRoleId: roleId,
          }),
          loadLiveMembersInTx({
            tx,
            registry: existingReg,
            membersState: members,
          }),
        ]);

        const updatedRole: DynamicRoleDefinition = {
          ...existingRole,
          archived,
          version: existingRole.version + 1,
          updatedBy: user.uid,
        };

        const mergedRoles = [...liveOtherRoles, updatedRole];
        const nextMatrix = buildRoleMatrixFromRoles(
          mergedRoles,
          existingMatrix.revision,
          user.uid
        );
        const nextRegistry = buildAdminRegistryFromMembers(
          liveMembers,
          nextMatrix,
          existingReg?.revision || 0,
          user.uid
        );

        if (nextRegistry.activeAdminIds.length < 1) {
          throw new Error(
            'Operacja zablokowana: po archiwizacji w systemie nie pozostałby żaden aktywny administrator.'
          );
        }

        tx.update(roleRef, {
          archived,
          version: updatedRole.version,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        tx.set(matrixRef, {
          ...nextMatrix,
          updatedAt: serverTimestamp(),
        });
        tx.set(registryRef, {
          ...nextRegistry,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('role_arch')), {
          ...actor,
          action: (archived ? 'role_archived' : 'role_restored') satisfies RbacAuditAction,
          targetType: 'role',
          targetId: roleId,
          targetLabel: existingRole.name,
          summary: `${archived ? 'Zarchiwizowano' : 'Przywrócono'} rolę "${existingRole.name}".`,
          createdAt: serverTimestamp(),
        });
      });
    },
    [user, canManageRoles, roles, members]
  );

  const restoreFromBackup = useCallback(
    async (validated: ValidatedRbacBackup) => {
      if (!user || !canManageRoles || !canManageTeam) {
        throw new Error('Przywracanie kopii wymaga pełnych uprawnień zarządzania rolami i zespołem.');
      }

      const actor = resolveActorFields(user);

      await runTransaction(db, async (tx) => {
        const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
        const registryRef = doc(db, 'rbacConfig', 'adminRegistry');

        const [matrixSnap, registrySnap, ...docSnaps] = await Promise.all([
          tx.get(matrixRef),
          tx.get(registryRef),
          ...validated.roles.map((r) => tx.get(doc(db, 'roles', r.id))),
          ...validated.members.map((m) => tx.get(doc(db, 'authorizedMembers', m.id))),
        ]);

        const liveMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
        const liveRegistry = registrySnap.exists()
          ? (registrySnap.data() as RbacAdminRegistry)
          : null;

        const roleSnaps = docSnaps.slice(0, validated.roles.length);
        const memberSnaps = docSnaps.slice(validated.roles.length);

        const effectiveRestoredRoles: DynamicRoleDefinition[] = validated.roles.map((r, idx) => {
          const snap = roleSnaps[idx];
          if (snap?.exists()) {
            const existingRole = snap.data() as Omit<DynamicRoleDefinition, 'id'>;
            return {
              ...r,
              isSystemAdmin: existingRole.isSystemAdmin,
              isSystemTemplate: existingRole.isSystemTemplate,
              version: (existingRole.version || 1) + 1,
              createdBy: existingRole.createdBy,
              updatedBy: user.uid,
            };
          }
          return {
            ...r,
            version: 1,
            createdBy: user.uid,
            updatedBy: user.uid,
          };
        });

        const normalizedMembers: AuthorizedMember[] = validated.members.map((m) => {
          const rolesList = normalizeMemberRoles({
            role: m.role,
            roles: m.roles,
            maxRoles: MAX_ROLES_PER_USER,
          });
          return {
            id: m.id,
            email: m.email.trim().toLowerCase(),
            displayName: m.displayName.trim().slice(0, 100) || m.email,
            role: rolesList[0] || 'member',
            roles: rolesList,
            grants: sanitizeAnyPermissionKeys(m.grants),
            denies: sanitizeAnyPermissionKeys(m.denies),
            status: m.status === 'revoked' ? 'revoked' : 'active',
            addedBy: m.addedBy || user.uid,
          };
        });

        const finalMatrix = buildRoleMatrixFromRoles(
          effectiveRestoredRoles,
          liveMatrix?.revision || 0,
          user.uid
        );
        const finalRegistry = buildAdminRegistryFromMembers(
          normalizedMembers,
          finalMatrix,
          liveRegistry?.revision || 0,
          user.uid
        );

        if (finalRegistry.activeAdminIds.length < 1) {
          throw new Error('Kopia nie zawiera ani jednego aktywnego regularnego administratora.');
        }

        effectiveRestoredRoles.forEach((r, idx) => {
          const snap = roleSnaps[idx];
          const roleRef = doc(db, 'roles', r.id);
          if (snap?.exists()) {
            tx.update(roleRef, {
              name: r.name,
              description: r.description,
              permissions: r.permissions,
              archived: r.archived,
              version: r.version,
              updatedBy: user.uid,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(roleRef, {
              ...r,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        });

        normalizedMembers.forEach((m, idx) => {
          const snap = memberSnaps[idx];
          const memberRef = doc(db, 'authorizedMembers', m.id);
          if (snap?.exists()) {
            tx.update(memberRef, {
              displayName: m.displayName,
              role: m.role,
              roles: m.roles,
              grants: m.grants,
              denies: m.denies,
              status: m.status,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(memberRef, {
              email: m.email,
              displayName: m.displayName,
              role: m.role,
              roles: m.roles,
              grants: m.grants,
              denies: m.denies,
              status: m.status,
              addedBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        });

        tx.set(matrixRef, {
          ...finalMatrix,
          updatedAt: serverTimestamp(),
        });
        tx.set(registryRef, {
          ...finalRegistry,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('restore')), {
          ...actor,
          action: 'backup_restored' satisfies RbacAuditAction,
          targetType: 'system',
          targetId: 'roleMatrix',
          targetLabel: 'Przywrócenie kopii RBAC',
          summary: `Przywrócono kopię RBAC (${validated.roles.length} ról, ${validated.members.length} kont pracowników).`,
          createdAt: serverTimestamp(),
        });
      });
    },
    [user, canManageRoles, canManageTeam]
  );

  return {
    roles,
    roleMatrix,
    adminRegistry,
    rbacAuditLogs,
    loadingRoles,
    isDynamicRbacInitialized: Boolean(roleMatrix?.initialized),
    initializeDynamicRbac,
    createRole,
    updateRole,
    duplicateRole,
    archiveRole: (roleId: string) => setRoleArchived(roleId, true),
    restoreRole: (roleId: string) => setRoleArchived(roleId, false),
    restoreFromBackup,
  };
}
