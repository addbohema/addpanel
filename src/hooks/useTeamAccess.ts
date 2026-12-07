import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordAuditEvent } from '../services/auditService';
import type {
  AnyPermissionKey,
  AuthorizedMember,
  AuthorizedMemberFormData,
  AuthorizedMemberRole,
  AuthorizedMemberStatus,
  RbacAdminRegistry,
  RbacAuditAction,
  RbacRoleMatrix,
  WorkspaceAccessStatus,
} from '../types/admin';
import {
  emailToMemberId,
  isBootstrappedAdminEmail,
  isGoogleLoginAllowedForEmail,
  RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED,
} from '../utils/adminUtils';
import {
  buildAdminRegistryFromMembers,
  formatRolesSummaryTag,
  getEffectivePermissions,
  getPrimaryRoleFromRoles,
  getRoleLabel,
  getRoleModulePermissions,
  getRoleShortTag,
  isMemberActiveAdmin,
  MAX_ROLES_PER_USER,
  normalizeMemberRole,
  normalizeMemberRoles,
  sanitizeAnyPermissionKeys,
  type EffectivePermissions,
  type RoleModulePermissions,
} from '../utils/rbac';

export {
  formatRolesSummaryTag,
  getEffectivePermissions,
  getRoleLabel,
  getRoleModulePermissions,
  getRoleShortTag,
  normalizeMemberRole,
  type EffectivePermissions,
  type RoleModulePermissions,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function makeRbacLogId(prefix = 'member'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function loadLiveCandidateMembersInTx(params: {
  tx: Parameters<Parameters<typeof runTransaction>[1]>[0];
  targetMemberId: string;
  membersState: readonly AuthorizedMember[];
  liveRegistry: RbacAdminRegistry | null;
}): Promise<Map<string, AuthorizedMember>> {
  const { tx, targetMemberId, membersState, liveRegistry } = params;
  const candidateIds = Array.from(
    new Set([
      ...(liveRegistry?.activeAdminIds || []),
      ...membersState.map((m) => m.id),
    ])
  ).filter((id) => id !== targetMemberId);

  const snaps = await Promise.all(
    candidateIds.map((id) => tx.get(doc(db, 'authorizedMembers', id)))
  );
  const liveMap = new Map<string, AuthorizedMember>();
  for (const snap of snaps) {
    if (!snap.exists()) continue;
    liveMap.set(snap.id, {
      id: snap.id,
      ...(snap.data() as Omit<AuthorizedMember, 'id'>),
    });
  }
  return liveMap;
}

export function useTeamAccess(
  user: User | null,
  authReady: boolean,
  authTick: number
) {
  const [accessStatus, setAccessStatus] = useState<WorkspaceAccessStatus>('loading');
  const [memberRole, setMemberRole] = useState<AuthorizedMemberRole>('member');
  const [memberRoles, setMemberRoles] = useState<AuthorizedMemberRole[]>(['member']);
  const [memberGrants, setMemberGrants] = useState<AnyPermissionKey[]>([]);
  const [memberDenies, setMemberDenies] = useState<AnyPermissionKey[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<RbacRoleMatrix | null>(null);
  const [isBootstrapped, setIsBootstrapped] = useState(false);
  const [members, setMembers] = useState<AuthorizedMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Check current user's workspace access
  useEffect(() => {
    if (!authReady) {
      setAccessStatus('loading');
      return;
    }

    if (!user) {
      setAccessStatus('signed_out');
      setIsBootstrapped(false);
      setMemberRole('member');
      setMemberRoles(['member']);
      setMemberGrants([]);
      setMemberDenies([]);
      setRoleMatrix(null);
      setMembers([]);
      return;
    }

    if (!user.emailVerified) {
      setAccessStatus('unverified_email');
      setIsBootstrapped(false);
      setMemberRole('member');
      setMemberRoles(['member']);
      setMemberGrants([]);
      setMemberDenies([]);
      setRoleMatrix(null);
      setMembers([]);
      return;
    }

    const normalizedEmail = (user.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      setAccessStatus('unauthorized');
      setIsBootstrapped(false);
      return;
    }

    const isBootstrap = isBootstrappedAdminEmail(normalizedEmail);
    let cancelled = false;
    let unsubSnapshot: (() => void) | null = null;
    setIsBootstrapped(false);
    setAccessStatus('loading');

    const startMemberSubscription = async () => {
      if (RESTRICT_GOOGLE_LOGIN_TO_BOOTSTRAPPED && !isGoogleLoginAllowedForEmail(normalizedEmail)) {
        let isGoogleProvider = false;
        try {
          const tokenRes = await user.getIdTokenResult();
          isGoogleProvider = tokenRes?.signInProvider === 'google.com';
        } catch {
          isGoogleProvider =
            user.providerData.length > 0 &&
            user.providerData.every((p) => p.providerId === 'google.com');
        }
        if (cancelled) return;
        if (isGoogleProvider) {
          setAccessStatus('unauthorized');
          setMemberRole('member');
          setMemberRoles(['member']);
          setMemberGrants([]);
          setMemberDenies([]);
          return;
        }
      }

      if (cancelled) return;
      const memberId = emailToMemberId(normalizedEmail);
      const memberRef = doc(db, 'authorizedMembers', memberId);

      unsubSnapshot = onSnapshot(
        memberRef,
        (snap) => {
          if (cancelled) return;
          if (snap.exists()) {
            const data = snap.data() as Omit<AuthorizedMember, 'id'>;
            if (data.status === 'active') {
              if (isBootstrap) {
                setIsBootstrapped(true);
                setAccessStatus('authorized');
                setMemberRole('admin');
                setMemberRoles(['admin']);
                setMemberGrants([]);
                setMemberDenies([]);
                return;
              }
              const resolvedRoles = normalizeMemberRoles({
                role: data.role,
                roles: data.roles,
                maxRoles: MAX_ROLES_PER_USER,
              });
              const primaryRole = getPrimaryRoleFromRoles(resolvedRoles);
              const grants = sanitizeAnyPermissionKeys(data.grants);
              const denies = sanitizeAnyPermissionKeys(data.denies);
              setIsBootstrapped(false);
              setAccessStatus('authorized');
              setMemberRole(primaryRole);
              setMemberRoles(resolvedRoles);
              setMemberGrants(grants);
              setMemberDenies(denies);
              return;
            }
            // status !== 'active' (e.g. 'revoked') blocks even bootstrap accounts
            setIsBootstrapped(false);
            setAccessStatus('unauthorized');
            setMemberRole('member');
            setMemberRoles(['member']);
            setMemberGrants([]);
            setMemberDenies([]);
            return;
          }

          if (isBootstrap) {
            setIsBootstrapped(true);
            setAccessStatus('authorized');
            setMemberRole('admin');
            setMemberRoles(['admin']);
            setMemberGrants([]);
            setMemberDenies([]);
            return;
          }

          setIsBootstrapped(false);
          setAccessStatus('unauthorized');
          setMemberRole('member');
          setMemberRoles(['member']);
          setMemberGrants([]);
          setMemberDenies([]);
        },
        (err) => {
          if (cancelled) return;
          console.error('Team access check failed:', err);
          setIsBootstrapped(false);
          setAccessStatus('unauthorized');
          setMemberRole('member');
          setMemberRoles(['member']);
          setMemberGrants([]);
          setMemberDenies([]);
        }
      );
    };

    void startMemberSubscription();

    return () => {
      cancelled = true;
      if (unsubSnapshot) unsubSnapshot();
    };
  }, [authReady, user, authTick]);

  // Live subscription to rbacConfig/roleMatrix for every authorized workspace member
  useEffect(() => {
    if (accessStatus !== 'authorized') {
      setRoleMatrix(null);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'rbacConfig', 'roleMatrix'),
      (snap) => {
        setRoleMatrix(snap.exists() ? (snap.data() as RbacRoleMatrix) : null);
      },
      (err) => {
        console.warn('roleMatrix live subscription error:', err);
      }
    );

    return () => unsub();
  }, [accessStatus]);

  const effectivePermissions = getEffectivePermissions({
    role: memberRole,
    roles: memberRoles,
    grants: memberGrants,
    denies: memberDenies,
    isBootstrappedAdmin: isBootstrapped,
    roleMatrix,
  });

  const canManageTeamOrRoles =
    effectivePermissions.canManageTeam || effectivePermissions.canManageRoles;
  const isAdmin = effectivePermissions.isEffectiveAdmin;

  // Subscribe to the full team allowlist when authorized to manage team or roles
  useEffect(() => {
    if (accessStatus !== 'authorized' || !canManageTeamOrRoles) {
      setMembers([]);
      setLoadingMembers(false);
      return;
    }

    setLoadingMembers(true);
    const unsub = onSnapshot(
      collection(db, 'authorizedMembers'),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuthorizedMember, 'id'>),
        }));
        list.sort((a, b) => a.email.localeCompare(b.email, 'pl'));
        setMembers(list);
        setLoadingMembers(false);
      },
      (err) => {
        setLoadingMembers(false);
        handleFirestoreError(err, OperationType.LIST, 'authorizedMembers');
      }
    );

    return () => unsub();
  }, [accessStatus, canManageTeamOrRoles]);

  const addAuthorizedMember = useCallback(
    async (form: AuthorizedMemberFormData) => {
      if (!user || !effectivePermissions.canManageTeam) {
        throw new Error('Brak uprawnień do zarządzania pracownikami.');
      }
      const normalizedEmail = form.email.trim().toLowerCase().slice(0, 120);
      if (!EMAIL_RE.test(normalizedEmail)) {
        throw new Error('Podaj poprawny firmowy adres e-mail.');
      }
      if (isBootstrappedAdminEmail(normalizedEmail)) {
        throw new Error('Konto awaryjne administratora ma już stały dostęp ratunkowy.');
      }
      if (Array.isArray(form.roles) && form.roles.length > MAX_ROLES_PER_USER) {
        throw new Error(`Można przypisać maksymalnie ${MAX_ROLES_PER_USER} ról na pracownika.`);
      }

      const displayName = (form.displayName.trim() || normalizedEmail.split('@')[0]).slice(0, 100);
      const roles = normalizeMemberRoles({
        role: form.role,
        roles: form.roles,
        maxRoles: MAX_ROLES_PER_USER,
      });
      const role: AuthorizedMemberRole = getPrimaryRoleFromRoles(roles);
      const grants = sanitizeAnyPermissionKeys(form.grants);
      const denies = sanitizeAnyPermissionKeys(form.denies);
      const memberId = emailToMemberId(normalizedEmail);
      const actorEmail = (user.email || 'admin@add.pl').trim().toLowerCase().slice(0, 160);
      const actorName = (user.displayName || actorEmail.split('@')[0] || 'Administrator')
        .trim()
        .slice(0, 120);

      try {
        let wasExisting = false;
        await runTransaction(db, async (tx) => {
          const ref = doc(db, 'authorizedMembers', memberId);
          const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
          const registryRef = doc(db, 'rbacConfig', 'adminRegistry');

          const [existingSnap, matrixSnap, registrySnap] = await Promise.all([
            tx.get(ref),
            tx.get(matrixRef),
            tx.get(registryRef),
          ]);

          wasExisting = existingSnap.exists();
          const liveMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
          const liveRegistry = registrySnap.exists()
            ? (registrySnap.data() as RbacAdminRegistry)
            : null;
          const existingMemberObj = existingSnap.exists()
            ? ({
                id: existingSnap.id,
                ...(existingSnap.data() as Omit<AuthorizedMember, 'id'>),
              } as AuthorizedMember)
            : null;

          // Fetch all candidate members inside the same transaction BEFORE any writes
          const liveMembersMap = await loadLiveCandidateMembersInTx({
            tx,
            targetMemberId: memberId,
            membersState: members,
            liveRegistry,
          });

          const updatedMemberObj: AuthorizedMember = {
            id: memberId,
            email: normalizedEmail,
            displayName,
            role,
            roles,
            grants,
            denies,
            status: 'active',
            addedBy: existingMemberObj?.addedBy || user.uid,
          };
          liveMembersMap.set(memberId, updatedMemberObj);

          const nextRegistry = buildAdminRegistryFromMembers(
            Array.from(liveMembersMap.values()),
            liveMatrix,
            liveRegistry?.revision || 0,
            user.uid
          );

          const wasTargetAdmin = existingMemberObj
            ? isMemberActiveAdmin(existingMemberObj, liveMatrix)
            : false;

          if (
            (liveRegistry || liveMatrix?.initialized || wasTargetAdmin) &&
            nextRegistry.activeAdminIds.length < 1
          ) {
            throw new Error(
              'Operacja zablokowana: w systemie musi pozostać co najmniej jeden aktywny regularny administrator.'
            );
          }

          if (existingSnap.exists()) {
            tx.update(ref, {
              displayName,
              role,
              roles,
              grants,
              denies,
              status: 'active',
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(ref, {
              email: normalizedEmail,
              displayName,
              role,
              roles,
              grants,
              denies,
              status: 'active',
              addedBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          if (liveRegistry || liveMatrix?.initialized || nextRegistry.activeAdminIds.length > 0) {
            tx.set(registryRef, {
              ...nextRegistry,
              updatedAt: serverTimestamp(),
            });
          }

          tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('member')), {
            actorUid: user.uid,
            actorEmail,
            actorName,
            action: (existingSnap.exists() ? 'member_updated' : 'member_created') satisfies RbacAuditAction,
            targetType: 'member',
            targetId: memberId,
            targetLabel: normalizedEmail,
            summary: `${existingSnap.exists() ? 'Zaktualizowano' : 'Dodano'} konto ${displayName} (${normalizedEmail}) — role: ${formatRolesSummaryTag(roles, liveMatrix?.roleNames)}.`,
            afterSnapshot: { roles, grants, denies, status: 'active' },
            createdAt: serverTimestamp(),
          });
        });

        recordAuditEvent(user, {
          module: 'team',
          action: wasExisting ? 'update' : 'create',
          entityId: memberId,
          entityLabel: normalizedEmail,
          summary: `${wasExisting ? 'Zaktualizowano' : 'Dodano'} dostęp pracownika ${displayName} (${normalizedEmail}) — role: ${formatRolesSummaryTag(roles, roleMatrix?.roleNames)}.`,
        });
      } catch (err) {
        if (err instanceof Error && err.message.includes('Operacja zablokowana')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `authorizedMembers/${memberId}`);
      }
    },
    [user, effectivePermissions.canManageTeam, members, roleMatrix]
  );

  const updateAuthorizedMember = useCallback(
    async (
      memberId: string,
      patch: {
        displayName?: string;
        role?: AuthorizedMemberRole;
        roles?: AuthorizedMemberRole[];
        grants?: AnyPermissionKey[];
        denies?: AnyPermissionKey[];
        status?: AuthorizedMemberStatus;
      }
    ) => {
      if (!user || !effectivePermissions.canManageTeam) {
        throw new Error('Brak uprawnień do zmiany uprawnień pracowników.');
      }
      if (Array.isArray(patch.roles) && patch.roles.length > MAX_ROLES_PER_USER) {
        throw new Error(`Można przypisać maksymalnie ${MAX_ROLES_PER_USER} ról na pracownika.`);
      }

      const actorEmail = (user.email || 'admin@add.pl').trim().toLowerCase().slice(0, 160);
      const actorName = (user.displayName || actorEmail.split('@')[0] || 'Administrator')
        .trim()
        .slice(0, 120);

      try {
        let label = memberId;
        let summaryChanges: string[] = [];

        await runTransaction(db, async (tx) => {
          const memberRef = doc(db, 'authorizedMembers', memberId);
          const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
          const registryRef = doc(db, 'rbacConfig', 'adminRegistry');

          const [memberSnap, matrixSnap, registrySnap] = await Promise.all([
            tx.get(memberRef),
            tx.get(matrixRef),
            tx.get(registryRef),
          ]);

          if (!memberSnap.exists()) {
            throw new Error('Nie znaleziono konta pracownika.');
          }
          const currentMember = {
            id: memberSnap.id,
            ...(memberSnap.data() as Omit<AuthorizedMember, 'id'>),
          };
          label = currentMember.email || memberId;

          const liveMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
          const liveRegistry = registrySnap.exists()
            ? (registrySnap.data() as RbacAdminRegistry)
            : null;

          // Fetch all candidate members inside the transaction BEFORE writes so concurrent edits serialize cleanly
          const liveMembersMap = await loadLiveCandidateMembersInTx({
            tx,
            targetMemberId: memberId,
            membersState: members,
            liveRegistry,
          });

          const payload: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          const updatedObj: AuthorizedMember = { ...currentMember };

          if (patch.displayName !== undefined) {
            const cleanName = patch.displayName.trim().slice(0, 100) || 'Pracownik ADD';
            payload.displayName = cleanName;
            updatedObj.displayName = cleanName;
          }

          let nextRoles: AuthorizedMemberRole[] | null = null;
          if (patch.roles !== undefined) {
            nextRoles = normalizeMemberRoles({
              roles: patch.roles,
              role: patch.role,
              maxRoles: MAX_ROLES_PER_USER,
            });
            payload.roles = nextRoles;
            payload.role = getPrimaryRoleFromRoles(nextRoles);
            updatedObj.roles = nextRoles;
            updatedObj.role = payload.role as AuthorizedMemberRole;
          } else if (patch.role !== undefined) {
            const single = normalizeMemberRole(patch.role);
            nextRoles = [single];
            payload.role = single;
            payload.roles = nextRoles;
            updatedObj.role = single;
            updatedObj.roles = nextRoles;
          }

          if (patch.grants !== undefined) {
            const cleanGrants = sanitizeAnyPermissionKeys(patch.grants);
            payload.grants = cleanGrants;
            updatedObj.grants = cleanGrants;
          }
          if (patch.denies !== undefined) {
            const cleanDenies = sanitizeAnyPermissionKeys(patch.denies);
            payload.denies = cleanDenies;
            updatedObj.denies = cleanDenies;
          }
          if (patch.status !== undefined) {
            const cleanStatus: AuthorizedMemberStatus =
              patch.status === 'revoked' ? 'revoked' : 'active';
            payload.status = cleanStatus;
            updatedObj.status = cleanStatus;
          }

          liveMembersMap.set(memberId, updatedObj);
          const nextRegistry = buildAdminRegistryFromMembers(
            Array.from(liveMembersMap.values()),
            liveMatrix,
            liveRegistry?.revision || 0,
            user.uid
          );

          const wasTargetAdmin = isMemberActiveAdmin(currentMember, liveMatrix);
          if (
            (liveRegistry || liveMatrix?.initialized || wasTargetAdmin) &&
            nextRegistry.activeAdminIds.length < 1
          ) {
            throw new Error(
              'Operacja zablokowana: nie można odebrać uprawnień ani zawiesić ostatniego aktywnego regularnego administratora.'
            );
          }

          tx.update(memberRef, payload);
          if (liveRegistry || liveMatrix?.initialized || nextRegistry.activeAdminIds.length > 0) {
            tx.set(registryRef, {
              ...nextRegistry,
              updatedAt: serverTimestamp(),
            });
          }

          summaryChanges = [];
          if (nextRoles) {
            summaryChanges.push(`role → ${formatRolesSummaryTag(nextRoles, liveMatrix?.roleNames)}`);
          }
          if (patch.grants !== undefined) {
            summaryChanges.push(`zezwolenia: ${sanitizeAnyPermissionKeys(patch.grants).length}`);
          }
          if (patch.denies !== undefined) {
            summaryChanges.push(`zakazy: ${sanitizeAnyPermissionKeys(patch.denies).length}`);
          }
          if (patch.status !== undefined) {
            summaryChanges.push(`status → ${patch.status === 'revoked' ? 'zawieszony' : 'aktywny'}`);
          }

          tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('member_upd')), {
            actorUid: user.uid,
            actorEmail,
            actorName,
            action: (patch.status === 'revoked' ? 'member_revoked' : 'member_updated') satisfies RbacAuditAction,
            targetType: 'member',
            targetId: memberId,
            targetLabel: label,
            summary: `Zmieniono uprawnienia konta ${label}${summaryChanges.length > 0 ? `: ${summaryChanges.join(', ')}` : ''}.`,
            beforeSnapshot: {
              roles: normalizeMemberRoles({ role: currentMember.role, roles: currentMember.roles }),
              grants: currentMember.grants || [],
              denies: currentMember.denies || [],
              status: currentMember.status,
            },
            afterSnapshot: {
              roles: updatedObj.roles || [updatedObj.role],
              grants: updatedObj.grants || [],
              denies: updatedObj.denies || [],
              status: updatedObj.status,
            },
            createdAt: serverTimestamp(),
          });
        });

        recordAuditEvent(user, {
          module: 'team',
          action: patch.status !== undefined ? 'status_change' : 'update',
          entityId: memberId,
          entityLabel: label,
          summary: `Zmieniono uprawnienia konta ${label}${summaryChanges.length > 0 ? `: ${summaryChanges.join(', ')}` : ''}.`,
        });
      } catch (err) {
        if (err instanceof Error && err.message.includes('Operacja zablokowana')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.UPDATE, `authorizedMembers/${memberId}`);
      }
    },
    [user, effectivePermissions.canManageTeam, members]
  );

  const removeAuthorizedMember = useCallback(
    async (memberId: string) => {
      if (!user || !effectivePermissions.canManageTeam) {
        throw new Error('Brak uprawnień do usuwania adresów z bazy.');
      }
      const actorEmail = (user.email || 'admin@add.pl').trim().toLowerCase().slice(0, 160);
      const actorName = (user.displayName || actorEmail.split('@')[0] || 'Administrator')
        .trim()
        .slice(0, 120);

      try {
        let existingEmail = memberId;
        await runTransaction(db, async (tx) => {
          const memberRef = doc(db, 'authorizedMembers', memberId);
          const matrixRef = doc(db, 'rbacConfig', 'roleMatrix');
          const registryRef = doc(db, 'rbacConfig', 'adminRegistry');

          const [memberSnap, matrixSnap, registrySnap] = await Promise.all([
            tx.get(memberRef),
            tx.get(matrixRef),
            tx.get(registryRef),
          ]);
          if (!memberSnap.exists()) {
            throw new Error('Konto pracownika nie istnieje.');
          }
          const existingData = {
            id: memberSnap.id,
            ...(memberSnap.data() as Omit<AuthorizedMember, 'id'>),
          } as AuthorizedMember;
          existingEmail = existingData.email || memberId;

          const liveMatrix = matrixSnap.exists() ? (matrixSnap.data() as RbacRoleMatrix) : null;
          const liveRegistry = registrySnap.exists()
            ? (registrySnap.data() as RbacAdminRegistry)
            : null;

          // Fetch all candidate members inside the transaction BEFORE writes
          const liveMembersMap = await loadLiveCandidateMembersInTx({
            tx,
            targetMemberId: memberId,
            membersState: members,
            liveRegistry,
          });
          liveMembersMap.delete(memberId);

          const nextRegistry = buildAdminRegistryFromMembers(
            Array.from(liveMembersMap.values()),
            liveMatrix,
            liveRegistry?.revision || 0,
            user.uid
          );

          const wasTargetAdmin = isMemberActiveAdmin(existingData, liveMatrix);
          if (
            (liveRegistry || liveMatrix?.initialized || wasTargetAdmin) &&
            nextRegistry.activeAdminIds.length < 1
          ) {
            throw new Error(
              'Operacja zablokowana: nie można usunąć ostatniego aktywnego regularnego administratora.'
            );
          }

          tx.delete(memberRef);
          if (liveRegistry || liveMatrix?.initialized || nextRegistry.activeAdminIds.length > 0) {
            tx.set(registryRef, {
              ...nextRegistry,
              updatedAt: serverTimestamp(),
            });
          }

          tx.set(doc(db, 'rbacAuditLogs', makeRbacLogId('member_del')), {
            actorUid: user.uid,
            actorEmail,
            actorName,
            action: 'member_deleted' satisfies RbacAuditAction,
            targetType: 'member',
            targetId: memberId,
            targetLabel: existingEmail,
            summary: `Usunięto konto ${existingEmail} z listy uprawnionych pracowników.`,
            beforeSnapshot: {
              roles: normalizeMemberRoles({ role: existingData.role, roles: existingData.roles }),
              status: existingData.status,
            },
            createdAt: serverTimestamp(),
          });
        });

        recordAuditEvent(user, {
          module: 'team',
          action: 'delete',
          entityId: memberId,
          entityLabel: existingEmail,
          summary: `Usunięto konto ${existingEmail} z listy uprawnionych pracowników.`,
        });
      } catch (err) {
        if (err instanceof Error && err.message.includes('Operacja zablokowana')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.DELETE, `authorizedMembers/${memberId}`);
      }
    },
    [user, effectivePermissions.canManageTeam, members]
  );

  const rolePermissions: RoleModulePermissions = {
    canAccessFleet: effectivePermissions.canAccessFleet,
    canAccessHikvision: effectivePermissions.canAccessHikvision,
    canAccessSales: effectivePermissions.canAccessSales,
    canAccessInvoices: effectivePermissions.canAccessInvoices,
    canAccessInspections: effectivePermissions.canAccessInspections,
    canAccessSupport: effectivePermissions.canAccessSupport,
    canAccessCompanies: effectivePermissions.canAccessCompanies,
    canAccessPackages: effectivePermissions.canAccessPackages,
    canAccessContracts: effectivePermissions.canAccessContracts,
    canAccessUnbilledServices: effectivePermissions.canAccessUnbilledServices,
    canViewMargins: effectivePermissions.canViewMargins,
    canViewFinancials: effectivePermissions.canViewFinancials,
  };

  return {
    accessStatus,
    memberRole,
    memberRoles,
    memberGrants,
    memberDenies,
    roleMatrix,
    rolePermissions,
    effectivePermissions,
    isAdmin,
    isBootstrapped,
    members,
    loadingMembers,
    addAuthorizedMember,
    updateAuthorizedMember,
    removeAuthorizedMember,
  };
}
