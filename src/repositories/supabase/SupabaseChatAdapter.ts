import {
  AnonymousMessageDTO,
  AnonymousTextMessageOptions,
  DomainError,
  DomainErrorCode,
  MatchMessageDTO,
  PagedResult,
  UserRole,
  isModerationAdminRole,
  validateAnonymousTextOnlyMessage,
  validateChatMessageBody,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { ChatRepository, UnsubscribeFn } from '../contracts';
import type { SupabaseMatchRow } from './SupabaseMatchAdapter';
import type { SupabaseAnonymousSessionRow } from './SupabaseSessionAdapter';
import {
  isUuidString,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

const MAX_MESSAGE_PAGE = 25;
const MAX_ANON_MESSAGES = 50;

interface SupabaseMessageRow {
  id: string;
  scope: 'MATCH' | 'ANONYMOUS_SESSION';
  match_id: string | null;
  session_id: string | null;
  sender_id: string;
  sender_alias: string | null;
  client_message_id: string | null;
  body: string;
  sent_at: string;
  read_at: string | null;
}

export class SupabaseChatAdapter implements ChatRepository {
  private async requireViewerContext() {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (!row.is_18_plus_verified) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ verification before messaging.'
      );
    }
    return {
      client,
      uid: user.id,
      publicProfileId: row.public_profile_id ?? row.id,
      role: (row.role ?? 'USER') as UserRole,
      blockedIds: new Set(row.blocked_profile_ids ?? []),
    };
  }

  private async assertActiveUnblockedMatch(
    matchId: string,
    viewerUid: string,
    blockedIds: Set<string>
  ): Promise<SupabaseMatchRow> {
    const client = requireSupabase();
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
      (matchRow.user_a_id !== viewerUid && matchRow.user_b_id !== viewerUid)
    ) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'This conversation is no longer active.'
      );
    }

    const peerUid =
      matchRow.user_a_id === viewerUid
        ? matchRow.user_b_id
        : matchRow.user_a_id;
    if (blockedIds.has(peerUid)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Messaging is unavailable because this account is blocked.'
      );
    }

    return matchRow;
  }

  private async assertAnonymousSessionAccess(
    sessionId: string,
    viewerUid: string,
    viewerRole: UserRole,
    blockedIds: Set<string>,
    requireWritable: boolean
  ): Promise<{
    session: SupabaseAnonymousSessionRow;
    selfAlias: string;
  }> {
    const client = requireSupabase();
    const { data: session, error } = await client
      .from('anonymous_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle<SupabaseAnonymousSessionRow>();

    if (error) {
      throw mapSupabaseError(error);
    }
    if (!session) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'Anonymous session not found.'
      );
    }

    const isA = session.participant_a_id === viewerUid;
    const isB = session.participant_b_id === viewerUid;
    if (!isA && !isB) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'You are not a participant in this session.'
      );
    }

    const peerUid = isA ? session.participant_b_id : session.participant_a_id;
    if (peerUid && blockedIds.has(peerUid)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'This anonymous session is unavailable because the member is blocked.'
      );
    }

    if (
      !isModerationAdminRole(viewerRole) &&
      (session.locked_for_review ||
        session.status === 'REPORTED' ||
        session.status === 'ENDED')
    ) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'Messages from this anonymous session are no longer accessible.'
      );
    }

    if (requireWritable) {
      if (session.status !== 'ACTIVE' || session.locked_for_review) {
        throw new DomainError(
          DomainErrorCode.SESSION_ALREADY_ENDED,
          'This anonymous session is no longer active.'
        );
      }
    }

    return {
      session,
      selfAlias: isA ? 'Participant A' : 'Participant B',
    };
  }

  private toMatchMessageDto(
    row: SupabaseMessageRow,
    viewerUid: string,
    viewerPublicId: string
  ): MatchMessageDTO {
    const isSelf = row.sender_id === viewerUid;
    return {
      messageId: row.id,
      clientMessageId: row.client_message_id ?? undefined,
      matchId: row.match_id ?? '',
      senderProfileId: isSelf ? viewerPublicId : row.sender_id,
      body: row.body,
      sentAtIso: row.sent_at,
      isSelf,
      deliveryStatus: 'SENT',
      readAtIso: row.read_at ?? undefined,
    };
  }

  private toAnonymousMessageDto(
    row: SupabaseMessageRow,
    viewerUid: string
  ): AnonymousMessageDTO {
    const isSelf = row.sender_id === viewerUid;
    return {
      messageId: row.id,
      clientMessageId: row.client_message_id ?? undefined,
      sessionId: row.session_id ?? '',
      senderAlias: row.sender_alias ?? 'Participant',
      body: row.body,
      sentAtIso: row.sent_at,
      isSelf,
      deliveryStatus: 'SENT',
    };
  }

  async listMatchMessages(
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>> {
    const { client, uid, publicProfileId, blockedIds } =
      await this.requireViewerContext();
    const match = await this.assertActiveUnblockedMatch(
      matchId,
      uid,
      blockedIds
    );
    const bounded = Math.min(Math.max(1, limit), MAX_MESSAGE_PAGE);

    let query = client
      .from('messages')
      .select('*')
      .eq('scope', 'MATCH')
      .eq('match_id', match.match_key)
      .order('sent_at', { ascending: false })
      .limit(bounded + 1);

    if (cursor) {
      query = query.lt('sent_at', cursor);
    }

    const { data, error } = await query;
    if (error) {
      throw mapSupabaseError(error);
    }

    const rows = (data ?? []) as SupabaseMessageRow[];
    const hasMore = rows.length > bounded;
    const sliced = hasMore ? rows.slice(0, bounded) : rows;
    const chronological = sliced.slice().reverse();

    return {
      items: chronological.map((r) =>
        this.toMatchMessageDto(r, uid, publicProfileId)
      ),
      nextCursor: hasMore ? chronological[0]?.sent_at ?? null : null,
      hasMore,
    };
  }

  async sendMatchMessage(
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO> {
    const { client, uid, publicProfileId, blockedIds } =
      await this.requireViewerContext();
    const match = await this.assertActiveUnblockedMatch(
      matchId,
      uid,
      blockedIds
    );
    const cleanBody = validateChatMessageBody(body);

    if (clientMessageId) {
      const { data: existing } = await client
        .from('messages')
        .select('*')
        .eq('scope', 'MATCH')
        .eq('match_id', match.match_key)
        .eq('sender_id', uid)
        .eq('client_message_id', clientMessageId)
        .maybeSingle<SupabaseMessageRow>();
      if (existing) {
        return this.toMatchMessageDto(existing, uid, publicProfileId);
      }
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error } = await client
      .from('messages')
      .insert({
        scope: 'MATCH',
        match_id: match.match_key,
        session_id: null,
        sender_id: uid,
        client_message_id: clientMessageId ?? null,
        body: cleanBody,
        sent_at: nowIso,
      })
      .select('*')
      .single<SupabaseMessageRow>();

    if (error || !inserted) {
      throw mapSupabaseError(error ?? new Error('Unable to send message.'));
    }

    const preview =
      cleanBody.length > 72 ? `${cleanBody.slice(0, 72)}...` : cleanBody;
    await client
      .from('matches')
      .update({
        last_message_preview: preview,
        last_message_at: nowIso,
      })
      .eq('id', match.id);

    return this.toMatchMessageDto(inserted, uid, publicProfileId);
  }

  async markMatchRead(matchId: string, upToMessageId: string): Promise<void> {
    const { client, uid, blockedIds } = await this.requireViewerContext();
    const match = await this.assertActiveUnblockedMatch(
      matchId,
      uid,
      blockedIds
    );

    const { data: targetMsg } = await client
      .from('messages')
      .select('sent_at')
      .eq('id', upToMessageId)
      .maybeSingle<{ sent_at: string }>();

    const cutoffIso = targetMsg?.sent_at ?? new Date().toISOString();
    await client
      .from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('scope', 'MATCH')
      .eq('match_id', match.match_key)
      .neq('sender_id', uid)
      .is('read_at', null)
      .lte('sent_at', cutoffIso);
  }

  subscribeMatchMessages(
    matchId: string,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    let active = true;

    const reload = async () => {
      try {
        const page = await this.listMatchMessages(matchId, null, MAX_MESSAGE_PAGE);
        if (active) listener(page.items);
      } catch {
        // Ignore transient fetch errors during subscription refresh
      }
    };

    const channel = client
      .channel(`alap_match_msgs_${matchId}_${Date.now().toString(36)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `match_id=eq.${matchId}`,
        },
        () => {
          void reload();
        }
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }

  async listAnonymousMessages(
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]> {
    const { client, uid, role, blockedIds } = await this.requireViewerContext();
    await this.assertAnonymousSessionAccess(
      sessionId,
      uid,
      role,
      blockedIds,
      false
    );

    const bounded = Math.min(Math.max(1, limit), MAX_ANON_MESSAGES);
    const { data, error } = await client
      .from('messages')
      .select('*')
      .eq('scope', 'ANONYMOUS_SESSION')
      .eq('session_id', sessionId)
      .order('sent_at', { ascending: true })
      .limit(bounded);

    if (error) {
      throw mapSupabaseError(error);
    }

    return ((data ?? []) as SupabaseMessageRow[]).map((r) =>
      this.toAnonymousMessageDto(r, uid)
    );
  }

  async sendAnonymousMessage(
    sessionId: string,
    body: string,
    clientMessageId?: string,
    textOnlyOptions?: AnonymousTextMessageOptions
  ): Promise<AnonymousMessageDTO> {
    const { client, uid, role, blockedIds } = await this.requireViewerContext();
    const { selfAlias } = await this.assertAnonymousSessionAccess(
      sessionId,
      uid,
      role,
      blockedIds,
      true
    );

    // Strictly enforce text-only anonymous chat rules
    const cleanBody = validateAnonymousTextOnlyMessage(body, textOnlyOptions);

    if (clientMessageId) {
      const { data: existing } = await client
        .from('messages')
        .select('*')
        .eq('scope', 'ANONYMOUS_SESSION')
        .eq('session_id', sessionId)
        .eq('sender_id', uid)
        .eq('client_message_id', clientMessageId)
        .maybeSingle<SupabaseMessageRow>();
      if (existing) {
        return this.toAnonymousMessageDto(existing, uid);
      }
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error } = await client
      .from('messages')
      .insert({
        scope: 'ANONYMOUS_SESSION',
        match_id: null,
        session_id: sessionId,
        sender_id: uid,
        sender_alias: selfAlias,
        client_message_id: clientMessageId ?? null,
        body: cleanBody,
        sent_at: nowIso,
      })
      .select('*')
      .single<SupabaseMessageRow>();

    if (error || !inserted) {
      throw mapSupabaseError(error ?? new Error('Unable to send message.'));
    }

    return this.toAnonymousMessageDto(inserted, uid);
  }

  subscribeAnonymousMessages(
    sessionId: string,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    let active = true;

    const reload = async () => {
      try {
        const msgs = await this.listAnonymousMessages(
          sessionId,
          MAX_ANON_MESSAGES
        );
        if (active) listener(msgs);
      } catch {
        // Ignore if session ended or locked
      }
    };

    const channel = client
      .channel(`alap_anon_msgs_${sessionId}_${Date.now().toString(36)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `session_id=eq.${sessionId}`,
        },
        () => {
          void reload();
        }
      )
      .subscribe();

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }
}
