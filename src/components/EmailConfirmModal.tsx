import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Send, X } from 'lucide-react';

export interface EmailDraftItem {
  to: string;
  cc?: string;
  subject: string;
  message: string;
  moduleLabel: string;
  urgencyLabel: string;
  isUrgent?: boolean;
  headline: string;
  details: { label: string; value: string; accent?: boolean }[];
  actionLink?: { label: string; url: string };
}

interface EmailConfirmModalProps {
  open: boolean;
  mode: 'single' | 'batch';
  singleDraft: EmailDraftItem | null;
  batchDrafts: EmailDraftItem[];
  gmailConnected: boolean;
  gmailSenderEmail: string | null;
  sending: boolean;
  onConnectGmail: () => Promise<void>;
  onConfirmSingle: (finalDraft: EmailDraftItem) => Promise<void>;
  onConfirmBatch: () => Promise<void>;
  onClose: () => void;
}

export function EmailConfirmModal({
  open,
  mode,
  singleDraft,
  batchDrafts,
  gmailConnected,
  gmailSenderEmail,
  sending,
  onConnectGmail,
  onConfirmSingle,
  onConfirmBatch,
  onClose,
}: EmailConfirmModalProps) {
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (mode === 'single' && singleDraft) {
      setTo(singleDraft.to);
      setCc(singleDraft.cc || '');
      setSubject(singleDraft.subject);
      setMessage(singleDraft.message);
    }
  }, [open, mode, singleDraft]);

  if (!open) return null;

  const handleConnectClick = async () => {
    setError(null);
    setConnecting(true);
    try {
      await onConnectGmail();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się połączyć z firmowym kontem Google (Gmail).'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!gmailConnected) {
      setError('Najpierw połącz firmowe konto Google (Gmail), z którego wyślesz przypomnienie.');
      return;
    }

    if (mode === 'single') {
      if (!singleDraft) return;
      if (!to.trim() || !to.includes('@')) {
        setError('Podaj poprawny adres e-mail odbiorcy.');
        return;
      }
      if (!subject.trim() || !message.trim()) {
        setError('Uzupełnij temat i treść przypomnienia.');
        return;
      }
      try {
        await onConfirmSingle({
          ...singleDraft,
          to: to.trim(),
          cc: cc.trim() || undefined,
          subject: subject.trim(),
          message: message.trim(),
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Wysyłka przez Gmail nie powiodła się.');
      }
      return;
    }

    try {
      await onConfirmBatch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Zbiorcza wysyłka przez Gmail nie powiodła się.');
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={() => !sending && onClose()}
    >
      <div
        className="bg-white border border-[#E4E5E7] rounded-lg w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E4E5E7] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="w-4 h-4 text-[#E22322] shrink-0" />
            <h3 className="font-display text-base font-bold text-[#1D1E20] truncate">
              {mode === 'batch'
                ? `Potwierdź zbiorczą wysyłkę (${batchDrafts.length} e-maili)`
                : 'Potwierdź wysyłkę przypomnienia e-mail'}
            </h3>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="p-1 text-[#6B7280] hover:text-[#1D1E20] cursor-pointer"
            aria-label="Zamknij"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {/* Sender Gmail Status Box */}
          <div className="p-3.5 rounded-md border border-[#E4E5E7] bg-[#FAFAFB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#6B7280]">Konto nadawcy (Gmail)</p>
              {gmailConnected ? (
                <p className="text-xs font-mono font-semibold text-emerald-700 flex items-center gap-1.5 mt-0.5 truncate">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{gmailSenderEmail || 'Połączone konto Google'}</span>
                </p>
              ) : (
                <p className="text-xs font-medium text-amber-800 flex items-center gap-1.5 mt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Połącz firmowe konto Google, aby wysłać wiadomość
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={connecting || sending}
              onClick={handleConnectClick}
              className="h-9 px-3.5 rounded-md bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] font-medium text-xs transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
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
              {connecting
                ? 'Łączenie...'
                : gmailConnected
                  ? 'Zmień konto Google'
                  : 'Połącz konto Google (Gmail)'}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {mode === 'single' && singleDraft ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Odbiorca (Do) *
                  </label>
                  <input
                    type="email"
                    required
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    placeholder="odbiorca@firma.pl"
                    className={`${inputClass} font-mono text-xs`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Kopia (DW / opcjonalnie)
                  </label>
                  <input
                    type="email"
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="kopia@firma.pl"
                    className={`${inputClass} font-mono text-xs`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">Temat *</label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Treść przypomnienia *
                </label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full p-3 text-xs leading-relaxed bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                />
              </div>

              <p className="text-[11px] text-[#6B7280]">
                Po kliknięciu „Potwierdź i wyślij przez Gmail” wiadomość zostanie wysłana z Twojego
                podłączonego konta Google i pojawi się w folderze Wysłane.
              </p>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[#374151] leading-relaxed">
                Czy na pewno chcesz wysłać{' '}
                <span className="font-semibold text-[#1D1E20]">
                  {batchDrafts.length} wiadomości przypominających
                </span>{' '}
                z podłączonego konta Google? Poniżej znajduje się lista odbiorców:
              </p>
              <div className="max-h-56 overflow-y-auto border border-[#E4E5E7] rounded-md divide-y divide-[#E4E5E7] text-xs">
                {batchDrafts.map((item, idx) => (
                  <div key={`${item.to}-${idx}`} className="px-3.5 py-2.5 bg-white">
                    <p className="font-semibold text-[#1D1E20] truncate">{item.subject}</p>
                    <p className="text-[11px] font-mono text-[#6B7280] mt-0.5 truncate">
                      Do: {item.to}
                      {item.cc ? ` · DW: ${item.cc}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#E4E5E7] flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#374151] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={sending || !gmailConnected}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {sending
                ? 'Wysyłanie przez Gmail...'
                : mode === 'batch'
                  ? `Potwierdź i wyślij (${batchDrafts.length})`
                  : 'Potwierdź i wyślij przez Gmail'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
