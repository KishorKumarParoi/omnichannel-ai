import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught render error:', error, errorInfo);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleResetSession = (): void => {
    try {
      window.localStorage.removeItem('omnivoice_clerk_user');
      window.localStorage.removeItem('paroi_auth_token');
      for (const key of Object.keys(window.localStorage)) {
        if (key.toLowerCase().includes('clerk')) {
          window.localStorage.removeItem(key);
        }
      }
      window.sessionStorage.clear();
    } catch {
      // Ignore storage errors
    }
    window.location.assign('/workspace');
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message =
      this.state.error?.message?.trim() ||
      'An unexpected error interrupted rendering this workspace.';

    return (
      <div className="min-h-dvh bg-background text-foreground flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border bg-card text-card-foreground p-6 shadow-lg space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-semibold tracking-tight">
                Workspace failed to render
              </h1>
              <p className="text-xs text-muted-foreground">
                A recovery boundary caught an unexpected error so you don&apos;t lose access.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-xs font-mono text-destructive break-words">
            {message}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground shadow-xs hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload Workspace
            </button>
            <button
              type="button"
              onClick={this.handleResetSession}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border bg-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out / Reset Session
            </button>
          </div>
        </div>
      </div>
    );
  }
}
