import { getAppEnvironment } from '../../config/env';
import {
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousRevealState,
  AnonymousSessionDTO,
  AnonymousSessionStatus,
  DomainError,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  PublicProfileDTO,
  validateAnonymousQueuePreferences,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { SessionRepository, UnsubscribeFn } from '../contracts';
import {
  PUBLIC_PROFILE_COLUMNS,
  SupabaseProfileRow,
  defaultAnonymousPreferences,
  defaultPrivacySettings,
  mapRowToPublicProfile,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

const QUEUE_TICKET_TTL_MS = 3 * 60 * 1000;

export interface SupabaseAnonymousSessionRow {
  id: string;
  participant_a_id: string;
  participant_b_id: string | null;
  status:
    | AnonymousSessionStatus
    | 'QUEUED'
    | 'CANCELLED'
    | 'EXPIRED';
  queue_preferences: Partial<AnonymousQueuePreferencesDTO> | null;
  queued_at: string;
  expires_at: string;
  started_at: string | null;
  ended_at: string | null;
  reported_at: string | null;
  reported_by_id: string | null;
  report_reason: string | null;
  report_details: string | null;
  locked_for_review: boolean;
  matched: boolean;
  shared_interests: string[] | null;
  reveal_requested_by_a: boolean;
  reveal_requested_by_b: boolean;
  reveal_declined_by: string | null;
  revealed_match_id: string | null;
}

function matchesGenderPref(
  gender: GenderIdentity,
  pref: InterestPreference
): boolean {
  if (pref === 'EVERYONE') return true;
  if (pref === 'WOMEN') return gender === 'WOMAN';
  if (pref === 'MEN') return gender === 'MAN';
  return false;
}

function areMutuallyCompatible(
  profileA: PublicProfileDTO,
  prefsA: AnonymousQueuePreferencesDTO,
  profileB: PublicProfileDTO,
  prefsB: AnonymousQueuePreferencesDTO
): boolean {
  if (profileA.profileId === profileB.profileId) return false;
  if (profileB.age < prefsA.minAge || profileB.age > prefsA.maxAge) {
    return false;
  }
  if (profileA.age < prefsB.minAge || profileA.age > prefsB.maxAge) {
    return false;
  }
  if (!matchesGenderPref(profileB.gender, prefsA.interestedIn)) return false;
  if (!matchesGenderPref(profileA.gender, prefsB.interestedIn)) return false;

  if (
    prefsA.language !== 'both' &&
    !profileB.languages.includes(prefsA.language)
  ) {
    return false;
  }
  if (
    prefsB.language !== 'both' &&
    !profileA.languages.includes(prefsB.language)
  ) {
    return false;
  }
  return true;
}

function stripPhotos(profile: PublicProfileDTO): PublicProfileDTO {
  return {
    ...profile,
    coverPhotoUrl: undefined,
    avatarUrl: undefined,
    galleryPhotos: [],
    photos: [],
    photoUrls: [],
  };
}

function toQueueTicketDto(
  row: SupabaseAnonymousSessionRow
): AnonymousQueueTicketDTO {
  const mappedStatus =
    row.status === 'ACTIVE' || row.status === 'REVEALED'
      ? 'MATCHED'
      : row.status === 'CANCELLED'
        ? 'CANCELLED'
        : row.status === 'EXPIRED'
          ? 'EXPIRED'
          : 'QUEUED';

  return {
    ticketId: row.id,
    status: mappedStatus,
    preferences: defaultAnonymousPreferences(row.queue_preferences),
    queuedAtIso: row.queued_at,
    expiresAtIso: row.expires_at,
    matchedSessionId:
      mappedStatus === 'MATCHED' ? row.id : undefined,
  };
}

export class SupabaseSessionAdapter implements SessionRepository {
  private async requireEligibleViewer() {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (!row.onboarding_complete || !row.is_18_plus_verified) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ verification before joining anonymous mode.'
      );
    }
    if (row.account_status !== 'ACTIVE' || row.moderation_suspended) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'This account is not eligible for anonymous sessions.'
      );
    }

    return {
      client,
      uid: user.id,
      ownRow: row,
      ownProfile: mapRowToPublicProfile(row, { viewerIsOwner: true }),
      blockedIds: new Set(row.blocked_profile_ids ?? []),
    };
  }

  private async toSessionDto(
    row: SupabaseAnonymousSessionRow,
    viewerUid: string
  ): Promise<AnonymousSessionDTO> {
    const isA = row.participant_a_id === viewerUid;
    const isB = row.participant_b_id === viewerUid;
    if (!isA && !isB) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'You are not a participant in this session.'
      );
    }

    let revealState: AnonymousRevealState = 'NONE';
    if (
      row.status === 'REVEALED' &&
      row.reveal_requested_by_a &&
      row.reveal_requested_by_b &&
      !row.reveal_declined_by
    ) {
      revealState = 'MUTUAL_ACCEPTED';
    } else if (row.reveal_declined_by) {
      revealState = 'DECLINED';
    } else if (
      (isA && row.reveal_requested_by_a) ||
      (isB && row.reveal_requested_by_b)
    ) {
      revealState = 'SELF_REQUESTED';
    } else if (
      (isA && row.reveal_requested_by_b) ||
      (isB && row.reveal_requested_by_a)
    ) {
      revealState = 'PEER_REQUESTED';
    }

    const sessionStatus: AnonymousSessionStatus =
      row.status === 'REVEALED' ||
      row.status === 'ENDED' ||
      row.status === 'REPORTED'
        ? row.status
        : 'ACTIVE';

    const dto: AnonymousSessionDTO = {
      sessionId: row.id,
      selfAlias: isA ? 'Participant A' : 'Participant B',
      peerAlias: isA ? 'Participant B' : 'Participant A',
      status: sessionStatus,
      revealState,
      startedAtIso: row.started_at ?? row.queued_at,
      endedAtIso: row.ended_at ?? undefined,
      reportedAtIso: row.reported_at ?? undefined,
      lockedForReview: Boolean(row.locked_for_review),
      matched: Boolean(row.matched || row.status === 'REVEALED'),
      serverNowIso: new Date().toISOString(),
      sharedInterests: row.shared_interests ?? [],
    };

    if (
      row.status === 'REVEALED' &&
      revealState === 'MUTUAL_ACCEPTED' &&
      row.revealed_match_id
    ) {
      const peerUid = isA ? row.participant_b_id : row.participant_a_id;
      if (peerUid) {
        const client = requireSupabase();
        const { data: peerRow } = await client
          .from('profiles')
          .select(PUBLIC_PROFILE_COLUMNS)
          .eq('id', peerUid)
          .maybeSingle<SupabaseProfileRow>();
        if (peerRow) {
          dto.revealedMatchId = row.revealed_match_id;
          dto.revealedPeerProfile = stripPhotos(
            mapRowToPublicProfile(peerRow, { viewerIsOwner: false })
          );
        }
      }
    }

    return dto;
  }

  async getQueuePreferences(): Promise<AnonymousQueuePreferencesDTO> {
    const { ownRow } = await this.requireEligibleViewer();
    return defaultAnonymousPreferences(
      ownRow.anonymous_preferences,
      ownRow.interested_in ?? 'EVERYONE'
    );
  }

  async updateQueuePreferences(
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO> {
    const validated = validateAnonymousQueuePreferences(prefs);
    const { client, uid } = await this.requireEligibleViewer();

    const { error } = await client
      .from('profiles')
      .update({
        anonymous_preferences: validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', uid);

    if (error) {
      throw mapSupabaseError(error);
    }
    return validated;
  }

  async enterQueue(
    prefs?: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueueTicketDTO> {
    if (!getAppEnvironment().featureFlags.anonymousQueueEnabled) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'Anonymous queue is temporarily disabled by server configuration.'
      );
    }

    const { client, uid, ownRow, ownProfile, blockedIds } =
      await this.requireEligibleViewer();

    const { data: existingActive } = await client
      .from('anonymous_sessions')
      .select('id')
      .eq('status', 'ACTIVE')
      .or(`participant_a_id.eq.${uid},participant_b_id.eq.${uid}`)
      .limit(1);

    if (existingActive && existingActive.length > 0) {
      throw new DomainError(
        DomainErrorCode.DUPLICATE_ACTION,
        'You already have an active anonymous session.'
      );
    }

    const queuePrefs = prefs
      ? await this.updateQueuePreferences(prefs)
      : await this.getQueuePreferences();

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Cancel any existing queued tickets belonging to this user
    await client
      .from('anonymous_sessions')
      .update({ status: 'CANCELLED', ended_at: nowIso })
      .eq('participant_a_id', uid)
      .eq('status', 'QUEUED');

    // Look for compatible waiting users in anonymous_sessions
    const { data: waitingRows, error: waitErr } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('status', 'QUEUED')
      .is('participant_b_id', null)
      .neq('participant_a_id', uid)
      .gt('expires_at', nowIso)
      .order('queued_at', { ascending: true })
      .limit(20);

    if (waitErr) {
      throw mapSupabaseError(waitErr);
    }

    const candidates = (waitingRows ?? []) as SupabaseAnonymousSessionRow[];
    if (candidates.length > 0) {
      const candidateUserIds = Array.from(
        new Set(candidates.map((c) => c.participant_a_id))
      );
      const { data: candProfiles } = await client
        .from('profiles')
        .select(`${PUBLIC_PROFILE_COLUMNS}, blocked_profile_ids`)
        .in('id', candidateUserIds)
        .returns<SupabaseProfileRow[]>();

      const candProfileMap = new Map<string, SupabaseProfileRow>();
      for (const p of candProfiles ?? []) {
        candProfileMap.set(p.id, p);
      }

      const ownPublicId = ownRow.public_profile_id ?? ownRow.id;

      for (const cand of candidates) {
        const peerRow = candProfileMap.get(cand.participant_a_id);
        if (!peerRow || peerRow.moderation_suspended) continue;
        const peerPublicId = peerRow.public_profile_id ?? peerRow.id;
        if (blockedIds.has(peerRow.id) || blockedIds.has(peerPublicId)) continue;

        const peerBlocked = new Set(peerRow.blocked_profile_ids ?? []);
        if (peerBlocked.has(uid) || peerBlocked.has(ownPublicId)) continue;

        const peerPrivacy = defaultPrivacySettings(peerRow.privacy_settings);
        if (!peerPrivacy.anonymousQueueEnabled) continue;

        const peerProfile = mapRowToPublicProfile(peerRow, {
          viewerIsOwner: false,
        });
        const peerPrefs = defaultAnonymousPreferences(cand.queue_preferences);

        if (!areMutuallyCompatible(ownProfile, queuePrefs, peerProfile, peerPrefs)) {
          continue;
        }

        const sharedInterests = ownProfile.interests.filter((tag) =>
          peerProfile.interests.includes(tag)
        );

        // Atomic conditional claim prevents double-pairing races
        const { data: claimed } = await client
          .from('anonymous_sessions')
          .update({
            participant_b_id: uid,
            status: 'ACTIVE',
            started_at: nowIso,
            shared_interests: sharedInterests,
          })
          .eq('id', cand.id)
          .eq('status', 'QUEUED')
          .is('participant_b_id', null)
          .select('*')
          .maybeSingle<SupabaseAnonymousSessionRow>();

        if (claimed) {
          return toQueueTicketDto(claimed);
        }
      }
    }

    const expiresIso = new Date(nowMs + QUEUE_TICKET_TTL_MS).toISOString();
    const { data: queuedRow, error: insertErr } = await client
      .from('anonymous_sessions')
      .insert({
        participant_a_id: uid,
        participant_b_id: null,
        status: 'QUEUED',
        queue_preferences: queuePrefs,
        queued_at: nowIso,
        expires_at: expiresIso,
      })
      .select('*')
      .single<SupabaseAnonymousSessionRow>();

    if (insertErr || !queuedRow) {
      throw mapSupabaseError(
        insertErr ?? new Error('Unable to enter anonymous queue.')
      );
    }

    return toQueueTicketDto(queuedRow);
  }

  async leaveQueue(ticketId: string): Promise<void> {
    const { client, uid } = await this.requireEligibleViewer();
    await client
      .from('anonymous_sessions')
      .update({ status: 'CANCELLED', ended_at: new Date().toISOString() })
      .eq('id', ticketId)
      .eq('participant_a_id', uid)
      .eq('status', 'QUEUED');
  }

  async getActiveQueueTicket(): Promise<AnonymousQueueTicketDTO | null> {
    const { client, uid } = await this.requireEligibleViewer();
    const nowIso = new Date().toISOString();

    const { data, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('participant_a_id', uid)
      .eq('status', 'QUEUED')
      .order('queued_at', { ascending: false })
      .limit(5);

    if (error) {
      throw mapSupabaseError(error);
    }

    const rows = (data ?? []) as SupabaseAnonymousSessionRow[];
    for (const row of rows) {
      if (Date.parse(row.expires_at) <= Date.now()) {
        await client
          .from('anonymous_sessions')
          .update({ status: 'EXPIRED', ended_at: nowIso })
          .eq('id', row.id);
      } else {
        return toQueueTicketDto(row);
      }
    }
    return null;
  }

  subscribeQueueTicket(
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    const channel = client
      .channel(`alap_queue_${ticketId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'anonymous_sessions',
          filter: `id=eq.${ticketId}`,
        },
        (payload) => {
          const updated = payload.new as SupabaseAnonymousSessionRow | undefined;
          if (updated) {
            listener(toQueueTicketDto(updated));
          }
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }

  async getActiveSession(): Promise<AnonymousSessionDTO | null> {
    const { client, uid, blockedIds } = await this.requireEligibleViewer();

    const { data, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('status', 'ACTIVE')
      .or(`participant_a_id.eq.${uid},participant_b_id.eq.${uid}`)
      .order('started_at', { ascending: false })
      .limit(5);

    if (error) {
      throw mapSupabaseError(error);
    }

    const rows = (data ?? []) as SupabaseAnonymousSessionRow[];
    for (const row of rows) {
      const peerUid =
        row.participant_a_id === uid
          ? row.participant_b_id
          : row.participant_a_id;
      if (!peerUid || blockedIds.has(peerUid)) continue;
      return this.toSessionDto(row, uid);
    }
    return null;
  }

  async getSessionById(sessionId: string): Promise<AnonymousSessionDTO | null> {
    const { client, uid } = await this.requireEligibleViewer();
    const { data, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle<SupabaseAnonymousSessionRow>();

    if (error) {
      throw mapSupabaseError(error);
    }
    if (!data) return null;
    return this.toSessionDto(data, uid);
  }

  subscribeSession(
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    let activeUid: string | null = null;
    void client.auth.getSession().then(({ data }) => {
      activeUid = data.session?.user?.id ?? null;
    });

    const channel = client
      .channel(`alap_anon_sess_${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'anonymous_sessions',
          filter: `id=eq.${sessionId}`,
        },
        (payload) => {
          const row = payload.new as SupabaseAnonymousSessionRow | undefined;
          if (!row || !activeUid) return;
          void this.toSessionDto(row, activeUid)
            .then((dto) => listener(dto))
            .catch(() => undefined);
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }

  private async commitMutualReveal(
    row: SupabaseAnonymousSessionRow
  ): Promise<SupabaseAnonymousSessionRow> {
    if (row.status === 'REVEALED' && row.revealed_match_id) {
      return row;
    }
    if (!row.participant_b_id) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Anonymous session does not have a second participant.'
      );
    }

    const client = requireSupabase();
    const nowIso = new Date().toISOString();
    const [sortedA, sortedB] = [
      row.participant_a_id,
      row.participant_b_id,
    ].sort();
    const matchKey = `m_${sortedA}__${sortedB}`;

    const { data: profiles } = await client
      .from('profiles')
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('id', [row.participant_a_id, row.participant_b_id])
      .returns<SupabaseProfileRow[]>();

    const pList = profiles ?? [];
    const profileA = pList.find((p) => p.id === row.participant_a_id);
    const profileB = pList.find((p) => p.id === row.participant_b_id);

    const sharedInterests =
      row.shared_interests && row.shared_interests.length > 0
        ? row.shared_interests
        : (profileA?.interests ?? []).filter((tag) =>
            (profileB?.interests ?? []).includes(tag)
          );
    const sharedCity =
      profileA?.city && profileB?.city && profileA.city === profileB.city
        ? profileA.city
        : null;

    // Fetch existing anonymous messages to carry preview & migrate to match scope
    const { data: anonMsgs } = await client
      .from('messages')
      .select('id, sender_id, body, client_message_id, sent_at')
      .eq('session_id', row.id)
      .eq('scope', 'ANONYMOUS_SESSION')
      .order('sent_at', { ascending: true });

    const msgList = (anonMsgs ?? []) as Array<{
      id: string;
      sender_id: string;
      body: string;
      client_message_id: string | null;
      sent_at: string;
    }>;

    const latest = msgList[msgList.length - 1];
    const lastPreview = latest
      ? latest.body.length > 72
        ? `${latest.body.slice(0, 72)}...`
        : latest.body
      : null;

    const { error: matchErr } = await client.from('matches').upsert(
      {
        match_key: matchKey,
        user_a_id: sortedA,
        user_b_id: sortedB,
        source: 'ANONYMOUS_REVEAL',
        shared_interests: sharedInterests,
        shared_city: sharedCity,
        photo_visible_a: false,
        photo_visible_b: false,
        last_message_preview: lastPreview,
        last_message_at: latest?.sent_at ?? null,
        matched_at: nowIso,
      },
      { onConflict: 'match_key', ignoreDuplicates: true }
    );

    if (matchErr) {
      throw mapSupabaseError(matchErr);
    }

    if (msgList.length > 0) {
      const { data: existingMatchMsgs } = await client
        .from('messages')
        .select('id')
        .eq('match_id', matchKey)
        .eq('scope', 'MATCH')
        .limit(1);

      if (!existingMatchMsgs || existingMatchMsgs.length === 0) {
        await client.from('messages').insert(
          msgList.map((m) => ({
            scope: 'MATCH',
            match_id: matchKey,
            session_id: null,
            sender_id: m.sender_id,
            client_message_id: m.client_message_id,
            body: m.body,
            sent_at: m.sent_at,
          }))
        );
      }
    }

    const { data: updatedSession, error: sessErr } = await client
      .from('anonymous_sessions')
      .update({
        status: 'REVEALED',
        matched: true,
        revealed_match_id: matchKey,
        ended_at: nowIso,
      })
      .eq('id', row.id)
      .select('*')
      .single<SupabaseAnonymousSessionRow>();

    if (sessErr || !updatedSession) {
      throw mapSupabaseError(
        sessErr ?? new Error('Unable to complete mutual reveal.')
      );
    }

    return updatedSession;
  }

  async requestReveal(sessionId: string): Promise<AnonymousSessionDTO> {
    const { client, uid } = await this.requireEligibleViewer();
    const { data: row, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle<SupabaseAnonymousSessionRow>();

    if (error) throw mapSupabaseError(error);
    if (!row) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }

    const isA = row.participant_a_id === uid;
    const isB = row.participant_b_id === uid;
    if (!isA && !isB) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }
    if (row.status !== 'ACTIVE' || row.reveal_declined_by) {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This anonymous session is no longer active.'
      );
    }

    const updateCol = isA ? 'reveal_requested_by_a' : 'reveal_requested_by_b';
    const { data: updated, error: updateErr } = await client
      .from('anonymous_sessions')
      .update({ [updateCol]: true })
      .eq('id', sessionId)
      .select('*')
      .single<SupabaseAnonymousSessionRow>();

    if (updateErr || !updated) {
      throw mapSupabaseError(updateErr ?? new Error('Unable to request reveal.'));
    }

    if (updated.reveal_requested_by_a && updated.reveal_requested_by_b) {
      const committed = await this.commitMutualReveal(updated);
      return this.toSessionDto(committed, uid);
    }

    return this.toSessionDto(updated, uid);
  }

  async respondToReveal(
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO> {
    const { client, uid } = await this.requireEligibleViewer();
    const { data: row, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle<SupabaseAnonymousSessionRow>();

    if (error) throw mapSupabaseError(error);
    if (!row) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }

    const isA = row.participant_a_id === uid;
    const isB = row.participant_b_id === uid;
    if (!isA && !isB) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }
    if (row.status !== 'ACTIVE' || row.reveal_declined_by) {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This anonymous session has already ended.'
      );
    }

    if (!accept) {
      const { data: resetRow, error: resetErr } = await client
        .from('anonymous_sessions')
        .update({
          reveal_requested_by_a: false,
          reveal_requested_by_b: false,
        })
        .eq('id', sessionId)
        .select('*')
        .single<SupabaseAnonymousSessionRow>();

      if (resetErr || !resetRow) {
        throw mapSupabaseError(resetErr ?? new Error('Unable to update session.'));
      }
      return this.toSessionDto(resetRow, uid);
    }

    const updateCol = isA ? 'reveal_requested_by_a' : 'reveal_requested_by_b';
    const { data: updated, error: updateErr } = await client
      .from('anonymous_sessions')
      .update({ [updateCol]: true })
      .eq('id', sessionId)
      .select('*')
      .single<SupabaseAnonymousSessionRow>();

    if (updateErr || !updated) {
      throw mapSupabaseError(updateErr ?? new Error('Unable to accept reveal.'));
    }

    if (updated.reveal_requested_by_a && updated.reveal_requested_by_b) {
      const committed = await this.commitMutualReveal(updated);
      return this.toSessionDto(committed, uid);
    }

    return this.toSessionDto(updated, uid);
  }

  async endSession(sessionId: string): Promise<AnonymousSessionDTO> {
    const { client, uid } = await this.requireEligibleViewer();
    const { data: row, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle<SupabaseAnonymousSessionRow>();

    if (error) throw mapSupabaseError(error);
    if (!row) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }

    const isParticipant =
      row.participant_a_id === uid || row.participant_b_id === uid;
    if (!isParticipant) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const isReported = Boolean(row.locked_for_review) || Boolean(row.reported_at);
    const nowIso = new Date().toISOString();

    if (row.status === 'ACTIVE') {
      const nextStatus = isReported ? 'REPORTED' : 'ENDED';
      const { data: updated, error: updateErr } = await client
        .from('anonymous_sessions')
        .update({
          status: nextStatus,
          ended_at: row.ended_at ?? nowIso,
          matched: false,
        })
        .eq('id', sessionId)
        .select('*')
        .single<SupabaseAnonymousSessionRow>();

      if (updateErr || !updated) {
        throw mapSupabaseError(updateErr ?? new Error('Unable to end session.'));
      }

      if (!isReported) {
        await client
          .from('messages')
          .delete()
          .eq('session_id', sessionId)
          .eq('scope', 'ANONYMOUS_SESSION');
      }

      return this.toSessionDto(updated, uid);
    }

    if (row.status === 'ENDED' && !row.matched && !row.locked_for_review) {
      await client
        .from('messages')
        .delete()
        .eq('session_id', sessionId)
        .eq('scope', 'ANONYMOUS_SESSION');
    }

    return this.toSessionDto(row, uid);
  }
}
