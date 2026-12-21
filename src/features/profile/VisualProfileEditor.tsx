import React, { useRef, useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  MAX_COMPRESSED_PHOTO_BYTES,
  MAX_PHOTOS_PER_PROFILE,
  isDomainError,
  sanitizeImageSrc,
} from '../../domain';
import { Button } from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  ProcessedPhotoResult,
  processProfilePhotoForUpload,
} from './photoPipeline';

export interface VisualGalleryItem {
  photoId: string;
  url: string;
}

export interface VisualProfileEditorProps {
  displayName: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  galleryPhotos: VisualGalleryItem[];
  disabled?: boolean;
  onSaveAvatar: (
    processed: ProcessedPhotoResult,
    filename: string
  ) => Promise<void> | void;
  onRemoveAvatar?: () => Promise<void> | void;
  onSaveCover: (
    processed: ProcessedPhotoResult,
    filename: string
  ) => Promise<void> | void;
  onRemoveCover?: () => Promise<void> | void;
  onAddGalleryPhoto: (
    processed: ProcessedPhotoResult,
    orderIndex: number,
    filename: string
  ) => Promise<void> | void;
  onReplaceGalleryPhoto: (
    photoId: string,
    processed: ProcessedPhotoResult,
    filename: string
  ) => Promise<void> | void;
  onDeleteGalleryPhoto: (photoId: string) => Promise<void> | void;
}

type UploadTarget =
  | { kind: 'avatar' }
  | { kind: 'cover' }
  | { kind: 'galleryAdd'; orderIndex: number }
  | { kind: 'galleryReplace'; photoId: string };

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'AL';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function VisualProfileEditor({
  displayName,
  avatarUrl,
  coverUrl,
  galleryPhotos,
  disabled = false,
  onSaveAvatar,
  onRemoveAvatar,
  onSaveCover,
  onRemoveCover,
  onAddGalleryPhoto,
  onReplaceGalleryPhoto,
  onDeleteGalleryPhoto,
}: VisualProfileEditorProps) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const targetRef = useRef<UploadTarget>({ kind: 'avatar' });

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | undefined>();
  const [statusText, setStatusText] = useState<string | undefined>();

  const triggerSelect = (target: UploadTarget) => {
    if (disabled || busy) return;
    targetRef.current = target;
    fileInputRef.current?.click();
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorText(undefined);
    setStatusText(undefined);

    const allowedTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setErrorText(t('onboarding.photoInvalidFormatError'));
      return;
    }

    const target = targetRef.current;
    setBusy(true);
    try {
      const processed = await processProfilePhotoForUpload(file);
      if (processed.byteSize >= MAX_COMPRESSED_PHOTO_BYTES) {
        setErrorText(t('onboarding.photoTooLargeError'));
        return;
      }

      const kb = (processed.byteSize / 1024).toFixed(1);
      if (target.kind === 'avatar') {
        await onSaveAvatar(processed, file.name);
        setStatusText(
          `${t('profile.avatarUpdated')} (${kb} KB · ${processed.width}×${processed.height})`
        );
      } else if (target.kind === 'cover') {
        await onSaveCover(processed, file.name);
        setStatusText(
          `${t('profile.coverUpdated')} (${kb} KB · ${processed.width}×${processed.height})`
        );
      } else if (target.kind === 'galleryAdd') {
        await onAddGalleryPhoto(processed, target.orderIndex, file.name);
        setStatusText(
          `${t('profile.photoAdded')} (${kb} KB · ${processed.width}×${processed.height})`
        );
      } else {
        await onReplaceGalleryPhoto(target.photoId, processed, file.name);
        setStatusText(
          `${t('profile.photoReplaced')} (${kb} KB · ${processed.width}×${processed.height})`
        );
      }
    } catch (err) {
      setErrorText(
        isDomainError(err) ? err.message : t('onboarding.photoTooLargeError')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGallery = async (photoId: string) => {
    if (disabled || busy) return;
    setErrorText(undefined);
    setStatusText(undefined);
    setBusy(true);
    try {
      await onDeleteGalleryPhoto(photoId);
      setStatusText(t('profile.photoDeleted'));
    } catch (err) {
      setErrorText(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  const safeCover = sanitizeImageSrc(coverUrl);
  const safeAvatar = sanitizeImageSrc(avatarUrl);
  const emptySlots = Math.max(0, MAX_PHOTOS_PER_PROFILE - galleryPhotos.length);

  return (
    <div className="flex flex-col gap-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Instagram-style Cover + Centered Overlapping Avatar */}
      <div className="rounded-[12px] border border-[#E4E4E7] dark:border-[#262626] overflow-hidden bg-[#FFFFFF] dark:bg-[#111111]">
        <div className="relative h-[132px] w-full bg-[#FCE4E6] dark:bg-[#3D1F25] border-b border-[#E4E4E7] dark:border-[#262626]">
          {safeCover ? (
            <img
              src={safeCover}
              alt={t('onboarding.coverHeading')}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : null}

          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy || disabled}
              onClick={() => triggerSelect({ kind: 'cover' })}
              className="min-h-[40px] px-3 rounded-full bg-[#FFFFFF]/95 dark:bg-[#111111]/95 border border-[#E4E4E7] dark:border-[#262626] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
              <span>
                {busy
                  ? t('onboarding.photoCompressing')
                  : safeCover
                    ? t('profile.changeCoverPhoto')
                    : t('onboarding.addCoverButton')}
              </span>
            </button>

            {safeCover && onRemoveCover ? (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void onRemoveCover()}
                aria-label={t('onboarding.removeCoverButton')}
                className="min-h-[40px] min-w-[40px] rounded-full bg-[#FFFFFF]/95 dark:bg-[#111111]/95 border border-[#E4E4E7] dark:border-[#262626] text-[#9B1C2E] dark:text-[#F06475] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="-mt-12 px-4 pb-4 flex flex-col items-center gap-2.5 relative z-10">
          <div className="w-24 h-24 rounded-full border-4 border-[#FFFFFF] dark:border-[#111111] bg-[#FCE4E6] dark:bg-[#3D1F25] overflow-hidden flex items-center justify-center">
            {safeAvatar ? (
              <img
                src={safeAvatar}
                alt={displayName || t('onboarding.photoHeading')}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xl font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {getInitials(displayName)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy || disabled}
              onClick={() => triggerSelect({ kind: 'avatar' })}
            >
              {safeAvatar ? (
                <Camera className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              ) : (
                <Upload className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              )}
              <span>
                {busy
                  ? t('onboarding.photoCompressing')
                  : safeAvatar
                    ? t('onboarding.photoChangeButton')
                    : t('onboarding.photoSelectButton')}
              </span>
            </Button>

            {safeAvatar && onRemoveAvatar ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || disabled}
                onClick={() => void onRemoveAvatar()}
              >
                <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                <span>{t('onboarding.photoRemoveButton')}</span>
              </Button>
            ) : null}
          </div>

          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] text-center">
            {t('onboarding.photoOptionalHint')}
          </p>
        </div>
      </div>

      {/* 2x2 Square Gallery Grid (up to 4 photos) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#71717A] dark:text-[#A1A1AA]">
            {t('profile.gallerySectionTitle')}
          </span>
          <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
            {galleryPhotos.length}/{MAX_PHOTOS_PER_PROFILE}
          </span>
        </div>
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] -mt-1">
          {t('profile.gallerySubtitle')}
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          {galleryPhotos.map((item, idx) => {
            const safeSrc = sanitizeImageSrc(item.url);
            return (
              <div
                key={item.photoId}
                className="relative aspect-square w-full rounded-[12px] overflow-hidden border border-[#E4E4E7] dark:border-[#262626] bg-[#F4F4F5] dark:bg-[#18181B]"
              >
                {safeSrc ? (
                  <img
                    src={safeSrc}
                    alt={`${displayName || 'Profile'} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : null}

                <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy || disabled}
                    onClick={() =>
                      triggerSelect({
                        kind: 'galleryReplace',
                        photoId: item.photoId,
                      })
                    }
                    aria-label={t('profile.replacePhoto')}
                    className="min-h-[36px] min-w-[36px] rounded-full bg-[#FFFFFF]/95 dark:bg-[#111111]/95 border border-[#E4E4E7] dark:border-[#262626] text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || disabled}
                    onClick={() => void handleDeleteGallery(item.photoId)}
                    aria-label={t('common.delete')}
                    className="min-h-[36px] min-w-[36px] rounded-full bg-[#FFFFFF]/95 dark:bg-[#111111]/95 border border-[#E4E4E7] dark:border-[#262626] text-[#9B1C2E] dark:text-[#F06475] inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}

          {Array.from({ length: emptySlots }).map((_, emptyIdx) => (
            <button
              key={`editor-empty-slot-${emptyIdx}`}
              type="button"
              disabled={busy || disabled}
              onClick={() =>
                triggerSelect({
                  kind: 'galleryAdd',
                  orderIndex: galleryPhotos.length,
                })
              }
              className="aspect-square w-full rounded-[12px] border border-dashed border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FAFAFA] dark:bg-[#0A0A0A] hover:border-[#DC2636] dark:hover:border-[#E53945] flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#DC2636] dark:hover:text-[#E53945] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
              <span>{t('profile.addPhotoSlot')}</span>
            </button>
          ))}
        </div>
      </div>

      {statusText ? (
        <p
          role="status"
          className="text-xs font-medium text-[#246B45] dark:text-[#6DD39C] text-center"
        >
          {statusText}
        </p>
      ) : null}

      {errorText ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2 text-xs text-[#9B1C2E] dark:text-[#F06475]"
        >
          {errorText}
        </div>
      ) : null}
    </div>
  );
}
