import { useState } from 'react';
import { LogOut, MailCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import { UNAUTHORIZED_ACCESS_MESSAGE } from '../utils/adminUtils';
import { AddBrandLogo } from './ui';

interface AccessGateScreenProps {
  mode: 'unverified_email' | 'unauthorized';
  userEmail: string;
  onRefresh: () => Promise<boolean>;
  onResendVerification?: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function AccessGateScreen({
  mode,
  userEmail,
  onRefresh,
  onResendVerification,
  onLogout,
}: AccessGateScreenProps) {
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);

  const handleRefresh = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const verified = await onRefresh();
      if (mode === 'unverified_email' && !verified) {
        setFeedback({
          text: 'Adres e-mail nie został jeszcze potwierdzony. Kliknij link w wiadomości i spróbuj ponownie.',
          tone: 'error',
        });
      }
    } catch {
      setFeedback({ text: 'Nie udało się odświeżyć statusu konta.', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!onResendVerification) return;
    setResending(true);
    setFeedback(null);
    try {
      await onResendVerification();
      setFeedback({
        text: `Wysłano ponownie link weryfikacyjny na adres ${userEmail}.`,
        tone: 'info',
      });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Nie udało się wysłać linku ponownie.',
        tone: 'error',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--color-add-canvas)] flex flex-col">
      <header className="w-full border-b border-[var(--color-add-border)] bg-white px-6 lg:px-10 h-16 flex items-center justify-between">
        <AddBrandLogo variant="lockup" sizeClassName="h-7" />
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium add-btn-secondary rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          Wyloguj się
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-[#E4E5E7] rounded-lg p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-md bg-[#F6F6F7] border border-[#E4E5E7] flex items-center justify-center shrink-0">
              {mode === 'unverified_email' ? (
                <MailCheck className="w-5 h-5 text-[#E22322]" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-[#E22322]" />
              )}
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#1D1E20]">
                {mode === 'unverified_email'
                  ? 'Potwierdź swój firmowy adres e-mail'
                  : 'Brak dostępu do ADD Panel'}
              </h1>
              <p className="text-sm text-[#6B7280] mt-1.5 leading-relaxed">
                {mode === 'unverified_email'
                  ? 'Ze względów bezpieczeństwa wspólnej bazy ADD wymagana jest jednorazowa weryfikacja adresu e-mail.'
                  : UNAUTHORIZED_ACCESS_MESSAGE}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-md bg-[#FAFAFB] border border-[#E4E5E7] text-xs space-y-1.5">
            <p className="text-[#6B7280]">Sprawdzany adres:</p>
            <p className="font-mono font-semibold text-sm text-[#1D1E20]">{userEmail}</p>
            {mode === 'unverified_email' ? (
              <p className="text-[#6B7280] pt-1">
                Otwórz swoją skrzynkę pocztową (sprawdź także folder Spam), kliknij link
                weryfikacyjny, a następnie kliknij przycisk poniżej.
              </p>
            ) : (
              <p className="text-[#6B7280] pt-1">
                Sesja zostanie zakończona. Dostęp do aplikacji wymaga aktywnego konta na liście{' '}
                <span className="font-medium text-[#1D1E20]">Ustawienia → Zespół</span>.
              </p>
            )}
          </div>

          {feedback && (
            <div
              className={`p-3 rounded-md border text-xs leading-relaxed ${
                feedback.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {mode === 'unverified_email' ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold add-btn-primary disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  Potwierdziłem e-mail — wejdź
                </button>

                {onResendVerification && (
                  <button
                    type="button"
                    disabled={resending}
                    onClick={handleResend}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium add-btn-secondary disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {resending ? 'Wysyłanie...' : 'Wyślij link ponownie'}
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold add-btn-primary rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Zakończ sesję i wróć do logowania
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
