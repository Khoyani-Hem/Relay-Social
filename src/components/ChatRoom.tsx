import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Flag,
  Loader2,
  Mic,
  MoreVertical,
  Paperclip,
  Pencil,
  Phone,
  Send,
  ShieldBan,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useAutoDismissState } from '../hooks/useAutoDismissError';
import {
  blockUser,
  deleteChatForMe,
  deleteMessageForMe,
  deleteOwnMessage,
  EDIT_MESSAGE_WINDOW_MS,
  editMessage,
  markChatAsRead,
  markMessagesDelivered,
  sendAttachmentMessage,
  sendAudioMessage,
  sendMessage,
  submitReport,
  unblockUser,
} from '../services/chatService';
import type { Chat, ChatMessage, MessageStatus, ReportReason } from '../types/chat';
import {
  CHAT_ATTACHMENT_ACCEPT,
  formatAudioDuration,
  formatDateDivider,
  formatFileSize,
  formatMessageTime,
  getPeerFromChat,
  getPeerReadAt,
  getSupportedAudioMimeType,
  isSameCalendarDay,
  MAX_MESSAGE_LENGTH,
  MAX_VOICE_DURATION_SECONDS,
  triggerFileDownload,
  validateChatAttachment,
} from '../utils/validation';
import { Avatar } from './Avatar';
import { CallOverlay } from './CallOverlay';
import { ImageLightbox } from './ImageLightbox';
import { BlockUserSheet, DeleteChatSheet, ReportUserSheet } from './SafetySheets';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

interface SelectedAttachment {
  file: File;
  kind: 'image' | 'file';
  previewUrl: string | null;
}

interface UploadingAttachment {
  id: string;
  fileName: string;
  fileSize: number;
  kind: 'image' | 'file' | 'audio';
  previewUrl: string | null;
  caption: string;
  durationSeconds?: number;
  progress: number;
}

interface ChatRoomProps {
  chat: Chat;
  myUid: string;
  activeProfileId: string;
  ownerUid: string;
  isBlocked: boolean;
  isFollowingPeer?: boolean;
  isPeerRequested?: boolean;
  onFollowPeer?: () => Promise<void>;
  onCancelRequestPeer?: () => Promise<void>;
  isOnline: boolean;
  onOpenPeerProfile?: (
    peerUid: string,
    fallback: { displayName: string; username: string; photoURL: string; ownerUid?: string }
  ) => void;
  onBack: () => void;
}

const LONG_PRESS_DURATION_MS = 1000;
const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

export function ChatRoom({
  chat,
  myUid,
  activeProfileId,
  ownerUid,
  isBlocked,
  isFollowingPeer = true,
  isPeerRequested = false,
  onFollowPeer,
  onCancelRequestPeer,
  isOnline,
  onOpenPeerProfile,
  onBack,
}: ChatRoomProps) {
  const peer = getPeerFromChat(chat, myUid);
  const peerReadAt = getPeerReadAt(chat, myUid);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useAutoDismissState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [deleteChatSheetOpen, setDeleteChatSheetOpen] = useState(false);
  const [blockSheetOpen, setBlockSheetOpen] = useState(false);
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [actionMessage, setActionMessage] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [selectedAttachment, setSelectedAttachment] = useState<SelectedAttachment | null>(null);
  const [uploadingItem, setUploadingItem] = useState<UploadingAttachment | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    fileName?: string;
    caption?: string;
  } | null>(null);
  const [downloadingMsgId, setDownloadingMsgId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [followingPeerBusy, setFollowingPeerBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const lastReadSignatureRef = useRef<string>('');
  const lastDeliveredSignatureRef = useRef<string>('');
  const selectedPreviewRef = useRef<string | null>(null);
  const uploadingPreviewRef = useRef<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartMsRef = useRef<number>(0);
  const recordingIntentRef = useRef<'send' | 'cancel' | null>(null);
  const recordingMimeRef = useRef<{ mimeType: string; extension: string }>({
    mimeType: 'audio/webm',
    extension: 'webm',
  });
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef<boolean>(false);

  selectedPreviewRef.current = selectedAttachment?.previewUrl ?? null;
  uploadingPreviewRef.current = uploadingItem?.previewUrl ?? null;

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const stopMediaStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  const cancelActiveRecording = () => {
    recordingIntentRef.current = 'cancel';
    stopRecordingTimer();
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors during cleanup
      }
    }
    stopMediaStream();
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const startLongPress = (msg: ChatMessage, clientX: number, clientY: number) => {
    cancelLongPress();
    suppressClickRef.current = false;
    pressStartRef.current = { x: clientX, y: clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartRef.current = null;
      suppressClickRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore vibrate errors on unsupported devices
        }
      }
      setActionMessage(msg);
    }, LONG_PRESS_DURATION_MS);
  };

  const moveLongPress = (clientX: number, clientY: number) => {
    if (!pressStartRef.current) return;
    const dx = clientX - pressStartRef.current.x;
    const dy = clientY - pressStartRef.current.y;
    if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_THRESHOLD_PX) {
      cancelLongPress();
    }
  };

  useEffect(() => {
    return () => {
      cancelLongPress();
      cancelActiveRecording();
      if (selectedPreviewRef.current) {
        URL.revokeObjectURL(selectedPreviewRef.current);
      }
      if (uploadingPreviewRef.current) {
        URL.revokeObjectURL(uploadingPreviewRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isFollowingPeer && isRecording) {
      cancelActiveRecording();
    }
  }, [isFollowingPeer, isRecording]);

  // Track tab visibility so backgrounded tabs mark messages delivered, not seen
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Live subscription to the 80 most recent messages
  useEffect(() => {
    cancelLongPress();
    cancelActiveRecording();
    setLoading(true);
    setSendError('');
    setActionMessage(null);
    setEditingMessage(null);
    setCallOpen(false);
    setDeleteChatSheetOpen(false);
    setLightboxImage(null);
    setSelectedAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    lastReadSignatureRef.current = '';
    lastDeliveredSignatureRef.current = '';

    const path = `chats/${chat.chatId}/messages`;
    const messagesQuery = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(80)
    );

    const unsubscribe = onSnapshot(
      messagesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setFromCache(snapshot.metadata.fromCache);
        const list = snapshot.docs
          .map((d) => ({
            ...(d.data() as ChatMessage),
            hasPendingWrites: d.metadata.hasPendingWrites,
          }))
          .reverse();
        setMessages(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [chat.chatId, activeProfileId]);

  // Mark peer messages as seen when chat room is visible, or delivered when tab is hidden
  useEffect(() => {
    if (loading || !isOnline) return;

    if (!isTabVisible) {
      const undeliveredPeerMsgs = messages.filter(
        (m) =>
          m.senderId !== myUid &&
          (!m.status || m.status === 'sent') &&
          !m.isSeen &&
          !m.hasPendingWrites
      );
      if (undeliveredPeerMsgs.length === 0) return;

      const deliveredSig = `${chat.chatId}:${undeliveredPeerMsgs.map((m) => m.messageId).join(',')}`;
      if (lastDeliveredSignatureRef.current === deliveredSig) return;
      lastDeliveredSignatureRef.current = deliveredSig;

      void markMessagesDelivered(chat.chatId, undeliveredPeerMsgs);
      return;
    }

    const unreadPeerMsgs = messages.filter(
      (m) =>
        m.senderId !== myUid &&
        (m.status !== 'seen' || !m.isSeen || m.readAt === null) &&
        !m.hasPendingWrites
    );
    const myUnread = chat.participantA === myUid ? chat.unreadCountA : chat.unreadCountB;

    if (unreadPeerMsgs.length === 0 && myUnread === 0) return;

    const sig = `${chat.chatId}:${myUnread}:${unreadPeerMsgs.map((m) => m.messageId).join(',')}`;
    if (lastReadSignatureRef.current === sig) return;
    lastReadSignatureRef.current = sig;

    void markChatAsRead(chat, myUid, unreadPeerMsgs);
  }, [chat, loading, messages, myUid, isOnline, isTabVisible]);

  // Auto-scroll to latest message or uploading bubble
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, uploadingItem?.id, chat.chatId]);

  // Close overflow menu when clicking outside
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  // Close message action popup on Escape
  useEffect(() => {
    if (!actionMessage) return;
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActionMessage(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [actionMessage]);

  const visibleMessages = useMemo(() => {
    const clearedAtMs = chat.clearedAt?.[activeProfileId]?.toMillis() ?? null;
    return messages.filter((msg) => {
      if (msg.deletedFor?.includes(activeProfileId)) return false;
      if (clearedAtMs !== null && msg.createdAt && msg.createdAt.toMillis() <= clearedAtMs) {
        return false;
      }
      return true;
    });
  }, [messages, chat.clearedAt, activeProfileId]);

  const canEditMessage = (msg: ChatMessage): boolean => {
    if (msg.senderId !== myUid) return false;
    if (msg.type && msg.type !== 'text') return false;
    if (!msg.createdAt) return false;
    return Date.now() - msg.createdAt.toMillis() < EDIT_MESSAGE_WINDOW_MS;
  };

  const resizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  };

  const clearSelectedAttachment = (revoke = true) => {
    setSelectedAttachment((prev) => {
      if (revoke && prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setSendError('');
    const result = validateChatAttachment(file);
    if (!result.valid) {
      setSendError(result.error || 'Unsupported file.');
      return;
    }

    const previewUrl = result.kind === 'image' ? URL.createObjectURL(file) : null;
    setSelectedAttachment((prev) => {
      if (prev?.previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return {
        file,
        kind: result.kind,
        previewUrl,
      };
    });
    textareaRef.current?.focus();
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleStartEdit = (msg: ChatMessage) => {
    setActionMessage(null);
    if (!canEditMessage(msg)) return;
    clearSelectedAttachment(true);
    setEditingMessage(msg);
    setDraft(msg.text);
    setSendError('');
    window.setTimeout(() => {
      textareaRef.current?.focus();
      resizeTextarea();
    }, 0);
  };

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();

    if (editingMessage) {
      if (!trimmed || sending) return;
      if (!canEditMessage(editingMessage)) {
        setSendError('Messages can only be edited within 48 hours.');
        handleCancelEdit();
        return;
      }
      if (trimmed === editingMessage.text) {
        handleCancelEdit();
        return;
      }

      setSendError('');
      setSending(true);
      const targetMessage = editingMessage;
      try {
        await editMessage(chat.chatId, targetMessage.messageId, trimmed);
        handleCancelEdit();
      } catch (error) {
        if (error instanceof Error && error.message === 'EDIT_WINDOW_EXPIRED') {
          setSendError('Messages can only be edited within 48 hours.');
          handleCancelEdit();
        } else {
          setSendError('Could not edit message. Please try again.');
        }
      } finally {
        setSending(false);
        textareaRef.current?.focus();
      }
      return;
    }

    if ((!trimmed && !selectedAttachment) || sending || isBlocked) return;

    setSendError('');
    setSending(true);
    const previousDraft = draft;

    if (selectedAttachment) {
      if (!isOnline) {
        setSendError('You are offline. Connect to the internet to send images or files.');
        setSending(false);
        return;
      }

      const attachmentToSend = selectedAttachment;
      const uploadId = `upload_${Date.now()}`;
      setSelectedAttachment(null);
      setDraft('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      setUploadingItem({
        id: uploadId,
        fileName: attachmentToSend.file.name,
        fileSize: attachmentToSend.file.size,
        kind: attachmentToSend.kind,
        previewUrl: attachmentToSend.previewUrl,
        caption: trimmed,
        progress: 0,
      });

      try {
        await sendAttachmentMessage({
          chat,
          senderUid: activeProfileId,
          receiverId: peer.uid,
          file: attachmentToSend.file,
          kind: attachmentToSend.kind,
          caption: trimmed,
          onProgress: (percent) => {
            setUploadingItem((prev) =>
              prev && prev.id === uploadId ? { ...prev, progress: percent } : prev
            );
          },
        });
        if (attachmentToSend.previewUrl) {
          URL.revokeObjectURL(attachmentToSend.previewUrl);
        }
      } catch (error) {
        // Restore draft and attachment so the user can retry without losing their selection
        setDraft(previousDraft);
        setSelectedAttachment(attachmentToSend);
        if (error instanceof Error && error.message === 'FILE_TOO_LARGE') {
          setSendError('File is too large. Maximum allowed size is 10 MB.');
        } else if (error instanceof Error && error.message === 'STORAGE_UNAUTHORIZED') {
          setSendError(
            'Upload permission denied. Check that Firebase Storage rules allow chat participants to upload.'
          );
        } else if (error instanceof Error && error.message === 'STORAGE_QUOTA_EXCEEDED') {
          setSendError('Storage quota exceeded. Please try again later.');
        } else if (error instanceof Error && error.message === 'BLOCKED_SEND') {
          setSendError('Message could not be sent. You may be blocked by this user.');
        } else {
          setSendError('Upload failed. Please check your connection and Firebase Storage setup.');
        }
      } finally {
        setUploadingItem(null);
        setSending(false);
        textareaRef.current?.focus();
      }
      return;
    }

    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    try {
      await sendMessage(chat, activeProfileId, trimmed, peer.uid);
    } catch (error) {
      setDraft(previousDraft);
      if (error instanceof Error && error.message === 'BLOCKED_SEND') {
        setSendError('Message could not be sent. You may be blocked by this user.');
      } else {
        setSendError('Failed to send message. Check your connection and try again.');
      }
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleToggleBlock = async () => {
    if (isBlocked) {
      await unblockUser(ownerUid, peer.uid);
    } else {
      await blockUser(ownerUid, peer);
    }
  };

  const handleReportSubmit = async (reason: ReportReason, details: string) => {
    await submitReport({
      reporterId: ownerUid,
      reportedUserId: peer.uid,
      chatId: chat.chatId,
      reason,
      details,
    });
  };

  const handleDeleteForEveryone = async (msg: ChatMessage) => {
    setActionMessage(null);
    if (editingMessage?.messageId === msg.messageId) {
      handleCancelEdit();
    }
    try {
      await deleteOwnMessage(chat.chatId, msg.messageId, msg.fileUrl);
    } catch {
      setSendError('Could not delete message. Please try again.');
    }
  };

  const handleDeleteForMe = async (msg: ChatMessage) => {
    setActionMessage(null);
    if (editingMessage?.messageId === msg.messageId) {
      handleCancelEdit();
    }
    try {
      await deleteMessageForMe(chat.chatId, msg.messageId, activeProfileId);
    } catch {
      setSendError('Could not hide message. Please try again.');
    }
  };

  const handleConfirmDeleteChat = async () => {
    await deleteChatForMe(chat.chatId, activeProfileId);
    onBack();
  };

  const handleFileDownload = async (msg: ChatMessage) => {
    if (!msg.fileUrl || downloadingMsgId === msg.messageId) return;
    setDownloadingMsgId(msg.messageId);
    try {
      await triggerFileDownload(msg.fileUrl, msg.fileName || 'download');
    } finally {
      setDownloadingMsgId(null);
    }
  };

  const uploadRecordedAudio = async (
    blob: Blob,
    durationSeconds: number,
    mimeType: string,
    extension: string
  ) => {
    const uploadId = `voice_${Date.now()}`;
    setSending(true);
    setSendError('');
    setUploadingItem({
      id: uploadId,
      fileName: `voice.${extension}`,
      fileSize: blob.size,
      kind: 'audio',
      previewUrl: null,
      caption: '',
      durationSeconds,
      progress: 0,
    });

    try {
      await sendAudioMessage({
        chat,
        senderUid: activeProfileId,
        receiverId: peer.uid,
        blob,
        durationSeconds,
        mimeType,
        extension,
        onProgress: (percent) => {
          setUploadingItem((prev) =>
            prev && prev.id === uploadId ? { ...prev, progress: percent } : prev
          );
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'FILE_TOO_LARGE') {
        setSendError('Voice message is too large. Maximum allowed size is 10 MB.');
      } else if (error instanceof Error && error.message === 'STORAGE_UNAUTHORIZED') {
        setSendError(
          'Upload permission denied. Check that Firebase Storage rules allow chat participants to upload.'
        );
      } else if (error instanceof Error && error.message === 'STORAGE_QUOTA_EXCEEDED') {
        setSendError('Storage quota exceeded. Please try again later.');
      } else if (error instanceof Error && error.message === 'BLOCKED_SEND') {
        setSendError('Voice message could not be sent. You may be blocked by this user.');
      } else {
        setSendError('Voice upload failed. Check your connection and Firebase Storage setup.');
      }
    } finally {
      setUploadingItem(null);
      setSending(false);
    }
  };

  const stopAndSendRecording = () => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
      return;
    }
    recordingIntentRef.current = 'send';
    stopRecordingTimer();
    setIsRecording(false);
    try {
      mediaRecorderRef.current.stop();
    } catch {
      cancelActiveRecording();
    }
  };

  const handleStartRecording = async () => {
    if (sending || isBlocked || isRecording) return;
    setSendError('');

    if (!isOnline) {
      setSendError('You are offline. Connect to the internet to send voice messages.');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setSendError('Voice recording is not supported in this browser.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = (err as { name?: string })?.name ?? '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setSendError(
          'Microphone permission denied. Allow microphone access in your browser settings to record.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setSendError('No microphone was found on this device.');
      } else {
        setSendError('Could not access your microphone. Please try again.');
      }
      return;
    }

    const chosen = getSupportedAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = MediaRecorder.isTypeSupported?.(chosen.mimeType)
        ? new MediaRecorder(stream, { mimeType: chosen.mimeType })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        stream.getTracks().forEach((t) => t.stop());
        setSendError('Voice recording could not start on this browser.');
        return;
      }
    }

    const actualMime = recorder.mimeType || chosen.mimeType || 'audio/webm';
    const actualExt = actualMime.includes('mp4')
      ? 'mp4'
      : actualMime.includes('ogg')
        ? 'ogg'
        : 'webm';

    recordingMimeRef.current = { mimeType: actualMime, extension: actualExt };
    mediaStreamRef.current = stream;
    mediaRecorderRef.current = recorder;
    audioChunksRef.current = [];
    recordingIntentRef.current = null;
    recordingStartMsRef.current = Date.now();

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        audioChunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      const intent = recordingIntentRef.current;
      const chunks = audioChunksRef.current;
      const { mimeType, extension } = recordingMimeRef.current;
      const elapsedSeconds = Math.max(
        1,
        Math.min(
          MAX_VOICE_DURATION_SECONDS,
          Math.round((Date.now() - recordingStartMsRef.current) / 1000)
        )
      );

      stopRecordingTimer();
      stopMediaStream();
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      recordingIntentRef.current = null;
      setIsRecording(false);
      setRecordingSeconds(0);

      if (intent !== 'send' || chunks.length === 0) return;

      const audioBlob = new Blob(chunks, { type: mimeType });
      if (audioBlob.size === 0) {
        setSendError('Recording was empty. Please try again.');
        return;
      }
      void uploadRecordedAudio(audioBlob, elapsedSeconds, mimeType, extension);
    };

    recorder.start(250);
    setRecordingSeconds(0);
    setIsRecording(true);

    recordingTimerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordingStartMsRef.current) / 1000);
      setRecordingSeconds(Math.min(elapsed, MAX_VOICE_DURATION_SECONDS));
      if (elapsed >= MAX_VOICE_DURATION_SECONDS) {
        stopAndSendRecording();
      }
    }, 250);
  };

  const getMessageStatus = (msg: ChatMessage): MessageStatus => {
    if (msg.status === 'seen' || msg.isSeen || msg.readAt) return 'seen';
    if (peerReadAt && msg.createdAt && peerReadAt.toMillis() >= msg.createdAt.toMillis()) {
      return 'seen';
    }
    if (msg.status === 'delivered') return 'delivered';
    return 'sent';
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      {/* Compact sticky chat header */}
      <header className="shrink-0 h-14 px-2 sm:px-4 flex items-center justify-between gap-2 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] pt-safe z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              const peerOwnerUid =
                chat.participantA === peer.uid
                  ? chat.participantAOwner || peer.uid
                  : chat.participantBOwner || peer.uid;
              onOpenPeerProfile?.(peer.uid, {
                displayName: peer.displayName,
                username: peer.username,
                photoURL: peer.photoURL,
                ownerUid: peerOwnerUid,
              });
            }}
            aria-label={`View profile of @${peer.username}`}
            className="flex items-center gap-2 min-w-0 text-left rounded-xl py-1 pr-2 hover:bg-[var(--bg-bubble-in)]/60 transition-colors cursor-pointer"
          >
            <Avatar name={peer.displayName} photoURL={peer.photoURL} seed={peer.uid} size="md" />

            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-[var(--text-primary)] leading-tight">
                {peer.displayName}
              </h2>
              <p className="truncate text-xs text-[var(--text-secondary)] leading-tight mt-0.5">
                @{peer.username}
                {isBlocked ? ' · Blocked' : fromCache && !isOnline ? ' · Cached' : ''}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setCallOpen(true)}
            aria-label={`Call ${peer.displayName}`}
            title={`Call @${peer.username}`}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
          >
            <Phone className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Conversation options"
              aria-expanded={menuOpen}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] cursor-pointer"
            >
              <MoreVertical className="h-5 w-5" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-12 w-52 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-1.5 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setDeleteChatSheetOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 flex items-center gap-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 text-left cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Delete Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setBlockSheetOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 flex items-center gap-2.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] text-left cursor-pointer"
                >
                  <ShieldBan className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span>{isBlocked ? 'Unblock user' : 'Block user'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportSheetOpen(true);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 flex items-center gap-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 text-left cursor-pointer"
                >
                  <Flag className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Report user</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Real offline notice */}
      {!isOnline && (
        <div className="shrink-0 flex items-center justify-center gap-2 bg-amber-500/12 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-800 dark:text-amber-200">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Offline · Messages are cached and queued to send when reconnected</span>
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-1.5 bg-[var(--bg-canvas)]">
        {loading ? (
          <div className="space-y-3 py-6">
            <div className="h-10 w-44 rounded-2xl bg-[var(--bg-bubble-in)] animate-pulse" />
            <div className="h-10 w-56 rounded-2xl bg-[#6366F1]/25 ml-auto animate-pulse" />
            <div className="h-12 w-60 rounded-2xl bg-[var(--bg-bubble-in)] animate-pulse" />
          </div>
        ) : visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-2">
            <Avatar name={peer.displayName} photoURL={peer.photoURL} seed={peer.uid} size="xl" />
            <h3 className="text-base font-semibold text-[var(--text-primary)] pt-2">
              {peer.displayName}
            </h3>
            <p className="text-sm text-[var(--text-secondary)] max-w-xs">
              @{peer.username} · Say hello to start your private 1-on-1 conversation.
            </p>
          </div>
        ) : (
          visibleMessages.map((msg, index) => {
            const isMine = msg.senderId === myUid;
            const prev = index > 0 ? visibleMessages[index - 1] : null;
            const showDate = !prev || !isSameCalendarDay(prev.createdAt, msg.createdAt);
            const isGroupedWithPrev = !showDate && prev?.senderId === msg.senderId;
            const msgStatus: MessageStatus = isMine ? getMessageStatus(msg) : 'sent';

            return (
              <div key={msg.messageId}>
                {showDate && (
                  <div className="flex justify-center py-3">
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {formatDateDivider(msg.createdAt)}
                    </span>
                  </div>
                )}

                <div
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
                    isGroupedWithPrev ? 'mt-0.5' : 'mt-2.5'
                  }`}
                >
                  <div className="flex items-end gap-1.5 max-w-[82%] sm:max-w-[70%]">
                    <div
                      onTouchStart={(e) => {
                        const touch = e.touches[0];
                        if (touch) startLongPress(msg, touch.clientX, touch.clientY);
                      }}
                      onTouchMove={(e) => {
                        const touch = e.touches[0];
                        if (touch) moveLongPress(touch.clientX, touch.clientY);
                      }}
                      onTouchEnd={cancelLongPress}
                      onTouchCancel={cancelLongPress}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        startLongPress(msg, e.clientX, e.clientY);
                      }}
                      onMouseMove={(e) => moveLongPress(e.clientX, e.clientY)}
                      onMouseUp={cancelLongPress}
                      onMouseLeave={cancelLongPress}
                      onContextMenu={(e) => {
                        if (suppressClickRef.current) {
                          e.preventDefault();
                        }
                      }}
                      className={`select-none text-left text-[15px] leading-relaxed break-words whitespace-pre-wrap transition-colors ${
                        msg.type === 'image' && msg.fileUrl ? 'p-1.5' : 'px-3.5 py-2.5'
                      } ${
                        isMine
                          ? `bg-[#6366F1] text-white rounded-2xl ${
                              isGroupedWithPrev ? 'rounded-tr-md' : 'rounded-br-md'
                            }`
                          : `bg-[var(--bg-bubble-in)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-2xl ${
                              isGroupedWithPrev ? 'rounded-tl-md' : 'rounded-bl-md'
                            }`
                      }`}
                    >
                      {msg.type === 'image' && msg.fileUrl ? (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (suppressClickRef.current) {
                                suppressClickRef.current = false;
                                return;
                              }
                              setLightboxImage({
                                url: msg.fileUrl!,
                                fileName: msg.fileName,
                                caption: msg.text || undefined,
                              });
                            }}
                            aria-label={`Open image ${msg.fileName || ''}`.trim()}
                            className="block overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 cursor-zoom-in"
                          >
                            <img
                              src={msg.fileUrl}
                              alt={msg.text || msg.fileName || 'Shared image'}
                              loading="lazy"
                              className="block max-w-[240px] sm:max-w-[280px] max-h-[320px] w-auto h-auto object-cover bg-black/20"
                            />
                          </button>

                          {msg.text && (
                            <p className="px-2 pt-0.5 text-[15px] leading-snug whitespace-pre-wrap break-words">
                              {msg.text}
                            </p>
                          )}

                          <span
                            className={`px-2 pb-1 flex items-center justify-end gap-1 text-[11px] leading-none tabular-nums ${
                              isMine ? 'text-indigo-100/85' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.hasPendingWrites ? (
                                <Clock
                                  className="h-3 w-3 shrink-0 text-slate-300/80"
                                  aria-label="Queued offline"
                                />
                              ) : msgStatus === 'seen' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]"
                                  aria-label="Seen"
                                />
                              ) : msgStatus === 'delivered' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/85"
                                  aria-label="Delivered"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/80"
                                  aria-label="Sent"
                                />
                              ))}
                          </span>
                        </div>
                      ) : msg.type === 'file' && msg.fileUrl ? (
                        <div className="space-y-1.5 min-w-[210px] max-w-[280px]">
                          <div
                            className={`flex items-center gap-2.5 rounded-xl p-2.5 ${
                              isMine
                                ? 'bg-black/15 border border-white/15'
                                : 'bg-[var(--bg-canvas)] border border-[var(--border-subtle)]'
                            }`}
                          >
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                isMine
                                  ? 'bg-white/15 text-white'
                                  : 'bg-[#6366F1]/12 text-[#6366F1] dark:text-[#818CF8]'
                              }`}
                            >
                              <FileText className="h-4.5 w-4.5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`truncate text-xs font-semibold ${
                                  isMine ? 'text-white' : 'text-[var(--text-primary)]'
                                }`}
                                title={msg.fileName}
                              >
                                {msg.fileName || 'Attachment'}
                              </p>
                              <p
                                className={`text-[11px] tabular-nums ${
                                  isMine ? 'text-indigo-100/80' : 'text-[var(--text-secondary)]'
                                }`}
                              >
                                {formatFileSize(msg.fileSize)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleFileDownload(msg);
                              }}
                              disabled={downloadingMsgId === msg.messageId}
                              aria-label={`Download ${msg.fileName || 'file'}`}
                              title="Download"
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-60 cursor-pointer ${
                                isMine
                                  ? 'bg-white/15 text-white hover:bg-white/25'
                                  : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#6366F1]/50'
                              }`}
                            >
                              {downloadingMsgId === msg.messageId ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Download className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>

                          {msg.text && (
                            <p className="text-[15px] leading-snug whitespace-pre-wrap break-words">
                              {msg.text}
                            </p>
                          )}

                          <span
                            className={`flex items-center justify-end gap-1 text-[11px] leading-none tabular-nums ${
                              isMine ? 'text-indigo-100/85' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.hasPendingWrites ? (
                                <Clock
                                  className="h-3 w-3 shrink-0 text-slate-300/80"
                                  aria-label="Queued offline"
                                />
                              ) : msgStatus === 'seen' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]"
                                  aria-label="Seen"
                                />
                              ) : msgStatus === 'delivered' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/85"
                                  aria-label="Delivered"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/80"
                                  aria-label="Sent"
                                />
                              ))}
                          </span>
                        </div>
                      ) : msg.type === 'audio' && msg.fileUrl ? (
                        <div className="space-y-1">
                          <VoiceMessagePlayer
                            audioUrl={msg.fileUrl}
                            durationSeconds={msg.duration}
                            isMine={isMine}
                          />
                          <span
                            className={`flex items-center justify-end gap-1 text-[11px] leading-none tabular-nums ${
                              isMine ? 'text-indigo-100/85' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.hasPendingWrites ? (
                                <Clock
                                  className="h-3 w-3 shrink-0 text-slate-300/80"
                                  aria-label="Queued offline"
                                />
                              ) : msgStatus === 'seen' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]"
                                  aria-label="Seen"
                                />
                              ) : msgStatus === 'delivered' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/85"
                                  aria-label="Delivered"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/80"
                                  aria-label="Sent"
                                />
                              ))}
                          </span>
                        </div>
                      ) : (
                        <>
                          <span>{msg.text}</span>
                          <span
                            className={`mt-1 flex items-center justify-end gap-1 text-[11px] leading-none tabular-nums ${
                              isMine ? 'text-indigo-100/85' : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {msg.isEdited && (
                              <span className="italic opacity-80">Edited</span>
                            )}
                            <span>{formatMessageTime(msg.createdAt)}</span>
                            {isMine &&
                              (msg.hasPendingWrites ? (
                                <Clock
                                  className="h-3 w-3 shrink-0 text-slate-300/80"
                                  aria-label="Queued offline"
                                />
                              ) : msgStatus === 'seen' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]"
                                  aria-label="Seen"
                                />
                              ) : msgStatus === 'delivered' ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/85"
                                  aria-label="Delivered"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-slate-300/80"
                                  aria-label="Sent"
                                />
                              ))}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {uploadingItem && (
          <div className="flex flex-col items-end mt-2.5">
            <div className="max-w-[82%] sm:max-w-[70%] bg-[#6366F1]/90 text-white rounded-2xl rounded-br-md p-2 space-y-2 border border-white/10">
              {uploadingItem.kind === 'image' && uploadingItem.previewUrl ? (
                <div className="relative overflow-hidden rounded-xl">
                  <img
                    src={uploadingItem.previewUrl}
                    alt={uploadingItem.fileName}
                    className="block max-w-[240px] sm:max-w-[280px] max-h-[260px] object-cover opacity-75"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium text-white tabular-nums">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Uploading {uploadingItem.progress}%</span>
                    </div>
                  </div>
                </div>
              ) : uploadingItem.kind === 'audio' ? (
                <div className="flex items-center gap-2.5 rounded-xl bg-black/15 border border-white/15 p-2.5 min-w-[210px]">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">Voice message</p>
                    <p className="text-[11px] text-indigo-100/80 tabular-nums">
                      {formatAudioDuration(uploadingItem.durationSeconds)} · {uploadingItem.progress}%
                    </p>
                  </div>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/90" aria-hidden="true" />
                </div>
              ) : (
                <div className="flex items-center gap-2.5 rounded-xl bg-black/15 border border-white/15 p-2.5 min-w-[210px]">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
                    <FileText className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{uploadingItem.fileName}</p>
                    <p className="text-[11px] text-indigo-100/80 tabular-nums">
                      {formatFileSize(uploadingItem.fileSize)} · {uploadingItem.progress}%
                    </p>
                  </div>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/90" aria-hidden="true" />
                </div>
              )}

              {uploadingItem.caption && (
                <p className="px-1.5 text-sm leading-snug whitespace-pre-wrap break-words">
                  {uploadingItem.caption}
                </p>
              )}

              <div className="px-1.5 pb-0.5 space-y-1">
                <progress
                  max={100}
                  value={Math.max(6, uploadingItem.progress)}
                  aria-label="Upload progress"
                  className="block h-1 w-full overflow-hidden rounded-full bg-white/25 appearance-none [&::-webkit-progress-bar]:bg-white/25 [&::-webkit-progress-value]:bg-white [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-all [&::-moz-progress-bar]:bg-white [&::-moz-progress-bar]:rounded-full"
                />
                <div className="flex items-center justify-end gap-1 text-[11px] text-indigo-100/85 tabular-nums">
                  <span>Sending...</span>
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer or blocked notice */}
      <footer className="shrink-0 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] px-3 sm:px-4 pt-2.5 pb-safe">
        {sendError && (
          <p role="alert" className="mb-2 text-xs text-red-600 dark:text-red-400 px-1">
            {sendError}
          </p>
        )}

        {isBlocked ? (
          <div className="min-h-[48px] flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5">
            <span className="text-sm text-[var(--text-secondary)]">
              You blocked {peer.displayName}. Unblock to continue messaging.
            </span>
            <button
              type="button"
              onClick={() => setBlockSheetOpen(true)}
              className="shrink-0 text-sm font-medium text-[#6366F1] dark:text-[#818CF8] hover:underline cursor-pointer"
            >
              Unblock
            </button>
          </div>
        ) : !isFollowingPeer ? (
          <div className="min-h-[48px] flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-bubble-in)] border border-[var(--border-subtle)] px-4 py-2.5">
            <span className="text-sm text-[var(--text-secondary)] truncate">
              {isPeerRequested ? (
                <>
                  Request pending — wait for{' '}
                  <span className="text-[var(--text-primary)] font-medium">@{peer.username}</span>{' '}
                  to accept.
                </>
              ) : (
                <>
                  Follow{' '}
                  <span className="text-[var(--text-primary)] font-medium">@{peer.username}</span>{' '}
                  to send messages.
                </>
              )}
            </span>
            {isPeerRequested && onCancelRequestPeer ? (
              <button
                type="button"
                disabled={followingPeerBusy}
                onClick={async () => {
                  if (followingPeerBusy) return;
                  setFollowingPeerBusy(true);
                  try {
                    await onCancelRequestPeer();
                  } catch {
                    setSendError(`Could not cancel request to @${peer.username}.`);
                  } finally {
                    setFollowingPeerBusy(false);
                  }
                }}
                className="shrink-0 min-h-[34px] inline-flex items-center justify-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[#6366F1]/40 px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {followingPeerBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  'Requested'
                )}
              </button>
            ) : onFollowPeer ? (
              <button
                type="button"
                disabled={followingPeerBusy}
                onClick={async () => {
                  if (followingPeerBusy) return;
                  setFollowingPeerBusy(true);
                  try {
                    await onFollowPeer();
                  } catch {
                    setSendError(`Could not send follow request to @${peer.username}.`);
                  } finally {
                    setFollowingPeerBusy(false);
                  }
                }}
                className="shrink-0 min-h-[34px] inline-flex items-center justify-center rounded-lg bg-[#6366F1] hover:bg-[#5558E6] px-4 text-xs font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                {followingPeerBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  'Follow'
                )}
              </button>
            ) : null}
          </div>
        ) : isRecording ? (
          <div className="min-h-[48px] flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-input)] border border-red-500/35 px-3 py-1.5">
            <button
              type="button"
              onClick={cancelActiveRecording}
              aria-label="Cancel and delete recording"
              title="Discard recording"
              className="h-10 w-10 shrink-0 flex items-center justify-center rounded-full text-red-500 hover:bg-red-500/12 transition-colors cursor-pointer"
            >
              <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500 animate-pulse"
                aria-hidden="true"
              />
              <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {formatAudioDuration(recordingSeconds)}
              </span>
              <span className="hidden sm:inline text-xs text-[var(--text-secondary)]">
                Recording · max 2:00
              </span>
            </div>

            <button
              type="button"
              onClick={stopAndSendRecording}
              aria-label="Stop and send voice message"
              title="Send voice message"
              className="btn-primary-glow h-10 w-10 shrink-0 flex items-center justify-center rounded-full cursor-pointer"
            >
              <Send className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {editingMessage && (
              <div className="flex items-center gap-2.5 rounded-xl bg-[#6366F1]/12 border border-[#6366F1]/30 px-3 py-2">
                <Pencil className="h-4 w-4 shrink-0 text-[#6366F1] dark:text-[#818CF8]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#6366F1] dark:text-[#818CF8]">
                    Editing message
                  </p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    {editingMessage.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={sending}
                  aria-label="Cancel editing"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {selectedAttachment && !editingMessage && (
              <div className="flex items-center gap-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3 py-2">
                {selectedAttachment.kind === 'image' && selectedAttachment.previewUrl ? (
                  <img
                    src={selectedAttachment.previewUrl}
                    alt={selectedAttachment.file.name}
                    className="h-11 w-11 shrink-0 rounded-lg object-cover border border-[var(--border-subtle)]"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#6366F1]/12 text-[#6366F1] dark:text-[#818CF8]">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                    {selectedAttachment.file.name}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {formatFileSize(selectedAttachment.file.size)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => clearSelectedAttachment(true)}
                  disabled={sending}
                  aria-label="Remove attachment"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <form onSubmit={handleSend} className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={CHAT_ATTACHMENT_ACCEPT}
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending || Boolean(editingMessage)}
                aria-label="Attach image or file"
                title="Attach image or file (max 10 MB)"
                className="h-11 w-11 shrink-0 flex items-center justify-center rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[#6366F1]/50 transition-colors disabled:opacity-45 cursor-pointer"
              >
                <Paperclip className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>

              <div className="flex-1 min-w-0 relative">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  maxLength={MAX_MESSAGE_LENGTH}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    resizeTextarea();
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    editingMessage
                      ? 'Edit your message...'
                      : selectedAttachment
                        ? 'Add a caption (optional)'
                        : `Message ${peer.displayName}`
                  }
                  aria-label={
                    editingMessage ? 'Edit message' : selectedAttachment ? 'Caption' : 'Message'
                  }
                  className="w-full min-h-[44px] max-h-32 rounded-2xl bg-[var(--bg-input)] border border-[var(--border-subtle)] px-4 py-2.5 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#6366F1] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25 resize-none leading-snug"
                />
                {draft.length > MAX_MESSAGE_LENGTH - 200 && (
                  <span className="block text-right text-[11px] text-[var(--text-secondary)] tabular-nums pr-2">
                    {draft.length}/{MAX_MESSAGE_LENGTH}
                  </span>
                )}
              </div>

              {editingMessage ? (
                <button
                  type="submit"
                  disabled={sending || draft.trim().length === 0}
                  aria-label="Save edited message"
                  title="Save changes"
                  className="btn-primary-glow h-11 w-11 shrink-0 flex items-center justify-center rounded-full transition-transform duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Check className="h-[19px] w-[19px]" aria-hidden="true" />
                </button>
              ) : draft.trim().length > 0 || selectedAttachment ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Send message"
                  className="btn-primary-glow h-11 w-11 shrink-0 flex items-center justify-center rounded-full transition-transform duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Send className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartRecording()}
                  disabled={sending}
                  aria-label="Record voice message"
                  title="Record voice message (max 2:00)"
                  className="btn-primary-glow h-11 w-11 shrink-0 flex items-center justify-center rounded-full transition-transform duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Mic className="h-[19px] w-[19px]" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>
        )}
      </footer>

      {lightboxImage && (
        <ImageLightbox
          imageUrl={lightboxImage.url}
          fileName={lightboxImage.fileName}
          caption={lightboxImage.caption}
          onClose={() => setLightboxImage(null)}
        />
      )}

      {blockSheetOpen && (
        <BlockUserSheet
          peer={peer}
          isBlocked={isBlocked}
          onConfirm={handleToggleBlock}
          onClose={() => setBlockSheetOpen(false)}
        />
      )}

      {reportSheetOpen && (
        <ReportUserSheet
          peer={peer}
          onSubmit={handleReportSubmit}
          onClose={() => setReportSheetOpen(false)}
        />
      )}

      {deleteChatSheetOpen && (
        <DeleteChatSheet
          peer={peer}
          onConfirmDelete={handleConfirmDeleteChat}
          onClose={() => setDeleteChatSheetOpen(false)}
        />
      )}

      {callOpen && <CallOverlay peer={peer} onEndCall={() => setCallOpen(false)} />}

      {actionMessage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Message actions"
          onClick={() => setActionMessage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-[#161A23] border border-[#2A3142] shadow-2xl overflow-hidden text-[#F4F6FA]"
          >
            <div className="px-4 py-3 border-b border-[#2A3142] flex items-center justify-between gap-2">
              <p className="truncate text-xs text-[#94A3B8]">
                {actionMessage.type === 'image'
                  ? actionMessage.text || 'Photo'
                  : actionMessage.type === 'audio'
                    ? 'Voice message'
                    : actionMessage.type === 'file'
                      ? actionMessage.fileName || 'File'
                      : actionMessage.text}
              </p>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                aria-label="Close message menu"
                className="shrink-0 h-7 w-7 flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#222836] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="py-1.5 divide-y divide-[#2A3142]/70">
              {canEditMessage(actionMessage) && (
                <button
                  type="button"
                  onClick={() => handleStartEdit(actionMessage)}
                  className="w-full min-h-[46px] px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-[#F4F6FA] hover:bg-[#222836] transition-colors text-left cursor-pointer"
                >
                  <Pencil className="h-4 w-4 shrink-0 text-[#818CF8]" aria-hidden="true" />
                  <span>Edit Message</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleDeleteForMe(actionMessage)}
                className="w-full min-h-[46px] px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-[#F4F6FA] hover:bg-[#222836] transition-colors text-left cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                <span>Delete for me</span>
              </button>

              {actionMessage.senderId === myUid && (
                <button
                  type="button"
                  onClick={() => void handleDeleteForEveryone(actionMessage)}
                  className="w-full min-h-[46px] px-4 py-2.5 flex items-center gap-3 text-sm font-medium text-red-400 hover:bg-red-500/12 transition-colors text-left cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Delete for everyone</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
