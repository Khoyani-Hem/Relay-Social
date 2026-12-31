import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Mail,
  Moon,
  Phone,
  Sun,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import {
  checkUsernameAvailability,
  completeOnboardingProfile,
  getUserPrivateRecord,
} from '../services/chatService';
import type { PendingSignupData, PublicUser } from '../types/chat';
import {
  compressAvatarFile,
  getMaxBirthDateIso,
  isValidAvatarPhoto,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_USERNAME_LENGTH,
  sanitizeUsername,
  validateDateOfBirth,
  validateDisplayName,
  validateUsername,
} from '../utils/validation';
import { Avatar } from './Avatar';
import { RelayLogo } from './RelayLogo';

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

const TOTAL_STEPS = 6;
const WIZARD_BIO_MAX = 150;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SignupWizardProps {
  /** Initial step: 1 for new signup (method choice), 3 for already-verified users completing profile details */
  initialStep: 1 | 3;
  /** Existing profile when completing onboarding for a signed-in verified user (e.g. Google Sign-In) */
  existingProfile?: PublicUser;
  isOnline: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onBackToChoice: () => void;
  onGoToLogin: () => void;
  /** Called when an unverified email/password user finishes Step 6 (proceeds to VerifyEmailScreen) */
  onEmailSignupFinished: (pending: PendingSignupData) => void;
  /** Called when a verified user finishes Step 6 and Firestore save completes (enters Chats List) */
  onOnboardingComplete: (updated: PublicUser) => void;
}

function mapSignupAuthError(code: string): string {
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try logging in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication yet. Enable it in the Firebase Console under Authentication > Sign-in method, or continue with Google.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network connection issue. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return 'Could not create your account. Please check your details and try again.';
  }
}

export function SignupWizard({
  initialStep,
  existingProfile,
  isOnline,
  theme,
  onToggleTheme,
  onBackToChoice,
  onGoToLogin,
  onEmailSignupFinished,
  onOnboardingComplete,
}: SignupWizardProps) {
  const [step, setStep] = useState<WizardStep>(initialStep);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');

  // Step 1 — Auth Method Choice (Email active, Mobile Number disabled Coming Soon)
  const [selectedMethod, setSelectedMethod] = useState<'email' | null>(
    existingProfile ? 'email' : null
  );

  // Step 2 — Email & Password
  const [email, setEmail] = useState(auth.currentUser?.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authAccountCreated, setAuthAccountCreated] = useState(Boolean(existingProfile));
  const [creatingAuth, setCreatingAuth] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);

  // Step 3 — Full Name & Profile Photo
  const [displayName, setDisplayName] = useState(existingProfile?.displayName || '');
  const [photoURL, setPhotoURL] = useState(existingProfile?.photoURL || '');
  const [photoUrlInput, setPhotoUrlInput] = useState(
    existingProfile?.photoURL?.startsWith('https://') ? existingProfile.photoURL : ''
  );
  const [showUrlField, setShowUrlField] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Step 4 — Username
  const [username, setUsername] = useState(existingProfile?.username || '');
  const [usernameStatus, setUsernameStatus] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'invalid'
  >(existingProfile?.username ? 'available' : 'idle');
  const [usernameMessage, setUsernameMessage] = useState(
    existingProfile?.username ? 'Available' : ''
  );

  // Step 5 — Date of Birth
  const [dateOfBirth, setDateOfBirth] = useState('');

  // Step 6 — Short Bio
  const [bio, setBio] = useState((existingProfile?.bio || '').slice(0, WIZARD_BIO_MAX));
  const [finishing, setFinishing] = useState(false);

  const [errorMessage, setErrorMessage] = useAutoDismissState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Pre-fill DOB if an existing verified user already saved it
  useEffect(() => {
    if (!existingProfile) return;
    let cancelled = false;
    void getUserPrivateRecord(existingProfile.uid).then((priv) => {
      if (!cancelled && priv?.dateOfBirth) {
        setDateOfBirth(priv.dateOfBirth);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [existingProfile]);

  // If existingProfile arrives (e.g. after Google Sign-In), sync empty fields and jump to Step 3
  useEffect(() => {
    if (!existingProfile) return;
    setSelectedMethod('email');
    setAuthAccountCreated(true);
    setDisplayName((prev) => prev || existingProfile.displayName);
    setPhotoURL((prev) => prev || existingProfile.photoURL);
    if (existingProfile.photoURL?.startsWith('https://')) {
      setPhotoUrlInput((prev) => prev || existingProfile.photoURL);
    }
    setUsername((prev) => prev || existingProfile.username);
    setBio((prev) => prev || (existingProfile.bio || '').slice(0, WIZARD_BIO_MAX));
    setStep((cur) => (cur < 3 ? 3 : cur));
  }, [existingProfile]);

  // Real-time @username availability check against /usernames/{username}
  useEffect(() => {
    if (step !== 4) return;
    const cleaned = username.trim().toLowerCase();
    if (!cleaned) {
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

    if (existingProfile && cleaned === existingProfile.username) {
      setUsernameStatus('available');
      setUsernameMessage('Available');
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');
    setUsernameMessage('Checking availability...');

    const timer = window.setTimeout(async () => {
      const currentUid = existingProfile?.uid || auth.currentUser?.uid;
      const result = await checkUsernameAvailability(cleaned, currentUid);
      if (cancelled) return;
      if (result.available) {
        setUsernameStatus('available');
        setUsernameMessage('Available');
      } else {
        setUsernameStatus('taken');
        setUsernameMessage(
          result.error && result.error !== 'That username is already taken.'
            ? result.error
            : 'Already taken'
        );
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [step, username, existingProfile]);

  const goToStep = (next: WizardStep, nextDirection: 'forward' | 'backward') => {
    setErrorMessage('');
    setDirection(nextDirection);
    setStep(next);
  };

  const handleBack = () => {
    setErrorMessage('');
    if (step === initialStep) {
      if (existingProfile) {
        void signOut(auth);
      } else {
        onBackToChoice();
      }
      return;
    }
    goToStep((step - 1) as WizardStep, 'backward');
  };

  const handleSwitchEmail = async () => {
    setErrorMessage('');
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out errors and let user re-enter email
    }
    setAuthAccountCreated(false);
    setPassword('');
    setEmail('');
  };

  // Step 1 — Method choice validation (manual selection only)
  const handleMethodNext = (e: FormEvent) => {
    e.preventDefault();
    if (selectedMethod !== 'email') return;
    goToStep(2, 'forward');
  };

  // Step 2 — Email & Password validation & manual account creation
  const trimmedEmail = email.trim();
  const isEmailStepValid =
    authAccountCreated || (EMAIL_REGEX.test(trimmedEmail) && password.length >= 6);

  const handleEmailStepNext = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (authAccountCreated && auth.currentUser) {
      goToStep(3, 'forward');
      return;
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }
    if (!isOnline) {
      setErrorMessage('You appear to be offline. Connect to create your account.');
      return;
    }

    setCreatingAuth(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
      await sendEmailVerification(cred.user).catch(() => undefined);
      setAuthAccountCreated(true);
      goToStep(3, 'forward');
    } catch (error) {
      const code = (error as { code?: string }).code || '';
      setErrorMessage(mapSignupAuthError(code));
    } finally {
      setCreatingAuth(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setErrorMessage('');
    setGoogleSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
      // App.tsx listens via onIdTokenChanged, ensures profile, and opens Step 3 if onboarding is incomplete
    } catch (error) {
      const code = (error as { code?: string }).code || '';
      setErrorMessage(mapSignupAuthError(code));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  // Step 3 — Profile Photo & Full Name validation
  const isProfileStepValid = validateDisplayName(displayName) === null;

  const handlePhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    setUploadingPhoto(true);
    try {
      const compressed = await compressAvatarFile(file);
      setPhotoURL(compressed);
      setPhotoUrlInput('');
      setShowUrlField(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not process that image.');
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleApplyPhotoUrl = () => {
    const trimmed = photoUrlInput.trim();
    if (!trimmed) {
      setPhotoURL('');
      setErrorMessage('');
      return;
    }
    if (!trimmed.startsWith('https://') || !isValidAvatarPhoto(trimmed)) {
      setErrorMessage('Enter a valid https:// image URL (500 characters or fewer).');
      return;
    }
    setErrorMessage('');
    setPhotoURL(trimmed);
  };

  const handleProfileStepNext = (skipPhoto: boolean) => {
    const nameErr = validateDisplayName(displayName);
    if (nameErr) {
      setErrorMessage(nameErr);
      return;
    }
    if (skipPhoto) {
      setPhotoURL('');
      setPhotoUrlInput('');
      setShowUrlField(false);
    }
    goToStep(4, 'forward');
  };

  // Step 4 — Username validation
  const normalizedUsername = username.trim().toLowerCase();
  const isUsernameStepValid =
    validateUsername(normalizedUsername) === null && usernameStatus === 'available';

  const handleUsernameStepNext = (e: FormEvent) => {
    e.preventDefault();
    const err = validateUsername(normalizedUsername);
    if (err) {
      setErrorMessage(err);
      return;
    }
    if (usernameStatus !== 'available') {
      setErrorMessage('Please choose an available username.');
      return;
    }
    goToStep(5, 'forward');
  };

  // Step 5 — Date of Birth validation
  const dobError = dateOfBirth ? validateDateOfBirth(dateOfBirth) : null;
  const isDobStepValid = Boolean(dateOfBirth) && dobError === null;

  const handleDobStepNext = (e: FormEvent) => {
    e.preventDefault();
    const err = validateDateOfBirth(dateOfBirth);
    if (err) {
      setErrorMessage(err);
      return;
    }
    goToStep(6, 'forward');
  };

  // Step 6 — Finish (saves profile & claims username)
  const handleFinish = async (skipBio: boolean) => {
    setErrorMessage('');
    const finalName = displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
    const finalUsername = username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
    const finalBio = skipBio ? '' : bio.trim().slice(0, WIZARD_BIO_MAX);
    const finalPhoto = photoURL;

    setFinishing(true);
    try {
      // Verified user (Google Sign-In or returning verified account): write straight to Firestore
      if (existingProfile && auth.currentUser?.emailVerified) {
        const updatedFields = await completeOnboardingProfile({
          uid: existingProfile.uid,
          currentUsername: existingProfile.username,
          username: finalUsername,
          displayName: finalName,
          bio: finalBio,
          photoURL: finalPhoto,
          dateOfBirth,
        });
        await updateProfile(auth.currentUser, { displayName: finalName }).catch(() => undefined);
        onOnboardingComplete({ ...existingProfile, ...updatedFields });
        return;
      }

      // Unverified email/password user: save Auth displayName and persist full draft until email verification completes
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: finalName }).catch(() => undefined);
      }

      const pending: PendingSignupData = {
        displayName: finalName,
        username: finalUsername,
        dateOfBirth,
        photoURL: finalPhoto,
        bio: finalBio,
        finishOnboarding: true,
      };
      onEmailSignupFinished(pending);
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        setUsernameStatus('taken');
        setUsernameMessage('Already taken');
        setErrorMessage('That username was just claimed. Go back to Step 4 and pick another.');
      } else {
        setErrorMessage('Could not save your profile right now. Please try again.');
      }
    } finally {
      setFinishing(false);
    }
  };

  const progressPercent = (step / TOTAL_STEPS) * 100;
  const slideClass =
    direction === 'forward' ? 'wizard-slide-forward' : 'wizard-slide-backward';

  const inputBase =
    'w-full min-h-[48px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-4 py-2.5 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25 transition-colors';

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col">
      {/* Thin top progress bar */}
      <div
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={TOTAL_STEPS}
        aria-valuenow={step}
        aria-label={`Account setup step ${step} of ${TOTAL_STEPS}`}
        className="fixed top-0 left-0 right-0 z-40 h-1 bg-[var(--border-subtle)]"
      >
        <div
          className="h-full bg-[#6366F1] transition-all duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Compact header */}
      <header className="shrink-0 h-16 px-4 sm:px-6 flex items-center justify-between pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 backdrop-blur-md">
        <button
          type="button"
          onClick={handleBack}
          aria-label="Back"
          className="inline-flex min-h-[44px] items-center gap-1.5 -ml-2 px-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4.5 w-4.5" aria-hidden="true" />
          <span>Back</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
          <span>
            Step {step} of {TOTAL_STEPS}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <RelayLogo className="h-6.5 w-6.5 hidden sm:block" />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Main wizard card */}
      <main className="flex-1 flex items-center justify-center px-5 py-8 sm:py-12">
        <div className="w-full max-w-md rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 sm:p-8 overflow-hidden">
          {!isOnline && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              <WifiOff className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>You appear to be offline. Connect to finish creating your account.</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl bg-red-500/12 border border-red-500/30 px-3.5 py-3 text-sm text-red-700 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div key={step} className={slideClass}>
            {/* Step 1 — Auth Method Choice */}
            {step === 1 && (
              <form onSubmit={handleMethodNext} className="space-y-6" noValidate>
                <div className="space-y-2 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <RelayLogo className="h-7 w-7" />
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Choose how to sign up
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Select a sign-up method below, then tap Next to continue.
                  </p>
                </div>

                <div className="space-y-3">
                  {/* Primary active option: Sign up with Email */}
                  <button
                    type="button"
                    aria-pressed={selectedMethod === 'email'}
                    onClick={() => {
                      setSelectedMethod('email');
                      setErrorMessage('');
                    }}
                    className={`w-full min-h-[60px] flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      selectedMethod === 'email'
                        ? 'bg-[#6366F1]/12 border-[#6366F1] ring-2 ring-[#6366F1]/25'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[#6366F1]/55'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          selectedMethod === 'email'
                            ? 'bg-[#6366F1] text-white'
                            : 'bg-[var(--bg-bubble-in)] text-[#6366F1] dark:text-[#818CF8]'
                        }`}
                      >
                        <Mail className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Sign up with Email
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Create an account with email & password
                        </p>
                      </div>
                    </div>
                    {selectedMethod === 'email' && (
                      <CheckCircle2
                        className="h-5 w-5 shrink-0 text-[#6366F1] dark:text-[#818CF8]"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {/* Secondary disabled option: Sign up with Mobile Number (Coming Soon) */}
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="w-full min-h-[60px] flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-canvas)]/60 border border-[var(--border-subtle)] px-4 py-3.5 text-left opacity-55 cursor-not-allowed"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-bubble-in)] text-[var(--text-secondary)]">
                        <Phone className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                          Sign up with Mobile Number
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Phone verification is not available yet
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] rounded-md px-2 py-1 whitespace-nowrap">
                      Coming Soon
                    </span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={selectedMethod !== 'email' || googleSubmitting}
                  className="btn-primary-glow w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Next</span>
                </button>

                <div className="relative flex items-center gap-3">
                  <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                  <span className="text-xs text-[var(--text-secondary)]">or</span>
                  <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                </div>

                <button
                  type="button"
                  onClick={() => void handleGoogleSignUp()}
                  disabled={googleSubmitting}
                  className="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-4 py-3 text-sm font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <svg className="h-4.5 w-4.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <span>{googleSubmitting ? 'Signing in...' : 'Continue with Google'}</span>
                </button>

                <p className="text-center text-sm text-[var(--text-secondary)]">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={onGoToLogin}
                    className="font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
                  >
                    Log In
                  </button>
                </p>
              </form>
            )}

            {/* Step 2 — Email & Password */}
            {step === 2 && (
              <form onSubmit={handleEmailStepNext} className="space-y-6" noValidate>
                <div className="space-y-2 text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <RelayLogo className="h-7 w-7" />
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Create your account
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Enter your email address and a password to get started.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="wizard-email"
                      className="block text-sm font-medium text-[var(--text-primary)]"
                    >
                      Email address
                    </label>
                    <input
                      id="wizard-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      disabled={authAccountCreated}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMessage) setErrorMessage('');
                      }}
                      placeholder="you@example.com"
                      className={`${inputBase} disabled:opacity-65`}
                    />
                    {authAccountCreated && (
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">
                          Account created for this email
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleSwitchEmail()}
                          className="text-xs font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
                        >
                          Use a different email
                        </button>
                      </div>
                    )}
                  </div>

                  {!authAccountCreated && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="wizard-password"
                        className="block text-sm font-medium text-[var(--text-primary)]"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="wizard-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => {
                            setPassword(e.target.value);
                            if (errorMessage) setErrorMessage('');
                          }}
                          placeholder="Minimum 6 characters"
                          className={`${inputBase} pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-0 top-0 h-full min-w-[46px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4.5 w-4.5" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4.5 w-4.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        At least 6 characters. Secured by Firebase Auth.
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!isEmailStepValid || creatingAuth}
                  className="btn-primary-glow w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {creatingAuth && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{creatingAuth ? 'Creating account...' : 'Next'}</span>
                </button>
              </form>
            )}

            {/* Step 3 — Profile Photo & Full Name */}
            {step === 3 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleProfileStepNext(false);
                }}
                className="space-y-6"
                noValidate
              >
                <div className="space-y-2 text-center">
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Add your name & photo
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Help friends recognize you when they search on Relay.
                  </p>
                </div>

                <div className="flex flex-col items-center gap-3.5">
                  <Avatar
                    name={displayName || 'Relay User'}
                    photoURL={photoURL}
                    seed={existingProfile?.uid || auth.currentUser?.uid || email || 'new'}
                    size="2xl"
                  />

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handlePhotoFileChange(e)}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{uploadingPhoto ? 'Processing...' : 'Upload photo'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowUrlField((prev) => !prev)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Paste URL</span>
                    </button>

                    {photoURL && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoURL('');
                          setPhotoUrlInput('');
                        }}
                        aria-label="Remove photo"
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10 cursor-pointer"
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
                        className={`${inputBase} flex-1 min-h-[42px] text-xs`}
                      />
                      <button
                        type="button"
                        onClick={handleApplyPhotoUrl}
                        className="btn-primary-glow min-h-[42px] rounded-xl px-4 text-xs font-medium cursor-pointer"
                      >
                        Preview
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="wizard-full-name"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Full name
                  </label>
                  <input
                    id="wizard-full-name"
                    type="text"
                    autoComplete="name"
                    maxLength={MAX_DISPLAY_NAME_LENGTH}
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    placeholder="Jordan Patel"
                    className={inputBase}
                  />
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={!isProfileStepValid || uploadingPhoto}
                    className="btn-primary-glow w-full min-h-[50px] rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Next
                  </button>

                  {!photoURL && (
                    <button
                      type="button"
                      disabled={!isProfileStepValid || uploadingPhoto}
                      onClick={() => handleProfileStepNext(true)}
                      className="w-full min-h-[42px] rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Skip photo
                    </button>
                  )}
                </div>
              </form>
            )}

            {/* Step 4 — Choose Username */}
            {step === 4 && (
              <form onSubmit={handleUsernameStepNext} className="space-y-6" noValidate>
                <div className="space-y-2 text-center">
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Choose a username
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Pick a unique @handle so people can find and message you.
                  </p>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="wizard-username"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Username
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px] font-medium text-[var(--text-secondary)]">
                      @
                    </span>
                    <input
                      id="wizard-username"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={MAX_USERNAME_LENGTH}
                      value={username}
                      onChange={(e) => {
                        setUsername(sanitizeUsername(e.target.value));
                        if (errorMessage) setErrorMessage('');
                      }}
                      placeholder="jordan.patel"
                      className={`${inputBase} pl-9 pr-11 ${
                        usernameStatus === 'available'
                          ? 'border-emerald-500 focus:border-emerald-500 focus:ring-emerald-500/20'
                          : usernameStatus === 'taken' || usernameStatus === 'invalid'
                            ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20'
                            : ''
                      }`}
                    />
                    <div className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2">
                      {usernameStatus === 'checking' && (
                        <Loader2
                          className="h-4.5 w-4.5 animate-spin text-[var(--text-secondary)]"
                          aria-hidden="true"
                        />
                      )}
                      {usernameStatus === 'available' && (
                        <CheckCircle2
                          className="h-4.5 w-4.5 text-emerald-500"
                          aria-hidden="true"
                        />
                      )}
                      {(usernameStatus === 'taken' || usernameStatus === 'invalid') && (
                        <AlertCircle
                          className="h-4.5 w-4.5 text-red-500"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>

                  <p
                    className={`text-xs font-medium min-h-[18px] ${
                      usernameStatus === 'available'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : usernameStatus === 'taken' || usernameStatus === 'invalid'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {usernameMessage ||
                      'Lowercase letters, numbers, underscores, and periods only (no spaces).'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={!isUsernameStepValid}
                  className="btn-primary-glow w-full min-h-[50px] rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                </button>
              </form>
            )}

            {/* Step 5 — Date of Birth */}
            {step === 5 && (
              <form onSubmit={handleDobStepNext} className="space-y-6" noValidate>
                <div className="space-y-2 text-center">
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    When is your birthday?
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    You must be at least 13 years old to use Relay. This stays private and is never shown publicly.
                  </p>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="wizard-dob"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Date of birth
                  </label>
                  <input
                    id="wizard-dob"
                    type="date"
                    max={getMaxBirthDateIso()}
                    value={dateOfBirth}
                    onChange={(e) => {
                      setDateOfBirth(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    className={`${inputBase} ${
                      dobError ? 'border-red-500 focus:border-red-500 focus:ring-red-500/20' : ''
                    }`}
                  />
                  {dobError ? (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400">
                      {dobError}
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Stored securely in your private account record.
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!isDobStepValid}
                  className="btn-primary-glow w-full min-h-[50px] rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                </button>
              </form>
            )}

            {/* Step 6 — Short Bio (Optional) */}
            {step === 6 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleFinish(false);
                }}
                className="space-y-6"
                noValidate
              >
                <div className="space-y-2 text-center">
                  <div className="flex justify-center pb-1">
                    <Avatar
                      name={displayName || 'Relay User'}
                      photoURL={photoURL}
                      seed={existingProfile?.uid || auth.currentUser?.uid || email || 'new'}
                      size="xl"
                    />
                  </div>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    Write a short bio
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Optional — tell people a little about you, @{normalizedUsername}.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="wizard-bio"
                    className="block text-sm font-medium text-[var(--text-primary)]"
                  >
                    Bio
                  </label>
                  <textarea
                    id="wizard-bio"
                    rows={3}
                    maxLength={WIZARD_BIO_MAX}
                    value={bio}
                    onChange={(e) => setBio(e.target.value.slice(0, WIZARD_BIO_MAX))}
                    placeholder="Coffee lover, night owl, always down to chat..."
                    className={`${inputBase} resize-none leading-relaxed`}
                  />
                  <p className="text-right text-xs text-[var(--text-secondary)] tabular-nums">
                    {bio.length}/{WIZARD_BIO_MAX}
                  </p>
                </div>

                <div className="space-y-2">
                  <button
                    type="submit"
                    disabled={finishing}
                    className="btn-primary-glow w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-55 cursor-pointer"
                  >
                    {finishing && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {finishing ? 'Saving profile...' : 'Finish & Start Chatting'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={finishing}
                    onClick={() => void handleFinish(true)}
                    className="w-full min-h-[44px] rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors disabled:opacity-45 cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
