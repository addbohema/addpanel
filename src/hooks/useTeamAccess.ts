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
  WorkspaceAccessStatus,
} from '../types/admin';
import { emailToMemberId, isBootstrappedAdminEmail } from '../utils/adminUtils';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES: AuthorizedMemberRole[] = [
  'admin',
  'member',
  'sales',
  'support',
  'service',
  'ops',
];

export function normalizeMemberRole(raw: unknown): AuthorizedMemberRole {
  if (raw === 'ops') return 'service';
  return typeof raw === 'string' && (VALID_ROLES as string[]).includes(raw)
    ? (raw as AuthorizedMemberRole)
    : 'member';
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

export function getRoleModulePermissions(role: AuthorizedMemberRole): RoleModulePermissions {
  // 1. Management — wszystko
  if (role === 'admin' || role === 'member') {
    return {
      canAccessFleet: true,
      canAccessHikvision: true,
      canAccessSales: true,
      canAccessInvoices: true,
      canAccessInspections: true,
      canAccessSupport: true,
      canAccessCompanies: true,
      canAccessPackages: true,
      canViewMargins: true,
      canViewFinancials: true,
    };
  }
  // 2. Handel — oferty + kartoteka B2B (firmy i obiekty do ofert)
  if (role === 'sales') {
    return {
      canAccessFleet: false,
      canAccessHikvision: false,
      canAccessSales: true,
      canAccessInvoices: false,
      canAccessInspections: false,
      canAccessSupport: false,
      canAccessCompanies: true,
      canAccessPackages: false,
      canViewMargins: true,
      canViewFinancials: false,
    };
  }
  // 3. Projektanci / Support — wyłącznie ewidencja godzin, kalendarz i klienci supportu
  if (role === 'support') {
    return {
      canAccessFleet: false,
      canAccessHikvision: false,
      canAccessSales: false,
      canAccessInvoices: false,
      canAccessInspections: false,
      canAccessSupport: true,
      canAccessCompanies: false,
      canAccessPackages: false,
      canViewMargins: false,
      canViewFinancials: false,
    };
  }
  // 4. Serwisanci ('service' / legacy 'ops') — serwisy okresowe, zaplanowane, wykonane + kartoteka obiektów B2B
  return {
    canAccessFleet: false,
    canAccessHikvision: false,
    canAccessSales: false,
    canAccessInvoices: false,
    canAccessInspections: true,
    canAccessSupport: false,
    canAccessCompanies: true,
    canAccessPackages: false,
    canViewMargins: false,
    canViewFinancials: false,
  };
}

export function useTeamAccess(
  user: User | null,
  authReady: boolean,
  authTick: number
) {
  const [accessStatus, setAccessStatus] = useState<WorkspaceAccessStatus>('loading');
  const [memberRole, setMemberRole] = useState<AuthorizedMemberRole>('member');
  const [isAdmin, setIsAdmin] = useState(false);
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
      setMemberRole('member');
      setMembers([]);
      return;
    }

    if (!user.emailVerified) {
      setAccessStatus('unverified_email');
      setIsAdmin(false);
      setMemberRole('member');
      setMembers([]);
      return;
    }

    const normalizedEmail = (user.email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      setAccessStatus('unauthorized');
      setIsAdmin(false);
      return;
    }

    if (isBootstrappedAdminEmail(normalizedEmail)) {
      setAccessStatus('authorized');
      setIsAdmin(true);
      setMemberRole('admin');
      return;
    }

    setAccessStatus('loading');
    const memberId = emailToMemberId(normalizedEmail);
    const memberRef = doc(db, 'authorizedMembers', memberId);

    const unsub = onSnapshot(
      memberRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Omit<AuthorizedMember, 'id'>;
          if (data.status === 'active') {
            const resolvedRole = normalizeMemberRole(data.role);
            setAccessStatus('authorized');
            setMemberRole(resolvedRole);
            setIsAdmin(resolvedRole === 'admin');
            return;
          }
        }
        setAccessStatus('unauthorized');
        setMemberRole('member');
        setIsAdmin(false);
      },
      (err) => {
        console.error('Team access check failed:', err);
        setAccessStatus('unauthorized');
        setMemberRole('member');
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
      const role: AuthorizedMemberRole = normalizeMemberRole(form.role);
      const memberId = emailToMemberId(normalizedEmail);
      const ref = doc(db, 'authorizedMembers', memberId);

      try {
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          await updateDoc(ref, {
            displayName,
            role,
            status: 'active',
            updatedAt: serverTimestamp(),
          });
          recordAuditEvent(user, {
            module: 'team',
            action: 'update',
            entityId: memberId,
            entityLabel: normalizedEmail,
            summary: `Zaktualizowano dostęp pracownika ${displayName} (${normalizedEmail}) — rola: ${getRoleLabel(role)}.`,
          });
        } else {
          await setDoc(ref, {
            email: normalizedEmail,
            displayName,
            role,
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
            summary: `Dodano pracownika ${displayName} (${normalizedEmail}) z rolą ${getRoleLabel(role)}.`,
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
      patch: { displayName?: string; role?: AuthorizedMemberRole; status?: AuthorizedMemberStatus }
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
      if (patch.role !== undefined) {
        payload.role = normalizeMemberRole(patch.role);
      }
      if (patch.status !== undefined) {
        payload.status = patch.status === 'revoked' ? 'revoked' : 'active';
      }
      try {
        await updateDoc(doc(db, 'authorizedMembers', memberId), payload);
        const label = existingMember?.email || memberId;
        const changes: string[] = [];
        if (patch.role !== undefined) changes.push(`rola → ${getRoleLabel(normalizeMemberRole(patch.role))}`);
        if (patch.status !== undefined) changes.push(`status → ${patch.status === 'revoked' ? 'zawieszony' : 'aktywny'}`);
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

  const rolePermissions = getRoleModulePermissions(memberRole);

  return {
    accessStatus,
    memberRole,
    rolePermissions,
    isAdmin,
    members,
    loadingMembers,
    addAuthorizedMember,
    updateAuthorizedMember,
    removeAuthorizedMember,
  };
}
