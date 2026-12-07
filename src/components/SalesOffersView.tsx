import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkPlus,
  Building2,
  Calculator,
  Check,
  ClipboardPaste,
  Columns2,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  List,
  Loader2,
  Mail,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompanyRecord,
  CompanyRecordFormData,
  CompanySite,
  OfferCatalogItem,
  OfferCatalogItemFormData,
  ParsedSalesOfferResult,
  SalesOffer,
  SalesOfferEquipmentItem,
  SalesOfferFormData,
  SalesOfferPrivateMargins,
  SalesOfferPrivatePricing,
  SalesOfferStatus,
} from '../types/admin';
import {
  buildEmptySalesOfferForm,
  buildOfferCsvExport,
  computeSalesOfferTotals,
  DEFAULT_OFFER_CATEGORIES,
  findMatchingCatalogItem,
  formatOfferPln,
  generateEquipmentRowId,
  getOfferStatusMeta,
  mergeOfferPrivateData,
  parsePastedEquipmentRows,
  roundMoney,
  syncEquipmentWithCatalog,
} from '../utils/offerUtils';
import { resolveCompanyIdByName } from '../utils/companyMetrics';
import { authorizedFetch } from '../services/apiClient';
import { SalesOfferPrintDocument } from './SalesOfferPrintDocument';
import { SalesOfferRowMenu } from './SalesOfferRowMenu';

export type SalesSubView = 'all' | 'draft' | 'sent' | 'accepted' | 'catalog';

interface SalesOffersViewProps {
  canViewOffersPricing?: boolean;
  canViewOffersMargins?: boolean;
  canViewMargins?: boolean;
  canCreateOffers?: boolean;
  canEditOffers?: boolean;
  canExportOffers?: boolean;
  canEditAcceptedOffers?: boolean;
  canManageCatalog?: boolean;
  canDeleteRecords?: boolean;
  isAdmin?: boolean;
  currentUserUid?: string;
  offers: SalesOffer[];
  catalog: OfferCatalogItem[];
  companies: CompanyRecord[];
  loading: boolean;
  loadingCatalog: boolean;
  activeSubView: SalesSubView;
  onChangeSubView: (view: SalesSubView) => void;
  defaultEmployeeName: string;
  externalCreateTrigger: number;
  externalCatalogCreateTrigger?: number;
  prefillCompanySite?: {
    company: CompanyRecord;
    site?: CompanySite;
    trigger: number;
  } | null;
  onLoadOfferPricing?: (offerId: string) => Promise<SalesOfferPrivatePricing | null>;
  onLoadOfferMargins?: (offerId: string) => Promise<SalesOfferPrivateMargins | null>;
  onCreateOffer: (data: SalesOfferFormData) => Promise<string>;
  onUpdateOffer: (offerId: string, data: SalesOfferFormData) => Promise<void>;
  onUpdateOfferStatus: (offerId: string, status: SalesOfferStatus) => Promise<void>;
  onDuplicateRevision: (offer: SalesOffer, revisionDescription?: string) => Promise<string>;
  onDeleteOffer: (offerId: string) => Promise<void>;
  onSeedSampleOffer: () => Promise<string>;
  onCreateCatalogItem: (data: OfferCatalogItemFormData) => Promise<string>;
  onUpdateCatalogItem: (itemId: string, data: OfferCatalogItemFormData) => Promise<void>;
  onDeleteCatalogItem: (itemId: string) => Promise<void>;
  onSaveCompanyToDirectory?: (data: CompanyRecordFormData) => Promise<string>;
  onOpenCompaniesDirectory?: () => void;
  onSendOfferEmail: (offer: SalesOffer) => void;
  onConvertToHikvisionOrder?: (offer: SalesOffer) => Promise<void>;
  onToast: (text: string, tone?: 'info' | 'error') => void;
}

const INSTALLATION_PRESETS = [
  'Telewizja dozorowa CCTV IP',
  'Kontrola dostępu (KD)',
  'System SSWiN / Alarmowy',
  'Wideodomofon IP',
  'Sieć LAN / Switch PoE',
  'Integracja systemów bezpieczeństwa',
];

const SINGLE_FIELD_OFFER_EXAMPLE = `Firma: Szkoła Podstawowa nr 3 (NIP 113-224-55-10), ul. Szkolna 12, 03-735 Warszawa, biuro@sp3-edu.pl
Obiekt: Budynek główny i boisko – modernizacja CCTV
Instalacja: Telewizja dozorowa CCTV IP, system Hikvision
Ważność oferty: 21 dni
Uwaga do rewizji: Wycena na podstawie ustaleń z wizji lokalnej

Wybrane produkty (dobór handlowca):
- 1 szt. DS-7732NXI-I4/S (cena 2690 zł netto)
- 1 szt. ST6000VX001 6TB (cena 720 zł)
- 6 szt. DS-2CD1143G2-LIU po 375 zł
- 2 szt. DS-2CD2047G2H-LIU po 580 zł
- 2 szt. DS-1260ZJ po 90 zł
- 1 szt. DS-3E1318P-EI (cena 1050 zł)

Koszty dodatkowe netto:
- Materiały instalacyjne (okablowanie UTP, korytka): 1450 zł
- Ułożenie okablowania: 2200 zł
- Montaż urządzeń i podłączenia: 2600 zł
- Uruchomienie i konfiguracja: 950 zł
- Szkolenie obsługi: 350 zł
- Dokumentacja powykonawcza: 450 zł`;

function formatCompanyB2BDetails(company: CompanyRecord): string {
  return [company.nip ? `NIP: ${company.nip}` : '', company.companyAddress || '']
    .filter(Boolean)
    .join('\n');
}

export function SalesOffersView({
  canViewOffersPricing = false,
  canViewOffersMargins,
  canViewMargins = false,
  canCreateOffers = true,
  canEditOffers = true,
  canExportOffers = true,
  canEditAcceptedOffers,
  canManageCatalog = true,
  canDeleteRecords = true,
  isAdmin = false,
  currentUserUid = '',
  offers,
  catalog,
  companies,
  loading,
  loadingCatalog,
  activeSubView,
  onChangeSubView,
  defaultEmployeeName,
  externalCreateTrigger,
  externalCatalogCreateTrigger = 0,
  prefillCompanySite,
  onLoadOfferPricing,
  onLoadOfferMargins,
  onCreateOffer,
  onUpdateOffer,
  onUpdateOfferStatus,
  onDuplicateRevision,
  onDeleteOffer,
  onSeedSampleOffer,
  onCreateCatalogItem,
  onUpdateCatalogItem,
  onDeleteCatalogItem,
  onSaveCompanyToDirectory,
  onOpenCompaniesDirectory,
  onSendOfferEmail,
  onConvertToHikvisionOrder,
  onToast,
}: SalesOffersViewProps) {
  const allowPricing = Boolean(canViewOffersPricing);
  const allowMargins = Boolean(canViewOffersMargins ?? canViewMargins);
  const allowComputedMargin = allowPricing && allowMargins;
  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<'form' | 'split' | 'preview'>('form');
  const [form, setForm] = useState<SalesOfferFormData>(() =>
    buildEmptySalesOfferForm([], defaultEmployeeName)
  );
  const [saving, setSaving] = useState(false);
  const [showInternalMargin, setShowInternalMargin] = useState(false);
  const [showLineTotalsOnPrint, setShowLineTotalsOnPrint] = useState(false);

  // Quick print preview modal from list view
  const [previewOffer, setPreviewOffer] = useState<SalesOffer | null>(null);

  // Catalog picker inside Offer Editor
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [catalogPickerSearch, setCatalogPickerSearch] = useState('');

  // Excel paste modal inside Offer Editor
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteCategory, setPasteCategory] = useState(DEFAULT_OFFER_CATEGORIES[2]);

  // Global price adjustment popover
  const [priceAdjustPct, setPriceAdjustPct] = useState('');

  // List filters & confirmations
  const [searchQuery, setSearchQuery] = useState('');
  const [busyOfferId, setBusyOfferId] = useState<string | null>(null);
  const [seedingSample, setSeedingSample] = useState(false);

  // Catalog management state
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [viewingCatalogItem, setViewingCatalogItem] = useState<OfferCatalogItem | null>(null);
  const [editingCatalogId, setEditingCatalogId] = useState<string | null>(null);
  const [catalogForm, setCatalogForm] = useState<OfferCatalogItemFormData>({
    category: DEFAULT_OFFER_CATEGORIES[0],
    symbol: '',
    description: '',
    unitPriceNet: 0,
    manufacturer: 'Hikvision',
  });
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [confirmDeleteCatalogId, setConfirmDeleteCatalogId] = useState<string | null>(null);

  // Single-field loose device input (Katalog urządzeń + Catalog Modal + Offer Editor Section 2)
  const [quickCatalogText, setQuickCatalogText] = useState('');
  const [quickCatalogParsing, setQuickCatalogParsing] = useState(false);
  const [quickCatalogError, setQuickCatalogError] = useState<string | null>(null);
  const [quickCatalogDrafts, setQuickCatalogDrafts] = useState<
    Array<OfferCatalogItemFormData & { draftId: string }>
  >([]);
  const [savingQuickCatalog, setSavingQuickCatalog] = useState(false);

  const [modalQuickText, setModalQuickText] = useState('');
  const [modalQuickParsing, setModalQuickParsing] = useState(false);
  const [modalQuickError, setModalQuickError] = useState<string | null>(null);

  const [quickRowOpen, setQuickRowOpen] = useState(false);
  const [quickRowText, setQuickRowText] = useState('');
  const [quickRowParsing, setQuickRowParsing] = useState(false);
  const [quickRowError, setQuickRowError] = useState<string | null>(null);
  const [quickRowAlsoSaveCatalog, setQuickRowAlsoSaveCatalog] = useState(false);

  // Single-field AI -> PDF autofill modal state
  const [aiBriefModalOpen, setAiBriefModalOpen] = useState(false);
  const [aiBriefText, setAiBriefText] = useState('');
  const [aiSelectedCompanyId, setAiSelectedCompanyId] = useState('');
  const [aiSelectedSiteId, setAiSelectedSiteId] = useState('');
  const [aiOpenPreviewImmediately, setAiOpenPreviewImmediately] = useState(true);
  const [aiParsing, setAiParsing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiFeedback, setAiFeedback] = useState<{
    detectedSummary: string[];
    missingHints: string[];
  } | null>(null);

  // B2B Directory picker state inside Offer Editor Section 1
  const [editorSelectedCompanyId, setEditorSelectedCompanyId] = useState('');
  const [editorSelectedSiteId, setEditorSelectedSiteId] = useState('');
  const [savingCompanyToDir, setSavingCompanyToDir] = useState(false);

  const activeCompanies = useMemo(
    () => companies.filter((c) => c.active !== false),
    [companies]
  );

  const showInternalMarginEffective = allowMargins && showInternalMargin;

  const openNewOfferEditor = () => {
    if (!canCreateOffers) {
      onToast('Brak uprawnień do tworzenia nowych ofert handlowych.', 'error');
      return;
    }
    setEditingOfferId(null);
    setForm(buildEmptySalesOfferForm(offers, defaultEmployeeName));
    setEditorSelectedCompanyId('');
    setEditorSelectedSiteId('');
    setAiFeedback(null);
    setEditorMode('form');
    setEditorOpen(true);
  };

  useEffect(() => {
    if (externalCreateTrigger > 0 && canCreateOffers) {
      openNewOfferEditor();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateTrigger, canCreateOffers]);

  const allowEditAccepted = canEditAcceptedOffers ?? isAdmin;

  useEffect(() => {
    if (externalCatalogCreateTrigger > 0 && canManageCatalog) {
      openNewCatalogModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCatalogCreateTrigger, canManageCatalog]);

  useEffect(() => {
    if (!viewingCatalogItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewingCatalogItem(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewingCatalogItem]);

  useEffect(() => {
    if (!prefillCompanySite || prefillCompanySite.trigger <= 0) return;
    const { company, site } = prefillCompanySite;
    const base = buildEmptySalesOfferForm(offers, defaultEmployeeName);
    setEditingOfferId(null);
    setForm({
      ...base,
      companyId: company.id,
      clientName: company.companyName,
      clientDetails: formatCompanyB2BDetails(company),
      clientEmail: company.functionalEmail || '',
      siteName: site
        ? `${site.name}${site.address ? ` — ${site.address}` : ''}`
        : company.sites[0]
          ? `${company.sites[0].name}${company.sites[0].address ? ` — ${company.sites[0].address}` : ''}`
          : '',
      systemName: site?.systemScope || base.systemName,
    });
    setEditorSelectedCompanyId(company.id);
    setEditorSelectedSiteId(site?.id || company.sites[0]?.id || '');
    setAiFeedback(null);
    setEditorMode('form');
    setEditorOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillCompanySite?.trigger]);

  const hydrateOfferRecord = async (offer: SalesOffer): Promise<SalesOffer> => {
    const [pricingDoc, marginsDoc] = await Promise.all([
      allowPricing && onLoadOfferPricing ? onLoadOfferPricing(offer.id) : Promise.resolve(null),
      allowMargins && onLoadOfferMargins ? onLoadOfferMargins(offer.id) : Promise.resolve(null),
    ]);
    return mergeOfferPrivateData(offer, pricingDoc, marginsDoc, {
      canViewPricing: allowPricing,
      canViewMargins: allowMargins,
    });
  };

  const openPreviewOffer = (offer: SalesOffer) => {
    setPreviewOffer(offer);
    if ((allowPricing && onLoadOfferPricing) || (allowMargins && onLoadOfferMargins)) {
      void hydrateOfferRecord(offer).then((hydrated) => {
        setPreviewOffer((prev) => (prev && prev.id === offer.id ? hydrated : prev));
      });
    }
  };

  const openEditOfferEditor = (
    offer: SalesOffer,
    initialMode: 'form' | 'split' | 'preview' = 'form'
  ) => {
    const resolvedCompanyId =
      offer.companyId || resolveCompanyIdByName(offer.clientName, companies) || '';
    const safeMode =
      !canEditOffers && initialMode === 'form' ? 'preview' : initialMode;
    setEditingOfferId(offer.id);
    setForm({
      refNumber: offer.refNumber,
      revisionNumber: offer.revisionNumber,
      revisionDescription: offer.revisionDescription,
      documentDate: offer.documentDate,
      validDays: offer.validDays,
      status: offer.status,
      pricingStatus: offer.pricingStatus,
      pricingStatusNote: offer.pricingStatusNote,
      companyId: resolvedCompanyId || undefined,
      clientName: offer.clientName,
      clientDetails: offer.clientDetails,
      clientEmail: offer.clientEmail,
      siteName: offer.siteName,
      installationType: offer.installationType,
      systemName: offer.systemName,
      manufacturerCountry: offer.manufacturerCountry,
      preparedBy: offer.preparedBy,
      installationMaterialsNet: allowPricing ? offer.installationMaterialsNet : 0,
      cablingWorkNet: allowPricing ? offer.cablingWorkNet : 0,
      mountingWorkNet: allowPricing ? offer.mountingWorkNet : 0,
      commissioningWorkNet: allowPricing ? offer.commissioningWorkNet : 0,
      trainingNet: allowPricing ? offer.trainingNet : 0,
      designDocsNet: allowPricing ? offer.designDocsNet : 0,
      asBuiltDocsNet: allowPricing ? offer.asBuiltDocsNet : 0,
      equipmentItems: (offer.equipmentItems || []).map((i) => ({
        ...i,
        unitPriceNet: allowPricing ? i.unitPriceNet : 0,
        purchasePriceNet: allowMargins ? i.purchasePriceNet : undefined,
      })),
      commercialTerms: offer.commercialTerms,
      internalNotes: offer.internalNotes,
    });
    setEditorSelectedCompanyId(resolvedCompanyId);
    setEditorSelectedSiteId('');
    setAiFeedback(null);
    setEditorMode(safeMode);
    setEditorOpen(true);

    if ((allowPricing && onLoadOfferPricing) || (allowMargins && onLoadOfferMargins)) {
      void hydrateOfferRecord(offer).then((hydrated) => {
        setForm((prev) => {
          if (prev.refNumber !== offer.refNumber) return prev;
          return {
            ...prev,
            pricingStatus: hydrated.pricingStatus ?? prev.pricingStatus,
            pricingStatusNote: hydrated.pricingStatusNote ?? prev.pricingStatusNote,
            installationMaterialsNet: allowPricing
              ? hydrated.installationMaterialsNet
              : 0,
            cablingWorkNet: allowPricing ? hydrated.cablingWorkNet : 0,
            mountingWorkNet: allowPricing ? hydrated.mountingWorkNet : 0,
            commissioningWorkNet: allowPricing ? hydrated.commissioningWorkNet : 0,
            trainingNet: allowPricing ? hydrated.trainingNet : 0,
            designDocsNet: allowPricing ? hydrated.designDocsNet : 0,
            asBuiltDocsNet: allowPricing ? hydrated.asBuiltDocsNet : 0,
            equipmentItems: prev.equipmentItems.map((row) => {
              const matchedHydrated = hydrated.equipmentItems.find((h) => h.id === row.id);
              if (!matchedHydrated) return row;
              return {
                ...row,
                unitPriceNet: allowPricing ? matchedHydrated.unitPriceNet : 0,
                purchasePriceNet: allowMargins ? matchedHydrated.purchasePriceNet : undefined,
              };
            }),
          };
        });
      });
    }
  };

  const editingOfferObj = useMemo(
    () => (editingOfferId ? offers.find((o) => o.id === editingOfferId) || null : null),
    [editingOfferId, offers]
  );
  const isAcceptedLocked = Boolean(
    editingOfferObj && editingOfferObj.status === 'accepted' && !allowEditAccepted
  );
  const canSaveActiveOffer = editingOfferId
    ? canEditOffers && !isAcceptedLocked
    : canCreateOffers;

  const editorTotals = useMemo(() => computeSalesOfferTotals(form), [form]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_OFFER_CATEGORIES);
    catalog.forEach((c) => c.category && set.add(c.category));
    form.equipmentItems.forEach((i) => i.category && set.add(i.category));
    return Array.from(set);
  }, [catalog, form.equipmentItems]);

  // KPI metrics
  const kpi = useMemo(() => {
    const pipelineNet = offers
      .filter((o) => o.status === 'draft' || o.status === 'sent')
      .reduce((sum, o) => sum + (o.totalNet || 0), 0);
    const acceptedOffers = offers.filter((o) => o.status === 'accepted');
    const acceptedNet = acceptedOffers.reduce((sum, o) => sum + (o.totalNet || 0), 0);
    const sentCount = offers.filter((o) => o.status === 'sent').length;
    const draftCount = offers.filter((o) => o.status === 'draft').length;
    return {
      pipelineNet,
      acceptedNet,
      acceptedCount: acceptedOffers.length,
      sentCount,
      draftCount,
    };
  }, [offers]);

  const filteredOffers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return offers.filter((o) => {
      if (activeSubView === 'draft' && o.status !== 'draft') return false;
      if (activeSubView === 'sent' && o.status !== 'sent') return false;
      if (activeSubView === 'accepted' && o.status !== 'accepted') return false;
      if (!q) return true;
      return (
        o.refNumber.toLowerCase().includes(q) ||
        o.clientName.toLowerCase().includes(q) ||
        o.siteName.toLowerCase().includes(q) ||
        o.systemName.toLowerCase().includes(q) ||
        o.preparedBy.toLowerCase().includes(q)
      );
    });
  }, [offers, activeSubView, searchQuery]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.category.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.manufacturer.toLowerCase().includes(q)
    );
  }, [catalog, catalogSearch]);

  const filteredPickerCatalog = useMemo(() => {
    const q = catalogPickerSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.category.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
    );
  }, [catalog, catalogPickerSearch]);

  // Equipment manipulation handlers
  const handleAddEmptyRow = (category?: string) => {
    const fallbackCategory =
      category ||
      form.equipmentItems[form.equipmentItems.length - 1]?.category ||
      DEFAULT_OFFER_CATEGORIES[0];
    setForm((prev) => ({
      ...prev,
      equipmentItems: [
        ...prev.equipmentItems,
        {
          id: generateEquipmentRowId(),
          category: fallbackCategory,
          description: '',
          symbol: '',
          quantity: 1,
          unitPriceNet: 0,
        },
      ],
    }));
  };

  const handleAddFromCatalog = (catItem: OfferCatalogItem) => {
    setForm((prev) => ({
      ...prev,
      equipmentItems: [
        ...prev.equipmentItems,
        {
          id: generateEquipmentRowId(),
          category: catItem.category,
          description: catItem.description,
          symbol: catItem.symbol,
          quantity: 1,
          unitPriceNet: allowPricing ? catItem.unitPriceNet : 0,
        },
      ],
    }));
    onToast(`Dodano do oferty: ${catItem.symbol}`);
  };

  const handleUpdateEquipmentRow = (
    rowId: string,
    patch: Partial<SalesOfferEquipmentItem>
  ) => {
    setForm((prev) => ({
      ...prev,
      equipmentItems: prev.equipmentItems.map((row) =>
        row.id === rowId ? { ...row, ...patch } : row
      ),
    }));
  };

  /**
   * When the sales rep types or picks a product symbol from the catalog autocomplete,
   * automatically pull the unit price (if permitted & currently 0), full description (if empty), and category.
   */
  const handleSymbolChangeWithAutoPrice = (row: SalesOfferEquipmentItem, nextSymbol: string) => {
    const patch: Partial<SalesOfferEquipmentItem> = { symbol: nextSymbol };
    const matched = findMatchingCatalogItem({ symbol: nextSymbol, description: '' }, catalog);

    if (matched) {
      if (allowPricing && (!row.unitPriceNet || row.unitPriceNet <= 0)) {
        patch.unitPriceNet = roundMoney(matched.unitPriceNet);
      }
      if (!row.description.trim()) {
        patch.description = matched.description;
      }
      if (!row.category.trim() || row.category === DEFAULT_OFFER_CATEGORIES[0]) {
        patch.category = matched.category;
      }
    }

    handleUpdateEquipmentRow(row.id, patch);
  };

  const handleApplyCatalogPriceToRow = (rowId: string, matched: OfferCatalogItem) => {
    if (!allowPricing) return;
    setForm((prev) => ({
      ...prev,
      equipmentItems: prev.equipmentItems.map((row) =>
        row.id === rowId
          ? {
              ...row,
              symbol: row.symbol.trim() || matched.symbol,
              category: row.category.trim() || matched.category,
              description: row.description.trim() || matched.description,
              unitPriceNet: roundMoney(matched.unitPriceNet),
            }
          : row
      ),
    }));
    onToast(`Pobrano cenę katalogową dla ${matched.symbol}: ${formatOfferPln(matched.unitPriceNet)}.`);
  };

  const handleSyncAllPricesFromCatalog = (overwriteExistingPrices = false) => {
    if (!allowPricing) return;
    if (form.equipmentItems.length === 0) {
      onToast('Dodaj najpierw pozycje do zestawienia urządzeń.', 'error');
      return;
    }
    const synced = syncEquipmentWithCatalog(form.equipmentItems, catalog, {
      overwriteExistingPrices,
      overwriteDescriptions: false,
    });

    if (synced.pricedCount === 0 && synced.enrichedDescriptionCount === 0) {
      if (!overwriteExistingPrices && synced.matchedCount > 0) {
        // Check if any matched items have a different catalog price
        const diffCount = form.equipmentItems.filter((row) => {
          const m = findMatchingCatalogItem(row, catalog);
          return m && m.unitPriceNet > 0 && Math.abs(row.unitPriceNet - m.unitPriceNet) > 0.005;
        }).length;
        if (diffCount > 0) {
          const resynced = syncEquipmentWithCatalog(form.equipmentItems, catalog, {
            overwriteExistingPrices: true,
            overwriteDescriptions: false,
          });
          setForm((prev) => ({ ...prev, equipmentItems: resynced.items }));
          onToast(
            `Zaktualizowano ${resynced.pricedCount} cen(y) zgodnie z aktualnym katalogiem urządzeń ADD.`
          );
          return;
        }
      }
      onToast(
        synced.matchedCount > 0
          ? 'Wszystkie dopasowane pozycje mają już aktualne ceny z katalogu ADD.'
          : 'Nie znaleziono pasujących symboli w katalogu urządzeń ADD.'
      );
      return;
    }

    setForm((prev) => ({ ...prev, equipmentItems: synced.items }));
    const parts: string[] = [];
    if (synced.pricedCount > 0) parts.push(`uzupełniono ceny: ${synced.pricedCount}`);
    if (synced.enrichedDescriptionCount > 0)
      parts.push(`uzupełniono opisy: ${synced.enrichedDescriptionCount}`);
    onToast(`Katalog ADD — ${parts.join(', ')}.`);
  };

  const handleRemoveEquipmentRow = (rowId: string) => {
    setForm((prev) => ({
      ...prev,
      equipmentItems: prev.equipmentItems.filter((row) => row.id !== rowId),
    }));
  };

  const handleMoveEquipmentRow = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= form.equipmentItems.length) return;
    setForm((prev) => {
      const next = [...prev.equipmentItems];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, equipmentItems: next };
    });
  };

  const handleDuplicateEquipmentRow = (row: SalesOfferEquipmentItem) => {
    setForm((prev) => ({
      ...prev,
      equipmentItems: [
        ...prev.equipmentItems,
        { ...row, id: generateEquipmentRowId() },
      ],
    }));
  };

  const handleSaveRowToCatalog = async (row: SalesOfferEquipmentItem) => {
    if (!row.symbol.trim() || !row.description.trim()) {
      onToast('Uzupełnij symbol i opis pozycji, aby zapisać ją w katalogu.', 'error');
      return;
    }
    try {
      await onCreateCatalogItem({
        category: row.category || DEFAULT_OFFER_CATEGORIES[0],
        symbol: row.symbol.trim(),
        description: row.description.trim(),
        unitPriceNet: roundMoney(row.unitPriceNet),
        manufacturer: form.systemName || 'Hikvision',
      });
      onToast(`Zapisano ${row.symbol} w katalogu urządzeń ADD.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się zapisać pozycji w katalogu.', 'error');
    }
  };

  const handleApplyPercentAdjustment = () => {
    if (!allowPricing) return;
    const pct = Number(priceAdjustPct.replace(',', '.'));
    if (!Number.isFinite(pct) || pct === 0) {
      onToast('Wpisz wartość procentową (np. 15 dla +15% lub -5 dla rabatu 5%).', 'error');
      return;
    }
    const factor = 1 + pct / 100;
    if (factor <= 0) {
      onToast('Rabat nie może obniżyć cen poniżej zera.', 'error');
      return;
    }
    setForm((prev) => ({
      ...prev,
      equipmentItems: prev.equipmentItems.map((row) => ({
        ...row,
        unitPriceNet: roundMoney(row.unitPriceNet * factor),
      })),
    }));
    setPriceAdjustPct('');
    onToast(`Zastosowano korektę cen urządzeń: ${pct > 0 ? `+${pct}%` : `${pct}%`}.`);
  };

  const handleImportPastedRows = () => {
    const rawParsed = parsePastedEquipmentRows(pasteText, pasteCategory, catalog);
    if (rawParsed.length === 0) {
      onToast(
        'Nie wykryto wierszy. Wklej kolumny z Excela (np. Symbol [TAB] Ilość lub Opis [TAB] Symbol [TAB] Ilość [TAB] Cena).',
        'error'
      );
      return;
    }
    const synced = syncEquipmentWithCatalog(rawParsed, catalog, {
      overwriteExistingPrices: false,
      overwriteDescriptions: false,
    });
    const sanitizedItems = synced.items.map((item) => ({
      ...item,
      unitPriceNet: allowPricing ? item.unitPriceNet : 0,
    }));
    setForm((prev) => ({
      ...prev,
      equipmentItems: [...prev.equipmentItems, ...sanitizedItems].slice(0, 150),
    }));
    setPasteText('');
    setPasteModalOpen(false);
    onToast(
      allowPricing && synced.pricedCount > 0
        ? `Zaimportowano ${sanitizedItems.length} poz. z Excela (automatycznie pobrano ${synced.pricedCount} cen z katalogu ADD).`
        : `Zaimportowano ${sanitizedItems.length} pozycji sprzętowych z Excela.`
    );
  };

  const handleSaveOffer = async (switchToPreview = false) => {
    if (!canSaveActiveOffer) {
      onToast(
        isAcceptedLocked
          ? 'Zaakceptowana oferta jest zablokowana do edycji. Utwórz nową rewizję, aby wprowadzić zmiany.'
          : 'Brak uprawnień do zapisu tej oferty.',
        'error'
      );
      return;
    }
    if (!form.clientName.trim()) {
      onToast('Podaj nazwę klienta w polu „Oferta dla”.', 'error');
      return;
    }
    const payload: SalesOfferFormData = {
      ...form,
      companyId:
        form.companyId ||
        editorSelectedCompanyId ||
        resolveCompanyIdByName(form.clientName, companies) ||
        undefined,
    };
    setSaving(true);
    try {
      if (editingOfferId) {
        await onUpdateOffer(editingOfferId, payload);
        onToast(`Zapisano zmiany w ofercie ${payload.refNumber}.`);
      } else {
        const newId = await onCreateOffer(payload);
        setEditingOfferId(newId);
        onToast(`Utworzono ofertę ${payload.refNumber}.`);
      }
      if (switchToPreview) {
        setEditorMode('preview');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Błąd zapisu oferty.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRevisionFromOffer = async (offer: SalesOffer) => {
    if (!canCreateOffers) {
      onToast('Brak uprawnień do tworzenia nowej rewizji oferty.', 'error');
      return;
    }
    setBusyOfferId(offer.id);
    try {
      const hydrated = await hydrateOfferRecord(offer);
      const newId = await onDuplicateRevision(hydrated);
      onToast(`Utworzono nową rewizję na bazie ${offer.refNumber}.`);
      const nextRevNum = Math.min(99, (offer.revisionNumber || 1) + 1);
      const baseRef = offer.refNumber.replace(/_v\d+$/i, '');
      const resolvedCompanyId =
        offer.companyId || resolveCompanyIdByName(offer.clientName, companies) || '';
      setEditingOfferId(newId);
      setEditorSelectedCompanyId(resolvedCompanyId);
      setForm({
        refNumber: `${baseRef}_v${nextRevNum}`,
        revisionNumber: nextRevNum,
        revisionDescription: `Aktualizacja na podstawie oferty ${offer.refNumber}`,
        documentDate: new Date().toISOString().slice(0, 10),
        validDays: offer.validDays,
        status: 'draft',
        pricingStatus: allowPricing ? hydrated.pricingStatus : 'pending_repricing',
        pricingStatusNote: allowPricing
          ? hydrated.pricingStatusNote
          : 'Rewizja utworzona bez uprawnień do wyceny — wymaga uzupełnienia cen sprzedaży.',
        companyId: resolvedCompanyId || undefined,
        clientName: hydrated.clientName,
        clientDetails: hydrated.clientDetails,
        clientEmail: hydrated.clientEmail,
        siteName: hydrated.siteName,
        installationType: hydrated.installationType,
        systemName: hydrated.systemName,
        manufacturerCountry: hydrated.manufacturerCountry,
        preparedBy: hydrated.preparedBy || defaultEmployeeName,
        installationMaterialsNet: allowPricing ? hydrated.installationMaterialsNet : 0,
        cablingWorkNet: allowPricing ? hydrated.cablingWorkNet : 0,
        mountingWorkNet: allowPricing ? hydrated.mountingWorkNet : 0,
        commissioningWorkNet: allowPricing ? hydrated.commissioningWorkNet : 0,
        trainingNet: allowPricing ? hydrated.trainingNet : 0,
        designDocsNet: allowPricing ? hydrated.designDocsNet : 0,
        asBuiltDocsNet: allowPricing ? hydrated.asBuiltDocsNet : 0,
        equipmentItems: (hydrated.equipmentItems || []).map((i) => ({
          ...i,
          id: generateEquipmentRowId(),
          unitPriceNet: allowPricing ? i.unitPriceNet : 0,
          purchasePriceNet: allowMargins ? i.purchasePriceNet : undefined,
        })),
        commercialTerms: hydrated.commercialTerms,
        internalNotes: hydrated.internalNotes,
      });
      setEditorMode('form');
      setEditorOpen(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Nie udało się utworzyć rewizji.', 'error');
    } finally {
      setBusyOfferId(null);
    }
  };

  const handleExportCsv = async (offer: SalesOffer | SalesOfferFormData) => {
    if (!canExportOffers) {
      onToast('Brak uprawnień do eksportu ofert CSV.', 'error');
      return;
    }
    if (offer.pricingStatus === 'pending_repricing') {
      onToast('Przed eksportem przelicz ofertę', 'error');
      return;
    }
    let resolvedSource: SalesOffer | SalesOfferFormData = offer;
    if (allowPricing && onLoadOfferPricing && 'id' in offer && offer.id) {
      const pricingDoc = await onLoadOfferPricing(offer.id);
      resolvedSource = mergeOfferPrivateData(offer, pricingDoc, null, {
        canViewPricing: true,
        canViewMargins: false,
      });
    }
    if (resolvedSource.pricingStatus === 'pending_repricing') {
      onToast('Przed eksportem przelicz ofertę', 'error');
      return;
    }
    const totals = computeSalesOfferTotals(resolvedSource);
    const fullOffer: SalesOffer = {
      id: 'export',
      ownerId: '',
      equipmentTotalNet: allowPricing ? totals.equipmentTotalNet : 0,
      totalNet: allowPricing ? totals.totalNet : 0,
      ...resolvedSource,
    };
    const csv = buildOfferCsvExport(fullOffer, { canViewPricing: allowPricing });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Oferta_ADD_${(offer.refNumber || 'draft').replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Wyeksportowano ofertę ${offer.refNumber} do pliku CSV (Excel).`);
  };

  const handlePrintOffer = () => {
    window.print();
  };

  const handleSeedDemo = async () => {
    setSeedingSample(true);
    try {
      await onSeedSampleOffer();
      onToast('Dodano przykładową ofertę CCTV Hikvision w standardzie ADD.');
    } catch {
      onToast('Nie udało się utworzyć przykładowej oferty.', 'error');
    } finally {
      setSeedingSample(false);
    }
  };

  // Catalog CRUD handlers
  const openNewCatalogModal = () => {
    setEditingCatalogId(null);
    setCatalogForm({
      category: DEFAULT_OFFER_CATEGORIES[0],
      symbol: '',
      description: '',
      unitPriceNet: 0,
      manufacturer: 'Hikvision',
    });
    setModalQuickText('');
    setModalQuickError(null);
    setCatalogModalOpen(true);
  };

  const openEditCatalogModal = (item: OfferCatalogItem) => {
    setEditingCatalogId(item.id);
    setCatalogForm({
      category: item.category,
      symbol: item.symbol,
      description: item.description,
      unitPriceNet: allowPricing ? item.unitPriceNet : 0,
      manufacturer: item.manufacturer,
    });
    setModalQuickText('');
    setModalQuickError(null);
    setCatalogModalOpen(true);
  };

  const handleSaveCatalogItem = async () => {
    if (!canManageCatalog) {
      onToast('Brak uprawnień do zarządzania katalogiem urządzeń.', 'error');
      return;
    }
    setSavingCatalog(true);
    try {
      if (editingCatalogId) {
        await onUpdateCatalogItem(editingCatalogId, catalogForm);
        onToast(`Zaktualizowano pozycję katalogową ${catalogForm.symbol}.`);
      } else {
        await onCreateCatalogItem(catalogForm);
        onToast(`Dodano ${catalogForm.symbol} do katalogu urządzeń.`);
      }
      setCatalogModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Błąd zapisu pozycji katalogowej.', 'error');
    } finally {
      setSavingCatalog(false);
    }
  };

  interface ParsedLooseDevice {
    category: string;
    symbol: string;
    manufacturer: string;
    unitPriceNet: number;
    quantity: number;
    description: string;
  }

  const parseLooseDevicesRequest = async (rawText: string): Promise<ParsedLooseDevice[]> => {
    const response = await authorizedFetch('/api/sales/parse-catalog-item', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText,
        categories: availableCategories,
      }),
    });
    const payload = await response.json();
    if (!response.ok || !payload?.ok || !Array.isArray(payload.items)) {
      throw new Error(
        payload?.error || 'Nie udało się rozpoznać urządzenia z podanego tekstu.'
      );
    }
    return payload.items as ParsedLooseDevice[];
  };

  const handleParseQuickCatalog = async () => {
    const trimmed = quickCatalogText.trim();
    if (trimmed.length < 3) {
      setQuickCatalogError(
        'Wpisz lub wklej luźny opis urządzenia (np. symbol, nazwę, parametry lub cenę).'
      );
      return;
    }

    setQuickCatalogParsing(true);
    setQuickCatalogError(null);
    try {
      const items = await parseLooseDevicesRequest(trimmed);
      setQuickCatalogDrafts(
        items.map((item) => ({
          draftId: generateEquipmentRowId(),
          category: item.category || DEFAULT_OFFER_CATEGORIES[0],
          symbol: item.symbol || '',
          manufacturer: item.manufacturer || '',
          unitPriceNet: allowPricing ? roundMoney(item.unitPriceNet || 0) : 0,
          description: item.description || '',
        }))
      );
      onToast(
        items.length === 1
          ? `Rozpoznano urządzenie ${items[0].symbol || 'z opisu'}. Sprawdź dane i zapisz w katalogu.`
          : `Rozpoznano ${items.length} urządzeń. Sprawdź pola i zapisz w katalogu.`
      );
    } catch (err) {
      setQuickCatalogError(
        err instanceof Error ? err.message : 'Nie udało się przetworzyć opisu urządzenia.'
      );
    } finally {
      setQuickCatalogParsing(false);
    }
  };

  const handleUpdateQuickCatalogDraft = (
    draftId: string,
    patch: Partial<OfferCatalogItemFormData>
  ) => {
    setQuickCatalogDrafts((prev) =>
      prev.map((d) => (d.draftId === draftId ? { ...d, ...patch } : d))
    );
  };

  const handleSaveQuickCatalogDrafts = async () => {
    if (quickCatalogDrafts.length === 0) return;
    const validDrafts = quickCatalogDrafts.filter(
      (d) => d.symbol.trim() && d.description.trim()
    );
    if (validDrafts.length === 0) {
      setQuickCatalogError('Uzupełnij symbol i opis techniczny przed zapisem do katalogu.');
      return;
    }

    setSavingQuickCatalog(true);
    setQuickCatalogError(null);
    try {
      for (const draft of validDrafts) {
        await onCreateCatalogItem({
          category: draft.category.trim() || DEFAULT_OFFER_CATEGORIES[0],
          symbol: draft.symbol.trim(),
          manufacturer: draft.manufacturer.trim(),
          unitPriceNet: allowPricing ? roundMoney(draft.unitPriceNet || 0) : 0,
          description: draft.description.trim(),
        });
      }
      onToast(
        validDrafts.length === 1
          ? `Dodano ${validDrafts[0].symbol} do katalogu urządzeń.`
          : `Dodano ${validDrafts.length} urządzeń do katalogu.`
      );
      setQuickCatalogDrafts([]);
      setQuickCatalogText('');
    } catch (err) {
      setQuickCatalogError(
        err instanceof Error ? err.message : 'Nie udało się zapisać urządzenia w katalogu.'
      );
    } finally {
      setSavingQuickCatalog(false);
    }
  };

  const handleOpenDraftInCatalogModal = (draft: OfferCatalogItemFormData & { draftId: string }) => {
    setEditingCatalogId(null);
    setCatalogForm({
      category: draft.category || DEFAULT_OFFER_CATEGORIES[0],
      symbol: draft.symbol,
      manufacturer: draft.manufacturer,
      unitPriceNet: allowPricing ? roundMoney(draft.unitPriceNet || 0) : 0,
      description: draft.description,
    });
    setModalQuickText('');
    setModalQuickError(null);
    setQuickCatalogDrafts((prev) => prev.filter((d) => d.draftId !== draft.draftId));
    setCatalogModalOpen(true);
  };

  const handleAutofillCatalogModalFromLooseText = async () => {
    const trimmed = modalQuickText.trim();
    if (trimmed.length < 3) {
      setModalQuickError('Wpisz lub wklej luźną informację o urządzeniu.');
      return;
    }

    setModalQuickParsing(true);
    setModalQuickError(null);
    try {
      const items = await parseLooseDevicesRequest(trimmed);
      const first = items[0];
      if (!first) {
        setModalQuickError('Nie rozpoznano urządzenia. Dopisz symbol lub nazwę.');
        return;
      }
      setCatalogForm((prev) => ({
        category: first.category || prev.category,
        symbol: first.symbol || prev.symbol,
        manufacturer: first.manufacturer || prev.manufacturer,
        unitPriceNet:
          allowPricing && first.unitPriceNet > 0
            ? roundMoney(first.unitPriceNet)
            : prev.unitPriceNet,
        description: first.description || prev.description,
      }));
      onToast(`Uzupełniono formularz na podstawie opisu (${first.symbol || 'urządzenie'}).`);
    } catch (err) {
      setModalQuickError(
        err instanceof Error ? err.message : 'Nie udało się rozpoznać urządzenia.'
      );
    } finally {
      setModalQuickParsing(false);
    }
  };

  const handleAddQuickLooseDeviceToOffer = async () => {
    const trimmed = quickRowText.trim();
    if (trimmed.length < 3) {
      setQuickRowError(
        'Wpisz luźną informację o urządzeniu (np. „4x kamera tubowa hik 4mp DS-2CD2047G2H-LIU po 580 zł”).'
      );
      return;
    }

    setQuickRowParsing(true);
    setQuickRowError(null);
    try {
      const parsedItems = await parseLooseDevicesRequest(trimmed);
      const draftRows: SalesOfferEquipmentItem[] = parsedItems.map((item) => ({
        id: generateEquipmentRowId(),
        category: item.category || DEFAULT_OFFER_CATEGORIES[0],
        symbol: item.symbol || '',
        description: item.description || item.symbol || 'Urządzenie',
        quantity: Math.max(1, Math.round(item.quantity || 1)),
        unitPriceNet: allowPricing ? roundMoney(item.unitPriceNet || 0) : 0,
      }));

      // If any recognized item matches ADD catalog and lacked a price, auto-fill from catalog (only if pricing allowed)
      const synced = syncEquipmentWithCatalog(draftRows, catalog, {
        overwriteExistingPrices: false,
        overwriteDescriptions: false,
      });

      const sanitizedDraftRows = synced.items.map((item) => ({
        ...item,
        unitPriceNet: allowPricing ? item.unitPriceNet : 0,
      }));

      setForm((prev) => ({
        ...prev,
        equipmentItems: [...prev.equipmentItems, ...sanitizedDraftRows],
      }));

      let savedToCatalogCount = 0;
      if (quickRowAlsoSaveCatalog) {
        for (let idx = 0; idx < synced.items.length; idx++) {
          const row = synced.items[idx];
          const source = parsedItems[idx];
          if (!row.symbol.trim()) continue;
          const alreadyExists = Boolean(findMatchingCatalogItem(row, catalog));
          if (!alreadyExists) {
            try {
              await onCreateCatalogItem({
                category: row.category || DEFAULT_OFFER_CATEGORIES[0],
                symbol: row.symbol.trim(),
                manufacturer: source?.manufacturer || '',
                unitPriceNet: roundMoney(row.unitPriceNet || 0),
                description: row.description.trim() || row.symbol.trim(),
              });
              savedToCatalogCount += 1;
            } catch {
              // Keep offer row added even if catalog save fails
            }
          }
        }
      }

      const addedLabel =
        synced.items.length === 1
          ? `Dodano do oferty: ${synced.items[0].symbol || synced.items[0].description.slice(0, 40)}`
          : `Dodano ${synced.items.length} urządzeń do oferty`;
      const extraParts: string[] = [];
      if (synced.pricedCount > 0) {
        extraParts.push(`pobrano ceny z katalogu dla ${synced.pricedCount} poz.`);
      }
      if (savedToCatalogCount > 0) {
        extraParts.push(`zapisano ${savedToCatalogCount} w katalogu ADD`);
      }
      onToast(extraParts.length > 0 ? `${addedLabel} (${extraParts.join(', ')}).` : `${addedLabel}.`);

      setQuickRowText('');
      setQuickRowOpen(false);
    } catch (err) {
      setQuickRowError(
        err instanceof Error ? err.message : 'Nie udało się rozpoznać urządzenia z opisu.'
      );
    } finally {
      setQuickRowParsing(false);
    }
  };

  // ============================================================================
  // B2B DIRECTORY PICKER & SINGLE-FIELD AI -> PDF PARSER HANDLERS
  // ============================================================================
  const handleSelectCompanyInEditor = (companyId: string) => {
    setEditorSelectedCompanyId(companyId);
    setEditorSelectedSiteId('');
    const company = activeCompanies.find((c) => c.id === companyId);
    if (!company) {
      setForm((prev) => ({ ...prev, companyId: undefined }));
      return;
    }

    const firstSite = company.sites[0];
    if (firstSite) {
      setEditorSelectedSiteId(firstSite.id);
    }

    setForm((prev) => ({
      ...prev,
      companyId: company.id,
      clientName: company.companyName,
      clientDetails: formatCompanyB2BDetails(company),
      clientEmail: company.functionalEmail || prev.clientEmail,
      siteName: firstSite
        ? `${firstSite.name}${firstSite.address ? ` — ${firstSite.address}` : ''}`
        : prev.siteName,
      systemName: firstSite?.systemScope || prev.systemName,
    }));
    onToast(`Wczytano dane B2B firmy ${company.companyName} z kartoteki.`);
  };

  const handleSelectSiteInEditor = (siteId: string) => {
    setEditorSelectedSiteId(siteId);
    const company = activeCompanies.find((c) => c.id === editorSelectedCompanyId);
    const site = company?.sites.find((s) => s.id === siteId);
    if (!site) return;

    setForm((prev) => ({
      ...prev,
      siteName: `${site.name}${site.address ? ` — ${site.address}` : ''}`,
      systemName: site.systemScope || prev.systemName,
    }));
  };

  const handleSaveCurrentCompanyToDirectory = async () => {
    if (!onSaveCompanyToDirectory) return;
    const companyName = form.clientName.trim();
    if (!companyName) {
      onToast('Najpierw wpisz nazwę firmy w polu „Oferta dla”.', 'error');
      return;
    }

    const existing = companies.find(
      (c) => c.companyName.trim().toLowerCase() === companyName.toLowerCase()
    );
    if (existing) {
      setEditorSelectedCompanyId(existing.id);
      setForm((prev) => ({ ...prev, companyId: existing.id }));
      onToast(`Firma „${existing.companyName}” jest już w kartotece B2B.`);
      return;
    }

    const detailsText = form.clientDetails.trim();
    const nipMatch = detailsText.match(/NIP[:\s]*([0-9A-Za-z-]{8,20})/i);
    const extractedNip = nipMatch ? nipMatch[1].trim() : '';
    const cleanedAddress = detailsText
      .replace(/NIP[:\s]*[0-9A-Za-z-]{8,20}/gi, '')
      .replace(/\s*\n\s*/g, ', ')
      .replace(/^[,;\s]+|[,;\s]+$/g, '')
      .slice(0, 240);

    const trimmedSite = form.siteName.trim();
    const sites: CompanySite[] = trimmedSite
      ? [
          {
            id: `site-${Date.now().toString(36)}`,
            name: trimmedSite.slice(0, 120),
            address: cleanedAddress.slice(0, 180),
            systemScope: (form.systemName || form.installationType || '').slice(0, 120),
            notes: '',
          },
        ]
      : [];

    setSavingCompanyToDir(true);
    try {
      const createdId = await onSaveCompanyToDirectory({
        companyName,
        nip: extractedNip,
        companyAddress: cleanedAddress,
        functionalEmail: form.clientEmail.trim(),
        contractType: 'Projekt / oferta',
        slaNotes: '',
        sites,
        active: true,
      });
      setEditorSelectedCompanyId(createdId);
      setForm((prev) => ({ ...prev, companyId: createdId }));
      if (sites[0]) setEditorSelectedSiteId(sites[0].id);
      onToast(`Zapisano firmę „${companyName}” w kartotece B2B (bez danych osobowych).`);
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Nie udało się zapisać firmy w kartotece.',
        'error'
      );
    } finally {
      setSavingCompanyToDir(false);
    }
  };

  const openAiSingleFieldModal = () => {
    setAiError(null);
    setAiBriefModalOpen(true);
  };

  const handleRunAiSingleFieldParse = async () => {
    const trimmedText = aiBriefText.trim();
    if (trimmedText.length < 8) {
      setAiError(
        'Wpisz lub wklej w pole dane oferty (np. firmę, obiekt, wybrane produkty z ilościami i cenami).'
      );
      return;
    }

    const selectedCompany = activeCompanies.find((c) => c.id === aiSelectedCompanyId);
    const selectedSite = selectedCompany?.sites.find((s) => s.id === aiSelectedSiteId);

    const companyHeader = selectedCompany
      ? [
          `[Wybrana firma z kartoteki B2B]: ${selectedCompany.companyName}`,
          selectedCompany.nip ? `NIP: ${selectedCompany.nip}` : '',
          selectedCompany.companyAddress ? `Adres siedziby: ${selectedCompany.companyAddress}` : '',
          selectedCompany.functionalEmail
            ? `E-mail funkcyjny: ${selectedCompany.functionalEmail}`
            : '',
          selectedSite
            ? `Wybrany obiekt: ${selectedSite.name}${selectedSite.address ? ` (${selectedSite.address})` : ''}${selectedSite.systemScope ? `, zakres: ${selectedSite.systemScope}` : ''}`
            : '',
        ]
          .filter(Boolean)
          .join(' | ')
      : '';

    const combinedBrief = companyHeader
      ? `${companyHeader}\n\n${trimmedText}`
      : trimmedText;

    setAiParsing(true);
    setAiError(null);
    try {
      const response = await authorizedFetch('/api/sales/parse-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          briefText: combinedBrief,
          todayIso: new Date().toISOString().slice(0, 10),
          catalog: catalog.map((c) => ({
            category: c.category,
            symbol: c.symbol,
            description: c.description,
            unitPriceNet: allowPricing ? c.unitPriceNet : 0,
            manufacturer: c.manufacturer,
          })),
          companies: activeCompanies.map((c) => ({
            companyName: c.companyName,
            nip: c.nip,
            companyAddress: c.companyAddress,
            functionalEmail: c.functionalEmail,
            sites: c.sites.map((s) => ({
              name: s.name,
              address: s.address,
              systemScope: s.systemScope,
            })),
          })),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        result?: ParsedSalesOfferResult;
      };

      if (!response.ok || !payload.result) {
        throw new Error(
          payload.error || 'Nie udało się przeanalizować danych oferty. Spróbuj ponownie.'
        );
      }

      const parsed = payload.result;
      const baseForm = editorOpen
        ? form
        : buildEmptySalesOfferForm(offers, defaultEmployeeName);

      const rawAiEquipment: SalesOfferEquipmentItem[] = (parsed.equipmentItems || []).map(
        (item) => ({
          id: generateEquipmentRowId(),
          category: item.category || 'Urządzenia',
          symbol: item.symbol || '',
          description: item.description || 'Urządzenie',
          quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
          unitPriceNet: allowPricing ? roundMoney(Number(item.unitPriceNet) || 0) : 0,
          ...(allowMargins && item.purchasePriceNet && item.purchasePriceNet > 0
            ? { purchasePriceNet: roundMoney(item.purchasePriceNet) }
            : {}),
        })
      );

      // Deterministic catalog price & description auto-enrichment for any item missing a price
      const catalogSyncedAi = syncEquipmentWithCatalog(rawAiEquipment, catalog, {
        overwriteExistingPrices: false,
        overwriteDescriptions: false,
      });
      const parsedEquipment = catalogSyncedAi.items.map((item) => ({
        ...item,
        unitPriceNet: allowPricing ? item.unitPriceNet : 0,
      }));

      const resolvedAiClientName =
        parsed.clientName || selectedCompany?.companyName || baseForm.clientName;
      const resolvedAiCompanyId =
        selectedCompany?.id ||
        resolveCompanyIdByName(resolvedAiClientName, companies) ||
        baseForm.companyId ||
        '';

      const nextForm: SalesOfferFormData = {
        ...baseForm,
        companyId: resolvedAiCompanyId || undefined,
        clientName: resolvedAiClientName,
        clientDetails:
          parsed.clientDetails ||
          (selectedCompany ? formatCompanyB2BDetails(selectedCompany) : baseForm.clientDetails),
        clientEmail:
          parsed.clientEmail || selectedCompany?.functionalEmail || baseForm.clientEmail,
        siteName:
          parsed.siteName ||
          (selectedSite
            ? `${selectedSite.name}${selectedSite.address ? ` — ${selectedSite.address}` : ''}`
            : baseForm.siteName),
        documentDate: parsed.documentDate || baseForm.documentDate,
        validDays: parsed.validDays > 0 ? parsed.validDays : baseForm.validDays,
        revisionDescription: parsed.revisionDescription || baseForm.revisionDescription,
        installationType: parsed.installationType || baseForm.installationType,
        systemName: parsed.systemName || selectedSite?.systemScope || baseForm.systemName,
        manufacturerCountry: parsed.manufacturerCountry || baseForm.manufacturerCountry,
        preparedBy: parsed.preparedBy || baseForm.preparedBy || defaultEmployeeName,
        installationMaterialsNet:
          allowPricing && parsed.installationMaterialsNet > 0
            ? roundMoney(parsed.installationMaterialsNet)
            : baseForm.installationMaterialsNet,
        cablingWorkNet:
          allowPricing && parsed.cablingWorkNet > 0
            ? roundMoney(parsed.cablingWorkNet)
            : baseForm.cablingWorkNet,
        mountingWorkNet:
          allowPricing && parsed.mountingWorkNet > 0
            ? roundMoney(parsed.mountingWorkNet)
            : baseForm.mountingWorkNet,
        commissioningWorkNet:
          allowPricing && parsed.commissioningWorkNet > 0
            ? roundMoney(parsed.commissioningWorkNet)
            : baseForm.commissioningWorkNet,
        trainingNet:
          allowPricing && parsed.trainingNet > 0
            ? roundMoney(parsed.trainingNet)
            : baseForm.trainingNet,
        designDocsNet:
          allowPricing && parsed.designDocsNet > 0
            ? roundMoney(parsed.designDocsNet)
            : baseForm.designDocsNet,
        asBuiltDocsNet:
          allowPricing && parsed.asBuiltDocsNet > 0
            ? roundMoney(parsed.asBuiltDocsNet)
            : baseForm.asBuiltDocsNet,
        commercialTerms: parsed.commercialTerms || baseForm.commercialTerms,
        equipmentItems:
          parsedEquipment.length > 0 ? parsedEquipment : baseForm.equipmentItems,
      };

      if (!editorOpen) {
        setEditingOfferId(null);
      }
      if (resolvedAiCompanyId) {
        setEditorSelectedCompanyId(resolvedAiCompanyId);
        setEditorSelectedSiteId(selectedSite?.id || '');
      }
      setForm(nextForm);
      setAiFeedback({
        detectedSummary: parsed.detectedSummary || [],
        missingHints: parsed.missingHints || [],
      });
      setAiBriefModalOpen(false);
      setEditorOpen(true);
      setEditorMode(aiOpenPreviewImmediately ? 'preview' : 'form');

      onToast(
        aiOpenPreviewImmediately
          ? `Uzupełniono ofertę (${parsedEquipment.length} poz.) i otwarto gotowy podgląd PDF A4.`
          : `Uzupełniono formularz oferty (${parsedEquipment.length} poz.) — sprawdź dane i zapisz.`
      );
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Wystąpił błąd podczas przetwarzania danych oferty.'
      );
    } finally {
      setAiParsing(false);
    }
  };

  const aiSelectedCompanyObj = activeCompanies.find((c) => c.id === aiSelectedCompanyId) || null;
  const editorSelectedCompanyObj =
    activeCompanies.find((c) => c.id === editorSelectedCompanyId) || null;

  const aiSingleFieldModal = aiBriefModalOpen ? (
    <div className="no-print fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E4E5E7] rounded-lg max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E5E7] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-[#F6F6F7] border border-[#E4E5E7] flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-[#E22322]" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#1D1E20]">
                Uzupełnij ofertę z jednego pola → gotowy PDF A4
              </h3>
              <p className="text-xs text-[#6B7280] mt-0.5 leading-relaxed">
                Wpisz lub wklej w jedno pole wszystkie dane: firmę, obiekt, <strong>wybrane przez Ciebie produkty</strong>{' '}
                (z ilościami i cenami) oraz koszty C–G. System dopasuje opisy z katalogu ADD, nie
                dopisze żadnych dodatkowych produktów i od razu złoży 2-stronicowy dokument PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={aiParsing}
            onClick={() => setAiBriefModalOpen(false)}
            className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer disabled:opacity-40"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Optional quick B2B company/site attach */}
        {activeCompanies.length > 0 && (
          <div className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-md p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1D1E20] inline-flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#E22322]" />
                Opcjonalnie: wybierz firmę i obiekt z kartoteki B2B (bez danych osobowych)
              </span>
              {aiSelectedCompanyId && (
                <button
                  type="button"
                  onClick={() => {
                    setAiSelectedCompanyId('');
                    setAiSelectedSiteId('');
                  }}
                  className="text-[11px] text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                >
                  Wyczyść wybór
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={aiSelectedCompanyId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAiSelectedCompanyId(id);
                  const found = activeCompanies.find((c) => c.id === id);
                  setAiSelectedSiteId(found?.sites[0]?.id || '');
                }}
                className="px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              >
                <option value="">— Rozpoznaj firmę z poniższego tekstu —</option>
                {activeCompanies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.companyName}
                    {company.nip ? ` (NIP ${company.nip})` : ''}
                  </option>
                ))}
              </select>

              <select
                value={aiSelectedSiteId}
                disabled={!aiSelectedCompanyObj || aiSelectedCompanyObj.sites.length === 0}
                onChange={(e) => setAiSelectedSiteId(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] disabled:bg-[#F3F4F6] disabled:text-[#9CA3AF]"
              >
                <option value="">
                  {aiSelectedCompanyObj
                    ? aiSelectedCompanyObj.sites.length > 0
                      ? '— Wybierz obiekt —'
                      : 'Brak zapisanych obiektów'
                    : 'Najpierw wybierz firmę'}
                </option>
                {aiSelectedCompanyObj?.sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                    {site.address ? ` (${site.address})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Single free-form text field */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="single-field-offer-brief"
              className="text-xs font-semibold text-[#1D1E20]"
            >
              Wszystkie dane oferty w jednym polu *
            </label>
            <button
              type="button"
              disabled={aiParsing}
              onClick={() => {
                setAiBriefText(SINGLE_FIELD_OFFER_EXAMPLE);
                setAiError(null);
              }}
              className="text-xs font-medium text-[#E22322] hover:text-[#B81918] cursor-pointer disabled:opacity-50"
            >
              Wstaw przykład wypełnienia
            </button>
          </div>
          <textarea
            id="single-field-offer-brief"
            rows={11}
            value={aiBriefText}
            onChange={(e) => setAiBriefText(e.target.value)}
            placeholder={`Wpisz lub wklej dowolnym układem, np.:\nFirma: ..., NIP ..., Obiekt: ...\nInstalacja: CCTV IP Hikvision, ważność 14 dni\nProdukty:\n- 1x DS-7732NXI-I4/S (2690 zł)\n- 6x DS-2CD1143G2-LIU po 375 zł\n- 1x dysk 6TB SkyHawk 720 zł\nMateriały: 1200 zł, okablowanie: 1800 zł, montaż: 2400 zł, uruchomienie: 900 zł`}
            className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
          />
          <p className="text-[11px] text-[#6B7280]">
            Wskazówka RODO: nie wpisuj prywatnych danych osobowych — wystarczą dane firmy (nazwa,
            NIP, adres, ogólny e-mail funkcyjny) oraz obiekt.
          </p>
        </div>

        {aiError && (
          <div className="bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E4E5E7]">
          <label className="inline-flex items-center gap-2 text-xs text-[#374151] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={aiOpenPreviewImmediately}
              onChange={(e) => setAiOpenPreviewImmediately(e.target.checked)}
              className="rounded border-[#D4D6DA] accent-[#E22322]"
            />
            Po uzupełnieniu od razu otwórz gotowy podgląd PDF A4
          </label>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={aiParsing}
              onClick={() => setAiBriefModalOpen(false)}
              className="px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer disabled:opacity-50"
            >
              Anuluj
            </button>
            <button
              type="button"
              disabled={aiParsing || aiBriefText.trim().length < 8}
              onClick={handleRunAiSingleFieldParse}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {aiParsing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Składanie oferty PDF...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Uzupełnij ofertę i przygotuj PDF
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  // ============================================================================
  // RENDER 1: OFFER BUILDER / LIVE PREVIEW WORKSPACE
  // ============================================================================
  if (editorOpen) {
    const activePricingPending = Boolean(
      (form.pricingStatus ?? editingOfferObj?.pricingStatus) === 'pending_repricing'
    );
    const activePricingNote =
      form.pricingStatusNote ?? editingOfferObj?.pricingStatusNote;
    const commercialOutputBlocked = !allowPricing || activePricingPending;
    const activeOfferObj: SalesOffer = {
      id: editingOfferId || 'draft',
      ownerId: '',
      equipmentTotalNet: allowPricing ? editorTotals.equipmentTotalNet : 0,
      totalNet: allowPricing ? editorTotals.totalNet : 0,
      ...form,
    };

    return (
      <div className="space-y-6">
        {/* Sticky Editor Toolbar (Hidden on Print) */}
        <div className="no-print bg-white border border-[#E4E5E7] rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Lista ofert
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#1D1E20] truncate">
                {editingOfferId ? `Edycja oferty ${form.refNumber}` : `Nowa oferta ${form.refNumber}`}
              </h2>
              <p className="text-xs text-[#6B7280] font-mono tabular-nums">
                {allowPricing ? (
                  <>
                    Netto:{' '}
                    <strong className="text-[#1D1E20]">
                      {formatOfferPln(editorTotals.totalNet)}
                    </strong>
                    {' · '}
                    Brutto: {formatOfferPln(editorTotals.totalGross)}
                    {' · '}
                  </>
                ) : (
                  <>Tryb techniczny (ceny ukryte) · </>
                )}
                Pozycji: {form.equipmentItems.length} ({editorTotals.totalUnitsCount} szt.)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canSaveActiveOffer && (
              <button
                type="button"
                onClick={openAiSingleFieldModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D1E20] bg-[#FAFAFB] border border-[#D4D6DA] hover:border-[#E22322] hover:text-[#E22322] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                Wklej w 1 pole (AI → PDF)
              </button>
            )}

            {/* Mode Switcher: Editor | Split Live PDF | Full A4 Preview */}
            <div className="inline-flex items-center p-0.5 bg-[#F6F6F7] border border-[#E4E5E7] rounded-md">
              <button
                type="button"
                onClick={() => setEditorMode('form')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  editorMode === 'form'
                    ? 'bg-white text-[#1D1E20] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edytor
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('split')}
                className={`hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  editorMode === 'split'
                    ? 'bg-white text-[#1D1E20] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                Podgląd na żywo
              </button>
              <button
                type="button"
                onClick={() => setEditorMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  editorMode === 'preview'
                    ? 'bg-white text-[#1D1E20] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Podgląd A4 / PDF
              </button>
            </div>

            {(editorMode === 'preview' || editorMode === 'split') && (
              <>
                <button
                  type="button"
                  onClick={handlePrintOffer}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {commercialOutputBlocked
                    ? 'Drukuj specyfikację techniczną (PDF)'
                    : 'Drukuj / Zapisz PDF'}
                </button>
                {canExportOffers && (
                  <button
                    type="button"
                    onClick={() => void handleExportCsv(form)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                )}
                <button
                  type="button"
                  disabled={commercialOutputBlocked}
                  title={
                    !allowPricing
                      ? 'Wysyłka oferty handlowej wymaga uprawnienia do cen sprzedaży (finance.offers_pricing)'
                      : activePricingPending
                        ? 'Oferta wymaga ponownej wyceny po zmianie zakresu (pending_repricing)'
                        : undefined
                  }
                  onClick={() => onSendOfferEmail(activeOfferObj)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Gmail
                </button>
              </>
            )}

            <button
              type="button"
              disabled={saving || !canSaveActiveOffer}
              title={
                isAcceptedLocked
                  ? 'Brak uprawnień do edycji zaakceptowanej oferty — utwórz nową rewizję'
                  : !canSaveActiveOffer
                    ? 'Brak uprawnień do zapisu zmian w ofercie'
                    : undefined
              }
              onClick={() => handleSaveOffer(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {saving
                ? 'Zapisywanie...'
                : isAcceptedLocked
                  ? 'Zablokowana (zaakceptowana)'
                  : !canSaveActiveOffer
                    ? 'Tylko do odczytu'
                    : 'Zapisz ofertę'}
            </button>
          </div>
        </div>

        {activePricingPending && (
          <div className="no-print bg-amber-50 border border-amber-300 rounded-lg px-5 py-3 text-xs text-amber-950 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Wymaga wyceny (pending_repricing) — dokument PDF działa w trybie specyfikacji technicznej bez kwot handlowych
              </p>
              <p className="text-amber-900 mt-0.5">
                {activePricingNote ||
                  'Zakres lub ilości zostały zmienione bez uprawnienia do wyceny. Osoba z uprawnieniem finance.offers_pricing musi zweryfikować ceny i zapisać ofertę, aby odblokować handlowy PDF oraz wysyłkę Gmail.'}
              </p>
            </div>
          </div>
        )}

        {isAcceptedLocked && editingOfferObj && (
          <div className="no-print bg-amber-50 border border-amber-200 rounded-lg px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <div>
              <p className="font-semibold">
                Oferta {editingOfferObj.refNumber} ma status „Zaakceptowana” — bezpośredni zapis zmian jest zablokowany.
              </p>
              <p className="text-amber-800 mt-0.5">
                Możesz pobrać dokument lub utworzyć nową rewizję (wersję roboczą) do dalszych zmian.
              </p>
            </div>
            {canCreateOffers && (
              <button
                type="button"
                disabled={busyOfferId === editingOfferObj.id}
                onClick={() => handleCreateRevisionFromOffer(editingOfferObj)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D1E20] bg-white border border-amber-300 hover:bg-amber-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Utwórz nową rewizję
              </button>
            )}
          </div>
        )}

        {/* AI Single-Field Autofill Feedback Banner (Hidden on Print) */}
        {aiFeedback && (
          <div className="no-print bg-white border border-[#E4E5E7] rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
            <div className="space-y-1.5 min-w-0">
              <p className="font-semibold text-[#1D1E20] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#E22322] shrink-0" />
                Uzupełniono ofertę z opisu — sprawdź dopasowane pozycje przed wydrukiem
              </p>
              {aiFeedback.detectedSummary.length > 0 && (
                <p className="text-[#4B5563]">
                  Rozpoznano: {aiFeedback.detectedSummary.join(' · ')}
                </p>
              )}
              {aiFeedback.missingHints.length > 0 && (
                <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 space-y-0.5">
                  <p className="font-semibold">Do sprawdzenia / doprecyzowania:</p>
                  {aiFeedback.missingHints.map((hint, idx) => (
                    <p key={idx}>• {hint}</p>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {editorMode === 'preview' && (
                <button
                  type="button"
                  onClick={() => setEditorMode('form')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Popraw pola
                </button>
              )}
              <button
                type="button"
                onClick={() => setAiFeedback(null)}
                className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                aria-label="Zamknij podsumowanie AI"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* PREVIEW / PRINT A4 MODE */}
        {editorMode === 'preview' ? (
          <div className="space-y-4">
            <div className="no-print bg-white border border-[#E4E5E7] rounded-lg px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-[#4B5563]">
                {commercialOutputBlocked ? (
                  <>
                    Podgląd dokumentu A4 w trybie <strong>specyfikacji technicznej</strong> (bez cen handlowych A–G).
                  </>
                ) : (
                  <>
                    Podgląd 2-stronicowego dokumentu A4 dopasowanego do identyfikacji ADD Panel.
                    Kliknij <strong>Drukuj / Zapisz PDF</strong>, aby wygenerować plik dla klienta.
                  </>
                )}
              </div>
              {!commercialOutputBlocked && (
                <label className="inline-flex items-center gap-2 text-[#374151] cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={showLineTotalsOnPrint}
                    onChange={(e) => setShowLineTotalsOnPrint(e.target.checked)}
                    className="rounded border-[#D4D6DA] accent-[#E22322]"
                  />
                  Pokaż kolumnę „Wartość” przy urządzeniach
                </label>
              )}
            </div>

            <div className="offer-print-shell">
              <SalesOfferPrintDocument
                offer={form}
                showLineTotalsColumn={showLineTotalsOnPrint}
                canViewPricing={allowPricing}
                pricingPending={activePricingPending}
              />
            </div>
          </div>
        ) : (
          /* INTERACTIVE OFFER BUILDER FORM (Full-width or Split Live PDF Workspace) */
          <div
            className={
              editorMode === 'split'
                ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_520px] gap-6 items-start'
                : ''
            }
          >
          <div className="no-print space-y-6 min-w-0">
            {/* Section 1: Cover Metadata (Page 1) */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4E5E7]">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    1. Nagłówek oferty, klient i parametry techniczne
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Dane drukowane na stronie tytułowej (Strona 1) z nowym logo ADD i adresem
                    ul. Ząbkowska 18 paw. U11.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#6B7280]">Status:</span>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as SalesOfferStatus,
                      }))
                    }
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                  >
                    <option value="draft">Wersja robocza</option>
                    <option value="sent">Wysłana do klienta</option>
                    <option value="accepted">Zaakceptowana</option>
                    <option value="rejected">Odrzucona / nieaktualna</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Nasz numer ref. *
                  </label>
                  <input
                    type="text"
                    value={form.refNumber}
                    onChange={(e) => setForm((p) => ({ ...p, refNumber: e.target.value }))}
                    placeholder="26110501_v1"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Data dokumentu *
                  </label>
                  <input
                    type="date"
                    value={form.documentDate}
                    onChange={(e) => setForm((p) => ({ ...p, documentDate: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Nr rewizji
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={form.revisionNumber}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        revisionNumber: Math.max(1, Math.min(99, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Ważność oferty (dni)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={form.validDays}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        validDays: Math.max(1, Math.min(365, Number(e.target.value) || 14)),
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
              </div>

              {/* B2B Companies & Sites Directory Picker (RODO-safe) */}
              <div className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-md p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Building2 className="w-3.5 h-3.5 text-[#E22322]" />
                    <span className="font-semibold text-[#1D1E20]">
                      Kartoteka „Firmy i Obiekty” (B2B — bez danych osobowych)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onSaveCompanyToDirectory && (
                      <button
                        type="button"
                        disabled={savingCompanyToDir || !form.clientName.trim()}
                        onClick={handleSaveCurrentCompanyToDirectory}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        {savingCompanyToDir ? 'Zapisywanie...' : 'Zapisz firmę w kartotece'}
                      </button>
                    )}
                    {onOpenCompaniesDirectory && (
                      <button
                        type="button"
                        onClick={onOpenCompaniesDirectory}
                        className="text-[11px] font-medium text-[#E22322] hover:text-[#B81918] cursor-pointer whitespace-nowrap"
                      >
                        Zarządzaj kartoteką ({activeCompanies.length})
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <select
                    value={editorSelectedCompanyId}
                    onChange={(e) => handleSelectCompanyInEditor(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                  >
                    <option value="">
                      {activeCompanies.length > 0
                        ? '— Wybierz firmę z kartoteki B2B, aby uzupełnić pola —'
                        : 'Brak firm w kartotece — wpisz dane poniżej i zapisz'}
                    </option>
                    {activeCompanies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.companyName}
                        {company.nip ? ` (NIP: ${company.nip})` : ''}
                      </option>
                    ))}
                  </select>

                  <select
                    value={editorSelectedSiteId}
                    disabled={
                      !editorSelectedCompanyObj || editorSelectedCompanyObj.sites.length === 0
                    }
                    onChange={(e) => handleSelectSiteInEditor(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] disabled:bg-[#F3F4F6] disabled:text-[#9CA3AF]"
                  >
                    <option value="">
                      {editorSelectedCompanyObj
                        ? editorSelectedCompanyObj.sites.length > 0
                          ? '— Wybierz obiekt techniczny —'
                          : 'Ta firma nie ma jeszcze zapisanych obiektów'
                        : 'Obiekt techniczny (po wyborze firmy)'}
                    </option>
                    {editorSelectedCompanyObj?.sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                        {site.address ? ` — ${site.address}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Oferta dla (Nazwa firmy / instytucji) *
                  </label>
                  <input
                    type="text"
                    value={form.clientName}
                    onChange={(e) => setForm((p) => ({ ...p, clientName: e.target.value }))}
                    placeholder="np. Nazwa Sp. z o.o. / Szkoła Podstawowa nr 3"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    E-mail funkcyjny firmy (np. biuro@, przetargi@ — do Gmail)
                  </label>
                  <input
                    type="email"
                    value={form.clientEmail}
                    onChange={(e) => setForm((p) => ({ ...p, clientEmail: e.target.value }))}
                    placeholder="biuro@firma.pl"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Dane firmy (NIP, adres siedziby — bez danych osobowych)
                  </label>
                  <textarea
                    rows={2}
                    value={form.clientDetails}
                    onChange={(e) => setForm((p) => ({ ...p, clientDetails: e.target.value }))}
                    placeholder="NIP: ..., ul. ..., kod pocztowy, miasto"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Obiekt (Lokalizacja instalacji)
                  </label>
                  <textarea
                    rows={2}
                    value={form.siteName}
                    onChange={(e) => setForm((p) => ({ ...p, siteName: e.target.value }))}
                    placeholder="Nazwa i adres obiektu, którego dotyczy wycena"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Opis rewizji
                  </label>
                  <input
                    type="text"
                    value={form.revisionDescription}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, revisionDescription: e.target.value }))
                    }
                    placeholder="np. Aktualizacja na podstawie rozmowy tel. z dn. ..."
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Opracował (Handlowiec) *
                  </label>
                  <input
                    type="text"
                    value={form.preparedBy}
                    onChange={(e) => setForm((p) => ({ ...p, preparedBy: e.target.value }))}
                    placeholder="Imię i nazwisko handlowca"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Instalacja
                  </label>
                  <input
                    type="text"
                    list="add-installation-presets"
                    value={form.installationType}
                    onChange={(e) => setForm((p) => ({ ...p, installationType: e.target.value }))}
                    placeholder="np. Telewizja dozorowa CCTV IP"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                  <datalist id="add-installation-presets">
                    {INSTALLATION_PRESETS.map((preset) => (
                      <option key={preset} value={preset} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">System</label>
                  <input
                    type="text"
                    value={form.systemName}
                    onChange={(e) => setForm((p) => ({ ...p, systemName: e.target.value }))}
                    placeholder="np. Hikvision"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Producent – kraj
                  </label>
                  <input
                    type="text"
                    value={form.manufacturerCountry}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, manufacturerCountry: e.target.value }))
                    }
                    placeholder="np. Hikvision / -"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Equipment Schedule (Page 2 -> auto-feeds Section B) */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E4E5E7] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                    2. Zestawienie urządzeń (Strona 2 · automatycznie zasila Sekcję B)
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Pozycje z tą samą kategorią są automatycznie grupowane na wydruku A4 pod
                    wspólnym nagłówkiem (np. Rejestratory NVR HIK, Dyski HDD, Kamery IP).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCatalogPickerOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Package className="w-3.5 h-3.5" />
                    Dodaj z katalogu ({catalog.length})
                  </button>
                  {allowPricing && form.equipmentItems.length > 0 && catalog.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleSyncAllPricesFromCatalog(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D1E20] bg-[#FAFAFB] border border-[#D4D6DA] hover:border-[#E22322] hover:text-[#E22322] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      title="Automatycznie pobiera brakujące lub nieaktualne ceny netto z katalogu urządzeń ADD po symbolu"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Pobierz ceny z katalogu
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setQuickRowError(null);
                      setQuickRowOpen((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      quickRowOpen
                        ? 'text-white bg-[#1D1E20]'
                        : 'text-[#1D1E20] bg-white border border-[#1D1E20] hover:bg-[#F6F6F7]'
                    }`}
                    title="Dodaj jedno lub kilka urządzeń z luźnej notatki tekstowej"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                    Dodaj z 1 pola
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddEmptyRow()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Własna pozycja
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Wklej z Excela
                  </button>
                </div>
              </div>

              {/* Inline Single-Field Loose Device Adder inside Offer Editor */}
              {quickRowOpen && (
                <div className="px-6 py-4 bg-[#FAFAFB] border-b border-[#E4E5E7] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#1D1E20]">
                        Szybkie dodanie urządzenia z jednego pola (luźna informacja)
                      </p>
                      <p className="text-[11px] text-[#6B7280] mt-0.5">
                        Wpisz luźną notatkę lub wklej opis z maila/karty katalogowej — system
                        rozpozna symbol, kategorię, opis do PDF, ilość oraz cenę netto (lub pobierze
                        cenę z katalogu ADD).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuickRowOpen(false)}
                      className="text-xs text-[#6B7280] hover:text-[#1D1E20] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Zamknij
                    </button>
                  </div>

                  <textarea
                    rows={3}
                    value={quickRowText}
                    onChange={(e) => {
                      setQuickRowText(e.target.value);
                      if (quickRowError) setQuickRowError(null);
                    }}
                    placeholder="np. 4x kamera tubowa hik 4MP DS-2CD2047G2H-LIU ColorVu 2.8mm IP67 mikrofon po 580 zł netto"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />

                  {quickRowError && (
                    <div className="px-3 py-2 bg-[#FEF2F2] border border-[#FECACA] rounded text-xs text-[#B91C1C] flex items-center gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{quickRowError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4">
                      {canManageCatalog && (
                        <label className="inline-flex items-center gap-2 text-xs text-[#374151] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={quickRowAlsoSaveCatalog}
                            onChange={(e) => setQuickRowAlsoSaveCatalog(e.target.checked)}
                            className="rounded border-[#D4D6DA] accent-[#E22322]"
                          />
                          <span>Zapisz nowe urządzenia również w katalogu ADD</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setQuickRowText(
                            '4x kamera tubowa Hikvision DS-2CD2047G2H-LIU 4MP ColorVu 2.8mm Hybrid Light IP67 mikrofon, 580 zł netto'
                          )
                        }
                        className="text-[11px] font-medium text-[#6B7280] hover:text-[#1D1E20] underline underline-offset-2 cursor-pointer"
                      >
                        Wstaw przykład
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={quickRowParsing}
                      onClick={handleAddQuickLooseDeviceToOffer}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      {quickRowParsing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                      )}
                      {quickRowParsing ? 'Rozpoznawanie...' : 'Rozpoznaj i dodaj do oferty'}
                    </button>
                  </div>
                </div>
              )}

              {/* Helper Bar: Margin Toggle + Bulk % Price Adjustment */}
              <div className="px-6 py-2.5 bg-[#FAFAFB] border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3 text-xs">
                {allowMargins ? (
                  <label className="inline-flex items-center gap-2 text-[#374151] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showInternalMarginEffective}
                      onChange={(e) => setShowInternalMargin(e.target.checked)}
                      className="rounded border-[#D4D6DA] accent-[#E22322]"
                    />
                    <span>
                      Kalkulator marży (ceny zakupu netto — <strong>ukryte na wydruku klienta</strong>)
                    </span>
                  </label>
                ) : allowPricing ? (
                  <span className="text-[#6B7280]">
                    Ceny jednostkowe netto do wydruku oferty klienta
                  </span>
                ) : (
                  <span className="text-[#6B7280]">
                    Specyfikacja techniczna urządzeń (ceny sprzedaży i marże ukryte w tym profilu)
                  </span>
                )}

                {allowPricing && (
                  <div className="flex items-center gap-2">
                    <span className="text-[#6B7280] flex items-center gap-1">
                      <Calculator className="w-3.5 h-3.5" />
                      Zmień wszystkie ceny o (%):
                    </span>
                    <input
                      type="text"
                      value={priceAdjustPct}
                      onChange={(e) => setPriceAdjustPct(e.target.value)}
                      placeholder="np. 10 lub -5"
                      className="w-24 px-2 py-1 text-xs font-mono bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPercentAdjustment}
                      className="px-2.5 py-1 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Zastosuj
                    </button>
                  </div>
                )}
              </div>

              {/* Inline Collapsible Catalog Quick Picker */}
              {catalogPickerOpen && (
                <div className="px-6 py-4 bg-[#F6F6F7] border-b border-[#E4E5E7] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                      <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={catalogPickerSearch}
                        onChange={(e) => setCatalogPickerSearch(e.target.value)}
                        placeholder="Szukaj w katalogu (symbol, model, kamera, NVR, switch...)"
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setCatalogPickerOpen(false)}
                      className="text-xs text-[#6B7280] hover:text-[#1D1E20] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      Zamknij katalog
                    </button>
                  </div>

                  <div className="max-h-64 overflow-y-auto divide-y divide-[#E4E5E7] bg-white border border-[#E4E5E7] rounded-md">
                    {filteredPickerCatalog.length === 0 ? (
                      <div className="p-4 text-xs text-[#6B7280] text-center">
                        Brak pasujących pozycji w katalogu.
                      </div>
                    ) : (
                      filteredPickerCatalog.map((item) => (
                        <div
                          key={item.id}
                          className="px-3.5 py-2.5 flex items-start justify-between gap-3 hover:bg-[#FAFAFB]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 text-xs">
                              <span className="font-semibold text-[#1D1E20] font-mono">
                                {item.symbol}
                              </span>
                              <span className="text-[#9CA3AF]">·</span>
                              <span className="text-[#4B5563]">{item.category}</span>
                            </div>
                            <p className="text-[11px] text-[#6B7280] mt-0.5 line-clamp-2 whitespace-pre-line">
                              {item.description}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            {allowPricing && (
                              <span className="text-xs font-mono tabular-nums font-semibold text-[#1D1E20]">
                                {formatOfferPln(item.unitPriceNet)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAddFromCatalog(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#1D1E20] hover:bg-[#333333] rounded cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3" />
                              Dodaj
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Equipment Table */}
              {form.equipmentItems.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm font-medium text-[#1D1E20]">
                    Brak urządzeń w zestawieniu.
                  </p>
                  <p className="text-xs text-[#6B7280]">
                    Dodaj gotowe urządzenia Hikvision z katalogu, wklej tabelę z Excela lub dodaj
                    własną pozycję.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCatalogPickerOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5" />
                      Wybierz z katalogu ADD
                    </button>
                    <button
                      type="button"
                      onClick={() => setPasteModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Wklej z Excela
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#FAFAFB] border-b border-[#E4E5E7] text-[11px] font-semibold text-[#6B7280]">
                        <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                        <th className="py-2.5 px-2 min-w-[180px]">Kategoria (grupa)</th>
                        <th className="py-2.5 px-2 min-w-[260px]">Opis produktu</th>
                        <th className="py-2.5 px-2 min-w-[140px]">Symbol</th>
                        <th className="py-2.5 px-2 w-20 text-right">Ilość</th>
                        {showInternalMarginEffective && (
                          <th className="py-2.5 px-2 w-28 text-right text-amber-700">
                            Zakup netto
                          </th>
                        )}
                        {allowPricing && (
                          <>
                            <th className="py-2.5 px-2 w-28 text-right">Cena netto (zł)</th>
                            <th className="py-2.5 px-2 w-28 text-right">Wartość netto</th>
                          </>
                        )}
                        <th className="py-2.5 pl-2 pr-4 w-28 text-right">Akcje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E5E7] align-top">
                      {form.equipmentItems.map((row, idx) => {
                        const lineTotal = roundMoney(row.quantity * row.unitPriceNet);
                        const catalogMatch = allowPricing
                          ? findMatchingCatalogItem(row, catalog)
                          : undefined;
                        const catalogPriceDiffers =
                          Boolean(catalogMatch) &&
                          catalogMatch!.unitPriceNet > 0 &&
                          Math.abs(row.unitPriceNet - catalogMatch!.unitPriceNet) > 0.005;
                        return (
                          <tr key={row.id} className="hover:bg-[#FAFAFB]">
                            <td className="py-2.5 pl-4 pr-2 text-xs font-mono tabular-nums text-[#6B7280]">
                              {idx + 1}.
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                list="add-offer-categories"
                                value={row.category}
                                onChange={(e) =>
                                  handleUpdateEquipmentRow(row.id, { category: e.target.value })
                                }
                                placeholder="Kategoria..."
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <textarea
                                rows={3}
                                value={row.description}
                                onChange={(e) =>
                                  handleUpdateEquipmentRow(row.id, { description: e.target.value })
                                }
                                placeholder="Pełna specyfikacja techniczna produktu..."
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322] leading-snug"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                list="add-catalog-symbols"
                                value={row.symbol}
                                onChange={(e) =>
                                  handleSymbolChangeWithAutoPrice(row, e.target.value)
                                }
                                placeholder="DS-2CD... (autouzupełnianie)"
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                              />
                              {allowPricing && catalogMatch && (
                                <p className="mt-1 text-[10.5px] text-[#6B7280] font-mono tabular-nums truncate">
                                  Katalog: {formatOfferPln(catalogMatch.unitPriceNet)}
                                </p>
                              )}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={1}
                                max={10000}
                                value={row.quantity}
                                onChange={(e) =>
                                  handleUpdateEquipmentRow(row.id, {
                                    quantity: Math.max(1, Math.round(Number(e.target.value) || 1)),
                                  })
                                }
                                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                              />
                            </td>
                            {showInternalMarginEffective && (
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={row.purchasePriceNet ?? ''}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    handleUpdateEquipmentRow(row.id, {
                                      purchasePriceNet:
                                        raw === '' ? undefined : roundMoney(Number(raw) || 0),
                                    });
                                  }}
                                  placeholder="0.00"
                                  className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-right bg-amber-50/40 border border-amber-300 rounded focus:outline-none focus:border-amber-600"
                                />
                              </td>
                            )}
                            {allowPricing && (
                              <>
                                <td className="py-2 px-2">
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={row.unitPriceNet}
                                    onChange={(e) =>
                                      handleUpdateEquipmentRow(row.id, {
                                        unitPriceNet: roundMoney(Number(e.target.value) || 0),
                                      })
                                    }
                                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                                  />
                                  {catalogMatch && catalogPriceDiffers && (
                                    <button
                                      type="button"
                                      onClick={() => handleApplyCatalogPriceToRow(row.id, catalogMatch)}
                                      className="mt-1 w-full text-right text-[10.5px] font-medium text-[#E22322] hover:text-[#B81918] cursor-pointer whitespace-nowrap"
                                    >
                                      Pobierz {formatOfferPln(catalogMatch.unitPriceNet, false)}
                                    </button>
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-right text-xs font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                                  {formatOfferPln(lineTotal)}
                                </td>
                              </>
                            )}
                            <td className="py-2 pl-2 pr-4">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  title="Przesuń w górę"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveEquipmentRow(idx, -1)}
                                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Przesuń w dół"
                                  disabled={idx === form.equipmentItems.length - 1}
                                  onClick={() => handleMoveEquipmentRow(idx, 1)}
                                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Powiel pozycję"
                                  onClick={() => handleDuplicateEquipmentRow(row)}
                                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                {canManageCatalog && (
                                  <button
                                    type="button"
                                    title="Zapisz urządzenie w katalogu ADD"
                                    onClick={() => handleSaveRowToCatalog(row)}
                                    className="p-1 text-[#6B7280] hover:text-emerald-700 cursor-pointer"
                                  >
                                    <BookmarkPlus className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Usuń pozycję"
                                  onClick={() => handleRemoveEquipmentRow(row.id)}
                                  className="p-1 text-[#6B7280] hover:text-[#E22322] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <datalist id="add-offer-categories">
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                  <datalist id="add-catalog-symbols">
                    {catalog.map((catItem) => (
                      <option
                        key={catItem.id}
                        value={catItem.symbol}
                        label={
                          allowPricing
                            ? `${catItem.category} · ${formatOfferPln(catItem.unitPriceNet)}`
                            : catItem.category
                        }
                      />
                    ))}
                  </datalist>
                </div>
              )}

              {/* Equipment Summary Strip */}
              <div className="px-6 py-3 bg-[#FAFAFB] border-t border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                  <span className="text-[#4B5563]">
                    Razem sztuk: <strong className="text-[#1D1E20]">{editorTotals.totalUnitsCount}</strong>
                  </span>
                  {showInternalMarginEffective && editorTotals.hasAnyPurchaseCost && (
                    <>
                      <span className="text-[#D1D5DB]">·</span>
                      <span className="text-amber-700">
                        Koszt zakupu: {formatOfferPln(editorTotals.equipmentPurchaseTotal)}
                      </span>
                      {allowComputedMargin && editorTotals.equipmentMarginPct !== null && (
                        <>
                          <span className="text-[#D1D5DB]">·</span>
                          <span
                            className={
                              editorTotals.equipmentMarginNet >= 0
                                ? 'text-emerald-700 font-semibold'
                                : 'text-[#E22322] font-semibold'
                            }
                          >
                            Marża na sprzęcie: {formatOfferPln(editorTotals.equipmentMarginNet)} (
                            {editorTotals.equipmentMarginPct}%)
                          </span>
                        </>
                      )}
                    </>
                  )}
                </div>
                {allowPricing && (
                  <div className="font-mono tabular-nums font-bold text-sm text-[#1D1E20]">
                    Sekcja B (Urządzenia): {formatOfferPln(editorTotals.equipmentTotalNet)}
                  </div>
                )}
              </div>
            </section>

            {/* Section 3: Cost Summary A–G (Page 1) */}
            {allowPricing ? (
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-4">
              <div className="pb-3 border-b border-[#E4E5E7]">
                <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                  3. Zestawienie kosztów (Sekcje A–G na Stronie 1)
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Wartości w złotych netto. Sekcje A, B oraz D przeliczają się automatycznie.
                </p>
              </div>

              <div className="divide-y divide-[#E4E5E7] border border-[#E4E5E7] rounded-md text-sm">
                {/* A */}
                <div className="px-4 py-3 bg-[#FAFAFB] flex items-center justify-between gap-4 font-bold">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#E22322]">A.</span>
                    <span className="text-[#1D1E20]">ŁĄCZNIE NETTO</span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-base text-[#E22322]">
                      {formatOfferPln(editorTotals.totalNet)}
                    </span>
                    <span className="block text-[11px] font-normal text-[#6B7280]">
                      Brutto (23% VAT): {formatOfferPln(editorTotals.totalGross)}
                    </span>
                  </div>
                </div>

                {/* B */}
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#6B7280]">B.</span>
                    <span className="text-[#1D1E20]">
                      Urządzenia{' '}
                      <span className="text-xs text-[#6B7280]">(suma z zestawienia urządzeń)</span>
                    </span>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-[#1D1E20]">
                    {formatOfferPln(editorTotals.equipmentTotalNet)}
                  </span>
                </div>

                {/* C */}
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#6B7280]">C.</span>
                    <label htmlFor="cost-c" className="text-[#1D1E20]">
                      Materiały instalacyjne
                    </label>
                  </div>
                  <input
                    id="cost-c"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.installationMaterialsNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        installationMaterialsNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* D header */}
                <div className="px-4 py-2.5 bg-[#FAFAFB] flex items-center justify-between gap-4 font-semibold">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#374151]">D.</span>
                    <span className="text-[#1D1E20]">RAZEM ROBOTY</span>
                  </div>
                  <span className="font-mono tabular-nums text-[#1D1E20]">
                    {formatOfferPln(editorTotals.totalWorkNet)}
                  </span>
                </div>

                {/* D1 */}
                <div className="px-4 py-2 pl-12 flex items-center justify-between gap-4 text-xs">
                  <label htmlFor="cost-d1" className="text-[#374151]">
                    Ułożenie okablowania
                  </label>
                  <input
                    id="cost-d1"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.cablingWorkNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        cablingWorkNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* D2 */}
                <div className="px-4 py-2 pl-12 flex items-center justify-between gap-4 text-xs">
                  <label htmlFor="cost-d2" className="text-[#374151]">
                    Montaż urządzeń i podłączenia
                  </label>
                  <input
                    id="cost-d2"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.mountingWorkNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        mountingWorkNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* D3 */}
                <div className="px-4 py-2 pl-12 flex items-center justify-between gap-4 text-xs">
                  <label htmlFor="cost-d3" className="text-[#374151]">
                    Uruchomienie, konfigurowanie, programowanie i testowanie
                  </label>
                  <input
                    id="cost-d3"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.commissioningWorkNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        commissioningWorkNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* E */}
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#6B7280]">E.</span>
                    <label htmlFor="cost-e" className="text-[#1D1E20]">
                      Szkolenie
                    </label>
                  </div>
                  <input
                    id="cost-e"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.trainingNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        trainingNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* F */}
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#6B7280]">F.</span>
                    <label htmlFor="cost-f" className="text-[#1D1E20]">
                      Dokumentacja projektowa i submitale
                    </label>
                  </div>
                  <input
                    id="cost-f"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.designDocsNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        designDocsNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>

                {/* G */}
                <div className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono w-6 text-[#6B7280]">G.</span>
                    <label htmlFor="cost-g" className="text-[#1D1E20]">
                      Dokumentacja powykonawcza i instrukcje użytkowania
                    </label>
                  </div>
                  <input
                    id="cost-g"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.asBuiltDocsNet}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        asBuiltDocsNet: roundMoney(Number(e.target.value) || 0),
                      }))
                    }
                    className="w-36 px-2.5 py-1.5 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                  />
                </div>
              </div>
            </section>
            ) : (
              <section className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg p-5 text-xs text-[#4B5563]">
                <p className="font-semibold text-[#1D1E20]">
                  3. Zestawienie finansowe (Sekcje A–G) — ukryte
                </p>
                <p className="mt-1 leading-relaxed">
                  Twój profil nie posiada uprawnienia do cen sprzedaży (<span className="font-mono">finance.offers_pricing</span>).
                  Dotychczasowe kwoty A–G oraz ceny urządzeń w bazie zostają bezpiecznie zachowane. Jeśli zmienisz zakres pozycji lub ilości i zapiszesz ofertę, otrzyma ona status <span className="font-mono">pending_repricing</span> („Wymaga wyceny”).
                </p>
              </section>
            )}

            {/* Section 4: Commercial Terms & Internal Notes */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1">
                  Warunki handlowe (widoczne na Stronie 1 oferty)
                </label>
                <textarea
                  rows={4}
                  value={form.commercialTerms}
                  onChange={(e) => setForm((p) => ({ ...p, commercialTerms: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1D1E20] mb-1">
                  Notatki wewnętrzne zespołu (nie pojawiają się na wydruku PDF)
                </label>
                <textarea
                  rows={4}
                  value={form.internalNotes}
                  onChange={(e) => setForm((p) => ({ ...p, internalNotes: e.target.value }))}
                  placeholder="np. Rabaty dystrybutorskie, ustalenia telefoniczne, termin wizji lokalnej..."
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>
            </section>

            {/* Bottom Save Strip */}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={saving || !canSaveActiveOffer}
                onClick={() => handleSaveOffer(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1D1E20] bg-white border border-[#1D1E20] hover:bg-[#F6F6F7] disabled:opacity-50 rounded-md cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Zapisz i pokaż podgląd A4 / PDF
              </button>
              <button
                type="button"
                disabled={saving || !canSaveActiveOffer}
                onClick={() => handleSaveOffer(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-60 rounded-md cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Zapisywanie...' : 'Zapisz ofertę'}
              </button>
            </div>
          </div>

          {/* Sticky Live A4 PDF Preview Column (Split Workspace on Desktop) */}
          {editorMode === 'split' && (
            <aside className="hidden xl:block print:block sticky top-20 print:static space-y-3 offer-print-shell">
              <div className="no-print bg-white border border-[#E4E5E7] rounded-lg px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1D1E20]">
                  {commercialOutputBlocked ? 'Podgląd specyfikacji A4' : 'Podgląd PDF A4 na żywo'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditorMode('preview')}
                    className="text-[11px] font-medium text-[#6B7280] hover:text-[#1D1E20] cursor-pointer whitespace-nowrap"
                  >
                    Pełny widok
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintOffer}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3 h-3" />
                    {commercialOutputBlocked ? 'Drukuj specyfikację' : 'Drukuj PDF'}
                  </button>
                </div>
              </div>
              <div className="max-h-[calc(100vh-140px)] overflow-y-auto pr-1 print:max-h-none print:overflow-visible print:pr-0">
                <SalesOfferPrintDocument
                  offer={form}
                  showLineTotalsColumn={showLineTotalsOnPrint}
                  canViewPricing={allowPricing}
                  pricingPending={activePricingPending}
                  compact
                />
              </div>
            </aside>
          )}
          </div>
        )}

        {/* Paste from Excel Modal */}
        {pasteModalOpen && (
          <div className="no-print fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white border border-[#E4E5E7] rounded-lg max-w-2xl w-full p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#1D1E20]">
                    Wklej pozycje bezpośrednio z Excela lub Subiekta
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                    Wklej kolumny rozdzielone tabulatorem:{' '}
                    <span className="font-mono text-[#1D1E20]">Symbol [TAB] Ilość</span> (ceny i
                    opisy pobiorą się automatycznie z katalogu ADD) lub{' '}
                    <span className="font-mono text-[#1D1E20]">
                      Opis [TAB] Symbol [TAB] Ilość [TAB] Cena
                    </span>
                    .
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(false)}
                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Domyślna kategoria dla wklejanych pozycji
                </label>
                <input
                  type="text"
                  list="add-offer-categories"
                  value={pasteCategory}
                  onChange={(e) => setPasteCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Wklej wiersze (Ctrl+V)
                </label>
                <textarea
                  rows={7}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={'4 MP Fixed Dome Camera\tDS-2CD1143G2-LIU\t6\t390\nJunction Box Aluminum\tDS-1260ZJ\t6\t95'}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPasteModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleImportPastedRows}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Dodaj pozycje do oferty
                </button>
              </div>
            </div>
          </div>
        )}
        {aiSingleFieldModal}
      </div>
    );
  }

  // ============================================================================
  // RENDER 2: PRODUCT CATALOG SUB-VIEW
  // ============================================================================
  if (activeSubView === 'catalog') {
    return (
      <div className="space-y-6">
        <div className="space-y-4">
          <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#1D1E20] tracking-tight">
                Oferty handlowe
              </h1>
              <p className="text-sm text-[#4B5563] mt-1">
                Katalog urządzeń — gotowe opisy techniczne, symbole i ceny bazowe netto do wstawiania
                w generatorze ofert.
              </p>
            </div>
          </section>

          <div
            className="flex items-center gap-6 border-b border-[#E4E5E7]"
            role="tablist"
            aria-label="Zakładki modułu Oferty handlowe"
          >
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => onChangeSubView('all')}
              className="pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 border-transparent text-[#525866] hover:text-[#1D1E20] transition-colors whitespace-nowrap cursor-pointer"
            >
              <List className="w-4 h-4" />
              Lista ofert
              <span className="font-mono tabular-nums text-xs text-[#525866]">
                ({offers.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={true}
              onClick={() => onChangeSubView('catalog')}
              className="pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 border-[#E22322] text-[#1D1E20] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Package className="w-4 h-4 text-[#E22322]" />
              Katalog urządzeń
              <span className="font-mono tabular-nums text-xs text-[#525866]">
                ({catalog.length})
              </span>
            </button>
          </div>
        </div>

        {/* Single-Field Loose Device Adder for Katalog urządzeń */}
        {canManageCatalog ? (
        <section className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#1D1E20] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#E22322]" />
                Dodaj urządzenie z jednego pola (luźna informacja)
              </h3>
              <p className="text-xs text-[#6B7280] mt-1">
                Wklej luźną notatkę, fragment maila z hurtowni lub parametry z karty katalogowej
                (jedno albo kilka urządzeń). System uzupełni symbol, kategorię, producenta, cenę
                netto i czysty opis techniczny do PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuickCatalogError(null);
                setQuickCatalogText(
                  'Kamera tubowa Hikvision DS-2CD2047G2H-LIU 4MP ColorVu Hybrid Light 2.8mm IP67 mikrofon slot SD do 512GB PoE — 580 zł netto'
                );
              }}
              className="text-xs font-medium text-[#6B7280] hover:text-[#1D1E20] underline underline-offset-2 cursor-pointer whitespace-nowrap self-start"
            >
              Wstaw przykład
            </button>
          </div>

          <textarea
            rows={3}
            value={quickCatalogText}
            onChange={(e) => {
              setQuickCatalogText(e.target.value);
              if (quickCatalogError) setQuickCatalogError(null);
            }}
            placeholder="Wpisz lub wklej dowolną informację o urządzeniu, np. „Switch PoE Hikvision DS-3E1318P-EI 16 portów PoE 230W 2x combo gigabit zarządzalny za 690 netto” albo wklej kilka linii..."
            className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFB] border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:bg-white focus:outline-none focus:border-[#E22322]"
          />

          {quickCatalogError && (
            <div className="px-3.5 py-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#B91C1C] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{quickCatalogError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-[#6B7280]">
              Ceny brutto zostaną automatycznie przeliczone na netto. Przed zapisem możesz poprawić
              każde pole.
            </span>
            <div className="flex items-center gap-2">
              {quickCatalogText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickCatalogText('');
                    setQuickCatalogError(null);
                    setQuickCatalogDrafts([]);
                  }}
                  className="px-3 py-2 text-xs font-medium text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                >
                  Wyczyść
                </button>
              )}
              <button
                type="button"
                disabled={quickCatalogParsing}
                onClick={handleParseQuickCatalog}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
              >
                {quickCatalogParsing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                )}
                {quickCatalogParsing ? 'Rozpoznawanie...' : 'Rozpoznaj urządzenie'}
              </button>
            </div>
          </div>

          {/* Editable Preview of Parsed Device(s) before saving to Catalog */}
          {quickCatalogDrafts.length > 0 && (
            <div className="pt-4 border-t border-[#E4E5E7] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#1D1E20]">
                  Rozpoznane urządzenia do zapisania ({quickCatalogDrafts.length})
                </p>
                <div className="flex items-center gap-2">
                  {quickCatalogDrafts.length === 1 && (
                    <button
                      type="button"
                      onClick={() => handleOpenDraftInCatalogModal(quickCatalogDrafts[0])}
                      className="px-3 py-1.5 text-xs font-medium add-btn-secondary rounded-md cursor-pointer whitespace-nowrap"
                    >
                      Otwórz w formularzu
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingQuickCatalog}
                    onClick={handleSaveQuickCatalogDrafts}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold add-btn-primary disabled:opacity-60 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {savingQuickCatalog ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {savingQuickCatalog
                      ? 'Zapisywanie...'
                      : quickCatalogDrafts.length === 1
                        ? 'Zapisz w katalogu'
                        : `Zapisz wszystkie (${quickCatalogDrafts.length})`}
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {quickCatalogDrafts.map((draft) => (
                  <div
                    key={draft.draftId}
                    className="p-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#4B5563] mb-1">
                          Symbol / Model *
                        </label>
                        <input
                          type="text"
                          value={draft.symbol}
                          onChange={(e) =>
                            handleUpdateQuickCatalogDraft(draft.draftId, { symbol: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#4B5563] mb-1">
                          Kategoria *
                        </label>
                        <input
                          type="text"
                          list="add-quick-catalog-cats"
                          value={draft.category}
                          onChange={(e) =>
                            handleUpdateQuickCatalogDraft(draft.draftId, {
                              category: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#4B5563] mb-1">
                          Producent
                        </label>
                        <input
                          type="text"
                          value={draft.manufacturer}
                          onChange={(e) =>
                            handleUpdateQuickCatalogDraft(draft.draftId, {
                              manufacturer: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                        />
                      </div>
                      {allowPricing ? (
                        <div>
                          <label className="block text-[11px] font-medium text-[#4B5563] mb-1">
                            Cena bazowa netto (zł)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={draft.unitPriceNet}
                              onChange={(e) =>
                                handleUpdateQuickCatalogDraft(draft.draftId, {
                                  unitPriceNet: roundMoney(Number(e.target.value) || 0),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setQuickCatalogDrafts((prev) =>
                                  prev.filter((d) => d.draftId !== draft.draftId)
                                )
                              }
                              className="p-1.5 text-[#6B7280] hover:text-[#E22322] border border-[#E4E5E7] bg-white rounded cursor-pointer"
                              title="Usuń z listy"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-end justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setQuickCatalogDrafts((prev) =>
                                prev.filter((d) => d.draftId !== draft.draftId)
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#6B7280] hover:text-[#E22322] border border-[#E4E5E7] bg-white rounded cursor-pointer"
                            title="Usuń z listy"
                          >
                            <X className="w-3.5 h-3.5" />
                            Usuń
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#4B5563] mb-1">
                        Opis techniczny (do wydruku PDF) *
                      </label>
                      <textarea
                        rows={3}
                        value={draft.description}
                        onChange={(e) =>
                          handleUpdateQuickCatalogDraft(draft.draftId, {
                            description: e.target.value,
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded focus:outline-none focus:border-[#E22322]"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <datalist id="add-quick-catalog-cats">
                {availableCategories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          )}
        </section>
        ) : (
          <div className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg px-4 py-3 text-xs text-[#4B5563]">
            Katalog w trybie tylko do odczytu — edycja pozycji i cen bazowych jest wyłączona w Twoich uprawnieniach, nadal możesz używać pozycji podczas tworzenia ofert.
          </div>
        )}

        <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Szukaj po symbolu, kategorii lub opisie..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
              />
            </div>
            <span className="text-xs font-mono tabular-nums text-[#6B7280]">
              Pozycji w katalogu: {filteredCatalog.length}
            </span>
          </div>

          {loadingCatalog ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 bg-[#FAFAFB] rounded animate-pulse" />
              ))}
            </div>
          ) : filteredCatalog.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#6B7280]">
              Brak urządzeń spełniających kryteria wyszukiwania.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E5E7]">
              {filteredCatalog.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setViewingCatalogItem(item)}
                  className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#FAFAFB] transition-colors cursor-pointer group"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#525866]">
                      <span className="font-medium text-[#374151]">{item.category}</span>
                      {item.manufacturer && (
                        <>
                          <span>·</span>
                          <span>{item.manufacturer}</span>
                        </>
                      )}
                    </div>
                    <p className="font-mono text-sm font-bold text-[#1D1E20] group-hover:text-[#E22322] transition-colors mt-0.5 whitespace-nowrap truncate">
                      {item.symbol}
                    </p>
                    <p className="text-xs text-[#4B5563] mt-1 line-clamp-2 leading-relaxed">
                      {item.description.replace(/\s*\n+\s*/g, ' · ')}
                    </p>
                  </div>
                  <div
                    className="flex items-center gap-2.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {allowPricing && (
                      <span className="font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                        {formatOfferPln(item.unitPriceNet)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewingCatalogItem(item)}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:text-[#1D1E20] rounded-md cursor-pointer whitespace-nowrap"
                      title="Pełna specyfikacja urządzenia"
                    >
                      Specyfikacja
                    </button>
                    {canManageCatalog && (
                      <button
                        type="button"
                        onClick={() => openEditCatalogModal(item)}
                        className="p-1.5 text-[#525866] hover:text-[#1D1E20] border border-[#E4E5E7] rounded cursor-pointer"
                        title="Edytuj pozycję"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canManageCatalog && canDeleteRecords && (
                      confirmDeleteCatalogId === item.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteCatalogItem(item.id);
                              if (viewingCatalogItem?.id === item.id) {
                                setViewingCatalogItem(null);
                              }
                              setConfirmDeleteCatalogId(null);
                              onToast(`Usunięto ${item.symbol} z katalogu.`);
                            }}
                            className="px-2 py-1 text-xs font-semibold text-white bg-[#E22322] rounded cursor-pointer"
                          >
                            Usuń
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCatalogId(null)}
                            className="px-2 py-1 text-xs text-[#525866] cursor-pointer"
                          >
                            Anuluj
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatalogId(item.id)}
                          className="p-1.5 text-[#525866] hover:text-[#E22322] border border-[#E4E5E7] rounded cursor-pointer"
                          title="Usuń z katalogu"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Catalog Item Specification Slide-Over Drawer */}
        {viewingCatalogItem && (
          <div
            className="fixed inset-0 z-50 flex justify-end bg-black/40"
            role="dialog"
            aria-modal="true"
            aria-label={`Specyfikacja urządzenia ${viewingCatalogItem.symbol}`}
            onClick={() => setViewingCatalogItem(null)}
          >
            <div
              className="w-full max-w-xl bg-white h-full border-l border-[#E4E5E7] shadow-xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#525866]">
                    {viewingCatalogItem.category}
                    {viewingCatalogItem.manufacturer ? ` · ${viewingCatalogItem.manufacturer}` : ''}
                  </p>
                  <h3 className="font-mono text-lg font-bold text-[#1D1E20] mt-0.5 break-all">
                    {viewingCatalogItem.symbol}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingCatalogItem(null)}
                  className="p-1.5 text-[#525866] hover:text-[#1D1E20] rounded-md cursor-pointer"
                  aria-label="Zamknij specyfikację"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5">
                {allowPricing && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg">
                      <p className="text-xs text-[#525866]">Cena bazowa netto</p>
                      <p className="font-mono tabular-nums text-lg font-bold text-[#1D1E20] mt-1">
                        {formatOfferPln(viewingCatalogItem.unitPriceNet)}
                      </p>
                    </div>
                    <div className="p-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg">
                      <p className="text-xs text-[#525866]">Cena bazowa brutto (23% VAT)</p>
                      <p className="font-mono tabular-nums text-lg font-bold text-[#374151] mt-1">
                        {formatOfferPln(roundMoney(viewingCatalogItem.unitPriceNet * 1.23))}
                      </p>
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-semibold text-[#374151] uppercase tracking-wider mb-2">
                    Pełna specyfikacja techniczna (do PDF)
                  </h4>
                  <div className="p-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-lg text-xs text-[#1D1E20] whitespace-pre-line leading-relaxed">
                    {viewingCatalogItem.description}
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 border-t border-[#E4E5E7] bg-[#FAFAFB] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(viewingCatalogItem.symbol).catch(() => {});
                      onToast(`Skopiowano symbol ${viewingCatalogItem.symbol}.`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Kopiuj symbol
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(`${viewingCatalogItem.symbol}\n${viewingCatalogItem.description}`)
                        .catch(() => {});
                      onToast('Skopiowano pełną specyfikację urządzenia.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Kopiuj opis
                  </button>
                </div>

                {canManageCatalog && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewingCatalogItem;
                        setViewingCatalogItem(null);
                        openEditCatalogModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] rounded-md cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edytuj
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Catalog Item Modal */}
        {catalogModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white border border-[#E4E5E7] rounded-lg max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#1D1E20]">
                  {editingCatalogId ? 'Edytuj pozycję katalogową' : 'Nowe urządzenie w katalogu'}
                </h3>
                <button
                  type="button"
                  onClick={() => setCatalogModalOpen(false)}
                  className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!editingCatalogId && (
                <div className="p-3.5 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#1D1E20] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                      Uzupełnij pola z jednego luźnego opisu
                    </label>
                    <button
                      type="button"
                      disabled={modalQuickParsing}
                      onClick={handleAutofillCatalogModalFromLooseText}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] disabled:opacity-60 rounded cursor-pointer whitespace-nowrap"
                    >
                      {modalQuickParsing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3 text-[#E22322]" />
                      )}
                      {modalQuickParsing ? 'Analizuję...' : 'Uzupełnij pola'}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={modalQuickText}
                    onChange={(e) => {
                      setModalQuickText(e.target.value);
                      if (modalQuickError) setModalQuickError(null);
                    }}
                    placeholder="Wklej luźną notatkę, np. „dysk Seagate SkyHawk 6TB ST6000VX001 3.5 cala 5900 obr za 540 zł netto”"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                  {modalQuickError && (
                    <p className="text-[11px] text-[#B91C1C] flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      {modalQuickError}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Kategoria *
                  </label>
                  <input
                    type="text"
                    list="add-catalog-cat-list"
                    value={catalogForm.category}
                    onChange={(e) => setCatalogForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                  <datalist id="add-catalog-cat-list">
                    {DEFAULT_OFFER_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Symbol / Model *
                  </label>
                  <input
                    type="text"
                    value={catalogForm.symbol}
                    onChange={(e) => setCatalogForm((p) => ({ ...p, symbol: e.target.value }))}
                    placeholder="np. DS-2CD2143G2-IU"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Producent
                  </label>
                  <input
                    type="text"
                    value={catalogForm.manufacturer}
                    onChange={(e) =>
                      setCatalogForm((p) => ({ ...p, manufacturer: e.target.value }))
                    }
                    placeholder="Hikvision"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                  />
                </div>
                {allowPricing && (
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Cena bazowa netto (zł)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={catalogForm.unitPriceNet}
                      onChange={(e) =>
                        setCatalogForm((p) => ({
                          ...p,
                          unitPriceNet: roundMoney(Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums text-right bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">
                  Opis techniczny (drukowany w ofercie) *
                </label>
                <textarea
                  rows={5}
                  value={catalogForm.description}
                  onChange={(e) => setCatalogForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Pełna specyfikacja techniczna produktu..."
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCatalogModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  disabled={savingCatalog}
                  onClick={handleSaveCatalogItem}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {savingCatalog ? 'Zapisywanie...' : 'Zapisz w katalogu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER 3: MAIN OFFERS LIST VIEW
  // ============================================================================
  return (
    <div className="space-y-6">
      {/* Module H1 + Horizontal Tabs (Lista ofert | Katalog urządzeń) */}
      <div className="no-print space-y-4">
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#1D1E20] tracking-tight">
              Oferty handlowe
            </h1>
            <p className="text-sm text-[#4B5563] mt-1">
              Generator ofert PDF A4 w standardzie ADD, zestawienie kosztów A–G, rewizje i katalog
              urządzeń.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCreateOffers && (
              <button
                type="button"
                onClick={openAiSingleFieldModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F6F6F7] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                Uzupełnij z 1 pola (AI → PDF)
              </button>
            )}
          </div>
        </section>

        <div
          className="flex items-center gap-6 border-b border-[#E4E5E7]"
          role="tablist"
          aria-label="Zakładki modułu Oferty handlowe"
        >
          <button
            type="button"
            role="tab"
            aria-selected={true}
            onClick={() => onChangeSubView('all')}
            className="pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 border-[#E22322] text-[#1D1E20] transition-colors whitespace-nowrap cursor-pointer"
          >
            <List className="w-4 h-4 text-[#E22322]" />
            Lista ofert
            <span className="font-mono tabular-nums text-xs text-[#525866]">
              ({offers.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            onClick={() => onChangeSubView('catalog')}
            className="pb-3 text-sm font-semibold inline-flex items-center gap-2 border-b-2 border-transparent text-[#525866] hover:text-[#1D1E20] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Package className="w-4 h-4" />
            Katalog urządzeń
            <span className="font-mono tabular-nums text-xs text-[#525866]">
              ({catalog.length})
            </span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-xs text-[#6B7280]">Wartość ofert w toku (netto)</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20] mt-2">
            {loading ? '—' : allowPricing ? formatOfferPln(kpi.pipelineNet, false) : 'Ukryte'}
          </p>
          <p className="text-xs text-[#6B7280] mt-1.5 font-mono tabular-nums">
            Robocze: {kpi.draftCount} · Wysłane: {kpi.sentCount}
          </p>
        </div>

        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-xs text-[#6B7280]">Zaakceptowane oferty (netto)</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-2">
            {loading ? '—' : allowPricing ? formatOfferPln(kpi.acceptedNet, false) : 'Ukryte'}
          </p>
          <p className="text-xs text-[#6B7280] mt-1.5 font-mono tabular-nums">
            Liczba wygranych: {kpi.acceptedCount}
          </p>
        </div>

        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-xs text-[#6B7280]">Wszystkie oferty i rewizje</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20] mt-2">
            {loading ? '—' : offers.length}
          </p>
          <p className="text-xs text-[#6B7280] mt-1.5">Wspólna baza działu handlowego</p>
        </div>

        <div className="bg-white border border-[#E4E5E7] rounded-lg p-5">
          <p className="text-xs text-[#6B7280]">Katalog urządzeń ADD</p>
          <p className="font-display text-2xl font-bold font-mono tabular-nums text-[#1D1E20] mt-2">
            {loadingCatalog ? '—' : catalog.length}
          </p>
          <p className="text-xs text-[#6B7280] mt-1.5">
            {allowPricing ? 'Gotowe opisy i ceny bazowe' : 'Opisy techniczne urządzeń'}
          </p>
        </div>
      </section>

      {/* Inline Single-Field Quick Composer (Loose brief -> Catalog prices -> Ready ADD PDF) */}
      {canCreateOffers && (
      <section className="no-print bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#1D1E20]">
              Szybka oferta PDF z jednego pola
            </h3>
            <p className="text-xs text-[#6B7280] mt-0.5 leading-relaxed">
              Wpisz luźnym tekstem firmę, obiekt, <strong>wybrane przez siebie produkty</strong>{' '}
              (wystarczą symbole i ilości — brakujące ceny pobiorą się automatycznie z katalogu ADD)
              oraz koszty C–G.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 text-xs">
            <button
              type="button"
              disabled={aiParsing}
              onClick={() => {
                setAiBriefText(SINGLE_FIELD_OFFER_EXAMPLE);
                setAiError(null);
              }}
              className="font-medium text-[#E22322] hover:text-[#B81918] cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              Wstaw przykład
            </button>
            {aiBriefText.trim() && (
              <button
                type="button"
                disabled={aiParsing}
                onClick={() => {
                  setAiBriefText('');
                  setAiError(null);
                }}
                className="text-[#6B7280] hover:text-[#1D1E20] cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Wyczyść
              </button>
            )}
          </div>
        </div>

        {activeCompanies.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={aiSelectedCompanyId}
              onChange={(e) => {
                const id = e.target.value;
                setAiSelectedCompanyId(id);
                const found = activeCompanies.find((c) => c.id === id);
                setAiSelectedSiteId(found?.sites[0]?.id || '');
              }}
              className="w-full px-3 py-2 text-xs bg-[#FAFAFB] border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:bg-white focus:border-[#E22322]"
            >
              <option value="">Opcjonalnie: wybierz firmę z kartoteki B2B (lub wpisz poniżej)</option>
              {activeCompanies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.companyName}
                  {company.nip ? ` (NIP: ${company.nip})` : ''}
                </option>
              ))}
            </select>
            <select
              value={aiSelectedSiteId}
              disabled={!aiSelectedCompanyObj || aiSelectedCompanyObj.sites.length === 0}
              onChange={(e) => setAiSelectedSiteId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FAFAFB] border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:bg-white focus:border-[#E22322] disabled:bg-[#F3F4F6] disabled:text-[#9CA3AF]"
            >
              <option value="">
                {aiSelectedCompanyObj
                  ? aiSelectedCompanyObj.sites.length > 0
                    ? 'Wybierz obiekt techniczny...'
                    : 'Brak zapisanych obiektów dla firmy'
                  : 'Obiekt techniczny (po wyborze firmy)'}
              </option>
              {aiSelectedCompanyObj?.sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                  {site.address ? ` — ${site.address}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <textarea
          rows={5}
          value={aiBriefText}
          onChange={(e) => setAiBriefText(e.target.value)}
          placeholder="np. Oferta CCTV dla Szkoły Podstawowej nr 3 (obiekt: budynek główny). Produkty: 1x DS-7732NXI-I4/S, 2x ST6000VX001, 6x DS-2CD1143G2-LIU, 1x DS-3E1318P-EI/M. Materiały 1200 zł, montaż 2500 zł, uruchomienie 900 zł, ważność 21 dni."
          className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
        />

        {aiError && !aiBriefModalOpen && (
          <div className="bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#E22322] shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#4B5563] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={aiOpenPreviewImmediately}
              onChange={(e) => setAiOpenPreviewImmediately(e.target.checked)}
              className="rounded border-[#D4D6DA] accent-[#E22322]"
            />
            Od razu otwórz gotowy dokument PDF A4
          </label>
          <button
            type="button"
            disabled={aiParsing || aiBriefText.trim().length < 8}
            onClick={handleRunAiSingleFieldParse}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D1E20] hover:bg-[#333333] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            {aiParsing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Analiza opisu i pobieranie cen...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Uzupełnij ofertę i utwórz PDF
              </>
            )}
          </button>
        </div>
      </section>
      )}

      {/* Main Offers List Card */}
      <section className="no-print bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E5E7] flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            {(
              [
                { id: 'all', label: 'Wszystkie', count: offers.length },
                { id: 'draft', label: 'Robocze', count: kpi.draftCount },
                { id: 'sent', label: 'Wysłane', count: kpi.sentCount },
                { id: 'accepted', label: 'Zaakceptowane', count: kpi.acceptedCount },
              ] as const
            ).map((tab) => {
              const active = activeSubView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeSubView(tab.id)}
                  className={`pb-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#E22322] text-[#1D1E20] font-semibold'
                      : 'border-transparent text-[#6B7280] hover:text-[#1D1E20]'
                  }`}
                >
                  {tab.label}
                  <span className="ml-1.5 font-mono tabular-nums text-[11px] text-[#6B7280]">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Szukaj nr ref., klienta, obiektu..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-[#D4D6DA] rounded-md focus:outline-none focus:border-[#E22322]"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 bg-[#FAFAFB] rounded animate-pulse" />
            ))}
          </div>
        ) : filteredOffers.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#1D1E20]">
              {offers.length === 0
                ? 'Brak jeszcze ofert w generatorze.'
                : 'Brak ofert spełniających wybrane filtry.'}
            </p>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto">
              Utwórz pierwszą ofertę w nowym standardzie ADD lub wygeneruj przykładową ofertę CCTV
              Hikvision, aby zobaczyć gotowy wydruk PDF A4.
            </p>
            {canCreateOffers && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={openAiSingleFieldModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E22322]" />
                  Uzupełnij z jednego pola (AI → PDF)
                </button>
                <button
                  type="button"
                  onClick={openNewOfferEditor}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1D1E20] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Utwórz ręcznie
                </button>
                {offers.length === 0 && (
                  <button
                    type="button"
                    disabled={seedingSample}
                    onClick={handleSeedDemo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    <Database className="w-3.5 h-3.5" />
                    {seedingSample ? 'Tworzenie...' : 'Załaduj przykładową ofertę CCTV'}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E4E5E7]">
            {filteredOffers.map((offer) => {
              const statusMeta = getOfferStatusMeta(offer.status);
              const isBusy = busyOfferId === offer.id;
              const isPendingRepricing = offer.pricingStatus === 'pending_repricing';
              const rowCanEdit =
                canEditOffers && !(offer.status === 'accepted' && !allowEditAccepted);
              const rowCommercialBlocked = !allowPricing || isPendingRepricing;
              return (
                <div
                  key={offer.id}
                  className="px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-[#FAFAFB] transition-colors"
                >
                  <div
                    className="min-w-0 flex-1 cursor-pointer"
                    onClick={() =>
                      openEditOfferEditor(
                        offer,
                        rowCanEdit ? 'form' : 'preview'
                      )
                    }
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-bold text-[#1D1E20] tabular-nums whitespace-nowrap">
                        {offer.refNumber}
                      </span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span className={`font-semibold whitespace-nowrap ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                      {isPendingRepricing && (
                        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-900 rounded whitespace-nowrap">
                          Wymaga wyceny
                        </span>
                      )}
                      <span className="text-[#9CA3AF]">·</span>
                      <span className="font-mono tabular-nums text-[#525866] whitespace-nowrap">
                        {offer.documentDate}
                      </span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span className="text-[#525866]">{offer.preparedBy}</span>
                    </div>

                    <p className="text-sm font-semibold text-[#1D1E20] mt-1 truncate">
                      {offer.clientName}
                      {offer.siteName ? ` — ${offer.siteName}` : ''}
                    </p>

                    <p className="text-xs text-[#525866] mt-0.5 truncate">
                      {offer.installationType || 'Instalacja'}
                      {offer.systemName ? ` · ${offer.systemName}` : ''}
                      {' · '}
                      {(offer.equipmentItems || []).length} poz. sprzętowych
                      {offer.revisionDescription ? ` · ${offer.revisionDescription}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3 shrink-0">
                    {/* Value & inline status */}
                    {allowPricing ? (
                      <div className="text-left xl:text-right mr-1">
                        <p className="font-mono tabular-nums text-sm font-bold text-[#1D1E20] whitespace-nowrap">
                          {formatOfferPln(offer.totalNet)}
                        </p>
                        <p className="font-mono tabular-nums text-[11px] text-[#525866] whitespace-nowrap">
                          Sprzęt: {formatOfferPln(offer.equipmentTotalNet, false)}
                        </p>
                      </div>
                    ) : (
                      <div className="text-left xl:text-right mr-1">
                        <p className="text-xs font-medium text-[#6B7280] whitespace-nowrap">
                          Zakres techniczny
                        </p>
                      </div>
                    )}

                    <select
                      aria-label={`Zmień status oferty ${offer.refNumber}`}
                      disabled={!rowCanEdit}
                      title={
                        offer.status === 'accepted' && !allowEditAccepted
                          ? 'Brak uprawnień do zmiany statusu zaakceptowanej oferty'
                          : !canEditOffers
                            ? 'Brak uprawnień do edycji ofert'
                            : undefined
                      }
                      value={offer.status}
                      onChange={async (e) => {
                        const nextStatus = e.target.value as SalesOfferStatus;
                        await onUpdateOfferStatus(offer.id, nextStatus);
                        onToast(
                          `Status oferty ${offer.refNumber}: ${getOfferStatusMeta(nextStatus).label}.`
                        );
                      }}
                      className="h-8 px-2.5 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] disabled:bg-[#F3F4F6] disabled:text-[#6B7280] disabled:cursor-not-allowed"
                    >
                      <option value="draft">Wersja robocza</option>
                      <option value="sent">Wysłana</option>
                      <option value="accepted">Zaakceptowana</option>
                      <option value="rejected">Odrzucona</option>
                    </select>

                    {/* Slimmed row actions: Primary Edytuj + ⋮ dropdown */}
                    <SalesOfferRowMenu
                      offer={offer}
                      busy={isBusy}
                      canEdit={rowCanEdit}
                      canCreate={canCreateOffers}
                      canExport={canExportOffers}
                      canSendEmail={!rowCommercialBlocked}
                      emailDisabledReason={
                        !allowPricing
                          ? 'Wysyłka oferty handlowej wymaga uprawnienia do cen sprzedaży (finance.offers_pricing)'
                          : 'Oferta wymaga ponownej wyceny po zmianie zakresu (pending_repricing)'
                      }
                      previewLabel={
                        rowCommercialBlocked
                          ? 'Specyfikacja techniczna A4'
                          : 'Podgląd / PDF A4'
                      }
                      canDelete={
                        canDeleteRecords &&
                        (isAdmin || (Boolean(currentUserUid) && offer.ownerId === currentUserUid))
                      }
                      onEdit={(o) =>
                        openEditOfferEditor(
                          o,
                          rowCanEdit ? 'form' : 'preview'
                        )
                      }
                      onPreviewPdf={(o) => openPreviewOffer(o)}
                      onDuplicateRevision={(o) => handleCreateRevisionFromOffer(o)}
                      onSendEmail={(o) => onSendOfferEmail(o)}
                      onExportCsv={(o) => void handleExportCsv(o)}
                      onConvertToHikvisionOrder={
                        onConvertToHikvisionOrder
                          ? async (o) => {
                              setBusyOfferId(o.id);
                              try {
                                await onConvertToHikvisionOrder(o);
                              } finally {
                                setBusyOfferId(null);
                              }
                            }
                          : undefined
                      }
                      onDelete={async (o) => {
                        await onDeleteOffer(o.id);
                        onToast(`Usunięto ofertę ${o.refNumber}.`);
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Print Preview Modal (from list view) */}
      {previewOffer && (() => {
        const previewPending = previewOffer.pricingStatus === 'pending_repricing';
        const previewCommercialBlocked = !allowPricing || previewPending;
        return (
        <div className="fixed inset-0 z-50 bg-black/50 overflow-y-auto p-4 sm:p-8 offer-print-shell">
          <div className="no-print max-w-[820px] mx-auto mb-4 bg-white border border-[#E4E5E7] rounded-lg px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-display text-sm font-bold text-[#1D1E20]">
                {previewCommercialBlocked
                  ? `Specyfikacja techniczna ${previewOffer.refNumber}`
                  : `Podgląd oferty ${previewOffer.refNumber}`}
              </p>
              {!previewCommercialBlocked && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[#6B7280] mt-0.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showLineTotalsOnPrint}
                    onChange={(e) => setShowLineTotalsOnPrint(e.target.checked)}
                    className="rounded border-[#D4D6DA] accent-[#E22322]"
                  />
                  Pokaż kolumnę „Wartość” w zestawieniu urządzeń
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePrintOffer}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {previewCommercialBlocked
                  ? 'Drukuj specyfikację techniczną (PDF)'
                  : 'Drukuj / Zapisz PDF'}
              </button>
              {canExportOffers && (
                <button
                  type="button"
                  onClick={() => void handleExportCsv(previewOffer)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              )}
              <button
                type="button"
                disabled={previewCommercialBlocked}
                title={
                  !allowPricing
                    ? 'Wysyłka oferty handlowej wymaga uprawnienia do cen sprzedaży (finance.offers_pricing)'
                    : previewPending
                      ? 'Oferta wymaga ponownej wyceny po zmianie zakresu (pending_repricing)'
                      : undefined
                }
                onClick={() => {
                  const target = previewOffer;
                  setPreviewOffer(null);
                  onSendOfferEmail(target);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-45 disabled:cursor-not-allowed rounded-md cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                Wyślij Gmail
              </button>
              <button
                type="button"
                onClick={() => setPreviewOffer(null)}
                className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] border border-[#D4D6DA] rounded-md cursor-pointer"
                aria-label="Zamknij podgląd"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <SalesOfferPrintDocument
            offer={previewOffer}
            showLineTotalsColumn={showLineTotalsOnPrint}
            canViewPricing={allowPricing}
            pricingPending={previewPending}
          />
        </div>
        );
      })()}
      {aiSingleFieldModal}
    </div>
  );
}
