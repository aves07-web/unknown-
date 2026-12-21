import {
  BangladeshCity,
  DomainError,
  DomainErrorCode,
  MatchDTO,
  MatchSource,
  PagedResult,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { MatchRepository, UnsubscribeFn } from '../contracts';
import {
  PUBLIC_PROFILE_COLUMNS,
  SupabaseProfileRow,
  isUuidString,
  mapRowToPublicProfile,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

const MAX_MATCH_PAGE = 20;

export interface SupabaseMatchRow {
  id: string;
  match_key: string;
  user_a_id: string;
  user_b_id: string;
  source: MatchSource;
  shared_interests: string[] | null;
  shared_city: BangladeshCity | null;
  photo_visible_a: boolean;
  photo_visible_b: boolean;
  last_message_preview: string | null;
  last_message_at: string | null;
  matched_at: string;
}

export class SupabaseMatchAdapter implements MatchRepository {
  private listeners = new Set<(matches: MatchDTO[]) => void>();

  private async fetchAllViewerMatches(): Promise<MatchDTO[]> {
    const client = requireSupabase();
    const { user, row: ownRow } = await requireAuthenticatedOwnRow(client);
    const blockedIds = new Set(ownRow.blocked_profile_ids ?? []);

    const { data: matchRows, error } = await client
      .from('matches')
      .select('*')
      .or(`user_a_id.eq.${user.id},user_b_id.eq.${user.id}`);

    if (error) {
      throw mapSupabaseError(error);
    }

    const rows = (matchRows ?? []) as SupabaseMatchRow[];
    if (rows.length === 0) return [];

    const peerIds = Array.from(
      new Set(
        rows.map((m) => (m.user_a_id === user.id ? m.user_b_id : m.user_a_id))
      )
    );

    const { data: peerProfiles, error: peerErr } = await client
      .from('profiles')
      .select(`${PUBLIC_PROFILE_COLUMNS}, blocked_profile_ids`)
      .in('id', peerIds)
      .returns<SupabaseProfileRow[]>();

    if (peerErr) {
      throw mapSupabaseError(peerErr);
    }

    const profileMap = new Map<string, SupabaseProfileRow>();
    for (const p of peerProfiles ?? []) {
      profileMap.set(p.id, p);
    }

    const ownPublicId = ownRow.public_profile_id ?? ownRow.id;
    const projected: MatchDTO[] = [];

    for (const m of rows) {
      const viewerIsA = m.user_a_id === user.id;
      const peerUserId = viewerIsA ? m.user_b_id : m.user_a_id;
      const peerRow = profileMap.get(peerUserId);
      if (!peerRow) continue;

      const peerPublicId = peerRow.public_profile_id ?? peerRow.id;
      if (
        peerRow.moderation_suspended ||
        blockedIds.has(peerUserId) ||
        blockedIds.has(peerPublicId)
      ) {
        continue;
      }

      const peerBlocked = new Set(peerRow.blocked_profile_ids ?? []);
      if (peerBlocked.has(user.id) || peerBlocked.has(ownPublicId)) {
        continue;
      }

      const myPhotoVisible = viewerIsA ? m.photo_visible_a : m.photo_visible_b;
      const peerPhotoVisible = viewerIsA ? m.photo_visible_b : m.photo_visible_a;
      const modHidden = Boolean(peerRow.moderation_photos_hidden);

      const peerDto = mapRowToPublicProfile(peerRow, {
        viewerIsOwner: false,
        stripPhotos: !peerPhotoVisible || modHidden,
      });

      projected.push({
        matchId: m.match_key,
        peerProfile: peerDto,
        source: m.source,
        matchedAtIso: m.matched_at,
        lastMessagePreview: m.last_message_preview ?? undefined,
        lastMessageAtIso: m.last_message_at ?? undefined,
        unreadCount: 0,
        sharedInterests: m.shared_interests ?? [],
        sharedCity: m.shared_city ?? null,
        myPhotoVisible,
        peerPhotoVisible: peerPhotoVisible && !modHidden,
      });
    }

    projected.sort(
      (a, b) =>
        new Date(b.lastMessageAtIso ?? b.matchedAtIso).getTime() -
        new Date(a.lastMessageAtIso ?? a.matchedAtIso).getTime()
    );

    return projected;
  }

  private emitRefresh(): void {
    void this.fetchAllViewerMatches()
      .then((list) => {
        for (const listener of this.listeners) {
          listener(list);
        }
      })
      .catch(() => undefined);
  }

  async listMatches(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>> {
    const bounded = Math.min(Math.max(1, limit), MAX_MATCH_PAGE);
    const all = await this.fetchAllViewerMatches();
    const offset = cursor ? Math.max(0, Number(cursor) || 0) : 0;
    const items = all.slice(offset, offset + bounded);
    const hasMore = offset + bounded < all.length;

    return {
      items,
      nextCursor: hasMore ? String(offset + bounded) : null,
      hasMore,
    };
  }

  async getMatchById(matchId: string): Promise<MatchDTO> {
    const all = await this.fetchAllViewerMatches();
    const match = all.find((m) => m.matchId === matchId);
    if (!match) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    return match;
  }

  async setMatchPhotoVisibility(
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const query = isUuidString(matchId)
      ? client
          .from('matches')
          .select('*')
          .or(`match_key.eq.${matchId},id.eq.${matchId}`)
      : client.from('matches').select('*').eq('match_key', matchId);

    const { data: matchRow, error } = await query.maybeSingle<SupabaseMatchRow>();
    if (error) {
      throw mapSupabaseError(error);
    }
    if (
      !matchRow ||
      (matchRow.user_a_id !== user.id && matchRow.user_b_id !== user.id)
    ) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }

    const viewerIsA = matchRow.user_a_id === user.id;
    const updateCol = viewerIsA ? 'photo_visible_a' : 'photo_visible_b';

    const { error: updateErr } = await client
      .from('matches')
      .update({ [updateCol]: visible })
      .eq('id', matchRow.id);

    if (updateErr) {
      throw mapSupabaseError(updateErr);
    }

    this.emitRefresh();
    return this.getMatchById(matchRow.match_key);
  }

  async unmatch(matchId: string): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const query = isUuidString(matchId)
      ? client
          .from('matches')
          .select('id, user_a_id, user_b_id')
          .or(`match_key.eq.${matchId},id.eq.${matchId}`)
      : client
          .from('matches')
          .select('id, user_a_id, user_b_id')
          .eq('match_key', matchId);

    const { data: matchRow, error } = await query.maybeSingle<{
      id: string;
      user_a_id: string;
      user_b_id: string;
    }>();

    if (error) {
      throw mapSupabaseError(error);
    }
    if (
      !matchRow ||
      (matchRow.user_a_id !== user.id && matchRow.user_b_id !== user.id)
    ) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }

    const { error: deleteErr } = await client
      .from('matches')
      .delete()
      .eq('id', matchRow.id);

    if (deleteErr) {
      throw mapSupabaseError(deleteErr);
    }

    this.emitRefresh();
  }

  subscribeMatchUpdates(
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn {
    this.listeners.add(listener);
    const client = requireSupabase();
    const channel = client
      .channel(`alap_matches_${Date.now().toString(36)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'matches' },
        () => {
          this.emitRefresh();
        }
      )
      .subscribe();

    return () => {
      this.listeners.delete(listener);
      void client.removeChannel(channel);
    };
  }
}
