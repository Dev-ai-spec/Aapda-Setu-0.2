import { Loader2, LogOut, ShieldCheck } from 'lucide-react';

export interface MapFirebaseUser {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

interface MapAuthBadgeProps {
  user?: MapFirebaseUser | null;
  busy?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
  compact?: boolean;
}

/**
 * Compact Firebase Google Sign-In control embedded directly inside map headers.
 * Never gates public life-safety map access — strictly optional for cloud sync.
 */
export default function MapAuthBadge({
  user,
  busy = false,
  onSignIn,
  onSignOut,
  compact = false,
}: MapAuthBadgeProps) {
  if (!onSignIn && !onSignOut) return null;

  if (user) {
    const label = (user.displayName || user.email || 'Signed in').split(' ')[0] || 'Account';
    return (
      <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 pl-1 pr-1.5 py-0.5 text-[10px] font-semibold text-emerald-100 ring-1 ring-emerald-400/35">
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            className="h-5 w-5 rounded-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
            {label.slice(0, 1).toUpperCase()}
          </span>
        )}
        <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
        <span className={compact ? 'hidden sm:inline max-w-[80px] truncate' : 'max-w-[96px] truncate'}>
          {label}
        </span>
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            disabled={busy}
            aria-label="Sign out of Google account"
            title="Sign out"
            className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-emerald-200 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-50"
          >
            <LogOut className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSignIn}
      disabled={busy}
      aria-label="Sign in with Google to save places"
      className="inline-flex min-h-[28px] items-center gap-1.5 rounded-full bg-white px-2.5 text-[10px] font-bold text-slate-900 shadow-xs transition-colors hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0"
    >
      {busy ? (
        <Loader2 className="h-3 w-3 animate-spin text-slate-600" aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#1D4ED8] text-[9px] font-black text-white"
        >
          G
        </span>
      )}
      <span>{compact ? 'Google Sign-In' : 'Sign in with Google'}</span>
    </button>
  );
}
