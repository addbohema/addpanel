import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  History,
  Mail,
  Plus,
  Save,
  Send,
  Shield,
  ShieldAlert,
  Trash2,
  Unlink,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { getAuditActionLabel, getAuditModuleLabel } from '../services/auditService';
import { DEFAULT_BACKGROUND_REMINDER_SETTINGS } from '../services/backgroundReminderService';
import type {
  AuditLogEntry,
  AuditLogModule,
  AuthorizedMember,
  AuthorizedMemberFormData,
  AuthorizedMemberRole,
  AuthorizedMemberStatus,
  BackgroundReminderServerStatus,
  BackgroundReminderSettings,
  SupportBillingMode,
  SupportClient,
  SupportClientFormData,
} from '../types/admin';
import type { NotificationServerConfig, UserProfile } from '../types/fleet';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  isBootstrappedAdminEmail,
  resolveProfileDisplayName,
} from '../utils/adminUtils';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  PageHeader,
  PageTabs,
  Pagination,
  SearchInput,
  StatusBadge,
  type PageTabItem,
} from './ui';

type SettingsTab = 'account' | 'team' | 'support_clients' | 'scheduler' | 'audit';

interface SettingsViewProps {
  profile: UserProfile | null;
  userEmail: string;
  isAdmin: boolean;
  canAccessSupport?: boolean;
  canAccessFleet?: boolean;
  members: AuthorizedMember[];
  loadingMembers: boolean;
  supportClients: SupportClient[];
  loadingSupportClients: boolean;
  serverConfig: NotificationServerConfig | null;
  gmailConnected: boolean;
  gmailSenderEmail: string | null;
  onConnectGmail: () => Promise<void>;
  onDisconnectGmail: () => void;
  onSaveProfile: (patch: {
    displayName: string;
    defaultReminderEmail: string;
    defaultDaysBefore: number;
    emailEnabled: boolean;
    pushEnabled: boolean;
  }) => Promise<void>;
  onAddMember: (form: AuthorizedMemberFormData) => Promise<void>;
  onUpdateMember: (
    memberId: string,
    patch: { displayName?: string; role?: AuthorizedMemberRole; status?: AuthorizedMemberStatus }
  ) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onCreateSupportClient: (form: SupportClientFormData) => Promise<string>;
  onUpdateSupportClient: (
    clientId: string,
    patch: Partial<SupportClientFormData>
  ) => Promise<void>;
  onDeleteSupportClient: (clientId: string) => Promise<void>;
  onSeedSampleFleet: () => Promise<void>;
  seeding: boolean;
  backgroundReminderSettings?: BackgroundReminderSettings;
  backgroundStatus?: BackgroundReminderServerStatus | null;
  backgroundTrackedItemsCount?: number;
  onSaveBackgroundSettings?: (next: BackgroundReminderSettings) => Promise<void>;
  onTriggerBackgroundNow?: () => Promise<void>;
  onPreviewBackgroundEmail?: (html: string) => void;
  auditLogs?: AuditLogEntry[];
  loadingAuditLogs?: boolean;
  hasMoreAuditLogs?: boolean;
  onLoadMoreAuditLogs?: () => void;
}

export function SettingsView({
  profile,
  userEmail,
  isAdmin,
  canAccessSupport = true,
  canAccessFleet = true,
  members,
  loadingMembers,
  supportClients,
  loadingSupportClients,
  gmailConnected,
  gmailSenderEmail,
  onConnectGmail,
  onDisconnectGmail,
  onSaveProfile,
  onAddMember,
  onUpdateMember,
  onRemoveMember,
  onCreateSupportClient,
  onUpdateSupportClient,
  onDeleteSupportClient,
  onSeedSampleFleet,
  seeding,
  backgroundReminderSettings,
  backgroundStatus,
  backgroundTrackedItemsCount = 0,
  onSaveBackgroundSettings,
  onTriggerBackgroundNow,
  onPreviewBackgroundEmail,
  auditLogs = [],
  loadingAuditLogs = false,
  hasMoreAuditLogs = false,
  onLoadMoreAuditLogs,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('account');

  const [connectingGmail, setConnectingGmail] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [defaultReminderEmail, setDefaultReminderEmail] = useState('');
  const [defaultDaysBefore, setDefaultDaysBefore] = useState(14);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Team allowlist add form state
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<AuthorizedMemberRole>('member');
  const [addingMember, setAddingMember] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<AuthorizedMember | null>(null);

  // Support clients dictionary state
  const [newClientName, setNewClientName] = useState('');
  const [newClientBilling, setNewClientBilling] = useState<SupportBillingMode>('contract');
  const [newClientNotes, setNewClientNotes] = useState('');
  const [addingClient, setAddingClient] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  const [deleteClientTarget, setDeleteClientTarget] = useState<SupportClient | null>(null);

  // Background email reminders scheduler form state (Admin-only)
  const [bgForm, setBgForm] = useState<BackgroundReminderSettings>(() => ({
    ...DEFAULT_BACKGROUND_REMINDER_SETTINGS,
    ...(backgroundReminderSettings || {}),
  }));
  const [savingBg, setSavingBg] = useState(false);
  const [sendingBgNow, setSendingBgNow] = useState(false);
  const [bgError, setBgError] = useState<string | null>(null);
  const [bgSaved, setBgSaved] = useState(false);

  // Audit Trail filter & pagination state (Admin-only)
  const [auditModuleFilter, setAuditModuleFilter] = useState<'all' | AuditLogModule>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(25);

  const visibleTabs = useMemo<PageTabItem<SettingsTab>[]>(() => {
    const tabs: PageTabItem<SettingsTab>[] = [
      { id: 'account', label: 'Konto i Gmail', icon: Mail },
      {
        id: 'team',
        label: 'Zespół i role',
        icon: Shield,
        count: isAdmin ? members.length + 1 : undefined,
      },
    ];
    if (canAccessSupport) {
      tabs.push({
        id: 'support_clients',
        label: 'Klienci supportu',
        icon: Building2,
        count: supportClients.length,
      });
    }
    if (isAdmin && onSaveBackgroundSettings) {
      tabs.push({
        id: 'scheduler',
        label: 'Harmonogram e-mail',
        icon: Clock,
      });
    }
    if (isAdmin) {
      tabs.push({
        id: 'audit',
        label: 'Dziennik zmian',
        icon: History,
        count: auditLogs.length,
      });
    }
    return tabs;
  }, [
    isAdmin,
    members.length,
    canAccessSupport,
    supportClients.length,
    onSaveBackgroundSettings,
    auditLogs.length,
  ]);

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab('account');
    }
  }, [visibleTabs, activeTab]);

  useEffect(() => {
    if (!backgroundReminderSettings) return;
    setBgForm({
      ...DEFAULT_BACKGROUND_REMINDER_SETTINGS,
      ...backgroundReminderSettings,
      recipientEmail:
        backgroundReminderSettings.recipientEmail ||
        profile?.defaultReminderEmail ||
        userEmail ||
        '',
    });
  }, [backgroundReminderSettings, profile?.defaultReminderEmail, userEmail]);

  const backupAdmins = useMemo(
    () =>
      members.filter(
        (m) =>
          m.role === 'admin' &&
          m.status === 'active' &&
          !isBootstrappedAdminEmail(m.email)
      ),
    [members]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditModuleFilter !== 'all' && entry.module !== auditModuleFilter) return false;
      if (!q) return true;
      const hay = `${entry.actorName} ${entry.actorEmail} ${entry.entityLabel} ${entry.summary}`.toLowerCase();
      return hay.includes(q);
    });
  }, [auditLogs, auditModuleFilter, auditSearch]);

  useEffect(() => {
    setAuditPage(1);
  }, [auditSearch, auditModuleFilter]);

  const paginatedAuditLogs = useMemo(() => {
    const start = (auditPage - 1) * auditPageSize;
    return filteredAuditLogs.slice(start, start + auditPageSize);
  }, [filteredAuditLogs, auditPage, auditPageSize]);

  const formatAuditTime = (ts?: { toDate?: () => Date }) => {
    if (!ts || !ts.toDate) return 'Przed chwilą';
    return new Intl.DateTimeFormat('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(ts.toDate());
  };

  const handleSaveBgSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveBackgroundSettings) return;
    if (bgForm.enabled && !bgForm.recipientEmail.trim()) {
      setBgError('Podaj adres e-mail odbiorcy przed włączeniem harmonogramu.');
      return;
    }
    setBgError(null);
    setSavingBg(true);
    setBgSaved(false);
    try {
      await onSaveBackgroundSettings({
        ...bgForm,
        recipientEmail: bgForm.recipientEmail.trim(),
        ccEmail: bgForm.ccEmail.trim(),
      });
      setBgSaved(true);
      setTimeout(() => setBgSaved(false), 3000);
    } catch (err) {
      setBgError(err instanceof Error ? err.message : 'Nie udało się zapisać harmonogramu.');
    } finally {
      setSavingBg(false);
    }
  };

  const handleTriggerBgNowClick = async () => {
    if (!onTriggerBackgroundNow) return;
    setBgError(null);
    setSendingBgNow(true);
    try {
      await onTriggerBackgroundNow();
    } catch (err) {
      setBgError(err instanceof Error ? err.message : 'Nie udało się wysłać raportu w tle.');
    } finally {
      setSendingBgNow(false);
    }
  };

  useEffect(() => {
    if (!profile) return;
    setDisplayName(
      resolveProfileDisplayName({
        profileDisplayName: profile.displayName,
        email: userEmail,
        isAdmin,
      })
    );
    setDefaultReminderEmail(profile.defaultReminderEmail);
    setDefaultDaysBefore(profile.defaultDaysBefore);
    setEmailEnabled(profile.emailEnabled);
    setPushEnabled(profile.pushEnabled);
  }, [profile, userEmail, isAdmin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await onSaveProfile({
        displayName: displayName || 'Administrator ADD',
        defaultReminderEmail: defaultReminderEmail || userEmail,
        defaultDaysBefore,
        emailEnabled,
        pushEnabled,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać ustawień.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(null);
    setAddingMember(true);
    try {
      await onAddMember({
        displayName: newMemberName.trim(),
        email: newMemberEmail.trim(),
        role: newMemberRole,
      });
      setNewMemberName('');
      setNewMemberEmail('');
      setNewMemberRole('member');
    } catch (err) {
      setMemberError(
        err instanceof Error ? err.message : 'Nie udało się dodać adresu firmowego.'
      );
    } finally {
      setAddingMember(false);
    }
  };

  const handleRoleChange = async (member: AuthorizedMember, role: AuthorizedMemberRole) => {
    setBusyMemberId(member.id);
    setMemberError(null);
    try {
      await onUpdateMember(member.id, { role });
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Nie udało się zmienić roli.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleToggleStatus = async (member: AuthorizedMember) => {
    setBusyMemberId(member.id);
    setMemberError(null);
    const nextStatus: AuthorizedMemberStatus = member.status === 'active' ? 'revoked' : 'active';
    try {
      await onUpdateMember(member.id, { status: nextStatus });
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!deleteMemberTarget) return;
    setBusyMemberId(deleteMemberTarget.id);
    setMemberError(null);
    try {
      await onRemoveMember(deleteMemberTarget.id);
      setDeleteMemberTarget(null);
    } catch (err) {
      setMemberError(err instanceof Error ? err.message : 'Nie udało się usunąć adresu.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleAddSupportClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    setClientError(null);
    setAddingClient(true);
    try {
      await onCreateSupportClient({
        name: newClientName.trim(),
        defaultBillingMode: newClientBilling,
        notes: newClientNotes.trim(),
        active: true,
      });
      setNewClientName('');
      setNewClientBilling('contract');
      setNewClientNotes('');
    } catch (err) {
      setClientError(err instanceof Error ? err.message : 'Nie udało się dodać klienta.');
    } finally {
      setAddingClient(false);
    }
  };

  const handleUpdateClientBilling = async (
    client: SupportClient,
    defaultBillingMode: SupportBillingMode
  ) => {
    setBusyClientId(client.id);
    setClientError(null);
    try {
      await onUpdateSupportClient(client.id, { defaultBillingMode });
    } catch (err) {
      setClientError(err instanceof Error ? err.message : 'Nie udało się zaktualizować klienta.');
    } finally {
      setBusyClientId(null);
    }
  };

  const handleToggleClientActive = async (client: SupportClient) => {
    setBusyClientId(client.id);
    setClientError(null);
    try {
      await onUpdateSupportClient(client.id, { active: !client.active });
    } catch (err) {
      setClientError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu klienta.');
    } finally {
      setBusyClientId(null);
    }
  };

  const handleConfirmDeleteClient = async () => {
    if (!deleteClientTarget) return;
    setBusyClientId(deleteClientTarget.id);
    setClientError(null);
    try {
      await onDeleteSupportClient(deleteClientTarget.id);
      setDeleteClientTarget(null);
    } catch (err) {
      setClientError(err instanceof Error ? err.message : 'Nie udało się usunąć klienta.');
    } finally {
      setBusyClientId(null);
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]';

  return (
    <div className="max-w-5xl space-y-6">
      <div className="space-y-4">
        <PageHeader
          title="Ustawienia"
          description="Konfiguracja konta, wysyłki e-mail (Gmail), ról zespołu RBAC, słowników oraz dziennika audytu."
        />

        <PageTabs
          variant="underline"
          ariaLabel="Sekcje ustawień systemu"
          tabs={visibleTabs}
          activeId={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {/* TAB 1: ACCOUNT & GMAIL */}
      {activeTab === 'account' && (
        <div className="space-y-6">
          {/* Account Preferences */}
          <section className="bg-white border border-[#E4E5E7] rounded-lg p-6">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#1D1E20]">
                  Domyślne ustawienia konta ADD Panel
                </h2>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Wartości używane w module Flota przy dodawaniu nowych pojazdów oraz zbiorczej wysyłce
                  przypomnień.
                </p>
              </div>
              {saved && <StatusBadge label="Zapisano zmiany" tone="success" dot />}
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1.5">
                    Imię i nazwisko użytkownika
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1.5">
                    Domyślny adres e-mail do alertów
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={160}
                    value={defaultReminderEmail}
                    onChange={(e) => setDefaultReminderEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="max-w-xs">
                <label className="block text-xs font-medium text-[#374151] mb-1.5">
                  Domyślne wyprzedzenie przypomnień (dni)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={defaultDaysBefore}
                  onChange={(e) => setDefaultDaysBefore(Number(e.target.value))}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>

              <div className="flex flex-wrap gap-6 pt-2">
                <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailEnabled}
                    onChange={(e) => setEmailEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#E22322]"
                  />
                  Domyślnie włącz przypomnienia e-mail dla nowych aut
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pushEnabled}
                    onChange={(e) => setPushEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#E22322]"
                  />
                  Domyślnie włącz powiadomienia Push dla nowych aut
                </label>
              </div>

              <div className="pt-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Zapisywanie...' : 'Zapisz ustawienia'}
                </button>
              </div>
            </form>
          </section>

          {/* Corporate Google Account (Gmail) Email Sender */}
          <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#1D1E20] flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#E22322]" />
                  Wysyłka przypomnień e-mail — Firmowe konto Google (Gmail)
                </h2>
                <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                  Wszystkie przypomnienia e-mail (Flota, Hikvision, dokumenty okresowe, przeglądy i
                  support) są wysyłane bezpośrednio z podłączonego konta Google po Twoim wyraźnym
                  potwierdzeniu w oknie wysyłki.
                </p>
              </div>
              <StatusBadge
                label={gmailConnected ? 'Połączono z Gmail' : 'Niepołączono'}
                tone={gmailConnected ? 'success' : 'warning'}
                dot
              />
            </div>

            {gmailError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {gmailError}
              </div>
            )}

            <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#4B5563]">Aktywne konto nadawcy</p>
                {gmailConnected ? (
                  <p className="text-sm font-mono font-semibold text-[#1D1E20] flex items-center gap-1.5 mt-0.5 truncate">
                    <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0" />
                    <span className="truncate">{gmailSenderEmail || userEmail}</span>
                  </p>
                ) : (
                  <p className="text-xs text-[#4B5563] mt-0.5">
                    Brak aktywnej sesji Gmail — kliknij przycisk obok, aby wybrać konto Google.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={connectingGmail}
                  onClick={async () => {
                    setGmailError(null);
                    setConnectingGmail(true);
                    try {
                      await onConnectGmail();
                    } catch (err) {
                      setGmailError(
                        err instanceof Error
                          ? err.message
                          : 'Nie udało się połączyć konta Google (Gmail).'
                      );
                    } finally {
                      setConnectingGmail(false);
                    }
                  }}
                  className="h-9 px-3.5 rounded-md bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] font-medium text-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                  {connectingGmail
                    ? 'Łączenie...'
                    : gmailConnected
                      ? 'Zmień konto Google (Gmail)'
                      : 'Połącz konto Google (Gmail)'}
                </button>

                {gmailConnected && (
                  <button
                    type="button"
                    onClick={onDisconnectGmail}
                    className="h-9 px-3 rounded-md bg-white hover:bg-red-50 border border-[#D4D6DA] text-[#4B5563] hover:text-[#B91C1C] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Rozłącz
                  </button>
                )}
              </div>
            </div>

            <p className="text-xs text-[#4B5563] leading-relaxed">
              <span className="font-medium text-[#1D1E20]">Zmiana maila w przyszłości:</span> możesz
              teraz testowo wysyłać wiadomości z obecnego konta Google, a gdy będzie gotowy docelowy
              adres firmowy Google, wystarczy dodać go do listy uprawnionych adresów w zakładce{' '}
              <span className="font-medium text-[#1D1E20]">Zespół i role</span> i kliknąć{' '}
              <span className="font-medium text-[#1D1E20]">Zmień konto Google (Gmail)</span>.
            </p>
          </section>

          {/* Sample Fleet Seeder (visible only when user has Fleet access) */}
          {canAccessFleet && (
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-bold text-[#1D1E20]">
                  Dane demonstracyjne floty ADD
                </h2>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Dodaj zestaw 6 przykładowych pojazdów firmowych z różnymi terminami do testów aplikacji.
                </p>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={onSeedSampleFleet}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Dodawanie...' : 'Dodaj 6 przykładowych pojazdów'}
              </button>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: TEAM & RBAC */}
      {activeTab === 'team' && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="p-6 border-b border-[#E4E5E7]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#1D1E20]">
                  Zespół i uprawnione adresy firmowe (wspólna baza ADD)
                </h2>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Wszystkie aktywne adresy z tej listy pracują na wspólnej bazie Floty, zamówień
                  Hikvision, faktur, przeglądów i supportu.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                {isAdmin ? `Dodanych adresów: ${members.length}` : 'Dostęp pracownika'}
              </span>
            </div>
          </div>

          {isAdmin ? (
            <div className="p-6 space-y-6">
              {/* Backup Administrator Redundancy Check */}
              <div
                className={`p-3.5 rounded-md border text-xs flex items-start gap-2.5 ${
                  backupAdmins.length === 0
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                {backupAdmins.length === 0 ? (
                  <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#047857] shrink-0 mt-0.5" />
                )}
                <div className="leading-relaxed">
                  {backupAdmins.length === 0 ? (
                    <>
                      <span className="font-semibold">Brak administratora rezerwowego.</span> Zalecane
                      jest nadanie roli <span className="font-semibold">Management (Admin)</span>{' '}
                      przynajmniej jednej zaufanej osobie z zarządu, aby zachować ciągłość zarządzania
                      dostępami w razie urlopu lub niedostępności konta głównego.
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">
                        Ciągłość administracji zabezpieczona:
                      </span>{' '}
                      aktywni administratorzy rezerwowi ({backupAdmins.length}):{' '}
                      <span className="font-mono">
                        {backupAdmins.map((a) => a.email).join(', ')}
                      </span>
                      .
                    </>
                  )}
                </div>
              </div>

              {memberError && (
                <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                  {memberError}
                </div>
              )}

              {/* Add corporate email form */}
              <form
                onSubmit={handleAddMemberSubmit}
                className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
              >
                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Imię i nazwisko
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="np. Anna Nowak"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Firmowy adres e-mail
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={120}
                    placeholder="anna.nowak@firma.pl"
                    value={newMemberEmail}
                    onChange={(e) => setNewMemberEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#374151] mb-1">Zespół / Rola</label>
                  <select
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as AuthorizedMemberRole)}
                    className={inputClass}
                  >
                    <option value="sales">Handel (Oferty)</option>
                    <option value="support">Projektanci / Support</option>
                    <option value="service">Serwisanci</option>
                    <option value="member">Management (Wszystko)</option>
                    <option value="admin">Management (Admin)</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={addingMember}
                    className="w-full h-10 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    {addingMember ? 'Dodawanie...' : 'Dodaj'}
                  </button>
                </div>
              </form>

              {/* Authorized emails table */}
              <div className="border border-[#E4E5E7] rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F9FAFB] border-b border-[#E4E5E7] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                      <th className="py-2.5 px-4">Osoba i firmowy e-mail</th>
                      <th className="py-2.5 px-4">Rola</th>
                      <th className="py-2.5 px-4">Status dostępu</th>
                      <th className="py-2.5 px-4 text-right">Akcje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF1] text-xs">
                    {/* Primary bootstrapped administrator row */}
                    <tr className="bg-[#FAFAFB]/50">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#1D1E20]">Główny administrator ADD</p>
                        <p className="font-mono text-[#4B5563] mt-0.5">{BOOTSTRAPPED_ADMIN_EMAIL}</p>
                      </td>
                      <td className="py-3 px-4 font-medium text-[#1D1E20]">
                        <span className="inline-flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-[#E22322]" />
                          Administrator główny
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge label="Aktywny (stały)" tone="success" dot />
                      </td>
                      <td className="py-3 px-4 text-right text-[#6B7280]">—</td>
                    </tr>

                    {loadingMembers ? (
                      <tr>
                        <td colSpan={4} className="p-4">
                          <LoadingState variant="table" rows={3} />
                        </td>
                      </tr>
                    ) : members.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-4 text-center text-[#4B5563]">
                          Nie dodano jeszcze dodatkowych firmowych adresów e-mail. Dodaj pierwszy
                          adres powyżej, aby udostępnić wspólną bazę pracownikowi.
                        </td>
                      </tr>
                    ) : (
                      members.map((member) => {
                        const isBusy = busyMemberId === member.id;
                        const isSelf =
                          member.email.toLowerCase() === userEmail.trim().toLowerCase();
                        return (
                          <tr key={member.id} className="hover:bg-[#F9FAFB]">
                            <td className="py-3 px-4">
                              <p className="font-semibold text-[#1D1E20]">{member.displayName}</p>
                              <p className="font-mono text-[#4B5563] mt-0.5">{member.email}</p>
                            </td>
                            <td className="py-3 px-4">
                              <select
                                disabled={isBusy || isSelf}
                                value={member.role === 'ops' ? 'service' : member.role}
                                onChange={(e) =>
                                  handleRoleChange(member, e.target.value as AuthorizedMemberRole)
                                }
                                className="h-8 px-2 text-xs bg-white border border-[#D4D6DA] rounded text-[#1D1E20] disabled:opacity-60 focus:outline-none focus:border-[#1D1E20]"
                              >
                                <option value="sales">Handel (Oferty)</option>
                                <option value="support">Projektanci / Support</option>
                                <option value="service">Serwisanci</option>
                                <option value="member">Management (Wszystko)</option>
                                <option value="admin">Management (Admin)</option>
                              </select>
                            </td>
                            <td className="py-3 px-4">
                              <StatusBadge
                                label={member.status === 'active' ? 'Aktywny' : 'Zawieszony'}
                                tone={member.status === 'active' ? 'success' : 'danger'}
                                dot
                              />
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy || isSelf}
                                  onClick={() => handleToggleStatus(member)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded transition-colors cursor-pointer"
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
                                  className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] disabled:opacity-40 transition-colors cursor-pointer"
                                  title="Usuń adres z listy"
                                  aria-label={`Usuń ${member.email}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="p-3.5 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md text-[11px] text-[#4B5563] space-y-1">
                <p className="font-semibold text-[#1D1E20]">
                  Widoki i uprawnienia zespołów (egzekwowane także po stronie bazy danych):
                </p>
                <p>
                  <strong className="text-[#1D1E20]">1. Management (Admin / Wszystko):</strong> pełny dostęp do wszystkich modułów (Flota, Hikvision, Oferty, Dokumenty, Przeglądy, Support, Firmy B2B, Paczki zagraniczne).
                </p>
                <p>
                  <strong className="text-[#1D1E20]">2. Handel (Oferty):</strong> wyłącznie Oferty handlowe (katalog urządzeń, PDF, marże) oraz Kartoteka B2B Firmy i Obiekty.
                </p>
                <p>
                  <strong className="text-[#1D1E20]">3. Projektanci / Support:</strong> wyłącznie Wsparcie techniczne (ewidencja godzin, kalendarz spotkań, calle i lista klientów supportu).
                </p>
                <p>
                  <strong className="text-[#1D1E20]">4. Serwisanci:</strong> wyłącznie Przeglądy serwisowe (serwisy okresowe, zaplanowane, wykonane) oraz Kartoteka obiektów B2B.
                </p>
              </div>

              <p className="text-xs text-[#4B5563] leading-relaxed">
                <span className="font-medium text-[#1D1E20]">Jak loguje się nowy pracownik?</span> Po
                dodaniu firmowego adresu e-mail powyżej, pracownik otwiera stronę ADD Panel, wybiera
                zakładkę{' '}
                <span className="font-medium text-[#1D1E20]">
                  Pierwsze logowanie (e-mail firmowy)
                </span>
                , ustawia własne hasło i potwierdza link weryfikacyjny ze swojej skrzynki pocztowej.
              </p>
            </div>
          ) : (
            <div className="p-6 text-xs text-[#4B5563] leading-relaxed">
              Jesteś zalogowany jako <span className="font-mono text-[#1D1E20]">{userEmail}</span> z
              dostępem do wspólnej bazy zespołu ADD Panel. Dodawanie i usuwanie firmowych adresów
              e-mail jest dostępne dla administratorów.
            </div>
          )}
        </section>
      )}

      {/* TAB 3: SUPPORT CLIENTS DIRECTORY */}
      {activeTab === 'support_clients' && canAccessSupport && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="p-6 border-b border-[#E4E5E7]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#1D1E20] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#E22322]" />
                  Klienci supportu (lista rozwijana)
                </h2>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Aktywni klienci wyświetlają się na liście rozwijanej w module Support — godziny
                  oraz są automatycznie rozpoznawani z wklejanych maili.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                Aktywnych: {supportClients.filter((c) => c.active).length} / {supportClients.length}
              </span>
            </div>
          </div>

          <div className="p-6 space-y-5">
            {clientError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {clientError}
              </div>
            )}

            <form
              onSubmit={handleAddSupportClient}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            >
              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Nazwa klienta *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  placeholder="np. Rockwell, Colgate, Siemens"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Domyślne rozliczenie
                </label>
                <select
                  value={newClientBilling}
                  onChange={(e) => setNewClientBilling(e.target.value as SupportBillingMode)}
                  className={inputClass}
                >
                  <option value="contract">W ramach umowy</option>
                  <option value="billable">Płatne dodatkowo</option>
                  <option value="warranty">Gwarancyjne</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Uwagi (opcjonalnie)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  placeholder="np. umowa SLA, domena maila"
                  value={newClientNotes}
                  onChange={(e) => setNewClientNotes(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={addingClient}
                  className="w-full h-10 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  {addingClient ? 'Dodawanie...' : 'Dodaj klienta'}
                </button>
              </div>
            </form>

            <div className="border border-[#E4E5E7] rounded-md overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E5E7] text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                    <th className="py-2.5 px-4">Klient</th>
                    <th className="py-2.5 px-4">Domyślne rozliczenie</th>
                    <th className="py-2.5 px-4">Status na liście</th>
                    <th className="py-2.5 px-4 text-right">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEEF1] text-xs">
                  {loadingSupportClients ? (
                    <tr>
                      <td colSpan={4} className="p-4">
                        <LoadingState variant="table" rows={3} />
                      </td>
                    </tr>
                  ) : supportClients.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-4">
                        <EmptyState
                          icon={Building2}
                          title="Brak zdefiniowanych klientów"
                          description="Dodaj pierwszego klienta powyżej (np. Rockwell, Colgate), aby pojawił się na liście rozwijanej w module Support."
                        />
                      </td>
                    </tr>
                  ) : (
                    supportClients.map((client) => {
                      const isBusy = busyClientId === client.id;
                      return (
                        <tr key={client.id} className="hover:bg-[#F9FAFB]">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#1D1E20]">{client.name}</p>
                            {client.notes && (
                              <p className="text-[11px] text-[#4B5563] mt-0.5">{client.notes}</p>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <select
                              disabled={isBusy}
                              value={client.defaultBillingMode}
                              onChange={(e) =>
                                handleUpdateClientBilling(
                                  client,
                                  e.target.value as SupportBillingMode
                                )
                              }
                              className="h-8 px-2 text-xs bg-white border border-[#D4D6DA] rounded text-[#1D1E20] disabled:opacity-60 focus:outline-none focus:border-[#1D1E20]"
                            >
                              <option value="contract">W ramach umowy</option>
                              <option value="billable">Płatne dodatkowo</option>
                              <option value="warranty">Gwarancyjne</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge
                              label={client.active ? 'Widoczny na liście' : 'Ukryty'}
                              tone={client.active ? 'success' : 'neutral'}
                              dot
                            />
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleClientActive(client)}
                                className="px-2.5 py-1 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded transition-colors cursor-pointer"
                              >
                                {client.active ? 'Ukryj' : 'Pokaż'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setDeleteClientTarget(client)}
                                className="p-1.5 text-[#6B7280] hover:text-[#B91C1C] disabled:opacity-40 transition-colors cursor-pointer"
                                title="Usuń klienta"
                                aria-label={`Usuń klienta ${client.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* TAB 4: BACKGROUND EMAIL DIGEST SCHEDULER (Admin-only) */}
      {activeTab === 'scheduler' && isAdmin && onSaveBackgroundSettings && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="p-6 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#1D1E20] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#E22322]" />
                Automatyczne przypomnienia e-mail w tle (harmonogram serwera)
              </h2>
              <p className="text-xs text-[#4B5563] mt-0.5">
                Serwer automatycznie wysyła zbiorczy raport pilnych i zbliżających się terminów —
                także wtedy, gdy aplikacja jest zamknięta.
              </p>
            </div>
            <StatusBadge
              label={bgForm.enabled ? 'Harmonogram aktywny' : 'Wyłączony'}
              tone={bgForm.enabled ? 'success' : 'neutral'}
              dot
            />
          </div>

          <form onSubmit={handleSaveBgSettings} className="p-6 space-y-5">
            {bgError && (
              <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {bgError}
              </div>
            )}

            <label className="flex items-center gap-2.5 text-sm font-semibold text-[#1D1E20] cursor-pointer">
              <input
                type="checkbox"
                checked={bgForm.enabled}
                onChange={(e) => setBgForm({ ...bgForm, enabled: e.target.checked })}
                className="w-4 h-4 accent-[#E22322]"
              />
              Włącz automatyczną wysyłkę raportu pilnych spraw w tle
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Główny odbiorca e-mail *
                </label>
                <input
                  type="email"
                  maxLength={160}
                  required={bgForm.enabled}
                  placeholder="zarzad@firma.pl"
                  value={bgForm.recipientEmail}
                  onChange={(e) => setBgForm({ ...bgForm, recipientEmail: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Kopia (CC) — opcjonalnie
                </label>
                <input
                  type="email"
                  maxLength={160}
                  placeholder="administracja@firma.pl"
                  value={bgForm.ccEmail}
                  onChange={(e) => setBgForm({ ...bgForm, ccEmail: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Godzina wysyłki (czas lokalny)
                </label>
                <select
                  value={bgForm.sendHourLocal}
                  onChange={(e) =>
                    setBgForm({ ...bgForm, sendHourLocal: Number(e.target.value) })
                  }
                  className={`${inputClass} font-mono`}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Częstotliwość wysyłki
                </label>
                <select
                  value={bgForm.intervalHours}
                  onChange={(e) =>
                    setBgForm({ ...bgForm, intervalHours: Number(e.target.value) })
                  }
                  className={inputClass}
                >
                  <option value={12}>Co 12 godzin</option>
                  <option value={24}>Codziennie (co 24h)</option>
                  <option value={48}>Co 2 dni (co 48h)</option>
                  <option value={168}>Raz w tygodniu (co 7 dni)</option>
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#374151] mb-2">
                Moduły objęte automatycznym raportem:
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#1D1E20]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgForm.includeFleet}
                    onChange={(e) => setBgForm({ ...bgForm, includeFleet: e.target.checked })}
                    className="accent-[#E22322]"
                  />
                  Flota (polisy, przeglądy, olej)
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgForm.includeInvoices}
                    onChange={(e) => setBgForm({ ...bgForm, includeInvoices: e.target.checked })}
                    className="accent-[#E22322]"
                  />
                  Dokumenty okresowe (faktury)
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgForm.includeInspections}
                    onChange={(e) =>
                      setBgForm({ ...bgForm, includeInspections: e.target.checked })
                    }
                    className="accent-[#E22322]"
                  />
                  Przeglądy serwisowe
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgForm.includeHikvision}
                    onChange={(e) => setBgForm({ ...bgForm, includeHikvision: e.target.checked })}
                    className="accent-[#E22322]"
                  />
                  Zamówienia Hikvision
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bgForm.includeSupportCalls}
                    onChange={(e) =>
                      setBgForm({ ...bgForm, includeSupportCalls: e.target.checked })
                    }
                    className="accent-[#E22322]"
                  />
                  Najbliższe calle supportowe (3 dni)
                </label>
              </div>
            </div>

            {/* Live Server Status Card */}
            <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7] text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#1D1E20]">Status serwera przypomnień</span>
                <span className="font-mono text-[11px] text-[#4B5563]">
                  {backgroundStatus?.smtpConfigured
                    ? `SMTP aktywny (${backgroundStatus.smtpHost || 'serwer firmowy'})`
                    : 'Tryb podglądu (dodaj zmienne SMTP_HOST/USER/PASS dla wysyłki na zewnątrz)'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[#4B5563]">
                <div>
                  Pilne pozycje w raporcie:{' '}
                  <span className="font-mono font-semibold text-[#1D1E20]">
                    {backgroundStatus?.digestItemCount ?? backgroundTrackedItemsCount}
                  </span>
                </div>
                <div>
                  Ostatnie uruchomienie:{' '}
                  <span className="font-mono text-[#1D1E20]">
                    {backgroundStatus?.lastRunAt
                      ? new Date(backgroundStatus.lastRunAt).toLocaleString('pl-PL')
                      : 'Brak'}
                  </span>
                </div>
                <div>
                  Kolejna wysyłka:{' '}
                  <span className="font-mono text-[#1D1E20]">
                    {backgroundStatus?.nextRunAt
                      ? new Date(backgroundStatus.nextRunAt).toLocaleString('pl-PL')
                      : bgForm.enabled
                        ? `Codziennie ok. ${String(bgForm.sendHourLocal).padStart(2, '0')}:00`
                        : '—'}
                  </span>
                </div>
              </div>
              {(backgroundStatus?.lastError || backgroundStatus?.recentRuns?.[0]?.note) && (
                <p className="text-[11px] text-[#4B5563] pt-1 border-t border-[#E4E5E7]">
                  {backgroundStatus.lastError || backgroundStatus.recentRuns[0]?.note}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={savingBg}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {savingBg ? 'Zapisywanie...' : 'Zapisz harmonogram'}
              </button>

              {onTriggerBackgroundNow && (
                <button
                  type="button"
                  disabled={sendingBgNow || !bgForm.recipientEmail.trim()}
                  onClick={handleTriggerBgNowClick}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingBgNow ? 'Wysyłanie...' : 'Wyślij raport teraz (test)'}
                </button>
              )}

              {backgroundStatus?.lastHtmlPreview && onPreviewBackgroundEmail && (
                <button
                  type="button"
                  onClick={() => onPreviewBackgroundEmail(backgroundStatus.lastHtmlPreview!)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Podgląd wygenerowanego e-maila
                </button>
              )}

              {bgSaved && (
                <span className="text-xs font-medium text-[#047857]">
                  Zapisano i zsynchronizowano z serwerem
                </span>
              )}
            </div>
          </form>
        </section>
      )}

      {/* TAB 5: IMMUTABLE AUDIT TRAIL (Admin-only) */}
      {activeTab === 'audit' && isAdmin && (
        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="p-6 border-b border-[#E4E5E7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#1D1E20] flex items-center gap-2">
                <History className="w-4 h-4 text-[#E22322]" />
                Dziennik zmian (Audit Trail)
              </h2>
              <p className="text-xs text-[#4B5563] mt-0.5">
                Niemodyfikowalna historia kluczowych operacji: zmian cen, ofert, uprawnień zespołu
                i usunięć rekordów.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
              Wpisów: {filteredAuditLogs.length}
            </span>
          </div>

          <div className="px-6 py-3.5 bg-[#FAFAFB] border-b border-[#E4E5E7] flex flex-col sm:flex-row gap-3">
            <SearchInput
              value={auditSearch}
              onChange={setAuditSearch}
              placeholder="Szukaj po osobie, nazwie obiektu lub opisie zmiany..."
              ariaLabel="Szukaj w dzienniku zmian"
              className="flex-1"
            />
            <select
              value={auditModuleFilter}
              onChange={(e) => setAuditModuleFilter(e.target.value as 'all' | AuditLogModule)}
              aria-label="Filtruj dziennik po module"
              className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#1D1E20]"
            >
              <option value="all">Wszystkie moduły</option>
              <option value="offers">Oferty handlowe</option>
              <option value="catalog">Katalog urządzeń</option>
              <option value="team">Zespół i uprawnienia</option>
              <option value="invoices">Dokumenty okresowe</option>
              <option value="inspections">Przeglądy serwisowe</option>
              <option value="hikvision">Zamówienia Hikvision</option>
              <option value="fleet">Flota</option>
              <option value="packages">Paczki zagraniczne</option>
              <option value="companies">Firmy B2B</option>
              <option value="settings">Ustawienia</option>
            </select>
          </div>

          {loadingAuditLogs ? (
            <div className="p-4">
              <LoadingState variant="table" rows={5} />
            </div>
          ) : filteredAuditLogs.length === 0 ? (
            <EmptyState
              icon={History}
              title="Brak zarejestrowanych zdarzeń"
              description="Brak zdarzeń spełniających wybrane kryteria. Nowe zmiany cen, ofert, uprawnień i usunięcia będą tutaj zapisywane automatycznie."
              actions={
                (auditSearch.trim() || auditModuleFilter !== 'all') ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditSearch('');
                      setAuditModuleFilter('all');
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    Wyczyść filtry dziennika
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="divide-y divide-[#ECEEF1]">
                {paginatedAuditLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs hover:bg-[#F9FAFB]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-[#1D1E20]">
                          {getAuditModuleLabel(entry.module)}
                        </span>
                        <span aria-hidden="true" className="text-[#9CA3AF]">
                          ·
                        </span>
                        <StatusBadge
                          label={getAuditActionLabel(entry.action)}
                          tone={
                            entry.action === 'delete' || entry.action === 'archive'
                              ? 'danger'
                              : entry.action === 'price_change'
                                ? 'warning'
                                : entry.action === 'create'
                                  ? 'success'
                                  : 'neutral'
                          }
                        />
                        <span aria-hidden="true" className="text-[#9CA3AF]">
                          ·
                        </span>
                        <span className="font-mono text-[#374151]">{entry.entityLabel}</span>
                      </div>
                      <p className="text-[#374151] leading-snug pt-0.5">{entry.summary}</p>
                      <p className="text-[11px] text-[#4B5563]">
                        Wykonał: <span className="font-medium text-[#1D1E20]">{entry.actorName}</span>{' '}
                        (<span className="font-mono">{entry.actorEmail}</span>)
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-[#4B5563] whitespace-nowrap shrink-0">
                      {formatAuditTime(entry.createdAt)}
                    </span>
                  </div>
                ))}
              </div>

              <Pagination
                totalItems={filteredAuditLogs.length}
                page={auditPage}
                pageSize={auditPageSize}
                onPageChange={setAuditPage}
                onPageSizeChange={setAuditPageSize}
                itemLabel="zdarzeń"
              />

              {hasMoreAuditLogs && onLoadMoreAuditLogs && (
                <div className="px-6 py-3 bg-[#FAFAFB] border-t border-[#E4E5E7] text-center">
                  <button
                    type="button"
                    onClick={onLoadMoreAuditLogs}
                    className="px-4 py-1.5 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F3F4F6] rounded-md cursor-pointer"
                  >
                    Załaduj starsze wpisy dziennika z serwera
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Confirm Delete Member Dialog */}
      <ConfirmDialog
        open={Boolean(deleteMemberTarget)}
        title="Usunąć pracownika z listy uprawnionych?"
        description={
          deleteMemberTarget
            ? `Czy na pewno chcesz usunąć adres „${deleteMemberTarget.email}” (${deleteMemberTarget.displayName})? Osoba ta natychmiast utraci dostęp do wspólnej bazy ADD Panel.`
            : ''
        }
        confirmLabel="Usuń adres"
        variant="danger"
        busy={Boolean(deleteMemberTarget && busyMemberId === deleteMemberTarget.id)}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => !busyMemberId && setDeleteMemberTarget(null)}
      />

      {/* Confirm Delete Support Client Dialog */}
      <ConfirmDialog
        open={Boolean(deleteClientTarget)}
        title="Usunąć klienta ze słownika supportu?"
        description={
          deleteClientTarget
            ? `Czy na pewno chcesz usunąć klienta „${deleteClientTarget.name}” z listy rozwijanej modułu Support? Jeśli chcesz tylko ukryć go na liście, użyj opcji „Ukryj”.`
            : ''
        }
        confirmLabel="Usuń klienta"
        variant="danger"
        busy={Boolean(deleteClientTarget && busyClientId === deleteClientTarget.id)}
        onConfirm={handleConfirmDeleteClient}
        onCancel={() => !busyClientId && setDeleteClientTarget(null)}
      />
    </div>
  );
}
