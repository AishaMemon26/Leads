import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { apiFetch, setInMemorySession } from '../lib/api.ts';
import { signInWithGoogle, signOutFirebase } from '../lib/firebase.ts';
import type { AuthUser } from '../shared/crm-constants.ts';
import { TaqvionLogo } from './TaqvionLogo.tsx';

interface LoginViewProps {
  onAuthenticated: (user: AuthUser, serverTimestamp: string) => void;
}

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your administrator email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<{
        sessionToken: string;
        user: AuthUser;
        serverTimestamp: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setInMemorySession(result.sessionToken, 'session');
      setPassword('');
      onAuthenticated(result.user, result.serverTimestamp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setGoogleSubmitting(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const result = await apiFetch<{
        user: AuthUser;
        serverTimestamp: string;
      }>('/api/auth/firebase', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      setInMemorySession(null, 'firebase');
      onAuthenticated(result.user, result.serverTimestamp);
    } catch (err: unknown) {
      await signOutFirebase().catch(() => {});
      const message =
        err instanceof Error
          ? err.message.includes('popup-closed-by-user')
            ? 'Google sign-in was canceled.'
            : err.message
          : 'Google sign-in failed.';
      setError(message);
    } finally {
      setGoogleSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full grid lg:grid-cols-12 bg-[#F4F8FC]">
      {/* Left Architectural Brand Panel */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative bg-[#020B2D] overflow-hidden flex-col justify-between p-12">
        {!imgFailed ? (
          <img
            src="/src/assets/images/taqvion_login_architecture_1798799676883.jpg"
            alt="TAQVION modern hospital architecture"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#020B2D] via-[#091D56] to-[#020B2D]" />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(2,11,45,0.72) 0%, rgba(2,11,45,0.45) 45%, rgba(2,11,45,0.92) 100%)',
          }}
        />

        <div className="relative z-10">
          <TaqvionLogo variant="light" />
        </div>

        <div className="relative z-10 max-w-xl">
          <p className="text-[13px] font-medium tracking-[0.04em] text-[#12D9FF] mb-3">
            I-Hub Event Client Lead Management
          </p>
          <h1 className="font-display text-4xl xl:text-[44px] font-bold text-white leading-[1.12] tracking-[-0.02em] mb-5 text-balance">
            Every interested hospital and doctor in one permanent workspace.
          </h1>
          <p className="text-[15px] leading-relaxed text-[#D4E2F6] max-w-lg mb-10">
            Capture requirements during live meetings, manage multiple hospital stakeholders, track follow-ups, and synchronize updates across authorized laptops and mobile devices with PostgreSQL persistence.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-8 border-t border-white/15">
            <div>
              <div className="font-display text-lg font-semibold text-white">Centralized</div>
              <div className="text-[13px] text-[#B3C5E2] mt-1">Shared PostgreSQL database across devices</div>
            </div>
            <div>
              <div className="font-display text-lg font-semibold text-white">Audit-Safe</div>
              <div className="text-[13px] text-[#B3C5E2] mt-1">Soft deletion, conflict guards, full history</div>
            </div>
            <div>
              <div className="font-display text-lg font-semibold text-white">Ready to Export</div>
              <div className="text-[13px] text-[#B3C5E2] mt-1">Excel, CSV, bulk import, and backups</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center items-center px-6 py-12 sm:px-10 bg-white">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden mb-8">
            <TaqvionLogo variant="dark" />
          </div>

          <h2 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.015em]">
            Sign in to I-Hub CRM
          </h2>
          <p className="text-[14px] text-[#52647C] mt-1.5 mb-7">
            Authorized TAQVION HMS administrators and sales team members only.
          </p>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-[13px] text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-[13px] font-medium text-[#1F314F] mb-1.5">
                Email address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#7386A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your authorized email"
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#CFDCEB] bg-white text-[14px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/25 transition-colors"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-[13px] font-medium text-[#1F314F] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#7386A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-11 pl-10 pr-10 rounded-lg border border-[#CFDCEB] bg-white text-[14px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/25 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7386A3] hover:text-[#020B2D] p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || googleSubmitting}
              className="w-full h-11 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] disabled:opacity-60 text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>{submitting ? 'Verifying credentials…' : 'Sign in'}</span>
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#E2ECF5]" />
            <span className="text-[12px] text-[#7386A3]">or continue with</span>
            <div className="h-px flex-1 bg-[#E2ECF5]" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={submitting || googleSubmitting}
            className="w-full h-11 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] disabled:opacity-60 text-[#020B2D] text-[14px] font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
            </svg>
            <span>{googleSubmitting ? 'Signing in…' : 'Sign in with Google'}</span>
          </button>

          <p className="mt-8 text-[12px] text-[#7386A3] text-center leading-relaxed">
            Protected by salted password hashing, role-based access control, and server-verified sessions across all authorized devices.
          </p>
        </div>
      </div>
    </div>
  );
}
