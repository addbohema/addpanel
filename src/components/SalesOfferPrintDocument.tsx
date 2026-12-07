import { Fragment } from 'react';
import type { SalesOfferFormData } from '../types/admin';
import {
  ADD_COMPANY_OFFER_HEADER,
  computeSalesOfferTotals,
  formatOfferPln,
  groupOfferEquipment,
} from '../utils/offerUtils';

interface SalesOfferPrintDocumentProps {
  offer: SalesOfferFormData;
  canViewPricing?: boolean;
  pricingPending?: boolean;
  showLineTotalsColumn?: boolean;
  compact?: boolean;
}

/**
 * Modern 2-page A4 ADD Offer Document styled in the exact visual language of ADD Panel:
 * crisp white canvas, subtle #E4E5E7 hairlines, #F6F6F7/#FAFAFB structural surfaces, #1D1E20 deep ink,
 * surgical #E22322 ADD Red accents, Plus Jakarta Sans + DM Sans + JetBrains Mono tabular numerals,
 * and the updated ADD SVG brand mark — preserving 100% of ADD's formal offer structure (A–G + Page 2 schedule)
 * while remaining fail-closed (technical specification mode only) when canViewPricing !== true.
 */
export function SalesOfferPrintDocument({
  offer,
  canViewPricing = false,
  pricingPending = false,
  showLineTotalsColumn = false,
  compact = false,
}: SalesOfferPrintDocumentProps) {
  const showCommercialPricing = canViewPricing && !pricingPending;
  const totals = computeSalesOfferTotals(offer);
  const groupedEquipment = groupOfferEquipment(offer.equipmentItems || []);

  const pagePadding = compact ? 'px-6 py-6' : 'px-10 py-9';
  const pageMaxW = compact ? 'max-w-none' : 'max-w-[820px]';

  return (
    <div className={`${compact ? 'space-y-5' : 'space-y-8'} print:space-y-0 text-[#1D1E20]`}>
      {/* ================================================================= */}
      {/* PAGE 1: OFERTA HANDLOWA + ZESTAWIENIE KOSZTÓW (A–G)               */}
      {/* ================================================================= */}
      <article
        className={`offer-print-page bg-white border border-[#E4E5E7] rounded-lg ${pageMaxW} mx-auto ${pagePadding} print:max-w-none print:rounded-none flex flex-col justify-between`}
      >
        <div>
          {/* Top Brand Header matching ADD Panel */}
          <header className="flex items-start justify-between gap-6 pb-5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#6B7280]">
                <span>{showCommercialPricing ? 'Oferta handlowa' : 'Zestawienie techniczne'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#333333]">
                  Nr ref. {offer.refNumber || '—'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {offer.documentDate || '—'}
                </span>
              </div>
              <h1
                className={`font-display ${
                  compact ? 'text-xl' : 'text-[26px]'
                } font-bold tracking-tight text-[#1D1E20] mt-1 leading-tight`}
              >
                {showCommercialPricing ? 'OFERTA' : 'SPECYFIKACJA TECHNICZNA'}
              </h1>
            </div>

            <div className="text-right shrink-0">
              <img
                src={ADD_COMPANY_OFFER_HEADER.logoPath}
                alt="Logo ADD"
                className={`${compact ? 'h-7' : 'h-9'} w-auto object-contain ml-auto`}
              />
              <p className="text-[10px] font-mono text-[#6B7280] mt-1.5">
                www.add.pl · handlowy@add.pl
              </p>
            </div>
          </header>

          {/* Signature ADD split hairline rule (red brand bar + neutral hairline) */}
          <div className="flex items-center w-full mb-5" aria-hidden="true">
            <div className="h-[2.5px] w-20 bg-[#E22322] shrink-0" />
            <div className="h-px flex-1 bg-[#E4E5E7]" />
          </div>

          {/* 2-Column Structured Identity Grid (Wykonawca / Oferta dla + Obiekt) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12px] leading-snug">
            {/* Wykonawca (ADD) */}
            <div className="bg-[#FAFAFB] border border-[#E4E5E7] rounded-md p-4 space-y-2.5">
              <div>
                <p className="text-[11px] font-medium text-[#6B7280]">Wykonawca</p>
                <p className="font-display text-sm font-bold text-[#1D1E20] mt-0.5">
                  {ADD_COMPANY_OFFER_HEADER.companyName}
                </p>
                <p className="text-[#374151] mt-0.5">{ADD_COMPANY_OFFER_HEADER.address}</p>
                <p className="text-[#374151] font-mono text-[11px] mt-0.5">
                  {ADD_COMPANY_OFFER_HEADER.phone}
                </p>
                <p className="text-[#4B5563] text-[11px] mt-0.5">
                  {ADD_COMPANY_OFFER_HEADER.emailWebsite}
                </p>
              </div>
              <div className="pt-2.5 border-t border-[#E4E5E7] flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-[#6B7280]">Opracował:</span>
                <span className="font-semibold text-[#1D1E20] text-right">
                  {offer.preparedBy || '—'}
                </span>
              </div>
            </div>

            {/* Oferta dla + Obiekt */}
            <div className="bg-white border border-[#E4E5E7] rounded-md p-4 space-y-2.5">
              <div>
                <p className="text-[11px] font-medium text-[#6B7280]">Oferta dla</p>
                <p className="font-display text-sm font-bold text-[#1D1E20] mt-0.5">
                  {offer.clientName || '—'}
                </p>
                {offer.clientDetails && (
                  <p className="whitespace-pre-line text-[#374151] mt-1">
                    {offer.clientDetails}
                  </p>
                )}
                {offer.clientEmail && (
                  <p className="font-mono text-[11px] text-[#4B5563] mt-1">
                    {offer.clientEmail}
                  </p>
                )}
              </div>

              <div className="pt-2.5 border-t border-[#E4E5E7]">
                <p className="text-[11px] font-medium text-[#6B7280]">Obiekt</p>
                <p className="font-medium text-[#1D1E20] whitespace-pre-line mt-0.5">
                  {offer.siteName || '—'}
                </p>
              </div>
            </div>
          </section>

          {/* Technical Scope & Revision Strip (replaces old blue Excel highlight row) */}
          <section className="mt-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11.5px]">
            <div className="min-w-0">
              <p className="text-[10.5px] text-[#6B7280]">Instalacja</p>
              <p className="font-semibold text-[#1D1E20] mt-0.5 leading-snug">
                {offer.installationType || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10.5px] text-[#6B7280]">System</p>
              <p className="font-semibold text-[#1D1E20] mt-0.5 leading-snug">
                {offer.systemName || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10.5px] text-[#6B7280]">Producent – kraj</p>
              <p className="font-medium text-[#374151] mt-0.5 leading-snug">
                {offer.manufacturerCountry || '—'}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[10.5px] text-[#6B7280]">Rewizja / Ważność</p>
              <p className="font-mono tabular-nums font-semibold text-[#1D1E20] mt-0.5">
                v{offer.revisionNumber || 1} · {offer.validDays || 14} dni
              </p>
            </div>
            {offer.revisionDescription && (
              <div className="col-span-2 sm:col-span-4 pt-2 border-t border-[#E4E5E7] flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11px]">
                <span className="text-[#6B7280] font-medium">Opis rewizji:</span>
                <span className="text-[#374151]">{offer.revisionDescription}</span>
              </div>
            )}
          </section>

          {showCommercialPricing ? (
            <>
              {/* Executive Total Summary Band (matches ADD KPI strip aesthetic) */}
              <section className="mt-4 bg-white border border-[#E4E5E7] rounded-md px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] font-medium text-[#6B7280]">
                    Całkowita wartość oferty netto
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#4B5563] mt-0.5">
                    Pozycji sprzętowych: {offer.equipmentItems?.length || 0} ({totals.totalUnitsCount}{' '}
                    szt.) · VAT 23%: {formatOfferPln(totals.vat23)}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-display ${
                      compact ? 'text-lg' : 'text-2xl'
                    } font-bold font-mono tabular-nums text-[#E22322] leading-none`}
                  >
                    {formatOfferPln(totals.totalNet)}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280] mt-1">
                    Brutto z 23% VAT: <strong className="text-[#1D1E20]">{formatOfferPln(totals.totalGross)}</strong>
                  </p>
                </div>
              </section>

              {/* Cost Summary Table: Zestawienie kosztów (A–G) */}
              <section className="mt-5">
                <div className="flex items-baseline justify-between mb-2">
                  <h2 className="font-display text-sm font-bold text-[#1D1E20]">
                    Zestawienie kosztów
                  </h2>
                  <span className="text-[10.5px] font-mono text-[#6B7280]">
                    Wartości netto (PLN)
                  </span>
                </div>

                <div className="border border-[#E4E5E7] rounded-md overflow-hidden">
                  <table className="offer-print-table w-full border-collapse text-[12px]">
                    <thead>
                      <tr className="bg-[#F6F6F7] border-b border-[#E4E5E7] text-[#374151]">
                        <th className="px-3 py-2 text-left font-semibold w-12">
                          <div>L.p.</div>
                          <div className="font-normal text-[10px] text-[#6B7280]">Item</div>
                        </th>
                        <th className="px-3 py-2 text-left font-semibold">
                          <div>Wyszczególnienie</div>
                          <div className="font-normal text-[10px] text-[#6B7280]">Description</div>
                        </th>
                        <th className="px-3 py-2 text-right font-semibold w-40">
                          <div>Wartość netto</div>
                          <div className="font-normal text-[10px] text-[#6B7280]">
                            Ext. Value (zł)
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E5E7]">
                      <tr className="bg-[#1D1E20] text-white font-semibold">
                        <td className="px-3 py-2.5 font-mono">A.</td>
                        <td className="px-3 py-2.5 font-display tracking-tight">ŁĄCZNIE NETTO</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[13px] font-bold">
                          {formatOfferPln(totals.totalNet)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-2 font-mono font-medium text-[#6B7280]">B.</td>
                        <td className="px-3 py-2 font-medium text-[#1D1E20]">Urządzenia</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-[#1D1E20]">
                          {formatOfferPln(
                            totals.equipmentTotalNet,
                            totals.equipmentTotalNet % 1 !== 0
                          )}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-2 font-mono font-medium text-[#6B7280]">C.</td>
                        <td className="px-3 py-2 text-[#1D1E20]">Materiały instalacyjne</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#374151]">
                          {formatOfferPln(
                            totals.installationMaterialsNet,
                            totals.installationMaterialsNet % 1 !== 0
                          )}
                        </td>
                      </tr>
                      <tr className="bg-[#FAFAFB]">
                        <td className="px-3 py-2 font-mono font-semibold text-[#1D1E20]">D.</td>
                        <td className="px-3 py-2 font-semibold text-[#1D1E20]">RAZEM ROBOTY</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#1D1E20]">
                          {formatOfferPln(totals.totalWorkNet, totals.totalWorkNet % 1 !== 0)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-1.5" />
                        <td className="pl-7 pr-3 py-1.5 text-[11.5px] text-[#4B5563]">
                          Ułożenie okablowania
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[11.5px] text-[#4B5563]">
                          {formatOfferPln(totals.cablingWorkNet, totals.cablingWorkNet % 1 !== 0)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-1.5" />
                        <td className="pl-7 pr-3 py-1.5 text-[11.5px] text-[#4B5563]">
                          Montaż urządzeń i podłączenia
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[11.5px] text-[#4B5563]">
                          {formatOfferPln(totals.mountingWorkNet, totals.mountingWorkNet % 1 !== 0)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-1.5" />
                        <td className="pl-7 pr-3 py-1.5 text-[11.5px] text-[#4B5563]">
                          Uruchomienie, konfigurowanie, programowanie i testowanie
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono tabular-nums text-[11.5px] text-[#4B5563]">
                          {formatOfferPln(
                            totals.commissioningWorkNet,
                            totals.commissioningWorkNet % 1 !== 0
                          )}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-2 font-mono font-medium text-[#6B7280]">E.</td>
                        <td className="px-3 py-2 text-[#1D1E20]">Szkolenie</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#374151]">
                          {formatOfferPln(totals.trainingNet, totals.trainingNet % 1 !== 0)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-2 font-mono font-medium text-[#6B7280]">F.</td>
                        <td className="px-3 py-2 text-[#1D1E20]">
                          Dokumentacja projektowa i submitale
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#374151]">
                          {formatOfferPln(totals.designDocsNet, totals.designDocsNet % 1 !== 0)}
                        </td>
                      </tr>
                      <tr className="bg-white">
                        <td className="px-3 py-2 font-mono font-medium text-[#6B7280]">G.</td>
                        <td className="px-3 py-2 text-[#1D1E20]">
                          Dokumentacja powykonawcza i instrukcje użytkowania
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#374151]">
                          {formatOfferPln(totals.asBuiltDocsNet, totals.asBuiltDocsNet % 1 !== 0)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Commercial Conditions */}
              {offer.commercialTerms && (
                <section className="mt-5 pt-4 border-t border-[#E4E5E7]">
                  <h3 className="font-display text-xs font-bold text-[#1D1E20] mb-1">
                    Warunki handlowe i ważność oferty ({offer.validDays || 14} dni)
                  </h3>
                  <p className="text-[11px] text-[#4B5563] whitespace-pre-line leading-relaxed">
                    {offer.commercialTerms}
                  </p>
                </section>
              )}
            </>
          ) : (
            <section className="mt-4 bg-[#FAFAFB] border border-[#E4E5E7] rounded-md px-4 py-4 space-y-2">
              <p className="text-xs font-semibold text-[#1D1E20]">
                {pricingPending
                  ? 'Dokument techniczny — oczekuje na aktualizację wyceny handlowej'
                  : 'Dokument techniczny (bez części finansowej)'}
              </p>
              <p className="text-[11.5px] text-[#4B5563]">
                Pozycji sprzętowych w specyfikacji: <strong className="text-[#1D1E20]">{offer.equipmentItems?.length || 0}</strong> ({totals.totalUnitsCount} szt.). Szczegółowe zestawienie urządzeń znajduje się na stronie 2.
              </p>
            </section>
          )}
        </div>

        {/* Quiet Editorial Document Footer */}
        <footer className="mt-6 pt-3 border-t border-[#E4E5E7] flex items-center justify-between gap-4 text-[10px] text-[#6B7280]">
          <span>
            {ADD_COMPANY_OFFER_HEADER.companyName} · {ADD_COMPANY_OFFER_HEADER.address} ·{' '}
            {ADD_COMPANY_OFFER_HEADER.phone}
          </span>
          <span className="font-mono tabular-nums shrink-0">Strona 1 / 2</span>
        </footer>
      </article>

      {/* ================================================================= */}
      {/* PAGE 2: ZESTAWIENIE URZĄDZEŃ (GROUPED EQUIPMENT SCHEDULE)         */}
      {/* ================================================================= */}
      <article
        className={`offer-print-page bg-white border border-[#E4E5E7] rounded-lg ${pageMaxW} mx-auto ${pagePadding} print:max-w-none print:rounded-none flex flex-col justify-between`}
      >
        <div>
          {/* Matching Page 2 Brand Header */}
          <header className="flex items-start justify-between gap-6 pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-medium text-[#6B7280]">
                <span className="font-mono tabular-nums text-[#333333]">
                  Oferta {offer.refNumber || '—'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{offer.clientName || 'Klient'}</span>
                {offer.siteName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{offer.siteName}</span>
                  </>
                )}
              </div>
              <h2
                className={`font-display ${
                  compact ? 'text-lg' : 'text-xl'
                } font-bold tracking-tight text-[#1D1E20] mt-1`}
              >
                Zestawienie urządzeń
              </h2>
            </div>

            <img
              src={ADD_COMPANY_OFFER_HEADER.logoPath}
              alt="Logo ADD"
              className={`${compact ? 'h-6' : 'h-8'} w-auto object-contain shrink-0`}
            />
          </header>

          {/* Signature ADD split hairline rule */}
          <div className="flex items-center w-full mb-5" aria-hidden="true">
            <div className="h-[2.5px] w-20 bg-[#E22322] shrink-0" />
            <div className="h-px flex-1 bg-[#E4E5E7]" />
          </div>

          {/* Equipment Table */}
          <div>
            {groupedEquipment.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#6B7280] bg-[#FAFAFB] border border-dashed border-[#D4D6DA] rounded-md">
                Brak pozycji sprzętowych w zestawieniu urządzeń.
              </div>
            ) : (
              <div className="border border-[#E4E5E7] rounded-md overflow-hidden">
                <table className="offer-print-table w-full border-collapse text-[11px] leading-snug">
                  <thead>
                    <tr className="bg-[#F6F6F7] border-b border-[#E4E5E7] text-[#374151]">
                      <th className="px-2.5 py-2.5 text-center font-semibold w-10">
                        <div>L.p.</div>
                        <div className="font-normal text-[9.5px] text-[#6B7280]">Item</div>
                      </th>
                      <th className="px-3 py-2.5 text-left font-semibold">
                        <div>Opis produktu</div>
                        <div className="font-normal text-[9.5px] text-[#6B7280]">
                          Product Description
                        </div>
                      </th>
                      <th className="px-2.5 py-2.5 text-left font-semibold w-36">
                        <div>Symbol</div>
                        <div className="font-normal text-[9.5px] text-[#6B7280]">Model</div>
                      </th>
                      <th className="px-2 py-2.5 text-right font-semibold w-14">
                        <div>Ilość</div>
                        <div className="font-normal text-[9.5px] text-[#6B7280]">Qty</div>
                      </th>
                      {showCommercialPricing && (
                        <>
                          <th className="px-2.5 py-2.5 text-right font-semibold w-28">
                            <div>Cena netto</div>
                            <div className="font-normal text-[9.5px] text-[#6B7280]">
                              Unit price (zł)
                            </div>
                          </th>
                          {showLineTotalsColumn && (
                            <th className="px-2.5 py-2.5 text-right font-semibold w-28">
                              <div>Wartość</div>
                              <div className="font-normal text-[9.5px] text-[#6B7280]">
                                Total (zł)
                              </div>
                            </th>
                          )}
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {groupedEquipment.map((group) => (
                      <Fragment key={`grp-${group.groupIndex}-${group.category}`}>
                        {/* Category Header Row */}
                        <tr className="bg-[#FAFAFB] border-t border-b border-[#E4E5E7]">
                          <td className="px-2.5 py-2 text-center font-mono font-bold tabular-nums text-[#E22322]">
                            {group.groupIndex}.
                          </td>
                          <td
                            colSpan={
                              showCommercialPricing
                                ? showLineTotalsColumn
                                  ? 4
                                  : 3
                                : 3
                            }
                            className="px-3 py-2 font-display font-bold text-[#1D1E20] text-[11.5px]"
                          >
                            {group.category}
                          </td>
                          {showCommercialPricing && (
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[10.5px] font-medium text-[#6B7280] whitespace-nowrap">
                              {formatOfferPln(group.sectionTotal)}
                            </td>
                          )}
                        </tr>

                        {/* Items in Category */}
                        {group.rows.map(({ item, lineNumber, lineTotal }) => (
                          <tr
                            key={item.id}
                            className="border-b border-[#E4E5E7] align-top bg-white"
                          >
                            <td className="px-2.5 py-2.5 text-center font-mono tabular-nums text-[#6B7280]">
                              {lineNumber}.
                            </td>
                            <td className="px-3 py-2.5 whitespace-pre-line text-[#1D1E20]">
                              {item.description}
                            </td>
                            <td className="px-2.5 py-2.5 font-mono text-[10.5px] font-medium text-[#333333] break-words">
                              {item.symbol || '—'}
                            </td>
                            <td className="px-2 py-2.5 text-right font-mono tabular-nums font-semibold text-[#1D1E20]">
                              {item.quantity}
                            </td>
                            {showCommercialPricing && (
                              <>
                                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#374151] whitespace-nowrap">
                                  {formatOfferPln(item.unitPriceNet)}
                                </td>
                                {showLineTotalsColumn && (
                                  <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#1D1E20] whitespace-nowrap">
                                    {formatOfferPln(lineTotal)}
                                  </td>
                                )}
                              </>
                            )}
                          </tr>
                        ))}
                      </Fragment>
                    ))}

                    {/* Grand Equipment Total Row */}
                    <tr className="bg-[#1D1E20] text-white font-bold">
                      <td className="px-2.5 py-2.5 text-center font-mono">—</td>
                      <td colSpan={2} className="px-3 py-2.5 font-display text-[11.5px]">
                        {showCommercialPricing ? 'RAZEM URZĄDZENIA (Sekcja B)' : 'RAZEM URZĄDZENIA (ilość)'}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                        {totals.totalUnitsCount}
                      </td>
                      {showCommercialPricing && (
                        <td
                          colSpan={showLineTotalsColumn ? 2 : 1}
                          className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[12px] whitespace-nowrap"
                        >
                          {formatOfferPln(totals.equipmentTotalNet)}
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Quiet Editorial Document Footer */}
        <footer className="mt-6 pt-3 border-t border-[#E4E5E7] flex items-center justify-between gap-4 text-[10px] text-[#6B7280]">
          <span>
            {showCommercialPricing
              ? `Oferta ${offer.refNumber || '—'} · ${ADD_COMPANY_OFFER_HEADER.companyName} · Wartość urządzeń netto: ${formatOfferPln(totals.equipmentTotalNet)}`
              : `Specyfikacja ${offer.refNumber || '—'} · ${ADD_COMPANY_OFFER_HEADER.companyName} · Łącznie urządzeń: ${totals.totalUnitsCount} szt.`}
          </span>
          <span className="font-mono tabular-nums shrink-0">Strona 2 / 2</span>
        </footer>
      </article>
    </div>
  );
}
