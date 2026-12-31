import { useRef, useState } from 'react';
import { ArrowLeft, Loader2, UserPlus } from 'lucide-react';
import type { FollowRequest } from '../types/chat';
import { Avatar } from './Avatar';

interface FollowRequestsViewProps {
  requests: FollowRequest[];
  loading: boolean;
  onAccept: (request: FollowRequest) => Promise<void>;
  onDecline: (request: FollowRequest) => Promise<void>;
  onOpenProfile?: (request: FollowRequest) => void;
  onBack: () => void;
}

export function FollowRequestsView({
  requests,
  loading,
  onAccept,
  onDecline,
  onOpenProfile,
  onBack,
}: FollowRequestsViewProps) {
  const [busyAction, setBusyAction] = useState<{
    fromProfileId: string;
    action: 'accept' | 'decline';
  } | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());

  const handleAccept = async (e: React.MouseEvent, req: FollowRequest) => {
    e.stopPropagation();
    if (inFlightRef.current.has(req.fromProfileId)) return;
    inFlightRef.current.add(req.fromProfileId);
    setBusyAction({ fromProfileId: req.fromProfileId, action: 'accept' });
    try {
      await onAccept(req);
    } finally {
      inFlightRef.current.delete(req.fromProfileId);
      setBusyAction((prev) =>
        prev?.fromProfileId === req.fromProfileId ? null : prev
      );
    }
  };

  const handleDecline = async (e: React.MouseEvent, req: FollowRequest) => {
    e.stopPropagation();
    if (inFlightRef.current.has(req.fromProfileId)) return;
    inFlightRef.current.add(req.fromProfileId);
    setBusyAction({ fromProfileId: req.fromProfileId, action: 'decline' });
    try {
      await onDecline(req);
    } finally {
      inFlightRef.current.delete(req.fromProfileId);
      setBusyAction((prev) =>
        prev?.fromProfileId === req.fromProfileId ? null : prev
      );
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-surface)]">
      <header className="shrink-0 h-14 px-3 flex items-center gap-2 border-b border-[var(--border-subtle)] pt-safe">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chats"
          className="h-10 w-10 shrink-0 flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-base font-semibold tracking-tight text-[var(--text-primary)] truncate">
            Follow Requests
          </h1>
          {requests.length > 0 && (
            <span className="shrink-0 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#6366F1]/18 text-[#6366F1] dark:text-[#818CF8] text-[11px] font-bold tabular-nums">
              {requests.length > 99 ? '99+' : requests.length}
            </span>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto pb-20 lg:pb-6">
        {loading ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center gap-3 px-4 py-3.5 animate-pulse">
                <div className="h-11 w-11 rounded-full bg-[var(--bg-bubble-in)] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-28 rounded bg-[var(--bg-bubble-in)]" />
                  <div className="h-3 w-20 rounded bg-[var(--bg-bubble-in)]/70" />
                </div>
              </div>
            ))}
          </div>
        ) : requests.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-bubble-in)] text-[var(--text-secondary)]">
              <UserPlus className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No follow requests yet
              </p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                When someone asks to follow this profile, you can accept or decline them here.
              </p>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {requests.map((req) => {
              const isRowBusy = busyAction?.fromProfileId === req.fromProfileId;
              const isAccepting = isRowBusy && busyAction?.action === 'accept';
              const isDeclining = isRowBusy && busyAction?.action === 'decline';

              return (
                <li
                  key={req.fromProfileId}
                  onClick={() => onOpenProfile?.(req)}
                  className={`flex items-center gap-3 px-4 py-3.5 transition-colors ${
                    onOpenProfile ? 'hover:bg-[var(--bg-bubble-in)]/50 cursor-pointer' : ''
                  }`}
                >
                  <Avatar
                    name={req.fullName}
                    photoURL={req.photoUrl}
                    seed={req.fromProfileId}
                    size="md"
                  />

                  <div className="flex-1 min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {req.fullName}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      @{req.username}
                    </p>
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRowBusy}
                      onClick={(e) => void handleAccept(e, req)}
                      aria-label={`Accept follow request from @${req.username}`}
                      className="min-h-[34px] px-3 inline-flex items-center justify-center rounded-lg bg-[#6366F1] hover:bg-[#5558E6] text-white text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isAccepting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        'Accept'
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isRowBusy}
                      onClick={(e) => void handleDecline(e, req)}
                      aria-label={`Decline follow request from @${req.username}`}
                      className="min-h-[34px] px-3 inline-flex items-center justify-center rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-500 dark:text-red-400 text-xs font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isDeclining ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        'Decline'
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
