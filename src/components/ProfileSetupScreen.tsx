import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Link2,
  Loader2,
  Trash2,
} from 'lucide-react';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import {
  checkUsernameAvailability,
  completeOnboardingProfile,
  getUserPrivateRecord,
} from '../services/chatService';
import type { PublicUser } from '../types/chat';
import {
  compressAvatarFile,
  getMaxBirthDateIso,
  isValidAvatarPhoto,
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_USERNAME_LENGTH,
  sanitizeUsername,
  validateDateOfBirth,
  validateDisplayName,
  validateUsername,
} from '../utils/validation';
import { Avatar } from './Avatar';
import { RelayLogo } from './RelayLogo';

interface ProfileSetupScreenProps {
  profile: PublicUser;
  onComplete: (updated: PublicUser) => void;
}

export function ProfileSetupScreen({ profile, onComplete }: ProfileSetupScreenProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio);
  const [photoURL, setPhotoURL] = useState(profile.photoURL);
  const [photoUrlInput, setPhotoUrlInput] = useState(
    profile.photoURL.startsWith('https://') ? profile.photoURL : ''
  );
  const [showUrlField, setShowUrlField] = useState(false);
  const [needsDob, setNeedsDob] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState('');

  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >('available');
  const [usernameMessage, setUsernameMessage] = useState(`@${profile.username} is reserved for you`);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useAutoDismissState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getUserPrivateRecord(profile.uid).then((priv) => {
      if (!cancelled && priv && !priv.dateOfBirth) {
        setNeedsDob(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [profile.uid]);

  useEffect(() => {
    const cleaned = username.trim().toLowerCase();
    if (!cleaned) {
      setUsernameStatus('invalid');
      setUsernameMessage('Username is required.');
      return;
    }
    const formatErr = validateUsername(cleaned);
    if (formatErr) {
      setUsernameStatus('invalid');
      setUsernameMessage(formatErr);
      return;
    }
    if (cleaned === profile.username) {
      setUsernameStatus('available');
      setUsernameMessage(`@${cleaned} is reserved for you`);
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameMessage('Checking availability...');
    const timer = window.setTimeout(async () => {
      const result = await checkUsernameAvailability(cleaned, profile.uid);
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
  }, [username, profile.username, profile.uid]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    setUploading(true);
    try {
      const compressed = await compressAvatarFile(file);
      setPhotoURL(compressed);
      setPhotoUrlInput('');
      setShowUrlField(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not process that image.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleApplyUrl = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) {
      setPhotoURL('');
      return;
    }
    if (!trimmed.startsWith('https://') || !isValidAvatarPhoto(trimmed)) {
      setErrorMessage('Enter a valid https:// image URL (500 characters or fewer).');
      return;
    }
    setErrorMessage('');
    setPhotoURL(trimmed);
  };

  const finishSetup = async (skipPhotoAndBio: boolean) => {
    setErrorMessage('');

    const nameErr = validateDisplayName(displayName);
    if (nameErr) {
      setErrorMessage(nameErr);
      return;
    }

    const normalizedUsername = username.trim().toLowerCase();
    const userErr = validateUsername(normalizedUsername);
    if (userErr) {
      setErrorMessage(userErr);
      return;
    }

    if (needsDob && dateOfBirth) {
      const dobErr = validateDateOfBirth(dateOfBirth);
      if (dobErr) {
        setErrorMessage(dobErr);
        return;
      }
    } else if (needsDob && !skipPhotoAndBio) {
      setErrorMessage('Please confirm your date of birth (13+ required).');
      return;
    }

    if (usernameStatus === 'taken' || usernameStatus === 'checking') {
      setErrorMessage('Please choose an available username.');
      return;
    }

    setSaving(true);
    try {
      const updatedFields = await completeOnboardingProfile({
        uid: profile.uid,
        currentUsername: profile.username,
        username: normalizedUsername,
        displayName: displayName.trim(),
        bio: skipPhotoAndBio ? '' : bio.trim(),
        photoURL: skipPhotoAndBio ? profile.photoURL : photoURL,
        dateOfBirth: needsDob ? dateOfBirth : undefined,
      });

      onComplete({ ...profile, ...updatedFields });
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        setUsernameStatus('taken');
        setUsernameMessage('That username was just claimed. Try another.');
        setErrorMessage('That username is already taken.');
      } else {
        setErrorMessage('Could not finish profile setup. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void finishSetup(false);
  };

  const inputBase =
    'w-full min-h-[44px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25';

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] flex flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2.5">
          <RelayLogo className="h-7 w-7" />
          <span className="text-sm font-semibold text-[var(--text-secondary)]">
            Step 2 of 2 · Profile setup
          </span>
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Set up your profile
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Add a photo and short bio so friends recognize you, or skip this for now.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-col items-center gap-3">
            <Avatar name={displayName || profile.displayName} photoURL={photoURL} seed={profile.uid} size="2xl" />

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{uploading ? 'Processing...' : 'Upload photo'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUrlField((prev) => !prev)}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Use URL</span>
              </button>

              {photoURL && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoURL('');
                    setPhotoUrlInput('');
                  }}
                  aria-label="Remove photo"
                  className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {showUrlField && (
              <div className="w-full flex gap-2">
                <input
                  type="url"
                  value={photoUrlInput}
                  onChange={(e) => setPhotoUrlInput(e.target.value)}
                  placeholder="https://example.com/photo.jpg"
                  className={`${inputBase} flex-1 text-xs`}
                />
                <button
                  type="button"
                  onClick={handleApplyUrl}
                  className="btn-primary-glow min-h-[42px] rounded-xl px-3.5 text-xs font-medium cursor-pointer"
                >
                  Apply
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="setup-name"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Full name
            </label>
            <input
              id="setup-name"
              type="text"
              maxLength={MAX_DISPLAY_NAME_LENGTH}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputBase}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="setup-username"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Username
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-secondary)]">
                @
              </span>
              <input
                id="setup-username"
                type="text"
                maxLength={MAX_USERNAME_LENGTH}
                value={username}
                onChange={(e) => setUsername(sanitizeUsername(e.target.value))}
                className={`${inputBase} pl-8 pr-10`}
              />
              <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                {usernameStatus === 'checking' && (
                  <Loader2 className="h-4 w-4 animate-spin text-[var(--text-secondary)]" aria-hidden="true" />
                )}
                {usernameStatus === 'available' && (
                  <CheckCircle2 className="h-4 w-4 text-[#818CF8]" aria-hidden="true" />
                )}
                {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                  <AlertCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                )}
              </div>
            </div>
            <p
              className={`text-xs ${
                usernameStatus === 'available'
                  ? 'text-[#6366F1] dark:text-[#818CF8]'
                  : usernameStatus === 'taken' || usernameStatus === 'invalid'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              {usernameMessage}
            </p>
          </div>

          {needsDob && (
            <div className="space-y-1">
              <label
                htmlFor="setup-dob"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Date of birth (13+)
              </label>
              <input
                id="setup-dob"
                type="date"
                max={getMaxBirthDateIso()}
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className={inputBase}
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="setup-bio"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Short bio (optional)
            </label>
            <textarea
              id="setup-bio"
              rows={2}
              maxLength={MAX_BIO_LENGTH}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Say a little about yourself"
              className={`${inputBase} resize-none`}
            />
            <p className="text-right text-xs text-[var(--text-secondary)] tabular-nums">
              {bio.length}/{MAX_BIO_LENGTH}
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="submit"
              disabled={saving || uploading || usernameStatus === 'taken' || usernameStatus === 'checking'}
              className="btn-primary-glow w-full min-h-[48px] rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-55 cursor-pointer"
            >
              {saving ? 'Saving profile...' : 'Continue to Chats'}
            </button>

            <button
              type="button"
              disabled={saving || usernameStatus === 'taken' || usernameStatus === 'checking'}
              onClick={() => void finishSetup(true)}
              className="w-full min-h-[44px] rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              Skip for now
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
