import { useEffect, useState } from 'react';
import { getAvatarTone, getInitials, isValidAvatarPhoto } from '../utils/validation';

interface AvatarProps {
  name: string;
  photoURL?: string;
  seed?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-xl',
  '2xl': 'h-24 w-24 text-2xl',
};

export function Avatar({ name, photoURL = '', seed, size = 'md' }: AvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [photoURL]);

  const showImage = Boolean(photoURL && isValidAvatarPhoto(photoURL) && !imageFailed);
  const sizeClass = SIZE_CLASSES[size];
  const toneClass = getAvatarTone(seed || name || 'user');

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full flex items-center justify-center font-semibold select-none ${sizeClass} ${
        showImage ? 'bg-slate-200 dark:bg-slate-800' : toneClass
      }`}
    >
      {showImage ? (
        <img
          src={photoURL}
          alt={name || 'User avatar'}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{getInitials(name)}</span>
      )}
    </div>
  );
}
