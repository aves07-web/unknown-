import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Heart, Info, X } from 'lucide-react';
import { getAppEnvironment } from '../../config/env';
import {
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  DomainErrorCode,
  PublicProfileDTO,
  isDomainError,
} from '../../domain';
import {
  Button,
  Card,
  EmptyState,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  MockDiscoveryAdapter,
  getDiscoveryRepository,
  getProfileRepository,
} from '../../repositories';
import { MatchConfirmationModal } from './MatchConfirmationModal';
import { ProfileDetailSheet } from './ProfileDetailSheet';
import { SwipeableDiscoveryCard } from './SwipeableDiscoveryCard';

export interface DiscoverTabViewProps {
  onOpenMatchedConversation: (matchId: string) => void;
  onAdjustFilters?: () => void;
}

const BATCH_LIMIT = 10;
const EXIT_ANIMATION_MS = 200;
const REDUCED_MOTION_EXIT_MS = 40;

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export function DiscoverTabView({
  onOpenMatchedConversation,
  onAdjustFilters,
}: DiscoverTabViewProps) {
  const { t } = useI18n();
  const discoveryRepo = useMemo(() => getDiscoveryRepository(), []);
  const profileRepo = useMemo(() => getProfileRepository(), []);
  const isMockMode = getAppEnvironment().apiProvider === 'mock';
  const prefersReducedMotion = usePrefersReducedMotion();

  const [cards, setCards] = useState<DiscoveryCardDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [ownProfile, setOwnProfile] = useState<PublicProfileDTO | null>(null);
  const [likeQuota, setLikeQuota] = useState<DiscoveryLikeQuotaDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [exitingDirection, setExitingDirection] = useState<
    'left' | 'right' | null
  >(null);
  const [snapResetToken, setSnapResetToken] = useState(0);
  const [limitBlockedNotice, setLimitBlockedNotice] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const [detailOpen, setDetailOpen] = useState(false);
  const [matchModalState, setMatchModalState] = useState<{
    matchId: string;
    peer: PublicProfileDTO;
  } | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadInitialBatch = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    setExitingDirection(null);
    setLimitBlockedNotice(false);
    try {
      const [own, batch, quota] = await Promise.all([
        profileRepo.getOwnPublicProfile(),
        discoveryRepo.fetchDiscoveryBatch(null, BATCH_LIMIT),
        discoveryRepo.getDailyLikeQuota().catch(() => null),
      ]);
      if (!isMountedRef.current) return;
      setOwnProfile(own);
      setCards(batch.items);
      setNextCursor(batch.nextCursor);
      setHasMore(batch.hasMore);
      setLikeQuota(quota);
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [discoveryRepo, profileRepo, t]);

  useEffect(() => {
    void loadInitialBatch();
  }, [loadInitialBatch]);

  const prefetchIfNeeded = useCallback(
    async (remainingCount: number) => {
      if (remainingCount > 2 || !hasMore || !nextCursor) return;
      const more = await discoveryRepo.fetchDiscoveryBatch(
        nextCursor,
        BATCH_LIMIT
      );
      if (!isMountedRef.current) return;
      setCards((prev) => {
        const seen = new Set(prev.map((c) => c.profile.profileId));
        const fresh = more.items.filter(
          (item) => !seen.has(item.profile.profileId)
        );
        return [...prev, ...fresh];
      });
      setNextCursor(more.nextCursor);
      setHasMore(more.hasMore);
    },
    [discoveryRepo, hasMore, nextCursor]
  );

  const activeCard = cards[0] ?? null;
  const peekCard = cards[1] ?? null;

  const advanceCard = useCallback(
    (profileId: string) => {
      setCards((prev) => {
        const next = prev.filter((c) => c.profile.profileId !== profileId);
        void prefetchIfNeeded(next.length);
        return next;
      });
    },
    [prefetchIfNeeded]
  );

  const likeLimitReached = Boolean(
    likeQuota && !likeQuota.isUnlimited && likeQuota.remainingToday <= 0
  );

  const commitAction = useCallback(
    async (direction: 'left' | 'right') => {
      if (!activeCard || acting || exitingDirection !== null) return;

      if (direction === 'right' && likeLimitReached) {
        setSnapResetToken((n) => n + 1);
        setLimitBlockedNotice(true);
        return;
      }

      const target = activeCard.profile;
      const exitDelayMs = prefersReducedMotion
        ? REDUCED_MOTION_EXIT_MS
        : EXIT_ANIMATION_MS;

      setActing(true);
      setError(undefined);
      setLimitBlockedNotice(false);
      setExitingDirection(direction);

      try {
        if (direction === 'left') {
          await Promise.all([
            waitMs(exitDelayMs),
            discoveryRepo.passProfile(target.profileId),
          ]);
          if (!isMountedRef.current) return;
          setExitingDirection(null);
          advanceCard(target.profileId);
        } else {
          const [result] = await Promise.all([
            discoveryRepo.sendLike(target.profileId),
            waitMs(exitDelayMs),
          ]);
          if (!isMountedRef.current) return;
          if (result.quota) {
            setLikeQuota(result.quota);
          } else {
            void discoveryRepo
              .getDailyLikeQuota()
              .then((q) => {
                if (isMountedRef.current) setLikeQuota(q);
              })
              .catch(() => {});
          }
          setExitingDirection(null);
          advanceCard(target.profileId);
          if (result.outcome === 'MATCHED' && result.matchId) {
            setMatchModalState({
              matchId: result.matchId,
              peer: target,
            });
          }
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        setExitingDirection(null);
        setSnapResetToken((n) => n + 1);
        if (isDomainError(err) && err.code === DomainErrorCode.QUOTA_EXCEEDED) {
          setLimitBlockedNotice(true);
          void discoveryRepo
            .getDailyLikeQuota()
            .then((q) => {
              if (isMountedRef.current) setLikeQuota(q);
            })
            .catch(() => {});
        } else {
          setError(isDomainError(err) ? err.message : t('auth.genericError'));
        }
      } finally {
        if (isMountedRef.current) {
          setActing(false);
        }
      }
    },
    [
      acting,
      activeCard,
      advanceCard,
      discoveryRepo,
      exitingDirection,
      likeLimitReached,
      prefersReducedMotion,
      t,
    ]
  );

  const handleBlocked = (profileId: string) => {
    if (discoveryRepo instanceof MockDiscoveryAdapter) {
      discoveryRepo.invalidateCache();
    }
    setExitingDirection(null);
    advanceCard(profileId);
  };

  const handleResetFixtures = async () => {
    if (
      isMockMode &&
      ownProfile &&
      discoveryRepo instanceof MockDiscoveryAdapter
    ) {
      discoveryRepo.resetPreviewHistory(ownProfile.profileId);
    }
    await loadInitialBatch();
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <SkeletonRow lines={3} label={t('discover.loadingLabel')} />
        <SkeletonRow
          lines={2}
          showAvatar={false}
          label={t('discover.loadingLabel')}
        />
      </div>
    );
  }

  if (!activeCard) {
    if (error) {
      return (
        <EmptyState
          icon={<Compass className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />}
          title={t('discover.emptyTitle')}
          body={error}
          actionLabel={t('common.retry')}
          onAction={() => void loadInitialBatch()}
        />
      );
    }
    return (
      <div className="flex flex-col gap-3">
        <EmptyState
          icon={<Compass className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />}
          title={t('discover.emptyTitle')}
          body={t('discover.emptyBody')}
          actionLabel={t('discover.refreshAction')}
          onAction={() => void loadInitialBatch()}
        />
        {onAdjustFilters ? (
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            onClick={onAdjustFilters}
          >
            {t('discover.adjustFiltersAction')}
          </Button>
        ) : null}
        {isMockMode && ownProfile ? (
          <Button
            variant="ghost"
            size="sm"
            fullWidth
            onClick={() => void handleResetFixtures()}
          >
            {t('discover.resetFixturesAction')}
          </Button>
        ) : null}

        <MatchConfirmationModal
          open={Boolean(matchModalState)}
          ownProfile={ownProfile}
          matchedProfile={matchModalState?.peer ?? null}
          onSendMessage={() => {
            const matchId = matchModalState?.matchId;
            setMatchModalState(null);
            if (matchId) onOpenMatchedConversation(matchId);
          }}
          onKeepBrowsing={() => setMatchModalState(null)}
        />
      </div>
    );
  }

  const profile = activeCard.profile;
  const showLowLikesHint = Boolean(
    likeQuota &&
      !likeQuota.isUnlimited &&
      likeQuota.remainingToday > 0 &&
      likeQuota.remainingToday <= 5
  );

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
        >
          {error}
        </div>
      ) : null}

      {likeLimitReached && likeQuota ? (
        <Card padding="md" className="flex flex-col gap-1">
          <p className="text-xs font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
            {t('discover.dailyLikesReachedTitle')}
          </p>
          <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
            {t('discover.dailyLikesReachedBody').replace(
              '{limit}',
              String(likeQuota.dailyLimit)
            )}
          </p>
        </Card>
      ) : showLowLikesHint && likeQuota ? (
        <div className="px-3 py-2 rounded-[8px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A] text-xs text-[#75565B] dark:text-[#B89AA0] tabular-nums">
          {t('discover.dailyLikesRemaining')
            .replace('{remaining}', String(likeQuota.remainingToday))
            .replace('{limit}', String(likeQuota.dailyLimit))}
        </div>
      ) : null}

      <SwipeableDiscoveryCard
        key={profile.profileId}
        card={activeCard}
        peekCard={peekCard}
        exitingDirection={exitingDirection}
        snapResetToken={snapResetToken}
        disabled={acting || detailOpen || Boolean(matchModalState)}
        isMockMode={isMockMode}
        prefersReducedMotion={prefersReducedMotion}
        onSwipeCommit={(direction) => void commitAction(direction)}
        onTapCard={() => setDetailOpen(true)}
      />

      {limitBlockedNotice ? (
        <div
          role="status"
          className="px-3 py-2 rounded-[8px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A] text-xs text-center text-[#75565B] dark:text-[#B89AA0]"
        >
          {t('discover.swipeLimitBlockedNotice')}
        </div>
      ) : null}

      <div className="grid grid-cols-3 gap-2.5 relative z-10">
        <Button
          variant="secondary"
          disabled={acting}
          onClick={() => void commitAction('left')}
        >
          <X className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          {t('discover.passButton')}
        </Button>

        <Button
          variant="secondary"
          disabled={acting}
          onClick={() => setDetailOpen(true)}
        >
          <Info className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          {t('discover.detailsButton')}
        </Button>

        <Button
          variant="primary"
          disabled={acting || likeLimitReached}
          onClick={() => void commitAction('right')}
        >
          <Heart className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          {t('discover.likeButton')}
        </Button>
      </div>

      <ProfileDetailSheet
        profile={profile}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        onBlocked={handleBlocked}
        onPass={() => {
          setDetailOpen(false);
          void commitAction('left');
        }}
        onLike={() => {
          setDetailOpen(false);
          void commitAction('right');
        }}
        passDisabled={acting}
        likeDisabled={acting || likeLimitReached}
      />

      <MatchConfirmationModal
        open={Boolean(matchModalState)}
        ownProfile={ownProfile}
        matchedProfile={matchModalState?.peer ?? null}
        onSendMessage={() => {
          const matchId = matchModalState?.matchId;
          setMatchModalState(null);
          if (matchId) onOpenMatchedConversation(matchId);
        }}
        onKeepBrowsing={() => setMatchModalState(null)}
      />
    </div>
  );
}
