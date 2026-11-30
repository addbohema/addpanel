import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { recordAuditEvent } from '../services/auditService';
import type {
  AuthorizedMember,
  AuthorizedMemberFormData,
  AuthorizedMemberRole,
  AuthorizedMemberStatus,
  PermissionKey,
  WorkspaceAccessStatus,
} from '../types/admin';
import { emailToMemberId, isBootstrappedAdminEmail } from '../utils/adminUtils';
import {
  formatRolesSummaryTag,
  getEffectivePermissions,
  getPrimaryRoleFromRoles,
  getRoleLabel,
  getRoleModulePermissions,
  getRoleShortTag,
  normalizeMemberRole,
  normalizeMemberRoles,
  sanitizePermissionKeys,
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

export function useTeamAccess(
  user: User | null,
  authReady: boolean,
  authTick: number
) {
  const [accessStatus, setAccessStatus] = useState<WorkspaceAccessStatus>('loading');
  const [memberRole, setMemberRole] = useState<AuthorizedMemberRole>('member');
  const [memberRoles, setMemberRoles] = useState<Exclude<AuthorizedMemberRole, 'ops'>[]>(['member']);
  const [memberGrants, setMemberGrants] = useState<PermissionKey[]>([]);
  const [memberDenies, setMemberDenies] = useState<PermissionKey[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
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
      setIsAdmin(false);
      setIsBootstrapped(false);
      setMemberRole('member');
      setMemberRoles(['member']);
      setMemberGrants([]);
      setMemberDenies([]);
      setMembers([]);
      return;
    }

    if (!user.emailVerified) {
      setAccessStatus('unverified_email');
      setIsAdmin(false);
      setIsBootstrapped(false);
      setMemberRole('member');
      setMemberRoles(['member']);
      setMemberGrants([]);
      setMemberDenies([]);
      setMembers([]);
      return;
    }

    const normalizedEmail = (user.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      setAccessStatus('unauthorized');
      setIsAdmin(false);
      setIsBootstrapped(false);
      return;
    }

    if (isBootstrappedAdminEmail(normalizedEmail)) {
      setAccessStatus('authorized');
      setIsAdmin(true);
      setIsBootstrapped(true);
      setMemberRole('admin');
      setMemberRoles(['admin']);
      setMemberGrants([]);
      setMemberDenies([]);
      return;
    }

    setIsBootstrapped(false);
    setAccessStatus('loading');
    const memberId = emailToMemberId(normalizedEmail);
    const memberRef = doc(db, 'authorizedMembers', memberId);

    const unsub = onSnapshot(
      memberRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Omit<AuthorizedMember, 'id'>;
          if (data.status === 'active') {
            const resolvedRoles = normalizeMemberRoles({
              role: data.role,
              roles: data.roles,
            });
            const primaryRole = getPrimaryRoleFromRoles(resolvedRoles);
            const grants = sanitizePermissionKeys(data.grants);
            const denies = sanitizePermissionKeys(data.denies);
            setAccessStatus('authorized');
            setMemberRole(primaryRole);
            setMemberRoles(resolvedRoles);
            setMemberGrants(grants);
            setMemberDenies(denies);
            setIsAdmin(resolvedRoles.includes('admin'));
            return;
          }
        }
        setAccessStatus('unauthorized');
        setMemberRole('member');
        setMemberRoles(['member']);
        setMemberGrants([]);
        setMemberDenies([]);
        setIsAdmin(false);
      },
      (err) => {
        console.error('Team access check failed:', err);
        setAccessStatus('unauthorized');
        setMemberRole('member');
        setMemberRoles(['member']);
        setMemberGrants([]);
        setMemberDenies([]);
        setIsAdmin(false);
      }
    );

    return () => unsub();
  }, [authReady, user, authTick]);

  // If admin, subscribe to the full team allowlist
  useEffect(() => {
    if (accessStatus !== 'authorized' || !isAdmin) {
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
  }, [accessStatus, isAdmin]);

  const addAuthorizedMember = useCallback(
    async (form: AuthorizedMemberFormData) => {
      if (!user || !isAdmin) {
        throw new Error('Tylko administrator może zarządzać listą firmowych adresów e-mail.');
      }
      const normalizedEmail = form.email.trim().toLowerCase().slice(0, 120);
      if (!EMAIL_RE.test(normalizedEmail)) {
        throw new Error('Podaj poprawny firmowy adres e-mail.');
      }
      if (isBootstrappedAdminEmail(normalizedEmail)) {
        throw new Error('Główne konto administratora ma już stały dostęp do bazy.');
      }
      const displayName = (form.displayName.trim() || normalizedEmail.split('@')[0]).slice(0, 100);
      const roles = normalizeMemberRoles({
        role: form.role,
        roles: form.roles,
      });
      const role: AuthorizedMemberRole = getPrimaryRoleFromRoles(roles);
      const grants = sanitizePermissionKeys(form.grants);
      const denies = sanitizePermissionKeys(form.denies);
      const memberId = emailToMemberId(normalizedEmail);
      const ref = doc(db, 'authorizedMembers', memberId);

      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            displayName,
            role,
            roles,
            grants,
            denies,
            status: 'active',
            updatedAt: serverTimestamp(),
          });
          recordAuditEvent(user, {
            module: 'team',
            action: 'update',
            entityId: memberId,
            entityLabel: normalizedEmail,
            summary: `Zaktualizowano dostęp pracownika ${displayName} (${normalizedEmail}) — role: ${formatRolesSummaryTag(roles)}.`,
          });
        } else {
          await setDoc(ref, {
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
          recordAuditEvent(user, {
            module: 'team',
            action: 'create',
            entityId: memberId,
            entityLabel: normalizedEmail,
            summary: `Dodano pracownika ${displayName} (${normalizedEmail}) — role: ${formatRolesSummaryTag(roles)}.`,
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `authorizedMembers/${memberId}`);
      }
    },
    [user, isAdmin]
  );

  const updateAuthorizedMember = useCallback(
    async (
      memberId: string,
      patch: {
        displayName?: string;
        role?: AuthorizedMemberRole;
        roles?: AuthorizedMemberRole[];
        grants?: PermissionKey[];
        denies?: PermissionKey[];
        status?: AuthorizedMemberStatus;
      }
    ) => {
      if (!user || !isAdmin) {
        throw new Error('Tylko administrator może zmieniać uprawnienia.');
      }
      const existingMember = members.find((m) => m.id === memberId);
      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.displayName !== undefined) {
        payload.displayName = patch.displayName.trim().slice(0, 100) || 'Pracownik ADD';
      }
      let nextRoles: Exclude<AuthorizedMemberRole, 'ops'>[] | null = null;
      if (patch.roles !== undefined) {
        nextRoles = normalizeMemberRoles({ roles: patch.roles, role: patch.role });
        payload.roles = nextRoles;
        payload.role = getPrimaryRoleFromRoles(nextRoles);
      } else if (patch.role !== undefined) {
        const single = normalizeMemberRole(patch.role) as Exclude<AuthorizedMemberRole, 'ops'>;
        nextRoles = [single];
        payload.role = single;
        payload.roles = nextRoles;
      }
      if (patch.grants !== undefined) {
        payload.grants = sanitizePermissionKeys(patch.grants);
      }
      if (patch.denies !== undefined) {
        payload.denies = sanitizePermissionKeys(patch.denies);
      }
      if (patch.status !== undefined) {
        payload.status = patch.status === 'revoked' ? 'revoked' : 'active';
      }
      try {
        await updateDoc(doc(db, 'authorizedMembers', memberId), payload);
        const label = existingMember?.email || memberId;
        const changes: string[] = [];
        if (nextRoles) changes.push(`role → ${formatRolesSummaryTag(nextRoles)}`);
        if (patch.grants !== undefined) changes.push(`zezwolenia: ${sanitizePermissionKeys(patch.grants).length}`);
        if (patch.denies !== undefined) changes.push(`zakazy: ${sanitizePermissionKeys(patch.denies).length}`);
        if (patch.status !== undefined) {
          changes.push(`status → ${patch.status === 'revoked' ? 'zawieszony' : 'aktywny'}`);
        }
        recordAuditEvent(user, {
          module: 'team',
          action: patch.status !== undefined ? 'status_change' : 'update',
          entityId: memberId,
          entityLabel: label,
          summary: `Zmieniono uprawnienia konta ${label}${changes.length > 0 ? `: ${changes.join(', ')}` : ''}.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `authorizedMembers/${memberId}`);
      }
    },
    [user, isAdmin, members]
  );

  const removeAuthorizedMember = useCallback(
    async (memberId: string) => {
      if (!user || !isAdmin) {
        throw new Error('Tylko administrator może usuwać adresy z bazy.');
      }
      const existingMember = members.find((m) => m.id === memberId);
      try {
        await deleteDoc(doc(db, 'authorizedMembers', memberId));
        recordAuditEvent(user, {
          module: 'team',
          action: 'delete',
          entityId: memberId,
          entityLabel: existingMember?.email || memberId,
          summary: `Usunięto konto ${existingMember?.email || memberId} z listy uprawnionych pracowników.`,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `authorizedMembers/${memberId}`);
      }
    },
    [user, isAdmin, members]
  );

  const effectivePermissions = getEffectivePermissions({
    role: memberRole,
    roles: memberRoles,
    grants: memberGrants,
    denies: memberDenies,
    isBootstrappedAdmin: isBootstrapped,
  });

  const rolePermissions: RoleModulePermissions = {
    canAccessFleet: effectivePermissions.canAccessFleet,
    canAccessHikvision: effectivePermissions.canAccessHikvision,
    canAccessSales: effectivePermissions.canAccessSales,
    canAccessInvoices: effectivePermissions.canAccessInvoices,
    canAccessInspections: effectivePermissions.canAccessInspections,
    canAccessSupport: effectivePermissions.canAccessSupport,
    canAccessCompanies: effectivePermissions.canAccessCompanies,
    canAccessPackages: effectivePermissions.canAccessPackages,
    canViewMargins: effectivePermissions.canViewMargins,
    canViewFinancials: effectivePermissions.canViewFinancials,
  };

  return {
    accessStatus,
    memberRole,
    memberRoles,
    memberGrants,
    memberDenies,
    rolePermissions,
    effectivePermissions,
    isAdmin,
    members,
    loadingMembers,
    addAuthorizedMember,
    updateAuthorizedMember,
    removeAuthorizedMember,
  };
}
