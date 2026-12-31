import type { Timestamp } from 'firebase/firestore';
import type { Chat, PeerInfo } from '../types/chat';

// Constants synced verbatim with firebase-blueprint.json
export const MAX_DISPLAY_NAME_LENGTH = 80;
export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 30;
export const USERNAME_REGEX = /^[a-z0-9_.]+$/;
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const MAX_BIO_LENGTH = 160;
export const MAX_PHOTO_URL_LENGTH = 500;
export const MAX_PHOTO_DATA_URL_LENGTH = 32000;
export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_REPORT_DETAILS_LENGTH = 500;
export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_FILE_NAME_LENGTH = 255;
export const MAX_FILE_URL_LENGTH = 2048;
export const MAX_MIME_TYPE_LENGTH = 128;
export const MIN_AGE_YEARS = 13;

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

export const ALLOWED_FILE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'csv',
  'zip',
  'json',
  'md',
]);

export const ALLOWED_FILE_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'application/json',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

export const CHAT_ATTACHMENT_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.txt',
  '.csv',
  '.zip',
  '.json',
  '.md',
].join(',');

export function getSortedParticipants(uid1: string, uid2: string): [string, string] {
  return uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
}

export function getChatId(uid1: string, uid2: string): string {
  const [a, b] = getSortedParticipants(uid1, uid2);
  return `${a}_${b}`;
}

export function getPeerFromChat(chat: Chat, myUid: string): PeerInfo {
  if (chat.participantA === myUid) {
    return {
      uid: chat.participantB,
      displayName: chat.participantBName,
      username: chat.participantBUsername,
      photoURL: chat.participantBPhoto,
    };
  }
  return {
    uid: chat.participantA,
    displayName: chat.participantAName,
    username: chat.participantAUsername,
    photoURL: chat.participantAPhoto,
  };
}

export function getMyUnreadCount(chat: Chat, myUid: string): number {
  return chat.participantA === myUid ? chat.unreadCountA : chat.unreadCountB;
}

export function getPeerReadAt(chat: Chat, myUid: string): Timestamp | null {
  return chat.participantA === myUid ? chat.readAtByB : chat.readAtByA;
}

export function sanitizeUsername(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/\.{2,}/g, '.');
  return cleaned.slice(0, MAX_USERNAME_LENGTH);
}

export function deriveDefaultUsername(email: string | null, uid: string): string {
  const prefix = email ? email.split('@')[0] : 'user';
  let candidate = sanitizeUsername(prefix).replace(/^\.+|\.+$/g, '');
  if (candidate.length < MIN_USERNAME_LENGTH) {
    candidate = `user_${uid.slice(0, 6).toLowerCase()}`.replace(/[^a-z0-9_]/g, '0');
  }
  const suffix = uid.slice(-4).toLowerCase().replace(/[^a-z0-9]/g, '0');
  const maxPrefix = MAX_USERNAME_LENGTH - suffix.length - 1;
  const trimmedPrefix = candidate.slice(0, maxPrefix).replace(/\.+$/, '');
  return `${trimmedPrefix}_${suffix}`.slice(0, MAX_USERNAME_LENGTH);
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim().toLowerCase();
  if (trimmed.length < MIN_USERNAME_LENGTH) {
    return `Username must be at least ${MIN_USERNAME_LENGTH} characters.`;
  }
  if (trimmed.length > MAX_USERNAME_LENGTH) {
    return `Username must be ${MAX_USERNAME_LENGTH} characters or fewer.`;
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return 'Use only lowercase letters, numbers, underscores, and periods.';
  }
  if (trimmed.startsWith('.') || trimmed.endsWith('.')) {
    return 'Username cannot start or end with a period.';
  }
  if (trimmed.includes('..')) {
    return 'Username cannot contain consecutive periods.';
  }
  return null;
}

export function validateDisplayName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return 'Full name is required.';
  }
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    return `Full name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`;
  }
  return null;
}

export function calculateAgeYears(dobIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobIso)) return null;
  const [y, m, d] = dobIso.split('-').map(Number);
  const birth = new Date(y, m - 1, d);
  if (
    birth.getFullYear() !== y ||
    birth.getMonth() !== m - 1 ||
    birth.getDate() !== d
  ) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age -= 1;
  }
  return age;
}

export function validateDateOfBirth(dobIso: string): string | null {
  if (!dobIso) {
    return 'Date of birth is required.';
  }
  const age = calculateAgeYears(dobIso);
  if (age === null) {
    return 'Please enter a valid date of birth.';
  }
  if (age < 0 || age > 120) {
    return 'Please enter a valid date of birth.';
  }
  if (age < MIN_AGE_YEARS) {
    return `You must be at least ${MIN_AGE_YEARS} years old to create an account.`;
  }
  return null;
}

export function getMaxBirthDateIso(): string {
  const today = new Date();
  const maxYear = today.getFullYear() - MIN_AGE_YEARS;
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${maxYear}-${month}-${day}`;
}

export function isValidAvatarPhoto(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === '') return true;
  if (trimmed.length <= MAX_PHOTO_URL_LENGTH && trimmed.startsWith('https://')) {
    return true;
  }
  if (
    trimmed.length <= MAX_PHOTO_DATA_URL_LENGTH &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPG, PNG, or WebP image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be smaller than 10 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file.'));
    image.src = dataUrl;
  });

  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;

  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not process image in this browser.');
  }
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  let output = canvas.toDataURL('image/jpeg', 0.78);
  if (output.length > MAX_PHOTO_DATA_URL_LENGTH) {
    output = canvas.toDataURL('image/jpeg', 0.55);
  }
  if (output.length > MAX_PHOTO_DATA_URL_LENGTH) {
    throw new Error('Image is still too large after compression. Try a simpler photo.');
  }
  return output;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AVATAR_TONES = [
  'bg-[#6366F1] text-white',
  'bg-indigo-700 text-white',
  'bg-slate-600 text-white',
  'bg-violet-600 text-white',
  'bg-blue-700 text-white',
  'bg-zinc-600 text-white',
];

export function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

export function formatChatTimestamp(ts: Timestamp | null): string {
  if (!ts) return '';
  const date = ts.toDate();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 86400000);

  if (date >= startOfToday) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (date >= startOfYesterday) {
    return 'Yesterday';
  }
  const diffDays = Math.floor((startOfToday.getTime() - date.getTime()) / 86400000);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatMessageTime(ts: Timestamp | null): string {
  if (!ts) return 'Sending';
  return ts.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDateDivider(ts: Timestamp | null): string {
  if (!ts) return 'Today';
  const date = ts.toDate();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 86400000);

  if (date >= startOfToday) return 'Today';
  if (date >= startOfYesterday) return 'Yesterday';
  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function isSameCalendarDay(a: Timestamp | null, b: Timestamp | null): boolean {
  if (!a || !b) return false;
  const da = a.toDate();
  const db = b.toDate();
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function sanitizeStorageFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'file';
  const cleaned = base.replace(/[^\w.\-() ]+/g, '_').replace(/\s+/g, '_').trim();
  return (cleaned || 'file').slice(0, 120);
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = (rawName.split(/[\\/]/).pop() || 'file').trim();
  return (base || 'file').slice(0, MAX_FILE_NAME_LENGTH);
}

export function isChatImageFile(file: File): boolean {
  if (ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    return true;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'webp';
}

export function validateChatAttachment(file: File): {
  valid: boolean;
  kind: 'image' | 'file';
  error: string | null;
} {
  const isImage = isChatImageFile(file);
  if (file.size <= 0) {
    return { valid: false, kind: isImage ? 'image' : 'file', error: 'Selected file is empty.' };
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      valid: false,
      kind: isImage ? 'image' : 'file',
      error: 'File is too large. Maximum allowed size is 10 MB.',
    };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.type.toLowerCase();
  const isAllowedImage = ALLOWED_IMAGE_MIME_TYPES.has(mime) || ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);
  const isAllowedDoc =
    ALLOWED_FILE_EXTENSIONS.has(ext) ||
    (mime !== '' && ALLOWED_FILE_MIME_TYPES.has(mime));

  if (!isAllowedImage && !isAllowedDoc) {
    return {
      valid: false,
      kind: 'file',
      error: 'Unsupported file type. Share PNG, JPG, GIF, WebP images or PDF, DOC, DOCX, TXT, ZIP files.',
    };
  }

  return {
    valid: true,
    kind: isAllowedImage ? 'image' : 'file',
    error: null,
  };
}

export async function triggerFileDownload(url: string, fileName?: string): Promise<void> {
  if (!url || !url.startsWith('https://')) return;
  const safeName = sanitizeDisplayFileName(fileName || 'download');
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  } catch {
    // Fallback opens the Storage download URL safely in a new tab if CORS blocks blob fetch
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}

export const MAX_VOICE_DURATION_SECONDS = 120; // 2 minutes max

export function formatAudioDuration(totalSeconds?: number): string {
  if (!totalSeconds || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '0:00';
  }
  const rounded = Math.floor(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getSupportedAudioMimeType(): {
  mimeType: string;
  extension: string;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'audio/webm', extension: 'webm' };
  }
  const candidates: Array<{ mimeType: string; extension: string }> = [
    { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
    { mimeType: 'audio/webm', extension: 'webm' },
    { mimeType: 'audio/mp4', extension: 'mp4' },
    { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
  ];
  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(candidate.mimeType)
    ) {
      return candidate;
    }
  }
  return { mimeType: 'audio/mp4', extension: 'mp4' };
}
