import React from 'react';
import { Camera, Lock, MoreHorizontal } from 'lucide-react';
import { PublicProfileDTO, sanitizeImageSrc } from '../../domain';
import { Button, Card, InterestChip } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface ProfileLayoutProps {
  profile: PublicProfileDTO;
  isOwnProfile: boolean;
  isMatched?: boolean;
  forceHidePhotos?: boolean;
  hiddenPhotosNotice?: string;
  bleedClassName?: string;
  onOpenMenu: () => void;
  onUploadSinglePhoto?: () => void;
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

export function ProfileLayout({
  profile,
  isOwnProfile,
  isMatched = false,
  forceHidePhotos = false,
  hiddenPhotosNotice,
  bleedClassName = '-mx-4 -mt-5',
  onOpenMenu,
  onUploadSinglePhoto,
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

  const metadataItems: string[] = [t(`profile.cities.${profile.city}`)];
  if (profile.isVerified18Plus) {
    metadataItems.push(t('common.verified18'));
  }
  if (isOwnProfile && !profile.visibilitySettings.discoveryVisible) {
    metadataItems.push(t('profile.togglePaused'));
  }

  return (
    <div className="flex flex-col pb-2">
      {/* Cover Photo Header & Overlapping Centered Avatar */}
      <div className={bleedClassName}>
        <div className="relative h-[160px] w-full overflow-hidden border-b border-[#EEDCD6] dark:border-[#3B252A] bg-[#FCE4E6] dark:bg-[#3D1F25]">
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

          <button
            type="button"
            onClick={onOpenMenu}
            aria-label={
              isOwnProfile
                ? t('profile.menuButtonSelf')
                : t('profile.menuButtonVisitor')
            }
            className="absolute top-3 right-3 z-10 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full bg-[#FFFFFF]/90 dark:bg-[#24171A]/90 border border-[#EEDCD6] dark:border-[#3B252A] text-[#2D1619] dark:text-[#F7ECEE] hover:bg-[#FFFFFF] dark:hover:bg-[#24171A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]"
          >
            <MoreHorizontal className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </button>
        </div>

        <div className="-mt-12 flex justify-center relative z-10">
          <div className="w-24 h-24 rounded-full border-4 border-[#FFF8F5] dark:border-[#191012] bg-[#FCE4E6] dark:bg-[#3D1F25] overflow-hidden flex items-center justify-center">
            {isMatchedOnlyLocked ? (
              <div className="w-full h-full bg-[#FBF0EC] dark:bg-[#2E1E22] flex items-center justify-center text-[#75565B] dark:text-[#B89AA0]">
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
              <span className="text-2xl font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                {getInitials(profile.displayName)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Centered Identity Block */}
      <div className="mt-3 flex flex-col items-center text-center gap-2">
        <div className="flex flex-col items-center gap-0.5">
          <h2 className="text-xl font-semibold tracking-tight text-[#2D1619] dark:text-[#F7ECEE]">
            {profile.displayName},{' '}
            <span className="tabular-nums">{profile.age}</span>
          </h2>
          <p className="text-xs text-[#75565B] dark:text-[#B89AA0]">
            {metadataItems.join(' · ')}
          </p>
        </div>

        {profile.intention ? (
          <span className="inline-flex items-center px-3 py-0.5 rounded-full text-xs font-medium bg-[#FBF0EC] dark:bg-[#2E1E22] text-[#75565B] dark:text-[#B89AA0] border border-[#EEDCD6] dark:border-[#3B252A]">
            {t(`profile.intentionOptions.${profile.intention}`)}
          </span>
        ) : null}

        {profile.bio.trim().length > 0 ? (
          <p className="text-sm leading-relaxed text-[#2D1619] dark:text-[#F7ECEE] max-w-[340px] break-words pt-0.5">
            {profile.bio}
          </p>
        ) : isOwnProfile ? (
          <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0] max-w-[300px] pt-0.5">
            {t('profile.bioEmpty')}
          </p>
        ) : null}

        {profile.interests.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-1.5 max-w-[360px] pt-0.5">
            {profile.interests.map((tag, idx) => (
              <InterestChip
                key={tag}
                toneKey={idx}
                label={t(`profile.interestTags.${tag}`)}
              />
            ))}
          </div>
        ) : null}

        {shouldBlurPhotos && (coverSrc || avatarSrc) ? (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] bg-[#FFFFFF] dark:bg-[#24171A] border border-[#EEDCD6] dark:border-[#3B252A] text-[11px] font-medium text-[#75565B] dark:text-[#B89AA0]">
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

      {/* Single Profile Picture Section (No 4-photo upload grid) */}
      {isOwnProfile ? (
        <div className="mt-5">
          <Card padding="md" className="flex items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-sm font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                {t('profile.singlePhotoTitle')}
              </span>
              <span className="text-xs text-[#75565B] dark:text-[#B89AA0]">
                {t('profile.singlePhotoHint')}
              </span>
            </div>
            {onUploadSinglePhoto ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={photoBusy}
                onClick={onUploadSinglePhoto}
                className="shrink-0 whitespace-nowrap"
              >
                <Camera className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                {avatarSrc
                  ? t('profile.replacePhoto')
                  : t('profile.uploadPhotoButton')}
              </Button>
            ) : null}
          </Card>
        </div>
      ) : isMatchedOnlyLocked ? (
        <div className="mt-5 rounded-xl border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A] px-4 py-4 flex items-center justify-center gap-2 text-center">
          <Lock
            className="w-4 h-4 shrink-0 text-[#75565B] dark:text-[#B89AA0] stroke-[1.75]"
            aria-hidden="true"
          />
          <span className="text-xs text-[#75565B] dark:text-[#B89AA0]">
            {hiddenPhotosNotice ?? t('discover.photoLockedBody')}
          </span>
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
              <span className="text-xs font-medium text-[#75565B] dark:text-[#B89AA0]">
                {prompt.questionKey === 'weekend'
                  ? t('discover.promptWeekend')
                  : t('discover.promptConversation')}
              </span>
              <p className="text-sm text-[#2D1619] dark:text-[#F7ECEE]">
                {prompt.answer}
              </p>
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}
