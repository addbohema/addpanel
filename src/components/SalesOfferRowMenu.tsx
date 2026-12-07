import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Edit3,
  Eye,
  FileSpreadsheet,
  Mail,
  MoreVertical,
  Package,
  Printer,
  Trash2,
} from 'lucide-react';
import type { SalesOffer } from '../types/admin';

interface SalesOfferRowMenuProps {
  offer: SalesOffer;
  busy?: boolean;
  canEdit?: boolean;
  canCreate?: boolean;
  canExport?: boolean;
  canDelete?: boolean;
  canSendEmail?: boolean;
  emailDisabledReason?: string;
  previewLabel?: string;
  onEdit: (offer: SalesOffer) => void;
  onPreviewPdf: (offer: SalesOffer) => void;
  onDuplicateRevision: (offer: SalesOffer) => void;
  onSendEmail: (offer: SalesOffer) => void;
  onExportCsv: (offer: SalesOffer) => void;
  onConvertToHikvisionOrder?: (offer: SalesOffer) => void;
  onDelete: (offer: SalesOffer) => Promise<void>;
}

export function SalesOfferRowMenu({
  offer,
  busy = false,
  canEdit = true,
  canCreate = true,
  canExport = true,
  canDelete = true,
  canSendEmail = true,
  emailDisabledReason,
  previewLabel = 'Podgląd / PDF A4',
  onEdit,
  onPreviewPdf,
  onDuplicateRevision,
  onSendEmail,
  onExportCsv,
  onConvertToHikvisionOrder,
  onDelete,
}: SalesOfferRowMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      className="flex items-center gap-1.5 shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEdit(offer);
        }}
        className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#E22322] hover:text-[#E22322] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        {canEdit ? (
          <>
            <Edit3 className="w-3.5 h-3.5" />
            Edytuj
          </>
        ) : (
          <>
            <Eye className="w-3.5 h-3.5" />
            Podgląd
          </>
        )}
      </button>

      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Więcej akcji dla oferty ${offer.refNumber}`}
          title="Więcej akcji"
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
            open
              ? 'bg-[#F6F6F7] border-[#1D1E20]/40 text-[#1D1E20]'
              : 'bg-white border-[#D4D6DA] text-[#525866] hover:text-[#1D1E20] hover:bg-[#F6F6F7]'
          }`}
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {open && (
          <div
            role="menu"
            className="absolute right-0 mt-1.5 w-60 bg-white border border-[#E4E5E7] rounded-lg shadow-lg py-1.5 z-30"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPreviewPdf(offer);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#525866] shrink-0" />
              <span>{previewLabel}</span>
            </button>

            {canCreate && (
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  onDuplicateRevision(offer);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] disabled:opacity-50 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#525866] shrink-0" />
                <span>Utwórz rewizję (duplikuj)</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              disabled={!canSendEmail}
              title={!canSendEmail ? emailDisabledReason : undefined}
              onClick={() => {
                if (!canSendEmail) return;
                setOpen(false);
                onSendEmail(offer);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-[#525866] shrink-0" />
              <span>Wyślij e-mail (Gmail)</span>
            </button>

            {canExport && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onExportCsv(offer);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#525866] shrink-0" />
                <span>Eksportuj CSV (Excel)</span>
              </button>
            )}

            {onConvertToHikvisionOrder && (
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  onConvertToHikvisionOrder(offer);
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Package className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Przekaż do ZD (Hikvision)</span>
              </button>
            )}

            {canDelete && (
              <>
                <div className="my-1 border-t border-[#E4E5E7]" />

                {confirmDelete ? (
                  <div className="px-3 py-2 space-y-2 bg-[#FEF2F2]">
                    <p className="text-[11px] font-medium text-[#991B1B]">
                      Usunąć ofertę {offer.refNumber}?
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={async () => {
                          setDeleting(true);
                          try {
                            await onDelete(offer);
                            setOpen(false);
                          } finally {
                            setDeleting(false);
                          }
                        }}
                        className="flex-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-60 rounded cursor-pointer"
                      >
                        {deleting ? 'Usuwanie...' : 'Potwierdź'}
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded cursor-pointer"
                      >
                        Anuluj
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmDelete(true)}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#E22322] shrink-0" />
                    <span>Usuń ofertę</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
