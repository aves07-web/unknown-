import { getAppEnvironment } from '../../config/env';
import {
  BillingEntitlementDTO,
  BlockEntryDTO,
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  LikeResultDTO,
  MatchDTO,
  PagedResult,
  PrivateIdentityDTO,
  PublicProfileDTO,
} from '../../domain';
import { DiscoveryRepository } from '../contracts';
import { BD_DEV_FIXTURES } from './devFixtures';
import { readModerationStateMap } from './MockSafetyAdapter';

const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';
const PREFS_STORE_KEY = 'unknown_mock_discovery_prefs_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';
const LIKES_KEY = 'unknown_mock_likes_v1';
const PASSES_KEY = 'unknown_mock_passes_v1';
const MATCHES_KEY = 'unknown_mock_matches_v1';
const DAILY_LIKES_KEY = 'unknown_mock_daily_likes_v1';
const ENTITLEMENTS_KEY = 'unknown_mock_entitlements_v1';

const MAX_BATCH_SIZE = 15;

interface StoredSession {
  uid: string;
}

interface StoredPrivateRecord {
  identity: PrivateIdentityDTO;
}

interface StoredLikeRecord {
  likeId: string;
  fromProfileId: string;
  toProfileId: string;
  createdAtIso: string;
}

function readViewerContext(): {
  uid: string;
  profileId: string;
  ownProfile: PublicProfileDTO;
  preferences: DiscoveryPreferencesDTO;
  blockedTargetIds: Set<string>;
} {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to browse profiles.'
    );
  }
  const session = JSON.parse(rawSession) as StoredSession;
  const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
  const records = rawPrivate
    ? (JSON.parse(rawPrivate) as Record<string, StoredPrivateRecord>)
    : {};
  const record = records[session.uid];
  const isOnboardingComplete =
    record?.identity.onboardingComplete === true ||
    (record?.identity.onboardingComplete === undefined &&
      record?.identity.onboardingCompleted === true);
  if (
    !record ||
    !record.identity.publicProfileId ||
    !record.identity.is18PlusVerified ||
    !isOnboardingComplete
  ) {
    throw new DomainError(
      DomainErrorCode.AGE_VERIFICATION_REQUIRED,
      'Complete 18+ verification before browsing.'
    );
  }
  const profileId = record.identity.publicProfileId;

  const rawPublic = window.localStorage.getItem(PUBLIC_STORE_KEY);
  const publicMap = rawPublic
    ? (JSON.parse(rawPublic) as Record<string, PublicProfileDTO>)
    : {};
  const ownProfile = publicMap[profileId];
  if (!ownProfile) {
    throw new DomainError(
      DomainErrorCode.PROFILE_INCOMPLETE,
      'Profile not initialized.'
    );
  }

  const rawPrefs = window.localStorage.getItem(PREFS_STORE_KEY);
  const prefsMap = rawPrefs
    ? (JSON.parse(rawPrefs) as Record<string, DiscoveryPreferencesDTO>)
    : {};
  const preferences: DiscoveryPreferencesDTO = prefsMap[session.uid] ?? {
    minAge: 18,
    maxAge: 35,
    interestedIn: ownProfile.interestedIn,
    cities: [ownProfile.city],
    anonymousQueueEnabled: true,
  };

  const rawBlocks = window.localStorage.getItem(BLOCKS_KEY);
  const blocks = rawBlocks ? (JSON.parse(rawBlocks) as BlockEntryDTO[]) : [];
  const blockedTargetIds = new Set(
    blocks.map((b) => b.blockId.replace(/^blk_/, ''))
  );

  return {
    uid: session.uid,
    profileId,
    ownProfile,
    preferences,
    blockedTargetIds,
  };
}

function matchesInterest(
  preference: InterestPreference,
  candidateGender: GenderIdentity
): boolean {
  if (preference === 'EVERYONE') return true;
  if (preference === 'WOMEN') return candidateGender === 'WOMAN';
  if (preference === 'MEN') return candidateGender === 'MAN';
  return false;
}

function sanitizeForDiscovery(
  profile: PublicProfileDTO,
  photosHidden: boolean
): PublicProfileDTO {
  const isPublic =
    !photosHidden && profile.visibilitySettings.photoVisibility === 'PUBLIC';
  const sourcePhotos = profile.galleryPhotos?.length
    ? profile.galleryPhotos
    : profile.photos ?? [];
  const approvedPublicPhotos = isPublic
    ? sourcePhotos.filter((p) => p.moderationStatus === 'APPROVED')
    : [];

  return {
    ...profile,
    coverPhotoUrl: isPublic ? profile.coverPhotoUrl : undefined,
    avatarUrl: isPublic ? profile.avatarUrl : undefined,
    galleryPhotos: approvedPublicPhotos,
    photos: approvedPublicPhotos,
    photoUrls: approvedPublicPhotos.map((p) => p.url),
  };
}

function readLikes(): Record<string, StoredLikeRecord> {
  try {
    const raw = window.localStorage.getItem(LIKES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredLikeRecord>) : {};
  } catch {
    return {};
  }
}

function readPasses(): Record<string, string[]> {
  try {
    const raw = window.localStorage.getItem(PASSES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function readMatches(): Record<string, MatchDTO> {
  try {
    const raw = window.localStorage.getItem(MATCHES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, MatchDTO>) : {};
  } catch {
    return {};
  }
}

interface StoredDailyLikeCount {
  utcDate: string;
  count: number;
}

function getUtcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(date: Date = new Date()): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
  ).toISOString();
}

function readDailyLikesMap(): Record<string, StoredDailyLikeCount> {
  try {
    const raw = window.localStorage.getItem(DAILY_LIKES_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, StoredDailyLikeCount>)
      : {};
  } catch {
    return {};
  }
}

function writeDailyLikesMap(
  map: Record<string, StoredDailyLikeCount>
): void {
  window.localStorage.setItem(DAILY_LIKES_KEY, JSON.stringify(map));
}

function readEntitlementTier(uid: string): 'FREE' | 'PREMIUM' {
  try {
    const raw = window.localStorage.getItem(ENTITLEMENTS_KEY);
    const map = raw
      ? (JSON.parse(raw) as Record<string, BillingEntitlementDTO>)
      : {};
    const ent = map[uid];
    if (!ent) return 'FREE';
    return ent.tier === 'PREMIUM' ? 'PREMIUM' : 'FREE';
  } catch {
    return 'FREE';
  }
}

function computeLikeQuota(
  uid: string,
  profileId: string
): DiscoveryLikeQuotaDTO {
  const tier = readEntitlementTier(uid);
  const dailyFreeLikes = getAppEnvironment().dailyFreeLikes;
  const today = getUtcDateKey();
  const map = readDailyLikesMap();
  const entry = map[profileId];
  const usedToday = entry && entry.utcDate === today ? entry.count : 0;
  const isUnlimited = tier === 'PREMIUM';
  const dailyLimit = isUnlimited ? 9999 : dailyFreeLikes;
  const remainingToday = isUnlimited
    ? 9999
    : Math.max(0, dailyLimit - usedToday);

  return {
    tier,
    dailyLimit,
    usedToday,
    remainingToday,
    isUnlimited,
    resetsAtIso: getNextUtcMidnightIso(),
  };
}

export class MockDiscoveryAdapter implements DiscoveryRepository {
  private cachedBatch: {
    viewerProfileId: string;
    prefsHash: string;
    items: DiscoveryCardDTO[];
  } | null = null;

  invalidateCache(): void {
    this.cachedBatch = null;
  }

  /**
   * Resets local passes/likes in mock preview so testers can replay Discovery.
   */
  resetPreviewHistory(viewerProfileId: string): void {
    const likes = readLikes();
    const passes = readPasses();
    delete passes[viewerProfileId];
    window.localStorage.setItem(PASSES_KEY, JSON.stringify(passes));

    for (const [k, rec] of Object.entries(likes)) {
      if (rec.fromProfileId === viewerProfileId) {
        delete likes[k];
      }
    }
    window.localStorage.setItem(LIKES_KEY, JSON.stringify(likes));

    const dailyMap = readDailyLikesMap();
    delete dailyMap[viewerProfileId];
    writeDailyLikesMap(dailyMap);

    this.invalidateCache();
  }

  async getDailyLikeQuota(): Promise<DiscoveryLikeQuotaDTO> {
    const { uid, profileId } = readViewerContext();
    return computeLikeQuota(uid, profileId);
  }

  async fetchDiscoveryBatch(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>> {
    const boundedLimit = Math.min(Math.max(1, limit), MAX_BATCH_SIZE);
    const { profileId, ownProfile, preferences, blockedTargetIds } =
      readViewerContext();

    const modMap = readModerationStateMap();
    const modSignature = Object.entries(modMap)
      .filter(([, state]) => state.suspended || state.photosHidden)
      .sort(([a], [b]) => a.localeCompare(b));

    const prefsHash = JSON.stringify({
      minAge: preferences.minAge,
      maxAge: preferences.maxAge,
      interestedIn: preferences.interestedIn,
      intentionFilter: preferences.intentionFilter ?? 'ALL',
      cities: preferences.cities,
      ownGender: ownProfile.gender,
      blocks: Array.from(blockedTargetIds).sort(),
      moderation: modSignature,
    });

    if (
      !cursor &&
      this.cachedBatch &&
      this.cachedBatch.viewerProfileId === profileId &&
      this.cachedBatch.prefsHash === prefsHash &&
      this.cachedBatch.items.length > 0
    ) {
      return {
        items: this.cachedBatch.items.slice(0, boundedLimit),
        nextCursor: null,
        hasMore: this.cachedBatch.items.length > boundedLimit,
      };
    }

    const likes = readLikes();
    const passesMap = readPasses();
    const passedIds = new Set(passesMap[profileId] ?? []);
    const matches = readMatches();

    const eligible: DiscoveryCardDTO[] = [];

    for (const fixture of BD_DEV_FIXTURES) {
      const candidate = fixture.profile;

      // Mandatory exclusions: self, paused, suspended, bidirectional blocks, already liked/passed/matched
      if (candidate.profileId === profileId) continue;
      if (fixture.accountStatus !== 'ACTIVE') continue;
      const targetMod = modMap[candidate.profileId];
      if (targetMod?.suspended) continue;
      if (!candidate.visibilitySettings.discoveryVisible) continue;
      if (fixture.blocksViewer || blockedTargetIds.has(candidate.profileId)) {
        continue;
      }

      const likeKey = `${profileId}__${candidate.profileId}`;
      const matchKey = `m_${[profileId, candidate.profileId].sort().join('__')}`;
      if (likes[likeKey] || passedIds.has(candidate.profileId) || matches[matchKey]) {
        continue;
      }

      // Preference compatibility (age + bidirectional gender interest)
      if (
        candidate.age < preferences.minAge ||
        candidate.age > preferences.maxAge
      ) {
        continue;
      }
      if (!matchesInterest(preferences.interestedIn, candidate.gender)) {
        continue;
      }
      if (!matchesInterest(candidate.interestedIn, ownProfile.gender)) {
        continue;
      }
      if (
        preferences.intentionFilter &&
        preferences.intentionFilter !== 'ALL' &&
        candidate.intention !== preferences.intentionFilter
      ) {
        continue;
      }

      const sharedInterests = candidate.interests.filter((tag) =>
        ownProfile.interests.includes(tag)
      );

      eligible.push({
        profile: sanitizeForDiscovery(candidate, Boolean(targetMod?.photosHidden)),
        compatibilityHints: sharedInterests,
      });
    }

    // Prioritize same-city matches first, while keeping remaining Bangladesh cities discoverable
    eligible.sort((a, b) => {
      const aCityMatch = preferences.cities.includes(a.profile.city) ? 0 : 1;
      const bCityMatch = preferences.cities.includes(b.profile.city) ? 0 : 1;
      return aCityMatch - bCityMatch;
    });

    const offset = cursor ? Math.max(0, Number(cursor) || 0) : 0;
    const page = eligible.slice(offset, offset + boundedLimit);
    const hasMore = offset + boundedLimit < eligible.length;

    if (!cursor) {
      this.cachedBatch = {
        viewerProfileId: profileId,
        prefsHash,
        items: eligible,
      };
    }

    return {
      items: page,
      nextCursor: hasMore ? String(offset + boundedLimit) : null,
      hasMore,
    };
  }

  async sendLike(targetProfileId: string): Promise<LikeResultDTO> {
    const { uid, profileId, blockedTargetIds } = readViewerContext();
    if (targetProfileId === profileId) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Cannot like your own profile.'
      );
    }
    if (blockedTargetIds.has(targetProfileId)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Cannot interact with a blocked account.'
      );
    }
    if (readModerationStateMap()[targetProfileId]?.suspended) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'This profile is no longer available.'
      );
    }

    const likes = readLikes();
    const likeId = `${profileId}__${targetProfileId}`;
    const reverseLikeId = `${targetProfileId}__${profileId}`;
    const matchId = `m_${[profileId, targetProfileId].sort().join('__')}`;
    const matches = readMatches();

    // Idempotent check: prevent duplicate likes and duplicate match records
    if (likes[likeId]) {
      const existingMatch = matches[matchId];
      return {
        likeId,
        targetProfileId,
        outcome: existingMatch ? 'MATCHED' : 'LIKED',
        matchId: existingMatch?.matchId,
        matchedAtIso: existingMatch?.matchedAtIso,
        quota: computeLikeQuota(uid, profileId),
      };
    }

    const currentQuota = computeLikeQuota(uid, profileId);
    if (!currentQuota.isUnlimited && currentQuota.remainingToday <= 0) {
      throw new DomainError(
        DomainErrorCode.QUOTA_EXCEEDED,
        'Daily like limit reached. Please check back tomorrow after UTC midnight.'
      );
    }

    const now = new Date().toISOString();
    likes[likeId] = {
      likeId,
      fromProfileId: profileId,
      toProfileId: targetProfileId,
      createdAtIso: now,
    };
    window.localStorage.setItem(LIKES_KEY, JSON.stringify(likes));

    const today = getUtcDateKey();
    const dailyMap = readDailyLikesMap();
    const prevCount =
      dailyMap[profileId] && dailyMap[profileId].utcDate === today
        ? dailyMap[profileId].count
        : 0;
    dailyMap[profileId] = { utcDate: today, count: prevCount + 1 };
    writeDailyLikesMap(dailyMap);

    const updatedQuota = computeLikeQuota(uid, profileId);

    const fixture = BD_DEV_FIXTURES.find(
      (f) => f.profile.profileId === targetProfileId
    );
    const isMutual = Boolean(likes[reverseLikeId] || fixture?.preLikesViewer);

    this.invalidateCache();

    if (isMutual && fixture) {
      if (!matches[matchId]) {
        const approvedPhotos = fixture.profile.photos.filter(
          (p) => p.moderationStatus === 'APPROVED'
        );
        matches[matchId] = {
          matchId,
          peerProfile: {
            ...fixture.profile,
            photos: approvedPhotos,
            photoUrls: approvedPhotos.map((p) => p.url),
          },
          source: 'DISCOVERY',
          matchedAtIso: now,
          unreadCount: 0,
          myPhotoVisible: true,
          peerPhotoVisible: true,
          participantAProfileId: profileId,
          participantBProfileId: targetProfileId,
          photoVisibleByProfileId: {
            [profileId]: true,
            [targetProfileId]: true,
          },
        } as MatchDTO;
        window.localStorage.setItem(MATCHES_KEY, JSON.stringify(matches));
      }

      return {
        likeId,
        targetProfileId,
        outcome: 'MATCHED',
        matchId,
        matchedAtIso: matches[matchId].matchedAtIso,
        quota: updatedQuota,
      };
    }

    return {
      likeId,
      targetProfileId,
      outcome: 'LIKED',
      quota: updatedQuota,
    };
  }

  async passProfile(targetProfileId: string): Promise<void> {
    const { profileId } = readViewerContext();
    const passes = readPasses();
    const current = new Set(passes[profileId] ?? []);
    current.add(targetProfileId);
    passes[profileId] = Array.from(current);
    window.localStorage.setItem(PASSES_KEY, JSON.stringify(passes));
    this.invalidateCache();
  }
}
