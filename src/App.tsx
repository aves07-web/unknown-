import { useEffect, useRef, useState } from 'react';
import { Lock, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  FeatureFlagsConfig,
  fetchServerFeatureFlags,
  getAppEnvironment,
} from './config/env';
import {
  AppShell,
  AppTabId,
  Button,
  Card,
  EmptyState,
  SkeletonRow,
  useAnyModalOpen,
} from './components/ui';
import { AnonymousTabView } from './features/anonymous/AnonymousTabView';
import { isModerationAdminRole } from './domain';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { AuthScreen } from './features/auth/AuthScreen';
import { DiscoverTabView } from './features/discovery/DiscoverTabView';
import { MatchesTabView } from './features/matches/MatchesTabView';
import { ModerationAdminView } from './features/moderation/ModerationAdminView';
import { AgeConsentOnboardingScreen } from './features/onboarding/AgeConsentOnboardingScreen';
import { ProfileTabView } from './features/profile/ProfileTabView';
import { SettingsSheet } from './features/settings/SettingsSheet';
import { VoiceCallProvider, useVoiceCall } from './features/voice/VoiceCallContext';
import { VoiceCallOverlay } from './features/voice/VoiceCallOverlay';
import { I18nProvider, useI18n } from './i18n';
import { useMobileViewport } from './hooks/useMobileViewport';
import { ThemeProvider } from './theme/ThemeProvider';

function isModerationHash(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash === '#/moderation';
}

function isAccountDeletionHash(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash === '#/account-deletion';
}

function AlapShellApp() {
  useMobileViewport();
  const { t } = useI18n();
  const { gateStatus, identity } = useAuth();
  const { activeCall, incomingCall, quotaExceededOpen } = useVoiceCall();
  const anyModalOpen = useAnyModalOpen();
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagsConfig>(
    () => getAppEnvironment().featureFlags
  );
  const [activeTab, setActiveTab] = useState<AppTabId>('discover');
  const [pendingMatchId, setPendingMatchId] = useState<string | null>(null);
  const [threadOpen, setThreadOpen] = useState(false);
  const [anonSessionOpen, setAnonSessionOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moderationRoute, setModerationRoute] = useState<boolean>(() =>
    isModerationHash()
  );
  const [accountDeletionRoute, setAccountDeletionRoute] = useState<boolean>(
    () => isAccountDeletionHash()
  );

  useEffect(() => {
    void fetchServerFeatureFlags().then(setFeatureFlags);
  }, []);

  const prevGateRef = useRef(gateStatus);
  useEffect(() => {
    if (
      prevGateRef.current !== 'AUTHENTICATED' &&
      gateStatus === 'AUTHENTICATED'
    ) {
      setActiveTab('discover');
    }
    prevGateRef.current = gateStatus;
  }, [gateStatus]);

  useEffect(() => {
    if (!featureFlags.anonymousQueueEnabled && activeTab === 'anonymous') {
      setAnonSessionOpen(false);
      setActiveTab('discover');
    }
  }, [featureFlags.anonymousQueueEnabled, activeTab]);

  useEffect(() => {
    const handleHashChange = () => {
      setModerationRoute(isModerationHash());
      setAccountDeletionRoute(isAccountDeletionHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const openModerationRoute = () => {
    if (window.location.hash !== '#/moderation') {
      window.location.hash = '#/moderation';
    }
    setModerationRoute(true);
    setAccountDeletionRoute(false);
  };

  const closeHashRoute = () => {
    if (
      window.location.hash === '#/moderation' ||
      window.location.hash === '#/account-deletion'
    ) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    }
    setModerationRoute(false);
    setAccountDeletionRoute(false);
  };

  const sectionTitle = moderationRoute
    ? t('moderation.title')
    : accountDeletionRoute
      ? t('settings.webDeletionTitle')
      : gateStatus === 'LOADING'
        ? t('common.loading')
        : gateStatus === 'UNAUTHENTICATED'
          ? t('header.authTitle')
          : gateStatus === 'ONBOARDING_INCOMPLETE'
            ? t('header.onboardingTitle')
            : activeTab === 'discover'
              ? t('header.discoverTitle')
              : activeTab === 'anonymous'
                ? t('header.anonymousTitle')
                : activeTab === 'matches'
                  ? t('header.matchesTitle')
                  : t('header.profileTitle');

  const isFullBleedMode =
    !moderationRoute &&
    !accountDeletionRoute &&
    gateStatus === 'AUTHENTICATED' &&
    ((activeTab === 'matches' && threadOpen) ||
      (activeTab === 'anonymous' &&
        anonSessionOpen &&
        featureFlags.anonymousQueueEnabled));
  const hasBottomNavTabShell =
    !moderationRoute &&
    !accountDeletionRoute &&
    gateStatus === 'AUTHENTICATED' &&
    !isFullBleedMode;
  const showBottomNav =
    hasBottomNavTabShell &&
    !activeCall &&
    !incomingCall &&
    !quotaExceededOpen &&
    !anyModalOpen;

  const handleOpenMatchedConversation = (matchId: string) => {
    setPendingMatchId(matchId);
    setAnonSessionOpen(false);
    setActiveTab('matches');
  };

  return (
    <>
      <AppShell
        brandTitle={t('app.name')}
        sectionTitle={sectionTitle}
        hideHeader={isFullBleedMode}
        fullBleed={isFullBleedMode}
        reserveBottomNavSpace={hasBottomNavTabShell}
        headerAction={
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('header.settingsButton')}
            className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
          >
            <SlidersHorizontal
              className="w-5 h-5 stroke-[1.75]"
              aria-hidden="true"
            />
          </button>
        }
        bottomNav={
          showBottomNav
            ? {
                activeTab,
                onSelectTab: setActiveTab,
                anonymousEnabled: featureFlags.anonymousQueueEnabled,
                labels: {
                  discover: t('nav.discover'),
                  anonymous: t('nav.anonymous'),
                  matches: t('nav.matches'),
                  profile: t('nav.profile'),
                },
              }
            : undefined
        }
      >
        {gateStatus === 'LOADING' ? (
          <div className="flex flex-col gap-3">
            <SkeletonRow lines={3} showAvatar={false} label={t('common.loading')} />
            <SkeletonRow lines={2} showAvatar={false} label={t('common.loading')} />
          </div>
        ) : accountDeletionRoute ? (
          <div className="flex flex-col gap-4 py-2">
            <Card padding="lg" className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                </div>
                <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {t('settings.webDeletionTitle')}
                </h2>
              </div>
              <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.webDeletionBody')}
              </p>
              <div className="rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] p-3 flex flex-col gap-2 text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
                <p>{t('settings.webDeletionStep1')}</p>
                <p>{t('settings.webDeletionStep2')}</p>
                <p className="text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.webDeletionStep3')}
                </p>
              </div>
              <div className="flex flex-col gap-2 pt-1">
                {gateStatus === 'AUTHENTICATED' ? (
                  <Button
                    variant="danger"
                    size="md"
                    fullWidth
                    onClick={() => {
                      closeHashRoute();
                      setSettingsOpen(true);
                    }}
                  >
                    {t('settings.webDeletionOpenSettings')}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    fullWidth
                    onClick={closeHashRoute}
                  >
                    {t('settings.webDeletionSignInAction')}
                  </Button>
                )}
              </div>
            </Card>
          </div>
        ) : moderationRoute ? (
          gateStatus === 'AUTHENTICATED' && isModerationAdminRole(identity?.role) ? (
            <ModerationAdminView onBack={closeHashRoute} />
          ) : (
            <div className="py-6">
              <EmptyState
                icon={<Lock className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />}
                title={t('moderation.accessDeniedTitle')}
                body={t('moderation.accessDeniedBody')}
                actionLabel={t('moderation.returnToApp')}
                onAction={closeHashRoute}
              />
            </div>
          )
        ) : gateStatus === 'UNAUTHENTICATED' ? (
          <AuthScreen />
        ) : gateStatus === 'ONBOARDING_INCOMPLETE' ? (
          <AgeConsentOnboardingScreen />
        ) : (
          <>
            {activeTab === 'discover' ? (
              <DiscoverTabView
                onOpenMatchedConversation={handleOpenMatchedConversation}
                onAdjustFilters={() => setActiveTab('profile')}
              />
            ) : null}
            {activeTab === 'anonymous' && featureFlags.anonymousQueueEnabled ? (
              <AnonymousTabView
                onOpenMatchedConversation={handleOpenMatchedConversation}
                onSessionActiveChange={setAnonSessionOpen}
                onNavigateToProfile={() => setActiveTab('profile')}
              />
            ) : null}
            {activeTab === 'matches' ? (
              <MatchesTabView
                initialMatchIdToOpen={pendingMatchId}
                onClearInitialMatch={() => setPendingMatchId(null)}
                onThreadActiveChange={setThreadOpen}
              />
            ) : null}
            {activeTab === 'profile' ? (
              <ProfileTabView onOpenSettings={() => setSettingsOpen(true)} />
            ) : null}
          </>
        )}
      </AppShell>

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenModeration={
          isModerationAdminRole(identity?.role) ? openModerationRoute : undefined
        }
      />
      <VoiceCallOverlay />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <VoiceCallProvider>
            <AlapShellApp />
          </VoiceCallProvider>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
