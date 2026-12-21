import {
  buildDefaultIceServers,
  getVoiceQuotaPolicy,
} from '../../config/voiceQuotas';
import {
  DomainError,
  DomainErrorCode,
  IceServerDTO,
  VoiceCallEndedReason,
  VoiceCallScope,
  VoiceCallSessionDTO,
  VoiceCallStatus,
  VoiceQuotaDTO,
  VoiceSignalPayload,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { resolveAuthoritativeTier } from '../billingVerifiers';
import { UnsubscribeFn, VoiceRepository } from '../contracts';
import type { SupabaseMatchRow } from './SupabaseMatchAdapter';
import type { SupabaseAnonymousSessionRow } from './SupabaseSessionAdapter';
import {
  findProfileByAnyId,
  isUuidString,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

interface SupabaseVoiceCallRow {
  id: string;
  scope: VoiceCallScope;
  target_id: string;
  caller_id: string;
  callee_id: string;
  peer_label_caller: string;
  peer_label_callee: string;
  status: VoiceCallStatus;
  ended_reason: VoiceCallEndedReason | null;
  ice_servers: IceServerDTO[] | null;
  max_duration_seconds: number;
  started_at: string;
  connected_at: string | null;
  ended_at: string | null;
  signals: VoiceSignalPayload[] | null;
}

function getTodayUtcStartIso(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();
}

function getNextMidnightUtcIso(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  ).toISOString();
}

function toSessionDto(
  row: SupabaseVoiceCallRow,
  viewerUid: string
): VoiceCallSessionDTO {
  const isCaller = row.caller_id === viewerUid;
  return {
    callId: row.id,
    scope: row.scope,
    targetId: row.target_id,
    direction: isCaller ? 'OUTBOUND' : 'INBOUND',
    peerLabel: isCaller ? row.peer_label_caller : row.peer_label_callee,
    status: row.status,
    endedReason: row.ended_reason ?? undefined,
    iceServers:
      Array.isArray(row.ice_servers) && row.ice_servers.length > 0
        ? row.ice_servers
        : buildDefaultIceServers(
            new Date(Date.now() + 10 * 60 * 1000).toISOString()
          ),
    maxDurationSeconds: row.max_duration_seconds,
    startedAtIso: row.started_at,
    connectedAtIso: row.connected_at ?? undefined,
    endedAtIso: row.ended_at ?? undefined,
  };
}

export class SupabaseVoiceAdapter implements VoiceRepository {
  private async resolveTier(uid: string): Promise<'FREE' | 'PREMIUM'> {
    const client = requireSupabase();
    try {
      const { data } = await client
        .from('billing_entitlements')
        .select('status, valid_until, grace_until')
        .eq('user_id', uid)
        .maybeSingle<{
          status: 'ACTIVE' | 'GRACE_PERIOD' | 'CANCELED' | 'EXPIRED' | 'REFUNDED';
          valid_until: string | null;
          grace_until: string | null;
        }>();
      if (!data) return 'FREE';
      return resolveAuthoritativeTier(
        data.status,
        data.valid_until,
        data.grace_until
      );
    } catch {
      return 'FREE';
    }
  }

  private async computeUsageToday(uid: string): Promise<{
    outboundCalls: number;
    usedMinutes: number;
  }> {
    const client = requireSupabase();
    const todayIso = getTodayUtcStartIso();
    const { data } = await client
      .from('voice_calls')
      .select('started_at, connected_at, ended_at, max_duration_seconds')
      .eq('caller_id', uid)
      .gte('started_at', todayIso);

    const rows = (data ?? []) as Array<{
      started_at: string;
      connected_at: string | null;
      ended_at: string | null;
      max_duration_seconds: number;
    }>;

    let usedMinutes = 0;
    for (const r of rows) {
      if (r.connected_at) {
        const endMs = r.ended_at ? Date.parse(r.ended_at) : Date.now();
        const durSec = Math.max(0, Math.round((endMs - Date.parse(r.connected_at)) / 1000));
        usedMinutes += Math.max(
          1,
          Math.ceil(Math.min(durSec, r.max_duration_seconds) / 60)
        );
      }
    }

    return { outboundCalls: rows.length, usedMinutes };
  }

  async getVoiceQuota(): Promise<VoiceQuotaDTO> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (!row.is_18_plus_verified) {
      throw new DomainError(
        DomainErrorCode.AGE_VERIFICATION_REQUIRED,
        'Complete 18+ verification before using voice calls.'
      );
    }
    const tier = await this.resolveTier(user.id);
    const policy = getVoiceQuotaPolicy(tier);
    const usage = await this.computeUsageToday(user.id);

    return {
      tier,
      dailyLimitMinutes: policy.dailyLimitMinutes,
      usedTodayMinutes: usage.usedMinutes,
      remainingTodayMinutes: Math.max(
        0,
        policy.dailyLimitMinutes - usage.usedMinutes
      ),
      dailyLimitCalls: policy.dailyLimitCalls,
      usedTodayCalls: usage.outboundCalls,
      maxCallDurationSeconds: policy.maxCallDurationSeconds,
      resetsAtIso: getNextMidnightUtcIso(),
    };
  }

  async startVoiceCall(
    scope: VoiceCallScope,
    targetId: string
  ): Promise<VoiceCallSessionDTO> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (!row.is_18_plus_verified || row.account_status !== 'ACTIVE' || row.moderation_suspended) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'Your account is currently not permitted to use voice calls.'
      );
    }

    let peerUid = '';
    let peerLabelCaller = 'Member';
    let peerLabelCallee = row.display_name?.trim() || 'Matched Member';

    if (scope === 'MATCH') {
      const query = isUuidString(targetId)
        ? client
            .from('matches')
            .select('*')
            .or(`match_key.eq.${targetId},id.eq.${targetId}`)
        : client.from('matches').select('*').eq('match_key', targetId);
      const { data: matchRow } = await query.maybeSingle<SupabaseMatchRow>();
      if (
        !matchRow ||
        (matchRow.user_a_id !== user.id && matchRow.user_b_id !== user.id)
      ) {
        throw new DomainError(
          DomainErrorCode.NOT_FOUND,
          'Active match required to place a call.'
        );
      }
      peerUid =
        matchRow.user_a_id === user.id
          ? matchRow.user_b_id
          : matchRow.user_a_id;
      const peerRow = await findProfileByAnyId(client, peerUid);
      peerLabelCaller = peerRow?.display_name?.trim() || 'Matched Member';
    } else {
      const { data: sess } = await client
        .from('anonymous_sessions')
        .select('*')
        .eq('id', targetId)
        .maybeSingle<SupabaseAnonymousSessionRow>();
      if (
        !sess ||
        (sess.participant_a_id !== user.id && sess.participant_b_id !== user.id)
      ) {
        throw new DomainError(
          DomainErrorCode.NOT_FOUND,
          'Active anonymous session not found.'
        );
      }
      if (sess.status !== 'ACTIVE') {
        throw new DomainError(
          DomainErrorCode.SESSION_ALREADY_ENDED,
          'Voice calls are only available while the anonymous session is active.'
        );
      }
      const isA = sess.participant_a_id === user.id;
      peerUid = (isA ? sess.participant_b_id : sess.participant_a_id) ?? '';
      peerLabelCaller = isA ? 'Participant B' : 'Participant A';
      peerLabelCallee = isA ? 'Participant A' : 'Participant B';
    }

    const blockedIds = new Set(row.blocked_profile_ids ?? []);
    if (!peerUid || blockedIds.has(peerUid)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Cannot start a call because this member is blocked or unavailable.'
      );
    }

    const tier = await this.resolveTier(user.id);
    const policy = getVoiceQuotaPolicy(tier);
    const usage = await this.computeUsageToday(user.id);
    if (usage.outboundCalls >= policy.dailyLimitCalls) {
      throw new DomainError(
        DomainErrorCode.QUOTA_EXCEEDED,
        'Daily outbound voice call allowance reached.'
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const iceServers = buildDefaultIceServers(
      new Date(nowMs + 10 * 60 * 1000).toISOString()
    );
    const callId = `vcall_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const { data: inserted, error } = await client
      .from('voice_calls')
      .insert({
        id: callId,
        scope,
        target_id: targetId,
        caller_id: user.id,
        callee_id: peerUid,
        peer_label_caller: peerLabelCaller,
        peer_label_callee: peerLabelCallee,
        status: 'RINGING',
        ice_servers: iceServers,
        max_duration_seconds: policy.maxCallDurationSeconds,
        started_at: nowIso,
        signals: [],
      })
      .select('*')
      .single<SupabaseVoiceCallRow>();

    if (error || !inserted) {
      throw mapSupabaseError(error ?? new Error('Unable to start voice call.'));
    }

    return toSessionDto(inserted, user.id);
  }

  async acceptVoiceCall(callId: string): Promise<VoiceCallSessionDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: call, error } = await client
      .from('voice_calls')
      .select('*')
      .eq('id', callId)
      .maybeSingle<SupabaseVoiceCallRow>();

    if (error) throw mapSupabaseError(error);
    if (!call) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Call session not found.');
    }
    if (call.callee_id !== user.id && call.caller_id !== user.id) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }
    if (call.status === 'ENDED' || call.status === 'REJECTED') {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This call has already ended.'
      );
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await client
      .from('voice_calls')
      .update({
        status: 'CONNECTED',
        connected_at: call.connected_at ?? nowIso,
      })
      .eq('id', callId)
      .select('*')
      .single<SupabaseVoiceCallRow>();

    if (updateErr || !updated) {
      throw mapSupabaseError(updateErr ?? new Error('Unable to accept call.'));
    }
    return toSessionDto(updated, user.id);
  }

  async rejectVoiceCall(callId: string): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: call } = await client
      .from('voice_calls')
      .select('id, caller_id, callee_id, status')
      .eq('id', callId)
      .maybeSingle<{
        id: string;
        caller_id: string;
        callee_id: string;
        status: VoiceCallStatus;
      }>();

    if (!call) return;
    if (call.caller_id !== user.id && call.callee_id !== user.id) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    if (call.status !== 'ENDED' && call.status !== 'REJECTED') {
      await client
        .from('voice_calls')
        .update({
          status: 'REJECTED',
          ended_reason: 'REJECTED',
          ended_at: new Date().toISOString(),
        })
        .eq('id', callId);
    }
  }

  async endVoiceCall(callId: string): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: call } = await client
      .from('voice_calls')
      .select('*')
      .eq('id', callId)
      .maybeSingle<SupabaseVoiceCallRow>();

    if (!call) return;
    if (call.caller_id !== user.id && call.callee_id !== user.id) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    if (call.status !== 'ENDED' && call.status !== 'REJECTED') {
      const nowMs = Date.now();
      const startMs = call.connected_at ? Date.parse(call.connected_at) : nowMs;
      const durSec = Math.max(0, Math.round((nowMs - startMs) / 1000));
      const timedOut = durSec >= call.max_duration_seconds;

      await client
        .from('voice_calls')
        .update({
          status: 'ENDED',
          ended_reason: timedOut ? 'TIMEOUT' : 'HANGUP',
          ended_at: new Date(nowMs).toISOString(),
        })
        .eq('id', callId);
    }
  }

  async sendSignal(callId: string, signal: VoiceSignalPayload): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data: call, error } = await client
      .from('voice_calls')
      .select('*')
      .eq('id', callId)
      .maybeSingle<SupabaseVoiceCallRow>();

    if (error) throw mapSupabaseError(error);
    if (!call) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Call session not found.');
    }
    const isCaller = call.caller_id === user.id;
    const isCallee = call.callee_id === user.id;
    if (!isCaller && !isCallee) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const nowIso = new Date().toISOString();
    const enriched: VoiceSignalPayload = {
      ...signal,
      signalId:
        signal.signalId ??
        `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole: isCaller ? 'CALLER' : 'CALLEE',
      sentAtIso: nowIso,
    };

    const nextSignals = [...(call.signals ?? []), enriched];
    const updatePayload: Record<string, unknown> = { signals: nextSignals };
    if (signal.type === 'HANGUP') {
      updatePayload.status = 'ENDED';
      updatePayload.ended_reason = 'HANGUP';
      updatePayload.ended_at = nowIso;
    }

    const { error: updateErr } = await client
      .from('voice_calls')
      .update(updatePayload)
      .eq('id', callId);

    if (updateErr) {
      throw mapSupabaseError(updateErr);
    }
  }

  subscribeCallEvents(
    callId: string,
    listener: (
      session: VoiceCallSessionDTO,
      incomingSignals: VoiceSignalPayload[]
    ) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    let activeUid: string | null = null;
    void client.auth.getSession().then(({ data }) => {
      activeUid = data.session?.user?.id ?? null;
      if (!activeUid) return;
      void client
        .from('voice_calls')
        .select('*')
        .eq('id', callId)
        .maybeSingle<SupabaseVoiceCallRow>()
        .then(({ data: row }) => {
          if (row && activeUid) {
            const peerRole = row.caller_id === activeUid ? 'CALLEE' : 'CALLER';
            listener(
              toSessionDto(row, activeUid),
              (row.signals ?? []).filter((s) => s.senderRole === peerRole)
            );
          }
        });
    });

    const channel = client
      .channel(`alap_vcall_${callId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'voice_calls',
          filter: `id=eq.${callId}`,
        },
        (payload) => {
          const row = payload.new as SupabaseVoiceCallRow | undefined;
          if (!row || !activeUid) return;
          const peerRole = row.caller_id === activeUid ? 'CALLEE' : 'CALLER';
          listener(
            toSessionDto(row, activeUid),
            (row.signals ?? []).filter((s) => s.senderRole === peerRole)
          );
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }

  subscribeIncomingCalls(
    listener: (incomingCall: VoiceCallSessionDTO | null) => void
  ): UnsubscribeFn {
    const client = requireSupabase();
    let activeUid: string | null = null;

    const emitIncoming = async () => {
      if (!activeUid) {
        listener(null);
        return;
      }
      const { data } = await client
        .from('voice_calls')
        .select('*')
        .eq('callee_id', activeUid)
        .eq('status', 'RINGING')
        .order('started_at', { ascending: false })
        .limit(1);
      const first = ((data ?? []) as SupabaseVoiceCallRow[])[0];
      listener(first && activeUid ? toSessionDto(first, activeUid) : null);
    };

    void client.auth.getSession().then(({ data }) => {
      activeUid = data.session?.user?.id ?? null;
      void emitIncoming();
    });

    const channel = client
      .channel(`alap_incoming_vcalls_${Date.now().toString(36)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'voice_calls' },
        () => {
          void emitIncoming();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }
}
