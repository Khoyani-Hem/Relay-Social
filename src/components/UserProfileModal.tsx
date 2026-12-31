import { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query } from 'firebase/firestore';
import { Lock, MessageSquare, X } from 'lucide-react';
import { db } from '../firebase';
import { useAutoDismissState, useToast } from '../hooks/useAutoDismissError';
import { getFollowCounts } from '../services/chatService';
import type { PublicUser } from '../types/chat';
import { Avatar } from './Avatar';
import { FollowButton } from './FollowButton';
import type { FollowListKind } from './FollowListModal';

interface UserProfileModalProps {
  initialUser: PublicUser;
  activeProfileId: string;
  isFollowing: boolean;
  isRequested?: boolean;
  isBlocked: boolean;
  onFollow: (target: PublicUser) => Promise<void>;
  onCancelRequest?: (target: PublicUser) => Promise<void>;
  onUnfollow: (target: PublicUser) => Promise<void>;
  onOpenFollowList: (target: PublicUser, kind: FollowListKind) => void;
  onStartChat: (target: PublicUser) => Promise<void>;
  onClose: () => void;
  pauseEscape?: boolean;
}

export function UserProfileModal({
  initialUser,
  activeProfileId,
  isFollowing,
  isRequested = false,
  isBlocked,
  onFollow,
  onCancelRequest,
  onUnfollow,
  onOpenFollowList,
  onStartChat,
  onClose,
  pauseEscape = false,
}: UserProfileModalProps) {
  const [userData, setUserData] = useState<PublicUser>(initialUser);
  const [followersCount, setFollowersCount] = useState<number>(
    Math.max(0, initialUser.followersCount ?? 0)
  );
  const [followingCount, setFollowingCount] = useState<number>(
    Math.max(0, initialUser.followingCount ?? 0)
  );
  const [startingChat, setStartingChat] = useState(false);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');
  const { showError } = useToast();

  const isSelf = userData.uid === activeProfileId;

  useEffect(() => {
    setUserData(initialUser);
    setFollowersCount(Math.max(0, initialUser.followersCount || 0));
    setFollowingCount(Math.max(0, initialUser.followingCount || 0));
  }, [initialUser.uid]);

  useEffect(() => {
    if (pauseEscape) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, pauseEscape]);

  // Live onSnapshot listeners keep target profile details and counts accurate immediately
  useEffect(() => {
    const targetId = initialUser.uid;
    const unsubPublicUser = onSnapshot(
      doc(db, 'publicUsers', targetId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as PublicUser;
        setUserData({
          ...data,
          uid: data.uid || targetId,
          ownerUid: data.ownerUid || targetId,
        });
      },
      () => {
        // Keep last known userData on transient listener error
      }
    );

    const unsubFollowers = onSnapshot(
      query(collection(db, 'profiles', targetId, 'followers'), limit(100)),
      (snap) => {
        if (snap.size >= 100) {
          void getFollowCounts(targetId).then((c) =>
            setFollowersCount(Math.max(0, c.followersCount || 0))
          );
        } else {
          setFollowersCount(Math.max(0, snap.size || 0));
        }
      },
      () => {
        setFollowersCount((prev) => Math.max(0, prev || 0));
      }
    );

    const unsubFollowing = onSnapshot(
      query(collection(db, 'profiles', targetId, 'following'), limit(100)),
      (snap) => {
        if (snap.size >= 100) {
          void getFollowCounts(targetId).then((c) =>
            setFollowingCount(Math.max(0, c.followingCount || 0))
          );
        } else {
          setFollowingCount(Math.max(0, snap.size || 0));
        }
      },
      () => {
        setFollowingCount((prev) => Math.max(0, prev || 0));
      }
    );

    return () => {
      unsubPublicUser();
      unsubFollowers();
      unsubFollowing();
    };
  }, [initialUser.uid]);

  const handleFollow = async (target: PublicUser) => {
    setErrorMessage('');
    try {
      await onFollow(target);
    } catch {
      setErrorMessage('Could not follow this profile right now.');
    }
  };

  const handleUnfollow = async (target: PublicUser) => {
    setErrorMessage('');
    try {
      await onUnfollow(target);
    } catch {
      setErrorMessage('Could not unfollow this profile right now.');
    }
  };

  const handleCancelRequest = async (target: PublicUser) => {
    if (!onCancelRequest) return;
    setErrorMessage('');
    try {
      await onCancelRequest(target);
    } catch {
      setErrorMessage('Could not cancel follow request right now.');
    }
  };

  const handleMessage = async () => {
    if (startingChat || isBlocked || isSelf) return;
    if (!isFollowing) {
      if (isRequested) {
        showError(`Request pending — wait for @${userData.username} to accept to chat.`);
      } else {
        showError(`Follow @${userData.username} first to start a chat.`);
      }
      return;
    }
    setStartingChat(true);
    setErrorMessage('');
    try {
      await onStartChat(userData);
      onClose();
    } catch {
      setErrorMessage('Unable to open a conversation with this profile.');
    } finally {
      setStartingChat(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Profile of @${userData.username}`}
      onClick={onClose}
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-[#161A23] border border-[#2A3142] shadow-2xl p-6 text-[#F4F6FA] relative flex flex-col items-center text-center space-y-5"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="absolute right-3.5 top-3.5 h-9 w-9 flex items-center justify-center rounded-full text-[#94A3B8] hover:text-white hover:bg-[#222836] transition-colors cursor-pointer"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="pt-2">
          <Avatar
            name={userData.displayName}
            photoURL={userData.photoURL}
            seed={userData.uid}
            size="2xl"
          />
        </div>

        <div className="space-y-1 max-w-xs">
          <h2 className="text-xl font-bold tracking-tight text-[#F4F6FA] break-words">
            {userData.displayName}
          </h2>
          <p className="text-sm font-medium text-[#818CF8]">@{userData.username}</p>
        </div>

        <div className="flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => onOpenFollowList(userData, 'followers')}
            className="flex flex-col items-center px-3 py-1 rounded-xl hover:bg-[#222836] transition-colors cursor-pointer"
          >
            <span className="text-lg font-bold tabular-nums text-[#F4F6FA]">
              {Math.max(0, followersCount || 0)}
            </span>
            <span className="text-xs text-[#94A3B8]">Followers</span>
          </button>

          <div className="h-7 w-px bg-[#2A3142]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onOpenFollowList(userData, 'following')}
            className="flex flex-col items-center px-3 py-1 rounded-xl hover:bg-[#222836] transition-colors cursor-pointer"
          >
            <span className="text-lg font-bold tabular-nums text-[#F4F6FA]">
              {Math.max(0, followingCount || 0)}
            </span>
            <span className="text-xs text-[#94A3B8]">Following</span>
          </button>
        </div>

        {userData.bio && (
          <p className="text-sm leading-relaxed text-[#CBD5E1] max-w-xs whitespace-pre-wrap break-words">
            {userData.bio}
          </p>
        )}

        {errorMessage && (
          <p
            role="alert"
            className="w-full rounded-xl bg-red-500/15 border border-red-500/35 px-3 py-2 text-xs text-red-300"
          >
            {errorMessage}
          </p>
        )}

        {!isSelf && (
          <div className="w-full space-y-2.5 pt-1">
            <div className="w-full flex items-center gap-2.5">
              <div className="flex-1 min-w-0">
                <FollowButton
                  target={userData}
                  activeProfileId={activeProfileId}
                  isFollowing={isFollowing}
                  isRequested={isRequested}
                  onFollow={handleFollow}
                  onCancelRequest={handleCancelRequest}
                  onUnfollow={handleUnfollow}
                  size="md"
                  fullWidth
                />
              </div>

              {!isBlocked && (
                <button
                  type="button"
                  disabled={startingChat}
                  aria-disabled={!isFollowing}
                  onClick={() => void handleMessage()}
                  className={`flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                    isFollowing
                      ? 'bg-[#222836] hover:bg-[#2A3142] border-[#2A3142] text-[#F4F6FA]'
                      : 'bg-[#1B202C] border-[#2A3142]/80 text-[#64748B] hover:border-[#3A4358]'
                  }`}
                >
                  {isFollowing ? (
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{startingChat ? 'Opening...' : 'Message'}</span>
                </button>
              )}
            </div>

            {!isBlocked && !isFollowing && (
              <p className="text-xs text-[#94A3B8]">
                {isRequested
                  ? 'Request pending — wait for acceptance to chat'
                  : 'Follow to send a message'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
