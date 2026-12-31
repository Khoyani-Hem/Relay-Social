import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { deleteUser, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Moon,
  MoreVertical,
  Palette,
  Pencil,
  Plus,
  Shield,
  ShieldBan,
  Smartphone,
  Sun,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { auth } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import { IOS_INSTALL_TIP, MANUAL_INSTALL_TIP, usePwaInstall } from '../hooks/usePwaInstall';
import {
  checkUsernameAvailability,
  createSecondaryProfile,
  deleteAccountData,
  deleteAccountProfile,
  MAX_PROFILES_PER_ACCOUNT,
  switchActiveProfile,
  unblockUser,
  updateUserProfile,
} from '../services/chatService';
import type { AccountProfile, BlockedUser, Chat, PublicUser } from '../types/chat';
import { hashProfilePin, validateProfilePin } from '../utils/profilePin';
import {
  compressAvatarFile,
  isValidAvatarPhoto,
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_USERNAME_LENGTH,
  sanitizeUsername,
  validateDisplayName,
  validateUsername,
} from '../utils/validation';
import { Avatar } from './Avatar';
import { DeleteProfileModal } from './DeleteProfileModal';
import { ManageProfilePinModal } from './ManageProfilePinModal';
import { DeleteAccountSheet } from './SafetySheets';
import { SwitchProfileModal } from './SwitchProfileModal';

type SettingsSection = 'menu' | 'profile' | 'personalization' | 'install' | 'account';

interface SettingsViewProps {
  user: User;
  profile: PublicUser;
  accountProfiles: AccountProfile[];
  activeProfileId: string;
  chats: Chat[];
  blockedUsers: BlockedUser[];
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onProfileUpdated: (next: PublicUser) => void;
  onProfileSwitched: (nextProfile: PublicUser, nextActiveProfileId: string) => void;
  onBack: () => void;
}

const SECTION_TITLES: Record<SettingsSection, string> = {
  menu: 'Settings',
  profile: 'Profile',
  personalization: 'Personalization',
  install: 'Install App',
  account: 'Account',
};

interface CategoryCardProps {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
  className?: string;
}

function CategoryCard({ icon, title, subtitle, onClick, className = '' }: CategoryCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 py-4 flex items-center gap-3.5 text-left transition-colors hover:border-[#6366F1]/50 hover:bg-[var(--bg-bubble-in)]/50 cursor-pointer ${className}`}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#6366F1]/12 text-[#6366F1] dark:text-[#818CF8]">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">{subtitle}</p>
      </div>
      <ChevronRight
        className="h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
        aria-hidden="true"
      />
    </button>
  );
}

export function SettingsView({
  user,
  profile,
  accountProfiles,
  activeProfileId,
  chats,
  blockedUsers,
  theme,
  onToggleTheme,
  onProfileUpdated,
  onProfileSwitched,
  onBack,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>('menu');

  // Editing target (defaults to active profile when null)
  const [editingProfileTarget, setEditingProfileTarget] = useState<AccountProfile | null>(null);
  const editTargetProfile: AccountProfile = editingProfileTarget ?? {
    profileId: profile.uid,
    ownerUid: profile.ownerUid || user.uid,
    displayName: profile.displayName,
    displayNameLower: profile.displayNameLower,
    username: profile.username,
    bio: profile.bio,
    photoURL: profile.photoURL,
    searchable: profile.searchable,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };

  const [displayName, setDisplayName] = useState(editTargetProfile.displayName);
  const [username, setUsername] = useState(editTargetProfile.username);
  const [bio, setBio] = useState(editTargetProfile.bio);
  const [photoURL, setPhotoURL] = useState(editTargetProfile.photoURL);
  const [photoUrlInput, setPhotoUrlInput] = useState(
    editTargetProfile.photoURL.startsWith('https://') ? editTargetProfile.photoURL : ''
  );
  const [showUrlField, setShowUrlField] = useState(false);
  const [searchable, setSearchable] = useState(editTargetProfile.searchable);

  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [usernameMessage, setUsernameMessage] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);
  const { canShowInstall, promptInstall } = usePwaInstall();
  const [installTip, setInstallTip] = useState<string | null>(null);

  // Profile switcher, row menu, PIN modals, delete modal & 2-step add-profile wizard states
  const [pendingSwitchProfile, setPendingSwitchProfile] = useState<AccountProfile | null>(null);
  const [switchingProfileId, setSwitchingProfileId] = useState<string | null>(null);
  const [openMenuProfileId, setOpenMenuProfileId] = useState<string | null>(null);
  const [pinModalProfile, setPinModalProfile] = useState<AccountProfile | null>(null);
  const [deleteModalProfile, setDeleteModalProfile] = useState<AccountProfile | null>(null);
  const [switcherError, setSwitcherError] = useAutoDismissState('');

  const [showAddProfile, setShowAddProfile] = useState(false);
  const [addProfileStep, setAddProfileStep] = useState<1 | 2>(1);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileUsername, setNewProfileUsername] = useState('');
  const [newProfileBio, setNewProfileBio] = useState('');
  const [newProfilePin, setNewProfilePin] = useState('');
  const [showNewProfilePin, setShowNewProfilePin] = useState(false);
  const [newUsernameStatus, setNewUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('idle');
  const [newUsernameMessage, setNewUsernameMessage] = useState('');
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [addProfileError, setAddProfileError] = useAutoDismissState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeSection === 'install' && !canShowInstall) {
      setActiveSection('menu');
    }
  }, [activeSection, canShowInstall]);

  // Close profile row 3-dot menu on outside click or Escape
  useEffect(() => {
    if (!openMenuProfileId) return;
    const handleOutside = (e: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuProfileId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuProfileId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuProfileId]);

  const resetAddProfileWizard = () => {
    setShowAddProfile(false);
    setAddProfileStep(1);
    setNewProfileName('');
    setNewProfileUsername('');
    setNewProfileBio('');
    setNewProfilePin('');
    setShowNewProfilePin(false);
    setNewUsernameStatus('idle');
    setNewUsernameMessage('');
    setAddProfileError('');
  };

  const handleHeaderBack = () => {
    if (activeSection === 'menu') {
      onBack();
      return;
    }
    setActiveSection('menu');
    setEditingProfileTarget(null);
    setErrorMessage('');
    setSavedMessage('');
    resetAddProfileWizard();
    setShowUrlField(false);
  };

  const selectTheme = (nextTheme: 'light' | 'dark') => {
    if (theme !== nextTheme) {
      onToggleTheme();
    }
  };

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

  useEffect(() => {
    setDisplayName(editTargetProfile.displayName);
    setUsername(editTargetProfile.username);
    setBio(editTargetProfile.bio);
    setPhotoURL(editTargetProfile.photoURL);
    setPhotoUrlInput(
      editTargetProfile.photoURL.startsWith('https://') ? editTargetProfile.photoURL : ''
    );
    setSearchable(editTargetProfile.searchable);
    setUsernameStatus('idle');
    setUsernameMessage('');
    setShowUrlField(false);
  }, [
    editTargetProfile.profileId,
    editTargetProfile.displayName,
    editTargetProfile.username,
    editTargetProfile.bio,
    editTargetProfile.photoURL,
    editTargetProfile.searchable,
  ]);

  useEffect(() => {
    const cleaned = username.trim().toLowerCase();
    if (cleaned === editTargetProfile.username) {
      setUsernameStatus('idle');
      setUsernameMessage('');
      return;
    }
    const formatErr = validateUsername(cleaned);
    if (formatErr) {
      setUsernameStatus('invalid');
      setUsernameMessage(formatErr);
      return;
    }
    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameMessage('Checking availability...');
    const timer = window.setTimeout(async () => {
      const result = await checkUsernameAvailability(cleaned, user.uid);
      if (cancelled) return;
      if (result.available) {
        setUsernameStatus('available');
        setUsernameMessage(`@${cleaned} is available`);
      } else {
        setUsernameStatus('taken');
        setUsernameMessage(result.error || 'That username is already taken.');
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [username, editTargetProfile.username, user.uid]);

  useEffect(() => {
    if (!showAddProfile) return;
    const cleaned = newProfileUsername.trim().toLowerCase();
    if (!cleaned) {
      setNewUsernameStatus('idle');
      setNewUsernameMessage('');
      return;
    }
    const formatErr = validateUsername(cleaned);
    if (formatErr) {
      setNewUsernameStatus('invalid');
      setNewUsernameMessage(formatErr);
      return;
    }
    let cancelled = false;
    setNewUsernameStatus('checking');
    setNewUsernameMessage('Checking availability...');
    const timer = window.setTimeout(async () => {
      const result = await checkUsernameAvailability(cleaned);
      if (cancelled) return;
      if (result.available) {
        setNewUsernameStatus('available');
        setNewUsernameMessage(`@${cleaned} is available`);
      } else {
        setNewUsernameStatus('taken');
        setNewUsernameMessage(result.error || 'That username is already taken.');
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [newProfileUsername, showAddProfile]);

  const hasChanges =
    displayName.trim() !== editTargetProfile.displayName ||
    username.trim().toLowerCase() !== editTargetProfile.username ||
    bio.trim() !== editTargetProfile.bio ||
    photoURL !== editTargetProfile.photoURL ||
    searchable !== editTargetProfile.searchable;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    setSavedMessage('');
    setUploadingPhoto(true);
    try {
      const compressed = await compressAvatarFile(file);
      setPhotoURL(compressed);
      setPhotoUrlInput('');
      setShowUrlField(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleApplyUrl = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) {
      setPhotoURL('');
      setSavedMessage('');
      return;
    }
    if (!trimmed.startsWith('https://') || !isValidAvatarPhoto(trimmed)) {
      setErrorMessage('Enter a valid https:// image URL (500 characters or fewer).');
      return;
    }
    setErrorMessage('');
    setSavedMessage('');
    setPhotoURL(trimmed);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSavedMessage('');

    const nameErr = validateDisplayName(displayName);
    if (nameErr) {
      setErrorMessage(nameErr);
      return;
    }

    const nextUsername = username.trim().toLowerCase();
    const userErr = validateUsername(nextUsername);
    if (userErr) {
      setErrorMessage(userErr);
      return;
    }

    if (usernameStatus === 'taken' || usernameStatus === 'checking') {
      setErrorMessage('Please choose an available username.');
      return;
    }

    setSaving(true);
    try {
      const nextDisplayName = displayName.trim();
      const nextBio = bio.trim();

      const targetId = editTargetProfile.profileId;
      const isEditingActive = targetId === activeProfileId;

      await updateUserProfile(
        user.uid,
        editTargetProfile.username,
        {
          displayName: nextDisplayName,
          username: nextUsername,
          bio: nextBio,
          photoURL,
          searchable,
        },
        isEditingActive ? chats : [],
        targetId
      );

      if (isEditingActive) {
        onProfileUpdated({
          ...profile,
          displayName: nextDisplayName,
          displayNameLower: nextDisplayName.toLowerCase(),
          username: nextUsername,
          bio: nextBio,
          photoURL,
          searchable,
        });
      } else {
        setEditingProfileTarget({
          ...editTargetProfile,
          displayName: nextDisplayName,
          displayNameLower: nextDisplayName.toLowerCase(),
          username: nextUsername,
          bio: nextBio,
          photoURL,
          searchable,
        });
      }
      setSavedMessage('Changes saved.');
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        setUsernameStatus('taken');
        setUsernameMessage('That username is already taken.');
        setErrorMessage('That username is already taken. Try another handle.');
      } else {
        setErrorMessage('Could not save your profile. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (blockedUserId: string) => {
    setUnblockingId(blockedUserId);
    try {
      await unblockUser(user.uid, blockedUserId);
    } finally {
      setUnblockingId(null);
    }
  };

  const handleAdvanceAddProfileStep = (e: FormEvent) => {
    e.preventDefault();
    setAddProfileError('');

    const nameErr = validateDisplayName(newProfileName);
    if (nameErr) {
      setAddProfileError(nameErr);
      return;
    }

    const cleanedUsername = newProfileUsername.trim().toLowerCase();
    const userErr = validateUsername(cleanedUsername);
    if (userErr) {
      setAddProfileError(userErr);
      return;
    }

    if (newUsernameStatus === 'taken' || newUsernameStatus === 'checking') {
      setAddProfileError('Please choose an available username.');
      return;
    }

    setAddProfileStep(2);
  };

  const handleFinalizeCreateProfile = async (skipPin: boolean) => {
    setAddProfileError('');

    const cleanedUsername = newProfileUsername.trim().toLowerCase();
    const pinTrimmed = newProfilePin.trim();
    let hasPin = false;
    let profilePinHash = '';

    if (!skipPin && pinTrimmed.length > 0) {
      const pinErr = validateProfilePin(pinTrimmed);
      if (pinErr) {
        setAddProfileError(pinErr);
        return;
      }
      hasPin = true;
      profilePinHash = await hashProfilePin(pinTrimmed);
    }

    setCreatingProfile(true);
    try {
      await createSecondaryProfile(
        user.uid,
        {
          displayName: newProfileName,
          username: cleanedUsername,
          bio: newProfileBio,
          hasPin,
          profilePinHash,
        },
        Math.max(accountProfiles.length, 1)
      );
      resetAddProfileWizard();
    } catch (err) {
      if (err instanceof Error && err.message === 'MAX_PROFILES_REACHED') {
        setAddProfileError(`You can have up to ${MAX_PROFILES_PER_ACCOUNT} profiles per account.`);
      } else if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        setAddProfileStep(1);
        setNewUsernameStatus('taken');
        setNewUsernameMessage('That username is already taken.');
        setAddProfileError('That username is already taken. Try another handle.');
      } else {
        setAddProfileError('Could not create profile. Please try again.');
      }
    } finally {
      setCreatingProfile(false);
    }
  };

  const handleVerifiedSwitch = async (targetProfile: AccountProfile) => {
    const nextPublic = await switchActiveProfile(user.uid, targetProfile);
    setActiveSection('menu');
    onProfileSwitched(nextPublic, targetProfile.profileId);
  };

  const handleProfileRowClick = async (entry: AccountProfile) => {
    setSwitcherError('');
    if (entry.hasPin) {
      setPendingSwitchProfile(entry);
      return;
    }
    setSwitchingProfileId(entry.profileId);
    try {
      await handleVerifiedSwitch(entry);
    } catch {
      setSwitcherError('Could not switch profile right now. Please try again.');
    } finally {
      setSwitchingProfileId(null);
    }
  };

  const handleOpenEditForProfile = (entry: AccountProfile) => {
    setOpenMenuProfileId(null);
    setErrorMessage('');
    setSavedMessage('');
    setEditingProfileTarget(entry);
    setActiveSection('profile');
  };

  const handleRequestDeleteProfile = (entry: AccountProfile) => {
    setOpenMenuProfileId(null);
    if (displayProfiles.length <= 1) {
      setSwitcherError('You must keep at least 1 profile.');
      return;
    }
    setDeleteModalProfile(entry);
  };

  const handleConfirmDeleteProfile = async (targetProfile: AccountProfile) => {
    const result = await deleteAccountProfile(
      user.uid,
      targetProfile,
      displayProfiles,
      activeProfileId
    );
    if (result.switchedToProfile && result.switchedToProfileId) {
      onProfileSwitched(result.switchedToProfile, result.switchedToProfileId);
    }
  };

  const handleDeleteAccount = async (alsoDeleteMessages: boolean) => {
    await deleteAccountData(user.uid, profile.username, chats, alsoDeleteMessages);
    await deleteUser(user);
  };

  const displayProfiles: AccountProfile[] =
    accountProfiles.length > 0
      ? accountProfiles
      : [
          {
            profileId: profile.uid,
            ownerUid: profile.uid,
            displayName: profile.displayName,
            displayNameLower: profile.displayNameLower,
            username: profile.username,
            bio: profile.bio,
            photoURL: profile.photoURL,
            searchable: profile.searchable,
            createdAt: profile.createdAt,
            updatedAt: profile.updatedAt,
          },
        ];

  const isAtMaxProfiles = displayProfiles.length >= MAX_PROFILES_PER_ACCOUNT;

  const inputBase =
    'w-full min-h-[44px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25';

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)]">
      <div className="mx-auto w-full max-w-xl px-4 py-5 sm:px-6 space-y-5 pb-24 lg:pb-10">
        {/* Header with Back arrow and current view title */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleHeaderBack}
            aria-label={activeSection === 'menu' ? 'Back to profile' : 'Back to settings'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center -ml-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            {SECTION_TITLES[activeSection]}
          </h1>
        </div>

        {/* Main Settings menu: Switch Profile directly on top, then category boxes */}
        {activeSection === 'menu' && (
          <div className="space-y-4">
            <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Users
                    className="h-4 w-4 text-[#6366F1] dark:text-[#818CF8]"
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Switch Profile
                  </h2>
                </div>
                <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                  {displayProfiles.length}/{MAX_PROFILES_PER_ACCOUNT}
                </span>
              </div>

            {switcherError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{switcherError}</span>
              </div>
            )}

            <ul className="space-y-2.5">
              {displayProfiles.map((entry, idx) => {
                const isActive =
                  entry.profileId === activeProfileId ||
                  (displayProfiles.length === 1 && entry.profileId === profile.uid);
                const isMenuOpen = openMenuProfileId === entry.profileId;
                const openUpward = displayProfiles.length >= 2 && idx === displayProfiles.length - 1;
                const isSwitchingThis = switchingProfileId === entry.profileId;

                return (
                  <li
                    key={entry.profileId}
                    className={`relative flex items-center justify-between gap-2 rounded-xl border transition-colors ${
                      isActive
                        ? 'bg-[#6366F1]/8 border-[#6366F1]/30'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#6366F1]/50 hover:bg-[var(--bg-bubble-in)]/60'
                    }`}
                  >
                    {isActive ? (
                      <div className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-3.5 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            name={entry.displayName}
                            photoURL={entry.photoURL}
                            seed={entry.profileId}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {entry.displayName}
                              </p>
                              {entry.hasPin && (
                                <Lock
                                  className="h-3.5 w-3.5 shrink-0 text-[#6366F1] dark:text-[#818CF8]"
                                  aria-label="Password protected"
                                />
                              )}
                            </div>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              @{entry.username}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-[#6366F1] dark:text-[#818CF8]">
                          Active
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(switchingProfileId)}
                        onClick={() => void handleProfileRowClick(entry)}
                        className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-3.5 py-3 text-left disabled:opacity-60 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            name={entry.displayName}
                            photoURL={entry.photoURL}
                            seed={entry.profileId}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                                {entry.displayName}
                              </p>
                              {entry.hasPin && (
                                <Lock
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                                  aria-label="Password protected"
                                />
                              )}
                            </div>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              @{entry.username}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-medium text-[#6366F1] dark:text-[#818CF8]">
                          {isSwitchingThis ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            'Switch'
                          )}
                        </span>
                      </button>
                    )}

                    <div
                      ref={isMenuOpen ? openMenuRef : undefined}
                      onClick={(e) => e.stopPropagation()}
                      className="relative shrink-0 pr-1.5"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuProfileId((prev) =>
                            prev === entry.profileId ? null : entry.profileId
                          );
                        }}
                        aria-label={`Options for @${entry.username}`}
                        aria-expanded={isMenuOpen}
                        title="Profile options"
                        className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
                      >
                        <MoreVertical className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {isMenuOpen && (
                        <div
                          role="menu"
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute right-0 ${
                            openUpward ? 'bottom-11' : 'top-11'
                          } z-40 w-56 rounded-xl bg-[#161A23] border border-[#2A3142] shadow-2xl py-1 text-[#F4F6FA]`}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEditForProfile(entry);
                            }}
                            className="w-full min-h-[42px] px-3.5 py-2 flex items-center gap-2.5 text-sm font-medium text-[#F4F6FA] hover:bg-[#222836] text-left transition-colors cursor-pointer"
                          >
                            <Pencil className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
                            <span>Edit Profile</span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuProfileId(null);
                              setPinModalProfile(entry);
                            }}
                            className="w-full min-h-[42px] px-3.5 py-2 flex items-center gap-2.5 text-sm font-medium text-[#F4F6FA] hover:bg-[#222836] text-left transition-colors cursor-pointer"
                          >
                            <Lock className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
                            <span>
                              {entry.hasPin ? 'Change / Remove Password' : 'Add Password'}
                            </span>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRequestDeleteProfile(entry);
                            }}
                            className="w-full min-h-[42px] px-3.5 py-2 flex items-center gap-2.5 text-sm font-medium text-red-400 hover:bg-red-500/12 text-left transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Delete Profile</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            <button
              type="button"
              disabled={isAtMaxProfiles}
              onClick={() => {
                if (isAtMaxProfiles) return;
                if (showAddProfile) {
                  resetAddProfileWizard();
                } else {
                  setAddProfileStep(1);
                  setAddProfileError('');
                  setShowAddProfile(true);
                }
              }}
              className={`w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition-colors ${
                isAtMaxProfiles
                  ? 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] opacity-50 cursor-not-allowed'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#6366F1]/50 cursor-pointer'
              }`}
            >
              {showAddProfile && !isAtMaxProfiles ? (
                <span>Cancel</span>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create New Profile</span>
                </>
              )}
            </button>

            {isAtMaxProfiles && (
              <p className="text-center text-xs text-[var(--text-secondary)]">
                Maximum of {MAX_PROFILES_PER_ACCOUNT} profiles reached.
              </p>
            )}

            {showAddProfile && !isAtMaxProfiles && addProfileStep === 1 && (
              <form
                onSubmit={handleAdvanceAddProfileStep}
                className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    New profile
                  </p>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    Step 1 of 2
                  </span>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="new-profile-name"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Full Name
                  </label>
                  <input
                    id="new-profile-name"
                    type="text"
                    maxLength={MAX_DISPLAY_NAME_LENGTH}
                    value={newProfileName}
                    onChange={(e) => {
                      setNewProfileName(e.target.value);
                      setAddProfileError('');
                    }}
                    placeholder="e.g. Alex Work"
                    className={inputBase}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="new-profile-username"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                      @
                    </span>
                    <input
                      id="new-profile-username"
                      type="text"
                      maxLength={MAX_USERNAME_LENGTH}
                      value={newProfileUsername}
                      onChange={(e) => {
                        setNewProfileUsername(sanitizeUsername(e.target.value));
                        setAddProfileError('');
                      }}
                      placeholder="alex_work"
                      className={`${inputBase} pl-8 pr-10`}
                    />
                    <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                      {newUsernameStatus === 'checking' && (
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" aria-hidden="true" />
                      )}
                      {newUsernameStatus === 'available' && (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                      )}
                      {(newUsernameStatus === 'taken' || newUsernameStatus === 'invalid') && (
                        <AlertCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                  {newUsernameMessage && (
                    <p
                      className={`text-xs ${
                        newUsernameStatus === 'available'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : newUsernameStatus === 'taken' || newUsernameStatus === 'invalid'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {newUsernameMessage}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="new-profile-bio"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Bio (optional)
                  </label>
                  <textarea
                    id="new-profile-bio"
                    rows={2}
                    maxLength={MAX_BIO_LENGTH}
                    value={newProfileBio}
                    onChange={(e) => setNewProfileBio(e.target.value)}
                    placeholder="Short note for this profile"
                    className={`${inputBase} resize-none`}
                  />
                </div>

                {addProfileError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3 py-2 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{addProfileError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    !newProfileName.trim() ||
                    !newProfileUsername.trim() ||
                    newUsernameStatus === 'checking' ||
                    newUsernameStatus === 'taken' ||
                    newUsernameStatus === 'invalid'
                  }
                  className="btn-primary-glow w-full min-h-[42px] rounded-xl px-4 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  Continue
                </button>
              </form>
            )}

            {showAddProfile && !isAtMaxProfiles && addProfileStep === 2 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleFinalizeCreateProfile(false);
                }}
                className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={creatingProfile}
                      onClick={() => {
                        setAddProfileError('');
                        setAddProfileStep(1);
                      }}
                      aria-label="Back to profile details"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Profile Password (Optional)
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                    Step 2 of 2
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  Protect <span className="text-[var(--text-primary)] font-medium">@{newProfileUsername}</span> with a 6 to 10 digit numeric PIN, or skip to leave it unlocked.
                </p>

                <div className="space-y-1">
                  <label
                    htmlFor="new-profile-pin"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Numeric PIN (6–10 digits)
                  </label>
                  <div className="relative">
                    <input
                      id="new-profile-pin"
                      type={showNewProfilePin ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="new-password"
                      maxLength={10}
                      value={newProfilePin}
                      onChange={(e) => {
                        setNewProfilePin(e.target.value);
                        if (addProfileError) setAddProfileError('');
                      }}
                      placeholder="Enter 6–10 numbers"
                      disabled={creatingProfile}
                      className={`${inputBase} pr-10 tracking-widest placeholder:tracking-normal`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewProfilePin((prev) => !prev)}
                      aria-label={showNewProfilePin ? 'Hide password' : 'Show password'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showNewProfilePin ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {addProfileError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3 py-2 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{addProfileError}</span>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={creatingProfile}
                    onClick={() => void handleFinalizeCreateProfile(true)}
                    className="flex-1 min-h-[42px] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-4 text-xs font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 disabled:opacity-50 cursor-pointer"
                  >
                    Skip
                  </button>
                  <button
                    type="submit"
                    disabled={creatingProfile}
                    className="btn-primary-glow flex-1 min-h-[42px] rounded-xl px-4 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    {creatingProfile ? 'Creating...' : 'Create Profile'}
                  </button>
                </div>
              </form>
            )}
            </section>

            <div className="space-y-3">
              <CategoryCard
                icon={<UserRound className="h-5 w-5" aria-hidden="true" />}
                title="Profile"
                subtitle="Edit your active profile details (Photo, Full Name, @username, Bio)."
                onClick={() => {
                  setErrorMessage('');
                  setSavedMessage('');
                  setEditingProfileTarget(null);
                  setActiveSection('profile');
                }}
              />

              <CategoryCard
                icon={<Palette className="h-5 w-5" aria-hidden="true" />}
                title="Personalization"
                subtitle="Customize appearance and color theme (Dark / Light mode)."
                onClick={() => setActiveSection('personalization')}
              />

              {canShowInstall && (
                <CategoryCard
                  className="pwa-install-ui"
                  icon={<Smartphone className="h-5 w-5" aria-hidden="true" />}
                  title="Install App"
                  subtitle="Install Relay on your device."
                  onClick={() => setActiveSection('install')}
                />
              )}

              <CategoryCard
                icon={<Shield className="h-5 w-5" aria-hidden="true" />}
                title="Account"
                subtitle="Log Out and Delete Account options."
                onClick={() => setActiveSection('account')}
              />
            </div>
          </div>
        )}

        {/* Sub-screen: Profile (Edit selected profile) */}
        {activeSection === 'profile' && (
          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-5">
            {editingProfileTarget && editingProfileTarget.profileId !== activeProfileId && (
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-subtle)]">
                <p className="text-xs font-medium text-[#6366F1] dark:text-[#818CF8]">
                  Editing @{editTargetProfile.username}
                </p>
              </div>
            )}
            {/* Profile photo editing */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <Avatar
                name={displayName || editTargetProfile.displayName}
                photoURL={photoURL}
                seed={editTargetProfile.profileId}
                size="xl"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  Upload a photo or paste an https:// image URL.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingPhoto ? 'Processing...' : 'Change photo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUrlField((prev) => !prev)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[#6366F1]/50 cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Photo URL</span>
                  </button>
                  {photoURL && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoURL('');
                        setPhotoUrlInput('');
                        setSavedMessage('');
                      }}
                      className="min-h-[38px] px-2.5 text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {showUrlField && (
              <div className="flex gap-2">
                <input
                  type="url"
                  value={photoUrlInput}
                  onChange={(e) => setPhotoUrlInput(e.target.value)}
                  placeholder="https://example.com/avatar.jpg"
                  className={`${inputBase} flex-1 text-xs`}
                />
                <button
                  type="button"
                  onClick={handleApplyUrl}
                  className="btn-primary-glow min-h-[42px] rounded-xl px-4 text-xs font-medium cursor-pointer"
                >
                  Apply
                </button>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            {savedMessage && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl bg-[#6366F1]/12 border border-[#6366F1]/30 px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
                <span>{savedMessage}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-name"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Full Name
                </label>
                <input
                  id="settings-name"
                  type="text"
                  maxLength={MAX_DISPLAY_NAME_LENGTH}
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setSavedMessage('');
                  }}
                  className={inputBase}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-username"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Username
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                    @
                  </span>
                  <input
                    id="settings-username"
                    type="text"
                    maxLength={MAX_USERNAME_LENGTH}
                    value={username}
                    onChange={(e) => {
                      setUsername(sanitizeUsername(e.target.value));
                      setSavedMessage('');
                    }}
                    className={`${inputBase} pl-8 pr-10`}
                  />
                  <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                    {usernameStatus === 'checking' && (
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" aria-hidden="true" />
                    )}
                    {usernameStatus === 'available' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                    )}
                    {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                      <AlertCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                    )}
                  </div>
                </div>
                <p
                  className={`text-xs ${
                    usernameStatus === 'available'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : usernameStatus === 'taken' || usernameStatus === 'invalid'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {usernameMessage || 'Lowercase letters, numbers, underscores, and periods only.'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="settings-bio"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Bio
                </label>
                <textarea
                  id="settings-bio"
                  rows={3}
                  maxLength={MAX_BIO_LENGTH}
                  value={bio}
                  onChange={(e) => {
                    setBio(e.target.value);
                    setSavedMessage('');
                  }}
                  placeholder="A short note shown on your profile"
                  className={`${inputBase} resize-none`}
                />
                <p className="text-right text-xs text-[var(--text-secondary)] tabular-nums">
                  {bio.length}/{MAX_BIO_LENGTH}
                </p>
              </div>

              <label className="flex min-h-[48px] items-center justify-between gap-4 pt-1 cursor-pointer">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Discoverable in search
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Allow other signed-in users to find you by name or username
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={searchable}
                  onChange={(e) => {
                    setSearchable(e.target.checked);
                    setSavedMessage('');
                  }}
                  className="h-5 w-5 shrink-0 accent-[#6366F1] cursor-pointer"
                />
              </label>

              <button
                type="submit"
                disabled={
                  saving ||
                  !hasChanges ||
                  usernameStatus === 'checking' ||
                  usernameStatus === 'taken' ||
                  usernameStatus === 'invalid'
                }
                className="btn-primary-glow w-full min-h-[48px] rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-45 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          </section>
        )}

        {/* Sub-screen: Personalization */}
        {activeSection === 'personalization' && (
          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Theme
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Choose how Relay looks on this device.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => selectTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer space-y-3 ${
                  theme === 'dark'
                    ? 'border-[#6366F1] bg-[#6366F1]/10'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[#6366F1]/50'
                }`}
              >
                <div className="h-16 rounded-xl bg-[#0D0F14] border border-white/10 p-2.5 flex flex-col justify-between">
                  <div className="h-2.5 w-14 rounded-full bg-white/20" />
                  <div className="self-end h-3 w-16 rounded-full bg-[#6366F1]" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-[#818CF8]" aria-hidden="true" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Dark Mode
                    </span>
                  </div>
                  {theme === 'dark' && (
                    <Check className="h-4 w-4 text-[#6366F1] dark:text-[#818CF8]" aria-hidden="true" />
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => selectTheme('light')}
                aria-pressed={theme === 'light'}
                className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer space-y-3 ${
                  theme === 'light'
                    ? 'border-[#6366F1] bg-[#6366F1]/10'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[#6366F1]/50'
                }`}
              >
                <div className="h-16 rounded-xl bg-[#F4F5F7] border border-black/10 p-2.5 flex flex-col justify-between">
                  <div className="h-2.5 w-14 rounded-full bg-black/15" />
                  <div className="self-end h-3 w-16 rounded-full bg-[#6366F1]" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sun className="h-4 w-4 text-[#6366F1]" aria-hidden="true" />
                    <span className="text-sm font-medium text-[var(--text-primary)]">
                      Light Mode
                    </span>
                  </div>
                  {theme === 'light' && (
                    <Check className="h-4 w-4 text-[#6366F1] dark:text-[#818CF8]" aria-hidden="true" />
                  )}
                </div>
              </button>
            </div>
          </section>
        )}

        {/* Sub-screen: Install App (only reachable when canShowInstall is true) */}
        {activeSection === 'install' && canShowInstall && (
          <section className="pwa-install-ui rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#6366F1]/12 text-[#6366F1] dark:text-[#818CF8]">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Install Relay App
                </h2>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Add Relay to your home screen for quick launch and a full-screen messaging experience.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="btn-primary-glow w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Install Relay App</span>
            </button>

            {installTip && (
              <p
                role="status"
                className="text-xs leading-relaxed text-[var(--text-secondary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2.5"
              >
                {installTip}
              </p>
            )}
          </section>
        )}

        {/* Sub-screen: Account */}
        {activeSection === 'account' && (
          <div className="space-y-4">
            <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="w-full min-h-[54px] px-5 py-3.5 flex items-center gap-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors text-left cursor-pointer rounded-t-2xl"
              >
                <LogOut className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                <span>Log Out</span>
              </button>

              <button
                type="button"
                onClick={() => setDeleteSheetOpen(true)}
                className="w-full min-h-[54px] px-5 py-3.5 flex items-center gap-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors text-left cursor-pointer rounded-b-2xl"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete Account</span>
              </button>
            </section>

            {/* Preserve blocked users management inside Account */}
            <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-5 py-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldBan className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                <h2 className="text-sm font-medium text-[var(--text-primary)]">
                  Blocked users · {blockedUsers.length}
                </h2>
              </div>

              {blockedUsers.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  You have not blocked anyone.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {blockedUsers.map((entry) => (
                    <li
                      key={entry.blockedUserId}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {entry.blockedDisplayName}
                        </p>
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          @{entry.blockedUsername}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={unblockingId === entry.blockedUserId}
                        onClick={() => void handleUnblock(entry.blockedUserId)}
                        className="min-h-[40px] px-3 text-xs font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        {unblockingId === entry.blockedUserId ? 'Unblocking...' : 'Unblock'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      {pendingSwitchProfile && (
        <SwitchProfileModal
          targetProfile={pendingSwitchProfile}
          onVerifiedSwitch={handleVerifiedSwitch}
          onClose={() => setPendingSwitchProfile(null)}
        />
      )}

      {pinModalProfile && (
        <ManageProfilePinModal
          ownerUid={user.uid}
          targetProfile={pinModalProfile}
          onClose={() => setPinModalProfile(null)}
        />
      )}

      {deleteModalProfile && (
        <DeleteProfileModal
          targetProfile={deleteModalProfile}
          onConfirmDelete={handleConfirmDeleteProfile}
          onClose={() => setDeleteModalProfile(null)}
        />
      )}

      {deleteSheetOpen && (
        <DeleteAccountSheet
          user={user}
          onConfirmDelete={handleDeleteAccount}
          onClose={() => setDeleteSheetOpen(false)}
        />
      )}
    </div>
  );
}
