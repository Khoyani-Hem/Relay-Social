import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { formatAudioDuration } from '../utils/validation';

interface VoiceMessagePlayerProps {
  audioUrl: string;
  durationSeconds?: number;
  isMine: boolean;
}

// Module-level coordinator guarantees only one voice message plays at a time
let activeAudioElement: HTMLAudioElement | null = null;
let stopActiveAudioState: (() => void) | null = null;

export function VoiceMessagePlayer({
  audioUrl,
  durationSeconds = 0,
  isMine,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState<number>(durationSeconds || 0);

  const effectiveDuration = Math.max(
    mediaDuration && Number.isFinite(mediaDuration) ? mediaDuration : 0,
    durationSeconds || 0,
    1
  );

  useEffect(() => {
    setMediaDuration(durationSeconds || 0);
  }, [durationSeconds]);

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        if (activeAudioElement === audio) {
          activeAudioElement = null;
          stopActiveAudioState = null;
        }
      }
    };
  }, []);

  const handleTogglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || hasError) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      if (activeAudioElement === audio) {
        activeAudioElement = null;
        stopActiveAudioState = null;
      }
      return;
    }

    // Pause any other currently playing voice message first
    if (activeAudioElement && activeAudioElement !== audio) {
      activeAudioElement.pause();
      stopActiveAudioState?.();
    }

    activeAudioElement = audio;
    stopActiveAudioState = () => setIsPlaying(false);
    setIsLoading(true);
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setHasError(true);
      setIsPlaying(false);
      if (activeAudioElement === audio) {
        activeAudioElement = null;
        stopActiveAudioState = null;
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSeek = (e: ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    const nextTime = Number(e.target.value);
    if (!audio || !Number.isFinite(nextTime)) return;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const timeLabel =
    currentTime > 0 || isPlaying
      ? `${formatAudioDuration(currentTime)} / ${formatAudioDuration(effectiveDuration)}`
      : formatAudioDuration(durationSeconds || mediaDuration);

  return (
    <div
      className="flex items-center gap-2.5 min-w-[210px] max-w-[270px] py-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setMediaDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          if (activeAudioElement === audioRef.current) {
            activeAudioElement = null;
            stopActiveAudioState = null;
          }
        }}
        onError={() => {
          setHasError(true);
          setIsLoading(false);
          setIsPlaying(false);
        }}
        className="hidden"
      />

      <button
        type="button"
        onClick={() => void handleTogglePlay()}
        disabled={hasError || isLoading}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 cursor-pointer ${
          isMine
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-[#6366F1] text-white hover:bg-[#5558E6]'
        }`}
      >
        {isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : isPlaying ? (
          <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
        ) : (
          <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <input
          type="range"
          min={0}
          max={effectiveDuration}
          step={0.1}
          value={Math.min(currentTime, effectiveDuration)}
          onChange={handleSeek}
          disabled={hasError}
          aria-label="Seek voice message"
          className={`block w-full h-1.5 rounded-full cursor-pointer ${
            isMine ? 'accent-white bg-white/25' : 'accent-[#6366F1] bg-[var(--border-subtle)]'
          }`}
        />
        <div
          className={`flex items-center justify-between text-[11px] leading-none tabular-nums ${
            isMine ? 'text-indigo-100/85' : 'text-[var(--text-secondary)]'
          }`}
        >
          <span>{hasError ? 'Unable to load audio' : timeLabel}</span>
        </div>
      </div>
    </div>
  );
}
