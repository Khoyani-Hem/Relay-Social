import type { User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  db,
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
  storage,
} from '../firebase';
import type {
  AccountProfile,
  Chat,
  ChatMessage,
  FollowEdge,
  MessageType,
  PeerInfo,
  PendingSignupData,
  PublicUser,
  ReportReason,
} from '../types/chat';
import {
  deriveDefaultUsername,
  getChatId,
  getSortedParticipants,
  isValidAvatarPhoto,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_FILE_URL_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_MIME_TYPE_LENGTH,
  MAX_PHOTO_DATA_URL_LENGTH,
  MAX_PHOTO_URL_LENGTH,
  MAX_REPORT_DETAILS_LENGTH,
  MAX_USERNAME_LENGTH,
  sanitizeDisplayFileName,
  sanitizeStorageFileName,
  validateUsername,
} from '../utils/validation';

function sanitizePhotoForFirestore(photoURL: string): string {
  const trimmed = photoURL.trim();
  if (!trimmed || !isValidAvatarPhoto(trimmed)) return '';
  if (trimmed.startsWith('https://')) {
    return trimmed.slice(0, MAX_PHOTO_URL_LENGTH);
  }
  return trimmed.slice(0, MAX_PHOTO_DATA_URL_LENGTH);
}

/**
 * Checks whether a @username is valid and unclaimed in `/usernames/{username}`.
 * Returns true if available, false if taken.
 */
export async function checkUsernameAvailability(
  rawUsername: string,
  currentUid?: string
): Promise<{ available: boolean; error: string | null }> {
  const normalized = rawUsername.trim().toLowerCase();
  const formatError = validateUsername(normalized);
  if (formatError) {
    return { available: false, error: formatError };
  }

  try {
    const snap = await getDoc(doc(db, 'usernames', normalized));
    if (!snap.exists()) {
      return { available: true, error: null };
    }
    const ownerUid = (snap.data() as { uid?: string }).uid;
    if (currentUid && ownerUid === currentUid) {
      return { available: true, error: null };
    }
    return { available: false, error: 'That username is already taken.' };
  } catch (error) {
    console.error('Username availability check error:', error);
    return { available: false, error: 'Could not check availability right now.' };
  }
}

async function ensureFreshVerifiedToken(user: User): Promise<void> {
  if (!user.emailVerified) return;
  try {
    const tokenResult = await user.getIdTokenResult();
    if (tokenResult.claims.email_verified !== true) {
      await user.getIdToken(true);
    }
  } catch {
    // Best-effort refresh; proceed and let Firestore report any auth/network error
  }
}

async function pickAvailableFallbackUsername(email: string | null, uid: string): Promise<string> {
  const base = deriveDefaultUsername(email, uid);
  const firstCheck = await checkUsernameAvailability(base, uid);
  if (firstCheck.available) return base;

  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = `${Math.floor(1000 + Math.random() * 8999)}`;
    const prefix = base.slice(0, MAX_USERNAME_LENGTH - suffix.length - 1).replace(/\.+$/, '');
    const alt = `${prefix}_${suffix}`.slice(0, MAX_USERNAME_LENGTH);
    const check = await checkUsernameAvailability(alt, uid);
    if (check.available && !validateUsername(alt)) {
      return alt;
    }
  }

  return `user_${uid.slice(0, 8).toLowerCase().replace(/[^a-z0-9]/g, '0')}_${Math.floor(1000 + Math.random() * 8999)}`.slice(
    0,
    MAX_USERNAME_LENGTH
  );
}

async function readUsernameClaimOwner(
  username: string,
  currentUid: string
): Promise<'missing' | 'mine' | 'other'> {
  const snap = await getDoc(doc(db, 'usernames', username));
  if (!snap.exists()) return 'missing';
  const ownerUid = (snap.data() as { uid?: string }).uid;
  return ownerUid === currentUid ? 'mine' : 'other';
}

export async function ensureUserProfile(
  user: User,
  pending?: PendingSignupData
): Promise<PublicUser> {
  await ensureFreshVerifiedToken(user);

  const publicRef = doc(db, 'publicUsers', user.uid);
  const privateRef = doc(db, 'userPrivate', user.uid);

  let existingPublic: PublicUser | null = null;
  try {
    const snap = await getDoc(publicRef);
    if (snap.exists()) {
      existingPublic = snap.data() as PublicUser;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `publicUsers/${user.uid}`);
  }

  if (existingPublic) {
    // Backfill private doc or onboardingCompleted if migrating from an older record
    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email: (user.email || `${user.uid}@unknown.local`).slice(0, 254),
          dateOfBirth: pending?.dateOfBirth || '',
          accountStatus: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `userPrivate/${user.uid}`);
    }

    if (typeof existingPublic.onboardingCompleted !== 'boolean') {
      const migrated: PublicUser = {
        ...existingPublic,
        onboardingCompleted: true,
      };
      try {
        const claimSnap = await getDoc(doc(db, 'usernames', existingPublic.username));
        if (!claimSnap.exists()) {
          await setDoc(doc(db, 'usernames', existingPublic.username), {
            username: existingPublic.username,
            uid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
        await updateDoc(publicRef, {
          onboardingCompleted: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `publicUsers/${user.uid}`);
      }
      return migrated;
    }

    return existingPublic;
  }

  const rawName = (
    pending?.displayName?.trim() ||
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'User'
  ).slice(0, MAX_DISPLAY_NAME_LENGTH) || 'User';
  const displayNameLower = rawName.toLowerCase().slice(0, MAX_DISPLAY_NAME_LENGTH) || 'user';

  const safePhoto =
    pending?.photoURL !== undefined
      ? sanitizePhotoForFirestore(pending.photoURL)
      : user.photoURL
        ? sanitizePhotoForFirestore(user.photoURL)
        : '';
  const initialBio = (pending?.bio || '').trim().slice(0, MAX_BIO_LENGTH);
  const completedOnboarding = Boolean(pending?.finishOnboarding);

  let privateExists = false;
  try {
    const privSnap = await getDoc(privateRef);
    privateExists = privSnap.exists();
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.GET, `userPrivate/${user.uid}`);
    }
  }

  const resolveUsername = async (forceFallback: boolean): Promise<{ username: string; alreadyOwned: boolean }> => {
    const candidate = !forceFallback ? pending?.username?.trim().toLowerCase() || '' : '';
    const initial =
      candidate && validateUsername(candidate) === null
        ? candidate
        : await pickAvailableFallbackUsername(user.email, user.uid);

    try {
      const claimOwner = await readUsernameClaimOwner(initial, user.uid);
      if (claimOwner === 'missing') {
        return { username: initial, alreadyOwned: false };
      }
      if (claimOwner === 'mine') {
        return { username: initial, alreadyOwned: true };
      }
    } catch {
      // Fall through to pick a fresh fallback handle
    }

    const fallback = await pickAvailableFallbackUsername(user.email, user.uid);
    try {
      const fallbackOwner = await readUsernameClaimOwner(fallback, user.uid);
      if (fallbackOwner === 'mine') {
        return { username: fallback, alreadyOwned: true };
      }
      if (fallbackOwner === 'missing') {
        return { username: fallback, alreadyOwned: false };
      }
    } catch {
      // Proceed with fallback
    }
    return { username: fallback, alreadyOwned: false };
  };

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { username: chosenUsername, alreadyOwned } = await resolveUsername(attempt > 0);
    const newPublicData = {
      uid: user.uid,
      ownerUid: user.uid,
      displayName: rawName,
      displayNameLower,
      username: chosenUsername,
      bio: initialBio,
      photoURL: safePhoto,
      searchable: true,
      onboardingCompleted: completedOnboarding,
      followersCount: 0,
      followingCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      if (!alreadyOwned) {
        // Only create the username claim if this user does not already own it
        // (allow update is intentionally false on /usernames/{username}).
        batch.set(doc(db, 'usernames', chosenUsername), {
          username: chosenUsername,
          uid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      batch.set(publicRef, newPublicData);
      if (!privateExists) {
        batch.set(privateRef, {
          uid: user.uid,
          email: (user.email || `${user.uid}@unknown.local`).slice(0, 254),
          dateOfBirth: pending?.dateOfBirth || '',
          accountStatus: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      return {
        uid: user.uid,
        ownerUid: user.uid,
        displayName: rawName,
        displayNameLower,
        username: chosenUsername,
        bio: initialBio,
        photoURL: safePhoto,
        searchable: true,
        onboardingCompleted: completedOnboarding,
        followersCount: 0,
        followingCount: 0,
        createdAt: null,
        updatedAt: null,
      };
    } catch (error) {
      lastError = error;

      // Another tab or concurrent call may have just created the profile.
      try {
        const recheck = await getDoc(publicRef);
        if (recheck.exists()) {
          return recheck.data() as PublicUser;
        }
      } catch {
        // Continue to token refresh / retry handling
      }

      if (attempt === 0 && isPermissionDeniedError(error)) {
        try {
          await user.getIdToken(true);
        } catch {
          // Ignore refresh error and retry username check
        }
        continue;
      }
      break;
    }
  }

  handleFirestoreError(lastError, OperationType.WRITE, `publicUsers/${user.uid}`);
}

export async function getUserPrivateRecord(
  uid: string
): Promise<{ dateOfBirth: string; activeProfileId?: string } | null> {
  try {
    const snap = await getDoc(doc(db, 'userPrivate', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { dateOfBirth?: string; activeProfileId?: string };
    return {
      dateOfBirth: data.dateOfBirth || '',
      activeProfileId: data.activeProfileId,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) return null;
    handleFirestoreError(error, OperationType.GET, `userPrivate/${uid}`);
  }
}

export const MAX_PROFILES_PER_ACCOUNT = 3;

export async function ensurePrimaryAccountProfile(
  uid: string,
  publicProfile: PublicUser
): Promise<string> {
  const primaryRef = doc(db, 'users', uid, 'profiles', uid);
  const privateRef = doc(db, 'userPrivate', uid);
  try {
    const [primarySnap, privSnap] = await Promise.all([
      getDoc(primaryRef),
      getDoc(privateRef),
    ]);

    const currentActiveId = privSnap.exists()
      ? ((privSnap.data() as { activeProfileId?: string }).activeProfileId || uid)
      : uid;

    if (!primarySnap.exists()) {
      const batch = writeBatch(db);
      batch.set(primaryRef, {
        profileId: uid,
        ownerUid: uid,
        displayName: publicProfile.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
        displayNameLower: publicProfile.displayNameLower.slice(0, MAX_DISPLAY_NAME_LENGTH),
        username: publicProfile.username.slice(0, MAX_USERNAME_LENGTH),
        bio: (publicProfile.bio || '').slice(0, MAX_BIO_LENGTH),
        photoURL: sanitizePhotoForFirestore(publicProfile.photoURL || ''),
        searchable: Boolean(publicProfile.searchable),
        followersCount: Math.max(0, publicProfile.followersCount ?? 0),
        followingCount: Math.max(0, publicProfile.followingCount ?? 0),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (privSnap.exists() && !(privSnap.data() as { activeProfileId?: string }).activeProfileId) {
        batch.update(privateRef, {
          activeProfileId: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return uid;
    }

    return currentActiveId;
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/profiles/${uid}`);
    }
    return uid;
  }
}

export async function getOrBackfillProfilePublicUser(
  ownerUid: string,
  profileId: string
): Promise<PublicUser | null> {
  const publicRef = doc(db, 'publicUsers', profileId);
  try {
    const publicSnap = await getDoc(publicRef);
    if (publicSnap.exists()) {
      const data = publicSnap.data() as PublicUser;
      return {
        ...data,
        uid: profileId,
        ownerUid: data.ownerUid || ownerUid,
      };
    }

    const accountProfileRef = doc(db, 'users', ownerUid, 'profiles', profileId);
    const accountProfileSnap = await getDoc(accountProfileRef);
    if (!accountProfileSnap.exists()) {
      return null;
    }

    const ap = accountProfileSnap.data() as AccountProfile;
    const displayName = ap.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH) || 'User';
    const displayNameLower = displayName.toLowerCase().slice(0, MAX_DISPLAY_NAME_LENGTH);
    const username = ap.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
    const bio = (ap.bio || '').trim().slice(0, MAX_BIO_LENGTH);
    const photoURL = sanitizePhotoForFirestore(ap.photoURL || '');
    const searchable = Boolean(ap.searchable);

    await setDoc(publicRef, {
      uid: profileId,
      ownerUid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      onboardingCompleted: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: profileId,
      ownerUid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      onboardingCompleted: true,
      createdAt: ap.createdAt,
      updatedAt: null,
    };
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.GET, `publicUsers/${profileId}`);
    }
    return null;
  }
}

export async function createSecondaryProfile(
  uid: string,
  params: {
    displayName: string;
    username: string;
    bio: string;
    photoURL?: string;
    searchable?: boolean;
    hasPin?: boolean;
    profilePinHash?: string;
  },
  currentProfileCount: number
): Promise<AccountProfile> {
  if (currentProfileCount >= MAX_PROFILES_PER_ACCOUNT) {
    throw new Error('MAX_PROFILES_REACHED');
  }

  const displayName = params.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const displayNameLower = displayName.toLowerCase().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const username = params.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
  const bio = params.bio.trim().slice(0, MAX_BIO_LENGTH);
  const photoURL = sanitizePhotoForFirestore(params.photoURL || '');
  const searchable = params.searchable ?? true;
  const hasPin = Boolean(params.hasPin && params.profilePinHash);
  const profilePinHash = hasPin ? params.profilePinHash! : '';

  const profileRef = doc(collection(db, 'users', uid, 'profiles'));
  const usernameRef = doc(db, 'usernames', username);
  const publicProfileRef = doc(db, 'publicUsers', profileRef.id);

  try {
    const batch = writeBatch(db);
    batch.set(usernameRef, {
      username,
      uid,
      createdAt: serverTimestamp(),
    });
    batch.set(profileRef, {
      profileId: profileRef.id,
      ownerUid: uid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      hasPin,
      profilePinHash,
      followersCount: 0,
      followingCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // Each secondary profile gets its own isolated publicUsers/{profileId} directory entry
    // PIN hash is strictly omitted from publicUsers
    batch.set(publicProfileRef, {
      uid: profileRef.id,
      ownerUid: uid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      onboardingCompleted: true,
      followersCount: 0,
      followingCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      profileId: profileRef.id,
      ownerUid: uid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      hasPin,
      profilePinHash,
      followersCount: 0,
      followingCount: 0,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('USERNAME_TAKEN');
    }
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/profiles`);
  }
}

export async function setProfilePin(
  ownerUid: string,
  profileId: string,
  profilePinHash: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'profiles', profileId), {
      hasPin: true,
      profilePinHash,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${ownerUid}/profiles/${profileId}`);
  }
}

export async function removeProfilePin(
  ownerUid: string,
  profileId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'profiles', profileId), {
      hasPin: false,
      profilePinHash: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${ownerUid}/profiles/${profileId}`);
  }
}

export async function deleteAccountProfile(
  ownerUid: string,
  targetProfile: AccountProfile,
  allProfiles: AccountProfile[],
  activeProfileId: string
): Promise<{ switchedToProfile: PublicUser | null; switchedToProfileId: string | null }> {
  const remaining = allProfiles.filter((p) => p.profileId !== targetProfile.profileId);
  if (remaining.length === 0) {
    throw new Error('LAST_PROFILE');
  }

  const deletingActive = targetProfile.profileId === activeProfileId;
  const fallbackProfile = deletingActive ? remaining[0] : null;
  let fallbackPublicData: PublicUser | null = null;
  let fallbackPublicExists = false;

  try {
    if (fallbackProfile) {
      const fallbackPublicSnap = await getDoc(doc(db, 'publicUsers', fallbackProfile.profileId));
      if (fallbackPublicSnap.exists()) {
        fallbackPublicExists = true;
        const data = fallbackPublicSnap.data() as PublicUser;
        fallbackPublicData = {
          ...data,
          uid: fallbackProfile.profileId,
          ownerUid: data.ownerUid || ownerUid,
        };
      }
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', ownerUid, 'profiles', targetProfile.profileId));
    batch.delete(doc(db, 'publicUsers', targetProfile.profileId));
    if (targetProfile.username) {
      batch.delete(doc(db, 'usernames', targetProfile.username));
    }

    if (fallbackProfile) {
      batch.update(doc(db, 'userPrivate', ownerUid), {
        activeProfileId: fallbackProfile.profileId,
        updatedAt: serverTimestamp(),
      });

      if (!fallbackPublicExists) {
        const displayName = fallbackProfile.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH) || 'User';
        const displayNameLower = displayName.toLowerCase().slice(0, MAX_DISPLAY_NAME_LENGTH);
        const username = fallbackProfile.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
        const bio = (fallbackProfile.bio || '').trim().slice(0, MAX_BIO_LENGTH);
        const photoURL = sanitizePhotoForFirestore(fallbackProfile.photoURL || '');
        const searchable = Boolean(fallbackProfile.searchable);

        batch.set(doc(db, 'publicUsers', fallbackProfile.profileId), {
          uid: fallbackProfile.profileId,
          ownerUid,
          displayName,
          displayNameLower,
          username,
          bio,
          photoURL,
          searchable,
          onboardingCompleted: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        fallbackPublicData = {
          uid: fallbackProfile.profileId,
          ownerUid,
          displayName,
          displayNameLower,
          username,
          bio,
          photoURL,
          searchable,
          onboardingCompleted: true,
          createdAt: fallbackProfile.createdAt,
          updatedAt: null,
        };
      }
    }

    await batch.commit();

    return {
      switchedToProfile: fallbackPublicData,
      switchedToProfileId: fallbackProfile ? fallbackProfile.profileId : null,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `users/${ownerUid}/profiles/${targetProfile.profileId}`
    );
  }
}

export async function switchActiveProfile(
  ownerUid: string,
  targetProfile: AccountProfile
): Promise<PublicUser> {
  const targetId = targetProfile.profileId;
  const displayName = targetProfile.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const displayNameLower = displayName.toLowerCase().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const username = targetProfile.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
  const bio = (targetProfile.bio || '').trim().slice(0, MAX_BIO_LENGTH);
  const photoURL = sanitizePhotoForFirestore(targetProfile.photoURL || '');
  const searchable = Boolean(targetProfile.searchable);

  try {
    const publicRef = doc(db, 'publicUsers', targetId);
    const existingPublicSnap = await getDoc(publicRef);

    const batch = writeBatch(db);
    // Only change activeProfileId — never overwrite publicUsers/{ownerUid} or other profiles' chats
    batch.update(doc(db, 'userPrivate', ownerUid), {
      activeProfileId: targetId,
      updatedAt: serverTimestamp(),
    });

    if (!existingPublicSnap.exists()) {
      batch.set(publicRef, {
        uid: targetId,
        ownerUid,
        displayName,
        displayNameLower,
        username,
        bio,
        photoURL,
        searchable,
        onboardingCompleted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    if (existingPublicSnap.exists()) {
      const existingData = existingPublicSnap.data() as PublicUser;
      return {
        ...existingData,
        uid: targetId,
        ownerUid: existingData.ownerUid || ownerUid,
      };
    }

    return {
      uid: targetId,
      ownerUid,
      displayName,
      displayNameLower,
      username,
      bio,
      photoURL,
      searchable,
      onboardingCompleted: true,
      createdAt: targetProfile.createdAt,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `userPrivate/${ownerUid}`);
  }
}

export async function completeOnboardingProfile(params: {
  uid: string;
  currentUsername: string;
  username: string;
  displayName: string;
  bio: string;
  photoURL: string;
  dateOfBirth?: string;
}): Promise<Partial<PublicUser>> {
  const nextUsername = params.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
  const nextDisplayName = params.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const nextBio = params.bio.trim().slice(0, MAX_BIO_LENGTH);
  const nextPhoto = sanitizePhotoForFirestore(params.photoURL);

  const usernameChanged = nextUsername !== params.currentUsername;

  const batch = writeBatch(db);
  if (usernameChanged) {
    batch.delete(doc(db, 'usernames', params.currentUsername));
    batch.set(doc(db, 'usernames', nextUsername), {
      username: nextUsername,
      uid: params.uid,
      createdAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'publicUsers', params.uid), {
    displayName: nextDisplayName,
    displayNameLower: nextDisplayName.toLowerCase(),
    username: nextUsername,
    bio: nextBio,
    photoURL: nextPhoto,
    onboardingCompleted: true,
    updatedAt: serverTimestamp(),
  });

  if (params.dateOfBirth !== undefined && params.dateOfBirth !== '') {
    batch.update(doc(db, 'userPrivate', params.uid), {
      dateOfBirth: params.dateOfBirth,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('USERNAME_TAKEN');
    }
    handleFirestoreError(error, OperationType.UPDATE, `publicUsers/${params.uid}`);
  }

  return {
    displayName: nextDisplayName,
    displayNameLower: nextDisplayName.toLowerCase(),
    username: nextUsername,
    bio: nextBio,
    photoURL: nextPhoto,
    onboardingCompleted: true,
  };
}

export async function updateUserProfile(
  ownerUid: string,
  currentUsername: string,
  updates: {
    displayName: string;
    username: string;
    bio: string;
    photoURL: string;
    searchable: boolean;
  },
  existingChats: Chat[],
  activeProfileId?: string
): Promise<void> {
  const displayName = updates.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const username = updates.username.trim().toLowerCase().slice(0, MAX_USERNAME_LENGTH);
  const bio = updates.bio.trim().slice(0, MAX_BIO_LENGTH);
  const photoURL = sanitizePhotoForFirestore(updates.photoURL);
  const usernameChanged = username !== currentUsername;
  const targetProfileId = activeProfileId || ownerUid;

  const publicRef = doc(db, 'publicUsers', targetProfileId);
  const accountProfileRef = doc(db, 'users', ownerUid, 'profiles', targetProfileId);
  try {
    const [publicSnap, accountProfileSnap] = await Promise.all([
      getDoc(publicRef),
      getDoc(accountProfileRef),
    ]);
    const batch = writeBatch(db);
    if (usernameChanged) {
      batch.delete(doc(db, 'usernames', currentUsername));
      batch.set(doc(db, 'usernames', username), {
        username,
        uid: ownerUid,
        createdAt: serverTimestamp(),
      });
    }

    if (publicSnap.exists()) {
      batch.update(publicRef, {
        displayName,
        displayNameLower: displayName.toLowerCase(),
        username,
        bio,
        photoURL,
        searchable: updates.searchable,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(publicRef, {
        uid: targetProfileId,
        ownerUid,
        displayName,
        displayNameLower: displayName.toLowerCase(),
        username,
        bio,
        photoURL,
        searchable: updates.searchable,
        onboardingCompleted: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (accountProfileSnap.exists()) {
      batch.update(accountProfileRef, {
        displayName,
        displayNameLower: displayName.toLowerCase(),
        username,
        bio,
        photoURL,
        searchable: updates.searchable,
        updatedAt: serverTimestamp(),
      });
    }

    // Only sync chats belonging strictly to targetProfileId
    for (const chat of existingChats.slice(0, 40)) {
      const chatRef = doc(db, 'chats', chat.chatId);
      if (chat.participantA === targetProfileId) {
        batch.update(chatRef, {
          participantAName: displayName,
          participantAUsername: username,
          participantAPhoto: photoURL,
          updatedAt: serverTimestamp(),
        });
      } else if (chat.participantB === targetProfileId) {
        batch.update(chatRef, {
          participantBName: displayName,
          participantBUsername: username,
          participantBPhoto: photoURL,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('USERNAME_TAKEN');
    }
    handleFirestoreError(error, OperationType.UPDATE, `publicUsers/${targetProfileId}`);
  }
}

export async function searchDirectoryUsers(
  searchTerm: string,
  activeProfileId: string,
  ownProfileIds?: Set<string>
): Promise<PublicUser[]> {
  try {
    const q = query(
      collection(db, 'publicUsers'),
      where('searchable', '==', true),
      limit(25)
    );
    const snap = await getDocs(q);
    const allUsers = snap.docs
      .map((d) => d.data() as PublicUser)
      .filter((u) => u.uid !== activeProfileId && !(ownProfileIds?.has(u.uid)));

    const needle = searchTerm.trim().toLowerCase().replace(/^@/, '');
    if (!needle) {
      return allUsers.sort((a, b) => a.displayNameLower.localeCompare(b.displayNameLower));
    }

    return allUsers
      .filter(
        (u) =>
          u.username.includes(needle) ||
          u.displayNameLower.includes(needle) ||
          u.bio.toLowerCase().includes(needle)
      )
      .sort((a, b) => {
        const aStarts =
          a.username.startsWith(needle) || a.displayNameLower.startsWith(needle) ? 0 : 1;
        const bStarts =
          b.username.startsWith(needle) || b.displayNameLower.startsWith(needle) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.displayNameLower.localeCompare(b.displayNameLower);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publicUsers');
  }
}

export async function startOrOpenChat(
  me: PublicUser,
  peer: PublicUser,
  myOwnerUid: string
): Promise<string> {
  const [participantA, participantB] = getSortedParticipants(me.uid, peer.uid);
  const chatId = getChatId(me.uid, peer.uid);
  const chatRef = doc(db, 'chats', chatId);

  try {
    const existing = await getDoc(chatRef);
    if (existing.exists()) {
      return chatId;
    }
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.GET, `chats/${chatId}`);
    }
  }

  const userA = me.uid === participantA ? me : peer;
  const userB = me.uid === participantB ? me : peer;
  const ownerA = me.uid === participantA ? myOwnerUid : (peer.ownerUid || peer.uid);
  const ownerB = me.uid === participantB ? myOwnerUid : (peer.ownerUid || peer.uid);

  try {
    await setDoc(chatRef, {
      chatId,
      participants: [participantA, participantB],
      participantA,
      participantB,
      participantAOwner: ownerA,
      participantBOwner: ownerB,
      participantOwners: [ownerA, ownerB],
      participantAName: userA.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
      participantAUsername: userA.username.slice(0, MAX_USERNAME_LENGTH),
      participantAPhoto: sanitizePhotoForFirestore(userA.photoURL),
      participantBName: userB.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
      participantBUsername: userB.username.slice(0, MAX_USERNAME_LENGTH),
      participantBPhoto: sanitizePhotoForFirestore(userB.photoURL),
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      readAtByA: serverTimestamp(),
      readAtByB: null,
      unreadCountA: 0,
      unreadCountB: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('BLOCKED_OR_UNAVAILABLE');
    }
    handleFirestoreError(error, OperationType.CREATE, `chats/${chatId}`);
  }

  return chatId;
}

export async function sendMessage(
  chat: Chat,
  senderProfileId: string,
  rawText: string,
  receiverProfileId?: string
): Promise<void> {
  const text = rawText.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!text) return;

  const messageRef = doc(collection(db, 'chats', chat.chatId, 'messages'));
  const chatRef = doc(db, 'chats', chat.chatId);
  const amA = chat.participantA === senderProfileId;
  const receiverId = receiverProfileId || (amA ? chat.participantB : chat.participantA);

  const batch = writeBatch(db);
  batch.set(messageRef, {
    messageId: messageRef.id,
    chatId: chat.chatId,
    senderId: senderProfileId,
    receiverId,
    type: 'text' satisfies MessageType,
    text,
    status: 'sent',
    isSeen: false,
    createdAt: serverTimestamp(),
    readAt: null,
  });

  if (amA) {
    batch.update(chatRef, {
      lastMessageText: text,
      lastMessageSenderId: senderProfileId,
      lastMessageAt: serverTimestamp(),
      readAtByA: serverTimestamp(),
      unreadCountA: 0,
      unreadCountB: increment(1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(chatRef, {
      lastMessageText: text,
      lastMessageSenderId: senderProfileId,
      lastMessageAt: serverTimestamp(),
      readAtByB: serverTimestamp(),
      unreadCountB: 0,
      unreadCountA: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('BLOCKED_SEND');
    }
    handleFirestoreError(error, OperationType.WRITE, `chats/${chat.chatId}/messages`);
  }
}

export async function sendAttachmentMessage(params: {
  chat: Chat;
  senderUid: string;
  receiverId?: string;
  file: File;
  kind: 'image' | 'file';
  caption?: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const { chat, senderUid, receiverId: explicitReceiverId, file, kind, caption = '', onProgress } = params;
  if (file.size <= 0 || file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const displayFileName = sanitizeDisplayFileName(file.name);
  const storageFileName = sanitizeStorageFileName(file.name);
  const path = `chats/${chat.chatId}/${Date.now()}_${storageFileName}`;
  const mimeType = (file.type || 'application/octet-stream').slice(0, MAX_MIME_TYPE_LENGTH);
  const objectRef = storageRef(storage, path);

  let downloadUrl = '';
  try {
    const uploadTask = uploadBytesResumable(objectRef, file, {
      contentType: mimeType,
      customMetadata: {
        originalName: displayFileName,
        senderId: senderUid,
      },
    });

    downloadUrl = await new Promise<string>((resolve, reject) => {
      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            onProgress?.(pct);
          }
        },
        (error) => reject(error),
        async () => {
          try {
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            resolve(url);
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'storage/unauthorized') {
      throw new Error('STORAGE_UNAUTHORIZED');
    }
    if (code === 'storage/quota-exceeded') {
      throw new Error('STORAGE_QUOTA_EXCEEDED');
    }
    throw new Error('UPLOAD_FAILED');
  }

  const safeUrl = downloadUrl.slice(0, MAX_FILE_URL_LENGTH);
  const safeCaption = caption.trim().slice(0, MAX_MESSAGE_LENGTH);
  const lastMessagePreview =
    kind === 'image'
      ? 'Photo'
      : `File: ${displayFileName}`.slice(0, MAX_MESSAGE_LENGTH);

  const messageRef = doc(collection(db, 'chats', chat.chatId, 'messages'));
  const chatRef = doc(db, 'chats', chat.chatId);
  const amA = chat.participantA === senderUid;
  const receiverId = explicitReceiverId || (amA ? chat.participantB : chat.participantA);

  const batch = writeBatch(db);
  batch.set(messageRef, {
    messageId: messageRef.id,
    chatId: chat.chatId,
    senderId: senderUid,
    receiverId,
    type: kind satisfies MessageType,
    text: safeCaption,
    fileUrl: safeUrl,
    fileName: displayFileName,
    fileSize: Math.round(file.size),
    mimeType,
    status: 'sent',
    isSeen: false,
    createdAt: serverTimestamp(),
    readAt: null,
  });

  if (amA) {
    batch.update(chatRef, {
      lastMessageText: lastMessagePreview,
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      readAtByA: serverTimestamp(),
      unreadCountA: 0,
      unreadCountB: increment(1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(chatRef, {
      lastMessageText: lastMessagePreview,
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      readAtByB: serverTimestamp(),
      unreadCountB: 0,
      unreadCountA: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    // Clean up orphaned Storage upload if Firestore write fails
    void deleteObject(objectRef).catch(() => {});
    if (isPermissionDeniedError(error)) {
      throw new Error('BLOCKED_SEND');
    }
    handleFirestoreError(error, OperationType.WRITE, `chats/${chat.chatId}/messages`);
  }
}

export async function sendAudioMessage(params: {
  chat: Chat;
  senderUid: string;
  receiverId?: string;
  blob: Blob;
  durationSeconds: number;
  mimeType: string;
  extension: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const { chat, senderUid, receiverId: explicitReceiverId, blob, durationSeconds, mimeType, extension, onProgress } = params;
  if (blob.size <= 0 || blob.size > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }

  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const safeMime = (mimeType || 'audio/webm').slice(0, MAX_MIME_TYPE_LENGTH);
  const safeDuration = Math.max(1, Math.min(180, Math.round(durationSeconds)));
  const path = `chats/${chat.chatId}/${Date.now()}_voice.${safeExt}`;
  const objectRef = storageRef(storage, path);

  let downloadUrl = '';
  try {
    const uploadTask = uploadBytesResumable(objectRef, blob, {
      contentType: safeMime,
      customMetadata: {
        kind: 'voice',
        senderId: senderUid,
        duration: String(safeDuration),
      },
    });

    downloadUrl = await new Promise<string>((resolve, reject) => {
      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            onProgress?.(pct);
          }
        },
        (error) => reject(error),
        async () => {
          try {
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            resolve(url);
          } catch (err) {
            reject(err);
          }
        }
      );
    });
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (code === 'storage/unauthorized') {
      throw new Error('STORAGE_UNAUTHORIZED');
    }
    if (code === 'storage/quota-exceeded') {
      throw new Error('STORAGE_QUOTA_EXCEEDED');
    }
    throw new Error('UPLOAD_FAILED');
  }

  const safeUrl = downloadUrl.slice(0, MAX_FILE_URL_LENGTH);
  const messageRef = doc(collection(db, 'chats', chat.chatId, 'messages'));
  const chatRef = doc(db, 'chats', chat.chatId);
  const amA = chat.participantA === senderUid;
  const receiverId = explicitReceiverId || (amA ? chat.participantB : chat.participantA);

  const batch = writeBatch(db);
  batch.set(messageRef, {
    messageId: messageRef.id,
    chatId: chat.chatId,
    senderId: senderUid,
    receiverId,
    type: 'audio' satisfies MessageType,
    text: '',
    fileUrl: safeUrl,
    duration: safeDuration,
    mimeType: safeMime,
    status: 'sent',
    isSeen: false,
    createdAt: serverTimestamp(),
    readAt: null,
  });

  if (amA) {
    batch.update(chatRef, {
      lastMessageText: 'Voice message',
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      readAtByA: serverTimestamp(),
      unreadCountA: 0,
      unreadCountB: increment(1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(chatRef, {
      lastMessageText: 'Voice message',
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      readAtByB: serverTimestamp(),
      unreadCountB: 0,
      unreadCountA: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    void deleteObject(objectRef).catch(() => {});
    if (isPermissionDeniedError(error)) {
      throw new Error('BLOCKED_SEND');
    }
    handleFirestoreError(error, OperationType.WRITE, `chats/${chat.chatId}/messages`);
  }
}

export async function markMessagesDelivered(
  chatId: string,
  sentPeerMessages: ChatMessage[]
): Promise<void> {
  const candidates = sentPeerMessages
    .filter((m) => (!m.status || m.status === 'sent') && !m.isSeen && !m.hasPendingWrites)
    .slice(0, 40);
  if (candidates.length === 0) return;

  const batch = writeBatch(db);
  for (const msg of candidates) {
    const msgRef = doc(db, 'chats', chatId, 'messages', msg.messageId);
    batch.update(msgRef, { status: 'delivered' });
  }

  try {
    await batch.commit();
  } catch (error) {
    // Ignore benign races where another tab already marked a message seen or deleted it.
    if (!isPermissionDeniedError(error)) {
      const code = (error as { code?: string }).code;
      if (code !== 'failed-precondition' && code !== 'not-found') {
        handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}/messages`);
      }
    }
  }
}

export async function markIncomingChatMessagesDelivered(
  chatId: string,
  myUid: string
): Promise<void> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'chats', chatId, 'messages'),
        orderBy('createdAt', 'desc'),
        limit(30)
      )
    );
    const pending = snap.docs
      .map((d) => d.data() as ChatMessage)
      .filter(
        (m) =>
          m.senderId !== myUid &&
          !m.isSeen &&
          (!m.status || m.status === 'sent')
      );
    if (pending.length > 0) {
      await markMessagesDelivered(chatId, pending);
    }
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.LIST, `chats/${chatId}/messages`);
    }
  }
}

export async function markChatAsRead(
  chat: Chat,
  myUid: string,
  unreadPeerMessages: ChatMessage[]
): Promise<void> {
  const amA = chat.participantA === myUid;
  const myUnread = amA ? chat.unreadCountA : chat.unreadCountB;
  if (myUnread === 0 && unreadPeerMessages.length === 0) return;

  const batch = writeBatch(db);
  const chatRef = doc(db, 'chats', chat.chatId);

  if (amA) {
    batch.update(chatRef, {
      readAtByA: serverTimestamp(),
      unreadCountA: 0,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(chatRef, {
      readAtByB: serverTimestamp(),
      unreadCountB: 0,
      updatedAt: serverTimestamp(),
    });
  }

  for (const msg of unreadPeerMessages.slice(0, 40)) {
    const msgRef = doc(db, 'chats', chat.chatId, 'messages', msg.messageId);
    batch.update(msgRef, { status: 'seen', isSeen: true, readAt: serverTimestamp() });
  }

  try {
    await batch.commit();
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      const code = (error as { code?: string }).code;
      if (code !== 'failed-precondition' && code !== 'not-found') {
        handleFirestoreError(error, OperationType.UPDATE, `chats/${chat.chatId}`);
      }
    }
  }
}

export async function deleteOwnMessage(
  chatId: string,
  messageId: string,
  fileUrl?: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'chats', chatId, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `chats/${chatId}/messages/${messageId}`);
  }
  if (fileUrl && fileUrl.startsWith('https://')) {
    void deleteObject(storageRef(storage, fileUrl)).catch(() => {
      // Best-effort Storage cleanup; ignore missing/unauthorized errors
    });
  }
}

export async function deleteMessageForMe(
  chatId: string,
  messageId: string,
  profileId: string
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]+$/.test(profileId)) return;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      deletedFor: arrayUnion(profileId),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export const EDIT_MESSAGE_WINDOW_MS = 48 * 60 * 60 * 1000;

export async function editMessage(
  chatId: string,
  messageId: string,
  rawText: string
): Promise<void> {
  const text = rawText.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!text) return;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      text,
      isEdited: true,
      editedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('EDIT_WINDOW_EXPIRED');
    }
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}/messages/${messageId}`);
  }
}

export async function deleteChatForMe(
  chatId: string,
  profileId: string
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]+$/.test(profileId)) return;
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      deletedBy: arrayUnion(profileId),
      [`clearedAt.${profileId}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function blockUser(blockerId: string, peer: PeerInfo): Promise<void> {
  const blockRef = doc(db, 'users', blockerId, 'blocks', peer.uid);
  try {
    await setDoc(blockRef, {
      blockerId,
      blockedUserId: peer.uid,
      blockedDisplayName: peer.displayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
      blockedUsername: peer.username.slice(0, MAX_USERNAME_LENGTH),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${blockerId}/blocks/${peer.uid}`);
  }
}

export async function unblockUser(blockerId: string, blockedUserId: string): Promise<void> {
  const blockRef = doc(db, 'users', blockerId, 'blocks', blockedUserId);
  try {
    await deleteDoc(blockRef);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `users/${blockerId}/blocks/${blockedUserId}`
    );
  }
}

export async function getPublicUserProfile(profileId: string): Promise<PublicUser | null> {
  if (!profileId || !/^[a-zA-Z0-9_-]+$/.test(profileId)) return null;
  try {
    const snap = await getDoc(doc(db, 'publicUsers', profileId));
    if (!snap.exists()) return null;
    const data = snap.data() as PublicUser;
    return {
      ...data,
      uid: data.uid || profileId,
      ownerUid: data.ownerUid || profileId,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) return null;
    handleFirestoreError(error, OperationType.GET, `publicUsers/${profileId}`);
  }
}

export async function getFollowCounts(
  profileId: string
): Promise<{ followersCount: number; followingCount: number }> {
  if (!profileId || !/^[a-zA-Z0-9_-]+$/.test(profileId)) {
    return { followersCount: 0, followingCount: 0 };
  }
  try {
    const [followersSnap, followingSnap] = await Promise.all([
      getCountFromServer(collection(db, 'profiles', profileId, 'followers')),
      getCountFromServer(collection(db, 'profiles', profileId, 'following')),
    ]);
    return {
      followersCount: followersSnap.data().count,
      followingCount: followingSnap.data().count,
    };
  } catch {
    return { followersCount: 0, followingCount: 0 };
  }
}

export async function getFollowListProfiles(
  profileId: string,
  kind: 'followers' | 'following'
): Promise<PublicUser[]> {
  if (!profileId || !/^[a-zA-Z0-9_-]+$/.test(profileId)) return [];
  const path = `profiles/${profileId}/${kind}`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    const edges = snap.docs
      .map((d) => d.data() as FollowEdge)
      .filter((e) => Boolean(e.profileId))
      .sort((a, b) => {
        const ta = a.createdAt ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });

    if (edges.length === 0) return [];

    const fetched = await Promise.all(
      edges.map((edge) => getPublicUserProfile(edge.profileId).catch(() => null))
    );
    return fetched.filter((u): u is PublicUser => u !== null);
  } catch (error) {
    if (isPermissionDeniedError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

type FollowBatchMode = 'all' | 'public-and-own' | 'edges-only';

function isFallbackableFollowError(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  return (
    code === 'not-found' ||
    code === 'permission-denied' ||
    code === 'failed-precondition'
  );
}

export async function sendFollowRequest(params: {
  senderProfile: PublicUser;
  activeProfileId: string;
  myOwnerUid: string;
  targetProfileId: string;
  targetOwnerUid: string;
}): Promise<boolean> {
  const { senderProfile, activeProfileId, myOwnerUid, targetProfileId, targetOwnerUid } = params;
  if (!activeProfileId || !targetProfileId || activeProfileId === targetProfileId) {
    return false;
  }

  const followerEdgeRef = doc(db, 'profiles', targetProfileId, 'followers', activeProfileId);
  const requestRef = doc(db, 'profiles', targetProfileId, 'followRequests', activeProfileId);
  const sentRef = doc(db, 'profiles', activeProfileId, 'sentFollowRequests', targetProfileId);

  try {
    const [followerSnap, requestSnap] = await Promise.all([
      getDoc(followerEdgeRef),
      getDoc(requestRef),
    ]);
    if (followerSnap.exists() || requestSnap.exists()) {
      return false;
    }

    const safeFullName =
      (senderProfile.displayName || senderProfile.username || 'Relay User')
        .trim()
        .slice(0, MAX_DISPLAY_NAME_LENGTH) || 'Relay User';
    const safeUsername = (senderProfile.username || '')
      .trim()
      .toLowerCase()
      .slice(0, MAX_USERNAME_LENGTH);
    const rawPhoto = senderProfile.photoURL || '';
    const safePhoto =
      rawPhoto.length <= MAX_PHOTO_DATA_URL_LENGTH &&
      (rawPhoto === '' ||
        (rawPhoto.length <= MAX_PHOTO_URL_LENGTH && rawPhoto.startsWith('https://')) ||
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawPhoto))
        ? rawPhoto
        : '';

    const batch = writeBatch(db);
    batch.set(requestRef, {
      fromProfileId: activeProfileId,
      fromOwnerUid: myOwnerUid,
      fullName: safeFullName,
      username: safeUsername,
      photoUrl: safePhoto,
      createdAt: serverTimestamp(),
    });
    batch.set(sentRef, {
      targetProfileId,
      targetOwnerUid: targetOwnerUid || targetProfileId,
      fromProfileId: activeProfileId,
      fromOwnerUid: myOwnerUid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `profiles/${targetProfileId}/followRequests/${activeProfileId}`
    );
  }
}

export async function cancelFollowRequest(params: {
  activeProfileId: string;
  targetProfileId: string;
}): Promise<boolean> {
  const { activeProfileId, targetProfileId } = params;
  if (!activeProfileId || !targetProfileId || activeProfileId === targetProfileId) {
    return false;
  }

  const requestRef = doc(db, 'profiles', targetProfileId, 'followRequests', activeProfileId);
  const sentRef = doc(db, 'profiles', activeProfileId, 'sentFollowRequests', targetProfileId);

  try {
    const [requestSnap, sentSnap] = await Promise.all([
      getDoc(requestRef),
      getDoc(sentRef),
    ]);
    if (!requestSnap.exists() && !sentSnap.exists()) {
      return false;
    }

    const batch = writeBatch(db);
    batch.delete(requestRef);
    batch.delete(sentRef);

    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `profiles/${targetProfileId}/followRequests/${activeProfileId}`
    );
  }
}

export async function acceptFollowRequest(params: {
  activeProfileId: string;
  myOwnerUid: string;
  senderProfileId: string;
  senderOwnerUid: string;
}): Promise<boolean> {
  const { activeProfileId, myOwnerUid, senderProfileId, senderOwnerUid } = params;
  if (!activeProfileId || !senderProfileId || activeProfileId === senderProfileId) {
    return false;
  }

  const requestRef = doc(db, 'profiles', activeProfileId, 'followRequests', senderProfileId);
  const sentRef = doc(db, 'profiles', senderProfileId, 'sentFollowRequests', activeProfileId);
  const followerEdgeRef = doc(db, 'profiles', activeProfileId, 'followers', senderProfileId);
  const followingEdgeRef = doc(db, 'profiles', senderProfileId, 'following', activeProfileId);

  const [requestSnap, existingFollowerSnap] = await Promise.all([
    getDoc(requestRef),
    getDoc(followerEdgeRef),
  ]);
  if (!requestSnap.exists()) {
    return false;
  }

  const resolvedSenderOwnerUid =
    (requestSnap.data() as { fromOwnerUid?: string })?.fromOwnerUid || senderOwnerUid;

  // If somehow already a follower, just clean up the stale request without double-incrementing
  if (existingFollowerSnap.exists()) {
    const cleanupBatch = writeBatch(db);
    cleanupBatch.delete(requestRef);
    cleanupBatch.delete(sentRef);
    await cleanupBatch.commit();
    return false;
  }

  const commitAcceptBatch = async (mode: FollowBatchMode) => {
    const batch = writeBatch(db);
    batch.delete(requestRef);
    batch.delete(sentRef);
    batch.set(followerEdgeRef, {
      profileId: senderProfileId,
      ownerUid: resolvedSenderOwnerUid,
      createdAt: serverTimestamp(),
    });
    batch.set(followingEdgeRef, {
      profileId: activeProfileId,
      ownerUid: resolvedSenderOwnerUid,
      createdAt: serverTimestamp(),
    });

    if (mode === 'all') {
      batch.update(doc(db, 'users', resolvedSenderOwnerUid, 'profiles', senderProfileId), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    if (mode === 'all' || mode === 'public-and-own') {
      batch.update(doc(db, 'users', myOwnerUid, 'profiles', activeProfileId), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicUsers', activeProfileId), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicUsers', senderProfileId), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  };

  const modes: FollowBatchMode[] = ['all', 'public-and-own', 'edges-only'];
  let lastError: unknown = null;

  for (let i = 0; i < modes.length; i++) {
    const mode = modes[i];
    try {
      await commitAcceptBatch(mode);
      return true;
    } catch (error) {
      lastError = error;
      if (i < modes.length - 1 && isFallbackableFollowError(error)) {
        continue;
      }
      break;
    }
  }

  handleFirestoreError(
    lastError,
    OperationType.WRITE,
    `profiles/${activeProfileId}/followers/${senderProfileId}`
  );
}

export async function declineFollowRequest(params: {
  activeProfileId: string;
  senderProfileId: string;
}): Promise<boolean> {
  const { activeProfileId, senderProfileId } = params;
  if (!activeProfileId || !senderProfileId || activeProfileId === senderProfileId) {
    return false;
  }

  const requestRef = doc(db, 'profiles', activeProfileId, 'followRequests', senderProfileId);
  const sentRef = doc(db, 'profiles', senderProfileId, 'sentFollowRequests', activeProfileId);

  const requestSnap = await getDoc(requestRef);
  if (!requestSnap.exists()) {
    return false;
  }

  const batch = writeBatch(db);
  batch.delete(requestRef);
  batch.delete(sentRef);

  try {
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `profiles/${activeProfileId}/followRequests/${senderProfileId}`
    );
  }
}

export async function unfollowProfile(params: {
  activeProfileId: string;
  myOwnerUid: string;
  targetProfileId: string;
  targetOwnerUid: string;
}): Promise<boolean> {
  const { activeProfileId, myOwnerUid, targetProfileId, targetOwnerUid } = params;
  if (!activeProfileId || !targetProfileId || activeProfileId === targetProfileId) {
    return false;
  }

  const followerEdgeRef = doc(db, 'profiles', targetProfileId, 'followers', activeProfileId);
  const followingEdgeRef = doc(db, 'profiles', activeProfileId, 'following', targetProfileId);

  const [followerSnap, followingSnap] = await Promise.all([
    getDoc(followerEdgeRef),
    getDoc(followingEdgeRef),
  ]);
  if (!followingSnap.exists() && !followerSnap.exists()) {
    return false;
  }

  const commitUnfollowBatch = async (mode: FollowBatchMode) => {
    const batch = writeBatch(db);
    batch.delete(followerEdgeRef);
    batch.delete(followingEdgeRef);

    if (mode === 'all') {
      batch.update(doc(db, 'users', targetOwnerUid, 'profiles', targetProfileId), {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }

    if (mode === 'all' || mode === 'public-and-own') {
      batch.update(doc(db, 'users', myOwnerUid, 'profiles', activeProfileId), {
        followingCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicUsers', targetProfileId), {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicUsers', activeProfileId), {
        followingCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  };

  const modes: FollowBatchMode[] = ['all', 'public-and-own', 'edges-only'];
  let lastError: unknown = null;

  for (let i = 0; i < modes.length; i++) {
    const mode = modes[i];
    try {
      await commitUnfollowBatch(mode);
      return true;
    } catch (error) {
      lastError = error;
      if (i < modes.length - 1 && isFallbackableFollowError(error)) {
        continue;
      }
      break;
    }
  }

  handleFirestoreError(
    lastError,
    OperationType.DELETE,
    `profiles/${targetProfileId}/followers/${activeProfileId}`
  );
}

export async function submitReport(params: {
  reporterId: string;
  reportedUserId: string;
  chatId: string;
  reason: ReportReason;
  details: string;
}): Promise<void> {
  const reportRef = doc(collection(db, 'reports'));
  try {
    await setDoc(reportRef, {
      reportId: reportRef.id,
      reporterId: params.reporterId,
      reportedUserId: params.reportedUserId,
      chatId: params.chatId,
      reason: params.reason,
      details: params.details.trim().slice(0, MAX_REPORT_DETAILS_LENGTH),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'reports');
  }
}

export async function deleteAccountData(
  ownerUid: string,
  username: string,
  chats: Chat[],
  alsoDeleteMessages: boolean
): Promise<void> {
  try {
    const blocksSnap = await getDocs(
      query(collection(db, 'users', ownerUid, 'blocks'), where('blockerId', '==', ownerUid), limit(100))
    );
    if (!blocksSnap.empty) {
      const blocksBatch = writeBatch(db);
      blocksSnap.docs.forEach((d) => blocksBatch.delete(d.ref));
      await blocksBatch.commit();
    }

    const profilesSnap = await getDocs(
      query(collection(db, 'users', ownerUid, 'profiles'), where('ownerUid', '==', ownerUid), limit(10))
    );
    const ownedProfiles = profilesSnap.docs.map((d) => d.data() as AccountProfile);
    const ownedProfileIds = new Set<string>([
      ownerUid,
      ...ownedProfiles.map((p) => p.profileId),
    ]);

    for (const chat of chats.slice(0, 40)) {
      if (alsoDeleteMessages) {
        const msgsSnap = await getDocs(
          query(collection(db, 'chats', chat.chatId, 'messages'), limit(100))
        );
        const ownMsgs = msgsSnap.docs.filter((d) =>
          ownedProfileIds.has((d.data() as ChatMessage).senderId)
        );
        if (ownMsgs.length > 0) {
          const msgBatch = writeBatch(db);
          ownMsgs.forEach((m) => msgBatch.delete(m.ref));
          await msgBatch.commit();
        }
      }

      const chatRef = doc(db, 'chats', chat.chatId);
      if (ownedProfileIds.has(chat.participantA)) {
        await updateDoc(chatRef, {
          participantAName: 'Deleted User',
          participantAUsername: 'deleted',
          participantAPhoto: '',
          updatedAt: serverTimestamp(),
        });
      } else if (ownedProfileIds.has(chat.participantB)) {
        await updateDoc(chatRef, {
          participantBName: 'Deleted User',
          participantBUsername: 'deleted',
          participantBPhoto: '',
          updatedAt: serverTimestamp(),
        });
      }
    }

    const deletedUsernames = new Set<string>();
    const profileBatch = writeBatch(db);
    if (username) {
      profileBatch.delete(doc(db, 'usernames', username));
      deletedUsernames.add(username);
    }

    for (const p of ownedProfiles) {
      if (p.username && !deletedUsernames.has(p.username)) {
        profileBatch.delete(doc(db, 'usernames', p.username));
        deletedUsernames.add(p.username);
      }
      if (p.profileId !== ownerUid) {
        profileBatch.delete(doc(db, 'publicUsers', p.profileId));
        profileBatch.delete(doc(db, 'users', ownerUid, 'profiles', p.profileId));
      }
    }

    profileBatch.delete(doc(db, 'userPrivate', ownerUid));
    profileBatch.delete(doc(db, 'publicUsers', ownerUid));
    await profileBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${ownerUid}`);
  }
}
