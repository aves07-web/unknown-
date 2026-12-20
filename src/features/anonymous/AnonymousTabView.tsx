import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, ShieldCheck } from 'lucide-react';
import { getAppEnvironment } from '../../config/env';
import {
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousSessionDTO,
  InterestPreference,
  QueueLanguagePreference,
  isDomainError,
  validateAnonymousQueuePreferences,
} from '../../domain';
import {
  Button,
  Card,
  Input,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  MockSessionAdapter,
  getProfileRepository,
  getSessionRepository,
} from '../../repositories';
import { AnonymousSessionView } from './AnonymousSessionView';
import { AnonymousSummaryView } from './AnonymousSummaryView';

export interface AnonymousTabViewProps {
  onOpenMatchedConversation: (matchId: string) => void;
  onSessionActiveChange?: (active: boolean) => void;
  onNavigateToProfile?: () => void;
}

function formatElapsed(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AnonymousTabView({
  onOpenMatchedConversation,
  onSessionActiveChange,
  onNavigateToProfile,
}: AnonymousTabViewProps) {
  const { t } = useI18n();
  const { apiProvider } = getAppEnvironment();
  const sessionRepo = useMemo(() => getSessionRepository(), []);
  const profileRepo = useMemo(() => getProfileRepository(), []);

  const [loading, setLoading] = useState(true);
  const [queueEnabled, setQueueEnabled] = useState(true);
  const [prefs, setPrefs] = useState<AnonymousQueuePreferencesDTO>({
    interestedIn: 'EVERYONE',
    minAge: 18,
    maxAge: 35,
    language: 'both',
  });
  const [minAgeStr, setMinAgeStr] = useState('18');
  const [maxAgeStr, setMaxAgeStr] = useState('35');

  const [queueTicket, setQueueTicket] =
    useState<AnonymousQueueTicketDTO | null>(null);
  const [activeSession, setActiveSession] =
    useState<AnonymousSessionDTO | null>(null);
  const [summarySession, setSummarySession] =
    useState<AnonymousSessionDTO | null>(null);
  const [summaryBlocked, setSummaryBlocked] = useState(false);
  const [summaryReported, setSummaryReported] = useState(false);

  const [joining, setJoining] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [noCompatibleYet, setNoCompatibleYet] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | undefined>();

  const loadInitialState = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const [ownProfile, savedPrefs, currentSession, currentTicket] =
        await Promise.all([
          profileRepo.getOwnPublicProfile(),
          sessionRepo.getQueuePreferences(),
          sessionRepo.getActiveSession(),
          sessionRepo.getActiveQueueTicket(),
        ]);

      setQueueEnabled(
        ownProfile?.visibilitySettings.anonymousQueueEnabled ?? true
      );
      setPrefs(savedPrefs);
      setMinAgeStr(String(savedPrefs.minAge));
      setMaxAgeStr(String(savedPrefs.maxAge));

      if (currentSession) {
        setActiveSession(currentSession);
        setQueueTicket(null);
        setSummarySession(null);
      } else if (currentTicket) {
        setQueueTicket(currentTicket);
        setActiveSession(null);
      }
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }, [profileRepo, sessionRepo, t]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  useEffect(() => {
    onSessionActiveChange?.(Boolean(activeSession));
  }, [activeSession, onSessionActiveChange]);

  useEffect(() => {
    return () => {
      onSessionActiveChange?.(false);
    };
  }, [onSessionActiveChange]);

  // Queue ticket subscription, elapsed clock, and mock pairing check
  useEffect(() => {
    if (!queueTicket || queueTicket.status !== 'QUEUED') return;

    setNoCompatibleYet(false);
    const queuedAtMs = Date.parse(queueTicket.queuedAtIso);
    setElapsedSeconds(Math.max(0, Math.floor((Date.now() - queuedAtMs) / 1000)));

    const elapsedInterval = window.setInterval(() => {
      setElapsedSeconds(
        Math.max(0, Math.floor((Date.now() - queuedAtMs) / 1000))
      );
    }, 500);

    const unsub = sessionRepo.subscribeQueueTicket(
      queueTicket.ticketId,
      (updatedTicket) => {
        if (
          updatedTicket.status === 'MATCHED' &&
          updatedTicket.matchedSessionId
        ) {
          void sessionRepo
            .getSessionById(updatedTicket.matchedSessionId)
            .then((sess) => {
              if (sess) {
                setQueueTicket(null);
                setActiveSession(sess);
              }
            });
        } else if (
          updatedTicket.status === 'CANCELLED' ||
          updatedTicket.status === 'EXPIRED'
        ) {
          setQueueTicket(null);
        }
      }
    );

    let mockPairTimeout: number | undefined;
    if (apiProvider === 'mock' && sessionRepo instanceof MockSessionAdapter) {
      mockPairTimeout = window.setTimeout(() => {
        void sessionRepo
          .pairTicketWithPreviewPeer(queueTicket.ticketId)
          .then((paired) => {
            if (!paired) {
              setNoCompatibleYet(true);
            } else if (
              paired.status === 'MATCHED' &&
              paired.matchedSessionId
            ) {
              return sessionRepo
                .getSessionById(paired.matchedSessionId)
                .then((sess) => {
                  if (sess) {
                    setQueueTicket(null);
                    setActiveSession(sess);
                  }
                });
            }
          });
      }, 1500);
    }

    return () => {
      window.clearInterval(elapsedInterval);
      if (mockPairTimeout !== undefined) {
        window.clearTimeout(mockPairTimeout);
      }
      unsub();
    };
  }, [apiProvider, queueTicket, sessionRepo]);

  const handleJoinQueue = async () => {
    setError(undefined);
    setNoCompatibleYet(false);

    const parsedPrefs: AnonymousQueuePreferencesDTO = {
      ...prefs,
      minAge: Number(minAgeStr),
      maxAge: Number(maxAgeStr),
    };

    try {
      validateAnonymousQueuePreferences(parsedPrefs);
    } catch {
      setError(t('profile.validationAgeRange'));
      return;
    }

    setJoining(true);
    try {
      const ticket = await sessionRepo.enterQueue(parsedPrefs);
      if (ticket.status === 'MATCHED' && ticket.matchedSessionId) {
        const sess = await sessionRepo.getSessionById(ticket.matchedSessionId);
        if (sess) {
          setActiveSession(sess);
          return;
        }
      }
      setQueueTicket(ticket);
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setJoining(false);
    }
  };

  const handleCancelQueue = async () => {
    if (!queueTicket) return;
    setCancelling(true);
    setError(undefined);
    try {
      await sessionRepo.leaveQueue(queueTicket.ticketId);
      setQueueTicket(null);
      setNoCompatibleYet(false);
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <SkeletonRow
          lines={3}
          showAvatar={false}
          label={t('anonymous.loadingLabel')}
        />
        <SkeletonRow
          lines={2}
          showAvatar={false}
          label={t('anonymous.loadingLabel')}
        />
      </div>
    );
  }

  if (activeSession) {
    return (
      <AnonymousSessionView
        session={activeSession}
        onSessionUpdated={(next) => setActiveSession(next)}
        onSessionEnded={(finalSession, blocked, reported) => {
          setActiveSession(null);
          setSummaryBlocked(Boolean(blocked));
          setSummaryReported(Boolean(reported));
          setSummarySession(finalSession);
        }}
        onOpenMatchedConversation={(matchId) => {
          setActiveSession(null);
          onOpenMatchedConversation(matchId);
        }}
        onDismissRevealedSession={() => {
          setActiveSession(null);
        }}
      />
    );
  }

  if (summarySession) {
    return (
      <AnonymousSummaryView
        session={summarySession}
        initialBlocked={summaryBlocked}
        initialReported={summaryReported}
        onReenterQueue={() => {
          setSummarySession(null);
          setSummaryBlocked(false);
          setSummaryReported(false);
        }}
      />
    );
  }

  if (queueTicket) {
    const languageLabel =
      queueTicket.preferences.language === 'both'
        ? t('anonymous.langBoth')
        : queueTicket.preferences.language === 'bn'
          ? t('anonymous.langBn')
          : t('anonymous.langEn');

    return (
      <div className="flex flex-col gap-4">
        <Card padding="lg" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#DC2636] dark:text-[#E53945] flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                  {t('anonymous.waitingElapsed')}{' '}
                  <span className="tabular-nums font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    {formatElapsed(elapsedSeconds)}
                  </span>
                </p>
                <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {t('anonymous.waitingTitle')}
                </h2>
              </div>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('anonymous.waitingBody')}
          </p>

          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
            {t('anonymous.waitingCriteria')}:{' '}
            {t(`profile.lookingForOptions.${queueTicket.preferences.interestedIn}`)}{' '}
            · {queueTicket.preferences.minAge}–{queueTicket.preferences.maxAge} ·{' '}
            {languageLabel}
          </p>

          {noCompatibleYet ? (
            <div className="rounded-[8px] border border-[#E8D69E] dark:border-[#574A28] bg-[#FFF2CC] dark:bg-[#3B321A] px-3 py-2.5 text-xs leading-relaxed text-[#7E5100] dark:text-[#FFD470]">
              {t('anonymous.noCompatibleYet')}
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="text-xs text-[#9B1C2E] dark:text-[#F06475]"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 pt-1">
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              loading={cancelling}
              onClick={() => void handleCancelQueue()}
            >
              {cancelling
                ? t('anonymous.leavingQueue')
                : t('anonymous.cancelQueueButton')}
            </Button>
          </div>
        </Card>

        <p className="text-xs leading-relaxed text-center text-[#71717A] dark:text-[#A1A1AA] px-2">
          {t('anonymous.privacyReminder')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card padding="lg" className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
              {t('anonymous.textOnlyBadge')}
            </p>
            <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {t('anonymous.emptyTitle')}
            </h2>
          </div>
          <div className="w-9 h-9 rounded-full bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#DC2636] dark:text-[#E53945] flex items-center justify-center shrink-0">
            <ShieldCheck
              className="w-4 h-4 stroke-[1.75]"
              aria-hidden="true"
            />
          </div>
        </div>
        <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
          {t('anonymous.emptyBody')}
        </p>
      </Card>

      {!queueEnabled ? (
        <Card padding="md" className="flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-[#7E5100] dark:text-[#FFD470]">
            {t('anonymous.queueDisabledNotice')}
          </p>
          {onNavigateToProfile ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={onNavigateToProfile}
            >
              {t('anonymous.enableQueueLink')}
            </Button>
          ) : null}
        </Card>
      ) : null}

      <Card padding="lg" className="flex flex-col gap-4">
        <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
          {t('anonymous.setupPrefsHeading')}
        </h3>

        {/* Gender Preference */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('profile.lookingForLabel')}
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(['WOMEN', 'MEN', 'EVERYONE'] as InterestPreference[]).map(
              (opt) => {
                const selected = prefs.interestedIn === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      setPrefs((prev) => ({ ...prev, interestedIn: opt }))
                    }
                    className={[
                      'min-h-[44px] px-2.5 text-xs font-medium rounded-[8px] border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                      selected
                        ? 'bg-[#DC2636] text-[#FFFFFF] border-[#DC2636] dark:bg-[#E53945] dark:text-[#000000] dark:border-[#E53945]'
                        : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border-[#E4E4E7] dark:border-[#262626]',
                    ].join(' ')}
                  >
                    {t(`profile.lookingForOptions.${opt}`)}
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Age Range */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('profile.minAgeLabel')}
            type="number"
            min={18}
            max={99}
            value={minAgeStr}
            onChange={(e) => setMinAgeStr(e.target.value)}
            className="tabular-nums"
          />
          <Input
            label={t('profile.maxAgeLabel')}
            type="number"
            min={18}
            max={99}
            value={maxAgeStr}
            onChange={(e) => setMaxAgeStr(e.target.value)}
            className="tabular-nums"
          />
        </div>

        {/* Language Preference */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {t('anonymous.languagePrefLabel')}
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: 'both', label: t('anonymous.langBoth') },
                { value: 'en', label: t('anonymous.langEn') },
                { value: 'bn', label: t('anonymous.langBn') },
              ] as Array<{ value: QueueLanguagePreference; label: string }>
            ).map((opt) => {
              const selected = prefs.language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    setPrefs((prev) => ({ ...prev, language: opt.value }))
                  }
                  className={[
                    'min-h-[44px] px-2 text-xs font-medium rounded-[8px] border transition-colors whitespace-nowrap truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                    selected
                      ? 'bg-[#DC2636] text-[#FFFFFF] border-[#DC2636] dark:bg-[#E53945] dark:text-[#000000] dark:border-[#E53945]'
                      : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border-[#E4E4E7] dark:border-[#262626]',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {error ? (
          <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">{error}</p>
        ) : null}

        <Button
          variant="primary"
          size="lg"
          fullWidth
          loading={joining}
          disabled={!queueEnabled}
          onClick={() => void handleJoinQueue()}
        >
          {t('anonymous.enterQueueButton')}
        </Button>
      </Card>
    </div>
  );
}
