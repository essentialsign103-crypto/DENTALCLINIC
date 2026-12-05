import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('Application boundary caught error:', error, errorInfo);
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-sm">
            <h1 className="text-lg font-semibold">Application Error</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              A safe recovery boundary stopped an unexpected error. No unsaved
              transaction has been falsely confirmed.
            </p>
            {import.meta.env.DEV && this.state.errorMessage ? (
              <p className="mt-3 rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
                {this.state.errorMessage}
              </p>
            ) : null}
            <div className="mt-5 flex gap-2">
              <Button onClick={this.handleReset} variant="default">
                Retry View
              </Button>
              <Button
                onClick={() => window.location.reload()}
                variant="outline"
              >
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
