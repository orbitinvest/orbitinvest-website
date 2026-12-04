import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  stack: string;
  isFirestorePermissionError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      stack: '',
      isFirestorePermissionError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage = error?.message || 'An unexpected application error occurred.';
    let isFirestorePermissionError = false;
    try {
      const parsed = JSON.parse(displayMessage) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      if (parsed && typeof parsed.error === 'string' && 'operationType' in parsed) {
        isFirestorePermissionError = true;
        displayMessage = `Firestore ${parsed.operationType} error${parsed.path ? ` on ${parsed.path}` : ''}: ${parsed.error}`;
      }
    } catch {
      // standard runtime Error
    }

    return {
      hasError: true,
      message: displayMessage,
      stack: error?.stack || '',
      isFirestorePermissionError,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#060D1F] text-slate-100 flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-xl border border-red-500/30 bg-[#0B1426] p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-300">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <div>
                <h1 className="font-display text-lg font-bold text-white">
                  {this.state.isFirestorePermissionError
                    ? 'Security & Database Verification Alert'
                    : 'ORBITINVEST Application Notice'}
                </h1>
                <p className="text-xs text-slate-400">
                  Protected execution boundary caught an error before rendering invalid state.
                </p>
              </div>
            </div>
            <div className="p-3.5 rounded-lg bg-[#060D1F] border border-slate-800 text-xs font-mono text-red-200 space-y-2 overflow-x-auto">
              <div>{this.state.message}</div>
              {this.state.stack && (
                <pre className="text-[10px] text-slate-400 whitespace-pre-wrap">{this.state.stack}</pre>
              )}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload ORBITINVEST
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
    }
