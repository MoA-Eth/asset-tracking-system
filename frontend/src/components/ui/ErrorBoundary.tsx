import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, LogOut, Home } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('MoA-ATS ErrorBoundary caught error:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetTab = () => {
    localStorage.removeItem('moa_active_tab');
    window.location.reload();
  };

  private handleFullReset = () => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      const errorMsg = this.state.error?.message || 'Unknown error.';

      return (
        <div className="min-h-screen w-full bg-[#f2f4f7] flex items-center justify-center p-4">
          <div className="max-w-lg w-full space-y-5 rounded-[10px] border border-slate-200 bg-white p-6 shadow-[0_1px_3px_rgba(25,33,43,0.08)] sm:p-8">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
              <div>
                <h1 className="text-lg font-bold text-slate-900">{this.props.fallbackTitle || 'Something went wrong'}</h1>
                <p className="mt-1 text-sm text-slate-600">This page couldn't be shown. Reloading usually fixes it.</p>
              </div>
            </div>

            <p className="rounded-md border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-800 break-words">{errorMsg}</p>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-[3px] bg-moa-green px-4 py-2.5 text-sm font-semibold text-white hover:bg-moa-green-hover cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reload page
              </button>

              <button
                type="button"
                onClick={this.handleResetTab}
                className="inline-flex items-center justify-center gap-2 rounded-[3px] border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Home className="h-4 w-4" aria-hidden="true" />
                Open default page
              </button>

              <button
                type="button"
                onClick={this.handleFullReset}
                className="inline-flex items-center justify-center gap-2 px-3 py-2.5 text-sm text-slate-600 hover:text-slate-900 hover:underline cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign in again
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
