import React from 'react';
import { Lock, MapPin, MoreHorizontal, Plus } from 'lucide-react';
import {
  MAX_PHOTOS_PER_PROFILE,
  ProfilePhoto,
  PublicProfileDTO,
  formatGenderLabel,
  formatInterestLabel,
  formatLocationLabel,
  sanitizeImageSrc,
} from '../../domain';
import { Badge, Card, InterestChip } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface ProfileLayoutProps {
  profile: PublicProfileDTO;
  isOwnProfile: boolean;
  isMatched?: boolean;
  forceHidePhotos?: boolean;
  hiddenPhotosNotice?: string;
  bleedClassName?: string;
  bottomClassName?: string;
  hideMenu?: boolean;
  onOpenMenu?: () => void;
  onAddGridPhoto?: (orderIndex: number) => void;
  onSelectGridPhoto?: (index: number) => void;
  photoBusy?: boolean;
  photoFeedback?: { tone: 'neutral' | 'error'; text: string } | null;
  visitorActions?: React.ReactNode;
}

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function getVisibleProfileGridPhotos(
  profile: PublicProfileDTO,
  isOwnProfile: boolean
): ProfilePhoto[] {
  const rawSource: ProfilePhoto[] =
    profile.galleryPhotos?.length > 0
      ? profile.galleryPhotos
      : profile.photos?.length > 0
        ? profile.photos
        : profile.photoUrls.map((url, idx) => ({
            photoId: `url_${idx}`,
            url,
            orderIndex: idx,
            moderationStatus: 'APPROVED',
            uploadedAtIso: '',
          }));

  const filtered = isOwnProfile
    ? rawSource
    : rawSource.filter((photo) => photo.moderationStatus === 'APPROVED');

  return [...filtered]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .slice(0, MAX_PHOTOS_PER_PROFILE);
}

export function ProfileLayout({
  profile,
  isOwnProfile,
  isMatched = false,
  forceHidePhotos = false,
  hiddenPhotosNotice,
  bleedClassName = '-mx-4 -mt-5',
  bottomClassName = 'pb-28',
  hideMenu = false,
  onOpenMenu,
  onAddGridPhoto,
  onSelectGridPhoto,
  photoBusy = false,
  photoFeedback = null,
  visitorActions,
}: ProfileLayoutProps) {
  const { t } = useI18n();

  const isMatchedOnlyLocked =
    !isOwnProfile &&
    (forceHidePhotos ||
      (!isMatched &&
        profile.visibilitySettings.photoVisibility === 'MATCHED_ONLY'));
  const shouldBlurPhotos =
    !isOwnProfile &&
    !isMatched &&
    !forceHidePhotos &&
    Boolean(profile.visibilitySettings.blurPhotosUntilMatched);

  const coverSrc = !isMatchedOnlyLocked
    ? sanitizeImageSrc(profile.coverPhotoUrl)
    : null;
  const avatarSrc = !isMatchedOnlyLocked
    ? sanitizeImageSrc(profile.avatarUrl ?? profile.photoUrls[0])
    : null;

  const gridPhotos = isMatchedOnlyLocked
    ? []
    : getVisibleProfileGridPhotos(profile, isOwnProfile);

  const emptySlotCount = isOwnProfile
    ? Math.max(0, MAX_PHOTOS_PER_PROFILE - gridPhotos.length)
    : 0;

  const locationLabel = formatLocationLabel(profile, t);
  const genderLabel = formatGenderLabel(profile, t);
  const interestedInLabel = t(`profile.lookingForOptions.${profile.interestedIn}`);

  return (
    <div className={['flex flex-col', bottomClassName].join(' ')}>
      {/* Cover Photo Header & Overlapping Centered Avatar */}
      <div className={bleedClassName}>
        <div className="relative h-[160px] w-full overflow-hidden border-b border-[#E4E4E7] dark:border-[#262626] bg-[#FCE4E6] dark:bg-[#3D1F25]">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={`${profile.displayName} cover`}
              referrerPolicy="no-referrer"
              className={[
                'w-full h-full object-cover',
                shouldBlurPhotos ? 'blur-lg scale-105' : '',
              ].join(' ')}
            />
          ) : null}

          {!hideMenu && onOpenMenu ? (
            <button
              type="button"
              onClick={onOpenMenu}
              aria-label={
                isOwnProfile
                  ? t('profile.menuButtonSelf')
                  : t('profile.menuButtonVisitor')
              }
              className="absolute top-3 right-3 z-10 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#FFFFFF]/90 dark:bg-[#111111]/90 border border-[#E4E4E7] dark:border-[#262626] text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#FFFFFF] dark:hover:bg-[#111111] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <MoreHorizontal className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="-mt-12 flex justify-center relative z-10">
          <div className="w-24 h-24 rounded-full border-4 border-[#FFFFFF] dark:border-[#000000] bg-[#FCE4E6] dark:bg-[#3D1F25] overflow-hidden flex items-center justify-center">
            {isMatchedOnlyLocked ? (
              <div className="w-full h-full bg-[#F4F4F5] dark:bg-[#18181B] flex items-center justify-center text-[#71717A] dark:text-[#A1A1AA]">
                <Lock className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />
              </div>
            ) : avatarSrc ? (
              <img
                src={avatarSrc}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className={[
                  'w-full h-full object-cover',
                  shouldBlurPhotos ? 'blur-md scale-105' : '',
                ].join(' ')}
              />
            ) : (
              <span className="text-2xl font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {getInitials(profile.displayName)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Centered Identity Block */}
      <div className="mt-3 flex flex-col items-center text-center gap-2">
        <div className="flex flex-col items-center gap-1">
          <h2 className="text-xl font-semibold tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
            {profile.displayName},{' '}
            <span className="tabular-nums">{profile.age}</span>
          </h2>

          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 shrink-0 stroke-[1.75]" aria-hidden="true" />
              <span>{locationLabel}</span>
            </span>
            {profile.isVerified18Plus ? (
              <span>· {t('common.verified18')}</span>
            ) : null}
            {isOwnProfile && !profile.visibilitySettings.discoveryVisible ? (
              <span className="text-[#DC2636] dark:text-[#E53945] font-medium">
                · {t('profile.togglePaused')}
              </span>
            ) : null}
          </div>

          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {genderLabel} · {t('profile.interestedInPrefix')} {interestedInLabel}
          </p>
        </div>

        {profile.intention ? (
          <span className="inline-flex items-center px-3 py-0.5 rounded-full text-xs font-medium bg-[#F4F4F5] dark:bg-[#18181B] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]">
            {t(`profile.intentionOptions.${profile.intention}`)}
          </span>
        ) : null}

        {profile.bio.trim().length > 0 ? (
          <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA] max-w-[360px] break-words pt-0.5">
            {profile.bio}
          </p>
        ) : isOwnProfile ? (
          <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA] max-w-[320px] pt-0.5">
            {t('profile.bioEmpty')}
          </p>
        ) : null}

        {profile.interests.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-1.5 max-w-[380px] pt-1">
            {profile.interests.map((tag, idx) => (
              <InterestChip
                key={tag}
                toneKey={idx}
                label={formatInterestLabel(tag, t)}
              />
            ))}
          </div>
        ) : null}

        {shouldBlurPhotos && (coverSrc || avatarSrc || gridPhotos.length > 0) ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] bg-[#FFFFFF] dark:bg-[#111111] border border-[#E4E4E7] dark:border-[#262626] text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
            {t('discover.blurredPhotoBadge')}
          </span>
        ) : null}

        {!isOwnProfile && visitorActions ? (
          <div className="w-full pt-2">{visitorActions}</div>
        ) : null}
      </div>

      {photoFeedback ? (
        <p
          role={photoFeedback.tone === 'error' ? 'alert' : 'status'}
          className={[
            'mt-3 text-xs text-center',
            photoFeedback.tone === 'error'
              ? 'text-[#9B1C2E] dark:text-[#F06475]'
              : 'text-[#246B45] dark:text-[#6DD39C]',
          ].join(' ')}
        >
          {photoFeedback.text}
        </p>
      ) : null}

      {/* Instagram-inspired 2x2 Photo Grid */}
      {isMatchedOnlyLocked ? (
        <div className="mt-5 rounded-xl border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111] px-4 py-4 flex items-center justify-center gap-2 text-center">
          <Lock
            className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
            aria-hidden="true"
          />
          <span className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {hiddenPhotosNotice ?? t('discover.photoLockedBody')}
          </span>
        </div>
      ) : isOwnProfile || gridPhotos.length > 0 ? (
        <div className="mt-5 flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#71717A] dark:text-[#A1A1AA]">
              {t('profile.gallerySectionTitle')}
            </h3>
            {isOwnProfile ? (
              <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                {gridPhotos.length}/{MAX_PHOTOS_PER_PROFILE}
              </span>
            ) : null}
          </div>

          {isOwnProfile ? (
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] -mt-1">
              {t('profile.gallerySubtitle')}
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5">
            {gridPhotos.map((photo, index) => {
              const safeSrc = sanitizeImageSrc(photo.url);
              const isPending = photo.moderationStatus === 'PENDING_REVIEW';
              const isRejected = photo.moderationStatus === 'REJECTED';

              return (
                <button
                  key={photo.photoId}
                  type="button"
                  onClick={() => onSelectGridPhoto?.(index)}
                  aria-label={`${profile.displayName} ${index + 1}`}
                  className="relative aspect-square w-full rounded-[12px] overflow-hidden border border-[#E4E4E7] dark:border-[#262626] bg-[#F4F4F5] dark:bg-[#18181B] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
                >
                  {safeSrc ? (
                    <img
                      src={safeSrc}
                      alt={`${profile.displayName} ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className={[
                        'w-full h-full object-cover',
                        shouldBlurPhotos ? 'blur-md scale-105' : '',
                      ].join(' ')}
                    />
                  ) : null}

                  {isOwnProfile && (isPending || isRejected) ? (
                    <div className="absolute top-2 left-2">
                      <Badge tone={isRejected ? 'danger' : 'warning'}>
                        {isRejected
                          ? t('profile.photoStatusRejected')
                          : t('profile.photoStatusPending')}
                      </Badge>
                    </div>
                  ) : null}
                </button>
              );
            })}

            {Array.from({ length: emptySlotCount }).map((_, emptyIdx) => (
              <button
                key={`empty-slot-${emptyIdx}`}
                type="button"
                disabled={photoBusy}
                onClick={() => onAddGridPhoto?.(gridPhotos.length)}
                className="aspect-square w-full rounded-[12px] border border-dashed border-[#D4D4D8] dark:border-[#3F3F46] bg-[#FAFAFA] dark:bg-[#0A0A0A] hover:border-[#DC2636] dark:hover:border-[#E53945] flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#DC2636] dark:hover:text-[#E53945] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
                <span>{t('profile.addPhotoSlot')}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Optional Profile Prompts */}
      {profile.prompts.length > 0 ? (
        <div className="mt-4 flex flex-col gap-2">
          {profile.prompts.map((prompt) => (
            <Card
              key={prompt.promptId}
              padding="md"
              className="flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
                {prompt.questionKey === 'weekend'
                  ? t('discover.promptWeekend')
                  : t('discover.promptConversation')}
              </span>
              <p className="text-sm text-[#09090B] dark:text-[#FAFAFA]">
                {prompt.answer}
              </p>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}
