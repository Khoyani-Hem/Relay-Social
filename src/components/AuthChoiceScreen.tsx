import { ArrowLeft, LogIn, Moon, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import { RelayLogo } from './RelayLogo';

interface AuthChoiceScreenProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onBack: () => void;
  onLogIn: () => void;
  onCreateAccount: () => void;
}

export function AuthChoiceScreen({
  theme,
  onToggleTheme,
  onBack,
  onLogIn,
  onCreateAccount,
}: AuthChoiceScreenProps) {
  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      <header className="shrink-0 h-16 px-5 sm:px-8 flex items-center justify-between bg-[var(--bg-surface)]/80 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 -ml-2 px-2 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Home</span>
        </button>

        <div className="flex items-center gap-3">
          <RelayLogo className="h-7 w-7" />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-7 sm:p-9 space-y-7">
          <div className="space-y-2.5 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <RelayLogo className="h-10 w-10" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] pt-1">
              Welcome to Relay
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Choose how you would like to continue. No account is created until you complete sign-up yourself.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={onCreateAccount}
              className="btn-primary-glow w-full min-h-[52px] inline-flex items-center justify-center gap-2.5 rounded-xl px-5 py-3 text-sm font-semibold cursor-pointer"
            >
              <UserPlus className="h-4.5 w-4.5" aria-hidden="true" />
              <span>Create Account</span>
            </button>

            <button
              type="button"
              onClick={onLogIn}
              className="w-full min-h-[52px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-5 py-3 text-sm font-semibold text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors cursor-pointer"
            >
              <LogIn className="h-4.5 w-4.5" aria-hidden="true" />
              <span>Log In</span>
            </button>
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)] flex items-start gap-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#818CF8] mt-0.5" aria-hidden="true" />
            <span>
              Your chats stay strictly between you and the other participant. You can delete your account at any time.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
