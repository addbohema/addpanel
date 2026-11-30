import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'Wystąpił nieoczekiwany błąd aplikacji.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error && parsed.operationType) {
        readable = `Błąd dostępu do bazy danych (${parsed.operationType} · ${parsed.path || 'kolekcja'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, errorMessage: readable };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ADD Panel ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F6F7] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E4E5E7] rounded-lg p-8">
            <div className="flex items-center gap-3 mb-4 text-[#E22322]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-[#1D1E20]">
                Wystąpił błąd aplikacji ADD Panel
              </h2>
            </div>
            <p className="text-sm text-[#4B5563] leading-relaxed mb-6 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#E22322] hover:bg-[#C61D1C] rounded-md transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Odśwież aplikację
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
