import { useEffect, useState } from 'react';
import { Mic, MicOff, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import type { PeerInfo } from '../types/chat';
import { Avatar } from './Avatar';

interface CallOverlayProps {
  peer: PeerInfo;
  onEndCall: () => void;
}

export function CallOverlay({ peer, onEndCall }: CallOverlayProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onEndCall();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onEndCall]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Calling ${peer.displayName}`}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0D0F14]/98 backdrop-blur-lg px-6 py-12 text-[#F4F6FA]"
    >
      <div className="pt-safe text-center space-y-1.5">
        <p className="text-xs font-medium uppercase tracking-widest text-[#818CF8]">
          Relay Voice
        </p>
        <p className="text-sm text-[#94A3B8]">
          Voice calling coming soon
        </p>
      </div>

      <div className="flex flex-col items-center text-center space-y-6">
        <div className="relative flex items-center justify-center">
          <span
            className="absolute h-36 w-36 rounded-full bg-[#6366F1]/20 animate-ping"
            aria-hidden="true"
          />
          <span
            className="absolute h-32 w-32 rounded-full bg-[#6366F1]/15 border border-[#6366F1]/35"
            aria-hidden="true"
          />
          <div className="relative">
            <Avatar
              name={peer.displayName}
              photoURL={peer.photoURL}
              seed={peer.uid}
              size="2xl"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-2xl font-bold tracking-tight text-[#F4F6FA]">
            Calling @{peer.username}...
          </h2>
          <p className="text-sm text-[#94A3B8]">{peer.displayName}</p>
        </div>

        <div className="rounded-xl bg-[#161A23] border border-[#2A3142] px-4 py-2.5 text-xs text-[#94A3B8] max-w-xs">
          WebRTC voice calling isn&apos;t connected yet. You&apos;ll be able to place encrypted voice calls here soon.
        </div>
      </div>

      <div className="pb-safe flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => setIsMuted((prev) => !prev)}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          aria-pressed={isMuted}
          className="flex flex-col items-center gap-2 cursor-pointer group"
        >
          <span
            className={`flex h-14 w-14 items-center justify-center rounded-full border transition-colors ${
              isMuted
                ? 'bg-[#F4F6FA] border-[#F4F6FA] text-[#0D0F14]'
                : 'bg-[#161A23] border-[#2A3142] text-[#F4F6FA] group-hover:border-[#6366F1]/50'
            }`}
          >
            {isMuted ? (
              <MicOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Mic className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <span className="text-xs text-[#94A3B8]">{isMuted ? 'Muted' : 'Mute'}</span>
        </button>

        <button
          type="button"
          onClick={onEndCall}
          aria-label="End call"
          className="flex flex-col items-center gap-2 cursor-pointer group"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-600/30 group-hover:bg-red-500 transition-colors">
            <PhoneOff className="h-6 w-6" aria-hidden="true" />
          </span>
          <span className="text-xs text-red-400 font-medium">End Call</span>
        </button>

        <button
          type="button"
          onClick={() => setIsSpeakerOn((prev) => !prev)}
          aria-label={isSpeakerOn ? 'Turn off speaker' : 'Turn on speaker'}
          aria-pressed={isSpeakerOn}
          className="flex flex-col items-center gap-2 cursor-pointer group"
        >
          <span
            className={`flex h-14 w-14 items-center justify-center rounded-full border transition-colors ${
              isSpeakerOn
                ? 'bg-[#6366F1] border-[#6366F1] text-white'
                : 'bg-[#161A23] border-[#2A3142] text-[#F4F6FA] group-hover:border-[#6366F1]/50'
            }`}
          >
            {isSpeakerOn ? (
              <Volume2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <span className="text-xs text-[#94A3B8]">Speaker</span>
        </button>
      </div>
    </div>
  );
}
