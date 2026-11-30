import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Package,
  RefreshCw,
} from 'lucide-react';
import { db } from '../firebase';
import type { PublicOrderTracker } from '../types/admin';
import { formatRelativeTimePl } from '../utils/adminUtils';

interface PublicOrderTrackerViewProps {
  token: string;
}

const TRACKING_STEPS: Array<{
  stage: 1 | 2 | 3 | 4 | 5;
  title: string;
  description: string;
}> = [
  {
    stage: 1,
    title: 'Przyjęto zamówienie',
    description: 'Zamówienie zostało zarejestrowane w systemie i oczekuje na ofertę.',
  },
  {
    stage: 2,
    title: 'Oferta i wycena w realizacji',
    description: 'Otrzymano kod oferty — trwa weryfikacja i oczekiwanie na aktywację zamówienia.',
  },
  {
    stage: 3,
    title: 'Akceptacja w systemie Hikvision',
    description: 'Zamówienie zostało zaakceptowane u producenta — oczekujemy na numer SAP.',
  },
  {
    stage: 4,
    title: 'Nadano numer SAP',
    description: 'Otrzymano numer SAP — trwa finalne wprowadzenie danych zamówienia.',
  },
  {
    stage: 5,
    title: 'Realizacja sfinalizowana',
    description: 'Wszystkie etapy administracyjne zostały zakończone.',
  },
];

function formatExactPlDateTime(value?: { toDate?: () => Date } | null): string {
  if (!value || typeof value.toDate !== 'function') return '—';
  const d = value.toDate();
  return d.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PublicOrderTrackerView({ token }: PublicOrderTrackerViewProps) {
  const [tracker, setTracker] = useState<PublicOrderTracker | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const cleanToken = token.trim();
    if (!/^trk_[a-zA-Z0-9_-]{20,60}$/.test(cleanToken)) {
      setLoading(false);
      setUnavailable(true);
      setTracker(null);
      return;
    }

    setLoading(true);
    setUnavailable(false);

    const ref = doc(db, 'publicOrderTrackers', cleanToken);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setTracker(null);
          setUnavailable(true);
          setLoading(false);
          return;
        }
        const data = snap.data();
        if (!data.active) {
          setTracker(null);
          setUnavailable(true);
          setLoading(false);
          return;
        }
        setTracker({
          token: snap.id,
          ownerId: String(data.ownerId || ''),
          orderId: String(data.orderId || ''),
          zdNumber: String(data.zdNumber || ''),
          publicLabel: String(data.publicLabel || ''),
          currentStage: (Number(data.currentStage) || 1) as 1 | 2 | 3 | 4 | 5,
          statusTitle: String(data.statusTitle || 'Zamówienie w realizacji'),
          hasOfferCode: Boolean(data.hasOfferCode),
          acceptedOnHik: Boolean(data.acceptedOnHik),
          hasSapNumber: Boolean(data.hasSapNumber),
          completed: Boolean(data.completed),
          active: Boolean(data.active),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        });
        setUnavailable(false);
        setLoading(false);
      },
      () => {
        setTracker(null);
        setUnavailable(true);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [token]);

  const progressPercent = tracker ? Math.round((tracker.currentStage / 5) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#F6F6F7] text-[#1D1E20] flex flex-col">
      {/* Minimal Brand Header */}
      <header className="bg-white border-b border-[#E4E5E7]">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/logo_add_79e45cd0.svg"
              alt="Logo ADD"
              className="h-5 w-auto shrink-0"
            />
            <span className="h-4 w-px bg-[#D4D6DA] shrink-0" aria-hidden="true" />
            <span className="font-display text-sm sm:text-[15px] font-bold tracking-tight text-[#1D1E20] truncate">
              Status realizacji zamówienia
            </span>
          </div>
          {!loading && tracker && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#6B7280] shrink-0">
              <RefreshCw className="w-3.5 h-3.5 text-emerald-600" />
              Aktualizacja na żywo
            </span>
          )}
        </div>
      </header>

      {/* Main Card */}
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {loading ? (
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-8 text-center space-y-3">
            <Clock className="w-6 h-6 text-[#9CA3AF] mx-auto animate-pulse" />
            <p className="text-sm text-[#4B5563]">Pobieranie aktualnego statusu zamówienia...</p>
          </div>
        ) : unavailable || !tracker ? (
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-8 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-[#F6F6F7] border border-[#E4E5E7] flex items-center justify-center mx-auto">
              <AlertCircle className="w-5 h-5 text-[#E22322]" />
            </div>
            <h1 className="font-display text-lg font-bold text-[#1D1E20]">
              Link wygasł lub jest nieprawidłowy
            </h1>
            <p className="text-xs text-[#6B7280] max-w-md mx-auto leading-relaxed">
              Ten link do śledzenia zamówienia został dezaktywowany albo zawiera błędny identyfikator.
              Skontaktuj się z opiekunem zamówienia w ADD, aby otrzymać nowy link.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Order Overview Card */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                    <Package className="w-3.5 h-3.5 text-[#E22322] shrink-0" />
                    <span>Numer zamówienia</span>
                  </div>
                  <h1 className="font-mono text-xl sm:text-2xl font-bold text-[#1D1E20] tabular-nums break-words">
                    {tracker.zdNumber}
                  </h1>
                  {tracker.publicLabel && (
                    <p className="text-sm text-[#4B5563] leading-relaxed break-words pt-0.5">
                      {tracker.publicLabel}
                    </p>
                  )}
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <p className="text-[11px] text-[#6B7280]">Ostatnia aktualizacja</p>
                  <p className="text-xs font-semibold text-[#1D1E20] tabular-nums mt-0.5">
                    {formatRelativeTimePl(tracker.updatedAt || tracker.createdAt)}
                  </p>
                  <p className="text-[11px] font-mono text-[#6B7280] tabular-nums">
                    {formatExactPlDateTime(tracker.updatedAt || tracker.createdAt)}
                  </p>
                </div>
              </div>

              {/* Current Status Banner */}
              <div
                className={`rounded-md border p-4 flex items-start gap-3 ${
                  tracker.completed
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-[#FAFAFB] border-[#E4E5E7] border-l-4 border-l-[#E22322]'
                }`}
              >
                {tracker.completed ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <Clock className="w-5 h-5 text-[#E22322] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#6B7280]">Aktualny status</p>
                  <p
                    className={`text-sm font-bold mt-0.5 ${
                      tracker.completed ? 'text-emerald-800' : 'text-[#1D1E20]'
                    }`}
                  >
                    {tracker.statusTitle}
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#6B7280] font-medium">Postęp realizacji</span>
                  <span className="font-mono font-bold text-[#1D1E20] tabular-nums">
                    Etap {tracker.currentStage} / 5 ({progressPercent}%)
                  </span>
                </div>
                <div className="h-2 w-full bg-[#E4E5E7] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      tracker.completed ? 'bg-emerald-600' : 'bg-[#E22322]'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            </section>

            {/* 5-Stage Progress Stepper */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg p-6">
              <h2 className="font-display text-sm font-bold text-[#1D1E20] mb-5">
                Etapy realizacji zamówienia
              </h2>

              <ol className="space-y-4">
                {TRACKING_STEPS.map((step, index) => {
                  const isDone =
                    tracker.completed || step.stage < tracker.currentStage;
                  const isCurrent =
                    !tracker.completed && step.stage === tracker.currentStage;
                  const isLast = index === TRACKING_STEPS.length - 1;

                  return (
                    <li key={step.stage} className="relative flex items-start gap-3.5">
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-[13px] top-7 bottom-[-18px] w-px ${
                            isDone ? 'bg-emerald-300' : 'bg-[#E4E5E7]'
                          }`}
                        />
                      )}

                      <div
                        className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-mono font-bold border ${
                          isDone
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : isCurrent
                              ? 'bg-[#E22322] border-[#E22322] text-white'
                              : 'bg-white border-[#D4D6DA] text-[#9CA3AF]'
                        }`}
                      >
                        {isDone ? <Check className="w-3.5 h-3.5" /> : step.stage}
                      </div>

                      <div className="min-w-0 pt-0.5 pb-1">
                        <p
                          className={`text-sm font-semibold ${
                            isDone
                              ? 'text-[#1D1E20]'
                              : isCurrent
                                ? 'text-[#E22322]'
                                : 'text-[#9CA3AF]'
                          }`}
                        >
                          {step.title}
                        </p>
                        <p
                          className={`text-xs mt-0.5 leading-relaxed ${
                            isDone || isCurrent ? 'text-[#4B5563]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {step.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="py-5 text-center text-[11px] text-[#6B7280] border-t border-[#E4E5E7] bg-white">
        Widok tylko do odczytu · Status aktualizuje się automatycznie wraz z postępem zamówienia.
      </footer>
    </div>
  );
}
