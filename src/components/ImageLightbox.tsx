import { useEffect, useState } from 'react';
import { Download, Loader2, X } from 'lucide-react';
import { triggerFileDownload } from '../utils/validation';

interface ImageLightboxProps {
  imageUrl: string;
  fileName?: string;
  caption?: string;
  onClose: () => void;
}

export function ImageLightbox({
  imageUrl,
  fileName,
  caption,
  onClose,
}: ImageLightboxProps) {
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await triggerFileDownload(imageUrl, fileName || 'image');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/92 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={fileName ? `Image preview: ${fileName}` : 'Image preview'}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 pt-safe bg-black/40 border-b border-white/10">
        <p className="truncate text-sm font-medium text-white/90">
          {fileName || 'Photo'}
        </p>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownload()}
            disabled={downloading}
            aria-label="Download image"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-white/10 border border-white/15 px-3 text-xs font-medium text-white hover:bg-white/20 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Download</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        className="flex-1 min-h-0 flex items-center justify-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <img
          src={imageUrl}
          alt={caption || fileName || 'Shared image'}
          className="max-h-full max-w-full rounded-xl object-contain shadow-2xl select-none"
        />
      </div>

      {caption && (
        <div className="shrink-0 px-6 py-4 pb-safe bg-black/40 border-t border-white/10">
          <p className="mx-auto max-w-2xl text-center text-sm text-white/90 whitespace-pre-wrap break-words">
            {caption}
          </p>
        </div>
      )}
    </div>
  );
}
