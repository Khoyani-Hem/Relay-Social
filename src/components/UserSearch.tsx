import { useEffect, useState } from 'react';
import { MessageSquare, Search, UserX, X } from 'lucide-react';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import { searchDirectoryUsers } from '../services/chatService';
import type { PublicUser } from '../types/chat';
import { Avatar } from './Avatar';
import { FollowButton } from './FollowButton';

interface UserSearchProps {
  currentUser: PublicUser;
  ownProfileIds?: Set<string>;
  blockedUserIds: Set<string>;
  followingIds: Set<string>;
  requestedIds: Set<string>;
  onFollow: (peer: PublicUser) => Promise<void>;
  onCancelRequest: (peer: PublicUser) => Promise<void>;
  onUnfollow: (peer: PublicUser) => Promise<void>;
  onOpenProfile: (peer: PublicUser) => void;
  onStartChat: (peer: PublicUser) => Promise<void>;
  isOnline: boolean;
}

export function UserSearch({
  currentUser,
  ownProfileIds,
  blockedUserIds,
  followingIds,
  requestedIds,
  onFollow,
  onCancelRequest,
  onUnfollow,
  onOpenProfile,
  onStartChat,
  isOnline,
}: UserSearchProps) {
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingUid, setStartingUid] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorMessage('');
      try {
        const users = await searchDirectoryUsers(queryText, currentUser.uid, ownProfileIds);
        if (!cancelled) {
          setResults(users);
        }
      } catch {
        if (!cancelled) {
          setErrorMessage(
            isOnline
              ? 'Could not load people right now. Please try again.'
              : 'Showing cached directory is unavailable while offline.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queryText, currentUser.uid, ownProfileIds, isOnline]);

  const handleSelectChat = async (e: React.MouseEvent, peer: PublicUser) => {
    e.stopPropagation();
    setErrorMessage('');
    setStartingUid(peer.uid);
    try {
      await onStartChat(peer);
    } catch (error) {
      if (error instanceof Error && error.message === 'BLOCKED_OR_UNAVAILABLE') {
        setErrorMessage('Unable to start a conversation with this person.');
      } else {
        setErrorMessage('Could not open the chat. Please try again.');
      }
    } finally {
      setStartingUid(null);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search by name or @username"
            aria-label="Search users"
            className="w-full min-h-[44px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/25"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => setQueryText('')}
              aria-label="Clear search"
              className="absolute right-0 top-0 h-full min-w-[44px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="mx-4 mt-3 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
          {errorMessage}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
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
        ) : results.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center space-y-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-bubble-in)] text-[var(--text-secondary)]">
              <UserX className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {queryText ? 'No matching users found' : 'No other people yet'}
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-xs">
              {queryText
                ? 'Try a different name or username. Users can also hide themselves from search in Profile.'
                : 'Share Relay with a friend so they can create an account and appear here.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]" role="list">
            {results.map((peer) => {
              const isBlocked = blockedUserIds.has(peer.uid);
              const isBusy = startingUid === peer.uid;
              const isSelf = peer.uid === currentUser.uid;

              return (
                <li
                  key={peer.uid}
                  onClick={() => onOpenProfile(peer)}
                  className="w-full min-h-[68px] flex items-center gap-3 px-4 py-3 text-left hover:bg-[var(--bg-bubble-in)]/50 transition-colors cursor-pointer"
                >
                  <Avatar
                    name={peer.displayName}
                    photoURL={peer.photoURL}
                    seed={peer.uid}
                    size="md"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="truncate text-[15px] font-medium text-[var(--text-primary)]">
                      {peer.displayName}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      @{peer.username}
                      {peer.bio ? ` · ${peer.bio}` : ''}
                    </p>
                  </div>

                  <div className="shrink-0 flex items-center gap-1.5">
                    {isBlocked ? (
                      <span className="text-xs font-medium text-[var(--text-secondary)] px-1">
                        Blocked
                      </span>
                    ) : !isSelf ? (
                      <>
                        <FollowButton
                          target={peer}
                          activeProfileId={currentUser.uid}
                          isFollowing={followingIds.has(peer.uid)}
                          isRequested={requestedIds.has(peer.uid)}
                          onFollow={onFollow}
                          onCancelRequest={onCancelRequest}
                          onUnfollow={onUnfollow}
                          size="sm"
                        />
                        {followingIds.has(peer.uid) && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => void handleSelectChat(e, peer)}
                            aria-label={`Message @${peer.username}`}
                            title={`Message @${peer.username}`}
                            className="h-[34px] w-[34px] flex items-center justify-center rounded-lg bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] text-[#6366F1] dark:text-[#818CF8] hover:border-[#6366F1]/50 transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            <MessageSquare className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </>
                    ) : null}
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
