import React, { useState } from 'react';
import { Car, ClipboardCheck, Clock, FileText, Mail, Package } from 'lucide-react';

interface LoginScreenProps {
  onSignInGoogle: () => void;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onRegisterEmail: (displayName: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onClearError: () => void;
  error: string | null;
}

type AuthMode = 'login' | 'register' | 'reset';

export function LoginScreen({
  onSignInGoogle,
  onSignInEmail,
  onRegisterEmail,
  onResetPassword,
  onClearError,
  error,
}: LoginScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setLocalError(null);
    setInfoNotice(null);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setInfoNotice(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Podaj poprawny firmowy adres e-mail.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await onResetPassword(cleanEmail);
        setInfoNotice(
          `Wysłano link do resetu hasła na adres ${cleanEmail}. Sprawdź skrzynkę odbiorczą.`
        );
      } catch {
        // Error surfaced via prop
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setLocalError('Hasło musi mieć co najmniej 6 znaków.');
      return;
    }

    if (mode === 'register') {
      if (!displayName.trim()) {
        setLocalError('Podaj imię i nazwisko.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Wprowadzone hasła nie są identyczne.');
        return;
      }
      setSubmitting(true);
      try {
        await onRegisterEmail(displayName.trim(), cleanEmail, password);
      } catch {
        // Error surfaced via prop
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await onSignInEmail(cleanEmail, password);
    } catch {
      // Error surfaced via prop
    } finally {
      setSubmitting(false);
    }
  };

  const shownError = localError || error;
  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]';

  return (
    <div className="min-h-screen bg-[#F6F6F7] flex flex-col">
      <header className="w-full border-b border-[#E4E5E7] bg-white px-6 lg:px-10 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <img
            src="/assets/aistudio/logo_add_79e45cd0.svg"
            alt="Logo ADD"
            className="h-7 w-auto"
          />
          <span className="h-5 w-px bg-[#D4D6DA]" aria-hidden="true" />
          <span className="font-display text-lg font-bold tracking-tight text-[#1D1E20]">
            Panel
          </span>
        </div>
        <span className="text-xs text-[#4B5563] whitespace-nowrap shrink-0 hidden sm:inline">
          Firmowy system zespołów ADD
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6 lg:p-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left column: Brand & Operational scope */}
          <section className="lg:col-span-7 bg-[#222326] text-white rounded-lg p-8 lg:p-12 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-3 mb-8">
                <div className="bg-white rounded px-3 py-1.5">
                  <img
                    src="/assets/aistudio/logo_add_79e45cd0.svg"
                    alt="ADD"
                    className="h-6 w-auto"
                  />
                </div>
                <span className="font-display text-sm font-semibold tracking-wide text-white/80">
                  ADD Panel
                </span>
              </div>

              <h1
                className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight mb-4"
                style={{ textWrap: 'balance' }}
              >
                Wspólna przestrzeń pracy dla wszystkich działów firmy ADD.
              </h1>
              <p className="text-sm lg:text-base text-white/70 leading-relaxed max-w-xl mb-10">
                Każdy zespół widzi dokładnie swoje narzędzia — oferty handlowe, ewidencję godzin
                supportu, harmonogram przeglądów serwisowych, zamówienia Hikvision, dokumenty
                okresowe oraz flotę.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-white/10 pt-8">
                <div className="flex items-start gap-3">
                  <Car className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      Flota i przypomnienia
                    </h2>
                    <p className="text-xs text-white/65 mt-1 leading-relaxed">
                      Wymiany oleju, badania techniczne, polisy OC/AC oraz alerty e-mail i Push.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Package className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      Zamówienia Hikvision
                    </h2>
                    <p className="text-xs text-white/65 mt-1 leading-relaxed">
                      Kontrola zamówień sprzętu, terminów ETA, dostaw i numerów przesyłek.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <FileText className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      Faktury i przeglądy serwisowe
                    </h2>
                    <p className="text-xs text-white/65 mt-1 leading-relaxed">
                      Harmonogramy faktur (np. co pół roku) oraz przeglądów płatnych i umownych.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      Ewidencja godzin supportu
                    </h2>
                    <p className="text-xs text-white/65 mt-1 leading-relaxed">
                      Szybkie rejestrowanie pomocy dla klientów z miesięcznym podsumowaniem i CSV.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-white/10 text-xs text-white/50 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <ClipboardCheck className="w-3.5 h-3.5 text-[#E22322]" />
                ADD Panel · Wspólna baza zespołów
              </span>
              <span>Logowanie firmowe e-mail lub Google</span>
            </div>
          </section>

          {/* Right column: Sign-in / Corporate Email Registration Card */}
          <section className="lg:col-span-5 bg-white border border-[#E4E5E7] rounded-lg p-7 lg:p-9 flex flex-col justify-center">
            <div className="mb-5">
              <p className="text-xs font-medium text-[#E22322] mb-1.5">Dostęp autoryzowany</p>
              <h2 className="font-display text-2xl font-bold text-[#1D1E20] tracking-tight">
                {mode === 'login'
                  ? 'Zaloguj się do ADD Panel'
                  : mode === 'register'
                    ? 'Załóż konto firmowe'
                    : 'Reset hasła'}
              </h2>
            </div>

            {/* Clean Underline Mode Tabs */}
            <div className="flex items-center gap-5 border-b border-[#E4E5E7] mb-5 text-xs font-medium">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`pb-2.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'login'
                    ? 'border-[#E22322] text-[#1D1E20] font-semibold'
                    : 'border-transparent text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                Logowanie
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`pb-2.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'register'
                    ? 'border-[#E22322] text-[#1D1E20] font-semibold'
                    : 'border-transparent text-[#6B7280] hover:text-[#1D1E20]'
                }`}
              >
                Pierwsze logowanie (e-mail firmowy)
              </button>
            </div>

            {shownError && (
              <div className="mb-4 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
                {shownError}
              </div>
            )}

            {infoNotice && (
              <div className="mb-4 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
                {infoNotice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Imię i nazwisko
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="np. Jan Kowalski"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#4B5563] mb-1">
                  Firmowy adres e-mail
                </label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  maxLength={120}
                  placeholder="imie.nazwisko@firma.pl"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-[#4B5563]">Hasło</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-[11px] font-medium text-[#6B7280] hover:text-[#E22322] cursor-pointer"
                      >
                        Nie pamiętasz hasła?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    minLength={6}
                    placeholder="Minimum 6 znaków"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-[#4B5563] mb-1">
                    Powtórz hasło
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    minLength={6}
                    placeholder="Powtórz hasło"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 px-4 rounded-md bg-[#E22322] hover:bg-[#C61D1C] disabled:opacity-50 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Mail className="w-4 h-4 shrink-0" />
                {submitting
                  ? 'Przetwarzanie...'
                  : mode === 'login'
                    ? 'Zaloguj e-mailem firmowym'
                    : mode === 'register'
                      ? 'Utwórz konto firmowe'
                      : 'Wyślij link resetu hasła'}
              </button>

              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full text-xs text-[#6B7280] hover:text-[#1D1E20] py-1 cursor-pointer"
                >
                  Wróć do logowania
                </button>
              )}
            </form>

            {mode !== 'reset' && (
              <>
                <div className="my-5 flex items-center gap-3">
                  <span className="h-px flex-1 bg-[#E4E5E7]" aria-hidden="true" />
                  <span className="text-[11px] text-[#6B7280]">lub</span>
                  <span className="h-px flex-1 bg-[#E4E5E7]" aria-hidden="true" />
                </div>

                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="w-full h-10 px-4 rounded-md bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] font-medium text-sm transition-colors flex items-center justify-center gap-2.5 cursor-pointer whitespace-nowrap"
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
                  Kontynuuj przez Google
                </button>
              </>
            )}

            <div className="mt-6 pt-5 border-t border-[#E4E5E7] text-xs text-[#6B7280] leading-relaxed">
              Dostęp do wspólnej bazy ADD Panel mają wyłącznie adresy e-mail dodane przez
              administratora w zakładce <span className="font-medium text-[#1D1E20]">Ustawienia</span>.
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
