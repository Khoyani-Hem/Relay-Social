import { useState } from 'react';
import { sendEmailVerification, signOut, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Mail, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';

interface VerifyEmailScreenProps {
  user: User;
  onVerified: () => Promise<void>;
}

export function VerifyEmailScreen({ user, onVerified }: VerifyEmailScreenProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useAutoDismissState('');

  const handleCheckVerified = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setChecking(true);
    try {
      await user.reload();
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        await onVerified();
      } else {
        setErrorMessage('Your email is not verified yet. Open the link in your inbox and try again.');
      }
    } catch {
      setErrorMessage('Could not check verification status. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setResending(true);
    try {
      await sendEmailVerification(user);
      setStatusMessage('Verification link sent. Check your inbox and spam folder.');
    } catch {
      setErrorMessage('Too many attempts. Please wait a minute before requesting another email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-canvas)] p-5">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-5">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#6366F1]/15 text-[#6366F1] dark:text-[#818CF8]">
          <Mail className="h-6 w-6" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Verify your email
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            We sent a verification link to{' '}
            <span className="font-medium text-[var(--text-primary)]">{user.email}</span>.
            Confirm your address to start messaging securely.
          </p>
        </div>

        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && (
          <div className="flex items-start gap-2 rounded-xl bg-[#6366F1]/12 border border-[#6366F1]/30 px-3 py-2.5 text-sm text-[var(--text-primary)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#818CF8]" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleCheckVerified}
            disabled={checking}
            className="btn-primary-glow w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Checking...' : "I've verified — continue"}</span>
          </button>

          <button
            type="button"
            onClick={handleResend}
            disabled={resending}
            className="w-full min-h-[44px] rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {resending ? 'Sending...' : 'Resend verification email'}
          </button>

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full min-h-[44px] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Log Out
          </button>
        </div>
      </div>
    </div>
  );
}
