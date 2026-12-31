import { useEffect, useMemo, useRef, useState } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  User as UserIcon,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { AuthChoiceScreen } from './components/AuthChoiceScreen';
import { AuthScreen, type AuthMode } from './components/AuthScreen';
import { ChatList } from './components/ChatList';
import { ChatRoom } from './components/ChatRoom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FollowListModal, type FollowListKind } from './components/FollowListModal';
import { FollowRequestsView } from './components/FollowRequestsView';
import { ProfileView } from './components/ProfileView';
import { RelayLogo } from './components/RelayLogo';
import { DeleteChatSheet } from './components/SafetySheets';
import { SignupWizard } from './components/SignupWizard';
import { UserProfileModal } from './components/UserProfileModal';
import { UserSearch } from './components/UserSearch';
import { VerifyEmailScreen } from './components/VerifyEmailScreen';
import { WelcomeScreen } from './components/WelcomeScreen';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { useToast } from './hooks/useAutoDismissError';
import {
  acceptFollowRequest,
  cancelFollowRequest,
  declineFollowRequest,
  deleteChatForMe,
  ensurePrimaryAccountProfile,
  ensureUserProfile,
  getFollowCounts,
  getOrBackfillProfilePublicUser,
  getUserPrivateRecord,
  markIncomingChatMessagesDelivered,
  sendFollowRequest,
  startOrOpenChat,
  unfollowProfile,
} from './services/chatService';
import type {
  AccountProfile,
  BlockedUser,
  Chat,
  FollowRequest,
  PendingSignupData,
  PublicUser,
} from './types/chat';
import { getChatId, getMyUnreadCount, getPeerFromChat } from './utils/validation';

type Tab = 'chats' | 'search' | 'profile';
type LoggedOutView = 'welcome' | 'choice' | 'signup' | 'login';

const PENDING_SIGNUP_KEY = 'relay-pending-signup';

function readPendingSignup(): PendingSignupData | undefined {
  try {
    const raw = window.sessionStorage.getItem(PENDING_SIGNUP_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as PendingSignupData;
    if (parsed.displayName && parsed.username) return parsed;
  } catch {
    // Ignore storage errors
  }
  return undefined;
}

function savePendingSignup(data?: PendingSignupData) {
  try {
    if (data) {
      window.sessionStorage.setItem(PENDING_SIGNUP_KEY, JSON.stringify(data));
    } else {
      window.sessionStorage.removeItem(PENDING_SIGNUP_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface RelayWorkspaceProps {
  user: User;
  profile: PublicUser;
  accountProfiles: AccountProfile[];
  activeProfileId: string;
  isOnline: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onProfileUpdated: (next: PublicUser) => void;
  onProfileSwitched: (nextProfile: PublicUser, nextActiveProfileId: string) => void;
}

function RelayWorkspace({
  user,
  profile,
  accountProfiles,
  activeProfileId,
  isOnline,
  theme,
  onToggleTheme,
  onProfileUpdated,
  onProfileSwitched,
}: RelayWorkspaceProps) {
  const ownerUid = user.uid;
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>('chats');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatPendingDelete, setChatPendingDelete] = useState<Chat | null>(null);
  const [followingIds, setFollowingIds] = useState<Set<string>>(() => new Set());
  const [requestedIds, setRequestedIds] = useState<Set<string>>(() => new Set());
  const [incomingRequests, setIncomingRequests] = useState<FollowRequest[]>([]);
  const [incomingRequestsLoading, setIncomingRequestsLoading] = useState(true);
  const [followersCount, setFollowersCount] = useState<number>(
    Math.max(0, profile.followersCount ?? 0)
  );
  const [followingCount, setFollowingCount] = useState<number>(
    Math.max(0, profile.followingCount ?? 0)
  );
  const [viewingProfileUser, setViewingProfileUser] = useState<PublicUser | null>(null);
  const [followListState, setFollowListState] = useState<{
    targetProfileId: string;
    targetUsername: string;
    kind: FollowListKind;
  } | null>(null);
  const { showError, showInfo } = useToast();
  const deliveredSyncRef = useRef<Set<string>>(new Set());

  // Subscribe strictly to chats belonging to activeProfileId
  useEffect(() => {
    setChats([]);
    setActiveChatId(null);
    setChatPendingDelete(null);
    setChatsLoading(true);
    deliveredSyncRef.current.clear();

    const isPrimaryProfile = activeProfileId === ownerUid;
    const chatsQuery = isPrimaryProfile
      ? query(
          collection(db, 'chats'),
          where('participants', 'array-contains', activeProfileId),
          limit(50)
        )
      : query(
          collection(db, 'chats'),
          where('participantOwners', 'array-contains', ownerUid),
          limit(50)
        );

    const unsubscribe = onSnapshot(
      chatsQuery,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as Chat)
          .filter((c) => c.participants.includes(activeProfileId))
          .sort((a, b) => {
            const ta = a.lastMessageAt ? a.lastMessageAt.toMillis() : 0;
            const tb = b.lastMessageAt ? b.lastMessageAt.toMillis() : 0;
            return tb - ta;
          });
        setChats(list);
        setChatsLoading(false);
      },
      (error) => {
        setChatsLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'chats');
      }
    );

    return unsubscribe;
  }, [ownerUid, activeProfileId]);

  // Mark incoming messages as delivered whenever the recipient is online and listening
  useEffect(() => {
    if (!isOnline) return;
    const isVisible =
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';

    for (const chat of chats) {
      if (!chat.lastMessageSenderId || chat.lastMessageSenderId === activeProfileId) continue;
      const myUnread = getMyUnreadCount(chat, activeProfileId);
      if (myUnread <= 0) continue;
      if (chat.chatId === activeChatId && activeTab === 'chats' && isVisible) continue;

      const tsMs = chat.lastMessageAt ? chat.lastMessageAt.toMillis() : 0;
      const syncKey = `${activeProfileId}:${chat.chatId}:${tsMs}:${myUnread}`;
      if (deliveredSyncRef.current.has(syncKey)) continue;
      deliveredSyncRef.current.add(syncKey);

      void markIncomingChatMessagesDelivered(chat.chatId, activeProfileId);
    }
  }, [ownerUid, activeProfileId, isOnline, chats, activeChatId, activeTab]);

  // Subscribe to account-level blocked list
  useEffect(() => {
    const path = `users/${ownerUid}/blocks`;
    const blocksQuery = query(
      collection(db, path),
      where('blockerId', '==', ownerUid),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      blocksQuery,
      (snapshot) => {
        setBlockedUsers(snapshot.docs.map((d) => d.data() as BlockedUser));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [ownerUid, activeProfileId]);

  // Subscribe strictly to activeProfileId's own following, followers & follow requests (isolated per profile)
  useEffect(() => {
    setFollowingIds(new Set());
    setRequestedIds(new Set());
    setIncomingRequests([]);
    setIncomingRequestsLoading(true);
    setFollowersCount(0);
    setFollowingCount(0);
    setRequestsOpen(false);
    setViewingProfileUser(null);
    setFollowListState(null);

    const followingPath = `profiles/${activeProfileId}/following`;
    const followersPath = `profiles/${activeProfileId}/followers`;
    const incomingReqPath = `profiles/${activeProfileId}/followRequests`;
    const sentReqPath = `profiles/${activeProfileId}/sentFollowRequests`;

    const unsubFollowing = onSnapshot(
      query(collection(db, followingPath), limit(100)),
      (snapshot) => {
        const nextIds = new Set<string>(snapshot.docs.map((d) => d.id));
        setFollowingIds(nextIds);
        if (snapshot.size >= 100) {
          void getFollowCounts(activeProfileId).then((c) =>
            setFollowingCount(Math.max(0, c.followingCount || 0))
          );
        } else {
          setFollowingCount(Math.max(0, snapshot.size || 0));
        }
      },
      () => {
        setFollowingIds(new Set());
        setFollowingCount(0);
      }
    );

    const unsubFollowers = onSnapshot(
      query(collection(db, followersPath), limit(100)),
      (snapshot) => {
        if (snapshot.size >= 100) {
          void getFollowCounts(activeProfileId).then((c) =>
            setFollowersCount(Math.max(0, c.followersCount || 0))
          );
        } else {
          setFollowersCount(Math.max(0, snapshot.size || 0));
        }
      },
      () => {
        setFollowersCount(0);
      }
    );

    const unsubIncomingReq = onSnapshot(
      query(collection(db, incomingReqPath), limit(100)),
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as FollowRequest)
          .filter((r) => Boolean(r.fromProfileId))
          .sort((a, b) => {
            const ta = a.createdAt ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
        setIncomingRequests(list);
        setIncomingRequestsLoading(false);
      },
      () => {
        setIncomingRequests([]);
        setIncomingRequestsLoading(false);
      }
    );

    const unsubSentReq = onSnapshot(
      query(collection(db, sentReqPath), limit(100)),
      (snapshot) => {
        setRequestedIds(new Set<string>(snapshot.docs.map((d) => d.id)));
      },
      () => {
        setRequestedIds(new Set());
      }
    );

    return () => {
      unsubFollowing();
      unsubFollowers();
      unsubIncomingReq();
      unsubSentReq();
    };
  }, [activeProfileId]);

  const blockedUserIds = useMemo(
    () => new Set(blockedUsers.map((b) => b.blockedUserId)),
    [blockedUsers]
  );

  const ownProfileIds = useMemo(() => {
    const ids = new Set<string>(accountProfiles.map((p) => p.profileId));
    ids.add(ownerUid);
    ids.add(activeProfileId);
    return ids;
  }, [accountProfiles, ownerUid, activeProfileId]);

  const visibleChats = useMemo(() => {
    return chats.filter((chat) => {
      const deletedForActive = chat.deletedBy?.includes(activeProfileId) ?? false;
      if (!deletedForActive) return true;
      const clearedAt = chat.clearedAt?.[activeProfileId];
      if (!clearedAt || !chat.lastMessageAt) return false;
      return chat.lastMessageAt.toMillis() > clearedAt.toMillis();
    });
  }, [chats, activeProfileId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.chatId === activeChatId) ?? null,
    [chats, activeChatId]
  );

  const totalUnread = useMemo(
    () => visibleChats.reduce((sum, c) => sum + getMyUnreadCount(c, activeProfileId), 0),
    [visibleChats, activeProfileId]
  );

  const handleStartChat = async (peer: PublicUser) => {
    const activePublicUser: PublicUser = {
      ...profile,
      uid: activeProfileId,
      ownerUid,
    };
    const predictableId = getChatId(activeProfileId, peer.uid);
    const existing = chats.find((c) => c.chatId === predictableId);
    if (existing) {
      setActiveChatId(existing.chatId);
      setActiveTab('chats');
      return;
    }
    if (!followingIds.has(peer.uid)) {
      if (requestedIds.has(peer.uid)) {
        showError(`Request pending — wait for @${peer.username} to accept to chat.`);
      } else {
        showError(`Follow @${peer.username} first to start a chat.`);
      }
      return;
    }
    const chatId = await startOrOpenChat(activePublicUser, peer, ownerUid);
    setActiveChatId(chatId);
    setActiveTab('chats');
  };

  const handleFollow = async (target: PublicUser) => {
    if (
      target.uid === activeProfileId ||
      followingIds.has(target.uid) ||
      requestedIds.has(target.uid)
    ) {
      return;
    }

    setRequestedIds((prev) => {
      const next = new Set(prev);
      next.add(target.uid);
      return next;
    });

    try {
      const sent = await sendFollowRequest({
        senderProfile: {
          ...profile,
          uid: activeProfileId,
          ownerUid,
        },
        activeProfileId,
        myOwnerUid: ownerUid,
        targetProfileId: target.uid,
        targetOwnerUid: target.ownerUid || target.uid,
      });
      if (sent) {
        showInfo(`Follow request sent to @${target.username}.`);
      } else {
        setRequestedIds((prev) => {
          const next = new Set(prev);
          next.delete(target.uid);
          return next;
        });
      }
    } catch {
      setRequestedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.uid);
        return next;
      });
      showError('Could not send follow request. Please try again.');
      throw new Error('FOLLOW_REQUEST_FAILED');
    }
  };

  const handleCancelRequest = async (target: PublicUser) => {
    if (target.uid === activeProfileId || !requestedIds.has(target.uid)) return;

    setRequestedIds((prev) => {
      const next = new Set(prev);
      next.delete(target.uid);
      return next;
    });

    try {
      const canceled = await cancelFollowRequest({
        activeProfileId,
        targetProfileId: target.uid,
      });
      if (canceled) {
        showInfo(`Canceled request to @${target.username}.`);
      }
    } catch {
      setRequestedIds((prev) => {
        const next = new Set(prev);
        next.add(target.uid);
        return next;
      });
      showError('Could not cancel follow request. Please try again.');
      throw new Error('CANCEL_REQUEST_FAILED');
    }
  };

  const handleAcceptRequest = async (req: FollowRequest) => {
    setIncomingRequests((prev) =>
      prev.filter((item) => item.fromProfileId !== req.fromProfileId)
    );
    setFollowersCount((prev) => Math.max(0, (prev || 0) + 1));

    try {
      const accepted = await acceptFollowRequest({
        activeProfileId,
        myOwnerUid: ownerUid,
        senderProfileId: req.fromProfileId,
        senderOwnerUid: req.fromOwnerUid || req.fromProfileId,
      });
      if (accepted) {
        showInfo(`Accepted @${req.username}'s follow request.`);
      } else {
        setFollowersCount((prev) => Math.max(0, (prev || 0) - 1));
      }
    } catch {
      setIncomingRequests((prev) => [req, ...prev]);
      setFollowersCount((prev) => Math.max(0, (prev || 0) - 1));
      showError('Could not accept follow request. Please try again.');
    }
  };

  const handleDeclineRequest = async (req: FollowRequest) => {
    setIncomingRequests((prev) =>
      prev.filter((item) => item.fromProfileId !== req.fromProfileId)
    );

    try {
      const declined = await declineFollowRequest({
        activeProfileId,
        senderProfileId: req.fromProfileId,
      });
      if (declined) {
        showInfo(`Declined @${req.username}'s follow request.`);
      }
    } catch {
      setIncomingRequests((prev) => [req, ...prev]);
      showError('Could not decline follow request. Please try again.');
    }
  };

  const handleUnfollow = async (target: PublicUser) => {
    if (target.uid === activeProfileId || !followingIds.has(target.uid)) return;

    setFollowingIds((prev) => {
      const next = new Set(prev);
      next.delete(target.uid);
      return next;
    });
    setFollowingCount((prev) => Math.max(0, (prev || 0) - 1));

    try {
      const changed = await unfollowProfile({
        activeProfileId,
        myOwnerUid: ownerUid,
        targetProfileId: target.uid,
        targetOwnerUid: target.ownerUid || target.uid,
      });
      if (changed) {
        showInfo(`Unfollowed @${target.username}.`);
      } else {
        setFollowingCount((prev) => Math.max(0, (prev || 0) + 1));
      }
    } catch {
      setFollowingIds((prev) => {
        const next = new Set(prev);
        next.add(target.uid);
        return next;
      });
      setFollowingCount((prev) => Math.max(0, (prev || 0) + 1));
      showError('Could not unfollow this profile. Please try again.');
      throw new Error('UNFOLLOW_FAILED');
    }
  };

  const handleOpenFollowList = (target: PublicUser, kind: FollowListKind) => {
    setFollowListState({
      targetProfileId: target.uid,
      targetUsername: target.username,
      kind,
    });
  };

  const handleOpenPeerProfile = (
    peerUid: string,
    fallback: { displayName: string; username: string; photoURL: string; ownerUid?: string }
  ) => {
    setViewingProfileUser({
      uid: peerUid,
      ownerUid: fallback.ownerUid || peerUid,
      displayName: fallback.displayName,
      displayNameLower: fallback.displayName.toLowerCase(),
      username: fallback.username,
      bio: '',
      photoURL: fallback.photoURL,
      searchable: true,
      onboardingCompleted: true,
      createdAt: null,
      updatedAt: null,
    });
  };

  const activePeerId = activeChat
    ? activeChat.participantA === activeProfileId
      ? activeChat.participantB
      : activeChat.participantA
    : null;

  const activePeerBlocked = activePeerId ? blockedUserIds.has(activePeerId) : false;
  const activePeerFollowed = activePeerId ? followingIds.has(activePeerId) : false;
  const activePeerRequested = activePeerId ? requestedIds.has(activePeerId) : false;

  const getActivePeerPublicUser = (): PublicUser | null => {
    if (!activeChat || !activePeerId) return null;
    const peerInfo = getPeerFromChat(activeChat, activeProfileId);
    const peerOwnerUid =
      activeChat.participantA === activePeerId
        ? activeChat.participantAOwner || activePeerId
        : activeChat.participantBOwner || activePeerId;
    return {
      uid: activePeerId,
      ownerUid: peerOwnerUid,
      displayName: peerInfo.displayName,
      displayNameLower: peerInfo.displayName.toLowerCase(),
      username: peerInfo.username,
      bio: '',
      photoURL: peerInfo.photoURL,
      searchable: true,
      onboardingCompleted: true,
      createdAt: null,
      updatedAt: null,
    };
  };

  const handleFollowActivePeer = async () => {
    const peer = getActivePeerPublicUser();
    if (!peer) return;
    await handleFollow(peer);
  };

  const handleCancelRequestActivePeer = async () => {
    const peer = getActivePeerPublicUser();
    if (!peer) return;
    await handleCancelRequest(peer);
  };

  const isMobileChatOpen = Boolean(activeChat) && activeTab !== 'profile';

  return (
    <div className="h-dvh w-full flex bg-[var(--bg-canvas)] overflow-hidden">
      <aside
        className={`${
          isMobileChatOpen ? 'hidden lg:flex' : 'flex'
        } flex-col w-full lg:w-[360px] xl:w-[400px] lg:border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 h-full`}
      >
        {activeTab === 'chats' && requestsOpen ? (
          <FollowRequestsView
            requests={incomingRequests}
            loading={incomingRequestsLoading}
            onAccept={handleAcceptRequest}
            onDecline={handleDeclineRequest}
            onOpenProfile={(req) =>
              handleOpenPeerProfile(req.fromProfileId, {
                displayName: req.fullName,
                username: req.username,
                photoURL: req.photoUrl,
                ownerUid: req.fromOwnerUid,
              })
            }
            onBack={() => setRequestsOpen(false)}
          />
        ) : (
          <>
            <header className="shrink-0 h-14 px-4 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pt-safe">
              <div className="flex items-center min-w-0">
                <RelayLogo className="h-7 w-7 shrink-0" />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!isOnline && (
                  <span
                    aria-label="Offline"
                    title="Offline — using cached messages"
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 shrink-0"
                  >
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Offline</span>
                  </span>
                )}

                {activeTab === 'chats' && (
                  <button
                    type="button"
                    onClick={() => setRequestsOpen(true)}
                    aria-label={
                      incomingRequests.length > 0
                        ? `Follow requests (${incomingRequests.length} pending)`
                        : 'Follow requests'
                    }
                    title="Follow requests"
                    className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-5 w-5" aria-hidden="true" />
                    {incomingRequests.length > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#6366F1] text-white text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
                        {incomingRequests.length > 9 ? '9+' : incomingRequests.length}
                      </span>
                    )}
                  </button>
                )}

                {activeTab === 'profile' && (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Settings"
                    title="Settings"
                    className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                      settingsOpen
                        ? 'bg-[#6366F1]/15 text-[#6366F1] dark:text-[#818CF8]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)]'
                    }`}
                  >
                    <Settings className="h-5 w-5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </header>

            <div className="hidden lg:grid grid-cols-3 gap-1 p-2 border-b border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setRequestsOpen(false);
                  setActiveTab('chats');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'chats'
                    ? 'bg-[#6366F1] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)]'
                }`}
              >
                Chats{totalUnread > 0 ? ` (${totalUnread})` : ''}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setRequestsOpen(false);
                  setActiveTab('search');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'search'
                    ? 'bg-[#6366F1] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)]'
                }`}
              >
                Search
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  setRequestsOpen(false);
                  setActiveTab('profile');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-[#6366F1] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)]'
                }`}
              >
                Profile
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pb-16 lg:pb-0">
              {activeTab === 'chats' && (
                <ChatList
                  chats={visibleChats}
                  myUid={activeProfileId}
                  activeChatId={activeChatId}
                  blockedUserIds={blockedUserIds}
                  loading={chatsLoading}
                  onSelectChat={(id) => setActiveChatId(id)}
                  onOpenSearch={() => setActiveTab('search')}
                  onDeleteChat={(chatToDelete) => setChatPendingDelete(chatToDelete)}
                />
              )}

              {activeTab === 'search' && (
                <UserSearch
                  currentUser={profile}
                  ownProfileIds={ownProfileIds}
                  blockedUserIds={blockedUserIds}
                  followingIds={followingIds}
                  requestedIds={requestedIds}
                  onFollow={handleFollow}
                  onCancelRequest={handleCancelRequest}
                  onUnfollow={handleUnfollow}
                  onOpenProfile={(peer) => setViewingProfileUser(peer)}
                  onStartChat={handleStartChat}
                  isOnline={isOnline}
                />
              )}

              {activeTab === 'profile' && (
                <div className="lg:hidden h-full">
                  <ProfileView
                    user={user}
                    profile={profile}
                    accountProfiles={accountProfiles}
                    activeProfileId={activeProfileId}
                    followersCount={followersCount}
                    followingCount={followingCount}
                    chats={chats}
                    blockedUsers={blockedUsers}
                    theme={theme}
                    settingsOpen={settingsOpen}
                    onCloseSettings={() => setSettingsOpen(false)}
                    onToggleTheme={onToggleTheme}
                    onOpenFollowList={handleOpenFollowList}
                    onProfileUpdated={onProfileUpdated}
                    onProfileSwitched={onProfileSwitched}
                  />
                </div>
              )}

              {activeTab === 'profile' && (
                <div className="hidden lg:block p-6 text-sm text-[var(--text-secondary)] leading-relaxed">
                  View your profile on the right, or click the gear icon above to edit your details, appearance, blocked users, or account.
                </div>
              )}
            </div>
          </>
        )}

        <nav
          aria-label="Primary navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-3 h-16 pb-safe bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)]"
        >
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setRequestsOpen(false);
              setActiveTab('chats');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              activeTab === 'chats'
                ? 'text-[#6366F1] dark:text-[#818CF8]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <div className="relative">
              <MessageSquare className="h-[22px] w-[22px]" aria-hidden="true" />
              {totalUnread > 0 && (
                <span className="absolute -top-1 -right-2.5 text-[10px] font-bold tabular-nums text-[#6366F1] dark:text-[#818CF8]">
                  {totalUnread > 9 ? '9+' : totalUnread}
                </span>
              )}
            </div>
            <span>Chats</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setRequestsOpen(false);
              setActiveTab('search');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              activeTab === 'search'
                ? 'text-[#6366F1] dark:text-[#818CF8]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Search className="h-[22px] w-[22px]" aria-hidden="true" />
            <span>Search</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false);
              setRequestsOpen(false);
              setActiveTab('profile');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              activeTab === 'profile'
                ? 'text-[#6366F1] dark:text-[#818CF8]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <UserIcon className="h-[22px] w-[22px]" aria-hidden="true" />
            <span>Profile</span>
          </button>
        </nav>
      </aside>

      <main
        className={`${
          isMobileChatOpen ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 h-full bg-[var(--bg-canvas)]`}
      >
        {activeTab === 'profile' ? (
          <ProfileView
            user={user}
            profile={profile}
            accountProfiles={accountProfiles}
            activeProfileId={activeProfileId}
            followersCount={followersCount}
            followingCount={followingCount}
            chats={chats}
            blockedUsers={blockedUsers}
            theme={theme}
            settingsOpen={settingsOpen}
            onCloseSettings={() => setSettingsOpen(false)}
            onToggleTheme={onToggleTheme}
            onOpenFollowList={handleOpenFollowList}
            onProfileUpdated={onProfileUpdated}
            onProfileSwitched={onProfileSwitched}
          />
        ) : activeChat ? (
          <ChatRoom
            key={`${activeProfileId}-${activeChat.chatId}`}
            chat={activeChat}
            myUid={activeProfileId}
            activeProfileId={activeProfileId}
            ownerUid={ownerUid}
            isBlocked={activePeerBlocked}
            isFollowingPeer={activePeerFollowed}
            isPeerRequested={activePeerRequested}
            onFollowPeer={handleFollowActivePeer}
            onCancelRequestPeer={handleCancelRequestActivePeer}
            isOnline={isOnline}
            onOpenPeerProfile={handleOpenPeerProfile}
            onBack={() => setActiveChatId(null)}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center px-8 text-center space-y-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <RelayLogo className="h-9 w-9" />
            </div>
            <div className="space-y-1.5 max-w-sm">
              <h1 className="text-xl font-semibold text-[var(--text-primary)]">
                Select a conversation
              </h1>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                Choose a chat from the sidebar or search for someone by name or @username to start messaging in real time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className="btn-primary-glow inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Find people</span>
            </button>
          </div>
        )}
      </main>

      {chatPendingDelete && (
        <DeleteChatSheet
          peer={getPeerFromChat(chatPendingDelete, activeProfileId)}
          onConfirmDelete={async () => {
            await deleteChatForMe(chatPendingDelete.chatId, activeProfileId);
            if (activeChatId === chatPendingDelete.chatId) {
              setActiveChatId(null);
            }
          }}
          onClose={() => setChatPendingDelete(null)}
        />
      )}

      {viewingProfileUser && (
        <UserProfileModal
          initialUser={viewingProfileUser}
          activeProfileId={activeProfileId}
          isFollowing={followingIds.has(viewingProfileUser.uid)}
          isRequested={requestedIds.has(viewingProfileUser.uid)}
          isBlocked={blockedUserIds.has(viewingProfileUser.uid)}
          onFollow={handleFollow}
          onCancelRequest={handleCancelRequest}
          onUnfollow={handleUnfollow}
          onOpenFollowList={handleOpenFollowList}
          onStartChat={handleStartChat}
          onClose={() => setViewingProfileUser(null)}
          pauseEscape={Boolean(followListState)}
        />
      )}

      {followListState && (
        <FollowListModal
          targetProfileId={followListState.targetProfileId}
          targetUsername={followListState.targetUsername}
          kind={followListState.kind}
          activeProfileId={activeProfileId}
          followingIds={followingIds}
          requestedIds={requestedIds}
          blockedUserIds={blockedUserIds}
          onFollow={handleFollow}
          onCancelRequest={handleCancelRequest}
          onUnfollow={handleUnfollow}
          onOpenProfile={(nextUser) => {
            setFollowListState(null);
            if (nextUser.uid !== activeProfileId) {
              setViewingProfileUser(nextUser);
            } else {
              setViewingProfileUser(null);
              setSettingsOpen(false);
              setActiveTab('profile');
            }
          }}
          onStartChat={handleStartChat}
          onClose={() => setFollowListState(null)}
        />
      )}
    </div>
  );
}

function RelayApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [inSignupWizard, setInSignupWizard] = useState(false);
  const [loggedOutView, setLoggedOutView] = useState<LoggedOutView>('welcome');
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [accountProfiles, setAccountProfiles] = useState<AccountProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const { showError } = useToast();
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  // Default to sleek dark mode; respect explicit saved preference in localStorage
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('relay-theme') === 'light' ? 'light' : 'dark';
    }
    return 'dark';
  });

  const pendingSignupRef = useRef<PendingSignupData | undefined>(readPendingSignup());
  const inFlightProfileUidRef = useRef<string | null>(null);
  const loggedOutViewRef = useRef<LoggedOutView>(loggedOutView);
  loggedOutViewRef.current = loggedOutView;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0D0F14' : '#FFFFFF');
    }
    try {
      window.localStorage.setItem('relay-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, (nextUser) => {
      setUser(nextUser);
      setIsVerified(Boolean(nextUser?.emailVerified));
      setAuthReady(true);
      if (!nextUser) {
        inFlightProfileUidRef.current = null;
        setProfile(null);
        setAccountProfiles([]);
        setActiveProfileId(null);
        setProfileError(null);
        if (loggedOutViewRef.current !== 'signup') {
          setInSignupWizard(false);
          setLoggedOutView('welcome');
        }
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;

  const loadProfile = async (currentUser: User) => {
    if (inFlightProfileUidRef.current === currentUser.uid) return;
    inFlightProfileUidRef.current = currentUser.uid;
    setProfileLoading(true);
    setProfileError(null);
    try {
      const pending = pendingSignupRef.current ?? readPendingSignup();
      if (!pending) {
        const priv = await getUserPrivateRecord(currentUser.uid);
        if (priv?.activeProfileId && priv.activeProfileId !== currentUser.uid) {
          const secondary = await getOrBackfillProfilePublicUser(
            currentUser.uid,
            priv.activeProfileId
          );
          if (secondary) {
            setActiveProfileId(priv.activeProfileId);
            setProfile(secondary);
            return;
          }
        }
      }

      const primary = await ensureUserProfile(currentUser, pending);
      pendingSignupRef.current = undefined;
      savePendingSignup(undefined);

      if (primary.onboardingCompleted) {
        const resolvedActiveId = await ensurePrimaryAccountProfile(currentUser.uid, primary);
        if (resolvedActiveId && resolvedActiveId !== currentUser.uid) {
          const secondary = await getOrBackfillProfilePublicUser(
            currentUser.uid,
            resolvedActiveId
          );
          if (secondary) {
            setActiveProfileId(resolvedActiveId);
            setProfile(secondary);
            return;
          }
        }
      }

      setActiveProfileId(currentUser.uid);
      setProfile(primary);
    } catch (error) {
      console.error('Failed to load user profile:', error);
      const msg =
        'Could not finish setting up your profile. Please check your connection and try again.';
      setProfileError(msg);
      showError(msg);
    } finally {
      inFlightProfileUidRef.current = null;
      setProfileLoading(false);
    }
  };

  useEffect(() => {
    if (!authReady || !user || !isVerified) return;
    if (profile && (profile.uid === user.uid || profile.ownerUid === user.uid)) return;
    void loadProfile(user);
  }, [authReady, uid, isVerified]);

  const onboardingDone = Boolean(profile?.onboardingCompleted);

  // Subscribe to the account's switchable profiles (up to 3)
  useEffect(() => {
    if (!authReady || !uid || !isVerified || !onboardingDone) return;

    const path = `users/${uid}/profiles`;
    const profilesQuery = query(
      collection(db, path),
      where('ownerUid', '==', uid),
      limit(3)
    );

    const unsubscribe = onSnapshot(
      profilesQuery,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as AccountProfile)
          .sort((a, b) => {
            if (a.profileId === uid && b.profileId !== uid) return -1;
            if (b.profileId === uid && a.profileId !== uid) return 1;
            const ta = a.createdAt ? a.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            const tb = b.createdAt ? b.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
            return ta - tb;
          });
        setAccountProfiles(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, uid, isVerified, onboardingDone]);

  const handleProfileSwitched = (nextProfile: PublicUser, nextActiveProfileId: string) => {
    setProfile({
      ...nextProfile,
      uid: nextActiveProfileId,
      ownerUid: nextProfile.ownerUid || uid || nextActiveProfileId,
    });
    setActiveProfileId(nextActiveProfileId);
  };

  if (!authReady) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
          <RelayLogo className="h-6 w-6 animate-pulse" />
          <span className="text-sm font-medium">Loading Relay...</span>
        </div>
      </div>
    );
  }

  // Unified branch keeps the exact same SignupWizard instance mounted while Step 1 creates the Firebase Auth account
  if (inSignupWizard && (!user || !isVerified)) {
    return (
      <SignupWizard
        key="email-signup-wizard"
        initialStep={1}
        isOnline={isOnline}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackToChoice={() => {
          setInSignupWizard(false);
          setLoggedOutView('choice');
          if (auth.currentUser) {
            void signOut(auth);
          }
        }}
        onGoToLogin={() => {
          setInSignupWizard(false);
          setLoggedOutView('login');
          if (auth.currentUser) {
            void signOut(auth);
          }
        }}
        onEmailSignupFinished={(pending) => {
          pendingSignupRef.current = pending;
          savePendingSignup(pending);
          setInSignupWizard(false);
          setLoggedOutView('welcome');
        }}
        onOnboardingComplete={(updated) => {
          setInSignupWizard(false);
          setLoggedOutView('welcome');
          setActiveProfileId(updated.uid);
          setProfile(updated);
        }}
      />
    );
  }

  if (!user) {
    if (loggedOutView === 'welcome') {
      return (
        <WelcomeScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onGetStarted={() => setLoggedOutView('choice')}
        />
      );
    }

    if (loggedOutView === 'choice') {
      return (
        <AuthChoiceScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onBack={() => setLoggedOutView('welcome')}
          onCreateAccount={() => {
            setInSignupWizard(true);
            setLoggedOutView('signup');
          }}
          onLogIn={() => {
            setInSignupWizard(false);
            setLoggedOutView('login');
          }}
        />
      );
    }

    return (
      <AuthScreen
        initialMode={loggedOutView as AuthMode}
        isOnline={isOnline}
        onBackToWelcome={() => setLoggedOutView('choice')}
        onSwitchToSignup={() => {
          setInSignupWizard(true);
          setLoggedOutView('signup');
        }}
        onAuthSuccess={(pending) => {
          if (pending) {
            pendingSignupRef.current = pending;
            savePendingSignup(pending);
          }
        }}
      />
    );
  }

  if (!isVerified) {
    return (
      <VerifyEmailScreen
        user={user}
        onVerified={async () => {
          if (auth.currentUser) {
            setUser(auth.currentUser);
            setIsVerified(Boolean(auth.currentUser.emailVerified));
          }
        }}
      />
    );
  }

  if (profileError && !profileLoading && !profile) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-500">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Unable to load profile
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {profileError}
            </p>
          </div>
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void loadProfile(user)}
              className="btn-primary-glow w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Try again</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full min-h-[44px] rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
            >
              Log Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (profileLoading || !profile) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[var(--bg-canvas)]">
        <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
          <RelayLogo className="h-6 w-6 animate-pulse" />
          <span className="text-sm font-medium">Preparing your account...</span>
        </div>
      </div>
    );
  }

  if (!profile.onboardingCompleted) {
    return (
      <SignupWizard
        initialStep={3}
        existingProfile={profile}
        isOnline={isOnline}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackToChoice={() => {
          setInSignupWizard(false);
          setLoggedOutView('choice');
          void signOut(auth);
        }}
        onGoToLogin={() => {
          setInSignupWizard(false);
          setLoggedOutView('login');
          void signOut(auth);
        }}
        onEmailSignupFinished={(pending) => {
          pendingSignupRef.current = pending;
          savePendingSignup(pending);
          setInSignupWizard(false);
        }}
        onOnboardingComplete={(updated) => {
          setInSignupWizard(false);
          setActiveProfileId(updated.uid);
          setProfile(updated);
        }}
      />
    );
  }

  const effectiveActiveProfileId = activeProfileId ?? profile.uid;

  return (
    <RelayWorkspace
      key={effectiveActiveProfileId}
      user={user}
      profile={profile}
      accountProfiles={accountProfiles}
      activeProfileId={effectiveActiveProfileId}
      isOnline={isOnline}
      theme={theme}
      onToggleTheme={toggleTheme}
      onProfileUpdated={(next) => setProfile(next)}
      onProfileSwitched={handleProfileSwitched}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RelayApp />
    </ErrorBoundary>
  );
}
