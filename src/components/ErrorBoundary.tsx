import React, { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090B0D] text-[#F4F7F6] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111518] border border-white/10 rounded-xl p-8">
            <h2 className="text-xl font-semibold text-[#F4F7F6] mb-3">
              Something interrupted this session
            </h2>
            <p className="text-sm text-[#9BA8A3] mb-6 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 text-sm font-medium rounded-lg bg-[#2EE59D] text-[#090B0D] hover:bg-[#24C987] transition-colors whitespace-nowrap"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
