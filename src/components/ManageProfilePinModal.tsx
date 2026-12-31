import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Trash2, X } from 'lucide-react';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import { removeProfilePin, setProfilePin } from '../services/chatService';
import type { AccountProfile } from '../types/chat';
import { hashProfilePin, sanitizePinInput, validateProfilePin } from '../utils/profilePin';
import { Avatar } from './Avatar';

interface ManageProfilePinModalProps {
  ownerUid: string;
  targetProfile: AccountProfile;
  onClose: () => void;
}

export function ManageProfilePinModal({
  ownerUid,
  targetProfile,
  onClose,
}: ManageProfilePinModalProps) {
  const hasExistingPin = Boolean(targetProfile.hasPin);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useAutoDismissState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const busy = saving || removing;

  useEffect(() => {
    inputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, busy]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const pinError = validateProfilePin(pin);
    if (pinError) {
      setError(pinError);
      return;
    }

    setSaving(true);
    try {
      const hashed = await hashProfilePin(pin);
      await setProfilePin(ownerUid, targetProfile.profileId, hashed);
      onClose();
    } catch {
      setError('Could not save password. Please try again.');
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    setError('');
    setRemoving(true);
    try {
      await removeProfilePin(ownerUid, targetProfile.profileId);
      onClose();
    } catch {
      setError('Could not remove password. Please try again.');
      setRemoving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-pin-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#161A23] border border-[#2A3142] p-6 text-[#F4F6FA] shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <Avatar
              name={targetProfile.displayName}
              photoURL={targetProfile.photoURL}
              seed={targetProfile.profileId}
              size="lg"
            />
            <div className="min-w-0">
              <h2
                id="manage-pin-title"
                className="text-base font-semibold text-[#F4F6FA] truncate"
              >
                {hasExistingPin ? 'Change / Remove Password' : 'Add Password'}
              </h2>
              <p className="text-sm font-medium text-[#818CF8] truncate">
                @{targetProfile.username}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close password modal"
            className="min-h-[36px] min-w-[36px] -mr-1 -mt-1 inline-flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#F4F6FA] hover:bg-[#222836] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="manage-profile-pin"
              className="block text-xs font-medium text-[#94A3B8]"
            >
              {hasExistingPin ? 'New Password (6–10 digits)' : 'Profile Password (6–10 digits)'}
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="manage-profile-pin"
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                maxLength={10}
                value={pin}
                onChange={(e) => {
                  setPin(sanitizePinInput(e.target.value));
                  if (error) setError('');
                }}
                placeholder="Enter 6–10 numbers"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-[#0D0F14] border border-[#2A3142] px-3.5 pr-11 text-sm tracking-widest text-[#F4F6FA] placeholder:tracking-normal placeholder:text-[#64748B] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F4F6FA] transition-colors cursor-pointer"
              >
                {showPin ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-[#94A3B8]">
              Numbers only, between 6 and 10 digits.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="flex-1 min-h-[44px] rounded-xl bg-[#222836] border border-[#2A3142] px-4 text-sm font-medium text-[#F4F6FA] hover:bg-[#2A3142] transition-colors disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#6366F1] px-4 text-sm font-semibold text-white hover:bg-[#5558E6] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{hasExistingPin ? 'Update Password' : 'Save Password'}</span>
              )}
            </button>
          </div>

          {hasExistingPin && (
            <button
              type="button"
              onClick={() => void handleRemove()}
              disabled={busy}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 text-xs font-semibold text-red-300 hover:bg-red-500/15 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {removing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{removing ? 'Removing...' : 'Remove Password'}</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
