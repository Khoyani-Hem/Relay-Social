import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Trash2, X } from 'lucide-react';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import type { AccountProfile } from '../types/chat';
import { Avatar } from './Avatar';

interface DeleteProfileModalProps {
  targetProfile: AccountProfile;
  onConfirmDelete: (targetProfile: AccountProfile) => Promise<void>;
  onClose: () => void;
}

export function DeleteProfileModal({
  targetProfile,
  onConfirmDelete,
  onClose,
}: DeleteProfileModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useAutoDismissState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, deleting]);

  const handleDelete = async () => {
    setError('');
    setDeleting(true);
    try {
      await onConfirmDelete(targetProfile);
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_PROFILE') {
        setError('You must keep at least 1 profile.');
      } else {
        setError('Could not delete profile. Please try again.');
      }
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-profile-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) {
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
                id="delete-profile-title"
                className="text-base font-semibold text-[#F4F6FA]"
              >
                Delete profile?
              </h2>
              <p className="text-sm font-medium text-[#818CF8] truncate">
                @{targetProfile.username}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            aria-label="Cancel delete"
            className="min-h-[36px] min-w-[36px] -mr-1 -mt-1 inline-flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#F4F6FA] hover:bg-[#222836] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-[#CBD5E1]">
          Delete this profile and its data? This removes the profile from your account and frees its @username.
        </p>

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
            disabled={deleting}
            className="flex-1 min-h-[44px] rounded-xl bg-[#222836] border border-[#2A3142] px-4 text-sm font-medium text-[#F4F6FA] hover:bg-[#2A3142] transition-colors disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={deleting}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {deleting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Deleting...</span>
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete Profile</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
