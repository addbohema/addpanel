import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Briefcase,
  Building2,
  CalendarClock,
  Car,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileText,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Video,
  X,
  HelpCircle,
  CheckCircle2,
} from 'lucide-react';
import { AccessGateScreen } from './components/AccessGateScreen';
import { AdminHomeView, type AdminNavigationTarget } from './components/AdminHomeView';
import { CompaniesDirectoryView } from './components/CompaniesDirectoryView';
import { DashboardView } from './components/DashboardView';
import { EmailConfirmModal, type EmailDraftItem } from './components/EmailConfirmModal';
import { EmailPreviewModal } from './components/EmailPreviewModal';
import { FleetTableView } from './components/FleetTableView';
import {
  ForeignPackagesView,
  type PackageTabFilter,
} from './components/ForeignPackagesView';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import {
  HikvisionOrdersView,
  type HikvisionTabFilter,
} from './components/HikvisionOrdersView';
import { LoginScreen } from './components/LoginScreen';
import {
  NotificationsView,
  type BulkFleetReminderPatch,
} from './components/NotificationsView';
import { PublicOrderTrackerView } from './components/PublicOrderTrackerView';
import {
  RecurringInvoicesView,
  type InvoiceCategoryFilter,
} from './components/RecurringInvoicesView';
import { SalesOffersView, type SalesSubView } from './components/SalesOffersView';
import { ServiceContractsAndWarrantiesView } from './components/ServiceContractsAndWarrantiesView';
import {
  ServiceInspectionsView,
  type InspectionBillingFilter,
} from './components/ServiceInspectionsView';
import { HelpCenterView } from './components/HelpCenterView';
import { MyWorkAndTasksView } from './components/MyWorkAndTasksView';
import { SettingsView } from './components/SettingsView';
import { SupportHoursView, type SupportSubView } from './components/SupportHoursView';
import { TimelineView } from './components/TimelineView';
import { UnbilledServicesView } from './components/UnbilledServicesView';
import { VehicleDetailDrawer } from './components/VehicleDetailDrawer';
import { VehicleModal } from './components/VehicleModal';
import { AddBrandLogo, ADD_LOGO_SRC } from './components/ui';
import { useDialogA11y } from './components/ui/useDialogA11y';
import { useAdminModulesData } from './hooks/useAdminModulesData';
import { useAuditLogs } from './hooks/useAuditLogs';
import { useAuthSession } from './hooks/useAuthSession';
import { useContractsData } from './hooks/useContractsData';
import { useFleetData } from './hooks/useFleetData';
import { useRolesRegistry } from './hooks/useRolesRegistry';
import { useUnbilledServicesData } from './hooks/useUnbilledServicesData';
import {
  formatRolesSummaryTag,
  getEffectivePermissions,
  getRoleShortTag,
  useTeamAccess,
  type EffectivePermissions,
} from './hooks/useTeamAccess';
import { SELECTABLE_ROLES } from './utils/rbac';
import {
  buildBackgroundDigestItems,
  fetchBackgroundReminderStatus,
  syncBackgroundReminderSchedule,
  triggerBackgroundReminderNow,
} from './services/backgroundReminderService';
import { buildAdminReminderEmailHtml, sendEmailViaGmail } from './services/gmailService';
import {
  buildReminderPayload,
  dispatchVehiclePushReminder,
  fetchNotificationConfig,
  registerWebPush,
} from './services/notificationService';
import type {
  AuthorizedMemberRole,
  BackgroundReminderServerStatus,
  BackgroundReminderSettings,
  CompanyRecord,
  CompanySite,
  HikvisionOrder,
  RecurringInvoice,
  SalesOffer,
  ServiceInspection,
  SupportLog,
  UnbilledService,
} from './types/admin';
import type {
  DeliveryStatus,
  NotificationServerConfig,
  ReminderType,
  Vehicle,
  VehicleFormData,
} from './types/fleet';
import { calculateExpiryStatus } from './types/contracts';
import {
  evaluateDateUrgency,
  formatHours,
  getBillingCycleLabel,
  getCurrentMonthKey,
  getInspectionBillingLabel,
  getInvoiceCategoryLabel,
  getMeetingPlatformLabel,
  getMinutesUntilSupportLogStart,
  getTodayIso,
  isHikvisionOrderActive,
  isHikvisionOrderWatchOnHik,
  isSafeHttpUrl,
  normalizeLegacyTestEmail,
  playCallAlertChime,
  resolveProfileDisplayName,
  UNAUTHORIZED_ACCESS_MESSAGE,
} from './utils/adminUtils';
import {
  collectFleetDeadlines,
  formatKm,
  formatNumberPl,
  formatPlDate,
  formatPln,
} from './utils/fleetUtils';
import { computeSalesOfferTotals, formatOfferPln, mergeOfferPrivateData } from './utils/offerUtils';
import {
  buildUnbilledServiceEmailDraft,
  evaluateUnbilledServiceDeadline,
  getEffectiveUnbilledStatusLabel,
  isUnbilledServiceOverdue,
} from './utils/unbilledServicesUtils';

type NavTab = 'home' | AdminNavigationTarget | 'help-center' | 'my-work' | 'tasks-list';

type ModuleGroupKey =
  | 'fleet'
  | 'hikvision'
  | 'sales'
  | 'invoices'
  | 'inspections'
  | 'support'
  | 'packages';

const VALID_NAV_TABS: readonly NavTab[] = [
  'home',
  'fleet-dashboard',
  'fleet-vehicles',
  'fleet-timeline',
  'fleet-notifications',
  'hikvision-active',
  'hikvision-watch',
  'hikvision-completed',
  'sales-all',
  'sales-drafts',
  'sales-sent',
  'sales-accepted',
  'sales-catalog',
  'companies',
  'service-contracts',
  'unbilled-services',
  'invoices-all',
  'invoices-urgent',
  'invoices-service',
  'invoices-periodic',
  'inspections-all',
  'inspections-urgent',
  'inspections-completed',
  'inspections-paid',
  'inspections-contract',
  'support-list',
  'support-calendar',
  'support-planned',
  'support-clients',
  'packages-all',
  'packages-export',
  'packages-import',
  'packages-archived',
  'settings',
  'help-center',
  'my-work',
  'tasks-list',
];

function readNavTabFromHash(): NavTab {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if ((VALID_NAV_TABS as readonly string[]).includes(raw)) {
    return raw as NavTab;
  }
  return 'home';
}

function getGroupForNavTab(tab: NavTab): ModuleGroupKey | null {
  if (tab.startsWith('fleet-')) return 'fleet';
  if (tab.startsWith('hikvision-')) return 'hikvision';
  if (tab.startsWith('sales-')) return 'sales';
  if (tab.startsWith('invoices-')) return 'invoices';
  if (tab.startsWith('inspections-')) return 'inspections';
  if (tab.startsWith('support-')) return 'support';
  if (tab.startsWith('packages-')) return 'packages';
  return null;
}

interface SidebarNavItem {
  id: NavTab;
  label: string;
  icon: typeof LayoutGrid;
  isActive: boolean;
  badgeText?: string | number;
  badgeUrgent?: boolean;
}

interface SidebarSection {
  key: string;
  title: string;
  items: SidebarNavItem[];
}

interface PendingFleetBatchItem {
  vehicle: Vehicle;
  reminderType: ReminderType;
  draft: EmailDraftItem;
  dueDate: string;
}

interface ActiveCallAlert {
  log: SupportLog;
  minutesRemaining: number;
  isTest?: boolean;
}

export default function App() {
  const publicTrackToken = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('track');
    return param && param.trim() ? param.trim() : null;
  }, []);

  if (publicTrackToken) {
    return <PublicOrderTrackerView token={publicTrackToken} />;
  }

  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const {
    user,
    authReady,
    authTick,
    authError,
    gmailConnected,
    gmailSenderEmail,
    clearAuthError,
    signInWithGoogle,
    connectGmailAccount,
    disconnectGmailAccount,
    signInWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
    terminateUnauthorizedSession,
    logout,
  } = useAuthSession();

  const {
    accessStatus,
    memberRoles,
    roleMatrix: teamRoleMatrix,
    isAdmin,
    effectivePermissions: activeMemberPermissions,
    members,
    loadingMembers,
    addAuthorizedMember,
    updateAuthorizedMember,
    removeAuthorizedMember,
  } = useTeamAccess(user, authReady, authTick);

  const canAccessWorkspace = accessStatus === 'authorized';

  const rolesRegistry = useRolesRegistry({
    user,
    isAuthorized: canAccessWorkspace,
    canManageRoles: activeMemberPermissions.canManageRoles,
    canManageTeam: activeMemberPermissions.canManageTeam,
    canViewAudit: activeMemberPermissions.canViewAudit,
    members,
  });

  const resolvedRoleMatrix = rolesRegistry.roleMatrix ?? teamRoleMatrix;

  // Team view preview switcher (lets team/role managers inspect dynamic roles or any team member's exact permissions)
  const [previewTarget, setPreviewTarget] = useState<string | null>(null);
  const canUsePreview =
    activeMemberPermissions.canManageTeam || activeMemberPermissions.canManageRoles || isAdmin;
  const isPreviewing = Boolean(canUsePreview && previewTarget);

  const previewMember = useMemo(() => {
    if (!isPreviewing || !previewTarget?.startsWith('member:')) return null;
    const memberId = previewTarget.slice('member:'.length);
    return members.find((m) => m.id === memberId) || null;
  }, [isPreviewing, previewTarget, members]);

  const effectivePermissions: EffectivePermissions = useMemo(() => {
    if (!isPreviewing || !previewTarget) return activeMemberPermissions;
    if (previewTarget.startsWith('member:')) {
      if (previewMember) {
        return getEffectivePermissions({
          role: previewMember.role,
          roles: previewMember.roles,
          grants: previewMember.grants,
          denies: previewMember.denies,
          isBootstrappedAdmin: false,
          roleMatrix: resolvedRoleMatrix,
        });
      }
      return activeMemberPermissions;
    }
    return getEffectivePermissions({
      role: previewTarget as AuthorizedMemberRole,
      roles: [previewTarget as AuthorizedMemberRole],
      roleMatrix: resolvedRoleMatrix,
    });
  }, [isPreviewing, previewTarget, previewMember, activeMemberPermissions, resolvedRoleMatrix]);

  const effectiveRoleLabel = useMemo(() => {
    if (!isPreviewing || !previewTarget) {
      return formatRolesSummaryTag(memberRoles, resolvedRoleMatrix?.roleNames);
    }
    if (previewMember) {
      return `${previewMember.displayName} (${formatRolesSummaryTag(
        effectivePermissions.roles,
        resolvedRoleMatrix?.roleNames
      )})`;
    }
    return getRoleShortTag(
      previewTarget as AuthorizedMemberRole,
      resolvedRoleMatrix?.roleNames
    );
  }, [
    isPreviewing,
    previewTarget,
    previewMember,
    memberRoles,
    effectivePermissions.roles,
    resolvedRoleMatrix?.roleNames,
  ]);

  const {
    profile,
    vehicles,
    reminders,
    loadingVehicles,
    loadingReminders,
    hasMoreReminders,
    loadMoreReminders,
    createVehicle,
    updateVehicle,
    updateOdometer,
    updateVehicleReminderSettings,
    bulkUpdateVehicleReminders,
    completeServiceEvent,
    deleteVehicle,
    logReminderDispatch,
    deleteReminderLog,
    updateUserPreferences,
    seedSampleFleet,
  } = useFleetData(user, authReady, canAccessWorkspace, effectivePermissions);

  const defaultEmployeeName = useMemo(
    () =>
      resolveProfileDisplayName({
        profileDisplayName: profile?.displayName,
        authDisplayName: user?.displayName,
        email: user?.email,
        isAdmin,
      }),
    [profile?.displayName, user?.displayName, user?.email, isAdmin]
  );

  const {
    hikvisionOrders,
    hikvisionSettings,
    backgroundReminderSettings,
    recurringInvoices,
    serviceInspections,
    supportLogs,
    hasMoreSupportLogs,
    loadMoreSupportLogs,
    supportClients,
    salesOffers,
    offerCatalog,
    companies,
    foreignPackages,
    loadingHikvision,
    loadingInvoices,
    loadingInspections,
    loadingSupport,
    loadingSupportClients,
    loadingSalesOffers,
    loadingOfferCatalog,
    loadingCompanies,
    loadingPackages,
    createHikvisionOrder,
    patchHikvisionOrder,
    enablePublicOrderTracking,
    revokePublicOrderTracking,
    deleteHikvisionOrder,
    saveHikvisionSettings,
    saveBackgroundReminderSettings,
    seedSampleHikvisionOrders,
    createRecurringInvoice,
    updateRecurringInvoice,
    markInvoiceIssued,
    deleteRecurringInvoice,
    seedSampleInvoices,
    createServiceInspection,
    updateServiceInspection,
    markInspectionCompleted,
    deleteServiceInspection,
    seedSampleInspections,
    createSupportLog,
    updateSupportLog,
    updateSupportLogStatus,
    deleteSupportLog,
    seedSampleSupportLogs,
    createSupportClient,
    updateSupportClient,
    deleteSupportClient,
    createSalesOffer,
    updateSalesOffer,
    updateSalesOfferStatus,
    duplicateOfferAsRevision,
    deleteSalesOffer,
    seedSampleSalesOffer,
    fetchOfferPricing,
    fetchOfferMargins,
    createOfferCatalogItem,
    updateOfferCatalogItem,
    deleteOfferCatalogItem,
    createCompanyRecord,
    updateCompanyRecord,
    deleteCompanyRecord,
    seedSampleCompanies,
    createForeignPackage,
    updateForeignPackage,
    updateForeignPackageStatus,
    deleteForeignPackage,
    seedSampleForeignPackages,
  } = useAdminModulesData(
    user,
    authReady,
    canAccessWorkspace,
    defaultEmployeeName,
    effectivePermissions
  );

  const {
    contracts: serviceContracts,
    warranties,
    loadingContracts,
    loadingWarranties,
    contractFinancialsMap,
    fetchContractFinancials,
    saveContractFinancials,
    createServiceContract,
    updateServiceContract,
    addContractAnnex,
    deleteServiceContract,
    createWarranty,
    updateWarranty,
    deleteWarranty,
    markReminderMilestoneSent,
  } = useContractsData(
    user,
    canAccessWorkspace && effectivePermissions.canAccessContracts,
    effectivePermissions,
    companies
  );

  const {
    unbilledServices,
    loadingUnbilledServices,
    createUnbilledService,
    updateUnbilledService,
    confirmServiceCompletion,
    confirmServiceInvoicing,
    changeUnbilledServiceStatus,
    deleteUnbilledService,
    recordUnbilledCompletionRequestSent,
  } = useUnbilledServicesData(
    user,
    canAccessWorkspace && effectivePermissions.canAccessUnbilledServices,
    effectivePermissions,
    defaultEmployeeName
  );

  const [activeTab, setActiveTab] = useState<NavTab>(() => readNavTabFromHash());
  const {
    auditLogs,
    loadingAuditLogs,
    hasMoreAuditLogs,
    loadMoreAuditLogs,
  } = useAuditLogs(
    canAccessWorkspace &&
      activeMemberPermissions.canViewAudit &&
      !isPreviewing &&
      activeTab === 'settings'
  );

  const [backgroundStatus, setBackgroundStatus] =
    useState<BackgroundReminderServerStatus | null>(null);

  const backgroundDigestItems = useMemo(
    () =>
      buildBackgroundDigestItems({
        settings: backgroundReminderSettings,
        vehicles,
        hikvisionOrders,
        recurringInvoices,
        serviceInspections,
        supportLogs,
        serviceContracts,
        warranties,
        canAccessContracts: effectivePermissions.canAccessContracts,
      }),
    [
      backgroundReminderSettings,
      vehicles,
      hikvisionOrders,
      recurringInvoices,
      serviceInspections,
      supportLogs,
      serviceContracts,
      warranties,
      effectivePermissions.canAccessContracts,
    ]
  );

  useEffect(() => {
    if (
      !canAccessWorkspace ||
      !activeMemberPermissions.canManageScheduler ||
      isPreviewing ||
      activeTab !== 'settings'
    ) {
      return;
    }
    fetchBackgroundReminderStatus()
      .then((status) => {
        if (status) setBackgroundStatus(status);
      })
      .catch(() => {
        // Optional background status fetch
      });
  }, [canAccessWorkspace, activeMemberPermissions.canManageScheduler, isPreviewing, activeTab]);

  useEffect(() => {
    if (
      !canAccessWorkspace ||
      !activeMemberPermissions.canManageScheduler ||
      isPreviewing ||
      !backgroundReminderSettings.enabled ||
      !backgroundReminderSettings.recipientEmail.trim()
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      syncBackgroundReminderSchedule(backgroundReminderSettings, backgroundDigestItems)
        .then((status) => {
          if (status) setBackgroundStatus(status);
        })
        .catch(() => {
          // Silent background sync retry on next change
        });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    canAccessWorkspace,
    activeMemberPermissions.canManageScheduler,
    isPreviewing,
    backgroundReminderSettings,
    backgroundDigestItems,
  ]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('add_panel_sidebar_collapsed') === '1';
  });
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('add_panel_sidebar_collapsed', next ? '1' : '0');
      }
      return next;
    });
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const quickCreateRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    open: mobileMenuOpen,
    containerRef: mobileDrawerRef,
    onClose: () => setMobileMenuOpen(false),
  });

  useEffect(() => {
    const handleGlobalShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuickCreateOpen(false);
        setGlobalSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, []);

  useEffect(() => {
    if (!quickCreateOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (quickCreateRef.current && !quickCreateRef.current.contains(event.target as Node)) {
        setQuickCreateOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setQuickCreateOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [quickCreateOpen]);

  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedCompany360Id, setSelectedCompany360Id] = useState<string | null>(null);

  // Contextual create modal triggers for operational modules
  const [hikvisionCreateTrigger, setHikvisionCreateTrigger] = useState(0);
  const [salesOfferCreateTrigger, setSalesOfferCreateTrigger] = useState(0);
  const [salesCatalogCreateTrigger, setSalesCatalogCreateTrigger] = useState(0);
  const [companiesCreateTrigger, setCompaniesCreateTrigger] = useState(0);
  const [invoiceCreateTrigger, setInvoiceCreateTrigger] = useState(0);
  const [inspectionCreateTrigger, setInspectionCreateTrigger] = useState(0);
  const [contractsCreateTrigger, setContractsCreateTrigger] = useState(0);
  const [unbilledCreateTrigger, setUnbilledCreateTrigger] = useState(0);
  const [supportFocusAddTrigger, setSupportFocusAddTrigger] = useState(0);
  const [packagesCreateTrigger, setPackagesCreateTrigger] = useState(0);

  // Cross-module handoff: Companies & Sites -> New Sales Offer
  const [prefillOfferFromCompany, setPrefillOfferFromCompany] = useState<{
    company: CompanyRecord;
    site?: CompanySite;
    trigger: number;
  } | null>(null);

  const [serverConfig, setServerConfig] = useState<NotificationServerConfig | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [pushNote, setPushNote] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedingModule, setSeedingModule] = useState<string | null>(null);
  const [sendingBatch, setSendingBatch] = useState(false);

  // Global 10-minute pre-call alert state (Support Punkt 2)
  const [callAlertsEnabled, setCallAlertsEnabled] = useState<boolean>(true);
  const [activeCallAlerts, setActiveCallAlerts] = useState<ActiveCallAlert[]>([]);
  const dismissedAlertIdsRef = useRef<Set<string>>(new Set());
  const soundPlayedAlertIdsRef = useRef<Set<string>>(new Set());

  // Global Gmail Confirmation Modal state (mandatory explicit confirmation before sending)
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailModalMode, setEmailModalMode] = useState<'single' | 'batch'>('single');
  const [singleEmailDraft, setSingleEmailDraft] = useState<EmailDraftItem | null>(null);
  const [singleEmailContext, setSingleEmailContext] = useState<{
    fleetVehicle?: Vehicle;
    fleetReminderType?: ReminderType;
    dueDate?: string;
    unbilledService?: UnbilledService;
  } | null>(null);
  const [pendingBatchItems, setPendingBatchItems] = useState<PendingFleetBatchItem[]>([]);
  const [sendingEmailModal, setSendingEmailModal] = useState(false);

  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [emailPreview, setEmailPreview] = useState<{
    open: boolean;
    recipient: string;
    subject: string;
    deliveryStatus: DeliveryStatus;
    htmlPreview?: string;
    messageText?: string;
    note?: string;
  }>({
    open: false,
    recipient: '',
    subject: '',
    deliveryStatus: 'preview_logged',
  });

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  }, []);

  useEffect(() => {
    if (!canAccessWorkspace || !user) {
      setServerConfig(null);
      return;
    }
    fetchNotificationConfig()
      .then(setServerConfig)
      .catch(() => {
        // Server config is optional when using Gmail API
      });
  }, [canAccessWorkspace, user]);

  // Clear transient workspace state whenever user loses authorization
  useEffect(() => {
    if (canAccessWorkspace) return;
    setSelectedVehicleId(null);
    setSelectedCompany360Id(null);
    setVehicleModalOpen(false);
    setEditingVehicle(null);
    setPrefillOfferFromCompany(null);
    setPreviewTarget(null);
    setActiveCallAlerts([]);
    setEmailModalOpen(false);
    setSingleEmailDraft(null);
    setSingleEmailContext(null);
    setPendingBatchItems([]);
    setEmailPreview({
      open: false,
      recipient: '',
      subject: '',
      deliveryStatus: 'preview_logged',
    });
    setBackgroundStatus(null);
    setGlobalSearchOpen(false);
    setQuickCreateOpen(false);
  }, [canAccessWorkspace]);

  // Immediately terminate Firebase session if authenticated user is not an active authorizedMember
  useEffect(() => {
    if (authReady && user && accessStatus === 'unauthorized') {
      void terminateUnauthorizedSession(UNAUTHORIZED_ACCESS_MESSAGE);
    }
  }, [authReady, user, accessStatus, terminateUnauthorizedSession]);

  // Global 10-minute pre-call alert watcher
  useEffect(() => {
    if (!canAccessWorkspace || !callAlertsEnabled) {
      setActiveCallAlerts((prev) => prev.filter((a) => a.isTest));
      return;
    }

    const checkUpcomingCalls = () => {
      const now = new Date();
      const matched: ActiveCallAlert[] = [];

      for (const log of supportLogs) {
        if (log.status !== 'planned') continue;
        if (dismissedAlertIdsRef.current.has(log.id)) continue;
        const mins = getMinutesUntilSupportLogStart(log, now);
        if (mins !== null && mins <= 10 && mins >= -15) {
          matched.push({ log, minutesRemaining: mins });
          if (!soundPlayedAlertIdsRef.current.has(log.id)) {
            soundPlayedAlertIdsRef.current.add(log.id);
            playCallAlertChime();
            if (
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              try {
                const whenText =
                  mins <= 0 ? 'Rozpoczyna się teraz' : `Za ${mins} min (${log.startTime})`;
                new Notification(`Call support: ${log.clientName} — ${whenText}`, {
                  body: log.description,
                  icon: ADD_LOGO_SRC,
                  tag: `add-support-call-${log.id}`,
                });
              } catch {
                // Browser notification may be blocked in embedded iframe
              }
            }
          }
        }
      }

      setActiveCallAlerts((prev) => {
        const preservedTest = prev.filter((a) => a.isTest);
        return [...preservedTest, ...matched];
      });
    };

    checkUpcomingCalls();
    const timer = window.setInterval(checkUpcomingCalls, 30000);
    return () => window.clearInterval(timer);
  }, [canAccessWorkspace, callAlertsEnabled, supportLogs]);

  const handleTestCallAlert = useCallback(() => {
    playCallAlertChime();
    const nextPlanned = supportLogs.find((l) => l.status === 'planned');
    const demoLog: SupportLog = nextPlanned || {
      id: '__test_call_alert__',
      clientName: supportClients[0]?.name || 'Rockwell',
      date: new Date().toISOString().slice(0, 10),
      hours: 1,
      startTime: '10:00',
      endTime: '11:00',
      status: 'planned',
      meetingUrl: '',
      category: 'remote',
      billingMode: 'contract',
      employeeName: defaultEmployeeName,
      description: 'Testowy alert — tak wygląda przypomnienie 10 minut przed zaplanowanym callem.',
      ticketRef: '',
      ownerId: '',
    };
    setActiveCallAlerts((prev) => [
      { log: demoLog, minutesRemaining: 10, isTest: true },
      ...prev.filter((a) => !a.isTest && a.log.id !== demoLog.id),
    ]);
    showToast('Odtworzono testowy alert przed callem.');
  }, [supportLogs, supportClients, defaultEmployeeName, showToast]);

  const handleDismissCallAlert = (logId: string, isTest?: boolean) => {
    if (!isTest) {
      dismissedAlertIdsRef.current.add(logId);
    }
    setActiveCallAlerts((prev) =>
      prev.filter((a) => !(a.log.id === logId && Boolean(a.isTest) === Boolean(isTest)))
    );
  };

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || null,
    [vehicles, selectedVehicleId]
  );

  // Live sidebar numeric indicators across modules
  const urgentDeadlinesCount = useMemo(
    () => collectFleetDeadlines(vehicles).filter((d) => d.urgency !== 'ok').length,
    [vehicles]
  );

  const activeHikOrdersCount = useMemo(
    () => hikvisionOrders.filter(isHikvisionOrderActive).length,
    [hikvisionOrders]
  );
  const watchHikOrdersCount = useMemo(
    () => hikvisionOrders.filter(isHikvisionOrderWatchOnHik).length,
    [hikvisionOrders]
  );

  const urgentInvoicesCount = useMemo(
    () =>
      recurringInvoices.filter(
        (inv) =>
          inv.status === 'active' &&
          evaluateDateUrgency(inv.nextDueDate, inv.reminderDaysBefore).urgency !== 'ok'
      ).length,
    [recurringInvoices]
  );

  const urgentInspectionsCount = useMemo(
    () =>
      serviceInspections.filter(
        (insp) =>
          insp.status === 'active' &&
          evaluateDateUrgency(insp.nextDueDate, insp.reminderDaysBefore).urgency !== 'ok'
      ).length,
    [serviceInspections]
  );

  const urgentContractsAndWarrantiesCount = useMemo(() => {
    const expContracts = serviceContracts.filter((c) => {
      if (c.status !== 'active') return false;
      const exp = calculateExpiryStatus(c.validTo, c.status);
      return exp.isExpired || exp.daysRemaining <= 30;
    }).length;
    const expWarranties = warranties.filter((w) => {
      if (w.status !== 'active') return false;
      const exp = calculateExpiryStatus(w.validTo, w.status);
      return exp.isExpired || exp.daysRemaining <= 30;
    }).length;
    return expContracts + expWarranties;
  }, [serviceContracts, warranties]);

  const currentMonthSupportHours = useMemo(() => {
    const month = getCurrentMonthKey();
    return supportLogs
      .filter((l) => l.date.startsWith(month))
      .reduce((sum, l) => sum + (l.hours || 0), 0);
  }, [supportLogs]);
  const plannedSupportCount = useMemo(
    () => supportLogs.filter((l) => l.status === 'planned').length,
    [supportLogs]
  );
  const activeForeignPackagesCount = useMemo(
    () => foreignPackages.filter((p) => p.status !== 'archived').length,
    [foreignPackages]
  );
  const unbilledOverdueCount = useMemo(
    () => unbilledServices.filter((item) => isUnbilledServiceOverdue(item)).length,
    [unbilledServices]
  );
  const unbilledActiveCount = useMemo(
    () =>
      unbilledServices.filter(
        (item) => item.status === 'open' || item.status === 'ready_for_invoice'
      ).length,
    [unbilledServices]
  );

  const defaultEmail = normalizeLegacyTestEmail(
    profile?.defaultReminderEmail || user?.email || ''
  );

  const activeGroupKey = getGroupForNavTab(activeTab);

  // Flat 4-section / 9-item sidebar (zero nested accordions, fits without scrolling)
  const sidebarSections: SidebarSection[] = useMemo(() => {
    const sections: SidebarSection[] = [
      {
        key: 'main',
        title: 'Główne',
        items: [
          {
            id: 'home',
            label: 'Pulpit',
            icon: LayoutGrid,
            isActive: activeTab === 'home',
          },
          {
            id: 'my-work' as NavTab,
            label: 'Moja praca',
            icon: CheckCircle2,
            isActive: activeTab === 'my-work',
          },
          {
            id: 'tasks-list' as NavTab,
            label: 'Zadania i Menedżer',
            icon: ClipboardCheck,
            isActive: activeTab === 'tasks-list',
          },
        ],
      },
      {
        key: 'clients-sales',
        title: 'Klienci i Sprzedaż',
        items: [
          ...(effectivePermissions.canAccessCompanies
            ? [
                {
                  id: 'companies' as NavTab,
                  label: 'Firmy i Obiekty (B2B)',
                  icon: Building2,
                  isActive: activeTab === 'companies',
                  badgeText: companies.length > 0 ? companies.length : undefined,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessSales
            ? [
                {
                  id: 'sales-all' as NavTab,
                  label: 'Oferty handlowe',
                  icon: Briefcase,
                  isActive: activeGroupKey === 'sales',
                  badgeText: salesOffers.length > 0 ? salesOffers.length : undefined,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessHikvision
            ? [
                {
                  id: 'hikvision-active' as NavTab,
                  label: 'Zamówienia Hikvision',
                  icon: Package,
                  isActive: activeGroupKey === 'hikvision',
                  badgeText:
                    watchHikOrdersCount > 0
                      ? watchHikOrdersCount
                      : activeHikOrdersCount > 0
                        ? activeHikOrdersCount
                        : undefined,
                  badgeUrgent: watchHikOrdersCount > 0,
                },
              ]
            : []),
        ],
      },
      {
        key: 'operations',
        title: 'Operacje',
        items: [
          ...(effectivePermissions.canAccessContracts
            ? [
                {
                  id: 'service-contracts' as NavTab,
                  label: 'Umowy i Gwarancje',
                  icon: ShieldCheck,
                  isActive: activeTab === 'service-contracts',
                  badgeText:
                    urgentContractsAndWarrantiesCount > 0
                      ? urgentContractsAndWarrantiesCount
                      : serviceContracts.length + warranties.length > 0
                        ? serviceContracts.length + warranties.length
                        : undefined,
                  badgeUrgent: urgentContractsAndWarrantiesCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessInspections
            ? [
                {
                  id: 'inspections-all' as NavTab,
                  label: 'Przeglądy serwisowe',
                  icon: ClipboardCheck,
                  isActive: activeGroupKey === 'inspections',
                  badgeText: urgentInspectionsCount > 0 ? urgentInspectionsCount : undefined,
                  badgeUrgent: urgentInspectionsCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessSupport
            ? [
                {
                  id: 'support-list' as NavTab,
                  label: 'Wsparcie techniczne',
                  icon: Clock,
                  isActive: activeGroupKey === 'support',
                  badgeText:
                    plannedSupportCount > 0
                      ? plannedSupportCount
                      : currentMonthSupportHours > 0
                        ? formatHours(currentMonthSupportHours)
                        : undefined,
                  badgeUrgent: plannedSupportCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessInvoices
            ? [
                {
                  id: 'invoices-all' as NavTab,
                  label: 'Dokumenty okresowe',
                  icon: FileText,
                  isActive: activeGroupKey === 'invoices',
                  badgeText: urgentInvoicesCount > 0 ? urgentInvoicesCount : undefined,
                  badgeUrgent: urgentInvoicesCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessUnbilledServices
            ? [
                {
                  id: 'unbilled-services' as NavTab,
                  label: 'Niezafakturowane usługi',
                  icon: FileCheck2,
                  isActive: activeTab === 'unbilled-services',
                  badgeText:
                    unbilledOverdueCount > 0
                      ? unbilledOverdueCount
                      : unbilledActiveCount > 0
                        ? unbilledActiveCount
                        : undefined,
                  badgeUrgent: unbilledOverdueCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessFleet
            ? [
                {
                  id: 'fleet-dashboard' as NavTab,
                  label: 'Flota',
                  icon: Car,
                  isActive: activeGroupKey === 'fleet',
                  badgeText: urgentDeadlinesCount > 0 ? urgentDeadlinesCount : undefined,
                  badgeUrgent: urgentDeadlinesCount > 0,
                },
              ]
            : []),
          ...(effectivePermissions.canAccessPackages
            ? [
                {
                  id: 'packages-all' as NavTab,
                  label: 'Paczki zagraniczne',
                  icon: Scale,
                  isActive: activeGroupKey === 'packages',
                  badgeText:
                    activeForeignPackagesCount > 0 ? activeForeignPackagesCount : undefined,
                },
              ]
            : []),
        ],
      },
      {
        key: 'system',
        title: 'System',
        items: [
          {
            id: 'settings',
            label: 'Ustawienia',
            icon: Settings,
            isActive: activeTab === 'settings',
          },
        ],
      },
    ];

    return sections.filter((section) => section.items.length > 0);
  }, [
    activeTab,
    activeGroupKey,
    effectivePermissions,
    companies.length,
    salesOffers.length,
    watchHikOrdersCount,
    activeHikOrdersCount,
    urgentContractsAndWarrantiesCount,
    serviceContracts.length,
    warranties.length,
    urgentInspectionsCount,
    plannedSupportCount,
    currentMonthSupportHours,
    urgentInvoicesCount,
    urgentDeadlinesCount,
    activeForeignPackagesCount,
    unbilledOverdueCount,
    unbilledActiveCount,
  ]);

  const handleOpenAddModal = () => {
    setEditingVehicle(null);
    setVehicleModalOpen(true);
  };

  const handleOpenEditModal = (vehicle: Vehicle) => {
    setEditingVehicle(vehicle);
    setVehicleModalOpen(true);
  };

  const handleSaveVehicle = async (formData: VehicleFormData) => {
    if (editingVehicle) {
      await updateVehicle(editingVehicle.id, formData);
      showToast(`Zaktualizowano pojazd ${formData.plateNumber}.`);
    } else {
      const id = await createVehicle(formData);
      setSelectedVehicleId(id);
      showToast(`Dodano pojazd ${formData.plateNumber} do floty ADD.`);
    }
  };

  const handleSeedFleet = async () => {
    setSeeding(true);
    try {
      const added = await seedSampleFleet();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych pojazdów floty ADD.`
          : 'Wszystkie przykładowe pojazdy ADD znajdują się już w rejestrze.'
      );
    } catch {
      showToast('Nie udało się załadować danych przykładowych.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedHikvision = async () => {
    setSeedingModule('hikvision');
    try {
      const added = await seedSampleHikvisionOrders();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych zamówień Hikvision.`
          : 'Przykładowe zamówienia Hikvision znajdują się już w rejestrze.'
      );
    } catch {
      showToast('Nie udało się załadować przykładowych zamówień.', 'error');
    } finally {
      setSeedingModule(null);
    }
  };

  const handleSeedInvoices = async () => {
    setSeedingModule('invoices');
    try {
      const added = await seedSampleInvoices();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych harmonogramów dokumentów.`
          : 'Przykładowe harmonogramy znajdują się już w rejestrze.'
      );
    } catch {
      showToast('Nie udało się załadować przykładowych dokumentów.', 'error');
    } finally {
      setSeedingModule(null);
    }
  };

  const handleSeedInspections = async () => {
    setSeedingModule('inspections');
    try {
      const added = await seedSampleInspections();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych przeglądów serwisowych.`
          : 'Przykładowe przeglądy serwisowe znajdują się już w rejestrze.'
      );
    } catch {
      showToast('Nie udało się załadować przykładowych przeglądów.', 'error');
    } finally {
      setSeedingModule(null);
    }
  };

  const handleSeedSupport = async () => {
    setSeedingModule('support');
    try {
      const added = await seedSampleSupportLogs();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych wpisów supportu.`
          : 'Przykładowe wpisy supportu znajdują się już w ewidencji.'
      );
    } catch {
      showToast('Nie udało się załadować przykładowych wpisów.', 'error');
    } finally {
      setSeedingModule(null);
    }
  };

  const handleSeedForeignPackages = async () => {
    setSeedingModule('packages');
    try {
      const added = await seedSampleForeignPackages();
      showToast(
        added > 0
          ? `Dodano ${added} przykładowych paczek zagranicznych.`
          : 'Przykładowe paczki zagraniczne znajdują się już w ewidencji.'
      );
    } catch {
      showToast('Nie udało się załadować przykładowych paczek zagranicznych.', 'error');
    } finally {
      setSeedingModule(null);
    }
  };

  const handleEnablePush = async () => {
    let config = serverConfig;
    if (!config) {
      try {
        config = await fetchNotificationConfig();
        setServerConfig(config);
      } catch {
        // Fallback without VAPID key
      }
    }
    const result = await registerWebPush(config?.vapidPublicKey || '', user?.uid);
    setPushPermission(result.permission);
    setPushNote(result.note);
    showToast(result.note, result.permission === 'granted' ? 'info' : 'error');
  };

  const handleConnectGmailWithToast = useCallback(async () => {
    const res = await connectGmailAccount();
    showToast(`Połączono konto Gmail do wysyłki przypomnień: ${res.email}`);
  }, [connectGmailAccount, showToast]);

  // ============================================================================
  // Gmail Draft Builders (All open EmailConfirmModal for explicit confirmation)
  // ============================================================================

  const buildFleetEmailDraft = useCallback(
    (vehicle: Vehicle, type: ReminderType): { draft: EmailDraftItem; dueDate: string } => {
      const payload = buildReminderPayload(vehicle, type);
      const recipient = vehicle.driverEmail || vehicle.additionalNotifyEmail || defaultEmail;
      const cc =
        vehicle.additionalNotifyEmail && vehicle.additionalNotifyEmail !== recipient
          ? vehicle.additionalNotifyEmail
          : undefined;
      const details: EmailDraftItem['details'] = [
        { label: 'Pojazd', value: `${payload.vehicleLabel} (${vehicle.plateNumber})` },
        { label: 'Kierowca', value: vehicle.driverName || 'Nieprzypisany' },
        { label: 'Zdarzenie', value: payload.typeLabel },
        { label: 'Termin', value: payload.dueDateFormatted, accent: true },
      ];
      if (type === 'oil') {
        details.push({
          label: 'Przebieg / Limit oleju',
          value: `${formatKm(vehicle.currentMileage)} / ${formatKm(vehicle.oilNextMileage)}`,
        });
      }
      return {
        dueDate: payload.dueDateFormatted,
        draft: {
          to: recipient,
          cc,
          subject: payload.subject,
          message: payload.message,
          moduleLabel: 'Flota',
          urgencyLabel: payload.urgencyLabel,
          isUrgent: payload.evaluation.urgency === 'overdue',
          headline: `${payload.typeLabel} — ${vehicle.plateNumber}`,
          details,
        },
      };
    },
    [defaultEmail]
  );

  const handleSendEmail = async (vehicle: Vehicle, type: ReminderType) => {
    const { draft, dueDate } = buildFleetEmailDraft(vehicle, type);
    setEmailModalMode('single');
    setSingleEmailDraft(draft);
    setSingleEmailContext({ fleetVehicle: vehicle, fleetReminderType: type, dueDate });
    setEmailModalOpen(true);
  };

  const handleNotifyHikvisionBoss = (order: HikvisionOrder) => {
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: hikvisionSettings.bossEmail || defaultEmail,
      subject: `[${order.zdNumber}] Zaakceptowano na Hiku (${order.offerCode}) — czekamy na nr SAP`,
      message: `Cześć,\n\nZamówienie dla ${order.zdNumber} (kod ${order.offerCode}) zostało zaakceptowane na stronie Hikvision.\nProsimy o przesłanie numeru SAP do dopisania w Subiekcie.`,
      moduleLabel: 'Zamówienia Hikvision',
      urgencyLabel: 'ZAAKCEPTOWANO NA HIKU — CZEKAMY NA NR SAP',
      isUrgent: false,
      headline: `${order.zdNumber} (${order.offerCode})`,
      details: [
        { label: 'Numer ZD', value: order.zdNumber },
        { label: 'Kod oferty Hika', value: order.offerCode || '—' },
        ...(order.note ? [{ label: 'Notatka', value: order.note }] : []),
        { label: 'Status', value: 'Zaakceptowano na Hiku — czekamy na numer SAP', accent: true },
      ],
    });
    setEmailModalOpen(true);
  };

  const handleSendPublicTrackingLinkEmail = (
    order: HikvisionOrder,
    trackingUrl: string,
    publicLabel: string
  ) => {
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: '',
      subject: `Status realizacji zamówienia ${order.zdNumber}${publicLabel ? ` — ${publicLabel}` : ''}`,
      message: `Dzień dobry,\n\nponiżej przesyłamy link do bieżącego podglądu postępu realizacji zamówienia ${order.zdNumber}${publicLabel ? ` (${publicLabel})` : ''}:\n\n${trackingUrl}\n\nStrona aktualizuje się automatycznie wraz z kolejnymi etapami realizacji (nie wymaga logowania).`,
      moduleLabel: 'Zamówienia Hikvision',
      urgencyLabel: 'LINK DO ŚLEDZENIA ZAMÓWIENIA',
      isUrgent: false,
      headline: `Postęp realizacji — ${order.zdNumber}`,
      details: [
        { label: 'Numer zamówienia', value: order.zdNumber },
        ...(publicLabel ? [{ label: 'Opis', value: publicLabel }] : []),
        { label: 'Dostęp', value: 'Link tylko do odczytu (bez logowania)', accent: true },
      ],
      actionLink: {
        label: 'Sprawdź aktualny status zamówienia',
        url: trackingUrl,
      },
    });
    setEmailModalOpen(true);
  };

  const handleOpenInvoiceEmail = (inv: RecurringInvoice) => {
    const ev = evaluateDateUrgency(inv.nextDueDate, inv.reminderDaysBefore);
    const dueFormatted = formatPlDate(inv.nextDueDate);
    const canViewFinance = effectivePermissions.canViewContractsFinance;
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: defaultEmail,
      subject: `[ADD Panel · Dokumenty okresowe] ${inv.clientName} — termin ${dueFormatted}`,
      message: `Przypomnienie o wystawieniu dokumentu (${getInvoiceCategoryLabel(inv.invoiceCategory)}) dla klienta ${inv.clientName}.\n\nTytuł: ${inv.title}\nCykl: ${getBillingCycleLabel(inv.billingCycle)}${
        canViewFinance ? `\nKwota netto: ${formatPln(inv.netAmountPln)}` : ''
      }\nPlanowany termin wystawienia: ${dueFormatted} (${ev.summaryText}).`,
      moduleLabel: 'Dokumenty okresowe',
      urgencyLabel:
        ev.urgency === 'overdue'
          ? 'PILNE — PO TERMINIE WYSTAWIENIA'
          : ev.urgency === 'warning'
            ? 'ZBLIŻAJĄCY SIĘ TERMIN WYSTAWIENIA'
            : 'HARMONOGRAM DOKUMENTÓW',
      isUrgent: ev.urgency === 'overdue',
      headline: `${inv.clientName} — ${inv.title}`,
      details: [
        { label: 'Typ dokumentu', value: getInvoiceCategoryLabel(inv.invoiceCategory) },
        { label: 'Cykl rozliczeniowy', value: getBillingCycleLabel(inv.billingCycle) },
        ...(canViewFinance
          ? [{ label: 'Kwota netto', value: formatPln(inv.netAmountPln) }]
          : []),
        { label: 'Termin wystawienia', value: dueFormatted, accent: ev.urgency !== 'ok' },
      ],
    });
    setEmailModalOpen(true);
  };

  const handleOpenInspectionEmail = (insp: ServiceInspection) => {
    const ev = evaluateDateUrgency(insp.nextDueDate, insp.reminderDaysBefore);
    const dueFormatted = formatPlDate(insp.nextDueDate);
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: defaultEmail,
      subject: `[ADD Panel · Przegląd serwisowy] ${insp.clientName} — termin ${dueFormatted}`,
      message: `Przypomnienie o przeglądzie serwisowym dla klienta ${insp.clientName}${insp.siteAddress ? ` (${insp.siteAddress})` : ''}.\n\nZakres: ${insp.systemScope}\nRozliczenie: ${getInspectionBillingLabel(insp.billingType)}${insp.assignedTechnician ? `\nPrzypisany technik: ${insp.assignedTechnician}` : ''}\nTermin wykonania: ${dueFormatted} (${ev.summaryText}).`,
      moduleLabel: 'Przeglądy serwisowe',
      urgencyLabel:
        ev.urgency === 'overdue'
          ? 'PILNE — ZALEGŁY PRZEGLĄD'
          : ev.urgency === 'warning'
            ? 'ZBLIŻAJĄCY SIĘ PRZEGLĄD'
            : 'HARMONOGRAM PRZEGLĄDU',
      isUrgent: ev.urgency === 'overdue',
      headline: `Przegląd serwisowy — ${insp.clientName}`,
      details: [
        { label: 'Zakres', value: insp.systemScope },
        { label: 'Rozliczenie', value: getInspectionBillingLabel(insp.billingType) },
        { label: 'Technik', value: insp.assignedTechnician || 'Do przydzielenia' },
        { label: 'Termin przeglądu', value: dueFormatted, accent: ev.urgency !== 'ok' },
      ],
    });
    setEmailModalOpen(true);
  };

  const handleOpenSupportEmail = (log: SupportLog) => {
    const dateFormatted = formatPlDate(log.date);
    const timeRange =
      log.startTime && log.endTime ? `${log.startTime}–${log.endTime}` : formatHours(log.hours);
    const hasLink = isSafeHttpUrl(log.meetingUrl);
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: defaultEmail,
      subject: `[ADD Panel · Support] ${log.clientName} — ${dateFormatted} (${timeRange})`,
      message: `Przypomnienie o spotkaniu / wsparciu technicznym dla klienta ${log.clientName}.\n\nData: ${dateFormatted}\nGodziny: ${timeRange} (${formatHours(log.hours)})\nTemat: ${log.description}${hasLink ? `\nLink do calla: ${log.meetingUrl}` : ''}`,
      moduleLabel: 'Wsparcie techniczne',
      urgencyLabel: log.status === 'planned' ? 'ZAPLANOWANY CALL SUPPORT' : 'PODSUMOWANIE SUPPORTU',
      isUrgent: false,
      headline: `Support: ${log.clientName} (${dateFormatted}, ${timeRange})`,
      details: [
        { label: 'Klient', value: log.clientName },
        { label: 'Data i godziny', value: `${dateFormatted} · ${timeRange}`, accent: true },
        { label: 'Czas rozliczeniowy', value: formatHours(log.hours) },
        { label: 'Pracownik', value: log.employeeName },
      ],
      actionLink: hasLink
        ? { label: `Dołącz do calla (${getMeetingPlatformLabel(log.meetingUrl)})`, url: log.meetingUrl! }
        : undefined,
    });
    setEmailModalOpen(true);
  };

  const handleOpenSalesOfferEmail = async (offer: SalesOffer) => {
    if (!effectivePermissions.canViewOffersPricing) {
      showToast(
        'Wysyłka handlowego podsumowania oferty wymaga uprawnienia finance.offers_pricing.',
        'error'
      );
      return;
    }
    if (offer.pricingStatus === 'pending_repricing') {
      showToast(
        'Oferta wymaga ponownej wyceny (zmieniono zakres operacyjny bez praw cenowych) przed wysłaniem do klienta.',
        'error'
      );
      return;
    }
    let offerForEmail = offer;
    try {
      const pricingDoc = await fetchOfferPricing(offer.id);
      offerForEmail = mergeOfferPrivateData(offer, pricingDoc, null, {
        canViewPricing: true,
        canViewMargins: false,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Nie udało się pobrać danych cenowych oferty.';
      showToast(message, 'error');
      return;
    }
    const totals = computeSalesOfferTotals(offerForEmail);
    setEmailModalMode('single');
    setSingleEmailContext(null);
    setSingleEmailDraft({
      to: offerForEmail.clientEmail || '',
      subject: `Oferta handlowa ADD ${offerForEmail.refNumber}${offerForEmail.siteName ? ` — ${offerForEmail.siteName}` : ''}`,
      message: `Dzień dobry,\n\nprzesyłamy podsumowanie oferty handlowej nr ${offerForEmail.refNumber} dla ${offerForEmail.clientName}${offerForEmail.siteName ? ` (obiekt: ${offerForEmail.siteName})` : ''}.\n\nCałkowita wartość oferty netto: ${formatOfferPln(totals.totalNet)}\nWartość brutto (23% VAT): ${formatOfferPln(totals.totalGross)}\n\nW tym:\n• B. Urządzenia: ${formatOfferPln(totals.equipmentTotalNet)}\n• C. Materiały instalacyjne: ${formatOfferPln(totals.installationMaterialsNet)}\n• D. Razem roboty: ${formatOfferPln(totals.totalWorkNet)}\n\nSzczegółową ofertę PDF (2 strony A4) można dołączyć jako załącznik lub wydrukować bezpośrednio z generatora ofert ADD.\n\nPozdrawiamy,\n${offerForEmail.preparedBy}\nADD · ul. Ząbkowska 18 paw. U11, Warszawa · tel. +48 222 668 648`,
      moduleLabel: 'Oferty handlowe',
      urgencyLabel: `OFERTA ${offerForEmail.refNumber}`,
      isUrgent: false,
      headline: `${offerForEmail.clientName}${offerForEmail.siteName ? ` — ${offerForEmail.siteName}` : ''}`,
      details: [
        { label: 'Numer referencyjny', value: offerForEmail.refNumber },
        {
          label: 'Instalacja / System',
          value: `${offerForEmail.installationType || '—'} / ${offerForEmail.systemName || '—'}`,
        },
        { label: 'Wartość netto (Sekcja A)', value: formatOfferPln(totals.totalNet), accent: true },
        {
          label: 'Ważność oferty',
          value: `${offerForEmail.validDays || 14} dni od ${offerForEmail.documentDate}`,
        },
      ],
    });
    setEmailModalOpen(true);
  };

  const handleOpenUnbilledServiceEmail = useCallback(
    (item: UnbilledService) => {
      const todayIso = getTodayIso();
      const evaluation = evaluateUnbilledServiceDeadline(item, todayIso);
      const draftText = buildUnbilledServiceEmailDraft(item, {
        todayIso,
        senderName: defaultEmployeeName,
      });
      const responsibleLower = (item.responsiblePerson || '').trim().toLowerCase();
      const matchedMember = responsibleLower
        ? members.find(
            (m) =>
              m.status === 'active' &&
              (m.displayName || '').trim().toLowerCase() === responsibleLower &&
              m.email
          )
        : undefined;
      const recipientEmail = matchedMember?.email || defaultEmail;

      const urgencyLabel = evaluation.isOverdue
        ? `PILNE — PO TERMINIE (${evaluation.summaryText.toUpperCase()})`
        : evaluation.isWarning
          ? 'ZBLIŻAJĄCY SIĘ TERMIN REALIZACJI'
          : item.status === 'open'
            ? 'PROŚBA O POTWIERDZENIE REALIZACJI'
            : item.status === 'ready_for_invoice'
              ? 'DO WYSTAWIENIA FAKTURY'
              : 'INFORMACJA O ZLECENIU ZK';

      const details: EmailDraftItem['details'] = [
        { label: 'Numer ZK', value: item.zkNumber },
        { label: 'Klient', value: item.clientName },
        { label: 'Opis usługi', value: item.serviceDescription },
        { label: 'Odpowiedzialny', value: item.responsiblePerson },
        {
          label: 'Prognozowany termin',
          value: formatPlDate(item.forecastCompletionDate),
          accent: evaluation.isOverdue,
        },
        {
          label: 'Status',
          value: evaluation.isOverdue
            ? `Po terminie (${evaluation.summaryText})`
            : getEffectiveUnbilledStatusLabel(item, todayIso),
          accent: evaluation.isOverdue,
        },
      ];
      if (item.invoiceNumberRef) {
        details.push({ label: 'Numer faktury', value: item.invoiceNumberRef });
      }
      if (item.notes && item.notes.trim()) {
        details.push({ label: 'Uwagi', value: item.notes.trim() });
      }

      setEmailModalMode('single');
      setSingleEmailContext({ unbilledService: item });
      setSingleEmailDraft({
        to: recipientEmail,
        subject: draftText.subject,
        message: draftText.body,
        moduleLabel: 'Niezafakturowane usługi',
        urgencyLabel,
        isUrgent: evaluation.isOverdue,
        headline: `ZK ${item.zkNumber} — ${item.clientName}`,
        details,
      });
      setEmailModalOpen(true);
    },
    [defaultEmail, defaultEmployeeName, members]
  );

  const handleConvertOfferToHikvisionOrder = async (offer: SalesOffer) => {
    const zdLabel = `ZD z oferty ${offer.refNumber}`.slice(0, 80);
    const noteLabel = `${offer.clientName}${offer.siteName ? ` · ${offer.siteName}` : ''}`.slice(0, 200);
    await createHikvisionOrder({
      zdNumber: zdLabel,
      offerCode: '',
      note: noteLabel,
      companyId: offer.companyId,
    });
    showToast(
      `Przekazano ofertę ${offer.refNumber} jako nowe zamówienie w module Zamówienia Hikvision.`
    );
    navigateTo('hikvision-active');
  };

  const handleConfirmSingleEmail = async (finalDraft: EmailDraftItem) => {
    setSendingEmailModal(true);
    try {
      const html = buildAdminReminderEmailHtml({
        moduleLabel: finalDraft.moduleLabel,
        urgencyLabel: finalDraft.urgencyLabel,
        isUrgent: finalDraft.isUrgent,
        headline: finalDraft.headline,
        message: finalDraft.message,
        details: finalDraft.details,
        actionLink: finalDraft.actionLink,
      });

      const res = await sendEmailViaGmail({
        to: finalDraft.to,
        cc: finalDraft.cc,
        subject: finalDraft.subject,
        html,
      });

      if (singleEmailContext?.fleetVehicle && singleEmailContext.fleetReminderType) {
        await logReminderDispatch({
          vehicle: singleEmailContext.fleetVehicle,
          reminderType: singleEmailContext.fleetReminderType,
          channel: 'email',
          recipient: finalDraft.to,
          subject: finalDraft.subject,
          message: finalDraft.message,
          dueDate: singleEmailContext.dueDate || '',
          deliveryStatus: 'sent',
        });
      }

      if (
        singleEmailContext?.unbilledService &&
        effectivePermissions.modules.unbilledServices.edit
      ) {
        try {
          await recordUnbilledCompletionRequestSent(
            singleEmailContext.unbilledService,
            finalDraft.to
          );
        } catch {
          // Non-blocking: Gmail dispatch already succeeded
        }
      }

      setEmailModalOpen(false);
      showToast(`Wysłano wiadomość z konta ${res.senderEmail} do ${finalDraft.to}.`);
    } finally {
      setSendingEmailModal(false);
    }
  };

  const handleSendPush = async (vehicle: Vehicle, type: ReminderType) => {
    const key = `push-${vehicle.id}-${type}`;
    setBusyAction(key);
    try {
      const result = await dispatchVehiclePushReminder(vehicle, type);
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setPushPermission(Notification.permission);
      }
      await logReminderDispatch({
        vehicle,
        reminderType: type,
        channel: 'push',
        recipient: `${vehicle.driverName || 'Przeglądarka'} (Push)`,
        subject: result.subject,
        message: result.message,
        dueDate: result.dueDate,
        deliveryStatus: result.deliveryStatus,
      });
      showToast(result.note);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Błąd powiadomienia Push.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendBatchUrgent = async () => {
    const urgentItems = collectFleetDeadlines(vehicles).filter((d) => d.urgency !== 'ok');
    if (urgentItems.length === 0) return;

    const emailItems: PendingFleetBatchItem[] = urgentItems
      .filter((item) => item.vehicle.emailReminderEnabled)
      .map((item) => {
        const built = buildFleetEmailDraft(item.vehicle, item.type);
        return {
          vehicle: item.vehicle,
          reminderType: item.type,
          draft: built.draft,
          dueDate: built.dueDate,
        };
      })
      .filter((item) => item.draft.to && item.draft.to.includes('@'));

    if (emailItems.length > 0) {
      setPendingBatchItems(emailItems);
      setEmailModalMode('batch');
      setSingleEmailDraft(null);
      setSingleEmailContext(null);
      setEmailModalOpen(true);
      return;
    }

    // Only Push notifications enabled for urgent items
    setSendingBatch(true);
    let pushCount = 0;
    try {
      for (const item of urgentItems) {
        if (item.vehicle.pushReminderEnabled) {
          const pushRes = await dispatchVehiclePushReminder(item.vehicle, item.type);
          await logReminderDispatch({
            vehicle: item.vehicle,
            reminderType: item.type,
            channel: 'push',
            recipient: `${item.vehicle.driverName || 'Przeglądarka'} (Push)`,
            subject: pushRes.subject,
            message: pushRes.message,
            dueDate: pushRes.dueDate,
            deliveryStatus: pushRes.deliveryStatus,
          });
          pushCount += 1;
        }
      }
      showToast(`Wysłano ${pushCount} powiadomień Push.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Błąd zbiorczej wysyłki.', 'error');
    } finally {
      setSendingBatch(false);
    }
  };

  const handleConfirmBatchEmails = async () => {
    setSendingEmailModal(true);
    setSendingBatch(true);
    let emailCount = 0;
    let pushCount = 0;
    try {
      for (const item of pendingBatchItems) {
        const html = buildAdminReminderEmailHtml({
          moduleLabel: item.draft.moduleLabel,
          urgencyLabel: item.draft.urgencyLabel,
          isUrgent: item.draft.isUrgent,
          headline: item.draft.headline,
          message: item.draft.message,
          details: item.draft.details,
          actionLink: item.draft.actionLink,
        });
        await sendEmailViaGmail({
          to: item.draft.to,
          cc: item.draft.cc,
          subject: item.draft.subject,
          html,
        });
        await logReminderDispatch({
          vehicle: item.vehicle,
          reminderType: item.reminderType,
          channel: 'email',
          recipient: item.draft.to,
          subject: item.draft.subject,
          message: item.draft.message,
          dueDate: item.dueDate,
          deliveryStatus: 'sent',
        });
        emailCount += 1;

        if (item.vehicle.pushReminderEnabled) {
          const pushRes = await dispatchVehiclePushReminder(item.vehicle, item.reminderType);
          await logReminderDispatch({
            vehicle: item.vehicle,
            reminderType: item.reminderType,
            channel: 'push',
            recipient: `${item.vehicle.driverName || 'Przeglądarka'} (Push)`,
            subject: pushRes.subject,
            message: pushRes.message,
            dueDate: pushRes.dueDate,
            deliveryStatus: pushRes.deliveryStatus,
          });
          pushCount += 1;
        }
      }

      setEmailModalOpen(false);
      setPendingBatchItems([]);
      showToast(
        `Wysłano zbiorczo przez Gmail: ${emailCount} e-maili${pushCount > 0 ? ` oraz ${pushCount} powiadomień Push` : ''}.`
      );
    } finally {
      setSendingEmailModal(false);
      setSendingBatch(false);
    }
  };

  const handleToggleVehicleChannel = async (
    vehicle: Vehicle,
    channel: 'email' | 'push',
    enabled: boolean
  ) => {
    await updateVehicleReminderSettings(vehicle.id, {
      driverEmail: vehicle.driverEmail,
      emailReminderEnabled: channel === 'email' ? enabled : vehicle.emailReminderEnabled,
      pushReminderEnabled: channel === 'push' ? enabled : vehicle.pushReminderEnabled,
      reminderDaysBefore: vehicle.reminderDaysBefore,
      oilReminderKmBefore: vehicle.oilReminderKmBefore,
      additionalNotifyEmail: vehicle.additionalNotifyEmail,
    });
    showToast(
      `Zaktualizowano alerty ${channel === 'email' ? 'e-mail' : 'Push'} dla ${vehicle.plateNumber}.`
    );
  };

  const handleBulkUpdateFleetReminders = async (patch: BulkFleetReminderPatch) => {
    const updatedCount = await bulkUpdateVehicleReminders(patch);
    if (updatedCount === 0) {
      showToast('Brak aktywnych pojazdów do zaktualizowania.');
      return;
    }
    showToast(`Zaktualizowano reguły powiadomień dla ${updatedCount} aktywnych pojazdów.`);
  };

  const isTabPermitted = useCallback(
    (tab: NavTab): boolean => {
      const group = getGroupForNavTab(tab);
      if (group === 'fleet') return effectivePermissions.canAccessFleet;
      if (group === 'hikvision') return effectivePermissions.canAccessHikvision;
      if (group === 'sales') return effectivePermissions.canAccessSales;
      if (group === 'invoices') return effectivePermissions.canAccessInvoices;
      if (group === 'inspections') return effectivePermissions.canAccessInspections;
      if (group === 'support') return effectivePermissions.canAccessSupport;
      if (group === 'packages') return effectivePermissions.canAccessPackages;
      if (tab === 'companies') return effectivePermissions.canAccessCompanies;
      if (tab === 'service-contracts') return effectivePermissions.canAccessContracts;
      if (tab === 'unbilled-services') return effectivePermissions.canAccessUnbilledServices;
      return true;
    },
    [effectivePermissions]
  );

  const navigateTo = useCallback(
    (tab: NavTab) => {
      const targetTab: NavTab = isTabPermitted(tab) ? tab : 'home';
      setActiveTab(targetTab);
      if (typeof window !== 'undefined') {
        const nextHash = `#/${targetTab}`;
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, '', nextHash);
        }
      }
      setMobileMenuOpen(false);
    },
    [isTabPermitted]
  );

  const handleOpenCompany360 = useCallback(
    (companyId: string) => {
      setSelectedCompany360Id(companyId);
      navigateTo('companies');
    },
    [navigateTo]
  );

  // Sync URL hash navigation (browser back/forward & shareable links)
  useEffect(() => {
    const onHashChange = () => {
      const parsed = readNavTabFromHash();
      const targetTab = isTabPermitted(parsed) ? parsed : 'home';
      setActiveTab(targetTab);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [isTabPermitted]);

  // Enforce role guard if activeTab becomes disallowed after role update
  useEffect(() => {
    if (canAccessWorkspace && !isTabPermitted(activeTab)) {
      navigateTo('home');
    }
  }, [canAccessWorkspace, activeTab, isTabPermitted, navigateTo]);

  // Keep URL hash aligned when activeTab changes via inner sub-filters
  useEffect(() => {
    if (!canAccessWorkspace || typeof window === 'undefined') return;
    const expectedHash = `#/${activeTab}`;
    if (window.location.hash !== expectedHash) {
      window.history.replaceState(null, '', expectedHash);
    }
  }, [canAccessWorkspace, activeTab]);

  if (!authReady || accessStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--color-add-canvas)] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[var(--color-add-text-muted)]">
          <AddBrandLogo variant="standalone" sizeClassName="h-6" />
          <span>Ładowanie ADD Panel...</span>
        </div>
      </div>
    );
  }

  if (!user || accessStatus === 'signed_out') {
    return (
      <LoginScreen
        onSignInGoogle={signInWithGoogle}
        onSignInEmail={signInWithEmail}
        onResetPassword={sendPasswordReset}
        onClearError={clearAuthError}
        error={authError}
      />
    );
  }

  if (accessStatus === 'unverified_email' || accessStatus === 'unauthorized') {
    return (
      <AccessGateScreen
        mode={accessStatus}
        userEmail={user.email || ''}
        onRefresh={refreshAuthUser}
        onResendVerification={resendVerificationEmail}
        onLogout={logout}
      />
    );
  }

  const breadcrumbInfo: { parentLabel?: string; parentTab?: NavTab; title: string } = (() => {
    switch (activeTab) {
      case 'home':
        return { title: 'Pulpit' };
      case 'companies':
        return { title: 'Firmy i Obiekty (B2B)' };
      case 'service-contracts':
        return { title: 'Umowy i Gwarancje' };
      case 'unbilled-services':
        return { title: 'Niezafakturowane usługi' };
      case 'settings':
        return { title: 'Ustawienia' };
      case 'my-work':
        return { title: 'Moja praca' };
      case 'tasks-list':
        return { title: 'Zadania i Menedżer' };
      case 'help-center':
        return { title: 'Pomoc i informacje' };
      case 'fleet-dashboard':
        return { parentLabel: 'Flota', parentTab: 'fleet-dashboard', title: 'Przegląd' };
      case 'fleet-vehicles':
        return { parentLabel: 'Flota', parentTab: 'fleet-dashboard', title: 'Pojazdy' };
      case 'fleet-timeline':
        return { parentLabel: 'Flota', parentTab: 'fleet-dashboard', title: 'Terminarz' };
      case 'fleet-notifications':
        return { parentLabel: 'Flota', parentTab: 'fleet-dashboard', title: 'Powiadomienia' };
      case 'sales-catalog':
        return { parentLabel: 'Oferty handlowe', parentTab: 'sales-all', title: 'Katalog urządzeń' };
      case 'sales-all':
      case 'sales-drafts':
      case 'sales-sent':
      case 'sales-accepted':
        return { parentLabel: 'Oferty handlowe', parentTab: 'sales-all', title: 'Lista ofert' };
      case 'hikvision-active':
        return { parentLabel: 'Zamówienia Hikvision', parentTab: 'hikvision-active', title: 'Aktywne' };
      case 'hikvision-watch':
        return { parentLabel: 'Zamówienia Hikvision', parentTab: 'hikvision-active', title: 'Do pilnowania' };
      case 'hikvision-completed':
        return { parentLabel: 'Zamówienia Hikvision', parentTab: 'hikvision-active', title: 'Zakończone' };
      case 'invoices-all':
        return { parentLabel: 'Dokumenty okresowe', parentTab: 'invoices-all', title: 'Wszystkie' };
      case 'invoices-urgent':
        return { parentLabel: 'Dokumenty okresowe', parentTab: 'invoices-all', title: 'Pilne' };
      case 'invoices-service':
        return { parentLabel: 'Dokumenty okresowe', parentTab: 'invoices-all', title: 'Serwisowe' };
      case 'invoices-periodic':
        return { parentLabel: 'Dokumenty okresowe', parentTab: 'invoices-all', title: 'Okresowe' };
      case 'inspections-all':
        return { parentLabel: 'Przeglądy serwisowe', parentTab: 'inspections-all', title: 'Wszystkie' };
      case 'inspections-urgent':
        return { parentLabel: 'Przeglądy serwisowe', parentTab: 'inspections-all', title: 'Zaplanowane' };
      case 'inspections-completed':
        return { parentLabel: 'Przeglądy serwisowe', parentTab: 'inspections-all', title: 'Wykonane' };
      case 'inspections-paid':
        return { parentLabel: 'Przeglądy serwisowe', parentTab: 'inspections-all', title: 'Płatne' };
      case 'inspections-contract':
        return { parentLabel: 'Przeglądy serwisowe', parentTab: 'inspections-all', title: 'Umowne' };
      case 'support-calendar':
        return {
          parentLabel: 'Wsparcie techniczne',
          parentTab: 'support-list',
          title: 'Kalendarz spotkań',
        };
      case 'support-clients':
        return {
          parentLabel: 'Wsparcie techniczne',
          parentTab: 'support-list',
          title: 'Zestawienie klientów',
        };
      case 'support-list':
      case 'support-planned':
        return {
          parentLabel: 'Wsparcie techniczne',
          parentTab: 'support-list',
          title: 'Rejestr godzin',
        };
      case 'packages-all':
        return { parentLabel: 'Paczki zagraniczne', parentTab: 'packages-all', title: 'Wszystkie aktywne' };
      case 'packages-export':
        return { parentLabel: 'Paczki zagraniczne', parentTab: 'packages-all', title: 'Eksport' };
      case 'packages-import':
        return { parentLabel: 'Paczki zagraniczne', parentTab: 'packages-all', title: 'Import' };
      case 'packages-archived':
        return { parentLabel: 'Paczki zagraniczne', parentTab: 'packages-all', title: 'Archiwum' };
      default:
        return { title: 'Pulpit' };
    }
  })();

  const homeQuickCreateOptions = [
    ...(effectivePermissions.modules.companies.create
      ? [
          {
            id: 'company',
            label: 'Firma B2B',
            icon: Building2,
            onClick: () => {
              navigateTo('companies');
              setCompaniesCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.sales.create
      ? [
          {
            id: 'offer',
            label: 'Oferta handlowa',
            icon: Briefcase,
            onClick: () => {
              navigateTo('sales-all');
              setSalesOfferCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.hikvision.create
      ? [
          {
            id: 'hikvision',
            label: 'Zamówienie Hikvision',
            icon: Package,
            onClick: () => {
              navigateTo('hikvision-active');
              setHikvisionCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.contracts.create
      ? [
          {
            id: 'service-contract',
            label: 'Umowa serwisowa SLA',
            icon: ShieldCheck,
            onClick: () => {
              navigateTo('service-contracts');
              setContractsCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.inspections.create
      ? [
          {
            id: 'inspection',
            label: 'Przegląd serwisowy',
            icon: ClipboardCheck,
            onClick: () => {
              navigateTo('inspections-all');
              setInspectionCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.invoices.create
      ? [
          {
            id: 'invoice',
            label: 'Dokument okresowy',
            icon: FileText,
            onClick: () => {
              navigateTo('invoices-all');
              setInvoiceCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.unbilledServices.create
      ? [
          {
            id: 'unbilled-service',
            label: 'Niezafakturowana usługa (ZK)',
            icon: FileCheck2,
            onClick: () => {
              navigateTo('unbilled-services');
              setUnbilledCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.packages.create
      ? [
          {
            id: 'foreign-package',
            label: 'Paczka zagraniczna',
            icon: Scale,
            onClick: () => {
              navigateTo('packages-all');
              setPackagesCreateTrigger((c) => c + 1);
            },
          },
        ]
      : []),
    ...(effectivePermissions.modules.fleet.create
      ? [
          {
            id: 'vehicle',
            label: 'Pojazd',
            icon: Car,
            onClick: handleOpenAddModal,
          },
        ]
      : []),
  ];

  // Strictly ONE red primary CTA per screen — always in top-right topbar
  const topBarPrimaryAction: { label: string; onClick: () => void } | null =
    activeTab === 'home'
      ? homeQuickCreateOptions.length === 1
        ? {
            label: homeQuickCreateOptions[0].label,
            onClick: homeQuickCreateOptions[0].onClick,
          }
        : null
      : activeTab === 'settings'
        ? null
        : activeTab === 'companies' && effectivePermissions.modules.companies.create
          ? {
              label: 'Dodaj firmę B2B',
              onClick: () => setCompaniesCreateTrigger((c) => c + 1),
            }
          : activeTab === 'service-contracts' && effectivePermissions.modules.contracts.create
            ? {
                label: 'Dodaj umowę SLA',
                onClick: () => setContractsCreateTrigger((c) => c + 1),
              }
            : activeTab === 'unbilled-services' &&
                effectivePermissions.modules.unbilledServices.create
              ? {
                  label: 'Dodaj pozycję ZK',
                  onClick: () => setUnbilledCreateTrigger((c) => c + 1),
                }
              : activeGroupKey === 'fleet' && effectivePermissions.modules.fleet.create
                ? {
                    label: 'Dodaj pojazd',
                    onClick: handleOpenAddModal,
                  }
                : activeGroupKey === 'hikvision' && effectivePermissions.modules.hikvision.create
                  ? {
                      label: 'Dodaj ZD',
                      onClick: () => setHikvisionCreateTrigger((c) => c + 1),
                    }
                  : activeTab === 'sales-catalog' && effectivePermissions.modules.sales.view
                    ? effectivePermissions.canManageCatalog
                      ? {
                          label: 'Dodaj urządzenie',
                          onClick: () => setSalesCatalogCreateTrigger((c) => c + 1),
                        }
                      : null
                    : activeGroupKey === 'sales' && effectivePermissions.modules.sales.create
                      ? {
                          label: 'Nowa oferta',
                          onClick: () => setSalesOfferCreateTrigger((c) => c + 1),
                        }
                      : activeGroupKey === 'invoices' &&
                          effectivePermissions.modules.invoices.create
                        ? {
                            label: 'Dodaj fakturę',
                            onClick: () => setInvoiceCreateTrigger((c) => c + 1),
                          }
                        : activeGroupKey === 'inspections' &&
                            effectivePermissions.modules.inspections.create
                          ? {
                              label: 'Dodaj przegląd',
                              onClick: () => setInspectionCreateTrigger((c) => c + 1),
                            }
                          : activeGroupKey === 'support' &&
                              effectivePermissions.modules.support.create
                            ? {
                                label: 'Dodaj wpis',
                                onClick: () => setSupportFocusAddTrigger((c) => c + 1),
                              }
                            : activeGroupKey === 'packages' &&
                                effectivePermissions.modules.packages.create
                              ? {
                                  label: 'Dodaj paczkę',
                                  onClick: () => setPackagesCreateTrigger((c) => c + 1),
                                }
                              : null;

  const showHomeQuickCreateMenu = activeTab === 'home' && homeQuickCreateOptions.length > 1;
  const sidebarContactEmail = normalizeLegacyTestEmail(
    (profile?.defaultReminderEmail || user.email || '').trim()
  );

  // Sub-filter mappings for each module view
  const hikvisionFilterMap: Record<string, HikvisionTabFilter> = {
    'hikvision-active': 'active',
    'hikvision-watch': 'watch',
    'hikvision-completed': 'completed',
  };
  const salesSubViewMap: Record<string, SalesSubView> = {
    'sales-all': 'all',
    'sales-drafts': 'draft',
    'sales-sent': 'sent',
    'sales-accepted': 'accepted',
    'sales-catalog': 'catalog',
  };
  const invoiceFilterMap: Record<string, InvoiceCategoryFilter> = {
    'invoices-all': 'all',
    'invoices-urgent': 'urgent',
    'invoices-service': 'service',
    'invoices-periodic': 'periodic',
  };
  const inspectionFilterMap: Record<string, InspectionBillingFilter> = {
    'inspections-all': 'all',
    'inspections-urgent': 'urgent',
    'inspections-completed': 'completed',
    'inspections-paid': 'paid',
    'inspections-contract': 'contract_free',
  };
  const supportSubViewMap: Record<string, SupportSubView> = {
    'support-list': 'list',
    'support-calendar': 'calendar',
    'support-planned': 'planned',
    'support-clients': 'clients',
  };
  const packageFilterMap: Record<string, PackageTabFilter> = {
    'packages-all': 'all',
    'packages-export': 'export',
    'packages-import': 'import',
    'packages-archived': 'archived',
  };

  const renderSidebar = (collapsed: boolean) => (
    <div className="flex flex-col h-full bg-[var(--color-add-sidebar)] text-white select-none">
      {/* Seamless Integrated Brand Header on ADD Dark Graphite rail */}
      <div
        className={`h-16 border-b border-white/[0.08] flex items-center shrink-0 ${
          collapsed ? 'justify-center px-1' : 'justify-between gap-3 px-4'
        }`}
      >
        {collapsed ? (
          <button
            type="button"
            onClick={() => navigateTo('home')}
            aria-label="ADD Panel — Pulpit"
            title="ADD Panel — Pulpit"
            className="flex items-center justify-center cursor-pointer p-0 rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <div className="w-[56px] h-[36px] bg-white rounded-[6px] flex items-center justify-center shadow-xs p-1 hover:brightness-95 transition-all">
              <img
                src={ADD_LOGO_SRC}
                alt="Logo ADD"
                draggable={false}
                className="w-full h-full object-contain select-none"
              />
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigateTo('home')}
            aria-label="ADD Panel — Pulpit"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer text-left group py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-md"
          >
            <div className="w-[56px] h-[36px] bg-white rounded-[6px] flex items-center justify-center shadow-xs p-1 shrink-0 group-hover:brightness-95 transition-all">
              <img
                src={ADD_LOGO_SRC}
                alt="Logo ADD"
                draggable={false}
                className="w-full h-full object-contain select-none"
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-display text-[15px] font-semibold text-white leading-none group-hover:text-white/90">
                ADD Panel
              </span>
              <span className="text-[12px] font-normal text-[#9CA3AF] leading-none mt-1 truncate">
                B2B & Operacje
              </span>
            </div>
          </button>
        )}

        {!collapsed && (
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className="hidden lg:inline-flex items-center justify-center w-7 h-7 text-white/50 hover:text-white hover:bg-white/[0.10] rounded-md transition-colors cursor-pointer shrink-0"
            title="Zwiń pasek boczny"
            aria-label="Zwiń pasek boczny"
            aria-expanded={true}
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-white/70 hover:text-white cursor-pointer shrink-0"
          aria-label="Zamknij menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {collapsed && (
        <div className="hidden lg:flex justify-center px-2 py-2 border-b border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className="inline-flex items-center justify-center w-8 h-8 text-white/60 hover:text-white hover:bg-white/[0.10] rounded-md transition-colors cursor-pointer"
            title="Rozwiń pasek boczny"
            aria-label="Rozwiń pasek boczny"
            aria-expanded={false}
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Flat Navigation inside ADD Graphite rail */}
      <nav
        className={`flex-1 overflow-y-auto ${collapsed ? 'px-2 py-2.5 space-y-2' : 'px-3 py-3 space-y-3.5'}`}
        aria-label="Nawigacja główna"
      >
        {sidebarSections.map((section, sectionIdx) => (
          <div key={section.key}>
            {collapsed ? (
              sectionIdx > 0 && <div className="my-2 border-t border-white/[0.08]" />
            ) : (
              <div className="px-2.5 pb-1.5">
                <span className="text-[12px] font-medium text-[#8C93A0]">
                  {section.title}
                </span>
              </div>
            )}

            <div className="space-y-1">
              {section.items.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    aria-current={item.isActive ? 'page' : undefined}
                    title={
                      collapsed
                        ? `${item.label}${item.badgeText !== undefined ? ` (${item.badgeText})` : ''}`
                        : undefined
                    }
                    aria-label={item.label}
                    className={`relative w-full flex items-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                      collapsed
                        ? 'justify-center h-10 px-0'
                        : 'justify-between gap-2 pl-3 pr-2.5 h-9 min-h-[36px] text-[14px] font-medium text-left'
                    } ${
                      item.isActive
                        ? 'bg-white/[0.12] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r before:bg-[var(--color-add-red)] shadow-sm'
                        : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ItemIcon
                        className={`w-4 h-4 shrink-0 ${
                          item.isActive ? 'text-white' : 'text-white/60'
                        }`}
                        aria-hidden="true"
                      />
                      {!collapsed && (
                        <span className="leading-snug">
                          {item.label}
                        </span>
                      )}
                    </span>

                    {!collapsed && item.badgeText !== undefined && (
                      <span
                        className={`inline-flex items-center justify-center min-w-[20px] px-2 py-0.5 rounded-full tabular-nums text-[12px] font-medium leading-none shrink-0 ${
                          item.badgeUrgent
                            ? 'bg-[var(--color-add-red)] text-white'
                            : item.isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-white/10 text-white/80'
                        }`}
                      >
                        {item.badgeText}
                      </span>
                    )}

                    {collapsed && item.badgeUrgent && (
                      <span
                        className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--color-add-red)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Dedicated Section at bottom of sidebar: Pomoc i informacje */}
      <div
        className={`border-t border-white/10 shrink-0 ${
          collapsed ? 'p-2 flex justify-center' : 'px-3 py-2'
        }`}
      >
        <button
          type="button"
          onClick={() => navigateTo('help-center')}
          aria-current={activeTab === 'help-center' ? 'page' : undefined}
          title={collapsed ? 'Pomoc i informacje' : undefined}
          aria-label="Pomoc i informacje"
          className={`w-full flex items-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
            collapsed
              ? 'justify-center w-10 h-10'
              : 'justify-between gap-2.5 px-3 h-9 text-[14px] font-medium text-left'
          } ${
            activeTab === 'help-center'
              ? 'bg-[var(--color-add-red)] text-white shadow-sm font-semibold'
              : 'text-white/85 hover:bg-white/[0.08] hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <HelpCircle
              className={`w-4 h-4 shrink-0 ${
                activeTab === 'help-center' ? 'text-white' : 'text-[#E22322]'
              }`}
            />
            {!collapsed && <span>Pomoc i informacje</span>}
          </span>
          {!collapsed && (
            <span className="text-[10px] font-mono bg-white/15 px-1.5 py-0.5 rounded text-white/90">
              v2.4
            </span>
          )}
        </button>
      </div>

      {/* Account Footer inside ADD Graphite rail */}
      <div
        className={`border-t border-white/10 shrink-0 ${
          collapsed ? 'p-2 flex flex-col items-center gap-2' : 'p-3.5 space-y-3'
        }`}
      >
        {collapsed ? (
          <>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              title={`${defaultEmployeeName} (${effectiveRoleLabel}) — Ustawienia`}
              aria-label="Ustawienia konta"
              className="w-9 h-9 rounded-md bg-white/10 border border-white/15 hover:border-white/35 hover:bg-white/15 flex items-center justify-center text-[13px] font-medium text-white cursor-pointer transition-colors"
            >
              {(defaultEmployeeName || 'A').slice(0, 1).toUpperCase()}
            </button>
            <div className="w-6 border-t border-white/10" aria-hidden="true" />
            <button
              type="button"
              onClick={logout}
              title="Wyloguj się"
              aria-label="Wyloguj się"
              className="w-9 h-9 rounded-md border border-white/20 hover:border-[var(--color-add-red)] hover:bg-[var(--color-add-red)] flex items-center justify-center text-white/80 hover:text-white cursor-pointer transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </>
        ) : (
          <>
            {/* Zone 1: User Profile & Team Context Switcher */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => navigateTo('settings')}
                className="w-full text-left flex items-center gap-2.5 rounded-md px-2 py-1.5 -mx-2 hover:bg-white/[0.08] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                title={
                  sidebarContactEmail
                    ? `${defaultEmployeeName} (${sidebarContactEmail}) — Ustawienia konta`
                    : 'Ustawienia konta'
                }
              >
                <span className="w-8 h-8 rounded-md bg-white/12 border border-white/20 flex items-center justify-center text-[13px] font-medium text-white shrink-0">
                  {(defaultEmployeeName || 'A').slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-white leading-snug">
                    {defaultEmployeeName}
                  </p>
                  <p className="text-[12px] font-normal text-[#D1D5DB] leading-snug">
                    {effectiveRoleLabel}
                  </p>
                </div>
              </button>

              {canUsePreview && (
                <div className="bg-[var(--color-add-graphite-hover)] border border-white/12 rounded-md p-2 space-y-1">
                  <label
                    htmlFor="admin-team-view-switcher"
                    className="block text-[12px] font-medium text-[#D1D5DB]"
                  >
                    Podgląd widoku zespołu
                  </label>
                  <select
                    id="admin-team-view-switcher"
                    value={previewTarget || ''}
                    onChange={(e) => {
                      const next = e.target.value || null;
                      setPreviewTarget(next);
                      setActiveTab('home');
                      if (typeof window !== 'undefined') {
                        window.history.replaceState(null, '', '#/home');
                      }
                    }}
                    className="w-full h-8 px-2 text-xs font-medium bg-[var(--color-add-graphite)] border border-white/20 rounded-md text-white focus:outline-none focus:border-white/50"
                  >
                    <option value="">Twój własny profil (domyślny)</option>
                    <optgroup label="Role systemowe i własne">
                      {rolesRegistry.roles.filter((r) => !r.archived).length > 0
                        ? rolesRegistry.roles
                            .filter((r) => !r.archived)
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))
                        : SELECTABLE_ROLES.map((item) => (
                            <option key={item.role} value={item.role}>
                              {item.label}
                            </option>
                          ))}
                    </optgroup>
                    {members.filter((m) => m.status === 'active').length > 0 && (
                      <optgroup label="Konkretni pracownicy">
                        {members
                          .filter((m) => m.status === 'active')
                          .map((m) => {
                            const tag = formatRolesSummaryTag(
                              m.roles && m.roles.length > 0 ? m.roles : [m.role],
                              resolvedRoleMatrix?.roleNames
                            );
                            const gCount = m.grants?.length || 0;
                            const dCount = m.denies?.length || 0;
                            const exc =
                              gCount || dCount
                                ? ` (${gCount ? `+${gCount}` : ''}${gCount && dCount ? '/' : ''}${dCount ? `-${dCount}` : ''})`
                                : '';
                            return (
                              <option key={m.id} value={`member:${m.id}`}>
                                {m.displayName} — {tag}
                                {exc}
                              </option>
                            );
                          })}
                      </optgroup>
                    )}
                  </select>
                </div>
              )}
            </div>

            {/* Zone 2: Clearly separated Logout action */}
            <div className="pt-2.5 border-t border-white/10">
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-[13px] font-medium text-white/90 hover:text-white border border-white/20 hover:border-white/35 hover:bg-white/[0.08] rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Wyloguj się
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--color-add-canvas)] flex print:block print:bg-white">
      {/* Desktop Fixed Flat Sidebar — collapsible between 248px and 64px (w-16) */}
      <aside
        aria-label="Pasek boczny ADD Panel"
        className={`no-print hidden lg:block shrink-0 border-r border-[#262626] fixed inset-y-0 left-0 z-20 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-[248px]'
        }`}
      >
        {renderSidebar(sidebarCollapsed)}
      </aside>

      {/* Mobile Slide-Over Sidebar (<1024px) */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden flex">
          <div
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu nawigacji ADD Panel"
            tabIndex={-1}
            className="w-[248px] max-w-[85vw] h-full border-r border-[#262626] relative z-10 shadow-[var(--shadow-overlay)] outline-none"
          >
            {renderSidebar(false)}
          </div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Viewport */}
      <div
        className={`flex-1 print:pl-0 min-w-0 flex flex-col min-h-screen transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[248px]'
        }`}
      >
        {/* Compact Top Bar: Breadcrumb left, Ctrl+K Search + single contextual CTA right */}
        <header className="no-print sticky top-0 z-10 h-16 bg-white border-b border-[var(--color-add-border)] px-4 sm:px-6 xl:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] rounded-md transition-colors cursor-pointer"
              aria-label="Otwórz nawigację"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[14px] whitespace-nowrap truncate">
              {activeTab === 'home' ? (
                <>
                  <span className="font-display font-medium text-[var(--color-add-graphite)]">
                    Pulpit
                  </span>
                  <span className="text-[#9CA3AF] hidden sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[12px] font-normal text-[var(--color-add-text-secondary)] hidden sm:inline">
                    {effectiveRoleLabel}
                  </span>
                </>
              ) : (
                <>
                  {breadcrumbInfo.parentLabel && breadcrumbInfo.parentTab && (
                    <>
                      <button
                        type="button"
                        onClick={() => navigateTo(breadcrumbInfo.parentTab!)}
                        className="text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] font-medium transition-colors cursor-pointer hidden sm:inline"
                      >
                        {breadcrumbInfo.parentLabel}
                      </button>
                      <span className="text-[#9CA3AF] hidden sm:inline" aria-hidden="true">
                        /
                      </span>
                    </>
                  )}
                  <span className="font-display font-medium text-[var(--color-add-graphite)] truncate">
                    {breadcrumbInfo.title}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo('help-center')}
              title="Pomoc i informacje"
              aria-label="Pomoc i informacje"
              className={`inline-flex items-center justify-center w-9 h-9 rounded-md transition-colors shrink-0 cursor-pointer ${
                activeTab === 'help-center'
                  ? 'bg-[var(--color-add-red)] text-white shadow-sm'
                  : 'add-btn-secondary text-[var(--color-add-graphite)]'
              }`}
            >
              <HelpCircle
                className={`w-4 h-4 ${
                  activeTab === 'help-center' ? 'text-white' : 'text-[#E22322]'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setGlobalSearchOpen(true)}
              title="Szybkie wyszukiwanie w ADD Panel (Ctrl+K)"
              className="inline-flex items-center gap-2 h-9 px-3 text-[13px] font-medium add-btn-secondary rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[var(--color-add-text-secondary)]" />
              <span className="hidden md:inline text-[var(--color-add-text-secondary)]">
                Szukaj...
              </span>
              <kbd className="hidden lg:inline-block px-1.5 py-0.5 text-[11px] font-mono text-[var(--color-add-text-secondary)] bg-[var(--color-add-canvas)] border border-[var(--color-add-border)] rounded">
                Ctrl K
              </kbd>
            </button>

            {showHomeQuickCreateMenu ? (
              <div ref={quickCreateRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setQuickCreateOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={quickCreateOpen}
                  className="inline-flex items-center gap-2 h-9 px-3.5 text-[13px] font-medium add-btn-primary rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Dodaj</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {quickCreateOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 bg-white border border-[var(--color-add-border)] rounded-lg shadow-lg py-1.5 z-30"
                  >
                    {homeQuickCreateOptions.map((opt) => {
                      const OptIcon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setQuickCreateOpen(false);
                            opt.onClick();
                          }}
                          className="w-full px-3.5 py-2.5 text-left text-[13px] font-medium text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)] hover:text-[var(--color-add-red)] flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                          <OptIcon className="w-4 h-4 text-[var(--color-add-text-secondary)] shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              topBarPrimaryAction && (
                <button
                  type="button"
                  onClick={topBarPrimaryAction.onClick}
                  className="inline-flex items-center gap-2 h-9 px-3.5 text-xs font-semibold add-btn-primary rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{topBarPrimaryAction.label}</span>
                </button>
              )
            )}
          </div>
        </header>

        {/* Global 10-Minute Pre-Call Alert Banner (Support Punkt 2) */}
        {activeCallAlerts.length > 0 && (
          <div className="no-print px-4 sm:px-8 pt-4 space-y-2">
            {activeCallAlerts.map(({ log, minutesRemaining, isTest }) => {
              const hasLink = isSafeHttpUrl(log.meetingUrl);
              const timingText = isTest
                ? 'Test przypomnienia (10 min przed startem)'
                : minutesRemaining <= 0
                  ? `Trwa lub właśnie się zaczyna (${log.startTime})`
                  : `Za ${minutesRemaining} min (${log.startTime})`;
              return (
                <div
                  key={`${log.id}-${isTest ? 'test' : 'live'}`}
                  role="alert"
                  className="bg-[var(--color-add-graphite)] text-white border border-[var(--color-add-red)] rounded-md px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex items-start gap-3">
                    <BellRing className="w-4 h-4 text-[var(--color-add-red)] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">
                        Call support: <span className="text-white">{log.clientName}</span> ·{' '}
                        <span className="font-mono text-red-300">{timingText}</span>
                      </p>
                      <p className="text-xs text-gray-300 truncate mt-0.5">{log.description}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {hasLink && (
                      <a
                        href={log.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold add-btn-primary rounded-md transition-colors whitespace-nowrap"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Dołącz do calla
                      </a>
                    )}
                    {!isTest && effectivePermissions.modules.support.edit && !isPreviewing && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateSupportLogStatus(log.id, 'completed');
                          handleDismissCallAlert(log.id, false);
                          showToast(`Oznaczono call z ${log.clientName} jako wykonany.`);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-white/10 hover:bg-white/20 rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Wykonane
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDismissCallAlert(log.id, isTest)}
                      className="p-1 text-white/70 hover:text-white cursor-pointer"
                      aria-label="Zamknij alert calla"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Subtle Action Feedback Toast */}
        {toast && (
          <div className="no-print px-4 sm:px-8 pt-4">
            <div
              role="status"
              className={`px-4 py-2.5 rounded-md border text-[13px] font-medium flex items-center justify-between gap-3 shadow-[var(--shadow-subtle)] ${
                toast.tone === 'error'
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  : 'bg-white border-[var(--color-add-border)] text-[var(--color-add-graphite)]'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] cursor-pointer"
                aria-label="Zamknij komunikat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Admin Preview Banner */}
        {isPreviewing && (
          <div className="no-print px-4 sm:px-8 pt-4">
            <div className="bg-[var(--color-add-graphite)] text-white rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>
                Podgląd uprawnień:{' '}
                <strong className="text-white">{effectiveRoleLabel}</strong> — widzisz
                dokładnie te moduły, dane i operacje, które wynikają z przypisanych ról oraz wyjątków.
              </span>
              <button
                type="button"
                onClick={() => {
                  setPreviewTarget(null);
                  setActiveTab('home');
                  if (typeof window !== 'undefined') {
                    window.history.replaceState(null, '', '#/home');
                  }
                }}
                className="px-2.5 py-1 text-xs font-semibold text-[var(--color-add-graphite)] bg-white hover:bg-[var(--color-add-canvas)] rounded cursor-pointer whitespace-nowrap"
              >
                Wyjdź z podglądu
              </button>
            </div>
          </div>
        )}

        {/* Active View Content — full width with generous breathing room for 1440px and 1920px */}
        <main className="flex-1 p-5 sm:p-7 xl:p-8 2xl:px-10 print:p-0 max-w-[1720px] w-full mx-auto">
          {activeTab === 'home' && (
            <AdminHomeView
              rolePermissions={effectivePermissions}
              effectivePermissions={effectivePermissions}
              teamRoleLabel={effectiveRoleLabel}
              resolvedDisplayName={defaultEmployeeName}
              vehicles={vehicles}
              hikvisionOrders={hikvisionOrders}
              recurringInvoices={recurringInvoices}
              serviceInspections={serviceInspections}
              supportLogs={supportLogs}
              salesOffers={salesOffers}
              companies={companies}
              foreignPackages={foreignPackages}
              serviceContracts={serviceContracts}
              warranties={warranties}
              unbilledServices={unbilledServices}
              loading={
                loadingVehicles ||
                loadingHikvision ||
                loadingInvoices ||
                loadingInspections ||
                loadingSupport ||
                loadingSalesOffers ||
                loadingCompanies ||
                loadingPackages ||
                loadingContracts ||
                loadingWarranties ||
                loadingUnbilledServices
              }
              profile={profile}
              userEmail={user.email || ''}
              serverConfig={serverConfig}
              gmailConnected={gmailConnected}
              gmailSenderEmail={gmailSenderEmail}
              pushPermission={pushPermission}
              onNavigate={(tab) => navigateTo(tab)}
              onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
              onOpenCompany360={handleOpenCompany360}
              onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
              onQuickCreate={
                showHomeQuickCreateMenu
                  ? () => setQuickCreateOpen(true)
                  : topBarPrimaryAction?.onClick
              }
            />
          )}

          {activeGroupKey === 'fleet' && effectivePermissions.canAccessFleet && (
            <div className="space-y-6">
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-[22px] sm:text-[26px] font-semibold text-[var(--color-add-graphite)] leading-tight">
                    Flota
                  </h1>
                  <p className="text-[12px] sm:text-[14px] font-normal text-[var(--color-add-text-secondary)] mt-1">
                    Pojazdy służbowe, serwis olejowy, badania techniczne i polisy OC/AC.
                  </p>
                </div>

                <div
                  className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-add-border)]"
                  role="tablist"
                  aria-label="Zakładki modułu Flota"
                >
                  {(
                    [
                      { id: 'fleet-dashboard' as NavTab, label: 'Przegląd', icon: LayoutDashboard },
                      {
                        id: 'fleet-vehicles' as NavTab,
                        label: 'Pojazdy',
                        icon: Car,
                        count: vehicles.length > 0 ? vehicles.length : undefined,
                      },
                      {
                        id: 'fleet-timeline' as NavTab,
                        label: 'Terminarz',
                        icon: CalendarClock,
                        count: urgentDeadlinesCount > 0 ? urgentDeadlinesCount : undefined,
                        urgent: urgentDeadlinesCount > 0,
                      },
                      { id: 'fleet-notifications' as NavTab, label: 'Powiadomienia', icon: BellRing },
                    ] as Array<{
                      id: NavTab;
                      label: string;
                      icon: typeof Car;
                      count?: number;
                      urgent?: boolean;
                    }>
                  ).map((tab) => {
                    const TabIcon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => navigateTo(tab.id)}
                        className={`px-3.5 py-2.5 -mb-px text-[14px] font-medium inline-flex items-center gap-2 rounded-t-md border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-add-graphite)]/30 ${
                          active
                            ? 'bg-white border-[var(--color-add-red)] text-[var(--color-add-graphite)]'
                            : 'border-transparent text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)] hover:bg-[var(--color-add-canvas)]'
                        }`}
                      >
                        <TabIcon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[var(--color-add-red)]' : 'text-[var(--color-add-text-secondary)]'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{tab.label}</span>
                        {tab.count !== undefined && (
                          <span
                            className={`inline-flex items-center justify-center min-w-[20px] px-1.5 py-0.5 rounded tabular-nums text-[12px] font-medium leading-none ${
                              tab.urgent
                                ? 'bg-[#FEF2F2] text-[var(--color-add-danger)] border border-[#FECACA]'
                                : active
                                  ? 'bg-[var(--color-add-canvas)] text-[var(--color-add-graphite)] border border-[var(--color-add-border-input)]'
                                  : 'bg-[var(--color-add-canvas)] text-[var(--color-add-text-muted)] border border-[var(--color-add-border)]'
                            }`}
                          >
                            {formatNumberPl(tab.count)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeTab === 'fleet-dashboard' && (
                <DashboardView
                  vehicles={vehicles}
                  loading={loadingVehicles}
                  canCreateFleet={effectivePermissions.modules.fleet.create}
                  canViewFleetCosts={effectivePermissions.canViewFleetCosts}
                  onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
                  onAddVehicle={handleOpenAddModal}
                  onSeedSampleFleet={handleSeedFleet}
                  seeding={seeding}
                  onNavigate={(tab) => navigateTo(tab)}
                  onSendEmail={handleSendEmail}
                  onSendPush={handleSendPush}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'fleet-vehicles' && (
                <FleetTableView
                  vehicles={vehicles}
                  loading={loadingVehicles}
                  canCreateFleet={effectivePermissions.modules.fleet.create}
                  canEditFleet={effectivePermissions.modules.fleet.edit}
                  canExportFleet={effectivePermissions.modules.fleet.export}
                  canViewFleetCosts={effectivePermissions.canViewFleetCosts}
                  onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
                  onEditVehicle={handleOpenEditModal}
                  onAddVehicle={handleOpenAddModal}
                />
              )}

              {activeTab === 'fleet-timeline' && (
                <TimelineView
                  vehicles={vehicles}
                  onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
                  onSendEmail={handleSendEmail}
                  onSendPush={handleSendPush}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'fleet-notifications' && (
                <NotificationsView
                  vehicles={vehicles}
                  reminders={reminders}
                  loadingReminders={loadingReminders}
                  serverConfig={serverConfig}
                  defaultReminderEmail={defaultEmail}
                  gmailConnected={gmailConnected}
                  gmailSenderEmail={gmailSenderEmail}
                  onConnectGmail={handleConnectGmailWithToast}
                  pushPermission={pushPermission}
                  pushNote={pushNote}
                  onEnablePush={handleEnablePush}
                  onSendBatchUrgent={handleSendBatchUrgent}
                  sendingBatch={sendingBatch}
                  canEditFleet={effectivePermissions.modules.fleet.edit}
                  canDeleteFleet={effectivePermissions.modules.fleet.delete}
                  onToggleVehicleChannel={handleToggleVehicleChannel}
                  onBulkUpdateVehicles={handleBulkUpdateFleetReminders}
                  onDeleteReminder={deleteReminderLog}
                  onPreviewReminder={(log) =>
                    setEmailPreview({
                      open: true,
                      recipient: log.recipient,
                      subject: log.subject,
                      deliveryStatus: log.deliveryStatus,
                      messageText: log.message,
                    })
                  }
                  onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
                  hasMoreReminders={hasMoreReminders}
                  onLoadMoreReminders={loadMoreReminders}
                />
              )}
            </div>
          )}

          {activeGroupKey === 'hikvision' && effectivePermissions.canAccessHikvision && (
            <HikvisionOrdersView
              orders={hikvisionOrders}
              companies={companies}
              settings={hikvisionSettings}
              canDeleteRecords={effectivePermissions.modules.hikvision.delete}
              loading={loadingHikvision}
              externalFilter={hikvisionFilterMap[activeTab] || 'active'}
              onFilterChange={(nextFilter) => {
                const targetMap: Record<HikvisionTabFilter, NavTab> = {
                  active: 'hikvision-active',
                  watch: 'hikvision-watch',
                  completed: 'hikvision-completed',
                };
                setActiveTab(targetMap[nextFilter]);
              }}
              onCreateOrder={async (input) => {
                const id = await createHikvisionOrder(input);
                showToast(`Dodano zamówienie ${input.zdNumber}.`);
                return id;
              }}
              onPatchOrder={async (id, patch) => {
                await patchHikvisionOrder(id, patch);
                if (patch.sapAddedToZd === true) {
                  showToast('Oznaczono SAP jako dopisany do ZD — przeniesiono do Zakończonych.');
                }
              }}
              onDeleteOrder={async (id) => {
                await deleteHikvisionOrder(id);
                showToast('Usunięto zamówienie ZD z listy.');
              }}
              onSaveSettings={async (nextSettings) => {
                await saveHikvisionSettings(nextSettings);
                showToast('Zapisano ustawienia modułu Hikvision.');
              }}
              onNotifyBoss={handleNotifyHikvisionBoss}
              onEnablePublicTracking={async (order, publicLabel) => {
                const token = await enablePublicOrderTracking(order, publicLabel);
                showToast(
                  order.publicTrackingToken
                    ? 'Zaktualizowano opis w publicznym linku śledzenia.'
                    : 'Utworzono i skopiowano publiczny link do śledzenia zamówienia.'
                );
                return token;
              }}
              onRevokePublicTracking={async (order) => {
                await revokePublicOrderTracking(order);
                showToast('Dezaktywowano publiczny link do śledzenia zamówienia.');
              }}
              onSendTrackingLinkEmail={handleSendPublicTrackingLinkEmail}
              onSeedSamples={handleSeedHikvision}
              seeding={seedingModule === 'hikvision'}
              openCreateTrigger={hikvisionCreateTrigger}
            />
          )}

          {activeGroupKey === 'sales' && effectivePermissions.canAccessSales && (
            <SalesOffersView
              offers={salesOffers}
              catalog={offerCatalog}
              companies={companies}
              canDeleteRecords={effectivePermissions.modules.sales.delete}
              canViewOffersPricing={effectivePermissions.canViewOffersPricing}
              canViewOffersMargins={effectivePermissions.canViewOffersMargins}
              canViewMargins={effectivePermissions.canViewMargins}
              canCreateOffers={effectivePermissions.modules.sales.create}
              canEditOffers={effectivePermissions.modules.sales.edit}
              canExportOffers={effectivePermissions.modules.sales.export}
              canEditAcceptedOffers={effectivePermissions.canEditAcceptedOffers}
              canManageCatalog={effectivePermissions.canManageCatalog}
              isAdmin={effectivePermissions.isEffectiveAdmin}
              currentUserUid={user?.uid || ''}
              loading={loadingSalesOffers}
              loadingCatalog={loadingOfferCatalog}
              activeSubView={salesSubViewMap[activeTab] || 'all'}
              onChangeSubView={(nextSub) => {
                const targetMap: Record<SalesSubView, NavTab> = {
                  all: 'sales-all',
                  draft: 'sales-drafts',
                  sent: 'sales-sent',
                  accepted: 'sales-accepted',
                  catalog: 'sales-catalog',
                };
                setActiveTab(targetMap[nextSub]);
              }}
              defaultEmployeeName={defaultEmployeeName}
              externalCreateTrigger={salesOfferCreateTrigger}
              externalCatalogCreateTrigger={salesCatalogCreateTrigger}
              prefillCompanySite={prefillOfferFromCompany}
              onLoadOfferPricing={fetchOfferPricing}
              onLoadOfferMargins={fetchOfferMargins}
              onCreateOffer={createSalesOffer}
              onUpdateOffer={updateSalesOffer}
              onUpdateOfferStatus={updateSalesOfferStatus}
              onDuplicateRevision={duplicateOfferAsRevision}
              onDeleteOffer={deleteSalesOffer}
              onSeedSampleOffer={seedSampleSalesOffer}
              onCreateCatalogItem={createOfferCatalogItem}
              onUpdateCatalogItem={updateOfferCatalogItem}
              onDeleteCatalogItem={deleteOfferCatalogItem}
              onSaveCompanyToDirectory={createCompanyRecord}
              onOpenCompaniesDirectory={() => navigateTo('companies')}
              onSendOfferEmail={handleOpenSalesOfferEmail}
              onConvertToHikvisionOrder={
                effectivePermissions.modules.hikvision.create
                  ? handleConvertOfferToHikvisionOrder
                  : undefined
              }
              onToast={showToast}
            />
          )}

          {activeTab === 'companies' && effectivePermissions.canAccessCompanies && (
            <CompaniesDirectoryView
              companies={companies}
              salesOffers={salesOffers}
              hikvisionOrders={hikvisionOrders}
              serviceInspections={serviceInspections}
              supportLogs={supportLogs}
              recurringInvoices={recurringInvoices}
              serviceContracts={serviceContracts}
              warranties={warranties}
              unbilledServices={unbilledServices}
              canViewFinancials={effectivePermissions.canViewContractsFinance}
              canViewOffersPricing={effectivePermissions.canViewOffersPricing}
              canViewCompanyKpis={effectivePermissions.canViewCompanyKpis}
              canDeleteRecords={effectivePermissions.modules.companies.delete}
              canAccessSales={effectivePermissions.canAccessSales}
              canAccessInvoices={effectivePermissions.canAccessInvoices}
              canAccessInspections={effectivePermissions.canAccessInspections}
              canAccessSupport={effectivePermissions.canAccessSupport}
              canAccessHikvision={effectivePermissions.canAccessHikvision}
              canAccessContracts={effectivePermissions.canAccessContracts}
              canAccessUnbilledServices={effectivePermissions.canAccessUnbilledServices}
              isAdmin={effectivePermissions.isEffectiveAdmin}
              currentUserUid={user?.uid || ''}
              loading={loadingCompanies}
              externalCreateTrigger={companiesCreateTrigger}
              initialSelectedCompanyId={selectedCompany360Id}
              onClearInitialSelectedCompany={() => setSelectedCompany360Id(null)}
              onNavigateModule={(tab) => navigateTo(tab as NavTab)}
              onCreateCompany={createCompanyRecord}
              onUpdateCompany={updateCompanyRecord}
              onDeleteCompany={deleteCompanyRecord}
              onSeedSamples={seedSampleCompanies}
              onStartOfferForSite={(company, site) => {
                if (!effectivePermissions.modules.sales.create) {
                  showToast('Brak uprawnień do tworzenia ofert handlowych dla Twojej roli.', 'error');
                  return;
                }
                setPrefillOfferFromCompany({
                  company,
                  site,
                  trigger: Date.now(),
                });
                navigateTo('sales-all');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'service-contracts' && effectivePermissions.canAccessContracts && (
            <ServiceContractsAndWarrantiesView
              contracts={serviceContracts}
              warranties={warranties}
              companies={companies}
              salesOffers={salesOffers}
              serviceInspections={serviceInspections}
              recurringInvoices={recurringInvoices}
              supportLogs={effectivePermissions.canAccessSupport ? supportLogs : []}
              canAccessSupport={effectivePermissions.canAccessSupport}
              loading={loadingContracts || loadingWarranties}
              canCreateContracts={effectivePermissions.modules.contracts.create}
              canEditContracts={effectivePermissions.modules.contracts.edit}
              canDeleteContracts={effectivePermissions.modules.contracts.delete}
              canViewContractsFinance={effectivePermissions.canViewContractsFinance}
              contractFinancialsMap={contractFinancialsMap}
              onFetchFinancials={fetchContractFinancials}
              onCreateContract={createServiceContract}
              onUpdateContract={updateServiceContract}
              onAddAnnex={addContractAnnex}
              onDeleteContract={deleteServiceContract}
              onCreateWarranty={createWarranty}
              onUpdateWarranty={updateWarranty}
              onDeleteWarranty={deleteWarranty}
              onMarkReminderSent={markReminderMilestoneSent}
              onSelectCompany={handleOpenCompany360}
              openCreateTrigger={contractsCreateTrigger}
              onToast={showToast}
            />
          )}

          {activeTab === 'unbilled-services' && effectivePermissions.canAccessUnbilledServices && (
            <UnbilledServicesView
              items={unbilledServices}
              companies={companies}
              loading={loadingUnbilledServices}
              canCreate={effectivePermissions.modules.unbilledServices.create}
              canEdit={effectivePermissions.modules.unbilledServices.edit}
              canDelete={effectivePermissions.modules.unbilledServices.delete}
              canExport={effectivePermissions.modules.unbilledServices.export}
              defaultResponsibleName={defaultEmployeeName}
              externalCreateTrigger={unbilledCreateTrigger}
              onOpenCompany360={
                effectivePermissions.canAccessCompanies ? handleOpenCompany360 : undefined
              }
              onCreate={createUnbilledService}
              onUpdate={updateUnbilledService}
              onConfirmCompletion={confirmServiceCompletion}
              onConfirmInvoicing={confirmServiceInvoicing}
              onChangeStatus={changeUnbilledServiceStatus}
              onDelete={deleteUnbilledService}
              onSendCompletionRequest={
                effectivePermissions.modules.unbilledServices.edit
                  ? handleOpenUnbilledServiceEmail
                  : undefined
              }
              onToast={showToast}
            />
          )}

          {activeGroupKey === 'invoices' && effectivePermissions.canAccessInvoices && (
            <RecurringInvoicesView
              invoices={recurringInvoices}
              companies={companies}
              canViewContractsFinance={effectivePermissions.canViewContractsFinance}
              canDeleteRecords={effectivePermissions.modules.invoices.delete}
              loading={loadingInvoices}
              externalFilter={invoiceFilterMap[activeTab] || 'all'}
              onFilterChange={(nextFilter) => {
                const targetMap: Record<InvoiceCategoryFilter, NavTab> = {
                  all: 'invoices-all',
                  urgent: 'invoices-urgent',
                  service: 'invoices-service',
                  periodic: 'invoices-periodic',
                };
                setActiveTab(targetMap[nextFilter]);
              }}
              onCreateInvoice={async (data) => {
                const id = await createRecurringInvoice(data);
                showToast(`Dodano harmonogram dokumentu dla ${data.clientName}.`);
                return id;
              }}
              onUpdateInvoice={async (id, data) => {
                await updateRecurringInvoice(id, data);
                showToast(`Zaktualizowano harmonogram dokumentu dla ${data.clientName}.`);
              }}
              onMarkIssued={async (params) => {
                await markInvoiceIssued(params);
                showToast(
                  `Oznaczono fakturę dla ${params.invoice.clientName} jako wystawioną i przesunięto termin.`
                );
              }}
              onDeleteInvoice={async (id) => {
                await deleteRecurringInvoice(id);
                showToast('Usunięto harmonogram dokumentu.');
              }}
              onSendReminderEmail={handleOpenInvoiceEmail}
              onSeedSamples={handleSeedInvoices}
              seeding={seedingModule === 'invoices'}
              openCreateTrigger={invoiceCreateTrigger}
            />
          )}

          {activeGroupKey === 'inspections' && effectivePermissions.canAccessInspections && (
            <ServiceInspectionsView
              inspections={serviceInspections}
              companies={companies}
              canViewFinancials={effectivePermissions.canViewContractsFinance}
              canDeleteRecords={effectivePermissions.modules.inspections.delete}
              loading={loadingInspections}
              externalFilter={inspectionFilterMap[activeTab] || 'all'}
              onFilterChange={(nextFilter) => {
                const targetMap: Record<InspectionBillingFilter, NavTab> = {
                  all: 'inspections-all',
                  urgent: 'inspections-urgent',
                  completed: 'inspections-completed',
                  paid: 'inspections-paid',
                  contract_free: 'inspections-contract',
                };
                setActiveTab(targetMap[nextFilter]);
              }}
              onCreateInspection={async (data) => {
                const id = await createServiceInspection(data);
                showToast(`Dodano przegląd serwisowy dla ${data.clientName}.`);
                return id;
              }}
              onUpdateInspection={async (id, data) => {
                await updateServiceInspection(id, data);
                showToast(`Zaktualizowano przegląd serwisowy dla ${data.clientName}.`);
              }}
              onMarkCompleted={async (params) => {
                await markInspectionCompleted(params);
                showToast(
                  `Zarejestrowano wykonanie przeglądu dla ${params.inspection.clientName}.`
                );
              }}
              onDeleteInspection={async (id) => {
                await deleteServiceInspection(id);
                showToast('Usunięto wpis przeglądu serwisowego.');
              }}
              onSendReminderEmail={handleOpenInspectionEmail}
              onSeedSamples={handleSeedInspections}
              seeding={seedingModule === 'inspections'}
              openCreateTrigger={inspectionCreateTrigger}
            />
          )}

          {activeGroupKey === 'support' && effectivePermissions.canAccessSupport && (
            <SupportHoursView
              logs={supportLogs}
              supportClients={supportClients}
              companies={companies}
              canDeleteRecords={effectivePermissions.modules.support.delete}
              loading={loadingSupport}
              defaultEmployeeName={defaultEmployeeName}
              activeSubView={supportSubViewMap[activeTab] || 'list'}
              onSubViewChange={(nextSub) => {
                const targetMap: Record<SupportSubView, NavTab> = {
                  list: 'support-list',
                  calendar: 'support-calendar',
                  planned: 'support-planned',
                  clients: 'support-clients',
                };
                setActiveTab(targetMap[nextSub]);
              }}
              externalFocusAddTrigger={supportFocusAddTrigger}
              callAlertsEnabled={callAlertsEnabled}
              onToggleCallAlerts={(enabled) => {
                setCallAlertsEnabled(enabled);
                showToast(
                  enabled
                    ? 'Włączono automatyczne alerty na 10 minut przed zaplanowanym callem.'
                    : 'Wyłączono automatyczne alerty przed callem.'
                );
              }}
              onTestCallAlert={handleTestCallAlert}
              onSendReminderEmail={handleOpenSupportEmail}
              onCreateLog={async (data) => {
                const id = await createSupportLog(data);
                showToast(
                  data.status === 'planned'
                    ? `Zaplanowano spotkanie support (${formatHours(data.hours)}) dla ${data.clientName}.`
                    : `Zapisano ${formatHours(data.hours)} wsparcia dla ${data.clientName}.`
                );
                return id;
              }}
              onUpdateLog={async (id, data) => {
                await updateSupportLog(id, data);
                showToast(`Zaktualizowano wpis supportu dla ${data.clientName}.`);
              }}
              onUpdateLogStatus={async (id, nextStatus) => {
                await updateSupportLogStatus(id, nextStatus);
                showToast(
                  nextStatus === 'completed'
                    ? 'Oznaczono spotkanie supportowe jako wykonane.'
                    : 'Przywrócono wpis do statusu zaplanowanego.'
                );
              }}
              onDeleteLog={async (id) => {
                await deleteSupportLog(id);
                showToast('Usunięto wpis z ewidencji supportu.');
              }}
              onSeedSamples={handleSeedSupport}
              onOpenSettings={() => navigateTo('settings')}
              seeding={seedingModule === 'support'}
              hasMoreLogs={hasMoreSupportLogs}
              onLoadMoreLogs={loadMoreSupportLogs}
            />
          )}

          {activeGroupKey === 'packages' && effectivePermissions.canAccessPackages && (
            <ForeignPackagesView
              packages={foreignPackages}
              companies={companies}
              canDeleteRecords={effectivePermissions.modules.packages.delete}
              loading={loadingPackages}
              defaultEmployeeName={defaultEmployeeName}
              externalFilter={packageFilterMap[activeTab] || 'all'}
              onFilterChange={(nextFilter) => {
                const targetMap: Record<PackageTabFilter, NavTab> = {
                  all: 'packages-all',
                  export: 'packages-export',
                  import: 'packages-import',
                  archived: 'packages-archived',
                };
                setActiveTab(targetMap[nextFilter]);
              }}
              onCreatePackage={async (data) => {
                const id = await createForeignPackage(data);
                showToast(
                  `Zapisano wpis wagi paczki (${data.trackingNumber || data.partnerName || data.country}).`
                );
                return id;
              }}
              onUpdatePackage={async (id, data) => {
                await updateForeignPackage(id, data);
                showToast('Zaktualizowano ewidencję wagi paczki.');
              }}
              onUpdateStatus={async (id, nextStatus) => {
                await updateForeignPackageStatus(id, nextStatus);
                showToast(
                  nextStatus === 'archived'
                    ? 'Przeniesiono wpis paczki do archiwum.'
                    : 'Przywrócono wpis paczki do aktywnej ewidencji.'
                );
              }}
              onDeletePackage={async (id) => {
                await deleteForeignPackage(id);
                showToast('Usunięto wpis z ewidencji paczek zagranicznych.');
              }}
              onSeedSamples={handleSeedForeignPackages}
              seeding={seedingModule === 'packages'}
              openCreateTrigger={packagesCreateTrigger}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              profile={profile}
              userUid={user.uid}
              userEmail={user.email || ''}
              isAdmin={effectivePermissions.isEffectiveAdmin && !isPreviewing}
              canManageTeam={activeMemberPermissions.canManageTeam && !isPreviewing}
              canManageRoles={activeMemberPermissions.canManageRoles && !isPreviewing}
              canViewAudit={activeMemberPermissions.canViewAudit && !isPreviewing}
              canViewOffersPricing={effectivePermissions.canViewOffersPricing}
              canManageScheduler={activeMemberPermissions.canManageScheduler && !isPreviewing}
              canAccessSupport={effectivePermissions.canAccessSupport}
              canManageSupportClients={effectivePermissions.canManageSupportClients}
              canDeleteSupportClients={effectivePermissions.modules.support.delete}
              canDeleteRecords={effectivePermissions.canDeleteRecords}
              canAccessFleet={effectivePermissions.canAccessFleet}
              canCreateFleet={effectivePermissions.modules.fleet.create}
              members={members}
              loadingMembers={loadingMembers}
              roles={rolesRegistry.roles}
              roleMatrix={resolvedRoleMatrix}
              adminRegistry={rolesRegistry.adminRegistry}
              rbacAuditLogs={rolesRegistry.rbacAuditLogs}
              loadingRoles={rolesRegistry.loadingRoles}
              isDynamicRbacInitialized={rolesRegistry.isDynamicRbacInitialized}
              onInitializeDynamicRbac={rolesRegistry.initializeDynamicRbac}
              onCreateRole={rolesRegistry.createRole}
              onUpdateRole={rolesRegistry.updateRole}
              onDuplicateRole={rolesRegistry.duplicateRole}
              onArchiveRole={rolesRegistry.archiveRole}
              onRestoreRole={rolesRegistry.restoreRole}
              onRestoreFromBackup={rolesRegistry.restoreFromBackup}
              supportClients={supportClients}
              loadingSupportClients={loadingSupportClients}
              serverConfig={serverConfig}
              gmailConnected={gmailConnected}
              gmailSenderEmail={gmailSenderEmail}
              onConnectGmail={handleConnectGmailWithToast}
              onDisconnectGmail={() => {
                disconnectGmailAccount();
                showToast('Rozłączono sesję wysyłkową Gmail.');
              }}
              onSaveProfile={updateUserPreferences}
              onAddMember={async (form) => {
                await addAuthorizedMember(form);
                showToast(`Dodano adres ${form.email.trim().toLowerCase()} do wspólnej bazy ADD.`);
              }}
              onUpdateMember={async (memberId, patch) => {
                await updateAuthorizedMember(memberId, patch);
                showToast('Zaktualizowano uprawnienia pracownika.');
              }}
              onRemoveMember={async (memberId) => {
                await removeAuthorizedMember(memberId);
                showToast('Usunięto adres z listy uprawnionych.');
              }}
              onCreateSupportClient={async (form) => {
                const id = await createSupportClient(form);
                showToast(`Dodano klienta "${form.name}" do listy rozwijanej supportu.`);
                return id;
              }}
              onUpdateSupportClient={async (clientId, patch) => {
                await updateSupportClient(clientId, patch);
                showToast('Zaktualizowano ustawienia klienta supportu.');
              }}
              onDeleteSupportClient={async (clientId) => {
                await deleteSupportClient(clientId);
                showToast('Usunięto klienta z listy supportu.');
              }}
              onSeedSampleFleet={handleSeedFleet}
              seeding={seeding}
              backgroundReminderSettings={backgroundReminderSettings}
              backgroundStatus={backgroundStatus}
              backgroundTrackedItemsCount={backgroundDigestItems.length}
              onSaveBackgroundSettings={async (next: BackgroundReminderSettings) => {
                await saveBackgroundReminderSettings(next);
                const nextItems = buildBackgroundDigestItems({
                  settings: next,
                  vehicles,
                  hikvisionOrders,
                  recurringInvoices,
                  serviceInspections,
                  supportLogs,
                  serviceContracts,
                  warranties,
                  canAccessContracts: activeMemberPermissions.canAccessContracts,
                });
                const updatedStatus = await syncBackgroundReminderSchedule(next, nextItems);
                if (updatedStatus) setBackgroundStatus(updatedStatus);
                showToast(
                  next.enabled
                    ? 'Zapisano i aktywowano harmonogram przypomnień e-mail w tle.'
                    : 'Wyłączono automatyczne przypomnienia e-mail w tle.'
                );
              }}
              onTriggerBackgroundNow={async () => {
                const nextItems = buildBackgroundDigestItems({
                  settings: backgroundReminderSettings,
                  vehicles,
                  hikvisionOrders,
                  recurringInvoices,
                  serviceInspections,
                  supportLogs,
                  serviceContracts,
                  warranties,
                  canAccessContracts: activeMemberPermissions.canAccessContracts,
                });
                const recipientToSync =
                  backgroundReminderSettings.recipientEmail.trim() || defaultEmail;
                await syncBackgroundReminderSchedule(
                  { ...backgroundReminderSettings, recipientEmail: recipientToSync },
                  nextItems
                );
                const result = await triggerBackgroundReminderNow();
                if (result.statusPayload) setBackgroundStatus(result.statusPayload);
                showToast(
                  result.note ||
                    (result.status === 'sent'
                      ? 'Wysłano raport przypomnień w tle.'
                      : 'Wygenerowano testowy raport przypomnień w tle.'),
                  result.status === 'failed' ? 'error' : 'info'
                );
                if (result.htmlPreview) {
                  setEmailPreview({
                    open: true,
                    recipient: recipientToSync,
                    subject: `[ADD Panel] Raport terminów w tle (${nextItems.length} poz.)`,
                    deliveryStatus: result.status === 'sent' ? 'sent' : 'preview_logged',
                    htmlPreview: result.htmlPreview,
                    note: result.note,
                  });
                }
              }}
              onPreviewBackgroundEmail={(html) =>
                setEmailPreview({
                  open: true,
                  recipient: backgroundReminderSettings.recipientEmail || defaultEmail,
                  subject: '[ADD Panel] Podgląd automatycznego raportu terminów w tle',
                  deliveryStatus: backgroundStatus?.smtpConfigured ? 'sent' : 'preview_logged',
                  htmlPreview: html,
                  note:
                    backgroundStatus?.lastError ||
                    backgroundStatus?.recentRuns?.[0]?.note ||
                    undefined,
                })
              }
              auditLogs={auditLogs}
              loadingAuditLogs={loadingAuditLogs}
              hasMoreAuditLogs={hasMoreAuditLogs}
              onLoadMoreAuditLogs={loadMoreAuditLogs}
              onToast={showToast}
            />
          )}

          {activeTab === 'help-center' && (
            <HelpCenterView
              userUid={user.uid}
              userEmail={user.email || ''}
              userName={profile?.displayName || user.email || 'Użytkownik ADD'}
              isAdmin={effectivePermissions.isEffectiveAdmin && !isPreviewing}
              canManageTeam={activeMemberPermissions.canManageTeam && !isPreviewing}
              onToast={showToast}
            />
          )}

          {(activeTab === 'my-work' || activeTab === 'tasks-list') && (
            <MyWorkAndTasksView
              userUid={user.uid}
              userEmail={user.email || ''}
              userName={profile?.displayName || user.email || 'Użytkownik ADD'}
              isAdmin={effectivePermissions.isEffectiveAdmin && !isPreviewing}
              canManageTeamTasks={activeMemberPermissions.canManageTeam && !isPreviewing}
              canDelegateTasks={true}
              teamMembers={members.map((m) => ({ email: m.email, displayName: m.displayName }))}
              onNavigateModule={(tab) => navigateTo(tab as NavTab)}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Add / Edit Vehicle Modal */}
      <VehicleModal
        open={vehicleModalOpen}
        onClose={() => setVehicleModalOpen(false)}
        onSave={handleSaveVehicle}
        initialVehicle={editingVehicle}
        defaultEmail={defaultEmail}
        canViewFleetCosts={effectivePermissions.canViewFleetCosts}
      />

      {/* Vehicle Detail Slide-Over Drawer */}
      <VehicleDetailDrawer
        vehicle={selectedVehicle}
        userId={user.uid}
        userEmail={user.email || ''}
        canEditFleet={effectivePermissions.modules.fleet.edit}
        canDeleteRecords={effectivePermissions.modules.fleet.delete}
        canViewFleetCosts={effectivePermissions.canViewFleetCosts}
        canManageArchived={effectivePermissions.modules.fleet.delete}
        onClose={() => setSelectedVehicleId(null)}
        onEdit={(v) => handleOpenEditModal(v)}
        onDelete={async (id) => {
          await deleteVehicle(id);
          showToast('Usunięto pojazd z rejestru floty.');
        }}
        onUpdateOdometer={async (id, mileage) => {
          await updateOdometer(id, mileage);
          showToast(`Zaktualizowano przebieg do ${formatKm(mileage)}.`);
        }}
        onUpdateReminderSettings={async (id, patch) => {
          await updateVehicleReminderSettings(id, patch);
          showToast('Zapisano ustawienia przypomnień pojazdu.');
        }}
        onCompleteService={async (params) => {
          await completeServiceEvent(params);
          showToast(`Zarejestrowano zdarzenie serwisowe dla ${params.vehicle.plateNumber}.`);
        }}
        onSendEmail={handleSendEmail}
        onSendPush={handleSendPush}
        busyAction={busyAction}
      />

      {/* Global Role-Aware Quick Search Modal (Ctrl+K / Cmd+K) */}
      <GlobalSearchModal
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        permissions={effectivePermissions}
        vehicles={vehicles}
        hikvisionOrders={hikvisionOrders}
        salesOffers={salesOffers}
        offerCatalog={offerCatalog}
        companies={companies}
        recurringInvoices={recurringInvoices}
        serviceInspections={serviceInspections}
        supportLogs={supportLogs}
        foreignPackages={foreignPackages}
        serviceContracts={serviceContracts}
        warranties={warranties}
        unbilledServices={unbilledServices}
        onNavigate={(tab) => navigateTo(tab)}
        onSelectVehicle={(v) => setSelectedVehicleId(v.id)}
      />

      {/* Mandatory Explicit Confirmation Modal for Gmail Sending */}
      <EmailConfirmModal
        open={emailModalOpen}
        mode={emailModalMode}
        singleDraft={singleEmailDraft}
        batchDrafts={pendingBatchItems.map((i) => i.draft)}
        gmailConnected={gmailConnected}
        gmailSenderEmail={gmailSenderEmail}
        sending={sendingEmailModal}
        onConnectGmail={handleConnectGmailWithToast}
        onConfirmSingle={handleConfirmSingleEmail}
        onConfirmBatch={handleConfirmBatchEmails}
        onClose={() => {
          setEmailModalOpen(false);
          setPendingBatchItems([]);
        }}
      />

      {/* Rendered Email Preview Modal (for viewing logged Fleet history) */}
      <EmailPreviewModal
        open={emailPreview.open}
        onClose={() => setEmailPreview((prev) => ({ ...prev, open: false }))}
        recipient={emailPreview.recipient}
        subject={emailPreview.subject}
        deliveryStatus={emailPreview.deliveryStatus}
        htmlPreview={emailPreview.htmlPreview}
        messageText={emailPreview.messageText}
        note={emailPreview.note}
      />
    </div>
  );
}
