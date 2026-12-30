import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#04091a] text-slate-100 flex items-center justify-center p-6">
          <div className="glass rounded-3xl p-8 max-w-md w-full text-center space-y-4">
            <h1 className="text-2xl font-extrabold text-white">Something went wrong</h1>
            <p className="text-sm text-slate-300 break-words">
              {this.state.message.startsWith('{')
                ? 'A database permission or connectivity error occurred. Please check your sign-in status and try again.'
                : this.state.message}
            </p>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="glow-btn px-6 py-2.5 rounded-xl text-sm font-semibold text-white"
            >
              Try Again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
