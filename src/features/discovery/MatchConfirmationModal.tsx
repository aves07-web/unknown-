import { Heart } from 'lucide-react';
import { PublicProfileDTO } from '../../domain';
import { Avatar, Badge, Button, ModalSheet } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface MatchConfirmationModalProps {
  open: boolean;
  ownProfile: PublicProfileDTO | null;
  matchedProfile: PublicProfileDTO | null;
  onSendMessage: () => void;
  onKeepBrowsing: () => void;
}

export function MatchConfirmationModal({
  open,
  ownProfile,
  matchedProfile,
  onSendMessage,
  onKeepBrowsing,
}: MatchConfirmationModalProps) {
  const { t } = useI18n();

  if (!matchedProfile) {
    return null;
  }

  return (
    <ModalSheet
      open={open}
      onClose={onKeepBrowsing}
      title={t('discover.matchModalTitle')}
      closeLabel={t('common.close')}
    >
      <div className="flex flex-col items-center text-center gap-5 py-2">
        <div className="flex items-center justify-center gap-3">
          <div className="rounded-full p-0.5 ring-2 ring-[#F5A623] dark:ring-[#FFB84D]">
            <Avatar
              src={ownProfile?.avatarUrl ?? ownProfile?.photoUrls[0]}
              alt={ownProfile?.displayName ?? 'You'}
              initials={(ownProfile?.displayName ?? 'U').slice(0, 2)}
              size="xl"
            />
          </div>
          <div className="w-9 h-9 rounded-full bg-[#F5A623] dark:bg-[#FFB84D] text-[#09090B] flex items-center justify-center shrink-0">
            <Heart className="w-4 h-4 stroke-[2]" aria-hidden="true" />
          </div>
          <div className="rounded-full p-0.5 ring-2 ring-[#F5A623] dark:ring-[#FFB84D]">
            <Avatar
              src={matchedProfile.avatarUrl ?? matchedProfile.photoUrls[0]}
              alt={matchedProfile.displayName}
              initials={matchedProfile.displayName.slice(0, 2)}
              size="xl"
            />
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 max-w-[300px]">
          <Badge tone="signal">{t('discover.matchModalTitle')}</Badge>
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('discover.matchModalBody').replace(
              '{name}',
              matchedProfile.displayName
            )}
          </p>
        </div>

        <div className="w-full flex flex-col gap-2.5">
          <Button variant="primary" fullWidth onClick={onSendMessage}>
            {t('discover.matchSendMessage')}
          </Button>
          <Button variant="secondary" fullWidth onClick={onKeepBrowsing}>
            {t('discover.matchKeepBrowsing')}
          </Button>
        </div>
      </div>
    </ModalSheet>
  );
}
