import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, X } from 'lucide-react';
import type { CompanyRecord, RecurringInvoice, SupportLog } from '../types/admin';
import {
  exportSupportLogsCsv,
  formatHours,
  getBillingCycleLabel,
  getCurrentMonthKey,
  getCycleMonths,
  getInvoiceCategoryLabel,
  getSupportBillingLabel,
  getSupportCategoryLabel,
} from '../utils/adminUtils';
import { formatPlDate, formatPln } from '../utils/fleetUtils';

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadTextCsv(filename: string, csvContent: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatMonthPl(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
}

function buildRecentMonths(extraDates: string[]): string[] {
  const set = new Set<string>();
  const now = new Date();
  for (let i = -2; i <= 5; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    set.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  for (const iso of extraDates) {
    if (iso && iso.length >= 7) set.add(iso.slice(0, 7));
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

function openCleanPrintDialog(htmlBody: string, docTitle: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8" />
  <title>${docTitle}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #1D1E20; font-size: 11px; margin: 0; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #E22322; padding-bottom: 10px; margin-bottom: 16px; }
    .brand { font-size: 18px; font-weight: 800; letter-spacing: -0.02em; }
    .brand span { color: #E22322; }
    .meta { text-align: right; color: #4B5563; font-size: 10px; line-height: 1.5; }
    h1 { font-size: 15px; margin: 0 0 4px 0; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0 16px 0; }
    .kpi { border: 1px solid #D4D6DA; border-radius: 4px; padding: 8px 10px; }
    .kpi-label { font-size: 9px; text-transform: uppercase; color: #6B7280; }
    .kpi-val { font-size: 14px; font-weight: 700; margin-top: 3px; font-family: monospace; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #D4D6DA; padding: 6px 7px; text-align: left; vertical-align: top; }
    th { background: #F3F4F6; font-size: 10px; font-weight: 700; color: #374151; }
    .num { text-align: right; font-family: monospace; white-space: nowrap; }
    .total-row td { background: #F9FAFB; font-weight: 700; }
    .signs { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 36px; }
    .sign-box { border-top: 1px solid #9CA3AF; padding-top: 6px; font-size: 10px; color: #4B5563; text-align: center; }
  </style>
</head>
<body>${htmlBody}</body>
</html>`);
  doc.close();

  iframe.contentWindow.focus();
  setTimeout(() => {
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  }, 150);
}

function escapeHtmlSafe(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ============================================================================
// 1. Miesięczny Timesheet Wsparcia Technicznego (PDF / CSV)
// ============================================================================

interface SupportMonthlyReportModalProps {
  open: boolean;
  onClose: () => void;
  logs: SupportLog[];
  initialMonth: string;
  initialClient?: string;
}

export function SupportMonthlyReportModal({
  open,
  onClose,
  logs,
  initialMonth,
  initialClient = 'all',
}: SupportMonthlyReportModalProps) {
  const [month, setMonth] = useState(
    initialMonth && initialMonth !== 'all' ? initialMonth : getCurrentMonthKey()
  );
  const [client, setClient] = useState(initialClient);
  const [onlyCompleted, setOnlyCompleted] = useState(true);

  const months = useMemo(
    () => buildRecentMonths(logs.map((l) => l.date)),
    [logs]
  );

  const clients = useMemo(() => {
    const set = new Set<string>();
    for (const l of logs) {
      if (l.clientName) set.add(l.clientName);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pl'));
  }, [logs]);

  const reportLogs = useMemo(() => {
    return logs
      .filter((l) => {
        if (!l.date.startsWith(month)) return false;
        if (client !== 'all' && l.clientName !== client) return false;
        if (onlyCompleted && l.status === 'planned') return false;
        return true;
      })
      .sort((a, b) => `${a.date} ${a.startTime || ''}`.localeCompare(`${b.date} ${b.startTime || ''}`));
  }, [logs, month, client, onlyCompleted]);

  const summary = useMemo(() => {
    let total = 0;
    let contract = 0;
    let billable = 0;
    let warranty = 0;
    for (const l of reportLogs) {
      total += l.hours;
      if (l.billingMode === 'contract') contract += l.hours;
      else if (l.billingMode === 'billable') billable += l.hours;
      else warranty += l.hours;
    }
    return { total, contract, billable, warranty };
  }, [reportLogs]);

  if (!open) return null;

  const handlePrintPdf = () => {
    const rowsHtml = reportLogs
      .map(
        (l, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td style="white-space:nowrap;">${escapeHtmlSafe(formatPlDate(l.date))}${l.startTime && l.endTime ? `<br/><span style="color:#6B7280;font-size:9px;">${escapeHtmlSafe(l.startTime)}–${escapeHtmlSafe(l.endTime)}</span>` : ''}</td>
        <td><strong>${escapeHtmlSafe(l.clientName)}</strong>${l.ticketRef ? `<br/><span style="color:#6B7280;font-size:9px;">Ref: ${escapeHtmlSafe(l.ticketRef)}</span>` : ''}</td>
        <td>${escapeHtmlSafe(getSupportCategoryLabel(l.category))}</td>
        <td>${escapeHtmlSafe(l.description)}</td>
        <td>${escapeHtmlSafe(l.employeeName)}</td>
        <td>${escapeHtmlSafe(getSupportBillingLabel(l.billingMode))}</td>
        <td class="num"><strong>${escapeHtmlSafe(formatHours(l.hours))}</strong></td>
      </tr>`
      )
      .join('');

    const html = `
      <div class="hdr">
        <div>
          <div class="brand"><span>add</span> Panel</div>
          <div style="color:#6B7280;font-size:10px;margin-top:2px;">ADD · 03-735 Warszawa, ul. Ząbkowska 18 paw. U11</div>
        </div>
        <div class="meta">
          <strong>MIESIĘCZNY PROTOKÓŁ GODZIN WSPARCIA (TIMESHEET)</strong><br/>
          Okres: ${escapeHtmlSafe(formatMonthPl(month))}<br/>
          Klient: ${escapeHtmlSafe(client === 'all' ? 'Wszyscy klienci' : client)}<br/>
          Wygenerowano: ${escapeHtmlSafe(new Date().toLocaleDateString('pl-PL'))}
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Łącznie godzin</div><div class="kpi-val">${escapeHtmlSafe(formatHours(summary.total))}</div></div>
        <div class="kpi"><div class="kpi-label">W ramach umowy SLA</div><div class="kpi-val">${escapeHtmlSafe(formatHours(summary.contract))}</div></div>
        <div class="kpi"><div class="kpi-label">Płatne dodatkowo</div><div class="kpi-val">${escapeHtmlSafe(formatHours(summary.billable))}</div></div>
        <div class="kpi"><div class="kpi-label">Gwarancyjne</div><div class="kpi-val">${escapeHtmlSafe(formatHours(summary.warranty))}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;">Lp.</th>
            <th style="width:76px;">Data</th>
            <th style="width:110px;">Klient / Ref</th>
            <th style="width:82px;">Kategoria</th>
            <th>Opis wykonanych prac</th>
            <th style="width:90px;">Specjalista</th>
            <th style="width:85px;">Rozliczenie</th>
            <th style="width:54px;text-align:right;">Czas</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:#6B7280;padding:16px;">Brak wpisów w wybranym okresie.</td></tr>'}
          <tr class="total-row">
            <td colspan="7" style="text-align:right;">SUMA GODZIN ZA OKRES (${escapeHtmlSafe(formatMonthPl(month))}):</td>
            <td class="num">${escapeHtmlSafe(formatHours(summary.total))}</td>
          </tr>
        </tbody>
      </table>
      <div class="signs">
        <div class="sign-box">Sporządził (ADD — Dział Wsparcia Technicznego)</div>
        <div class="sign-box">Zatwierdził (Klient / Odbiorca raportu)</div>
      </div>
    `;
    openCleanPrintDialog(html, `Timesheet_ADD_${month}_${client === 'all' ? 'wszyscy' : client}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-white border border-[#E4E5E7] rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1D1E20]">
              Miesięczny raport godzin wsparcia (Timesheet)
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Gotowy protokół rozliczeniowy dla klienta do druku / zapisu PDF oraz eksportu CSV.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-3.5 bg-[#FAFAFB] border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthPl(m)}
                </option>
              ))}
            </select>
            <select
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
            >
              <option value="all">Wszyscy klienci</option>
              {clients.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyCompleted}
                onChange={(e) => setOnlyCompleted(e.target.checked)}
                className="accent-[#E22322]"
              />
              Tylko wykonane wpisy
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={reportLogs.length === 0}
              onClick={() => exportSupportLogsCsv(reportLogs, `${month}_${client}`)}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-40 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Eksport CSV
            </button>
            <button
              type="button"
              disabled={reportLogs.length === 0}
              onClick={handlePrintPdf}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-40 rounded-md cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Drukuj / Zapisz PDF
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Razem godzin</p>
              <p className="font-mono text-xl font-bold text-[#1D1E20] mt-1">
                {formatHours(summary.total)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Umowa SLA</p>
              <p className="font-mono text-xl font-bold text-[#1D1E20] mt-1">
                {formatHours(summary.contract)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Płatne dodatkowo</p>
              <p className="font-mono text-xl font-bold text-[#E22322] mt-1">
                {formatHours(summary.billable)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Gwarancyjne</p>
              <p className="font-mono text-xl font-bold text-emerald-700 mt-1">
                {formatHours(summary.warranty)}
              </p>
            </div>
          </div>

          <div className="border border-[#E4E5E7] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAFAFB] border-b border-[#E4E5E7] text-[#6B7280]">
                  <th className="py-2.5 px-3">Data</th>
                  <th className="py-2.5 px-3">Klient</th>
                  <th className="py-2.5 px-3">Opis prac</th>
                  <th className="py-2.5 px-3">Specjalista</th>
                  <th className="py-2.5 px-3">Tryb</th>
                  <th className="py-2.5 px-3 text-right">Godziny</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7]">
                {reportLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                      Brak wpisów spełniających wybrane kryteria w okresie {formatMonthPl(month)}.
                    </td>
                  </tr>
                ) : (
                  reportLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#FAFAFB]">
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        {formatPlDate(l.date)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#1D1E20]">{l.clientName}</td>
                      <td className="py-2.5 px-3 text-[#374151]">{l.description}</td>
                      <td className="py-2.5 px-3 text-[#6B7280] whitespace-nowrap">
                        {l.employeeName}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {getSupportBillingLabel(l.billingMode)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {formatHours(l.hours)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Miesięczne Zestawienie Faktur dla Księgowości / Subiekt GT
// ============================================================================

interface InvoicesMonthlyReportModalProps {
  open: boolean;
  onClose: () => void;
  invoices: RecurringInvoice[];
  companies: CompanyRecord[];
  canViewContractsFinance?: boolean;
}

export function InvoicesMonthlyReportModal({
  open,
  onClose,
  invoices,
  companies,
  canViewContractsFinance = false,
}: InvoicesMonthlyReportModalProps) {
  const [month, setMonth] = useState(getCurrentMonthKey());
  const [mode, setMode] = useState<'due_or_issued' | 'all_active'>('due_or_issued');

  const months = useMemo(
    () =>
      buildRecentMonths([
        ...invoices.map((i) => i.nextDueDate),
        ...invoices.map((i) => i.lastIssuedDate),
      ]),
    [invoices]
  );

  const companyNipMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of companies) {
      if (c.companyName && c.nip) {
        map.set(c.companyName.trim().toLowerCase(), c.nip.trim());
      }
    }
    return map;
  }, [companies]);

  const rows = useMemo(() => {
    const filtered = invoices.filter((inv) => {
      if (inv.status === 'archived') return false;
      if (mode === 'all_active') return inv.status === 'active';
      return (
        inv.nextDueDate.startsWith(month) ||
        (inv.lastIssuedDate && inv.lastIssuedDate.startsWith(month))
      );
    });

    return filtered.map((inv) => {
      const nip = companyNipMap.get(inv.clientName.trim().toLowerCase()) || '';
      const net = inv.netAmountPln || 0;
      const vat = Math.round(net * 0.23 * 100) / 100;
      const gross = Math.round((net + vat) * 100) / 100;
      const mrrShare = Math.round((net / getCycleMonths(inv.billingCycle)) * 100) / 100;
      const issuedThisMonth = Boolean(inv.lastIssuedDate && inv.lastIssuedDate.startsWith(month));
      return { inv, nip, net, vat, gross, mrrShare, issuedThisMonth };
    });
  }, [invoices, month, mode, companyNipMap]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        net: Math.round((acc.net + r.net) * 100) / 100,
        vat: Math.round((acc.vat + r.vat) * 100) / 100,
        gross: Math.round((acc.gross + r.gross) * 100) / 100,
        mrr: Math.round((acc.mrr + r.mrrShare) * 100) / 100,
      }),
      { net: 0, vat: 0, gross: 0, mrr: 0 }
    );
  }, [rows]);

  if (!open) return null;

  if (!canViewContractsFinance) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
        <div
          className="w-full max-w-md bg-white border border-[#E4E5E7] rounded-xl p-6 space-y-4 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#1D1E20]">Brak dostępu do finansów</h2>
            <button type="button" onClick={onClose} className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-[#4B5563]">
            Twoja rola nie posiada uprawnienia do podglądu kwot umów i raportu księgowego faktur okresowych.
          </p>
        </div>
      </div>
    );
  }

  const handleExportAccountingCsv = () => {
    const headers = [
      'Okres',
      'Kontrahent',
      'NIP',
      'Tytuł faktury / usługi',
      'Numer umowy',
      'Kategoria',
      'Cykl',
      'Termin wystawienia',
      'Ostatnia FV',
      'Data wystawienia',
      'Status w okresie',
      'Kwota netto PLN',
      'VAT 23% PLN',
      'Kwota brutto PLN',
      'Udział MRR netto PLN',
    ];
    const csvRows = [
      headers.map(escapeCsvCell).join(';'),
      ...rows.map((r) =>
        [
          month,
          r.inv.clientName,
          r.nip,
          r.inv.title,
          r.inv.contractNumber,
          getInvoiceCategoryLabel(r.inv.invoiceCategory),
          getBillingCycleLabel(r.inv.billingCycle),
          r.inv.nextDueDate,
          r.inv.lastInvoiceNumber,
          r.inv.lastIssuedDate,
          r.issuedThisMonth ? 'Wystawiona w miesiącu' : 'Do wystawienia',
          r.net.toFixed(2).replace('.', ','),
          r.vat.toFixed(2).replace('.', ','),
          r.gross.toFixed(2).replace('.', ','),
          r.mrrShare.toFixed(2).replace('.', ','),
        ]
          .map(escapeCsvCell)
          .join(';')
      ),
    ];
    downloadTextCsv(`ADD_Ksiegowosc_Faktury_${month}.csv`, csvRows.join('\r\n'));
  };

  const handlePrintPdf = () => {
    const rowsHtml = rows
      .map(
        (r, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td><strong>${escapeHtmlSafe(r.inv.clientName)}</strong>${r.nip ? `<br/><span style="color:#6B7280;font-size:9px;">NIP: ${escapeHtmlSafe(r.nip)}</span>` : ''}</td>
        <td>${escapeHtmlSafe(r.inv.title)}${r.inv.contractNumber ? `<br/><span style="color:#6B7280;font-size:9px;">Umowa: ${escapeHtmlSafe(r.inv.contractNumber)}</span>` : ''}</td>
        <td>${escapeHtmlSafe(getBillingCycleLabel(r.inv.billingCycle))}</td>
        <td style="white-space:nowrap;">${escapeHtmlSafe(formatPlDate(r.inv.nextDueDate))}</td>
        <td>${r.issuedThisMonth ? `Wystawiona (${escapeHtmlSafe(r.inv.lastInvoiceNumber || r.inv.lastIssuedDate)})` : 'Do wystawienia'}</td>
        <td class="num">${escapeHtmlSafe(formatPln(r.net))}</td>
        <td class="num">${escapeHtmlSafe(formatPln(r.vat))}</td>
        <td class="num"><strong>${escapeHtmlSafe(formatPln(r.gross))}</strong></td>
      </tr>`
      )
      .join('');

    const html = `
      <div class="hdr">
        <div>
          <div class="brand"><span>add</span> Panel</div>
          <div style="color:#6B7280;font-size:10px;margin-top:2px;">Zestawienie księgowe / Subiekt GT</div>
        </div>
        <div class="meta">
          <strong>MIESIĘCZNY RAPORT FAKTUR CYKLICZNYCH</strong><br/>
          Okres: ${escapeHtmlSafe(formatMonthPl(month))}<br/>
          Zakres: ${mode === 'all_active' ? 'Wszystkie aktywne umowy' : 'Termin / wystawienie w wybranym miesiącu'}<br/>
          Data wydruku: ${escapeHtmlSafe(new Date().toLocaleDateString('pl-PL'))}
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">Pozycji w raporcie</div><div class="kpi-val">${rows.length}</div></div>
        <div class="kpi"><div class="kpi-label">Suma netto</div><div class="kpi-val">${escapeHtmlSafe(formatPln(totals.net))}</div></div>
        <div class="kpi"><div class="kpi-label">VAT (23%)</div><div class="kpi-val">${escapeHtmlSafe(formatPln(totals.vat))}</div></div>
        <div class="kpi"><div class="kpi-label">Suma brutto</div><div class="kpi-val">${escapeHtmlSafe(formatPln(totals.gross))}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:26px;">Lp.</th>
            <th>Kontrahent / NIP</th>
            <th>Usługa / Umowa</th>
            <th>Cykl</th>
            <th>Termin</th>
            <th>Status</th>
            <th style="text-align:right;">Netto</th>
            <th style="text-align:right;">VAT 23%</th>
            <th style="text-align:right;">Brutto</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="9" style="text-align:center;color:#6B7280;padding:16px;">Brak pozycji w wybranym okresie.</td></tr>'}
          <tr class="total-row">
            <td colspan="6" style="text-align:right;">RAZEM (${escapeHtmlSafe(formatMonthPl(month))}):</td>
            <td class="num">${escapeHtmlSafe(formatPln(totals.net))}</td>
            <td class="num">${escapeHtmlSafe(formatPln(totals.vat))}</td>
            <td class="num">${escapeHtmlSafe(formatPln(totals.gross))}</td>
          </tr>
        </tbody>
      </table>
    `;
    openCleanPrintDialog(html, `Raport_Ksiegowosc_ADD_${month}`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-white border border-[#E4E5E7] rounded-xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1D1E20]">
              Raport miesięczny faktur (Księgowość / Subiekt GT)
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Zestawienie kwot netto, VAT 23% i brutto z automatycznym dopasowaniem NIP z kartoteki B2B.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-3.5 bg-[#FAFAFB] border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="h-9 px-3 text-xs font-medium bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthPl(m)}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 p-1 bg-white border border-[#E4E5E7] rounded-md">
              <button
                type="button"
                onClick={() => setMode('due_or_issued')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  mode === 'due_or_issued'
                    ? 'bg-[#1D1E20] text-white'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                Przypadające w tym mies.
              </button>
              <button
                type="button"
                onClick={() => setMode('all_active')}
                className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                  mode === 'all_active'
                    ? 'bg-[#1D1E20] text-white'
                    : 'text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                Wszystkie aktywne umowy
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportAccountingCsv}
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-40 rounded-md cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              CSV (Excel / Subiekt)
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handlePrintPdf}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-40 rounded-md cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Drukuj / Zapisz PDF
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Suma netto</p>
              <p className="font-mono text-lg font-bold text-[#1D1E20] mt-1">
                {formatPln(totals.net)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">VAT (23%)</p>
              <p className="font-mono text-lg font-bold text-[#374151] mt-1">
                {formatPln(totals.vat)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Suma brutto</p>
              <p className="font-mono text-lg font-bold text-[#E22322] mt-1">
                {formatPln(totals.gross)}
              </p>
            </div>
            <div className="p-3.5 border border-[#E4E5E7] rounded-lg">
              <p className="text-[11px] text-[#6B7280]">Udział MRR (netto/mies.)</p>
              <p className="font-mono text-lg font-bold text-emerald-700 mt-1">
                {formatPln(totals.mrr)}
              </p>
            </div>
          </div>

          <div className="border border-[#E4E5E7] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAFAFB] border-b border-[#E4E5E7] text-[#6B7280]">
                  <th className="py-2.5 px-3">Kontrahent / NIP</th>
                  <th className="py-2.5 px-3">Tytuł i umowa</th>
                  <th className="py-2.5 px-3">Cykl</th>
                  <th className="py-2.5 px-3">Termin</th>
                  <th className="py-2.5 px-3 text-right">Netto</th>
                  <th className="py-2.5 px-3 text-right">Brutto (23%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E5E7]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                      Brak faktur cyklicznych przypadających w okresie {formatMonthPl(month)}.
                      Przełącz filtr na „Wszystkie aktywne umowy”, aby zobaczyć cały portfel.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.inv.id} className="hover:bg-[#FAFAFB]">
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-[#1D1E20]">{r.inv.clientName}</p>
                        {r.nip && <p className="font-mono text-[11px] text-[#6B7280]">NIP: {r.nip}</p>}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="text-[#1D1E20]">{r.inv.title}</p>
                        {r.inv.contractNumber && (
                          <p className="text-[11px] text-[#6B7280]">Umowa: {r.inv.contractNumber}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[#6B7280] whitespace-nowrap">
                        {getBillingCycleLabel(r.inv.billingCycle)}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        {formatPlDate(r.inv.nextDueDate)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-medium">
                        {formatPln(r.net)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#1D1E20]">
                        {formatPln(r.gross)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
