import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MessageSquareWarning, PhoneCall, RotateCcw } from 'lucide-react';
import { buildSmsSosBody, buildSmsSosUri } from '../lib/emergencyUtils.ts';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  onFallbackAction?: () => void;
  fallbackActionLabel?: string;
  compact?: boolean;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let message = 'An unexpected error occurred in the interface.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed?.error) {
        message = `Cloud sync operation (${parsed.operationType || 'request'}) failed: ${parsed.error}`;
      }
    } catch {
      if (error.message) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled UI error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      const smsHref = buildSmsSosUri(
        '112',
        buildSmsSosBody({ emergencyType: 'Emergency', peopleLabel: '1', note: 'Need urgent help' })
      );

      return (
        <div
          className={`flex items-center justify-center bg-[#000000] p-6 text-white ${
            this.props.compact ? 'h-full min-h-[340px] w-full rounded-2xl border border-[#1E1E22]' : 'min-h-screen'
          }`}
          role="alert"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#0B0B0D] p-6">
            <h2 className="text-lg font-semibold text-white">
              {this.props.fallbackTitle || 'Something went wrong'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">{this.state.message}</p>

            {/* Always-available emergency fallback actions */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <a
                href="tel:112"
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#DC2626] px-3 text-xs font-bold text-white hover:bg-red-700"
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                Call 112
              </a>
              <a
                href={smsHref}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#10B981]/60 bg-[#0B0B0D] px-3 text-xs font-bold text-[#10B981] hover:bg-[#10B981] hover:text-black"
              >
                <MessageSquareWarning className="h-3.5 w-3.5" aria-hidden="true" />
                SMS SOS
              </a>
            </div>
            {!this.props.compact && (
              <div className="mt-3 space-y-2 border-t border-[#1F1F1F] pt-3">
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <a href="tel:1070" className="rounded-full border border-[#27272A] px-2.5 py-1 text-[#E4E4E7] hover:bg-white/10">1070 State</a>
                  <a href="tel:1077" className="rounded-full border border-[#27272A] px-2.5 py-1 text-[#E4E4E7] hover:bg-white/10">1077 District</a>
                  <a href="tel:108" className="rounded-full border border-[#27272A] px-2.5 py-1 text-[#E4E4E7] hover:bg-white/10">108 Ambulance</a>
                  <a href="tel:101" className="rounded-full border border-[#27272A] px-2.5 py-1 text-[#E4E4E7] hover:bg-white/10">101 Fire</a>
                </div>
                <p className="text-[11px] leading-relaxed text-[#A1A1AA]">
                  Flood: move to higher ground. Earthquake: Drop, Cover, Hold On. Cyclone: stay indoors away from windows.
                </p>
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              {this.props.onFallbackAction && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, message: '' });
                    this.props.onFallbackAction?.();
                  }}
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-black hover:bg-neutral-200"
                >
                  {this.props.fallbackActionLabel || 'Switch to 2D Map'}
                </button>
              )}
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-[#27272A] px-4 text-xs font-medium text-[#E4E4E7] hover:bg-white/5"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
