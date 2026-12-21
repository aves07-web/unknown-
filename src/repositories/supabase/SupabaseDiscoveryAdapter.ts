import { getAppEnvironment } from '../../config/env';
import {
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  DomainError,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  LikeResultDTO,
  PagedResult,
  PublicProfileDTO,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { DiscoveryRepository } from '../contracts';
import {
  PUBLIC_PROFILE_COLUMNS,
  SupabaseProfileRow,
  defaultDiscoveryPreferences,
  defaultPrivacySettings,
  findProfileByAnyId,
  mapRowToPublicProfile,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

const MAX_BATCH_SIZE = 15;

interface SwipeRow {
  target_id: string;
  action: 'LIKE' | 'PASS';
}

interface MatchPairRow {
  user_a_id: string;
  user_b_id: string;
}

function getUtcMidnightIso(date: Date = new Date()): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  ).toISOString();
}

function getNextUtcMidnightIso(date: Date = new Date()): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
  ).toISOString();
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

function sanitizeForDiscovery(row: SupabaseProfileRow): PublicProfileDTO {
  const privacy = defaultPrivacySettings(row.privacy_settings);
  const isPublic =
    !row.moderation_photos_hidden && privacy.photoVisibility === 'PUBLIC';
  return mapRowToPublicProfile(row, {
    viewerIsOwner: false,
    stripPhotos: !isPublic,
  });
}

export class SupabaseDiscoveryAdapter implements DiscoveryRepository {
  private async computeLikeQuota(uid: string): Promise<DiscoveryLikeQuotaDTO> {
    const client = requireSupabase();
    const dailyFreeLikes = getAppEnvironment().dailyFreeLikes;
    const todayStartIso = getUtcMidnightIso();

    let tier: 'FREE' | 'PREMIUM' = 'FREE';
    try {
      const { data: ent } = await client
        .from('billing_entitlements')
        .select('tier, status')
        .eq('user_id', uid)
        .maybeSingle<{ tier?: string; status?: string }>();
      if (
        ent?.tier === 'PREMIUM' &&
        (ent.status === 'ACTIVE' || ent.status === 'GRACE_PERIOD')
      ) {
        tier = 'PREMIUM';
      }
    } catch {
      // Fallback to FREE if billing_entitlements table is absent
    }

    const { count, error } = await client
      .from('swipes')
      .select('id', { count: 'exact', head: true })
      .eq('swiper_id', uid)
      .eq('action', 'LIKE')
      .gte('created_at', todayStartIso);

    if (error) {
      throw mapSupabaseError(error);
    }

    const usedToday = count ?? 0;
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

  private async requireViewerContext() {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (
      !row.onboarding_complete ||
      !row.is_18_plus_verified ||
      row.account_status !== 'ACTIVE'
    ) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ verification before browsing.'
      );
    }

    const ownProfile = mapRowToPublicProfile(row, { viewerIsOwner: true });
    const preferences = defaultDiscoveryPreferences(
      row.discovery_preferences,
      ownProfile.city,
      ownProfile.interestedIn
    );
    const blockedIds = new Set(row.blocked_profile_ids ?? []);

    return {
      client,
      uid: user.id,
      ownRow: row,
      ownProfile,
      preferences,
      blockedIds,
    };
  }

  async getDailyLikeQuota(): Promise<DiscoveryLikeQuotaDTO> {
    const { uid } = await this.requireViewerContext();
    return this.computeLikeQuota(uid);
  }

  async fetchDiscoveryBatch(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>> {
    const boundedLimit = Math.min(Math.max(1, limit), MAX_BATCH_SIZE);
    const { client, uid, ownRow, ownProfile, preferences, blockedIds } =
      await this.requireViewerContext();

    const [{ data: candidates, error: candErr }, { data: mySwipes }, { data: myMatches }] =
      await Promise.all([
        client
          .from('profiles')
          .select(`${PUBLIC_PROFILE_COLUMNS}, blocked_profile_ids`)
          .neq('id', uid)
          .eq('onboarding_complete', true)
          .eq('is_18_plus_verified', true)
          .eq('account_status', 'ACTIVE')
          .eq('moderation_suspended', false)
          .limit(100)
          .returns<SupabaseProfileRow[]>(),
        client
          .from('swipes')
          .select('target_id, action')
          .eq('swiper_id', uid),
        client
          .from('matches')
          .select('user_a_id, user_b_id')
          .or(`user_a_id.eq.${uid},user_b_id.eq.${uid}`),
      ]);

    if (candErr) {
      throw mapSupabaseError(candErr);
    }

    const swipedUserIds = new Set(
      ((mySwipes ?? []) as SwipeRow[]).map((s) => s.target_id)
    );
    const matchedUserIds = new Set<string>();
    for (const m of (myMatches ?? []) as MatchPairRow[]) {
      matchedUserIds.add(m.user_a_id === uid ? m.user_b_id : m.user_a_id);
    }

    const ownPublicId = ownRow.public_profile_id ?? ownRow.id;
    const eligible: DiscoveryCardDTO[] = [];

    for (const raw of (candidates ?? []) as SupabaseProfileRow[]) {
      if (raw.id === uid) continue;
      if (swipedUserIds.has(raw.id) || matchedUserIds.has(raw.id)) continue;

      const candPublicId = raw.public_profile_id ?? raw.id;
      if (blockedIds.has(raw.id) || blockedIds.has(candPublicId)) continue;

      const candBlocked = new Set(raw.blocked_profile_ids ?? []);
      if (candBlocked.has(uid) || candBlocked.has(ownPublicId)) continue;

      const privacy = defaultPrivacySettings(raw.privacy_settings);
      if (!privacy.discoveryVisible) continue;

      const candidate = sanitizeForDiscovery(raw);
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
        profile: candidate,
        compatibilityHints: sharedInterests,
      });
    }

    eligible.sort((a, b) => {
      const aCity = preferences.cities.includes(a.profile.city) ? 0 : 1;
      const bCity = preferences.cities.includes(b.profile.city) ? 0 : 1;
      return aCity - bCity;
    });

    const offset = cursor ? Math.max(0, Number(cursor) || 0) : 0;
    const page = eligible.slice(offset, offset + boundedLimit);
    const hasMore = offset + boundedLimit < eligible.length;

    return {
      items: page,
      nextCursor: hasMore ? String(offset + boundedLimit) : null,
      hasMore,
    };
  }

  async sendLike(targetProfileId: string): Promise<LikeResultDTO> {
    const { client, uid, ownRow, ownProfile, blockedIds } =
      await this.requireViewerContext();
    const targetRow = await findProfileByAnyId(client, targetProfileId);

    if (!targetRow) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'This profile is no longer available.'
      );
    }
    if (targetRow.id === uid) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Cannot like your own profile.'
      );
    }

    const targetPublicId = targetRow.public_profile_id ?? targetRow.id;
    if (
      blockedIds.has(targetRow.id) ||
      blockedIds.has(targetPublicId)
    ) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Cannot interact with a blocked account.'
      );
    }
    if (targetRow.moderation_suspended || targetRow.account_status !== 'ACTIVE') {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'This profile is no longer available.'
      );
    }

    // Idempotent check for an existing LIKE
    const { data: existingSwipe } = await client
      .from('swipes')
      .select('id, action')
      .eq('swiper_id', uid)
      .eq('target_id', targetRow.id)
      .maybeSingle<{ id: string; action: 'LIKE' | 'PASS' }>();

    const [sortedA, sortedB] = [uid, targetRow.id].sort();
    const matchKey = `m_${sortedA}__${sortedB}`;

    if (existingSwipe?.action === 'LIKE') {
      const { data: existingMatch } = await client
        .from('matches')
        .select('match_key, matched_at')
        .eq('match_key', matchKey)
        .maybeSingle<{ match_key: string; matched_at: string }>();

      const quota = await this.computeLikeQuota(uid);
      return {
        likeId: existingSwipe.id,
        targetProfileId,
        outcome: existingMatch ? 'MATCHED' : 'LIKED',
        matchId: existingMatch?.match_key,
        matchedAtIso: existingMatch?.matched_at,
        quota,
      };
    }

    const currentQuota = await this.computeLikeQuota(uid);
    if (!currentQuota.isUnlimited && currentQuota.remainingToday <= 0) {
      throw new DomainError(
        DomainErrorCode.QUOTA_EXCEEDED,
        'Daily like limit reached. Please check back tomorrow after UTC midnight.'
      );
    }

    const nowIso = new Date().toISOString();
    const { data: swipeRow, error: swipeError } = await client
      .from('swipes')
      .upsert(
        {
          swiper_id: uid,
          target_id: targetRow.id,
          action: 'LIKE',
          created_at: nowIso,
        },
        { onConflict: 'swiper_id,target_id' }
      )
      .select('id')
      .single<{ id: string }>();

    if (swipeError || !swipeRow) {
      throw mapSupabaseError(swipeError ?? new Error('Unable to save like.'));
    }

    const updatedQuota = await this.computeLikeQuota(uid);

    // Check if the other user already liked us
    const { data: reverseSwipe } = await client
      .from('swipes')
      .select('id')
      .eq('swiper_id', targetRow.id)
      .eq('target_id', uid)
      .eq('action', 'LIKE')
      .maybeSingle<{ id: string }>();

    if (!reverseSwipe) {
      return {
        likeId: swipeRow.id,
        targetProfileId,
        outcome: 'LIKED',
        quota: updatedQuota,
      };
    }

    const targetPublic = mapRowToPublicProfile(targetRow, {
      viewerIsOwner: false,
    });
    const sharedInterests = targetPublic.interests.filter((tag) =>
      ownProfile.interests.includes(tag)
    );
    const sharedCity =
      ownRow.city && targetRow.city && ownRow.city === targetRow.city
        ? ownRow.city
        : null;

    const { data: matchRow, error: matchErr } = await client
      .from('matches')
      .upsert(
        {
          match_key: matchKey,
          user_a_id: sortedA,
          user_b_id: sortedB,
          source: 'DISCOVERY',
          shared_interests: sharedInterests,
          shared_city: sharedCity,
          photo_visible_a: true,
          photo_visible_b: true,
          matched_at: nowIso,
        },
        { onConflict: 'match_key', ignoreDuplicates: true }
      )
      .select('match_key, matched_at')
      .maybeSingle<{ match_key: string; matched_at: string }>();

    if (matchErr) {
      throw mapSupabaseError(matchErr);
    }

    return {
      likeId: swipeRow.id,
      targetProfileId,
      outcome: 'MATCHED',
      matchId: matchRow?.match_key ?? matchKey,
      matchedAtIso: matchRow?.matched_at ?? nowIso,
      quota: updatedQuota,
    };
  }

  async passProfile(targetProfileId: string): Promise<void> {
    const { client, uid } = await this.requireViewerContext();
    const targetRow = await findProfileByAnyId(client, targetProfileId);
    if (!targetRow || targetRow.id === uid) return;

    const { error } = await client.from('swipes').upsert(
      {
        swiper_id: uid,
        target_id: targetRow.id,
        action: 'PASS',
        created_at: new Date().toISOString(),
      },
      { onConflict: 'swiper_id,target_id' }
    );

    if (error) {
      throw mapSupabaseError(error);
    }
  }
}
