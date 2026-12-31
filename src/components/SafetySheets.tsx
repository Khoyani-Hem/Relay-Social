import { useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  type User,
} from 'firebase/auth';
import { AlertTriangle, CheckCircle2, Flag, ShieldBan, Trash2, X } from 'lucide-react';
import { googleProvider } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import type { PeerInfo, ReportReason } from '../types/chat';
import { MAX_REPORT_DETAILS_LENGTH } from '../utils/validation';

interface SheetWrapperProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function SheetWrapper({ title, onClose, children }: SheetWrapperProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-[var(--border-subtle)] mx-auto mt-3" />
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[var(--border-subtle)]">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-bubble-in)] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 pb-safe">{children}</div>
      </div>
    </div>
  );
}

interface BlockSheetProps {
  peer: PeerInfo;
  isBlocked: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function BlockUserSheet({ peer, isBlocked, onConfirm, onClose }: BlockSheetProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useAutoDismissState('');

  const handleConfirm = async () => {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch {
      setError('Could not update block status. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetWrapper title={isBlocked ? `Unblock ${peer.displayName}?` : `Block ${peer.displayName}?`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-bubble-in)] text-[var(--text-primary)]">
            <ShieldBan className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {isBlocked
              ? `${peer.displayName} (@${peer.username}) will be able to message you again and start new chats with you.`
              : `${peer.displayName} (@${peer.username}) will no longer be able to send you messages. They will not be notified that you blocked them.`}
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`flex-1 min-h-[46px] rounded-xl px-4 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60 cursor-pointer ${
              isBlocked
                ? 'btn-primary-glow'
                : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {busy ? 'Saving...' : isBlocked ? 'Unblock user' : 'Block user'}
          </button>
        </div>
      </div>
    </SheetWrapper>
  );
}

const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'spam', label: 'Spam or unwanted messages' },
  { value: 'harassment', label: 'Harassment or abusive behavior' },
  { value: 'impersonation', label: 'Impersonation or fake account' },
  { value: 'inappropriate_content', label: 'Inappropriate content' },
  { value: 'other', label: 'Other safety concern' },
];

interface ReportSheetProps {
  peer: PeerInfo;
  onSubmit: (reason: ReportReason, details: string) => Promise<void>;
  onClose: () => void;
}

export function ReportUserSheet({ peer, onSubmit, onClose }: ReportSheetProps) {
  const [reason, setReason] = useState<ReportReason>('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useAutoDismissState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(reason, details);
      setSubmitted(true);
    } catch {
      setError('Could not submit your report. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <SheetWrapper title="Report submitted" onClose={onClose}>
        <div className="space-y-4 text-center py-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#6366F1]/15 text-[#818CF8]">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              Thanks for letting us know
            </p>
            <p className="text-sm text-[var(--text-secondary)]">
              Your report about {peer.displayName} has been recorded for review. You can also block them to stop messages immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary-glow w-full min-h-[46px] rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
          >
            Done
          </button>
        </div>
      </SheetWrapper>
    );
  }

  return (
    <SheetWrapper title={`Report ${peer.displayName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Flag className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            Reports are private. Choose the reason that best describes the issue with @{peer.username}.
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-[var(--text-secondary)]">
            Reason
          </legend>
          <div className="space-y-1.5">
            {REPORT_REASONS.map((opt) => (
              <label
                key={opt.value}
                className={`flex min-h-[44px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                  reason === opt.value
                    ? 'border-[#6366F1] bg-[#6366F1]/12 text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-bubble-in)]/60'
                }`}
              >
                <input
                  type="radio"
                  name="report-reason"
                  value={opt.value}
                  checked={reason === opt.value}
                  onChange={() => setReason(opt.value)}
                  className="accent-[#6366F1]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <label
            htmlFor="report-details"
            className="block text-xs font-medium text-[var(--text-secondary)]"
          >
            Additional details (optional)
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={MAX_REPORT_DETAILS_LENGTH}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Share brief context to help review this report..."
            className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25 resize-none"
          />
          <p className="text-right text-xs text-[var(--text-secondary)] tabular-nums">
            {details.length}/{MAX_REPORT_DETAILS_LENGTH}
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="flex-1 min-h-[46px] rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Submitting...' : 'Submit report'}
          </button>
        </div>
      </form>
    </SheetWrapper>
  );
}

interface DeleteAccountSheetProps {
  user: User;
  onConfirmDelete: (alsoDeleteMessages: boolean) => Promise<void>;
  onClose: () => void;
}

export function DeleteAccountSheet({
  user,
  onConfirmDelete,
  onClose,
}: DeleteAccountSheetProps) {
  const [confirmText, setConfirmText] = useState('');
  const [alsoDeleteMessages, setAlsoDeleteMessages] = useState(false);
  const [password, setPassword] = useState('');
  const lastSignInMs = user.metadata.lastSignInTime
    ? new Date(user.metadata.lastSignInTime).getTime()
    : 0;
  const sessionLikelyStale = Date.now() - lastSignInMs > 4 * 60 * 1000;
  const [needsReauth, setNeedsReauth] = useState(sessionLikelyStale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useAutoDismissState('');

  const isPasswordUser = user.providerData.some((p) => p.providerId === 'password');
  const isGoogleUser = user.providerData.some((p) => p.providerId === 'google.com');

  const handleDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Type DELETE to confirm permanent account deletion.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      if (needsReauth) {
        if (isGoogleUser) {
          await reauthenticateWithPopup(user, googleProvider);
        } else if (isPasswordUser && user.email) {
          if (!password) {
            setError('Enter your password to confirm your identity.');
            setBusy(false);
            return;
          }
          const cred = EmailAuthProvider.credential(user.email, password);
          await reauthenticateWithCredential(user, cred);
        }
      }
      await onConfirmDelete(alsoDeleteMessages);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/requires-recent-login') {
        setNeedsReauth(true);
        setError(
          isGoogleUser
            ? 'Please verify your Google sign-in and press Delete account again.'
            : 'For your security, enter your current password to finish deleting your account.'
        );
      } else if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setError('Incorrect password. Please try again.');
      } else if (code === 'auth/popup-closed-by-user') {
        setError('Re-authentication popup was closed before completing.');
      } else {
        setError('Could not delete your account. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetWrapper title="Delete account" onClose={onClose}>
      <form onSubmit={handleDelete} className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 text-sm text-[var(--text-secondary)] leading-relaxed">
            <p className="font-medium text-[var(--text-primary)]">
              This action cannot be undone.
            </p>
            <p>
              Your profile, private account record, and block list will be permanently removed, and your name in existing chats will be replaced with &ldquo;Deleted User.&rdquo;
            </p>
          </div>
        </div>

        <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-sm text-[var(--text-primary)] cursor-pointer">
          <input
            type="checkbox"
            checked={alsoDeleteMessages}
            onChange={(e) => setAlsoDeleteMessages(e.target.checked)}
            className="mt-0.5 accent-red-600"
          />
          <span>Also delete messages I sent from my conversations</span>
        </label>

        {needsReauth && isPasswordUser && !isGoogleUser && (
          <div className="space-y-1.5">
            <label
              htmlFor="reauth-password"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Current password
            </label>
            <input
              id="reauth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password to confirm"
              className="w-full min-h-[46px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="delete-confirm"
            className="block text-xs font-medium text-[var(--text-secondary)]"
          >
            Type <span className="font-semibold text-[var(--text-primary)]">DELETE</span> to confirm
          </label>
          <input
            id="delete-confirm"
            type="text"
            autoComplete="off"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            className="w-full min-h-[46px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[46px] rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || confirmText.trim().toUpperCase() !== 'DELETE'}
            className="flex-1 min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Deleting...' : needsReauth ? 'Verify & delete' : 'Delete account'}</span>
          </button>
        </div>
      </form>
    </SheetWrapper>
  );
}

interface DeleteChatSheetProps {
  peer: PeerInfo;
  onConfirmDelete: () => Promise<void>;
  onClose: () => void;
}

export function DeleteChatSheet({ peer, onConfirmDelete, onClose }: DeleteChatSheetProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useAutoDismissState('');

  const handleConfirm = async () => {
    setBusy(true);
    setError('');
    try {
      await onConfirmDelete();
      onClose();
    } catch {
      setError('Could not delete this chat. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetWrapper title="Delete Chat" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-600 dark:text-red-400">
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 text-sm leading-relaxed">
            <p className="text-[var(--text-primary)] font-medium">
              Delete this chat for you? The other person will still be able to see it.
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              This conversation with @{peer.username} will be hidden from your chat list until a new message arrives.
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 min-h-[46px] rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy}
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Deleting...' : 'Delete Chat'}</span>
          </button>
        </div>
      </div>
    </SheetWrapper>
  );
}

