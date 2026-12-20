import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldOff } from 'lucide-react';
import { BlockEntryDTO, isDomainError } from '../../domain';
import {
  Button,
  Card,
  EmptyState,
  ModalSheet,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import { getSafetyRepository } from '../../repositories';

export interface BlockListSheetProps {
  open: boolean;
  onClose: () => void;
}

export function BlockListSheet({ open, onClose }: BlockListSheetProps) {
  const { locale, t } = useI18n();
  const safetyRepo = useMemo(() => getSafetyRepository(), []);
  const [blocks, setBlocks] = useState<BlockEntryDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();

  const loadBlocks = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const items = await safetyRepo.listBlocks();
      setBlocks(items);
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }, [safetyRepo, t]);

  useEffect(() => {
    if (open) {
      void loadBlocks();
    }
  }, [open, loadBlocks]);

  const handleUnblock = async (blockId: string) => {
    setBusyId(blockId);
    setError(undefined);
    try {
      await safetyRepo.unblock(blockId);
      setBlocks((prev) => prev.filter((b) => b.blockId !== blockId));
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={t('profile.blockListTitle')}
      closeLabel={t('common.close')}
    >
      {loading ? (
        <div className="flex flex-col gap-3">
          <SkeletonRow lines={2} showAvatar={false} label={t('common.loading')} />
        </div>
      ) : error ? (
        <EmptyState
          icon={<ShieldOff className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />}
          title={t('profile.blockListTitle')}
          body={error}
          actionLabel={t('common.retry')}
          onAction={() => void loadBlocks()}
        />
      ) : blocks.length === 0 ? (
        <EmptyState
          icon={<ShieldOff className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />}
          title={t('profile.blockListTitle')}
          body={t('profile.blockListEmpty')}
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {blocks.map((item) => (
            <Card
              key={item.blockId}
              padding="sm"
              className="flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex flex-col">
                <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {item.blockedLabel}
                </span>
                <span className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                  {new Date(item.createdAtIso).toLocaleDateString(
                    locale === 'bn' ? 'bn-BD' : 'en-US'
                  )}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={busyId === item.blockId}
                onClick={() => void handleUnblock(item.blockId)}
              >
                {t('profile.unblockButton')}
              </Button>
            </Card>
          ))}
        </div>
      )}
    </ModalSheet>
  );
}
