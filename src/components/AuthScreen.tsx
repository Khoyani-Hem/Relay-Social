import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  WifiOff,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import { checkUsernameAvailability } from '../services/chatService';
import type { PendingSignupData } from '../types/chat';
import {
  getMaxBirthDateIso,
  MAX_USERNAME_LENGTH,
  sanitizeUsername,
  validateDateOfBirth,
  validateDisplayName,
  validateUsername,
} from '../utils/validation';
import { RelayLogo } from './RelayLogo';

export type AuthMode = 'login' | 'signup' | 'reset';

interface AuthScreenProps {
  initialMode: AuthMode;
  isOnline: boolean;
  onBackToWelcome: () => void;
  onSwitchToSignup?: () => void;
  onAuthSuccess: (pending?: PendingSignupData) => void;
}

function mapAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your details and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try logging in instead.';
    case 'auth/weak-password':
      return 'Use a stronger password (at least 6 characters).';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication yet. Enable it in the Firebase Console under Authentication > Sign-in method, or continue with Google.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network connection issue. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return 'Unable to complete authentication. Please try again.';
  }
}

export function AuthScreen({
  initialMode,
  isOnline,
  onBackToWelcome,
  onSwitchToSignup,
  onAuthSuccess,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameMessage, setUsernameMessage] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');
  const [infoMessage, setInfoMessage] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setErrorMessage('');
    setInfoMessage('');
  }, [initialMode]);

  // Real-time @username availability check against /usernames/{username}
  useEffect(() => {
    if (mode !== 'signup') return;
    const cleaned = username.trim().toLowerCase();
    if (!cleaned) {
      setUsernameStatus('idle');
      setUsernameMessage('');
      return;
    }

    const formatErr = validateUsername(cleaned);
    if (formatErr) {
      setUsernameStatus('invalid');
      setUsernameMessage(formatErr);
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameMessage('Checking availability...');

    const timer = window.setTimeout(async () => {
      const result = await checkUsernameAvailability(cleaned);
      if (cancelled) return;
      if (result.available) {
        setUsernameStatus('available');
        setUsernameMessage(`@${cleaned} is available`);
      } else {
        setUsernameStatus('taken');
        setUsernameMessage(result.error || 'That username is already taken.');
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, username]);

  const handleGoogleSignIn = async () => {
    setErrorMessage('');
    setInfoMessage('');
    setGoogleSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onAuthSuccess();
    } catch (error) {
      const code = (error as { code?: string }).code || '';
      setErrorMessage(mapAuthError(code));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setInfoMessage('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfoMessage('Password reset email sent. Check your inbox to reset your password.');
      } catch (error) {
        const code = (error as { code?: string }).code || '';
        setErrorMessage(mapAuthError(code));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'signup') {
      const nameErr = validateDisplayName(displayName);
      if (nameErr) {
        setErrorMessage(nameErr);
        return;
      }

      const normalizedUsername = username.trim().toLowerCase();
      const userErr = validateUsername(normalizedUsername);
      if (userErr) {
        setErrorMessage(userErr);
        return;
      }

      const dobErr = validateDateOfBirth(dateOfBirth);
      if (dobErr) {
        setErrorMessage(dobErr);
        return;
      }

      if (password.length < 6) {
        setErrorMessage('Password must be at least 6 characters.');
        return;
      }

      setSubmitting(true);
      try {
        const check = await checkUsernameAvailability(normalizedUsername);
        if (!check.available) {
          setUsernameStatus('taken');
          setUsernameMessage(check.error || 'That username is already taken.');
          setErrorMessage(check.error || 'Please choose a different username.');
          setSubmitting(false);
          return;
        }

        const pendingData: PendingSignupData = {
          displayName: displayName.trim(),
          username: normalizedUsername,
          dateOfBirth,
        };

        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: pendingData.displayName });
        await sendEmailVerification(cred.user);
        onAuthSuccess(pendingData);
      } catch (error) {
        const code = (error as { code?: string }).code || '';
        setErrorMessage(mapAuthError(code));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
      onAuthSuccess();
    } catch (error) {
      const code = (error as { code?: string }).code || '';
      setErrorMessage(mapAuthError(code));
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMessage('');
    setInfoMessage('');
  };

  const inputBase =
    'w-full min-h-[44px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25';

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col lg:grid lg:grid-cols-2">
      {/* Desktop brand panel */}
      <div className="hidden lg:flex flex-col justify-between bg-[#161A23] text-[#F4F6FA] border-r border-[#2A3142] p-12 xl:p-16">
        <button
          type="button"
          onClick={onBackToWelcome}
          aria-label="Back to Relay home"
          className="inline-flex items-center w-fit cursor-pointer"
        >
          <RelayLogo className="h-9 w-9" />
        </button>

        <div className="max-w-md space-y-5">
          <h1 className="text-4xl font-semibold tracking-tight leading-[1.15] [text-wrap:balance]">
            {mode === 'signup'
              ? 'Claim your handle and start chatting.'
              : 'Welcome back to your private inbox.'}
          </h1>
          <p className="text-base text-[#94A3B8] leading-relaxed">
            Instant, private messaging with unique @usernames, seen receipts, and offline message caching.
          </p>
          <div className="pt-4 border-t border-[#2A3142] flex items-center gap-3 text-sm text-[#94A3B8]">
            <Lock className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
            <span>Passwords are protected by Firebase Auth and never stored in Firestore</span>
          </div>
        </div>

        <div className="text-sm text-[#94A3B8]">Relay · Instant, private messaging.</div>
      </div>

      {/* Auth form panel */}
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-8 sm:px-8">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackToWelcome}
              className="inline-flex min-h-[40px] items-center gap-1.5 -ml-2 px-2 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </button>

            <div className="flex items-center lg:hidden">
              <RelayLogo className="h-7 w-7" />
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {mode === 'login' && 'Log in to Relay'}
              {mode === 'signup' && 'Create your account'}
              {mode === 'reset' && 'Reset your password'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {mode === 'login' && 'Enter your details to return to your chats.'}
              {mode === 'signup' && 'Set up your profile to message friends 1-on-1.'}
              {mode === 'reset' && 'We will email you a link to choose a new password.'}
            </p>
          </div>

          {!isOnline && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 px-3.5 py-3 text-sm text-amber-800 dark:text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>You appear to be offline. Connect to sign in.</span>
            </div>
          )}

          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={googleSubmitting || submitting}
                className="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 active:scale-[0.99] transition-all disabled:opacity-60 cursor-pointer"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{googleSubmitting ? 'Signing in...' : 'Continue with Google'}</span>
              </button>

              <div className="relative flex items-center gap-3">
                <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                <span className="text-xs text-[var(--text-secondary)]">or with email</span>
                <div className="h-px flex-1 bg-[var(--border-subtle)]" />
              </div>
            </>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-3 text-sm text-red-700 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl bg-[#6366F1]/12 border border-[#6366F1]/30 px-3.5 py-3 text-sm text-[var(--text-primary)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#818CF8]" aria-hidden="true" />
              <span>{infoMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="full-name"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Full name
                  </label>
                  <input
                    id="full-name"
                    type="text"
                    autoComplete="name"
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Jordan Patel"
                    className={inputBase}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="signup-username"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                      @
                    </span>
                    <input
                      id="signup-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={MAX_USERNAME_LENGTH}
                      value={username}
                      onChange={(e) => setUsername(sanitizeUsername(e.target.value))}
                      placeholder="jordan.patel"
                      className={`${inputBase} pl-8 pr-10 ${
                        usernameStatus === 'available'
                          ? 'border-[#6366F1]'
                          : usernameStatus === 'taken' || usernameStatus === 'invalid'
                            ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                            : ''
                      }`}
                    />
                    <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                      {usernameStatus === 'checking' && (
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" aria-hidden="true" />
                      )}
                      {usernameStatus === 'available' && (
                        <CheckCircle2 className="h-4 w-4 text-[#818CF8]" aria-hidden="true" />
                      )}
                      {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                        <AlertCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                  <p
                    className={`text-xs ${
                      usernameStatus === 'available'
                        ? 'text-[#6366F1] dark:text-[#818CF8]'
                        : usernameStatus === 'taken' || usernameStatus === 'invalid'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {usernameMessage || 'Lowercase letters, numbers, underscores, and periods only.'}
                  </p>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="signup-dob"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Date of birth
                  </label>
                  <input
                    id="signup-dob"
                    type="date"
                    max={getMaxBirthDateIso()}
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className={inputBase}
                  />
                  <p className="text-xs text-[var(--text-secondary)]">
                    Must be 13 or older. Stored privately and never shown on your profile.
                  </p>
                </div>
              </>
            )}

            <div className="space-y-1">
              <label
                htmlFor="email"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Email address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={inputBase}
              />
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'Minimum 6 characters' : 'Enter password'}
                    className={`${inputBase} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 h-full min-w-[44px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                googleSubmitting ||
                (mode === 'signup' &&
                  (usernameStatus === 'checking' ||
                    usernameStatus === 'taken' ||
                    usernameStatus === 'invalid'))
              }
              className="btn-primary-glow w-full min-h-[48px] rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-55 cursor-pointer"
            >
              {submitting
                ? mode === 'signup'
                  ? 'Creating account...'
                  : mode === 'reset'
                    ? 'Sending link...'
                    : 'Logging in...'
                : mode === 'signup'
                  ? 'Create Account'
                  : mode === 'reset'
                    ? 'Send reset link'
                    : 'Log In'}
            </button>
          </form>

          <div className="text-center text-sm text-[var(--text-secondary)]">
            {mode === 'login' && (
              <>
                New to Relay?{' '}
                <button
                  type="button"
                  onClick={() => (onSwitchToSignup ? onSwitchToSignup() : switchMode('signup'))}
                  className="font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
                >
                  Create Account
                </button>
              </>
            )}
            {mode === 'signup' && (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
                >
                  Log In
                </button>
              </>
            )}
            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
              >
                Back to Log In
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
