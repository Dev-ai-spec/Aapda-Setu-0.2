import { useEffect, useRef, useState } from 'react';
import { LogOut, Shield, ShieldCheck, UserCheck, X } from 'lucide-react';

export interface AuthUser {
  id: number;
  email: string;
  display_name: string;
  avatar_url: string | null;
  role: 'CITIZEN' | 'VOLUNTEER' | 'RESPONDER' | 'ADMIN';
}

interface GoogleAuthPanelProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  user: AuthUser | null;
  googleConfigured: boolean;
  onAuthChange: (user: AuthUser | null) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: { client_id: string; callback: (res: { credential?: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export default function GoogleAuthPanel({
  open,
  onClose,
  oledMode,
  user,
  googleConfigured,
  onAuthChange,
}: GoogleAuthPanelProps) {
  const btnRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [org, setOrg] = useState('');
  const [notes, setNotes] = useState('');
  const [requested, setRequested] = useState(false);

  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

  useEffect(() => {
    if (!open || user || !clientId || !btnRef.current) return;

    const initGsi = () => {
      if (!window.google?.accounts?.id || !btnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (response) => {
          if (!response.credential) return;
          setStatus('Verifying securely on server…');
          try {
            const res = await fetch('/api/auth/google', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AapadaSetu' },
              body: JSON.stringify({ credential: response.credential }),
            });
            const data = (await res.json()) as { user?: AuthUser; error?: string };
            if (!res.ok || !data.user) {
              setStatus(data.error || 'Sign-in failed.');
              return;
            }
            onAuthChange(data.user);
            setStatus(null);
          } catch {
            setStatus('Network unavailable. Guest Emergency Mode stays active.');
          }
        },
      });
      btnRef.current.replaceChildren();
      window.google.accounts.id.renderButton(btnRef.current, {
        theme: oledMode ? 'filled_black' : 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 280,
      });
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [open, user, clientId, oledMode, onAuthChange]);

  if (!open) return null;

  const handleLogout = async () => {
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'AapadaSetu' } });
      if (!res.ok) throw new Error('Sign-out failed.');
      onAuthChange(null);
      setStatus('Signed out cleanly.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to sign out right now.');
    }
  };

  const handleRequestResponder = async () => {
    if (!org.trim()) {
      setStatus('Please enter your organization name.');
      return;
    }
    try {
      const res = await fetch('/api/auth/request-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AapadaSetu' },
        body: JSON.stringify({ requested_role: 'RESPONDER', organization: org.trim(), district_notes: notes.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setStatus(data.error || 'Unable to submit access request.');
        return;
      }
      setRequested(true);
      setStatus('Request recorded as PENDING review.');
    } catch {
      setStatus('Network error submitting request. Please try again.');
    }
  };

  const surface = oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white' : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const muted = oledMode ? 'text-[#A1A1AA]' : 'text-[#475569]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Account and Google Sign-In"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-md rounded-3xl border p-6 ${surface}`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Account &amp; Responder Access</h2>
            <p className={`mt-0.5 text-xs ${muted}`}>
              Optional sign-in to sync contacts, reservations &amp; SOS history across devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in panel"
            className={`flex h-9 w-9 items-center justify-center rounded-full border ${oledMode ? 'border-[#1F1F1F]' : 'border-[#E5E7EB]'}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-4">
            <div className={`flex items-center gap-3 rounded-2xl border p-3.5 ${oledMode ? 'border-[#1F1F1F] bg-black' : 'border-[#E5E7EB] bg-[#F8FAFC]'}`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0F766E] text-white">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">{user.display_name}</div>
                <div className={`truncate text-xs ${muted}`}>{user.email}</div>
              </div>
              <span className="rounded-full bg-[#E6F4F1] px-2.5 py-0.5 text-[10px] font-bold text-[#065F46]">
                {user.role}
              </span>
            </div>

            {user.role === 'CITIZEN' && !requested && (
              <div className={`space-y-2 rounded-2xl border p-3.5 ${oledMode ? 'border-[#1F1F1F] bg-black' : 'border-[#E5E7EB] bg-[#F4F6F8]'}`}>
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Shield className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
                  Request Volunteer / Responder Access
                </div>
                <input
                  type="text"
                  value={org}
                  onChange={(e) => setOrg(e.target.value)}
                  placeholder="Organization (e.g., Red Cross, NDRF, SDMA)"
                  className={`w-full rounded-xl border px-3 py-2 text-xs ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white' : 'border-[#E5E7EB] bg-white'}`}
                />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="District / volunteer role notes"
                  className={`w-full rounded-xl border px-3 py-2 text-xs ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white' : 'border-[#E5E7EB] bg-white'}`}
                />
                <button
                  type="button"
                  onClick={() => void handleRequestResponder()}
                  className="min-h-[40px] w-full rounded-full bg-[#0F766E] text-xs font-bold text-white"
                >
                  Submit Pending Request
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DC2626]/40 text-xs font-bold text-[#DC2626]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {clientId && googleConfigured ? (
              <div className="flex justify-center py-2" ref={btnRef} />
            ) : (
              <div className={`rounded-2xl border p-3.5 text-xs ${oledMode ? 'border-[#F59E0B]/40 bg-black text-amber-300' : 'border-amber-200 bg-[#FFF7ED] text-[#B45309]'}`}>
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Guest Emergency Mode Active
                </div>
                <p className="mt-1 text-[11px] leading-relaxed">
                  Google Sign-In requires <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code>. All life-safety
                  features (SOS, 112, SMS, Shelters, 2.5D Maps, Translation) remain fully open without login.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className={`min-h-[46px] w-full rounded-full text-xs font-bold ${oledMode ? 'bg-white text-black' : 'bg-[#0F172A] text-white'}`}
            >
              Continue Without Signing In
            </button>
          </div>
        )}

        {status && <p className={`mt-3 text-center text-[11px] ${muted}`}>{status}</p>}
      </div>
    </div>
  );
}
