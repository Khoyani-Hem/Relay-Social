import type { User } from 'firebase/auth';
import type { AccountProfile, BlockedUser, Chat, PublicUser } from '../types/chat';
import { Avatar } from './Avatar';
import type { FollowListKind } from './FollowListModal';
import { SettingsView } from './SettingsView';

interface ProfileViewProps {
  user: User;
  profile: PublicUser;
  accountProfiles: AccountProfile[];
  activeProfileId: string;
  followersCount: number;
  followingCount: number;
  chats: Chat[];
  blockedUsers: BlockedUser[];
  theme: 'light' | 'dark';
  settingsOpen: boolean;
  onCloseSettings: () => void;
  onToggleTheme: () => void;
  onOpenFollowList: (target: PublicUser, kind: FollowListKind) => void;
  onProfileUpdated: (next: PublicUser) => void;
  onProfileSwitched: (nextProfile: PublicUser, nextActiveProfileId: string) => void;
}

export function ProfileView({
  user,
  profile,
  accountProfiles,
  activeProfileId,
  followersCount,
  followingCount,
  chats,
  blockedUsers,
  theme,
  settingsOpen,
  onCloseSettings,
  onToggleTheme,
  onOpenFollowList,
  onProfileUpdated,
  onProfileSwitched,
}: ProfileViewProps) {
  if (settingsOpen) {
    return (
      <SettingsView
        user={user}
        profile={profile}
        accountProfiles={accountProfiles}
        activeProfileId={activeProfileId}
        chats={chats}
        blockedUsers={blockedUsers}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onProfileUpdated={onProfileUpdated}
        onProfileSwitched={onProfileSwitched}
        onBack={onCloseSettings}
      />
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto w-full max-w-xl px-4 py-6 sm:px-6 pb-24 lg:pb-10">
        <section className="rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-7 sm:p-9 flex flex-col items-center text-center space-y-5">
          <Avatar
            name={profile.displayName}
            photoURL={profile.photoURL}
            seed={profile.uid}
            size="2xl"
          />

          <div className="space-y-1.5 max-w-md">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] break-words">
              {profile.displayName}
            </h1>
            <p className="text-sm font-medium text-[#6366F1] dark:text-[#818CF8]">
              @{profile.username}
            </p>
          </div>

          <div className="flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => onOpenFollowList(profile, 'followers')}
              className="flex flex-col items-center px-3.5 py-1.5 rounded-xl hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
            >
              <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                {Math.max(0, followersCount || 0)}
              </span>
              <span className="text-xs text-[var(--text-secondary)]">Followers</span>
            </button>

            <div className="h-7 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onOpenFollowList(profile, 'following')}
              className="flex flex-col items-center px-3.5 py-1.5 rounded-xl hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
            >
              <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">
                {Math.max(0, followingCount || 0)}
              </span>
              <span className="text-xs text-[var(--text-secondary)]">Following</span>
            </button>
          </div>

          <p className="text-sm leading-relaxed text-[var(--text-secondary)] max-w-sm whitespace-pre-wrap break-words">
            {profile.bio ? profile.bio : 'No bio yet.'}
          </p>
        </section>
      </div>
    </div>
  );
}
