import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { PublicUser } from '../types/chat';

interface FollowButtonProps {
  target: PublicUser;
  activeProfileId: string;
  isFollowing: boolean;
  isRequested?: boolean;
  onFollow: (target: PublicUser) => Promise<void>;
  onCancelRequest?: (target: PublicUser) => Promise<void>;
  onUnfollow: (target: PublicUser) => Promise<void>;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  disabled?: boolean;
}

export function FollowButton({
  target,
  activeProfileId,
  isFollowing,
  isRequested = false,
  onFollow,
  onCancelRequest,
  onUnfollow,
  size = 'sm',
  fullWidth = false,
  disabled = false,
}: FollowButtonProps) {
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!confirmOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [confirmOpen]);

  // Never render Follow button on the user's own active profile
  if (target.uid === activeProfileId) {
    return null;
  }

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (inFlightRef.current || busy || disabled) return;

    if (isFollowing) {
      setConfirmOpen(true);
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    try {
      if (isRequested && onCancelRequest) {
        await onCancelRequest(target);
      } else {
        await onFollow(target);
      }
    } catch {
      // Error feedback is already shown by the 3-second toast handler
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleConfirmUnfollow = async () => {
    if (inFlightRef.current || busy) return;
    inFlightRef.current = true;
    setBusy(true);
    setConfirmOpen(false);
    try {
      await onUnfollow(target);
    } catch {
      // Error feedback is already shown by the 3-second toast handler
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const sizeClass =
    size === 'md'
      ? 'min-h-[42px] px-5 text-sm rounded-xl'
      : 'min-h-[34px] px-3.5 text-xs rounded-lg';

  return (
    <>
      <button
        type="button"
        disabled={busy || disabled}
        onClick={(e) => void handleClick(e)}
        aria-pressed={isFollowing || isRequested}
        aria-label={
          isFollowing
            ? `Following @${target.username}`
            : isRequested
              ? `Cancel follow request to @${target.username}`
              : `Follow @${target.username}`
        }
        className={`shrink-0 inline-flex items-center justify-center gap-1.5 font-semibold transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${sizeClass} ${
          fullWidth ? 'w-full' : ''
        } ${
          isFollowing
            ? 'bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-red-500/45 hover:text-red-400'
            : isRequested
              ? 'bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[#6366F1]/40'
              : 'bg-[#6366F1] hover:bg-[#5558E6] text-white'
        }`}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : isFollowing ? (
          'Following'
        ) : isRequested ? (
          'Requested'
        ) : (
          'Follow'
        )}
      </button>

      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Unfollow @${target.username}`}
          onClick={(e) => {
            e.stopPropagation();
            setConfirmOpen(false);
          }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#161A23] border border-[#2A3142] shadow-2xl p-5 text-[#F4F6FA] space-y-4 text-center"
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold">Unfollow @{target.username}?</h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Their profile will be removed from this profile&apos;s following list.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmUnfollow()}
                className="w-full min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                Unfollow
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmOpen(false)}
                className="w-full min-h-[40px] rounded-xl bg-[#222836] hover:bg-[#2A3142] text-[#F4F6FA] text-sm font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
