import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { sanitizeImageSrc } from '../../domain';

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

export interface AvatarProps {
  src?: string | null;
  alt: string;
  initials?: string;
  size?: AvatarSize;
  anonymous?: boolean;
  blurred?: boolean;
}

const sizeClasses: Record<AvatarSize, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-lg',
};

export function Avatar({
  src,
  alt,
  initials,
  size = 'md',
  anonymous = false,
  blurred = false,
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeImageSrc(src);
  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);
  const showImage = Boolean(safeSrc) && !failed;

  return (
    <div
      className={[
        'relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0',
        'bg-[#FBF0EC] dark:bg-[#2E1E22] text-[#75565B] dark:text-[#B89AA0]',
        'border border-[#EEDCD6] dark:border-[#3B252A] font-semibold select-none',
        sizeClasses[size],
      ].join(' ')}
      aria-label={alt}
    >
      {showImage && safeSrc ? (
        <img
          src={safeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={[
            'w-full h-full object-cover',
            blurred ? 'blur-md scale-105' : '',
          ].join(' ')}
        />
      ) : anonymous ? (
        <User className="w-1/2 h-1/2 stroke-[1.75]" aria-hidden="true" />
      ) : initials ? (
        <span>{initials.slice(0, 2).toUpperCase()}</span>
      ) : (
        <User className="w-1/2 h-1/2 stroke-[1.75]" aria-hidden="true" />
      )}
    </div>
  );
}
