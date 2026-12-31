import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  FileText,
  Image as ImageIcon,
  MessageSquarePlus,
  Mic,
  MoreVertical,
  Search,
  Trash2,
} from 'lucide-react';
import type { Chat } from '../types/chat';
import {
  formatChatTimestamp,
  getMyUnreadCount,
  getPeerFromChat,
  getPeerReadAt,
} from '../utils/validation';
import { Avatar } from './Avatar';

interface ChatListProps {
  chats: Chat[];
  myUid: string;
  activeChatId: string | null;
  blockedUserIds: Set<string>;
  loading: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenSearch: () => void;
  onDeleteChat?: (chat: Chat) => void;
}

export function ChatList({
  chats,
  myUid,
  activeChatId,
  blockedUserIds,
  loading,
  onSelectChat,
  onOpenSearch,
  onDeleteChat,
}: ChatListProps) {
  const [openMenuChatId, setOpenMenuChatId] = useState<string | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuChatId) return;
    const handleOutside = (e: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuChatId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuChatId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuChatId]);

  if (loading) {
    return (
      <div className="divide-y divide-[var(--border-subtle)]">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-3 px-4 py-3.5 animate-pulse">
            <div className="h-12 w-12 rounded-full bg-[var(--bg-bubble-in)] shrink-0" />
            <div className="flex-1 space-y-2 min-w-0">
              <div className="h-3.5 w-32 rounded bg-[var(--bg-bubble-in)]" />
              <div className="h-3 w-48 rounded bg-[var(--bg-bubble-in)]/70" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (chats.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center space-y-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-bubble-in)] text-[var(--text-secondary)]">
          <MessageSquarePlus className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1 max-w-xs">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            No conversations yet
          </h3>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Find someone by name or @username to start a private 1-on-1 chat.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSearch}
          className="btn-primary-glow inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium cursor-pointer"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span>Find people</span>
        </button>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-[var(--border-subtle)]" role="list">
      {chats.map((chat, index) => {
        const peer = getPeerFromChat(chat, myUid);
        const unread = getMyUnreadCount(chat, myUid);
        const isActive = activeChatId === chat.chatId;
        const isBlocked = blockedUserIds.has(peer.uid);
        const isMenuOpen = openMenuChatId === chat.chatId;
        const openUpward = chats.length > 2 && index === chats.length - 1;
        const sentByMe = chat.lastMessageSenderId === myUid && chat.lastMessageText.length > 0;
        const peerReadAt = getPeerReadAt(chat, myUid);
        const isLastRead =
          sentByMe &&
          Boolean(
            peerReadAt &&
              chat.lastMessageAt &&
              peerReadAt.toMillis() >= chat.lastMessageAt.toMillis()
          );

        return (
          <li key={chat.chatId} className="group relative flex items-stretch">
            <button
              type="button"
              onClick={() => onSelectChat(chat.chatId)}
              className={`flex-1 min-w-0 min-h-[72px] flex items-center gap-3 px-4 py-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6366F1] ${
                isActive
                  ? 'bg-[#6366F1]/12'
                  : 'hover:bg-[var(--bg-bubble-in)]/50'
              }`}
            >
              <Avatar name={peer.displayName} photoURL={peer.photoURL} seed={peer.uid} size="lg" />

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`truncate text-[15px] ${
                      unread > 0
                        ? 'font-semibold text-[var(--text-primary)]'
                        : 'font-medium text-[var(--text-primary)]'
                    }`}
                  >
                    {peer.displayName}
                  </span>
                  <span
                    className={`shrink-0 text-xs tabular-nums ${
                      unread > 0
                        ? 'font-semibold text-[#818CF8]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {formatChatTimestamp(chat.lastMessageAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 min-w-0 text-sm text-[var(--text-secondary)]">
                    {sentByMe &&
                      (isLastRead ? (
                        <CheckCheck
                          className="h-3.5 w-3.5 shrink-0 text-[#818CF8]"
                          aria-label="Seen"
                        />
                      ) : (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                          aria-label="Sent"
                        />
                      ))}
                    {!isBlocked && chat.lastMessageText === 'Photo' && (
                      <ImageIcon
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                    {!isBlocked && chat.lastMessageText.startsWith('File: ') && (
                      <FileText
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                    {!isBlocked && chat.lastMessageText === 'Voice message' && (
                      <Mic
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`truncate ${
                        unread > 0 ? 'font-medium text-[var(--text-primary)]' : ''
                      }`}
                    >
                      {isBlocked
                        ? 'Blocked contact'
                        : chat.lastMessageText || `Start chatting with @${peer.username}`}
                    </span>
                  </div>

                  {unread > 0 && (
                    <span
                      aria-label={`${unread} unread messages`}
                      className="shrink-0 text-xs font-bold tabular-nums text-[#6366F1] dark:text-[#818CF8]"
                    >
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </div>
              </div>
            </button>

            {onDeleteChat && (
              <div
                ref={isMenuOpen ? openMenuRef : undefined}
                onClick={(e) => e.stopPropagation()}
                className={`relative shrink-0 flex items-center pr-1.5 ${
                  isActive ? 'bg-[#6366F1]/12' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuChatId((prev) => (prev === chat.chatId ? null : chat.chatId));
                  }}
                  aria-label={`Options for chat with ${peer.displayName}`}
                  aria-expanded={isMenuOpen}
                  title="Chat options"
                  className="h-9 w-9 flex items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-bubble-in)] transition-colors cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" aria-hidden="true" />
                </button>

                {isMenuOpen && (
                  <div
                    role="menu"
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute right-2 ${
                      openUpward ? 'bottom-12' : 'top-12'
                    } z-30 w-44 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-1`}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuChatId(null);
                        onDeleteChat(chat);
                      }}
                      className="w-full min-h-[42px] px-3.5 py-2 flex items-center gap-2.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 text-left transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Delete Chat</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
