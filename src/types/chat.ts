import type { Timestamp } from 'firebase/firestore';

export type ReportReason =
  | 'spam'
  | 'harassment'
  | 'impersonation'
  | 'inappropriate_content'
  | 'other';

export interface PublicUser {
  uid: string;
  ownerUid?: string;
  displayName: string;
  displayNameLower: string;
  username: string;
  bio: string;
  photoURL: string;
  searchable: boolean;
  onboardingCompleted: boolean;
  followersCount?: number;
  followingCount?: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email: string;
  dateOfBirth: string;
  accountStatus: 'active' | 'deleted';
  activeProfileId?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AccountProfile {
  profileId: string;
  ownerUid: string;
  displayName: string;
  displayNameLower: string;
  username: string;
  bio: string;
  photoURL: string;
  searchable: boolean;
  hasPin?: boolean;
  profilePinHash?: string;
  followersCount?: number;
  followingCount?: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface FollowEdge {
  profileId: string;
  ownerUid: string;
  createdAt: Timestamp | null;
}

export interface FollowRequest {
  fromProfileId: string;
  fromOwnerUid: string;
  fullName: string;
  username: string;
  photoUrl: string;
  createdAt: Timestamp | null;
}

export interface SentFollowRequest {
  targetProfileId: string;
  targetOwnerUid: string;
  fromProfileId: string;
  fromOwnerUid: string;
  createdAt: Timestamp | null;
}

export interface BlockedUser {
  blockerId: string;
  blockedUserId: string;
  blockedDisplayName: string;
  blockedUsername: string;
  createdAt: Timestamp | null;
}

export interface Chat {
  chatId: string;
  participants: [string, string];
  participantA: string;
  participantB: string;
  participantAOwner?: string;
  participantBOwner?: string;
  participantOwners?: [string, string];
  participantAName: string;
  participantAUsername: string;
  participantAPhoto: string;
  participantBName: string;
  participantBUsername: string;
  participantBPhoto: string;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp | null;
  readAtByA: Timestamp | null;
  readAtByB: Timestamp | null;
  unreadCountA: number;
  unreadCountB: number;
  deletedBy?: string[];
  clearedAt?: Record<string, Timestamp | null>;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type MessageStatus = 'sent' | 'delivered' | 'seen';
export type MessageType = 'text' | 'image' | 'file' | 'audio';

export interface ChatMessage {
  messageId: string;
  chatId: string;
  senderId: string;
  receiverId?: string;
  text: string;
  type?: MessageType;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  duration?: number;
  mimeType?: string;
  status?: MessageStatus;
  isSeen: boolean;
  isEdited?: boolean;
  editedAt?: Timestamp | null;
  deletedFor?: string[];
  createdAt: Timestamp | null;
  readAt: Timestamp | null;
  hasPendingWrites?: boolean;
}

export interface PeerInfo {
  uid: string;
  displayName: string;
  username: string;
  photoURL: string;
}

export interface PendingSignupData {
  displayName: string;
  username: string;
  dateOfBirth: string;
  photoURL?: string;
  bio?: string;
  finishOnboarding?: boolean;
}
