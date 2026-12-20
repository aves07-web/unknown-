import {
  AnonymousQueuePreferencesDTO,
  BillingEntitlementDTO,
  DeviceSessionDTO,
  DiscoveryPreferencesDTO,
  MatchDTO,
  PrivateIdentityDTO,
  PublicProfileDTO,
  VoiceQuotaDTO,
} from '../../domain';
import {
  getBillingRepository,
  getMatchRepository,
  getProfileRepository,
  getSafetyRepository,
  getSessionRepository,
  getVoiceRepository,
} from '../../repositories';
import {
  NotificationPreferences,
  readNotificationPreferences,
} from './notificationPreferences';

export interface MatchMetadataExport {
  matchId: string;
  source: MatchDTO['source'];
  matchedAtIso: string;
  peerProfileId: string;
  peerDisplayName: string;
  lastMessageAtIso: string | null;
  unreadCount: number;
}

export interface UserDataExportBundle {
  exportedAtIso: string;
  app: 'UNKNOWN';
  privateAccount: {
    uid: string;
    role: PrivateIdentityDTO['role'];
    publicProfileId: string | null;
    email: string | null;
    phone: string | null;
    dateOfBirth: string | null;
    accountStatus: PrivateIdentityDTO['accountStatus'];
    is18PlusVerified: boolean;
    onboardingCompleted: boolean;
    privacySettings: PrivateIdentityDTO['privacySettings'];
    createdAt: string;
    updatedAt: string;
  };
  publicProfile: PublicProfileDTO | null;
  preferences: {
    discovery: DiscoveryPreferencesDTO | null;
    anonymousQueue: AnonymousQueuePreferencesDTO | null;
    notifications: NotificationPreferences;
  };
  consents: PrivateIdentityDTO['consents'];
  consentTimestamps: PrivateIdentityDTO['consentTimestamps'];
  activeSessions: DeviceSessionDTO[];
  matchesMetadata: MatchMetadataExport[];
  blockedAccountsCount: number;
  subscriptionEntitlement: BillingEntitlementDTO | null;
  voiceAllowance: VoiceQuotaDTO | null;
  auditRetentionNotice: string;
}

export async function buildAndDownloadUserData(
  identity: PrivateIdentityDTO,
  activeSessions: DeviceSessionDTO[]
): Promise<UserDataExportBundle> {
  const profileRepo = getProfileRepository();
  const sessionRepo = getSessionRepository();
  const matchRepo = getMatchRepository();
  const safetyRepo = getSafetyRepository();
  const voiceRepo = getVoiceRepository();
  const billingRepo = getBillingRepository();

  const [
    profileRes,
    discoveryRes,
    anonPrefsRes,
    matchesRes,
    blocksRes,
    entitlementRes,
    voiceRes,
  ] = await Promise.allSettled([
    profileRepo.getOwnPublicProfile(),
    profileRepo.getDiscoveryPreferences(),
    sessionRepo.getQueuePreferences(),
    matchRepo.listMatches(null, 100),
    safetyRepo.listBlocks(),
    billingRepo.getEntitlement(),
    voiceRepo.getVoiceQuota(),
  ]);

  const publicProfile =
    profileRes.status === 'fulfilled' ? profileRes.value : null;
  const discoveryPrefs =
    discoveryRes.status === 'fulfilled' ? discoveryRes.value : null;
  const anonPrefs =
    anonPrefsRes.status === 'fulfilled' ? anonPrefsRes.value : null;
  const matches =
    matchesRes.status === 'fulfilled' ? matchesRes.value.items : [];
  const blocks = blocksRes.status === 'fulfilled' ? blocksRes.value : [];
  const subscriptionEntitlement =
    entitlementRes.status === 'fulfilled' ? entitlementRes.value : null;
  const voiceQuota = voiceRes.status === 'fulfilled' ? voiceRes.value : null;

  const notificationPrefs = readNotificationPreferences(identity.uid);

  const exportBundle: UserDataExportBundle = {
    exportedAtIso: new Date().toISOString(),
    app: 'UNKNOWN',
    privateAccount: {
      uid: identity.uid,
      role: identity.role,
      publicProfileId: identity.publicProfileId,
      email: identity.email,
      phone: identity.phone,
      dateOfBirth: identity.dateOfBirth,
      accountStatus: identity.accountStatus,
      is18PlusVerified: identity.is18PlusVerified,
      onboardingCompleted: identity.onboardingCompleted,
      privacySettings: identity.privacySettings,
      createdAt: identity.createdAt,
      updatedAt: identity.updatedAt,
    },
    publicProfile,
    preferences: {
      discovery: discoveryPrefs,
      anonymousQueue: anonPrefs,
      notifications: notificationPrefs,
    },
    consents: identity.consents,
    consentTimestamps: identity.consentTimestamps,
    activeSessions,
    matchesMetadata: matches.map((m) => ({
      matchId: m.matchId,
      source: m.source,
      matchedAtIso: m.matchedAtIso,
      peerProfileId: m.peerProfile.profileId,
      peerDisplayName: m.peerProfile.displayName,
      lastMessageAtIso: m.lastMessageAtIso ?? null,
      unreadCount: m.unreadCount,
    })),
    blockedAccountsCount: blocks.length,
    subscriptionEntitlement,
    voiceAllowance: voiceQuota,
    auditRetentionNotice:
      'Upon account deletion, active sessions, refresh tokens, push tokens, public profiles, and private identity records are removed immediately; legally required moderation audit logs and bounded safety report metadata remain immutable without public exposure.',
  };

  if (typeof document !== 'undefined') {
    const jsonText = JSON.stringify(exportBundle, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const objectUrl = URL.createObjectURL(blob);
    const dateSlug = exportBundle.exportedAtIso.slice(0, 10);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `unknown-my-data-${dateSlug}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  return exportBundle;
}
