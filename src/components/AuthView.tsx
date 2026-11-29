import React, { useCallback, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { auth, testConnection } from '../firebase';
import {
  fetchBackendAuthMe,
  fetchBackendHealth,
  verifySessionWithBackend,
  type BackendAuthMeResponse,
  type BackendHealthResponse,
  type BackendSessionVerifyResponse,
} from '../services/backendService';

interface AuthViewProps {
  user: User | null;
  isAdmin: boolean;
  sessionId: string;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

type AuthMode = 'signin' | 'signup' | 'reset';

function mapFirebaseAuthError(err: unknown): { message: string; needsConsoleEnable: boolean } {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : '';
  const rawMessage = err instanceof Error ? err.message : 'Authentication failed.';

  if (code === 'auth/operation-not-allowed') {
    return {
      message:
        'Email/Password sign-in is not enabled yet in your Firebase project. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password, or use Google Sign-In below.',
      needsConsoleEnable: true,
    };
  }
  if (code === 'auth/email-already-in-use') {
    return { message: 'An account with this email already exists. Switch to Sign In instead.', needsConsoleEnable: false };
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return { message: 'Incorrect email or password. Please check your credentials and try again.', needsConsoleEnable: false };
  }
  if (code === 'auth/weak-password') {
    return { message: 'Password must be at least 6 characters long.', needsConsoleEnable: false };
  }
  if (code === 'auth/invalid-email') {
    return { message: 'Please enter a valid email address.', needsConsoleEnable: false };
  }
  if (code === 'auth/too-many-requests') {
    return { message: 'Too many attempts. Wait a few moments before trying again.', needsConsoleEnable: false };
  }
  return { message: rawMessage, needsConsoleEnable: false };
}

export const AuthView: React.FC<AuthViewProps> = ({
  user,
  isAdmin,
  sessionId,
  onGoogleSignIn,
  onSignOut,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showConsoleGuide, setShowConsoleGuide] = useState(false);

  // Backend probe state
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthResult, setHealthResult] = useState<{
    data: BackendHealthResponse;
    latencyMs: number;
  } | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [firestoreOk, setFirestoreOk] = useState<boolean | null>(null);

  const [authProbeLoading, setAuthProbeLoading] = useState(false);
  const [authProbeResult, setAuthProbeResult] = useState<{
    me: BackendAuthMeResponse;
    session: BackendSessionVerifyResponse;
    latencyMs: number;
  } | null>(null);
  const [authProbeError, setAuthProbeError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';

  const probeHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const [health, dbOk] = await Promise.all([fetchBackendHealth(), testConnection()]);
      setHealthResult(health);
      setFirestoreOk(dbOk);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach /api/health');
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const probeAuthenticatedBackend = useCallback(async () => {
    if (!user) {
      setAuthProbeResult(null);
      return;
    }
    setAuthProbeLoading(true);
    setAuthProbeError(null);
    try {
      const [{ data: me, latencyMs }, session] = await Promise.all([
        fetchBackendAuthMe(),
        verifySessionWithBackend(sessionId),
      ]);
      setAuthProbeResult({ me, session, latencyMs });
    } catch (err) {
      setAuthProbeError(err instanceof Error ? err.message : 'Backend verification failed');
    } finally {
      setAuthProbeLoading(false);
    }
  }, [user, sessionId]);

  useEffect(() => {
    void probeHealth();
  }, [probeHealth]);

  useEffect(() => {
    if (user) {
      void probeAuthenticatedBackend();
    } else {
      setAuthProbeResult(null);
      setAuthProbeError(null);
    }
  }, [user, probeAuthenticatedBackend]);

  const handleSubmitEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setShowConsoleGuide(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAuthError('Email address is required.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setAuthNotice(`Password reset email sent to ${trimmedEmail}.`);
      } catch (err) {
        const mapped = mapFirebaseAuthError(err);
        setAuthError(mapped.message);
        setShowConsoleGuide(mapped.needsConsoleEnable);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup') {
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const cleanName = displayName.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        try {
          await sendEmailVerification(cred.user);
          setAuthNotice('Account created! A verification link was sent to your email address.');
        } catch {
          setAuthNotice('Account created and signed in.');
        }
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        setAuthNotice('Signed in successfully.');
      }
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      const mapped = mapFirebaseAuthError(err);
      setAuthError(mapped.message);
      setShowConsoleGuide(mapped.needsConsoleEnable);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendEmailVerification(user);
      setAuthNotice(`Verification email sent to ${user.email}.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not send verification email.');
    }
  };

  const copySnippet = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const curlHealthCmd = `curl -s ${origin}/api/health`;
  const curlAuthCmd = `curl -s ${origin}/api/auth/me \\\n  -H "Authorization: Bearer YOUR_FIREBASE_ID_TOKEN"`;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Account &amp; Backend Connection
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Sign in or create an account with Google or Email/Password, and inspect live Express
          backend token verification and API access.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 5 Cols: Sign In / Sign Up or Active Account */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {user ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-emerald-700">Authenticated Session</div>
                  <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                    {user.displayName || user.email || 'Signed-in User'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono">{user.email}</p>
                </div>
                {isAdmin && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="w-4 h-4" />
                    Admin
                  </span>
                )}
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Firebase UID</span>
                  <span className="font-mono text-slate-800 truncate max-w-[200px]">
                    {user.uid}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Email Verified</span>
                  <span className={user.emailVerified ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
                    {user.emailVerified ? 'Verified' : 'Unverified'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Local Session ID</span>
                  <span className="font-mono text-slate-700 truncate max-w-[200px]">
                    {sessionId}
                  </span>
                </div>
              </div>

              {!user.emailVerified && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
                  <p>
                    Your email is not verified yet. Verify it to unlock verified account permissions.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleResendVerification()}
                    className="font-semibold underline cursor-pointer"
                  >
                    Resend verification email
                  </button>
                </div>
              )}

              {authNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                  {authNotice}
                </div>
              )}
              {authError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {authError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void probeAuthenticatedBackend()}
                  disabled={authProbeLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${authProbeLoading ? 'animate-spin' : ''}`} />
                  Verify Token on Backend
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors ml-auto cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Mode Switcher */}
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  {mode === 'signin'
                    ? 'Sign in to SignSpeak'
                    : mode === 'signup'
                      ? 'Create an Account'
                      : 'Reset Password'}
                </h2>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                    className={`px-2.5 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signin' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setAuthError(null);
                      setAuthNotice(null);
                    }}
                    className={`px-2.5 py-1 font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>
              </div>

              {/* Google Primary Sign-In */}
              <button
                type="button"
                onClick={() => void onGoogleSignIn()}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                Continue with Google
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink mx-3 text-xs text-slate-400">or with email</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <form onSubmit={(e) => void handleSubmitEmailAuth(e)} className="space-y-3.5">
                {mode === 'signup' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setAuthError(null);
                            setAuthNotice(null);
                          }}
                          className="text-xs text-blue-700 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                {mode === 'signup' && (
                  <div>
                    <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <input
                      id="auth-confirm"
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                {authError && (
                  <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span>{authError}</span>
                  </div>
                )}

                {showConsoleGuide && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
                    <p className="font-semibold text-slate-900">How to enable Email/Password Auth:</p>
                    <ol className="list-decimal pl-4 space-y-0.5">
                      <li>Open Firebase Console for project <span className="font-mono">{healthResult?.data.projectId || 'gen-lang-client-0927169648'}</span>.</li>
                      <li>Go to Authentication → Sign-in method → Add new provider.</li>
                      <li>Select Email/Password, toggle Enable, and click Save.</li>
                    </ol>
                  </div>
                )}

                {authNotice && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                    {authNotice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {mode === 'signup' ? (
                    <>
                      <UserPlus className="w-4 h-4" />
                      {submitting ? 'Creating Account...' : 'Create Account'}
                    </>
                  ) : mode === 'reset' ? (
                    <>
                      <Mail className="w-4 h-4" />
                      {submitting ? 'Sending Reset Email...' : 'Send Reset Link'}
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      {submitting ? 'Signing In...' : 'Sign In with Email'}
                    </>
                  )}
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => setMode('signin')}
                    className="w-full text-xs text-slate-600 hover:text-slate-900 py-1 cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                )}
              </form>
            </>
          )}
        </section>

        {/* Right 7 Cols: Live Backend Connection & Access Guide */}
        <section className="lg:col-span-7 space-y-6">
          {/* Live Health & Auth Verification */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Server className="w-5 h-5 text-blue-700" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Live Express &amp; Firebase Backend Status
                  </h2>
                  <p className="text-xs text-slate-500">
                    Direct connection from React client to Express server on port 3000
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void probeHealth()}
                disabled={healthLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
                Test Connection
              </button>
            </div>

            {healthError ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {healthError}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-xs text-slate-500">Express API</div>
                  <div className="text-sm font-bold text-emerald-700 mt-0.5">
                    {healthResult ? 'Connected' : 'Checking...'}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-xs text-slate-500">Latency</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {healthResult ? `${healthResult.latencyMs} ms` : '—'}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-xs text-slate-500">Firestore DB</div>
                  <div
                    className={`text-sm font-bold mt-0.5 ${
                      firestoreOk ? 'text-emerald-700' : firestoreOk === false ? 'text-red-700' : 'text-slate-400'
                    }`}
                  >
                    {firestoreOk === null ? 'Checking...' : firestoreOk ? 'Connected' : 'Offline'}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="text-xs text-slate-500">Token Check</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">
                    {user
                      ? authProbeResult
                        ? 'Verified'
                        : authProbeError
                          ? 'Failed'
                          : 'Checking...'
                      : 'Sign in required'}
                  </div>
                </div>
              </div>
            )}

            {authProbeError && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                {authProbeError}
              </div>
            )}

            {authProbeResult && (
              <div className="bg-slate-950 text-slate-100 rounded-lg p-3.5 text-xs font-mono overflow-x-auto">
                {JSON.stringify(
                  {
                    endpoint: 'GET /api/auth/me + POST /api/backend/verify-session',
                    latencyMs: authProbeResult.latencyMs,
                    uid: authProbeResult.me.uid,
                    email: authProbeResult.me.email,
                    provider: authProbeResult.me.signInProvider,
                    isAdmin: authProbeResult.me.isAdmin,
                    sessionVerified: authProbeResult.session.verified,
                  },
                  null,
                  2
                )}
              </div>
            )}
          </div>

          {/* How to Access the Backend */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">How to Access the Backend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                API base URL, available REST routes, Firebase token auth, and Firestore database console info.
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-medium text-slate-700">Active Backend Base URL</span>
                <span className="font-mono text-slate-900">{origin}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-medium text-slate-700">Firebase Project &amp; Firestore DB</span>
                <span className="font-mono text-slate-900">
                  {healthResult?.data.projectId || 'gen-lang-client-0927169648'} /{' '}
                  {healthResult?.data.firestoreDatabaseId || 'ai-studio-640adcca-7b4b-4c70-8322-81233d1e16dc'}
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {[
                {
                  route: 'GET /api/health',
                  access: 'Public',
                  desc: 'Returns Express server status, active Firebase project/database IDs, and runtime mode.',
                },
                {
                  route: 'GET /api/signs',
                  access: 'Public',
                  desc: 'Returns the 32 supported gesture labels (6 phrases + A–Z alphabet).',
                },
                {
                  route: 'GET /api/auth/me',
                  access: 'Bearer ID Token',
                  desc: 'Verifies Firebase Auth ID token server-side and returns UID, email, provider, and admin role.',
                },
                {
                  route: 'POST /api/backend/verify-session',
                  access: 'Bearer ID Token',
                  desc: 'Binds a client sessionId to your verified Firebase account on the server.',
                },
                {
                  route: 'POST /api/backend/report',
                  access: 'Bearer ID Token',
                  desc: 'Validates and stamps an analytics telemetry summary payload server-side.',
                },
              ].map((ep) => (
                <div key={ep.route} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">{ep.route}</div>
                    <div className="text-slate-600 mt-0.5">{ep.desc}</div>
                  </div>
                  <span className="text-xs font-medium text-blue-700 shrink-0">{ep.access}</span>
                </div>
              ))}
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">Public Health Check (curl)</span>
                <button
                  type="button"
                  onClick={() => void copySnippet('health', curlHealthCmd)}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {copiedId === 'health' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'health' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto">
                {curlHealthCmd}
              </pre>

              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">Authenticated Backend Call (Bearer Token)</span>
                <button
                  type="button"
                  onClick={() => void copySnippet('auth', curlAuthCmd)}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {copiedId === 'auth' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'auth' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-3 bg-slate-950 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto">
                {curlAuthCmd}
              </pre>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
