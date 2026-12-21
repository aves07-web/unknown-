import { useCallback, useEffect, useState } from 'react';
import { Bell, Download, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import {
  checkSystemHealth,
  getAppEnvironment,
  SystemHealthReport,
} from '../../config/env';
import {
  Badge,
  Button,
  Card,
  Input,
  ModalSheet,
  SkeletonRow,
} from '../../components/ui';
import {
  BillingEntitlementDTO,
  BillingStoreProvider,
  isDomainError,
  isModerationAdminRole,
  PushDeviceRegistrationDTO,
  PushEventType,
  SubscriptionState,
} from '../../domain';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useI18n } from '../../i18n';
import {
  getBillingRepository,
  getSafetyRepository,
  MockBillingAdapter,
} from '../../repositories';
import { ThemePreference, useTheme } from '../../theme/ThemeProvider';
import { useAuth } from '../auth/AuthContext';
import {
  composePrivacySafePushIfEnabled,
  detectPushPlatform,
  readLocalPushRegistration,
  registerDevicePushAlerts,
  revokeDevicePushAlerts,
} from '../notifications/pushService';
import { useVoiceCall } from '../voice/VoiceCallContext';
import { buildAndDownloadUserData } from './dataExport';
import {
  defaultNotificationPreferences,
  NotificationPreferences,
  readNotificationPreferences,
  writeNotificationPreferences,
} from './notificationPreferences';

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenModeration?: () => void;
}

const THEME_OPTIONS: ThemePreference[] = ['light', 'dark', 'system'];
const SANDBOX_STATES: SubscriptionState[] = [
  'ACTIVE',
  'GRACE_PERIOD',
  'CANCELED',
  'EXPIRED',
  'REFUNDED',
];
const PUSH_PREVIEW_EVENTS: PushEventType[] = [
  'NEW_MATCH',
  'NEW_MESSAGE',
  'ANONYMOUS_SESSION_READY',
];

export function SettingsSheet({
  open,
  onClose,
  onOpenModeration,
}: SettingsSheetProps) {
  const { locale, setLocale, t } = useI18n();
  const { preference, setThemePreference } = useTheme();
  const {
    identity,
    activeSessions,
    refreshSessions,
    signOut,
    signOutAllDevices,
    clearDeletedSession,
  } = useAuth();
  const { quota, refreshQuota, isMockMode, previewResetDailyQuota } =
    useVoiceCall();

  const [health, setHealth] = useState<SystemHealthReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notificationPrefs, setNotificationPrefs] =
    useState<NotificationPreferences>(() => defaultNotificationPreferences());
  const [pushRegistration, setPushRegistration] =
    useState<PushDeviceRegistrationDTO | null>(null);
  const [updatingPush, setUpdatingPush] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [entitlement, setEntitlement] =
    useState<BillingEntitlementDTO | null>(null);
  const [entitlementLoading, setEntitlementLoading] = useState(false);
  const [entitlementError, setEntitlementError] = useState<string | null>(null);
  const [sandboxProvider, setSandboxProvider] =
    useState<Exclude<BillingStoreProvider, 'NONE'>>('GOOGLE_PLAY');
  const [simulatingSub, setSimulatingSub] = useState(false);
  const [subNotice, setSubNotice] = useState<string | null>(null);
  const [subError, setSubError] = useState<string | null>(null);
  const [exportingData, setExportingData] = useState(false);
  const [exportNotice, setExportNotice] = useState<'success' | 'error' | null>(
    null
  );
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const loadEntitlement = useCallback(async () => {
    setEntitlementLoading(true);
    setEntitlementError(null);
    try {
      const next = await getBillingRepository().getEntitlement();
      setEntitlement(next);
    } catch (err) {
      setEntitlement(null);
      setEntitlementError(
        isDomainError(err) ? err.message : t('auth.genericError')
      );
    } finally {
      setEntitlementLoading(false);
    }
  }, [t]);

  const runHealthCheck = useCallback(async () => {
    setChecking(true);
    const env = getAppEnvironment();
    const report = await checkSystemHealth(env);
    setHealth(report);
    setChecking(false);
  }, []);

  useEffect(() => {
    if (open) {
      void runHealthCheck();
      setExportNotice(null);
      setSubNotice(null);
      setSubError(null);
      setPushError(null);
      if (identity) {
        setNotificationPrefs(readNotificationPreferences(identity.uid));
        setPushRegistration(readLocalPushRegistration(identity.uid));
        void refreshSessions();
        void refreshQuota();
        void loadEntitlement();
      }
    }
  }, [
    open,
    identity,
    runHealthCheck,
    refreshSessions,
    refreshQuota,
    loadEntitlement,
  ]);

  const handleToggleNotification = (
    key: 'newMatches' | 'newMessages' | 'anonymousSessionAlerts'
  ) => {
    if (!identity) return;
    const updated = writeNotificationPreferences(identity.uid, {
      ...notificationPrefs,
      [key]: !notificationPrefs[key],
    });
    setNotificationPrefs(updated);
  };

  const handleRegisterPush = async () => {
    if (!identity) return;
    setUpdatingPush(true);
    setPushError(null);
    try {
      const registration = await registerDevicePushAlerts(identity.uid);
      setPushRegistration(registration);
    } catch (err) {
      setPushError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setUpdatingPush(false);
    }
  };

  const handleRevokePush = async () => {
    if (!identity) return;
    setUpdatingPush(true);
    setPushError(null);
    try {
      await revokeDevicePushAlerts(identity.uid);
      setPushRegistration(null);
    } catch (err) {
      setPushError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setUpdatingPush(false);
    }
  };

  const handleSimulateSubscriptionState = async (
    targetState: SubscriptionState
  ) => {
    const repo = getBillingRepository();
    if (!(repo instanceof MockBillingAdapter)) return;
    setSimulatingSub(true);
    setSubNotice(null);
    setSubError(null);
    try {
      const verified = await repo.simulateSandboxTransition(
        sandboxProvider,
        targetState
      );
      setEntitlement(verified);
      await refreshQuota();
      setSubNotice(
        t('settings.subVerifiedNotice')
          .replace('{state}', t(`settings.subState_${verified.status}`))
          .replace('{provider}', t(`settings.subProvider_${verified.provider}`))
      );
    } catch (err) {
      setSubError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setSimulatingSub(false);
    }
  };

  const handleDownloadData = async () => {
    if (!identity) return;
    setExportingData(true);
    setExportNotice(null);
    try {
      await buildAndDownloadUserData(identity, activeSessions);
      setExportNotice('success');
    } catch {
      setExportNotice('error');
    } finally {
      setExportingData(false);
    }
  };

  const openDeleteConfirmation = () => {
    setDeletePhrase('');
    setDeleteError(null);
    setDeleteModalOpen(true);
  };

  const handleConfirmDeleteAccount = async () => {
    if (deletePhrase.trim().toUpperCase() !== 'DELETE') {
      setDeleteError(t('settings.deleteConfirmMismatch'));
      return;
    }
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      await getSafetyRepository().requestAccountDeletion(deletePhrase.trim());
      if (identity) {
        await revokeDevicePushAlerts(identity.uid).catch(() => undefined);
      }
      await clearDeletedSession();
      setDeleteModalOpen(false);
      onClose();
    } catch (err) {
      setDeleteError(
        isDomainError(err) ? err.message : t('auth.genericError')
      );
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleLogoutCurrent = async () => {
    setSigningOut(true);
    try {
      await signOut();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  const handleLogoutAll = async () => {
    setSigningOut(true);
    try {
      await signOutAllDevices();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  const providerLabel =
    health?.provider === 'firebase'
      ? t('settings.providerFirebase')
      : health?.provider === 'springboot'
        ? t('settings.providerSpringboot')
        : health?.provider === 'supabase'
          ? t('settings.providerSupabase')
          : t('settings.providerMock');

  const notificationItems: Array<{
    key: 'newMatches' | 'newMessages' | 'anonymousSessionAlerts';
    label: string;
    description: string;
  }> = [
    {
      key: 'newMatches',
      label: t('settings.notifyNewMatchesLabel'),
      description: t('settings.notifyNewMatchesDesc'),
    },
    {
      key: 'newMessages',
      label: t('settings.notifyNewMessagesLabel'),
      description: t('settings.notifyNewMessagesDesc'),
    },
    {
      key: 'anonymousSessionAlerts',
      label: t('settings.notifyAnonAlertsLabel'),
      description: t('settings.notifyAnonAlertsDesc'),
    },
  ];

  return (
    <>
      <ModalSheet
        open={open}
        onClose={onClose}
        title={t('settings.title')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-5">
          {identity ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.accountSection')}
              </h3>
              <Card padding="md" className="flex flex-col gap-3">
                <div className="flex flex-col gap-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.signedInAs')}
                    </span>
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate max-w-[210px]">
                      {identity.email ?? '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.privateUidLabel')}
                    </span>
                    <span className="font-mono text-[#09090B] dark:text-[#FAFAFA] truncate max-w-[200px]">
                      {identity.uid}
                    </span>
                  </div>

                  {identity.is18PlusVerified ? (
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[#71717A] dark:text-[#A1A1AA]">
                        {t('common.verified18')}
                      </span>
                      <Badge tone="success">{t('settings.consentRecorded')}</Badge>
                    </div>
                  ) : null}
                </div>

                <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-2">
                  <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {t('settings.sessionsHeading')}
                  </span>

                  {activeSessions.length === 0 ? (
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.noSessions')}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {activeSessions.map((session) => (
                        <div
                          key={session.sessionId}
                          className="flex items-center justify-between gap-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] px-3 py-2"
                        >
                          <div className="min-w-0 flex flex-col">
                            <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate">
                              {session.deviceLabel}
                            </span>
                            <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
                              {session.platform} ·{' '}
                              {new Date(session.lastActiveAtIso).toLocaleTimeString(
                                locale === 'bn' ? 'bn-BD' : 'en-US',
                                { hour: '2-digit', minute: '2-digit' }
                              )}
                            </span>
                          </div>
                          {session.isCurrent ? (
                            <Badge tone="accent">
                              {t('settings.currentDeviceTag')}
                            </Badge>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={signingOut}
                    onClick={() => void handleLogoutCurrent()}
                  >
                    {t('settings.logoutCurrent')}
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    fullWidth
                    disabled={signingOut}
                    onClick={() => void handleLogoutAll()}
                  >
                    {t('settings.logoutAll')}
                  </Button>
                </div>
              </Card>
            </section>
          ) : null}

          {identity ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.notificationsSection')}
              </h3>
              <Card padding="md" className="flex flex-col gap-3">
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.notificationsPrivacyNote')}
                </p>
                <div className="flex flex-col divide-y divide-[#E4E4E7] dark:divide-[#262626]">
                  {notificationItems.map((item) => {
                    const enabled = notificationPrefs[item.key];
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                            {item.label}
                          </span>
                          <span className="text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                            {item.description}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={item.label}
                          onClick={() => handleToggleNotification(item.key)}
                          className={[
                            'min-h-[44px] min-w-[68px] shrink-0 px-3 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                            enabled
                              ? 'bg-[#DC2636] text-[#FFFFFF] border-[#DC2636] dark:bg-[#E53945] dark:text-[#000000] dark:border-[#E53945]'
                              : 'bg-[#FFFFFF] dark:bg-[#000000] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626]',
                          ].join(' ')}
                        >
                          {enabled
                            ? t('settings.toggleOn')
                            : t('settings.toggleOff')}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.pushPlatformLabel')}
                    </span>
                    <Badge tone="neutral">
                      {t(`settings.pushPlatform_${detectPushPlatform()}`)}
                    </Badge>
                  </div>

                  {pushRegistration ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[11px] text-[#246B45] dark:text-[#6DD39C]">
                        {t('settings.pushRegisteredNote')
                          .replace(
                            '{platform}',
                            t(`settings.pushPlatform_${pushRegistration.platform}`)
                          )
                          .replace('{deviceId}', pushRegistration.deviceId)}
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        loading={updatingPush}
                        onClick={() => void handleRevokePush()}
                      >
                        {t('settings.pushRevokeButton')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      loading={updatingPush}
                      onClick={() => void handleRegisterPush()}
                    >
                      <Bell
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                      <span>{t('settings.pushRegisterButton')}</span>
                    </Button>
                  )}

                  {pushError ? (
                    <p
                      role="alert"
                      className="text-[11px] font-medium text-[#9B1C2E] dark:text-[#F06475]"
                    >
                      {pushError}
                    </p>
                  ) : null}

                  {notificationPrefs.newMatches ||
                  notificationPrefs.newMessages ||
                  notificationPrefs.anonymousSessionAlerts ? (
                    <div className="rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] p-2.5 flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                        {t('settings.pushGenericPreviewHeading')}
                      </span>
                      {PUSH_PREVIEW_EVENTS.map((evt) => {
                        const payload = composePrivacySafePushIfEnabled(
                          identity.uid,
                          evt,
                          locale
                        );
                        if (!payload) return null;
                        return (
                          <div
                            key={evt}
                            className="text-[11px] text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-between gap-2"
                          >
                            <span className="font-medium">{payload.title}:</span>
                            <span className="text-[#71717A] dark:text-[#A1A1AA] truncate">
                              {payload.body}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </Card>
            </section>
          ) : null}

          {identity ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.subscriptionSection')}
              </h3>
              {entitlementLoading ? (
                <SkeletonRow
                  lines={2}
                  showAvatar={false}
                  label={t('common.loading')}
                />
              ) : entitlementError ? (
                <Card padding="md" className="flex flex-col gap-2.5 text-xs">
                  <p
                    role="alert"
                    className="text-[#9B1C2E] dark:text-[#F06475]"
                  >
                    {entitlementError}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    onClick={() => void loadEntitlement()}
                  >
                    {t('common.retry')}
                  </Button>
                </Card>
              ) : entitlement ? (
                <Card padding="md" className="flex flex-col gap-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('voice.currentTierLabel')}
                    </span>
                    <Badge
                      tone={
                        entitlement.tier === 'PREMIUM' ? 'accent' : 'neutral'
                      }
                    >
                      {entitlement.tier === 'PREMIUM'
                        ? t('voice.tierPremium')
                        : t('voice.tierFree')}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.subStateLabel')}
                    </span>
                    <Badge
                      tone={
                        entitlement.status === 'ACTIVE'
                          ? 'success'
                          : entitlement.status === 'GRACE_PERIOD' ||
                              entitlement.status === 'CANCELED'
                            ? 'warning'
                            : 'neutral'
                      }
                    >
                      {t(`settings.subState_${entitlement.status}`)}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#71717A] dark:text-[#A1A1AA]">
                      {t('settings.subProviderLabel')}
                    </span>
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                      {t(`settings.subProvider_${entitlement.provider}`)}
                    </span>
                  </div>

                  {entitlement.validUntilIso ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#71717A] dark:text-[#A1A1AA]">
                        {t('settings.subValidUntilLabel')}
                      </span>
                      <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                        {new Date(entitlement.validUntilIso).toLocaleDateString(
                          locale === 'bn' ? 'bn-BD' : 'en-US'
                        )}
                      </span>
                    </div>
                  ) : null}

                  <div className="flex items-start gap-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] p-2.5 text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                    <ShieldCheck
                      className="w-4 h-4 shrink-0 text-[#DC2636] dark:text-[#E53945] mt-0.5 stroke-[1.75]"
                      aria-hidden="true"
                    />
                    <span>{t('settings.subServerVerifiedNote')}</span>
                  </div>

                  {isMockMode ? (
                    <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                          {t('settings.subSandboxHeading')}
                        </span>
                        <Badge tone="warning">
                          {t('settings.subSandboxBadge')}
                        </Badge>
                      </div>

                      <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                        {t('settings.subSandboxIdempotentNote')}
                      </p>

                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
                        {(['GOOGLE_PLAY', 'APP_STORE'] as const).map((prov) => {
                          const active = sandboxProvider === prov;
                          return (
                            <button
                              key={prov}
                              type="button"
                              onClick={() => setSandboxProvider(prov)}
                              aria-pressed={active}
                              className={[
                                'min-h-[36px] px-2 rounded-[6px] text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                                active
                                  ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                                  : 'text-[#71717A] dark:text-[#A1A1AA]',
                              ].join(' ')}
                            >
                              {t(`settings.subProvider_${prov}`)}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {SANDBOX_STATES.map((stateOpt) => (
                          <Button
                            key={stateOpt}
                            variant={
                              entitlement.status === stateOpt &&
                              entitlement.provider === sandboxProvider
                                ? 'primary'
                                : 'secondary'
                            }
                            size="sm"
                            disabled={simulatingSub}
                            onClick={() =>
                              void handleSimulateSubscriptionState(stateOpt)
                            }
                          >
                            {t(`settings.subState_${stateOpt}`)}
                          </Button>
                        ))}
                      </div>

                      {subNotice ? (
                        <p className="text-[11px] font-medium text-[#246B45] dark:text-[#6DD39C]">
                          {subNotice}
                        </p>
                      ) : null}

                      {subError ? (
                        <p
                          role="alert"
                          className="text-[11px] font-medium text-[#9B1C2E] dark:text-[#F06475]"
                        >
                          {subError}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </Card>
              ) : null}
            </section>
          ) : null}

          {isModerationAdminRole(identity?.role) && onOpenModeration ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.moderationSection')}
              </h3>
              <Card padding="md" className="flex flex-col gap-3">
                <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.moderationDescription')}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={() => {
                    onClose();
                    onOpenModeration();
                  }}
                >
                  {t('settings.moderationButton')}
                </Button>
              </Card>
            </section>
          ) : null}

          {identity && quota ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.settingsSectionTitle')}
              </h3>
              <Card padding="md" className="flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    {t('voice.currentTierLabel')}
                  </span>
                  <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {quota.tier === 'PREMIUM'
                      ? t('voice.tierPremium')
                      : t('voice.tierFree')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    {t('voice.callsTodayLabel')}
                  </span>
                  <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                    {quota.usedTodayCalls} / {quota.dailyLimitCalls}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#71717A] dark:text-[#A1A1AA]">
                    {t('voice.maxCallCapLabel')}
                  </span>
                  <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                    {t('voice.minutesFormat').replace(
                      '{mins}',
                      String(Math.round(quota.maxCallDurationSeconds / 60))
                    )}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.neverPaywalledNote')}
                </p>
                {isMockMode && quota.usedTodayCalls > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    onClick={() => void previewResetDailyQuota()}
                  >
                    {t('voice.previewResetQuota')}
                  </Button>
                ) : null}
              </Card>
            </section>
          ) : null}

          {identity ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.dataPrivacySection')}
              </h3>
              <Card padding="md" className="flex flex-col gap-3">
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.downloadDataHint')}
                </p>

                {exportNotice === 'success' ? (
                  <p className="text-xs font-medium text-[#246B45] dark:text-[#6DD39C]">
                    {t('settings.downloadDataSuccess')}
                  </p>
                ) : exportNotice === 'error' ? (
                  <p className="text-xs font-medium text-[#9B1C2E] dark:text-[#F06475]">
                    {t('settings.downloadDataError')}
                  </p>
                ) : null}

                <div className="flex flex-col gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    loading={exportingData}
                    onClick={() => void handleDownloadData()}
                  >
                    <Download className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                    <span>
                      {exportingData
                        ? t('settings.downloadingData')
                        : t('settings.downloadDataButton')}
                    </span>
                  </Button>

                  <Button
                    variant="danger"
                    size="sm"
                    fullWidth
                    onClick={openDeleteConfirmation}
                  >
                    <Trash2 className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                    <span>{t('settings.deleteAccountButton')}</span>
                  </Button>
                </div>
              </Card>
            </section>
          ) : null}

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
            {t('settings.appearanceSection')}
          </h3>
          <Card padding="md" className="flex flex-col gap-3">
            <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
              {t('settings.themeLabel')}
            </span>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
              {THEME_OPTIONS.map((opt) => {
                const active = preference === opt;
                const labelKey =
                  opt === 'light'
                    ? 'settings.themeLight'
                    : opt === 'dark'
                      ? 'settings.themeDark'
                      : 'settings.themeSystem';

                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setThemePreference(opt)}
                    aria-pressed={active}
                    className={[
                      'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                        : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
                    ].join(' ')}
                  >
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>
          </Card>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
            {t('settings.languageSection')}
          </h3>
          <Card padding="md" className="flex flex-col gap-3">
            <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
              {t('settings.languageLabel')}
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626]">
              {(['en', 'bn'] as const).map((code) => {
                const active = locale === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLocale(code)}
                    aria-pressed={active}
                    className={[
                      'min-h-[40px] px-3 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                      active
                        ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]'
                        : 'text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
                    ].join(' ')}
                  >
                    {code === 'en'
                      ? t('settings.languageEn')
                      : t('settings.languageBn')}
                  </button>
                );
              })}
            </div>
          </Card>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
            {t('settings.connectionSection')}
          </h3>
          <Card padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                {t('settings.statusLabel')}
              </span>
              {health ? (
                <Badge
                  tone={health.status === 'READY' ? 'success' : 'warning'}
                >
                  {health.status === 'READY'
                    ? t('settings.statusReady')
                    : t('settings.statusConfigRequired')}
                </Badge>
              ) : null}
            </div>

            <div className="border-t border-[#E4E4E7] dark:border-[#262626] pt-3 flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.providerLabel')}
                </span>
                <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {providerLabel}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.endpointLabel')}
                </span>
                <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] truncate max-w-[210px]">
                  {health?.endpointLabel ?? '—'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[#71717A] dark:text-[#A1A1AA]">
                  {t('settings.lastChecked')}
                </span>
                <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                  {health
                    ? new Date(health.checkedAtIso).toLocaleTimeString(
                        locale === 'bn' ? 'bn-BD' : 'en-US',
                        { hour: '2-digit', minute: '2-digit', second: '2-digit' }
                      )
                    : '—'}
                </span>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={checking}
              onClick={() => void runHealthCheck()}
            >
              {checking ? t('common.loading') : t('settings.recheckHealth')}
            </Button>
          </Card>
        </section>

        {!isInstalled && (isInstallable || isIOS) ? (
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
              {t('settings.installSection')}
            </h3>
            <Card padding="md" className="flex flex-col gap-3">
              <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {t('settings.installHint')}
              </p>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => {
                  if (isInstallable) {
                    void install();
                  } else if (isIOS) {
                    setIosGuideOpen(true);
                  }
                }}
              >
                <Smartphone
                  className="w-4 h-4 stroke-[1.75]"
                  aria-hidden="true"
                />
                <span>
                  {isInstallable
                    ? t('settings.installButton')
                    : t('settings.installIOSButton')}
                </span>
              </Button>
            </Card>
          </section>
        ) : null}
      </div>
      </ModalSheet>

      <ModalSheet
        open={deleteModalOpen}
        onClose={() => {
          if (!deletingAccount) {
            setDeleteModalOpen(false);
          }
        }}
        title={t('settings.deleteModalTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {t('settings.deleteModalBody')}
          </p>

          <Card padding="md" className="flex flex-col gap-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
            <p>· {t('settings.deleteBulletSessions')}</p>
            <p>· {t('settings.deleteBulletProfile')}</p>
            <p>· {t('settings.deleteBulletAuditRetention')}</p>
            <p>· {t('settings.deleteBulletPermanent')}</p>
          </Card>

          <Input
            label={t('settings.deleteConfirmLabel')}
            placeholder={t('settings.deleteConfirmPlaceholder')}
            value={deletePhrase}
            onChange={(e) => {
              setDeletePhrase(e.target.value);
              if (deleteError) setDeleteError(null);
            }}
            errorText={deleteError ?? undefined}
            autoComplete="off"
            autoCapitalize="characters"
          />

          <div className="flex flex-col gap-2 pt-1">
            <Button
              variant="danger"
              size="md"
              fullWidth
              loading={deletingAccount}
              onClick={() => void handleConfirmDeleteAccount()}
            >
              {deletingAccount
                ? t('settings.deletingAccount')
                : t('settings.deleteConfirmAction')}
            </Button>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              disabled={deletingAccount}
              onClick={() => setDeleteModalOpen(false)}
            >
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </ModalSheet>

      <ModalSheet
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title={t('settings.installIOSModalTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {t('settings.installIOSStep1')}
          </p>
          <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {t('settings.installIOSStep2')}
          </p>
          <Button
            variant="secondary"
            size="md"
            fullWidth
            onClick={() => setIosGuideOpen(false)}
          >
            {t('common.close')}
          </Button>
        </div>
      </ModalSheet>
    </>
  );
}
