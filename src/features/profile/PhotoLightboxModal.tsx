import React, { useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { ProfilePhoto, sanitizeImageSrc } from '../../domain';
import { Badge, Button, useRegisterModalOpen } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface PhotoLightboxModalProps {
  open: boolean;
  photos: ProfilePhoto[];
  currentIndex: number;
  displayName: string;
  isOwnProfile: boolean;
  blurred?: boolean;
  busy?: boolean;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onReplacePhoto?: (photoId: string) => void;
  onDeletePhoto?: (photoId: string) => void;
  onCheckModeration?: (photoId: string) => void;
}

export function PhotoLightboxModal({
  open,
  photos,
  currentIndex,
  displayName,
  isOwnProfile,
  blurred = false,
  busy = false,
  onChangeIndex,
  onClose,
  onReplacePhoto,
  onDeletePhoto,
  onCheckModeration,
}: PhotoLightboxModalProps) {
  const { t } = useI18n();
  useRegisterModalOpen(open);

  const touchStartX = useRef<number | null>(null);
  const safeIndex =
    photos.length === 0
      ? 0
      : Math.min(Math.max(0, currentIndex), photos.length - 1);
  const currentPhoto = photos[safeIndex];

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowLeft' && safeIndex > 0) {
        onChangeIndex(safeIndex - 1);
      } else if (
        event.key === 'ArrowRight' &&
        safeIndex < photos.length - 1
      ) {
        onChangeIndex(safeIndex + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, safeIndex, photos.length, onChangeIndex, onClose]);

  if (!open || !currentPhoto) {
    return null;
  }

  const safeSrc = sanitizeImageSrc(currentPhoto.url);
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex < photos.length - 1;

  const statusTone =
    currentPhoto.moderationStatus === 'APPROVED'
      ? 'success'
      : currentPhoto.moderationStatus === 'REJECTED'
        ? 'danger'
        : 'warning';
  const statusLabel =
    currentPhoto.moderationStatus === 'APPROVED'
      ? t('profile.photoStatusApproved')
      : currentPhoto.moderationStatus === 'REJECTED'
        ? t('profile.photoStatusRejected')
        : t('profile.photoStatusPending');

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const deltaX = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(deltaX) < 40) return;
    if (deltaX < 0 && hasNext) {
      onChangeIndex(safeIndex + 1);
    } else if (deltaX > 0 && hasPrev) {
      onChangeIndex(safeIndex - 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#191012]/95 flex flex-col safe-top safe-bottom safe-x"
      role="dialog"
      aria-modal="true"
      aria-label={t('profile.lightboxTitle')}
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 h-[56px] shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-medium text-[#F7ECEE] tabular-nums">
            {safeIndex + 1} / {photos.length}
          </span>
          {isOwnProfile ? (
            <Badge tone={statusTone}>{statusLabel}</Badge>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#24171A] border border-[#3B252A] text-[#F7ECEE] hover:bg-[#2E1E22] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A68]"
        >
          <X className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
        </button>
      </div>

      <div
        className="flex-1 min-h-0 relative flex items-center justify-center px-4 py-2 select-none"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {hasPrev ? (
          <button
            type="button"
            onClick={() => onChangeIndex(safeIndex - 1)}
            aria-label={t('profile.lightboxPrev')}
            className="absolute left-3 z-10 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#24171A]/90 border border-[#3B252A] text-[#F7ECEE] hover:bg-[#2E1E22] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A68]"
          >
            <ChevronLeft className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </button>
        ) : null}

        <div className="relative max-w-[420px] w-full max-h-[70dvh] rounded-xl overflow-hidden border border-[#3B252A] bg-[#24171A] flex items-center justify-center">
          {safeSrc ? (
            <img
              src={safeSrc}
              alt={`${displayName} ${safeIndex + 1}`}
              referrerPolicy="no-referrer"
              className={[
                'w-full max-h-[70dvh] object-contain',
                blurred ? 'blur-xl scale-105' : '',
              ].join(' ')}
            />
          ) : null}
          {blurred ? (
            <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-[6px] bg-[#191012] border border-[#3B252A] text-[11px] font-medium text-[#F7ECEE]">
              {t('discover.blurredPhotoBadge')}
            </div>
          ) : null}
        </div>

        {hasNext ? (
          <button
            type="button"
            onClick={() => onChangeIndex(safeIndex + 1)}
            aria-label={t('profile.lightboxNext')}
            className="absolute right-3 z-10 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#24171A]/90 border border-[#3B252A] text-[#F7ECEE] hover:bg-[#2E1E22] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E05A68]"
          >
            <ChevronRight className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {isOwnProfile ? (
        <div
          className="px-4 pb-5 pt-2 max-w-[440px] w-full mx-auto flex flex-col gap-2 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {currentPhoto.moderationStatus === 'REJECTED' &&
          currentPhoto.rejectionReason ? (
            <p className="text-xs text-center text-[#F06475]">
              {currentPhoto.rejectionReason}
            </p>
          ) : null}

          <div className="flex items-center justify-center gap-2 flex-wrap">
            {currentPhoto.moderationStatus === 'PENDING_REVIEW' &&
            onCheckModeration ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => onCheckModeration(currentPhoto.photoId)}
              >
                <ShieldCheck className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                <span>{t('profile.checkReviewStatus')}</span>
              </Button>
            ) : null}

            {onReplacePhoto ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => onReplacePhoto(currentPhoto.photoId)}
              >
                <RefreshCw className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                <span>{t('profile.replacePhoto')}</span>
              </Button>
            ) : null}

            {onDeletePhoto ? (
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => onDeletePhoto(currentPhoto.photoId)}
              >
                <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                <span>{t('common.delete')}</span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
