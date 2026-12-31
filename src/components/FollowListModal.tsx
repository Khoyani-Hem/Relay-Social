import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import { MessageSquare, Users, X } from 'lucide-react';
import { db } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import { getPublicUserProfile } from '../services/chatService';
import type { FollowEdge, PublicUser } from '../types/chat';
import { Avatar } from './Avatar';
import { FollowButton } from './FollowButton';

export type FollowListKind = 'followers' | 'following';

interface FollowListModalProps {
  targetProfileId: string;
  targetUsername: string;
  kind: FollowListKind;
  activeProfileId: string;
  followingIds: Set<string>;
  requestedIds: Set<string>;
  blockedUserIds: Set<string>;
  onFollow: (target: PublicUser) => Promise<void>;
  onCancelRequest: (target: PublicUser) => Promise<void>;
  onUnfollow: (target: PublicUser) => Promise<void>;
  onOpenProfile: (user: PublicUser) => void;
  onStartChat: (user: PublicUser) => Promise<void>;
  onClose: () => void;
}

export function FollowListModal({
  targetProfileId,
  targetUsername,
  kind,
  activeProfileId,
  followingIds,
  requestedIds,
  blockedUserIds,
  onFollow,
  onCancelRequest,
  onUnfollow,
  onOpenProfile,
  onStartChat,
  onClose,
}: FollowListModalProps) {
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');
  const [messagingUid, setMessagingUid] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage('');

    const path = `profiles/${targetProfileId}/${kind}`;
    const unsubscribe = onSnapshot(
      query(collection(db, path), limit(100)),
      (snapshot) => {
        const edges = snapshot.docs
          .map((d) => d.data() as FollowEdge)
          .filter((e) => Boolean(e.profileId))
          .sort((a, b) => {
            const ta = a.createdAt ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });

        if (edges.length === 0) {
          if (!cancelled) {
            setUsers([]);
            setLoading(false);
          }
          return;
        }

        void Promise.all(
          edges.map((edge) => getPublicUserProfile(edge.profileId).catch(() => null))
        )
          .then((fetched) => {
            if (!cancelled) {
              setUsers(fetched.filter((u): u is PublicUser => u !== null));
              setLoading(false);
            }
          })
          .catch(() => {
            if (!cancelled) {
              setErrorMessage('Could not load this list right now.');
              setLoading(false);
            }
          });
      },
      () => {
        if (!cancelled) {
          setErrorMessage('Could not load this list right now.');
          setLoading(false);
        }
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [targetProfileId, kind]);

  const handleMessageClick = async (e: React.MouseEvent, peer: PublicUser) => {
    e.stopPropagation();
    if (messagingUid) return;
    setMessagingUid(peer.uid);
    try {
      await onStartChat(peer);
      onClose();
    } catch {
      setErrorMessage('Could not open chat right now.');
    } finally {
      setMessagingUid(null);
    }
  };

  const title = kind === 'followers' ? 'Followers' : 'Following';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} of @${targetUsername}`}
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[80dvh] flex flex-col rounded-2xl bg-[#161A23] border border-[#2A3142] shadow-2xl text-[#F4F6FA] overflow-hidden"
      >
        <div className="shrink-0 h-14 px-4 flex items-center justify-between border-b border-[#2A3142]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-tight">{title}</h2>
            <p className="text-xs text-[#94A3B8] truncate">@{targetUsername}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title.toLowerCase()} list`}
            className="h-9 w-9 shrink-0 flex items-center justify-center rounded-full text-[#94A3B8] hover:text-white hover:bg-[#222836] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mx-4 mt-3 rounded-xl bg-red-500/15 border border-red-500/35 px-3 py-2 text-xs text-red-300"
          >
            {errorMessage}
          </div>
        )}

        <div className="flex-1 overflow-y-auto py-1">
          {loading ? (
            <div className="divide-y divide-[#2A3142]/60">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="flex items-center gap-3 px-4 py-3 animate-pulse">
                  <div className="h-10 w-10 rounded-full bg-[#222836] shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3.5 w-28 rounded bg-[#222836]" />
                    <div className="h-3 w-20 rounded bg-[#222836]/70" />
                  </div>
                </div>
              ))}
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-6 text-center space-y-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#222836] text-[#94A3B8]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-[#F4F6FA]">
                {kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
              </p>
              <p className="text-xs text-[#94A3B8]">
                {kind === 'followers'
                  ? 'Profiles that follow this account will appear here.'
                  : 'Profiles this account follows will appear here.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#2A3142]/60" role="list">
              {users.map((entry) => {
                const isSelf = entry.uid === activeProfileId;
                const isBlocked = blockedUserIds.has(entry.uid);
                const isMessaging = messagingUid === entry.uid;

                return (
                  <li
                    key={entry.uid}
                    onClick={() => onOpenProfile(entry)}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-[#1D2230] transition-colors cursor-pointer"
                  >
                    <Avatar
                      name={entry.displayName}
                      photoURL={entry.photoURL}
                      seed={entry.uid}
                      size="md"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-semibold text-[#F4F6FA]">
                        {entry.displayName}
                        {isSelf && (
                          <span className="ml-1.5 text-[11px] font-medium text-[#818CF8]">
                            (You)
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-[#94A3B8]">@{entry.username}</p>
                    </div>

                    {!isSelf && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <FollowButton
                          target={entry}
                          activeProfileId={activeProfileId}
                          isFollowing={followingIds.has(entry.uid)}
                          isRequested={requestedIds.has(entry.uid)}
                          onFollow={onFollow}
                          onCancelRequest={onCancelRequest}
                          onUnfollow={onUnfollow}
                          size="sm"
                        />
                        {!isBlocked && followingIds.has(entry.uid) && (
                          <button
                            type="button"
                            disabled={isMessaging}
                            onClick={(e) => void handleMessageClick(e, entry)}
                            aria-label={`Message @${entry.username}`}
                            title={`Message @${entry.username}`}
                            className="h-[34px] w-[34px] flex items-center justify-center rounded-lg bg-[#222836] hover:bg-[#2A3142] text-[#94A3B8] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <MessageSquare className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
