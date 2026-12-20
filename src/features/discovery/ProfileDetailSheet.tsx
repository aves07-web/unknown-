import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Heart,
  Link2,
  MessageCircle,
  ShieldAlert,
  UserMinus,
  UserX,
  X,
} from 'lucide-react';
import {
  PublicProfileDTO,
  SafetyReportReason,
  isDomainError,
} from '../../domain';
import { Button, Card, ModalSheet } from '../../components/ui';
import { useI18n } from '../../i18n';
import { getSafetyRepository } from '../../repositories';
import { PhotoLightboxModal } from '../profile/PhotoLightboxModal';
import {
  ProfileLayout,
  getVisibleProfileGridPhotos,
} from '../profile/ProfileLayout';

export interface ProfileDetailSheetProps {
  profile: PublicProfileDTO | null;
  open: boolean;
  isMatched?: boolean;
  forceHidePhotos?: boolean;
  hiddenPhotosNotice?: string;
  reportTargetType?: 'PROFILE' | 'MATCH';
  reportTargetId?: string;
  initialSafetyMode?: 'none' | 'block' | 'report';
  onClose: () => void;
  onBlocked: (profileId: string) => void;
  onLike?: () => void;
  onPass?: () => void;
  likeDisabled?: boolean;
  passDisabled?: boolean;
  onMessage?: () => void;
  onUnmatch?: () => void;
}

const REPORT_REASONS: SafetyReportReason[] = [
  'HARASSMENT',
  'THREATS_VIOLENCE',
  'SEXUAL_HARASSMENT',
  'NON_CONSENSUAL_CONTENT',
  'UNDERAGE_SUSPICION',
  'SCAM_FRAUD',
  'IMPERSONATION_OR_FAKE',
  'SPAM',
  'OTHER',
];

export function ProfileDetailSheet({
  profile,
  open,
  isMatched = false,
  forceHidePhotos = false,
  hiddenPhotosNotice,
  reportTargetType = 'PROFILE',
  reportTargetId,
  initialSafetyMode = 'none',
  onClose,
  onBlocked,
  onLike,
  onPass,
  likeDisabled = false,
  passDisabled = false,
  onMessage,
  onUnmatch,
}: ProfileDetailSheetProps) {
  const { t } = useI18n();
  const safetyRepo = useMemo(() => getSafetyRepository(), []);

  const [menuOpen, setMenuOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [safetyMode, setSafetyMode] = useState<'none' | 'block' | 'report'>(
    initialSafetyMode
  );
  const [reason, setReason] = useState<SafetyReportReason>('HARASSMENT');
  const [details, setDetails] = useState('');
  const [safetyError, setSafetyError] = useState<string | undefined>();
  const [reportReceipt, setReportReceipt] = useState<string | undefined>();
  const [copiedLink, setCopiedLink] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSafetyMode(initialSafetyMode);
      setMenuOpen(initialSafetyMode !== 'none');
      setLightboxIndex(null);
      setSafetyError(undefined);
      setReportReceipt(undefined);
      setCopiedLink(false);
    } else {
      setMenuOpen(false);
      setLightboxIndex(null);
    }
  }, [open, initialSafetyMode]);

  const resetAndClose = () => {
    setMenuOpen(false);
    setLightboxIndex(null);
    setSafetyMode('none');
    setDetails('');
    setSafetyError(undefined);
    setReportReceipt(undefined);
    setCopiedLink(false);
    onClose();
  };

  if (!profile) {
    return null;
  }

  const resolvedTargetId = reportTargetId ?? profile.profileId;

  const handleCopyProfileLink = async () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/#profile/${encodeURIComponent(profile.profileId)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedLink(true);
    } catch {
      setCopiedLink(true);
    }
  };

  const handleConfirmBlock = async () => {
    setBusy(true);
    setSafetyError(undefined);
    try {
      await safetyRepo.blockTarget(reportTargetType, resolvedTargetId);
      setSafetyMode('none');
      setMenuOpen(false);
      onBlocked(profile.profileId);
      resetAndClose();
    } catch (err) {
      setSafetyError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReport = async (event: React.FormEvent) => {
    event.preventDefault();
    setSafetyError(undefined);
    setBusy(true);
    try {
      await safetyRepo.submitReport({
        targetType: reportTargetType,
        targetId: resolvedTargetId,
        reason,
        details,
      });
      setReportReceipt(t('discover.reportSubmitted'));
      setSafetyMode('none');
      setMenuOpen(false);
      setDetails('');
    } catch (err) {
      setSafetyError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  const visitorActions =
    onPass || onLike ? (
      <div className="grid grid-cols-2 gap-2.5 max-w-[300px] mx-auto">
        {onPass ? (
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            disabled={passDisabled}
            onClick={onPass}
          >
            <X className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            <span>{t('discover.passButton')}</span>
          </Button>
        ) : null}
        {onLike ? (
          <Button
            variant="primary"
            size="sm"
            fullWidth
            disabled={likeDisabled}
            onClick={onLike}
          >
            <Heart className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            <span>{t('discover.likeButton')}</span>
          </Button>
        ) : null}
      </div>
    ) : onMessage ? (
      <div className="max-w-[220px] mx-auto">
        <Button variant="primary" size="sm" fullWidth onClick={onMessage}>
          <MessageCircle className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          <span>{t('matches.viewProfileAction')}</span>
        </Button>
      </div>
    ) : undefined;

  const menuSheetTitle =
    safetyMode === 'block'
      ? t('discover.blockConfirmTitle')
      : safetyMode === 'report'
        ? t('discover.reportTitle')
        : t('profile.menuSheetTitleVisitor');

  const isMatchedOnlyLocked =
    forceHidePhotos ||
    (!isMatched &&
      profile.visibilitySettings.photoVisibility === 'MATCHED_ONLY');
  const shouldBlurPhotos =
    !isMatched &&
    !forceHidePhotos &&
    Boolean(profile.visibilitySettings.blurPhotosUntilMatched);
  const visitorGridPhotos = isMatchedOnlyLocked
    ? []
    : getVisibleProfileGridPhotos(profile, false);

  return (
    <>
      <ModalSheet
        open={open}
        onClose={resetAndClose}
        title={profile.displayName}
        closeLabel={t('common.close')}
      >
        <div className="-mx-4 -my-4 px-4 py-4 bg-[#FFFFFF] dark:bg-[#000000] min-h-full flex flex-col gap-3">
          {reportReceipt ? (
            <div className="rounded-[8px] border border-[#C5E4D3] dark:border-[#2A4F3B] bg-[#E6F4EC] dark:bg-[#1B3326] px-3 py-2.5 text-xs text-[#246B45] dark:text-[#6DD39C]">
              {reportReceipt}
            </div>
          ) : null}

          <ProfileLayout
            profile={profile}
            isOwnProfile={false}
            isMatched={isMatched}
            forceHidePhotos={forceHidePhotos}
            hiddenPhotosNotice={hiddenPhotosNotice}
            bleedClassName="-mx-4 -mt-4"
            bottomClassName="pb-10"
            onOpenMenu={() => {
              setSafetyMode('none');
              setSafetyError(undefined);
              setCopiedLink(false);
              setMenuOpen(true);
            }}
            onSelectGridPhoto={(index) => setLightboxIndex(index)}
            visitorActions={visitorActions}
          />
        </div>
      </ModalSheet>

      <PhotoLightboxModal
        open={open && !isMatchedOnlyLocked && lightboxIndex !== null}
        photos={visitorGridPhotos}
        currentIndex={lightboxIndex ?? 0}
        displayName={profile.displayName}
        isOwnProfile={false}
        blurred={shouldBlurPhotos}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => setLightboxIndex(null)}
      />

      <ModalSheet
        open={open && menuOpen}
        onClose={() => {
          if (!busy) {
            setMenuOpen(false);
            setSafetyMode('none');
          }
        }}
        title={menuSheetTitle}
        closeLabel={t('common.close')}
      >
        {safetyMode === 'block' ? (
          <div className="flex flex-col gap-3.5">
            <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              {t('discover.blockConfirmBody')}
            </p>
            {safetyError ? (
              <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                {safetyError}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setSafetyMode('none');
                  setMenuOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={busy}
                onClick={() => void handleConfirmBlock()}
              >
                {t('discover.blockConfirmButton')}
              </Button>
            </div>
          </div>
        ) : safetyMode === 'report' ? (
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="visitor-report-reason-select"
                className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
              >
                {t('discover.reportReasonLabel')}
              </label>
              <select
                id="visitor-report-reason-select"
                value={reason}
                onChange={(e) =>
                  setReason(e.target.value as SafetyReportReason)
                }
                disabled={busy}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {t(`discover.reportReasons.${r}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="visitor-report-details-input"
                className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
              >
                {t('discover.reportDetailsLabel')}
              </label>
              <textarea
                id="visitor-report-details-input"
                rows={2}
                maxLength={500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={t('discover.reportDetailsPlaceholder')}
                disabled={busy}
                className="w-full px-3 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none resize-none"
              />
            </div>

            {safetyError ? (
              <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                {safetyError}
              </p>
            ) : null}

            <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              {t('discover.reportRetentionNote')}
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setSafetyMode('none');
                  setMenuOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="danger" size="sm" loading={busy}>
                {t('discover.reportSubmitButton')}
              </Button>
            </div>
          </form>
        ) : (
          <Card
            padding="none"
            className="divide-y divide-[#E4E4E7] dark:divide-[#262626] overflow-hidden"
          >
            {profile.visibilitySettings.discoveryVisible ? (
              <button
                type="button"
                onClick={() => void handleCopyProfileLink()}
                className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  {copiedLink ? (
                    <Check
                      className="w-4 h-4 shrink-0 text-[#246B45] dark:text-[#6DD39C] stroke-[2]"
                      aria-hidden="true"
                    />
                  ) : (
                    <Link2
                      className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                    {copiedLink
                      ? t('profile.profileLinkCopied')
                      : t('profile.copyProfileLink')}
                  </span>
                </span>
              </button>
            ) : null}

            {isMatched && onUnmatch ? (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onUnmatch();
                }}
                className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer"
              >
                <UserMinus
                  className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span>{t('matches.unmatchButton')}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setSafetyError(undefined);
                setSafetyMode('report');
              }}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm font-medium text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] transition-colors cursor-pointer"
            >
              <ShieldAlert
                className="w-4 h-4 shrink-0 stroke-[1.75]"
                aria-hidden="true"
              />
              <span>{t('discover.reportAction')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSafetyError(undefined);
                setSafetyMode('block');
              }}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-3 text-left text-sm font-medium text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] transition-colors cursor-pointer"
            >
              <UserX className="w-4 h-4 shrink-0 stroke-[1.75]" aria-hidden="true" />
              <span>{t('discover.blockAction')}</span>
            </button>
          </Card>
        )}
      </ModalSheet>
    </>
  );
}
