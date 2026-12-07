import type {
  OfferCatalogItem,
  OfferCatalogItemFormData,
  OfferCatalogPrivatePricing,
  SalesOffer,
  SalesOfferEquipmentItem,
  SalesOfferFormData,
  SalesOfferPrivateMargins,
  SalesOfferPrivatePricing,
  SalesOfferStatus,
} from '../types/admin';
import { getTodayIso } from './adminUtils';
import { formatNumberPl } from './fleetUtils';

export const ADD_COMPANY_OFFER_HEADER = {
  companyName: 'ADD',
  address: '03-735 Warszawa, ul. Ząbkowska 18 paw. U11',
  phone: 'tel. +48 222 668 648',
  emailWebsite: 'e-mail: handlowy@add.pl, www.add.pl',
  logoPath: '/assets/aistudio/logo_add_79e45cd0.svg',
} as const;

export const DEFAULT_OFFER_CATEGORIES: string[] = [
  'Rejestratory NVR HIK',
  'Dyski HDD',
  'IP Cameras / Bullet - HIK',
  'IP Cameras / Dome - HIK',
  'Przełączniki Sieciowe PoE / Switch PoE',
  'Akcesoria montażowe i uchwyty',
  'Kontrola dostępu (KD)',
  'System SSWiN / Alarm',
  'Szafy RACK i zasilanie awaryjne UPS',
];

export const DEFAULT_COMMERCIAL_TERMS =
  'Ceny podane w ofercie są cenami netto (należy doliczyć podatek VAT 23%).\nTermin realizacji: do 14 dni roboczych od daty otrzymania pisemnego zamówienia.\nWarunki płatności: przelew 14 dni od daty wystawienia faktury.\nGwarancja na urządzenia: zgodnie z warunkami producenta (standardowo 24–36 miesięcy).';

export const DEFAULT_OFFER_CATALOG_ITEMS: OfferCatalogItemFormData[] = [
  {
    category: 'Rejestratory NVR HIK',
    symbol: 'DS-7732NXI-I4/S',
    manufacturer: 'Hikvision',
    unitPriceNet: 3250,
    description:
      '32-ch 1.5U 8K NVR\nH.265+/H.265/H.264+/H.264 video formats\nUp to 32-ch IP camera inputs\nUp to 32-ch@1080p decoding capacity\nUp to 320 Mbps incoming bandwidth',
  },
  {
    category: 'Rejestratory NVR HIK',
    symbol: 'DS-7616NXI-K2',
    manufacturer: 'Hikvision',
    unitPriceNet: 1290,
    description:
      '16-ch 1U AcuSense 4K NVR\nH.265+/H.265/H.264+/H.264 video formats\nUp to 16-ch IP camera inputs, 2 SATA interfaces\nUp to 160 Mbps incoming bandwidth',
  },
  {
    category: 'Dyski HDD',
    symbol: 'ST6000VX001',
    manufacturer: 'Seagate',
    unitPriceNet: 680,
    description: 'Dysk HDD Seagate Skyhawk ST6000VX001 (6 TB ; 3.5"; 256 MB; 5900 obr/min)',
  },
  {
    category: 'Dyski HDD',
    symbol: 'ST4000VX016',
    manufacturer: 'Seagate',
    unitPriceNet: 490,
    description: 'Dysk HDD Seagate Skyhawk ST4000VX016 (4 TB ; 3.5"; 256 MB; praca ciągła 24/7)',
  },
  {
    category: 'IP Cameras / Bullet - HIK',
    symbol: 'DS-2CD2T46G2-ISU/SL',
    manufacturer: 'Hikvision',
    unitPriceNet: 890,
    description:
      '1/3" Progressive CMOS, ICR, 2560 × 1440: 20fps P / N ; H.265+/H.265/H.264+&H.264, WDR, 3D DNR, BLC, IR or white light range: up to 50m, Built-in microphone, SD Card Slot up to 256GB , DC12V & PoE, Support mobile monitoring via Hik-Connect\n*-S: alarm and audio\n*power supply is not included',
  },
  {
    category: 'IP Cameras / Bullet - HIK',
    symbol: 'DS-1260ZJ',
    manufacturer: 'Hikvision',
    unitPriceNet: 95,
    description: 'Junction Box\nAluminum Alloy\nHikvision White',
  },
  {
    category: 'IP Cameras / Dome - HIK',
    symbol: 'DS-2CD2143G2-IU',
    manufacturer: 'Hikvision',
    unitPriceNet: 640,
    description:
      '1/3" Progressive CMOS, ICR, 2560 × 1440: 20fps P / N ; H.265+/H.265/H.264+&H.264, DWDR, 3D DNR, BLC, IR or white light range: up to 30m, Built-in microphone & speaker, audio & strobe light alarm, DC12V & PoE, Support mobile monitoring via Hik-Connect;\n*power supply is not included',
  },
  {
    category: 'IP Cameras / Dome - HIK',
    symbol: 'DS-2CD1143G2-LIU',
    manufacturer: 'Hikvision',
    unitPriceNet: 390,
    description:
      '4 MP MD2.0 Fixed Dome Network Camera\nHigh quality imaging with 4 MP resolution\nSupport Human and Vehicle Detection\nWater and dust resistant (IP67) and vandal resistant (IK10)\nClear imaging even with strong back lighting due to 120 dB WDR\nEfficient H.265+ compression technology\nEXIR 2.0: advanced infrared technology with long IR range',
  },
  {
    category: 'Przełączniki Sieciowe PoE / Switch PoE',
    symbol: 'DS-3E1318P-EI/M',
    manufacturer: 'Hikvision',
    unitPriceNet: 980,
    description:
      'L2, Smart Managed, 16 10/100M RJ45 PoE ports, 2 Gigabit combo ports, 802.3af/at, PoE power budget 230W, Max. 300 meter long distance PoE transmission, Visualized Topology Management, Network Health Monitor, Real-Time Alarm Push and Video Control and Preview',
  },
];

export function generateEquipmentRowId(): string {
  return `eq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function generateOfferRefNumber(
  existingOffers: Pick<SalesOffer, 'refNumber'>[],
  dateIso?: string
): string {
  const iso = dateIso && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dateIso) ? dateIso : getTodayIso();
  const yy = iso.slice(2, 4);
  const mm = iso.slice(5, 7);
  const dd = iso.slice(8, 10);
  const datePrefix = `${yy}${mm}${dd}`;

  let maxSeq = 0;
  for (const offer of existingOffers) {
    const m = offer.refNumber.match(new RegExp(`^${datePrefix}(\\d{2})`));
    if (m) {
      const seq = Number(m[1]);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(2, '0');
  return `${datePrefix}${nextSeq}_v1`;
}

export function bumpOfferRefRevision(refNumber: string, currentRevision: number): {
  nextRefNumber: string;
  nextRevisionNumber: number;
} {
  const nextRev = Math.min(99, Math.max(1, Math.round(currentRevision || 1)) + 1);
  const base = refNumber.replace(/_v\d+$/i, '').trim() || generateOfferRefNumber([]);
  return {
    nextRefNumber: `${base}_v${nextRev}`,
    nextRevisionNumber: nextRev,
  };
}

export interface SalesOfferTotals {
  equipmentTotalNet: number; // B
  installationMaterialsNet: number; // C
  cablingWorkNet: number; // D1
  mountingWorkNet: number; // D2
  commissioningWorkNet: number; // D3
  totalWorkNet: number; // D = D1 + D2 + D3
  trainingNet: number; // E
  designDocsNet: number; // F
  asBuiltDocsNet: number; // G
  totalNet: number; // A = B + C + D + E + F + G
  vat23: number;
  totalGross: number;
  equipmentPurchaseTotal: number;
  equipmentMarginNet: number;
  equipmentMarginPct: number | null;
  hasAnyPurchaseCost: boolean;
  totalUnitsCount: number;
}

export function roundMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

export function computeSalesOfferTotals(
  data: Pick<
    SalesOfferFormData,
    | 'equipmentItems'
    | 'installationMaterialsNet'
    | 'cablingWorkNet'
    | 'mountingWorkNet'
    | 'commissioningWorkNet'
    | 'trainingNet'
    | 'designDocsNet'
    | 'asBuiltDocsNet'
  >
): SalesOfferTotals {
  let equipmentTotalNet = 0;
  let equipmentPurchaseTotal = 0;
  let hasPurchaseData = false;
  let totalUnitsCount = 0;

  for (const item of data.equipmentItems || []) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const unit = Math.max(0, Number(item.unitPriceNet) || 0);
    equipmentTotalNet += qty * unit;
    totalUnitsCount += qty;

    if (typeof item.purchasePriceNet === 'number' && item.purchasePriceNet > 0) {
      hasPurchaseData = true;
      equipmentPurchaseTotal += qty * item.purchasePriceNet;
    }
  }

  equipmentTotalNet = roundMoney(equipmentTotalNet);
  equipmentPurchaseTotal = roundMoney(equipmentPurchaseTotal);

  const installationMaterialsNet = roundMoney(data.installationMaterialsNet);
  const cablingWorkNet = roundMoney(data.cablingWorkNet);
  const mountingWorkNet = roundMoney(data.mountingWorkNet);
  const commissioningWorkNet = roundMoney(data.commissioningWorkNet);
  const totalWorkNet = roundMoney(cablingWorkNet + mountingWorkNet + commissioningWorkNet);
  const trainingNet = roundMoney(data.trainingNet);
  const designDocsNet = roundMoney(data.designDocsNet);
  const asBuiltDocsNet = roundMoney(data.asBuiltDocsNet);

  const totalNet = roundMoney(
    equipmentTotalNet +
      installationMaterialsNet +
      totalWorkNet +
      trainingNet +
      designDocsNet +
      asBuiltDocsNet
  );
  const vat23 = roundMoney(totalNet * 0.23);
  const totalGross = roundMoney(totalNet + vat23);

  const equipmentMarginNet = hasPurchaseData
    ? roundMoney(equipmentTotalNet - equipmentPurchaseTotal)
    : 0;
  const equipmentMarginPct =
    hasPurchaseData && equipmentTotalNet > 0
      ? Math.round(((equipmentTotalNet - equipmentPurchaseTotal) / equipmentTotalNet) * 1000) / 10
      : null;

  return {
    equipmentTotalNet,
    installationMaterialsNet,
    cablingWorkNet,
    mountingWorkNet,
    commissioningWorkNet,
    totalWorkNet,
    trainingNet,
    designDocsNet,
    asBuiltDocsNet,
    totalNet,
    vat23,
    totalGross,
    equipmentPurchaseTotal,
    equipmentMarginNet,
    equipmentMarginPct,
    hasAnyPurchaseCost: hasPurchaseData,
    totalUnitsCount,
  };
}

export function formatOfferPln(value: number, showDecimals = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (!showDecimals && Math.abs(safe - Math.round(safe)) < 0.005) {
    return `${formatNumberPl(Math.round(safe))} zł`;
  }
  return `${formatNumberPl(safe, {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })} zł`;
}

export function getOfferStatusMeta(status: SalesOfferStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'draft':
      return { label: 'Wersja robocza', textClass: 'text-[#4B5563]' };
    case 'sent':
      return { label: 'Wysłana do klienta', textClass: 'text-amber-700' };
    case 'accepted':
      return { label: 'Zaakceptowana', textClass: 'text-emerald-700' };
    case 'rejected':
      return { label: 'Odrzucona / nieaktualna', textClass: 'text-[#E22322]' };
  }
}

export interface GroupedEquipmentSection {
  category: string;
  groupIndex: number;
  rows: {
    item: SalesOfferEquipmentItem;
    lineNumber: number;
    lineTotal: number;
  }[];
  sectionTotal: number;
}

/**
 * Groups equipment items preserving first-seen category order,
 * assigning sequential L.p. numbers just like ADD's Excel offer sheet.
 */
export function groupOfferEquipment(
  items: SalesOfferEquipmentItem[]
): GroupedEquipmentSection[] {
  const categoryOrder: string[] = [];
  const map = new Map<string, SalesOfferEquipmentItem[]>();

  for (const item of items) {
    const cat = (item.category || 'Urządzenia pozostałe').trim() || 'Urządzenia pozostałe';
    if (!map.has(cat)) {
      categoryOrder.push(cat);
      map.set(cat, []);
    }
    map.get(cat)!.push(item);
  }

  let runningIndex = 1;
  return categoryOrder.map((category) => {
    const groupIndex = runningIndex++;
    const list = map.get(category) || [];
    let sectionTotal = 0;
    const rows = list.map((item) => {
      const lineNumber = runningIndex++;
      const lineTotal = roundMoney((Number(item.quantity) || 0) * (Number(item.unitPriceNet) || 0));
      sectionTotal += lineTotal;
      return { item, lineNumber, lineTotal };
    });
    return {
      category,
      groupIndex,
      rows,
      sectionTotal: roundMoney(sectionTotal),
    };
  });
}

export function normalizeCatalogSymbol(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s/_-]+/g, '');
}

/**
 * Deterministic lookup of a product in ADD's equipment catalog by symbol (exact or prefix/contains)
 * or by symbol appearing inside the row description.
 */
export function findMatchingCatalogItem(
  row: Pick<SalesOfferEquipmentItem, 'symbol' | 'description'>,
  catalog: OfferCatalogItem[]
): OfferCatalogItem | null {
  if (!catalog || catalog.length === 0) return null;

  const normRowSymbol = normalizeCatalogSymbol(row.symbol || '');
  if (normRowSymbol.length >= 3) {
    // 1. Exact normalized symbol match
    const exact = catalog.find((c) => normalizeCatalogSymbol(c.symbol) === normRowSymbol);
    if (exact) return exact;

    // 2. Prefix / contains match for slightly shortened/extended Hikvision model codes
    if (normRowSymbol.length >= 6) {
      const partial = catalog.find((c) => {
        const normCat = normalizeCatalogSymbol(c.symbol);
        return (
          normCat.length >= 6 &&
          (normCat.startsWith(normRowSymbol) ||
            normRowSymbol.startsWith(normCat) ||
            normCat.includes(normRowSymbol))
        );
      });
      if (partial) return partial;
    }
  }

  // 3. Fallback: catalog symbol mentioned inside description
  const normDesc = normalizeCatalogSymbol(row.description || '');
  if (normDesc.length >= 6) {
    const fromDesc = catalog.find((c) => {
      const normCat = normalizeCatalogSymbol(c.symbol);
      return normCat.length >= 6 && normDesc.includes(normCat);
    });
    if (fromDesc) return fromDesc;
  }

  return null;
}

/**
 * Auto-fetches prices, full descriptions, and categories from ADD's equipment catalog
 * for rows chosen by the sales rep. Never invents or adds extra products.
 */
export function syncEquipmentWithCatalog(
  items: SalesOfferEquipmentItem[],
  catalog: OfferCatalogItem[],
  options: { overwriteExistingPrices?: boolean; overwriteDescriptions?: boolean } = {}
): {
  items: SalesOfferEquipmentItem[];
  matchedCount: number;
  pricedCount: number;
  enrichedDescriptionCount: number;
} {
  let matchedCount = 0;
  let pricedCount = 0;
  let enrichedDescriptionCount = 0;

  const updated = items.map((row) => {
    const match = findMatchingCatalogItem(row, catalog);
    if (!match) return row;

    matchedCount += 1;
    const nextRow: SalesOfferEquipmentItem = { ...row };

    if (!nextRow.symbol.trim()) {
      nextRow.symbol = match.symbol;
    }
    if (!nextRow.category.trim() || nextRow.category === 'Urządzenia') {
      nextRow.category = match.category;
    }

    const shouldUpdatePrice =
      match.unitPriceNet > 0 &&
      (options.overwriteExistingPrices
        ? Math.abs(nextRow.unitPriceNet - match.unitPriceNet) > 0.005
        : !nextRow.unitPriceNet || nextRow.unitPriceNet <= 0);

    if (shouldUpdatePrice) {
      nextRow.unitPriceNet = roundMoney(match.unitPriceNet);
      pricedCount += 1;
    }

    const descTrimmed = nextRow.description.trim();
    const shouldEnrichDesc =
      Boolean(match.description.trim()) &&
      (options.overwriteDescriptions ||
        !descTrimmed ||
        descTrimmed === 'Urządzenie' ||
        normalizeCatalogSymbol(descTrimmed) === normalizeCatalogSymbol(match.symbol));

    if (shouldEnrichDesc && descTrimmed !== match.description.trim()) {
      nextRow.description = match.description;
      enrichedDescriptionCount += 1;
    }

    return nextRow;
  });

  return {
    items: updated,
    matchedCount,
    pricedCount,
    enrichedDescriptionCount,
  };
}

/**
 * Parses pasted tab-separated rows from Excel or Subiekt GT:
 * Supported formats per line:
 *  - Symbol \t Ilość (auto-fetches price & description from catalog)
 *  - Opis \t Symbol \t Ilość (auto-fetches price from catalog)
 *  - Opis \t Symbol \t Ilość \t Cena
 *  - Kategoria \t Opis \t Symbol \t Ilość \t Cena
 */
export function parsePastedEquipmentRows(
  rawText: string,
  defaultCategory: string,
  catalog: OfferCatalogItem[] = []
): SalesOfferEquipmentItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: SalesOfferEquipmentItem[] = [];
  for (const line of lines) {
    const cols = line.split('\t').map((c) => c.trim());
    if (cols.length === 0) continue;

    // Skip obvious header lines
    const firstLower = cols[0].toLowerCase();
    if (
      firstLower === 'opis' ||
      firstLower === 'opis produktu' ||
      firstLower === 'symbol' ||
      firstLower === 'l.p.' ||
      firstLower === 'lp'
    ) {
      continue;
    }

    const parsePolishNum = (s: string | undefined, fallback: number): number => {
      if (!s) return fallback;
      const cleaned = s
        .replace(/\s+/g, '')
        .replace(/zł|pln|szt\.?/gi, '')
        .replace(',', '.');
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? n : fallback;
    };

    const looksNumeric = (s: string | undefined): boolean => {
      if (!s) return false;
      const cleaned = s
        .replace(/\s+/g, '')
        .replace(/zł|pln|szt\.?/gi, '')
        .replace(',', '.');
      return cleaned.length > 0 && Number.isFinite(Number(cleaned));
    };

    if (cols.length >= 5) {
      parsed.push({
        id: generateEquipmentRowId(),
        category: cols[0] || defaultCategory,
        description: cols[1] || 'Urządzenie',
        symbol: cols[2] || '',
        quantity: Math.max(1, Math.round(parsePolishNum(cols[3], 1))),
        unitPriceNet: roundMoney(parsePolishNum(cols[4], 0)),
      });
    } else if (cols.length === 4) {
      parsed.push({
        id: generateEquipmentRowId(),
        category: defaultCategory,
        description: cols[0] || 'Urządzenie',
        symbol: cols[1] || '',
        quantity: Math.max(1, Math.round(parsePolishNum(cols[2], 1))),
        unitPriceNet: roundMoney(parsePolishNum(cols[3], 0)),
      });
    } else if (cols.length === 3) {
      // Could be: Symbol | Ilość | Cena OR Opis | Symbol | Ilość (without price) OR Opis | Symbol | Cena
      if (looksNumeric(cols[1]) && looksNumeric(cols[2])) {
        parsed.push({
          id: generateEquipmentRowId(),
          category: defaultCategory,
          description: '',
          symbol: cols[0] || '',
          quantity: Math.max(1, Math.round(parsePolishNum(cols[1], 1))),
          unitPriceNet: roundMoney(parsePolishNum(cols[2], 0)),
        });
      } else {
        const thirdNum = parsePolishNum(cols[2], 0);
        const matchesCatalog = Boolean(
          findMatchingCatalogItem({ symbol: cols[1], description: cols[0] }, catalog)
        );
        const treatThirdAsQty =
          matchesCatalog && Number.isInteger(thirdNum) && thirdNum >= 1 && thirdNum <= 250;
        parsed.push({
          id: generateEquipmentRowId(),
          category: defaultCategory,
          description: cols[0] || 'Urządzenie',
          symbol: cols[1] || '',
          quantity: treatThirdAsQty ? thirdNum : 1,
          unitPriceNet: treatThirdAsQty ? 0 : roundMoney(thirdNum),
        });
      }
    } else if (cols.length === 2) {
      if (looksNumeric(cols[1])) {
        // Format: Symbol \t Ilość (auto-fill description & price from catalog)
        parsed.push({
          id: generateEquipmentRowId(),
          category: defaultCategory,
          description: '',
          symbol: cols[0] || '',
          quantity: Math.max(1, Math.round(parsePolishNum(cols[1], 1))),
          unitPriceNet: 0,
        });
      } else {
        parsed.push({
          id: generateEquipmentRowId(),
          category: defaultCategory,
          description: cols[0] || 'Urządzenie',
          symbol: cols[1] || '',
          quantity: 1,
          unitPriceNet: 0,
        });
      }
    } else if (cols.length === 1 && catalog.length > 0) {
      const catMatch = findMatchingCatalogItem({ symbol: cols[0], description: cols[0] }, catalog);
      if (catMatch) {
        parsed.push({
          id: generateEquipmentRowId(),
          category: catMatch.category,
          description: '',
          symbol: catMatch.symbol,
          quantity: 1,
          unitPriceNet: 0,
        });
      }
    }
  }

  return parsed;
}

export function buildOfferCsvExport(
  offer: SalesOffer,
  options?: { canViewPricing?: boolean }
): string {
  const isPending = offer.pricingStatus === 'pending_repricing';
  const canViewPricing = options?.canViewPricing ?? false;
  const showPricing = canViewPricing && !isPending;
  const totals = computeSalesOfferTotals(offer);
  const groups = groupOfferEquipment(offer.equipmentItems);
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines: string[] = [
    ['OFERTA ADD', offer.refNumber].map(esc).join(';'),
    ['Klient', offer.clientName].map(esc).join(';'),
    ['Obiekt', offer.siteName].map(esc).join(';'),
    ['Data dokumentu', offer.documentDate].map(esc).join(';'),
    ['Rewizja', offer.revisionDescription || `v${offer.revisionNumber}`].map(esc).join(';'),
    ['Instalacja', offer.installationType].map(esc).join(';'),
    ['System', offer.systemName].map(esc).join(';'),
    ['Opracował', offer.preparedBy].map(esc).join(';'),
    ...(canViewPricing && isPending
      ? [['Status wyceny', 'Wymaga aktualizacji cen po zmianie zakresu'].map(esc).join(';')]
      : []),
    '',
  ];

  if (showPricing) {
    lines.push(
      ['L.p.', 'Wyszczególnienie', 'Wartość netto (zł)'].map(esc).join(';'),
      ['A.', 'ŁĄCZNIE NETTO', totals.totalNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['B.', 'Urządzenia', totals.equipmentTotalNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['C.', 'Materiały instalacyjne', totals.installationMaterialsNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['D.', 'RAZEM ROBOTY', totals.totalWorkNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['', 'Ułożenie okablowania', totals.cablingWorkNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['', 'Montaż urządzeń i podłączenia', totals.mountingWorkNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['', 'Uruchomienie, konfigurowanie, programowanie i testowanie', totals.commissioningWorkNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['E.', 'Szkolenie', totals.trainingNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['F.', 'Dokumentacja projektowa i submitale', totals.designDocsNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ['G.', 'Dokumentacja powykonawcza i instrukcje użytkowania', totals.asBuiltDocsNet.toFixed(2).replace('.', ',')].map(esc).join(';'),
      ''
    );
  }

  lines.push(
    (showPricing
      ? ['L.p.', 'Kategoria / Opis Produktu', 'Symbol', 'Ilość', 'Cena jedn. netto (zł)', 'Wartość netto (zł)']
      : ['L.p.', 'Kategoria / Opis Produktu', 'Symbol', 'Ilość']
    )
      .map(esc)
      .join(';')
  );

  for (const grp of groups) {
    lines.push(
      (showPricing ? [`${grp.groupIndex}.`, grp.category, '', '', '', ''] : [`${grp.groupIndex}.`, grp.category, '', ''])
        .map(esc)
        .join(';')
    );
    for (const row of grp.rows) {
      lines.push(
        (showPricing
          ? [
              `${row.lineNumber}.`,
              row.item.description.replace(/\r?\n/g, ' | '),
              row.item.symbol,
              row.item.quantity,
              row.item.unitPriceNet.toFixed(2).replace('.', ','),
              row.lineTotal.toFixed(2).replace('.', ','),
            ]
          : [
              `${row.lineNumber}.`,
              row.item.description.replace(/\r?\n/g, ' | '),
              row.item.symbol,
              row.item.quantity,
            ]
        )
          .map(esc)
          .join(';')
      );
    }
  }

  lines.push(
    (showPricing
      ? ['RAZEM URZĄDZENIA', '', '', totals.totalUnitsCount, '', totals.equipmentTotalNet.toFixed(2).replace('.', ',')]
      : ['RAZEM URZĄDZENIA', '', '', totals.totalUnitsCount]
    )
      .map(esc)
      .join(';')
  );

  return `\uFEFF${lines.join('\n')}`;
}

export function buildEmptySalesOfferForm(
  existingOffers: Pick<SalesOffer, 'refNumber'>[],
  preparedBy: string
): SalesOfferFormData {
  const today = getTodayIso();
  return {
    companyId: '',
    refNumber: generateOfferRefNumber(existingOffers, today),
    revisionNumber: 1,
    revisionDescription: '',
    documentDate: today,
    validDays: 14,
    status: 'draft',
    clientName: '',
    clientDetails: '',
    clientEmail: '',
    siteName: '',
    installationType: 'Telewizja dozorowa CCTV IP',
    systemName: 'Hikvision',
    manufacturerCountry: 'Hikvision',
    preparedBy: preparedBy || 'Dział Handlowy ADD',
    installationMaterialsNet: 0,
    cablingWorkNet: 0,
    mountingWorkNet: 0,
    commissioningWorkNet: 0,
    trainingNet: 0,
    designDocsNet: 0,
    asBuiltDocsNet: 0,
    equipmentItems: [],
    commercialTerms: DEFAULT_COMMERCIAL_TERMS,
    internalNotes: '',
  };
}

export function buildSampleSalesOffer(
  existingOffers: Pick<SalesOffer, 'refNumber'>[],
  preparedBy: string
): SalesOfferFormData {
  const today = getTodayIso();
  return {
    companyId: 'comp_mazowsze',
    refNumber: generateOfferRefNumber(existingOffers, today),
    revisionNumber: 1,
    revisionDescription: `Wersja bazowa wg zapytania z dn. ${today.split('-').reverse().join('.')}`,
    documentDate: today,
    validDays: 14,
    status: 'draft',
    clientName: 'Centrum Logistyczne Mazowsze',
    clientDetails: 'NIP: 534-241-18-90\nul. Magazynowa 14, 05-800 Pruszków',
    clientEmail: 'serwis@cl-mazowsze.pl',
    siteName: 'Hala Logistyczna A+B (Pruszków) — rozbudowa monitoringu wizyjnego',
    installationType: 'Telewizja dozorowa CCTV IP',
    systemName: 'Hikvision',
    manufacturerCountry: 'Hikvision',
    preparedBy: preparedBy || 'Dział Handlowy ADD',
    installationMaterialsNet: 0,
    cablingWorkNet: 0,
    mountingWorkNet: 0,
    commissioningWorkNet: 0,
    trainingNet: 0,
    designDocsNet: 0,
    asBuiltDocsNet: 0,
    equipmentItems: [
      {
        id: generateEquipmentRowId(),
        category: 'Rejestratory NVR HIK',
        symbol: 'DS-7732NXI-I4/S',
        quantity: 1,
        unitPriceNet: 3250,
        purchasePriceNet: 2450,
        description:
          '32-ch 1.5U 8K NVR\nH.265+/H.265/H.264+/H.264 video formats\nUp to 32-ch IP camera inputs\nUp to 32-ch@1080p decoding capacity\nUp to 320 Mbps incoming bandwidth',
      },
      {
        id: generateEquipmentRowId(),
        category: 'Dyski HDD',
        symbol: 'ST6000VX001',
        quantity: 2,
        unitPriceNet: 680,
        purchasePriceNet: 520,
        description: 'Dysk HDD Seagate Skyhawk ST6000VX001 (6 TB ; 3.5"; 256 MB; 5900 obr/min)',
      },
      {
        id: generateEquipmentRowId(),
        category: 'IP Cameras / Bullet - HIK',
        symbol: 'DS-2CD2T46G2-ISU/SL',
        quantity: 2,
        unitPriceNet: 890,
        purchasePriceNet: 670,
        description:
          '1/3" Progressive CMOS, ICR, 2560 × 1440: 20fps P / N ; H.265+/H.265/H.264+&H.264, WDR, 3D DNR, BLC, IR or white light range: up to 50m, Built-in microphone, SD Card Slot up to 256GB , DC12V & PoE, Support mobile monitoring via Hik-Connect\n*-S: alarm and audio\n*power supply is not included',
      },
      {
        id: generateEquipmentRowId(),
        category: 'IP Cameras / Bullet - HIK',
        symbol: 'DS-1260ZJ',
        quantity: 2,
        unitPriceNet: 95,
        purchasePriceNet: 65,
        description: 'Junction Box\nAluminum Alloy\nHikvision White',
      },
      {
        id: generateEquipmentRowId(),
        category: 'IP Cameras / Dome - HIK',
        symbol: 'DS-2CD1143G2-LIU',
        quantity: 6,
        unitPriceNet: 390,
        purchasePriceNet: 280,
        description:
          '4 MP MD2.0 Fixed Dome Network Camera\nHigh quality imaging with 4 MP resolution\nSupport Human and Vehicle Detection\nWater and dust resistant (IP67) and vandal resistant (IK10)\nClear imaging even with strong back lighting due to 120 dB WDR\nEfficient H.265+ compression technology\nEXIR 2.0: advanced infrared technology with long IR range',
      },
      {
        id: generateEquipmentRowId(),
        category: 'Przełączniki Sieciowe PoE / Switch PoE',
        symbol: 'DS-3E1318P-EI/M',
        quantity: 1,
        unitPriceNet: 980,
        purchasePriceNet: 740,
        description:
          'L2, Smart Managed, 16 10/100M RJ45 PoE ports, 2 Gigabit combo ports, 802.3af/at, PoE power budget 230W, Max. 300 meter long distance PoE transmission, Visualized Topology Management, Network Health Monitor, Real-Time Alarm Push and Video Control and Preview',
      },
    ],
    commercialTerms: DEFAULT_COMMERCIAL_TERMS,
    internalNotes: 'Przykładowa oferta CCTV Hikvision — można edytować lub powielić jako nową rewizję.',
  };
}

// ============================================================================
// Stage 2A: Strict Operational vs Private Financial Separation Helpers
// ============================================================================

export interface OperationalSalesOfferEquipmentItem {
  id: string;
  category: string;
  description: string;
  symbol: string;
  quantity: number;
}

export function stripOperationalEquipmentItem(
  item: Pick<SalesOfferEquipmentItem, 'id' | 'category' | 'description' | 'symbol' | 'quantity'>
): OperationalSalesOfferEquipmentItem {
  return {
    id: String(item.id || generateEquipmentRowId()).trim().slice(0, 64) || generateEquipmentRowId(),
    category: String(item.category || 'Urządzenia').trim().slice(0, 120) || 'Urządzenia',
    description: String(item.description || 'Urządzenie').trim().slice(0, 1000) || 'Urządzenie',
    symbol: String(item.symbol || '').trim().slice(0, 80),
    quantity: Math.max(1, Math.min(100000, Math.round(Number(item.quantity) || 1))),
  };
}

export function extractOfferUnitPricesMap(
  items: SalesOfferEquipmentItem[]
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const item of items || []) {
    const val = roundMoney(Number(item.unitPriceNet) || 0);
    if (item.id && val > 0) {
      map[item.id] = val;
    }
  }
  return map;
}

export function extractOfferPurchaseCostsMap(
  items: SalesOfferEquipmentItem[]
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const item of items || []) {
    const val = roundMoney(Number(item.purchasePriceNet) || 0);
    if (item.id && val > 0) {
      map[item.id] = val;
    }
  }
  return map;
}

export function hasOperationalScopeChanged(
  prev: Pick<SalesOffer, 'equipmentItems'>,
  next: Pick<SalesOfferFormData, 'equipmentItems'>
): boolean {
  const prevItems = prev.equipmentItems || [];
  const nextItems = next.equipmentItems || [];
  if (prevItems.length !== nextItems.length) return true;
  for (let i = 0; i < prevItems.length; i += 1) {
    const a = prevItems[i];
    const b = nextItems[i];
    if (
      a.id !== b.id ||
      (a.symbol || '').trim() !== (b.symbol || '').trim() ||
      (a.description || '').trim() !== (b.description || '').trim() ||
      (a.category || '').trim() !== (b.category || '').trim() ||
      Math.round(Number(a.quantity) || 0) !== Math.round(Number(b.quantity) || 0)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Combines an operational SalesOffer record with optional private pricing & margin subdocuments.
 * Fail-closed: monetary values are NEVER populated unless the caller explicitly sets
 * `canViewPricing: true` / `canViewMargins: true`.
 */
export function mergeOfferPrivateData(
  offer: SalesOffer,
  pricing: SalesOfferPrivatePricing | null | undefined,
  margins: SalesOfferPrivateMargins | null | undefined,
  options: { canViewPricing?: boolean; canViewMargins?: boolean } = {}
): SalesOffer {
  const allowPricing = options.canViewPricing === true;
  const allowMargins = options.canViewMargins === true;

  const baseItems: SalesOfferEquipmentItem[] = (offer.equipmentItems || []).map((rawItem) => {
    const cleanOp = stripOperationalEquipmentItem(rawItem);
    const resolvedUnitPrice = allowPricing
      ? roundMoney(
          pricing?.unitPricesByItemId && cleanOp.id in pricing.unitPricesByItemId
            ? pricing.unitPricesByItemId[cleanOp.id]
            : rawItem.unitPriceNet || 0
        )
      : 0;
    const resolvedPurchase = allowMargins
      ? margins?.purchaseCostsMap && cleanOp.id in margins.purchaseCostsMap
        ? roundMoney(margins.purchaseCostsMap[cleanOp.id])
        : typeof rawItem.purchasePriceNet === 'number' && rawItem.purchasePriceNet > 0
          ? roundMoney(rawItem.purchasePriceNet)
          : undefined
      : undefined;

    return {
      ...cleanOp,
      unitPriceNet: resolvedUnitPrice,
      ...(resolvedPurchase !== undefined ? { purchasePriceNet: resolvedPurchase } : {}),
    };
  });

  if (!allowPricing) {
    return {
      ...offer,
      installationMaterialsNet: 0,
      cablingWorkNet: 0,
      mountingWorkNet: 0,
      commissioningWorkNet: 0,
      trainingNet: 0,
      designDocsNet: 0,
      asBuiltDocsNet: 0,
      equipmentTotalNet: 0,
      totalNet: 0,
      equipmentItems: baseItems,
    };
  }

  const installationMaterialsNet = roundMoney(
    pricing ? pricing.installationMaterialsNet : offer.installationMaterialsNet || 0
  );
  const cablingWorkNet = roundMoney(pricing ? pricing.cablingWorkNet : offer.cablingWorkNet || 0);
  const mountingWorkNet = roundMoney(pricing ? pricing.mountingWorkNet : offer.mountingWorkNet || 0);
  const commissioningWorkNet = roundMoney(
    pricing ? pricing.commissioningWorkNet : offer.commissioningWorkNet || 0
  );
  const trainingNet = roundMoney(pricing ? pricing.trainingNet : offer.trainingNet || 0);
  const designDocsNet = roundMoney(pricing ? pricing.designDocsNet : offer.designDocsNet || 0);
  const asBuiltDocsNet = roundMoney(pricing ? pricing.asBuiltDocsNet : offer.asBuiltDocsNet || 0);

  const computed = computeSalesOfferTotals({
    equipmentItems: baseItems,
    installationMaterialsNet,
    cablingWorkNet,
    mountingWorkNet,
    commissioningWorkNet,
    trainingNet,
    designDocsNet,
    asBuiltDocsNet,
  });

  // Preserve legacy/subdoc equipmentTotalNet when unitPricesByItemId wasn't stored separately yet
  const equipmentTotalNet =
    baseItems.every((it) => it.unitPriceNet === 0) && pricing && pricing.equipmentTotalNet > 0
      ? roundMoney(pricing.equipmentTotalNet)
      : computed.equipmentTotalNet;
  const totalNet =
    baseItems.every((it) => it.unitPriceNet === 0) && pricing && pricing.totalNet > 0
      ? roundMoney(pricing.totalNet)
      : computed.totalNet;

  return {
    ...offer,
    installationMaterialsNet,
    cablingWorkNet,
    mountingWorkNet,
    commissioningWorkNet,
    trainingNet,
    designDocsNet,
    asBuiltDocsNet,
    equipmentTotalNet,
    totalNet,
    equipmentItems: baseItems,
  };
}

export function mergeCatalogPrivatePricing(
  item: OfferCatalogItem,
  pricing: OfferCatalogPrivatePricing | null | undefined,
  canViewPricing = false
): OfferCatalogItem {
  return {
    ...item,
    unitPriceNet: canViewPricing ? roundMoney(pricing ? pricing.unitPriceNet : item.unitPriceNet || 0) : 0,
  };
}

