import { useEffect } from 'react';
import { Mail, X } from 'lucide-react';
import type { DeliveryStatus } from '../types/fleet';

interface EmailPreviewModalProps {
  open: boolean;
  onClose: () => void;
  recipient: string;
  subject: string;
  deliveryStatus: DeliveryStatus;
  htmlPreview?: string;
  messageText?: string;
  note?: string;
}

export function EmailPreviewModal({
  open,
  onClose,
  recipient,
  subject,
  deliveryStatus,
  htmlPreview,
  messageText,
  note,
}: EmailPreviewModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const statusText =
    deliveryStatus === 'sent'
      ? 'Wysłano przez serwer SMTP'
      : deliveryStatus === 'preview_logged'
        ? 'Wygenerowano podgląd e-mail i zapisano w dzienniku'
        : 'Błąd wysyłki';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Podgląd wiadomości e-mail"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mail className="w-4 h-4 text-[#E22322] shrink-0" />
            <h3 className="font-display text-base font-semibold text-[#1D1E20] truncate">
              Podgląd przypomnienia e-mail
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#6B7280] hover:text-[#1D1E20] rounded-md transition-colors cursor-pointer"
            aria-label="Zamknij"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3 bg-[#F6F6F7] border-b border-[#E4E5E7] space-y-1 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-[#6B7280] w-16 shrink-0">Odbiorca:</span>
            <span className="font-mono text-[#1D1E20] font-medium truncate">{recipient}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#6B7280] w-16 shrink-0">Temat:</span>
            <span className="text-[#1D1E20] font-medium truncate">{subject}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#6B7280] w-16 shrink-0">Status:</span>
            <span
              className={
                deliveryStatus === 'sent'
                  ? 'text-emerald-700 font-medium'
                  : deliveryStatus === 'failed'
                    ? 'text-[#E22322] font-medium'
                    : 'text-[#333333] font-medium'
              }
            >
              {statusText}
            </span>
          </div>
        </div>

        {note && (
          <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900">
            {note}
          </div>
        )}

        <div className="flex-1 overflow-y-auto bg-[#F6F6F7] p-4">
          {htmlPreview ? (
            <iframe
              title="Podgląd wiadomości e-mail ADD Panel"
              srcDoc={htmlPreview}
              className="w-full h-[420px] bg-white border border-[#E4E5E7] rounded"
              sandbox=""
            />
          ) : (
            <div className="p-6 bg-white border border-[#E4E5E7] rounded space-y-3">
              <p className="text-xs font-medium text-[#6B7280]">Treść wysłanego powiadomienia</p>
              <p className="text-sm text-[#1D1E20] leading-relaxed whitespace-pre-line">
                {messageText || 'Treść wiadomości została zapisana w dzienniku powiadomień.'}
              </p>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-[#E4E5E7] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-[#333333] hover:bg-[#1D1E20] rounded-md transition-colors cursor-pointer"
          >
            Zamknij podgląd
          </button>
        </div>
      </div>
    </div>
  );
}
