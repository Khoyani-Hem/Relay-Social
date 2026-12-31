import { useState } from 'react';
import { ArrowRight, AtSign, Download, Lock, Moon, Sun, Zap } from 'lucide-react';
import { IOS_INSTALL_TIP, MANUAL_INSTALL_TIP, usePwaInstall } from '../hooks/usePwaInstall';
import { RelayLogo } from './RelayLogo';

interface WelcomeScreenProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGetStarted: () => void;
}

export function WelcomeScreen({
  theme,
  onToggleTheme,
  onGetStarted,
}: WelcomeScreenProps) {
  const { canShowInstall, promptInstall } = usePwaInstall();
  const [installTip, setInstallTip] = useState<string | null>(null);

  const handleInstallClick = async () => {
    try {
      const result = await promptInstall();
      if (result === 'ios') {
        setInstallTip((prev) => (prev === IOS_INSTALL_TIP ? null : IOS_INSTALL_TIP));
      } else if (result === 'manual') {
        setInstallTip((prev) => (prev === MANUAL_INSTALL_TIP ? null : MANUAL_INSTALL_TIP));
      } else {
        setInstallTip(null);
      }
    } catch {
      setInstallTip(MANUAL_INSTALL_TIP);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Compact top bar with brand text only and theme toggle */}
      <header className="shrink-0 h-16 px-5 sm:px-8 lg:px-12 flex items-center justify-between bg-[var(--bg-surface)]/80 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <span className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
          Relay
        </span>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[#6366F1]/60 transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Moon className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* Main welcome section */}
      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-12 py-12 lg:py-16 grid lg:grid-cols-12 gap-12 lg:gap-16 items-center">
          {/* Left column: Centered SVG logo above Relay, tagline, and Get Started button */}
          <div className="lg:col-span-7 space-y-8">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left space-y-5">
              <div className="flex flex-col items-center lg:items-start gap-3">
                <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[0_0_40px_rgba(99,102,241,0.16)]">
                  <RelayLogo className="h-12 w-12" />
                </div>
                <span className="text-sm font-semibold tracking-wide text-[#818CF8]">
                  Relay
                </span>
              </div>

              <div className="space-y-3">
                <h1 className="text-[clamp(2.4rem,5.2vw,3.75rem)] font-bold tracking-tight leading-[1.06] text-[var(--text-primary)] [text-wrap:balance]">
                  Instant, private messaging.
                </h1>
                <p className="text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed max-w-lg mx-auto lg:mx-0">
                  Connect 1-on-1 using a unique @username with real-time delivery, seen receipts, and offline caching.
                </p>
              </div>

              <div className="w-full sm:w-auto pt-1">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="btn-primary-glow w-full sm:w-auto min-h-[52px] inline-flex items-center justify-center gap-2 rounded-xl px-8 py-3.5 text-base font-semibold whitespace-nowrap cursor-pointer"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-4.5 w-4.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* 3 concise feature highlights */}
            <div className="grid sm:grid-cols-3 gap-6 pt-8 border-t border-[var(--border-subtle)]">
              <div className="space-y-2">
                <Zap className="h-5 w-5 text-[#6366F1]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Real-time & offline ready
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  Messages sync instantaneously with seen indicators and local caching when you drop offline.
                </p>
              </div>

              <div className="space-y-2">
                <AtSign className="h-5 w-5 text-[#6366F1]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Unique @usernames
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  Claim your handle and find friends quickly by name or username to start chatting.
                </p>
              </div>

              <div className="space-y-2">
                <Lock className="h-5 w-5 text-[#6366F1]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Participant-only privacy
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  Chats are restricted strictly to the two participants, with block, report, and delete controls.
                </p>
              </div>
            </div>

            {canShowInstall && (
              <div className="pwa-install-ui flex flex-col items-center lg:items-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:border-[#6366F1]/60 hover:text-[#6366F1] dark:hover:text-[#818CF8] transition-colors cursor-pointer"
                >
                  <Download className="h-4 w-4 text-[#6366F1] dark:text-[#818CF8]" aria-hidden="true" />
                  <span>Install Relay App</span>
                </button>
                {installTip && (
                  <p
                    role="status"
                    className="text-xs text-[var(--text-secondary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 max-w-sm text-center lg:text-left"
                  >
                    {installTip}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right column: Sleek Relay chat preview card */}
          <div className="hidden lg:block lg:col-span-5">
            <div className="rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 space-y-4">
              <div className="flex items-center gap-3 pb-4 border-b border-[var(--border-subtle)]">
                <div className="h-10 w-10 rounded-full bg-[#6366F1] text-white flex items-center justify-center text-sm font-semibold">
                  MK
                </div>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Maya Kapoor
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">@maya.k</p>
                </div>
              </div>

              <div className="space-y-2.5 py-2">
                <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]">
                  Are we still on for coffee after the standup?
                  <span className="block text-[11px] text-[var(--text-secondary)] mt-1 text-right tabular-nums">
                    9:41 AM
                  </span>
                </div>

                <div className="max-w-[82%] ml-auto rounded-2xl rounded-br-md bg-[#6366F1] px-3.5 py-2.5 text-sm text-white">
                  Yes! Heading down to the corner spot in 10 minutes.
                  <span className="block text-[11px] text-indigo-100/85 mt-1 text-right tabular-nums">
                    9:42 AM · Seen
                  </span>
                </div>

                <div className="max-w-[78%] rounded-2xl rounded-bl-md bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]">
                  Perfect, grab me a table by the window.
                  <span className="block text-[11px] text-[var(--text-secondary)] mt-1 text-right tabular-nums">
                    9:42 AM
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="shrink-0 py-5 px-5 sm:px-8 lg:px-12 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>Relay · Instant, private messaging.</span>
        <span>Built with Firebase Authentication & Cloud Firestore</span>
      </footer>
    </div>
  );
}
