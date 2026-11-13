import React from 'react';
import { reportClientError } from '@/shared/lib/errorReporting';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '../Button';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary caught]:', error, errorInfo);
    reportClientError(error, { componentStack: errorInfo?.componentStack });
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-zinc-50 flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-2xl p-6 shadow-sm border border-zinc-200 text-center space-y-4">
            <div className="w-12 h-12 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-zinc-900">Something went wrong</h2>
            <p className="text-xs text-zinc-500">
              An unexpected display issue occurred. Please refresh the page to continue.
            </p>
            {this.state.error?.message && (
              <div className="text-[11px] text-left p-3 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 rounded-lg overflow-x-auto max-h-48 border border-rose-200 dark:border-rose-900/60 font-mono">
                <strong>Error: </strong>{this.state.error.message}
              </div>
            )}
            <Button variant="primary" size="md" onClick={this.handleReload} leftIcon={RefreshCw} className="w-full">
              Reload Page
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;

