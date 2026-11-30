import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileJson,
  Link2,
  Mail,
  Pencil,
  Plus,
  Search,
  Settings,
  Share2,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type {
  CompanyRecord,
  HikvisionOrder,
  HikvisionOrderCreateInput,
  HikvisionOrderPatch,
  HikvisionSettings,
} from '../types/admin';
import {
  buildPublicTrackerUrl,
  computePublicOrderTrackerState,
  DEFAULT_HIKVISION_SETTINGS,
  exportHikvisionBackupJson,
  exportHikvisionOrdersCsv,
  formatRelativeTimePl,
  getHikvisionOrderGuidance,
  isHikvisionOrderActive,
  isHikvisionOrderCompleted,
  isHikvisionOrderWatchOnHik,
} from '../utils/adminUtils';
import { matchRecordToCompany } from '../utils/companyMetrics';
import { CompanySelectField } from './CompanySelectField';

export type HikvisionTabFilter = 'active' | 'watch' | 'completed';

interface HikvisionOrdersViewProps {
  orders: HikvisionOrder[];
  companies?: CompanyRecord[];
  settings: HikvisionSettings;
  loading: boolean;
  externalFilter?: HikvisionTabFilter;
  onFilterChange?: (filter: HikvisionTabFilter) => void;
  onCreateOrder: (input: HikvisionOrderCreateInput) => Promise<string>;
  onPatchOrder: (id: string, patch: HikvisionOrderPatch) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
  onSaveSettings: (settings: HikvisionSettings) => Promise<void>;
  onNotifyBoss: (order: HikvisionOrder) => void;
  onEnablePublicTracking: (order: HikvisionOrder, publicLabel: string) => Promise<string>;
  onRevokePublicTracking: (order: HikvisionOrder) => Promise<void>;
  onSendTrackingLinkEmail: (order: HikvisionOrder, trackingUrl: string, publicLabel: string) => void;
  onSeedSamples: () => Promise<void>;
  seeding: boolean;
  openCreateTrigger?: number;
}

const GRID_COLS_CLASS =
  'lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_minmax(0,1.2fr)_minmax(0,1.15fr)_104px] lg:gap-5 lg:items-start';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

interface OrderRowProps {
  order: HikvisionOrder;
  companies: CompanyRecord[];
  settings: HikvisionSettings;
  onPatch: (id: string, patch: HikvisionOrderPatch) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotifyBoss: (order: HikvisionOrder) => void;
  onOpenShareModal: (order: HikvisionOrder) => void;
}

function HikvisionOrderRow({
  order,
  companies,
  settings,
  onPatch,
  onDelete,
  onNotifyBoss,
  onOpenShareModal,
}: OrderRowProps) {
  const [zdDraft, setZdDraft] = useState(order.zdNumber);
  const [noteDraft, setNoteDraft] = useState(order.note);
  const [companyIdDraft, setCompanyIdDraft] = useState(order.companyId || '');
  const [offerDraft, setOfferDraft] = useState(order.offerCode);
  const [sapDraft, setSapDraft] = useState(order.sapNumber);

  const [editingMeta, setEditingMeta] = useState(false);
  const [editingOffer, setEditingOffer] = useState(!order.offerCode);
  const [editingSap, setEditingSap] = useState(!order.sapNumber);
  const [copiedKey, setCopiedKey] = useState<'code' | 'sap' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const linkedCompany = useMemo(
    () => companies.find((c) => matchRecordToCompany(order, c)) || null,
    [companies, order]
  );

  useEffect(() => {
    if (!editingMeta) {
      setZdDraft(order.zdNumber);
      setNoteDraft(order.note);
      setCompanyIdDraft(order.companyId || linkedCompany?.id || '');
    }
  }, [order.zdNumber, order.note, order.companyId, linkedCompany?.id, editingMeta]);

  useEffect(() => {
    if (!editingOffer) {
      setOfferDraft(order.offerCode);
    }
  }, [order.offerCode, editingOffer]);

  useEffect(() => {
    if (!editingSap) {
      setSapDraft(order.sapNumber);
    }
  }, [order.sapNumber, editingSap]);

  const guidance = getHikvisionOrderGuidance(order);
  const guidanceColorClass =
    guidance.tone === 'emerald'
      ? 'text-emerald-700'
      : guidance.tone === 'crimson'
        ? 'text-[#E22322]'
        : 'text-amber-700';

  const handleCopy = async (key: 'code' | 'sap', text: string) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1600);
    }
  };

  const handleSaveMeta = async () => {
    const cleanZd = zdDraft.trim();
    if (!cleanZd) return;
    setBusy(true);
    try {
      await onPatch(order.id, {
        zdNumber: cleanZd,
        note: noteDraft.trim(),
        companyId: companyIdDraft || '',
      });
      setEditingMeta(false);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelMeta = () => {
    setZdDraft(order.zdNumber);
    setNoteDraft(order.note);
    setCompanyIdDraft(order.companyId || linkedCompany?.id || '');
    setEditingMeta(false);
  };

  const handleSaveOffer = async () => {
    const cleanOffer = offerDraft.trim();
    if (!cleanOffer) return;
    setBusy(true);
    try {
      await onPatch(order.id, { offerCode: cleanOffer });
      setEditingOffer(false);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSap = async () => {
    const cleanSap = sapDraft.trim();
    if (!cleanSap) return;
    setBusy(true);
    try {
      await onPatch(order.id, { sapNumber: cleanSap });
      setEditingSap(false);
    } finally {
      setBusy(false);
    }
  };

  const portalUrl = settings.hikPortalUrl || DEFAULT_HIKVISION_SETTINGS.hikPortalUrl;

  return (
    <div
      className={`p-4 sm:px-5 sm:py-4 space-y-3 lg:space-y-0 hover:bg-[#FAFAFB] transition-colors ${GRID_COLS_CLASS}`}
    >
      {/* Column 1: Zamówienie ZD + Notatka + Status */}
      <div className="min-w-0 flex items-start justify-between gap-2 lg:block">
        <div className="min-w-0 flex-1">
          {editingMeta ? (
            <div className="space-y-2">
              <input
                type="text"
                maxLength={80}
                placeholder="Numer ZD"
                value={zdDraft}
                onChange={(e) => setZdDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveMeta();
                  } else if (e.key === 'Escape') {
                    handleCancelMeta();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#D4D6DA] rounded-md bg-white text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
              <input
                type="text"
                maxLength={200}
                placeholder="Notatka (opcjonalnie)"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveMeta();
                  } else if (e.key === 'Escape') {
                    handleCancelMeta();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-[#D4D6DA] rounded-md bg-white text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
              <CompanySelectField
                companies={companies}
                companyId={companyIdDraft}
                clientName=""
                allowEmpty
                emptyLabel="— Powiąż z firmą B2B (opcjonalnie) —"
                selectClassName="w-full px-2.5 py-1.5 text-xs border border-[#D4D6DA] rounded-md bg-white text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                onChange={({ companyId }) => setCompanyIdDraft(companyId)}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !zdDraft.trim()}
                  onClick={() => void handleSaveMeta()}
                  className="px-2.5 py-1 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  Zapisz
                </button>
                <button
                  type="button"
                  onClick={handleCancelMeta}
                  className="px-2 py-1 text-xs text-[#6B7280] hover:text-[#1D1E20] whitespace-nowrap cursor-pointer"
                >
                  Anuluj
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-mono font-bold text-sm text-[#1D1E20] tabular-nums whitespace-nowrap">
                  {order.zdNumber}
                </span>
                <span className="text-[11px] text-[#525866] tabular-nums whitespace-nowrap">
                  · {formatRelativeTimePl(order.updatedAt || order.createdAt)}
                </span>
              </div>
              {linkedCompany && (
                <p className="text-[11px] font-semibold text-[#374151] truncate">
                  {linkedCompany.companyName}
                </p>
              )}
              {order.note && (
                <p className="text-xs text-[#525866] leading-snug break-words">{order.note}</p>
              )}
              <p className={`text-xs font-medium leading-snug ${guidanceColorClass}`}>
                {guidance.text}
              </p>
            </div>
          )}
        </div>

        {/* Mobile Actions */}
        <div className="shrink-0 flex items-center gap-1 lg:hidden">
          {confirmDelete ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onDelete(order.id)}
                className="px-2 py-1 text-xs font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] rounded cursor-pointer"
              >
                Usuń
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                Anuluj
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onOpenShareModal(order)}
                className={`p-1.5 rounded cursor-pointer ${
                  order.publicTrackingToken
                    ? 'text-emerald-700 hover:bg-emerald-50'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
                aria-label="Udostępnij link do śledzenia"
                title={
                  order.publicTrackingToken
                    ? 'Link do śledzenia aktywny — zarządzaj lub wyślij'
                    : 'Udostępnij link do śledzenia dla klienta / obcych'
                }
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(true)}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                aria-label="Edytuj ZD i notatkę"
                title="Edytuj ZD i notatkę"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="p-1.5 text-[#6B7280] hover:text-[#E22322] rounded cursor-pointer"
                aria-label="Usuń"
                title="Usuń"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Column 2: Kod oferty Hika */}
      <div className="min-w-0 pt-2.5 border-t border-[#F0F1F3] lg:pt-0 lg:border-t-0 space-y-2">
        {editingOffer ? (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              maxLength={80}
              placeholder="Kod oferty (np. HIK-Q-...)"
              value={offerDraft}
              onChange={(e) => setOfferDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveOffer();
                } else if (e.key === 'Escape' && order.offerCode) {
                  setOfferDraft(order.offerCode);
                  setEditingOffer(false);
                }
              }}
              className="min-w-0 flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
            />
            <button
              type="button"
              disabled={busy || !offerDraft.trim()}
              onClick={() => void handleSaveOffer()}
              className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Zapisz
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <code className="font-mono text-xs font-bold text-[#1D1E20] tabular-nums whitespace-nowrap">
                {order.offerCode}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('code', order.offerCode)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                title="Kopiuj kod oferty"
                aria-label="Kopiuj kod oferty"
              >
                {copiedKey === 'code' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setEditingOffer(true)}
                className="text-[11px] text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
              >
                Zmień
              </button>
            </div>

            {!order.acceptedOnHik && (
              <a
                href={portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleCopy('code', order.offerCode)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] transition-colors whitespace-nowrap"
                title="Kopiuje kod oferty do schowka i otwiera portal Hikvision"
              >
                <span>
                  {copiedKey === 'code' ? 'Skopiowano · Otwieram Hika' : 'Kopiuj kod i otwórz Hika'}
                </span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* Column 3: Realizacja (3 instant checkboxes + Powiadom o akceptacji / prośba o nr SAP) */}
      <div className="min-w-0 pt-2.5 border-t border-[#F0F1F3] lg:pt-0 lg:border-t-0">
        {order.offerCode ? (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={order.offerSavedOnServer}
                onChange={(e) =>
                  void onPatch(order.id, { offerSavedOnServer: e.target.checked })
                }
                className="h-4 w-4 rounded border-[#D4D6DA] accent-[#1D1E20] shrink-0 cursor-pointer"
              />
              <span className={order.offerSavedOnServer ? 'line-through text-[#9CA3AF]' : ''}>
                Oferta zapisana na serwerze
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={order.pricesUpdatedInZd}
                onChange={(e) =>
                  void onPatch(order.id, { pricesUpdatedInZd: e.target.checked })
                }
                className="h-4 w-4 rounded border-[#D4D6DA] accent-[#1D1E20] shrink-0 cursor-pointer"
              />
              <span className={order.pricesUpdatedInZd ? 'line-through text-[#9CA3AF]' : ''}>
                Ceny wpisane do ZD
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={order.acceptedOnHik}
                onChange={(e) => void onPatch(order.id, { acceptedOnHik: e.target.checked })}
                className="h-4 w-4 rounded border-[#D4D6DA] accent-[#1D1E20] shrink-0 cursor-pointer"
              />
              <span className={order.acceptedOnHik ? 'line-through text-[#9CA3AF]' : ''}>
                Zaakceptowano na Hiku
              </span>
            </label>

            {order.acceptedOnHik && !order.sapNumber && (
              <button
                type="button"
                onClick={() => onNotifyBoss(order)}
                className="inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-[#E22322] hover:text-[#B81918] transition-colors cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>Wyślij prośbę o nr SAP</span>
              </button>
            )}
          </div>
        ) : (
          <span className="text-xs text-[#9CA3AF]">Wpisz kod oferty, aby odhaczać etapy</span>
        )}
      </div>

      {/* Column 4: Numer SAP i Subiekt */}
      <div className="min-w-0 pt-2.5 border-t border-[#F0F1F3] lg:pt-0 lg:border-t-0">
        {order.acceptedOnHik || order.sapNumber ? (
          editingSap ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                maxLength={80}
                placeholder="Numer SAP (np. SAP-4500...)"
                value={sapDraft}
                onChange={(e) => setSapDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveSap();
                  } else if (e.key === 'Escape' && order.sapNumber) {
                    setSapDraft(order.sapNumber);
                    setEditingSap(false);
                  }
                }}
                className="min-w-0 flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
              <button
                type="button"
                disabled={busy || !sapDraft.trim()}
                onClick={() => void handleSaveSap()}
                className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Zapisz
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <code className="font-mono text-xs font-bold text-[#1D1E20] tabular-nums whitespace-nowrap">
                  {order.sapNumber}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy('sap', order.sapNumber)}
                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                  title="Kopiuj numer SAP"
                  aria-label="Kopiuj numer SAP"
                >
                  {copiedKey === 'sap' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingSap(true)}
                  className="text-[11px] text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                >
                  Zmień
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#1D1E20] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={order.sapAddedToZd}
                  onChange={(e) => void onPatch(order.id, { sapAddedToZd: e.target.checked })}
                  className="h-4 w-4 rounded border-[#D4D6DA] accent-emerald-700 shrink-0 cursor-pointer"
                />
                <span>SAP dopisany do ZD w Subiekcie</span>
              </label>
            </div>
          )
        ) : (
          <span className="text-xs text-[#9CA3AF]">Po akceptacji na Hiku</span>
        )}
      </div>

      {/* Column 5: Akcje (Desktop) */}
      <div className="hidden lg:flex lg:justify-end">
        {confirmDelete ? (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={() => void onDelete(order.id)}
              className="px-2 py-1 text-xs font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] rounded whitespace-nowrap cursor-pointer"
            >
              Usuń
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="text-[11px] text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
            >
              Anuluj
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenShareModal(order)}
              className={`p-1.5 rounded-md cursor-pointer ${
                order.publicTrackingToken
                  ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                  : 'text-[#6B7280] hover:text-[#1D1E20] hover:bg-[#F6F6F7]'
              }`}
              aria-label="Udostępnij link do śledzenia"
              title={
                order.publicTrackingToken
                  ? 'Aktywny link do śledzenia — kliknij, aby skopiować lub wysłać'
                  : 'Udostępnij link do śledzenia zamówienia dla obcych'
              }
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingMeta(true)}
              className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
              aria-label="Edytuj ZD i notatkę"
              title="Edytuj ZD i notatkę"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="p-1.5 text-[#6B7280] hover:text-[#E22322] rounded-md hover:bg-red-50 cursor-pointer"
              aria-label="Usuń"
              title="Usuń"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function HikvisionOrdersView({
  orders,
  companies = [],
  settings,
  loading,
  externalFilter,
  onFilterChange,
  onCreateOrder,
  onPatchOrder,
  onDeleteOrder,
  onSaveSettings,
  onNotifyBoss,
  onEnablePublicTracking,
  onRevokePublicTracking,
  onSendTrackingLinkEmail,
  onSeedSamples,
  seeding,
  openCreateTrigger = 0,
}: HikvisionOrdersViewProps) {
  const [internalTab, setInternalTab] = useState<HikvisionTabFilter>('active');
  const activeTab = externalFilter ?? internalTab;
  const setActiveTab = (next: HikvisionTabFilter) => {
    setInternalTab(next);
    onFilterChange?.(next);
  };

  const [search, setSearch] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Share public tracking link modal state
  const [shareOrderId, setShareOrderId] = useState<string | null>(null);
  const [sharePublicLabel, setSharePublicLabel] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  const shareOrder = useMemo(
    () => (shareOrderId ? orders.find((o) => o.id === shareOrderId) || null : null),
    [shareOrderId, orders]
  );

  const handleOpenShareModal = (order: HikvisionOrder) => {
    setShareOrderId(order.id);
    setSharePublicLabel(order.note || '');
    setShareError(null);
    setShareCopied(false);
  };

  // Add ZD modal form state
  const [newCompanyId, setNewCompanyId] = useState('');
  const [newZdNumber, setNewZdNumber] = useState('');
  const [newOfferCode, setNewOfferCode] = useState('');
  const [newNote, setNewNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Settings modal state
  const [settingsDraft, setSettingsDraft] = useState<HikvisionSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () =>
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported'
  );

  useEffect(() => {
    if (openCreateTrigger > 0) {
      setAddError(null);
      setAddModalOpen(true);
    }
  }, [openCreateTrigger]);

  useEffect(() => {
    if (settingsModalOpen) {
      setSettingsDraft(settings);
      setSettingsError(null);
    }
  }, [settingsModalOpen, settings]);

  // Periodic HikOrder browser notification reminder for orders waiting on Hikvision portal
  useEffect(() => {
    const intervalMs = Math.max(1, settings.reminderIntervalHours || 4) * 60 * 60 * 1000;
    const timer = window.setInterval(() => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const toWatch = orders.filter(isHikvisionOrderWatchOnHik);
      if (toWatch.length > 0) {
        try {
          new Notification(`HikOrder: sprawdź portal Hika (${toWatch.length})`, {
            body: toWatch.map((o) => `${o.zdNumber} (${o.offerCode})`).join(', '),
          });
        } catch {
          // ignore iframe notification block
        }
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [orders, settings.reminderIntervalHours]);

  const watchOrders = useMemo(() => orders.filter(isHikvisionOrderWatchOnHik), [orders]);

  const query = search.trim().toLowerCase();
  const searchedOrders = useMemo(() => {
    if (!query) return orders;
    return orders.filter((o) =>
      [o.zdNumber, o.offerCode, o.sapNumber, o.note].some((field) =>
        field.toLowerCase().includes(query)
      )
    );
  }, [orders, query]);

  const activeCount = useMemo(
    () => searchedOrders.filter(isHikvisionOrderActive).length,
    [searchedOrders]
  );
  const watchCount = useMemo(
    () => searchedOrders.filter(isHikvisionOrderWatchOnHik).length,
    [searchedOrders]
  );
  const completedCount = useMemo(
    () => searchedOrders.filter(isHikvisionOrderCompleted).length,
    [searchedOrders]
  );

  const visibleOrders = useMemo(() => {
    if (activeTab === 'completed') return searchedOrders.filter(isHikvisionOrderCompleted);
    if (activeTab === 'watch') return searchedOrders.filter(isHikvisionOrderWatchOnHik);
    return searchedOrders.filter(isHikvisionOrderActive);
  }, [searchedOrders, activeTab]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newZdNumber.trim()) {
      setAddError('Wpisz numer ZD.');
      return;
    }
    setAdding(true);
    setAddError(null);
    try {
      await onCreateOrder({
        companyId: newCompanyId || undefined,
        zdNumber: newZdNumber.trim(),
        offerCode: newOfferCode.trim(),
        note: newNote.trim(),
      });
      setNewCompanyId('');
      setNewZdNumber('');
      setNewOfferCode('');
      setNewNote('');
      setAddModalOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Błąd zapisu.');
    } finally {
      setAdding(false);
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsError(null);
    try {
      await onSaveSettings({
        bossEmail: settingsDraft.bossEmail.trim(),
        hikPortalUrl:
          settingsDraft.hikPortalUrl.trim() || DEFAULT_HIKVISION_SETTINGS.hikPortalUrl,
        reminderIntervalHours: Math.min(
          168,
          Math.max(1, Math.round(Number(settingsDraft.reminderIntervalHours) || 4))
        ),
      });
      setSettingsModalOpen(false);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Nie udało się zapisać ustawień.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRequestNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // ignore permission prompt error
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#1D1E20] tracking-tight">
            Zamówienia Hikvision (Subiekt GT ZD ↔ Portal Hika ↔ SAP)
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Wpisz numer ZD, kod oferty z maila, odhaczaj etapy realizacji i dopisz numer SAP w Subiekcie.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {orders.length === 0 && !loading && (
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedSamples}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              {seeding ? 'Ładowanie...' : 'Dane demo'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            title="Ustawienia Hikvision (e-mail do prośby o nr SAP, portal Hika, kopia JSON)"
          >
            <Settings className="w-3.5 h-3.5" />
            Ustawienia Hika
          </button>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={() => exportHikvisionOrdersCsv(orders)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          )}
        </div>
      </div>

      {/* Top Alert Strip: Do pilnowania na Hiku */}
      {watchOrders.length > 0 && activeTab !== 'completed' && (
        <div className="bg-red-50/40 border border-red-200 rounded-lg p-3.5 flex items-start gap-2.5 text-xs text-[#374151]">
          <AlertCircle className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-[#1D1E20]">
              Do pilnowania na Hiku ({watchOrders.length}):
            </strong>{' '}
            {watchOrders.map((o, idx) => (
              <span key={o.id}>
                {idx > 0 && ', '}
                <span className="font-mono font-semibold text-[#1D1E20] whitespace-nowrap">
                  {o.zdNumber}
                </span>{' '}
                (<span className="font-mono whitespace-nowrap">{o.offerCode}</span>)
              </span>
            ))}
          </p>
        </div>
      )}

      {/* Tabs + Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="inline-flex p-1 bg-[#E4E5E7]/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('active')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'active'
                ? 'bg-white text-[#1D1E20] shadow-sm'
                : 'text-[#4B5563] hover:text-[#1D1E20]'
            }`}
          >
            Aktywne (<span className="font-mono tabular-nums">{activeCount}</span>)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('watch')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'watch'
                ? 'bg-white text-[#E22322] shadow-sm'
                : watchCount > 0
                  ? 'text-[#E22322] hover:text-[#B81918]'
                  : 'text-[#4B5563] hover:text-[#1D1E20]'
            }`}
          >
            Do pilnowania (<span className="font-mono tabular-nums">{watchCount}</span>)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'completed'
                ? 'bg-white text-[#1D1E20] shadow-sm'
                : 'text-[#4B5563] hover:text-[#1D1E20]'
            }`}
          >
            Zakończone (<span className="font-mono tabular-nums">{completedCount}</span>)
          </button>
        </div>

        <div className="relative flex-1 sm:max-w-sm lg:max-w-md">
          <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj ZD, kodu, SAP lub notatki..."
            aria-label="Szukaj zamówień"
            className="w-full pl-8 pr-8 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#E22322]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="p-1 text-[#9CA3AF] hover:text-[#1D1E20] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
              aria-label="Wyczyść wyszukiwanie"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Orders Table */}
      {loading ? (
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 text-sm text-[#6B7280]">
          Ładowanie zamówień...
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#374151]">
            {query
              ? `Brak wyników dla „${search.trim()}” w tej zakładce`
              : activeTab === 'watch'
                ? 'Brak zamówień oczekujących na akceptację na portalu Hika'
                : 'Brak zamówień na tej liście'}
          </p>

          {query ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {activeTab !== 'active' && activeCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('active')}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md cursor-pointer"
                >
                  Pokaż w Aktywnych ({activeCount})
                </button>
              )}
              {activeTab !== 'completed' && completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('completed')}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md cursor-pointer"
                >
                  Pokaż w Zakończonych ({completedCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearch('')}
                className="px-3.5 py-1.5 text-xs font-medium text-[#374151] border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
              >
                Wyczyść szukanie
              </button>
            </div>
          ) : (
            activeTab === 'active' && (
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Dodaj ZD
              </button>
            )
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden divide-y divide-[#E4E5E7]">
          <div
            className={`hidden bg-[#FAFAFB] px-5 py-2.5 text-xs font-medium text-[#525866] ${GRID_COLS_CLASS}`}
          >
            <span>Zamówienie ZD</span>
            <span>Kod oferty Hika</span>
            <span>Realizacja</span>
            <span>Numer SAP i Subiekt</span>
            <span className="text-right">Akcje</span>
          </div>

          {visibleOrders.map((order) => (
            <HikvisionOrderRow
              key={order.id}
              order={order}
              companies={companies}
              settings={settings}
              onPatch={onPatchOrder}
              onDelete={onDeleteOrder}
              onNotifyBoss={onNotifyBoss}
              onOpenShareModal={handleOpenShareModal}
            />
          ))}
        </div>
      )}

      {/* Modal: Udostępnij link do śledzenia dla obcych */}
      {shareOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          onClick={() => !shareBusy && setShareOrderId(null)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E4E5E7]">
              <div className="flex items-center gap-2 min-w-0">
                <Share2 className="w-4 h-4 text-[#E22322] shrink-0" />
                <h3 className="font-display text-base font-bold text-[#1D1E20] truncate">
                  Link do śledzenia — {shareOrder.zdNumber}
                </h3>
              </div>
              <button
                type="button"
                disabled={shareBusy}
                onClick={() => setShareOrderId(null)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                aria-label="Zamknij"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-[#4B5563] leading-relaxed">
                Odbiorca z linkiem zobaczy na żywo tylko numer zamówienia, opis poniżej oraz etap
                realizacji — bez logowania i bez dostępu do reszty systemu.
              </p>

              {shareError && (
                <p className="text-xs text-[#E22322] bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {shareError}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Opis widoczny dla odbiorcy (opcjonalnie)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="np. Rozbudowa CCTV — budynek B"
                  value={sharePublicLabel}
                  onChange={(e) => setSharePublicLabel(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
                <p className="text-[11px] text-[#6B7280] mt-1">
                  Aktualny status widoczny w linku:{' '}
                  <strong className="text-[#1D1E20]">
                    {computePublicOrderTrackerState(shareOrder).statusTitle}
                  </strong>
                </p>
              </div>

              {shareOrder.publicTrackingToken ? (
                <div className="space-y-3 pt-1">
                  <div className="p-3 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                        <Link2 className="w-3.5 h-3.5" />
                        Link aktywny (aktualizuje się automatycznie)
                      </span>
                      <a
                        href={buildPublicTrackerUrl(shareOrder.publicTrackingToken)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#374151] hover:text-[#E22322]"
                      >
                        Podgląd
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={buildPublicTrackerUrl(shareOrder.publicTrackingToken)}
                        onFocus={(e) => e.target.select()}
                        className="min-w-0 flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const url = buildPublicTrackerUrl(shareOrder.publicTrackingToken!);
                          if (await copyTextToClipboard(url)) {
                            setShareCopied(true);
                            window.setTimeout(() => setShareCopied(false), 2000);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {shareCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            Skopiowano
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Kopiuj
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={shareBusy}
                        onClick={async () => {
                          setShareBusy(true);
                          setShareError(null);
                          try {
                            const token = await onEnablePublicTracking(
                              shareOrder,
                              sharePublicLabel
                            );
                            const url = buildPublicTrackerUrl(token);
                            setShareOrderId(null);
                            onSendTrackingLinkEmail(shareOrder, url, sharePublicLabel);
                          } catch (err) {
                            setShareError(
                              err instanceof Error ? err.message : 'Nie udało się zaktualizować linku.'
                            );
                          } finally {
                            setShareBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Wyślij link przez Gmail
                      </button>

                      <button
                        type="button"
                        disabled={shareBusy}
                        onClick={async () => {
                          setShareBusy(true);
                          setShareError(null);
                          try {
                            await onEnablePublicTracking(shareOrder, sharePublicLabel);
                          } catch (err) {
                            setShareError(
                              err instanceof Error ? err.message : 'Nie udało się zapisać opisu.'
                            );
                          } finally {
                            setShareBusy(false);
                          }
                        }}
                        className="px-3 py-2 text-xs font-medium text-[#374151] border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        Zapisz opis
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={shareBusy}
                      onClick={async () => {
                        setShareBusy(true);
                        setShareError(null);
                        try {
                          await onRevokePublicTracking(shareOrder);
                        } catch (err) {
                          setShareError(
                            err instanceof Error ? err.message : 'Nie udało się dezaktywować linku.'
                          );
                        } finally {
                          setShareBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-[#E22322] hover:bg-red-50 rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      Dezaktywuj link
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E4E5E7]">
                  <button
                    type="button"
                    disabled={shareBusy}
                    onClick={() => setShareOrderId(null)}
                    className="px-4 py-2 text-xs font-medium text-[#374151] border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    disabled={shareBusy}
                    onClick={async () => {
                      setShareBusy(true);
                      setShareError(null);
                      try {
                        const token = await onEnablePublicTracking(shareOrder, sharePublicLabel);
                        await copyTextToClipboard(buildPublicTrackerUrl(token));
                        setShareCopied(true);
                      } catch (err) {
                        setShareError(
                          err instanceof Error ? err.message : 'Nie udało się utworzyć linku.'
                        );
                      } finally {
                        setShareBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {shareBusy ? 'Tworzenie linku...' : 'Utwórz i skopiuj link'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Dodaj ZD */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          onClick={() => !adding && setAddModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-sm overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E4E5E7]">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">Dodaj ZD</h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                aria-label="Zamknij"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
              {addError && (
                <p className="text-xs text-[#E22322] bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {addError}
                </p>
              )}

              <CompanySelectField
                companies={companies}
                companyId={newCompanyId}
                clientName=""
                allowEmpty
                label="Klient (Kartoteka B2B)"
                emptyLabel="— Wybierz firmę z kartoteki B2B (opcjonalnie) —"
                selectClassName="w-full px-3 py-2 text-sm border border-[#D4D6DA] rounded-md bg-white text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                onChange={({ companyId }) => setNewCompanyId(companyId)}
              />

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Numer ZD *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={80}
                  placeholder="np. ZD 152/11/2026"
                  value={newZdNumber}
                  onChange={(e) => setNewZdNumber(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Kod oferty z maila (jeśli już masz)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="np. HIK-Q-2611-9120"
                  value={newOfferCode}
                  onChange={(e) => setNewOfferCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Notatka (opcjonalnie)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="np. Obiekt / zakres zamówienia"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#374151] border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {adding ? 'Dodawanie...' : 'Dodaj'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Ustawienia Hikvision (HikOrder) */}
      {settingsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          onClick={() => !savingSettings && setSettingsModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-md overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E4E5E7]">
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Ustawienia zamówień Hikvision
              </h3>
              <button
                type="button"
                onClick={() => setSettingsModalOpen(false)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] rounded cursor-pointer"
                aria-label="Zamknij"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSettingsSubmit} className="p-5 space-y-4">
              {settingsError && (
                <p className="text-xs text-[#E22322] bg-red-50 border border-red-200 rounded-md px-3 py-2">
                  {settingsError}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Domyślny e-mail do powiadomienia o akceptacji (prośba o nr SAP)
                </label>
                <input
                  type="email"
                  maxLength={160}
                  placeholder="zamowienia@firma.pl"
                  value={settingsDraft.bossEmail}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, bossEmail: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Link do portalu Hikvision
                </label>
                <input
                  type="url"
                  maxLength={300}
                  placeholder="https://partner.hikvision.com"
                  value={settingsDraft.hikPortalUrl}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, hikPortalUrl: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Przypomnienie o sprawdzeniu Hika (co ile godzin)
                </label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={settingsDraft.reminderIntervalHours}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      reminderIntervalHours: Number(e.target.value) || 4,
                    }))
                  }
                  className="w-28 px-3 py-2 text-xs font-mono tabular-nums border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="pt-3 border-t border-[#E4E5E7] space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#4B5563]">
                    Powiadomienia w przeglądarce:{' '}
                    <strong className="text-[#1D1E20]">
                      {notifPermission === 'granted'
                        ? 'Włączone'
                        : notifPermission === 'denied'
                          ? 'Zablokowane'
                          : notifPermission === 'unsupported'
                            ? 'Nieobsługiwane'
                            : 'Wyłączone'}
                    </strong>
                  </span>
                  {notifPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void handleRequestNotifications()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      Włącz
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#4B5563]">Kopia zapasowa listy zamówień</span>
                  <button
                    type="button"
                    onClick={() => exportHikvisionBackupJson(orders, settings)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    Pobierz JSON
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E5E7]">
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-[#374151] border border-[#D4D6DA] rounded-md hover:bg-[#F6F6F7] cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {savingSettings ? 'Zapisywanie...' : 'Zapisz'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
