import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, MessageCircle } from 'lucide-react';
import { MatchDTO, formatLocationLabel, isDomainError } from '../../domain';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ModalSheet,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import { getMatchRepository } from '../../repositories';
import { MatchThreadView } from './MatchThreadView';

export interface MatchesTabViewProps {
  initialMatchIdToOpen?: string | null;
  onClearInitialMatch?: () => void;
  onThreadActiveChange?: (active: boolean) => void;
}

export function MatchesTabView({
  initialMatchIdToOpen,
  onClearInitialMatch,
  onThreadActiveChange,
}: MatchesTabViewProps) {
  const { locale, t } = useI18n();
  const matchRepo = useMemo(() => getMatchRepository(), []);

  const [matches, setMatches] = useState<MatchDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeThreadMatch, setActiveThreadMatch] = useState<MatchDTO | null>(
    null
  );
  const [unmatchTarget, setUnmatchTarget] = useState<MatchDTO | null>(null);
  const [unmatching, setUnmatching] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const page = await matchRepo.listMatches(null, 20);
      const sorted = [...page.items].sort((a, b) => {
        const aTime = new Date(a.lastMessageAtIso ?? a.matchedAtIso).getTime();
        const bTime = new Date(b.lastMessageAtIso ?? b.matchedAtIso).getTime();
        return bTime - aTime;
      });
      setMatches(sorted);
      if (initialMatchIdToOpen) {
        const found = sorted.find((m) => m.matchId === initialMatchIdToOpen);
        if (found) {
          setActiveThreadMatch(found);
          onClearInitialMatch?.();
        }
      }
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }, [matchRepo, initialMatchIdToOpen, onClearInitialMatch, t]);

  useEffect(() => {
    void loadMatches();
    const unsub = matchRepo.subscribeMatchUpdates((updated) => {
      const sorted = [...updated].sort((a, b) => {
        const aTime = new Date(a.lastMessageAtIso ?? a.matchedAtIso).getTime();
        const bTime = new Date(b.lastMessageAtIso ?? b.matchedAtIso).getTime();
        return bTime - aTime;
      });
      setMatches(sorted);
      setActiveThreadMatch((prev) => {
        if (!prev) return null;
        return sorted.find((m) => m.matchId === prev.matchId) ?? prev;
      });
    });
    return () => unsub();
  }, [loadMatches, matchRepo]);

  useEffect(() => {
    onThreadActiveChange?.(Boolean(activeThreadMatch));
  }, [activeThreadMatch, onThreadActiveChange]);

  useEffect(() => {
    return () => {
      onThreadActiveChange?.(false);
    };
  }, [onThreadActiveChange]);

  const handleConfirmUnmatch = async () => {
    if (!unmatchTarget) return;
    setUnmatching(true);
    setError(undefined);
    try {
      await matchRepo.unmatch(unmatchTarget.matchId);
      setMatches((prev) =>
        prev.filter((m) => m.matchId !== unmatchTarget.matchId)
      );
      if (activeThreadMatch?.matchId === unmatchTarget.matchId) {
        setActiveThreadMatch(null);
      }
      setUnmatchTarget(null);
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
      setUnmatchTarget(null);
    } finally {
      setUnmatching(false);
    }
  };

  if (activeThreadMatch) {
    return (
      <MatchThreadView
        match={activeThreadMatch}
        onBack={() => {
          setActiveThreadMatch(null);
          void loadMatches();
        }}
        onMatchUpdated={(updated) => {
          setActiveThreadMatch(updated);
          setMatches((prev) =>
            prev.map((m) => (m.matchId === updated.matchId ? updated : m))
          );
        }}
        onMatchRemoved={(removedId) => {
          setMatches((prev) => prev.filter((m) => m.matchId !== removedId));
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <SkeletonRow lines={2} label={t('matches.loadingLabel')} />
        <SkeletonRow lines={2} label={t('matches.loadingLabel')} />
        <SkeletonRow lines={2} label={t('matches.loadingLabel')} />
      </div>
    );
  }

  if (matches.length === 0) {
    return (
      <EmptyState
        icon={
          <MessageCircle className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
        }
        title={t('matches.emptyTitle')}
        body={error ?? t('matches.emptyBody')}
        actionLabel={error ? t('common.retry') : t('matches.refreshAction')}
        onAction={() => void loadMatches()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
        >
          {error}
        </div>
      ) : null}
      {matches.map((match) => {
        const peer = match.peerProfile;
        const peerPhotoVisible =
          match.peerPhotoVisible ?? match.source !== 'ANONYMOUS_REVEAL';
        const sourceLabel =
          match.source === 'ANONYMOUS_REVEAL'
            ? t('matches.sourceAnonymous')
            : t('matches.sourceDiscovery');
        const dateTarget = match.lastMessageAtIso ?? match.matchedAtIso;
        const displayDate = new Date(dateTarget).toLocaleDateString(
          locale === 'bn' ? 'bn-BD' : 'en-US',
          { month: 'short', day: 'numeric' }
        );

        return (
          <Card
            key={match.matchId}
            padding="sm"
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={() => setActiveThreadMatch(match)}
              className="flex-1 min-w-0 min-h-[56px] px-1.5 py-1 flex items-center gap-3 text-left rounded-[8px] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <Avatar
                src={
                  peerPhotoVisible
                    ? peer.avatarUrl ?? peer.photoUrls[0]
                    : undefined
                }
                alt={peer.displayName}
                initials={peer.displayName.slice(0, 2)}
                size="md"
              />
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                    {peer.displayName},{' '}
                    <span className="tabular-nums">{peer.age}</span>
                  </h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {match.unreadCount > 0 ? (
                      <Badge tone="signal" className="tabular-nums">
                        {match.unreadCount}
                      </Badge>
                    ) : null}
                    <span className="text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
                      {displayDate}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {formatLocationLabel(peer, t)} · {sourceLabel}
                  {!peerPhotoVisible
                    ? ` · ${t('matches.peerPhotoHiddenBadge')}`
                    : ''}
                </p>
                <p
                  className={[
                    'text-xs truncate',
                    match.lastMessagePreview
                      ? 'text-[#09090B] dark:text-[#FAFAFA] font-medium'
                      : 'text-[#71717A] dark:text-[#A1A1AA]',
                  ].join(' ')}
                >
                  {match.lastMessagePreview ?? t('matches.noMessagesYet')}
                </p>
              </div>
              <ChevronRight
                className="w-4 h-4 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                aria-hidden="true"
              />
            </button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setUnmatchTarget(match)}
              className="shrink-0"
            >
              {t('matches.unmatchButton')}
            </Button>
          </Card>
        );
      })}

      <ModalSheet
        open={Boolean(unmatchTarget)}
        onClose={() => setUnmatchTarget(null)}
        title={t('matches.unmatchConfirmTitle').replace(
          '{name}',
          unmatchTarget?.peerProfile.displayName ?? ''
        )}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('matches.unmatchConfirmBody')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              fullWidth
              disabled={unmatching}
              onClick={() => setUnmatchTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={unmatching}
              onClick={() => void handleConfirmUnmatch()}
            >
              {t('matches.unmatchConfirmAction')}
            </Button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
}
