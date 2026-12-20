import {
  buildDefaultIceServers,
  getVoiceQuotaPolicy,
} from '../../config/voiceQuotas';
import {
  BillingEntitlementDTO,
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  IceServerDTO,
  MatchDTO,
  PrivateIdentityDTO,
  VoiceCallEndedReason,
  VoiceCallScope,
  VoiceCallSessionDTO,
  VoiceCallStatus,
  VoiceQuotaDTO,
  VoiceSignalPayload,
} from '../../domain';
import { UnsubscribeFn, VoiceRepository } from '../contracts';
import { resolveAuthoritativeTier } from '../billingVerifiers';
import { BD_DEV_FIXTURES } from './devFixtures';
import { readModerationStateMap } from './MockSafetyAdapter';

const VOICE_CALLS_KEY = 'unknown_mock_voice_calls_v1';
const VOICE_USAGE_KEY = 'unknown_mock_voice_usage_v1';
const ENTITLEMENTS_KEY = 'unknown_mock_entitlements_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const MATCHES_KEY = 'unknown_mock_matches_v1';
const ANON_SESSIONS_KEY = 'unknown_mock_anon_sessions_v1';
const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';

interface StoredUsageRecord {
  dayKey: string;
  outboundCalls: number;
  usedMinutes: number;
}

interface StoredAnonymousSummary {
  sessionId: string;
  participantAProfileId: string;
  participantBProfileId: string;
  status: string;
}

export interface StoredVoiceCall {
  callId: string;
  scope: VoiceCallScope;
  targetId: string;
  callerProfileId: string;
  calleeProfileId: string;
  peerLabelForCaller: string;
  peerLabelForCallee: string;
  status: VoiceCallStatus;
  endedReason?: VoiceCallEndedReason;
  iceServers: IceServerDTO[];
  maxDurationSeconds: number;
  startedAtIso: string;
  connectedAtIso?: string;
  endedAtIso?: string;
  signals: VoiceSignalPayload[];
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getNextMidnightUtcIso(): string {
  const now = new Date();
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)
  );
  return next.toISOString();
}

function getViewerContext(): {
  uid: string;
  profileId: string;
  identity: PrivateIdentityDTO;
} {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to place or receive calls.'
    );
  }
  const session = JSON.parse(rawSession) as { uid: string };
  const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
  const records = rawPrivate
    ? (JSON.parse(rawPrivate) as Record<string, { identity: PrivateIdentityDTO }>)
    : {};
  const identity = records[session.uid]?.identity;
  if (!identity || !identity.publicProfileId || !identity.is18PlusVerified) {
    throw new DomainError(
      DomainErrorCode.AGE_VERIFICATION_REQUIRED,
      'Complete 18+ verification before using voice calls.'
    );
  }
  const modMap = readModerationStateMap();
  if (identity.accountStatus !== 'ACTIVE' || modMap[identity.publicProfileId]?.suspended) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'Your account is currently not permitted to use voice calls.'
    );
  }
  return {
    uid: session.uid,
    profileId: identity.publicProfileId,
    identity,
  };
}

/**
 * Reads server-side entitlement record (defaults strictly to FREE).
 * Never trusts any client-side boolean.
 */
function readEntitlementForUid(uid: string): BillingEntitlementDTO {
  try {
    const raw = window.localStorage.getItem(ENTITLEMENTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, BillingEntitlementDTO>) : {};
    const ent = map[uid];
    if (ent) {
      const effectiveTier = resolveAuthoritativeTier(
        ent.status,
        ent.validUntilIso,
        ent.graceUntilIso
      );
      return {
        ...ent,
        tier: effectiveTier,
      };
    }
  } catch {
    // Fallback cleanly to FREE
  }
  return {
    tier: 'FREE',
    status: 'EXPIRED',
    provider: 'NONE',
    productId: null,
    validUntilIso: null,
    graceUntilIso: null,
    autoRenewing: false,
    lastVerifiedAtIso: null,
    isSandbox: false,
  };
}

function readUsageMap(): Record<string, StoredUsageRecord> {
  try {
    const raw = window.localStorage.getItem(VOICE_USAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredUsageRecord>) : {};
  } catch {
    return {};
  }
}

function writeUsageMap(map: Record<string, StoredUsageRecord>): void {
  window.localStorage.setItem(VOICE_USAGE_KEY, JSON.stringify(map));
}

function getTodayUsage(uid: string): StoredUsageRecord {
  const map = readUsageMap();
  const today = getTodayKey();
  const rec = map[uid];
  if (!rec || rec.dayKey !== today) {
    return { dayKey: today, outboundCalls: 0, usedMinutes: 0 };
  }
  return rec;
}

function readCallsMap(): Record<string, StoredVoiceCall> {
  try {
    const raw = window.localStorage.getItem(VOICE_CALLS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredVoiceCall>) : {};
  } catch {
    return {};
  }
}

function writeCallsMap(map: Record<string, StoredVoiceCall>): void {
  window.localStorage.setItem(VOICE_CALLS_KEY, JSON.stringify(map));
}

function readBlockedProfileIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(BLOCKS_KEY);
    const blocks = raw ? (JSON.parse(raw) as BlockEntryDTO[]) : [];
    return new Set(blocks.map((b) => b.blockId.replace(/^blk_/, '')));
  } catch {
    return new Set();
  }
}

function isPeerBlockedOrSuspended(peerProfileId: string): boolean {
  const blocked = readBlockedProfileIds();
  if (blocked.has(peerProfileId)) return true;
  const fixture = BD_DEV_FIXTURES.find((f) => f.profile.profileId === peerProfileId);
  if (fixture && (fixture.blocksViewer || fixture.accountStatus !== 'ACTIVE')) {
    return true;
  }
  const modMap = readModerationStateMap();
  if (modMap[peerProfileId]?.suspended) return true;
  return false;
}

function toSessionDto(
  stored: StoredVoiceCall,
  viewerProfileId: string
): VoiceCallSessionDTO {
  const isCaller = stored.callerProfileId === viewerProfileId;
  return {
    callId: stored.callId,
    scope: stored.scope,
    targetId: stored.targetId,
    direction: isCaller ? 'OUTBOUND' : 'INBOUND',
    peerLabel: isCaller ? stored.peerLabelForCaller : stored.peerLabelForCallee,
    status: stored.status,
    endedReason: stored.endedReason,
    iceServers: stored.iceServers,
    maxDurationSeconds: stored.maxDurationSeconds,
    startedAtIso: stored.startedAtIso,
    connectedAtIso: stored.connectedAtIso,
    endedAtIso: stored.endedAtIso,
  };
}

export class MockVoiceAdapter implements VoiceRepository {
  private callListeners = new Map<
    string,
    Set<(session: VoiceCallSessionDTO, incomingSignals: VoiceSignalPayload[]) => void>
  >();
  private incomingListeners = new Set<
    (incomingCall: VoiceCallSessionDTO | null) => void
  >();
  private storageListenerAttached = false;

  private ensureStorageSync(): void {
    if (this.storageListenerAttached || typeof window === 'undefined') return;
    this.storageListenerAttached = true;

    window.addEventListener('storage', (event) => {
      if (event.key !== VOICE_CALLS_KEY && event.key !== BLOCKS_KEY) return;
      try {
        const { profileId } = getViewerContext();
        const calls = readCallsMap();

        for (const [callId, listeners] of this.callListeners.entries()) {
          const call = calls[callId];
          if (!call) continue;
          const isCaller = call.callerProfileId === profileId;
          const senderFilter = isCaller ? 'CALLEE' : 'CALLER';
          const incomingSignals = call.signals.filter(
            (s) => s.senderRole === senderFilter
          );
          const dto = toSessionDto(call, profileId);
          listeners.forEach((fn) => fn(dto, incomingSignals));
        }

        this.emitIncomingCallsForViewer(profileId);
      } catch {
        // Ignore signed-out cross-tab storage event
      }
    });
  }

  private emitCallUpdate(call: StoredVoiceCall, viewerProfileId?: string): void {
    const listeners = this.callListeners.get(call.callId);
    if (listeners && viewerProfileId) {
      const isCaller = call.callerProfileId === viewerProfileId;
      const peerRole = isCaller ? 'CALLEE' : 'CALLER';
      const peerSignals = call.signals.filter((s) => s.senderRole === peerRole);
      const dto = toSessionDto(call, viewerProfileId);
      listeners.forEach((fn) => fn(dto, peerSignals));
    }

    if (viewerProfileId) {
      this.emitIncomingCallsForViewer(viewerProfileId);
    }
  }

  private emitIncomingCallsForViewer(viewerProfileId: string): void {
    if (this.incomingListeners.size === 0) return;
    const calls = readCallsMap();
    const blocked = readBlockedProfileIds();
    const incoming = Object.values(calls)
      .filter(
        (c) =>
          c.calleeProfileId === viewerProfileId &&
          c.status === 'RINGING' &&
          !blocked.has(c.callerProfileId) &&
          !isPeerBlockedOrSuspended(c.callerProfileId)
      )
      .sort((a, b) => Date.parse(b.startedAtIso) - Date.parse(a.startedAtIso))[0];

    const dto = incoming ? toSessionDto(incoming, viewerProfileId) : null;
    this.incomingListeners.forEach((fn) => fn(dto));
  }

  private resolveTargetParticipants(
    scope: VoiceCallScope,
    targetId: string,
    viewerProfileId: string
  ): {
    peerProfileId: string;
    peerLabelForCaller: string;
    peerLabelForCallee: string;
  } {
    if (scope === 'MATCH') {
      const rawMatches = window.localStorage.getItem(MATCHES_KEY);
      const matches = rawMatches ? (JSON.parse(rawMatches) as Record<string, MatchDTO>) : {};
      const match = matches[targetId];
      if (!match || !match.matchId.includes(viewerProfileId)) {
        throw new DomainError(
          DomainErrorCode.NOT_FOUND,
          'Active match required to place a call.'
        );
      }
      return {
        peerProfileId: match.peerProfile.profileId,
        peerLabelForCaller: match.peerProfile.displayName,
        peerLabelForCallee: 'Matched Member',
      };
    }

    const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
    const sessions = rawSessions
      ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSummary>)
      : {};
    const anonSession = sessions[targetId];
    if (
      !anonSession ||
      (anonSession.participantAProfileId !== viewerProfileId &&
        anonSession.participantBProfileId !== viewerProfileId)
    ) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'Active anonymous session not found.'
      );
    }
    if (anonSession.status !== 'ACTIVE') {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'Voice calls are only available while the anonymous session is active.'
      );
    }

    const isA = anonSession.participantAProfileId === viewerProfileId;
    return {
      peerProfileId: isA
        ? anonSession.participantBProfileId
        : anonSession.participantAProfileId,
      peerLabelForCaller: isA ? 'Participant B' : 'Participant A',
      peerLabelForCallee: isA ? 'Participant A' : 'Participant B',
    };
  }

  async getVoiceQuota(): Promise<VoiceQuotaDTO> {
    const { uid } = getViewerContext();
    const entitlement = readEntitlementForUid(uid);
    const policy = getVoiceQuotaPolicy(entitlement.tier);
    const usage = getTodayUsage(uid);

    return {
      tier: entitlement.tier,
      dailyLimitMinutes: policy.dailyLimitMinutes,
      usedTodayMinutes: usage.usedMinutes,
      remainingTodayMinutes: Math.max(0, policy.dailyLimitMinutes - usage.usedMinutes),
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
    const { uid, profileId } = getViewerContext();
    const { peerProfileId, peerLabelForCaller, peerLabelForCallee } =
      this.resolveTargetParticipants(scope, targetId, profileId);

    if (isPeerBlockedOrSuspended(peerProfileId)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Cannot start a call because this member is blocked or unavailable.'
      );
    }

    const calls = readCallsMap();
    const hasOngoing = Object.values(calls).some(
      (c) =>
        (c.callerProfileId === profileId || c.calleeProfileId === profileId) &&
        (c.status === 'RINGING' || c.status === 'CONNECTING' || c.status === 'CONNECTED')
    );
    if (hasOngoing) {
      throw new DomainError(
        DomainErrorCode.DUPLICATE_ACTION,
        'Finish your current call before starting another one.'
      );
    }

    // Server-authoritative outbound call quota check
    const entitlement = readEntitlementForUid(uid);
    const policy = getVoiceQuotaPolicy(entitlement.tier);
    const usage = getTodayUsage(uid);

    if (usage.outboundCalls >= policy.dailyLimitCalls) {
      throw new DomainError(
        DomainErrorCode.QUOTA_EXCEEDED,
        'Daily outbound voice call allowance reached.'
      );
    }

    const usageMap = readUsageMap();
    usageMap[uid] = {
      dayKey: getTodayKey(),
      outboundCalls: usage.outboundCalls + 1,
      usedMinutes: usage.usedMinutes,
    };
    writeUsageMap(usageMap);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const iceExpiresIso = new Date(nowMs + 10 * 60 * 1000).toISOString();
    const callId = `vcall_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const newCall: StoredVoiceCall = {
      callId,
      scope,
      targetId,
      callerProfileId: profileId,
      calleeProfileId: peerProfileId,
      peerLabelForCaller,
      peerLabelForCallee,
      status: 'RINGING',
      iceServers: buildDefaultIceServers(iceExpiresIso),
      maxDurationSeconds: policy.maxCallDurationSeconds,
      startedAtIso: nowIso,
      signals: [],
    };

    calls[callId] = newCall;
    writeCallsMap(calls);
    this.emitCallUpdate(newCall, profileId);

    return toSessionDto(newCall, profileId);
  }

  /**
   * Receiving & accepting calls is NEVER paywalled or counted against outbound quota.
   * Rejects immediately if either participant has blocked the other or is suspended.
   */
  async acceptVoiceCall(callId: string): Promise<VoiceCallSessionDTO> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Call session not found.');
    }
    if (call.calleeProfileId !== profileId && call.callerProfileId !== profileId) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const peerId =
      call.callerProfileId === profileId ? call.calleeProfileId : call.callerProfileId;
    if (isPeerBlockedOrSuspended(peerId)) {
      call.status = 'REJECTED';
      call.endedReason = 'BLOCKED';
      call.endedAtIso = new Date().toISOString();
      calls[callId] = call;
      writeCallsMap(calls);
      this.emitCallUpdate(call, profileId);
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Call rejected because the caller is blocked.'
      );
    }

    if (call.status === 'ENDED' || call.status === 'REJECTED') {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This call has already ended.'
      );
    }

    const nowIso = new Date().toISOString();
    call.status = 'CONNECTED';
    call.connectedAtIso = call.connectedAtIso ?? nowIso;
    calls[callId] = call;
    writeCallsMap(calls);
    this.emitCallUpdate(call, profileId);

    return toSessionDto(call, profileId);
  }

  /**
   * Declining an incoming call is NEVER paywalled.
   */
  async rejectVoiceCall(callId: string): Promise<void> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) return;
    if (call.callerProfileId !== profileId && call.calleeProfileId !== profileId) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    if (call.status !== 'ENDED' && call.status !== 'REJECTED') {
      call.status = 'REJECTED';
      call.endedReason = 'REJECTED';
      call.endedAtIso = new Date().toISOString();
      calls[callId] = call;
      writeCallsMap(calls);
      this.emitCallUpdate(call, profileId);
    }
  }

  async endVoiceCall(callId: string): Promise<void> {
    const { uid, profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) return;
    if (call.callerProfileId !== profileId && call.calleeProfileId !== profileId) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    if (call.status !== 'ENDED' && call.status !== 'REJECTED') {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const startMs = call.connectedAtIso ? Date.parse(call.connectedAtIso) : nowMs;
      const durationSec = Math.max(0, Math.round((nowMs - startMs) / 1000));
      const timedOut = durationSec >= call.maxDurationSeconds;

      call.status = 'ENDED';
      call.endedReason = timedOut ? 'TIMEOUT' : 'HANGUP';
      call.endedAtIso = nowIso;
      calls[callId] = call;
      writeCallsMap(calls);

      // Update caller minutes used
      if (call.callerProfileId === profileId && call.connectedAtIso) {
        const usageMap = readUsageMap();
        const cur = getTodayUsage(uid);
        const mins = Math.max(1, Math.ceil(Math.min(durationSec, call.maxDurationSeconds) / 60));
        usageMap[uid] = {
          dayKey: getTodayKey(),
          outboundCalls: cur.outboundCalls,
          usedMinutes: cur.usedMinutes + mins,
        };
        writeUsageMap(usageMap);
      }

      this.emitCallUpdate(call, profileId);
    }
  }

  async sendSignal(callId: string, signal: VoiceSignalPayload): Promise<void> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Call session not found.');
    }
    const isCaller = call.callerProfileId === profileId;
    const isCallee = call.calleeProfileId === profileId;
    if (!isCaller && !isCallee) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const peerId = isCaller ? call.calleeProfileId : call.callerProfileId;
    if (isPeerBlockedOrSuspended(peerId)) {
      call.status = 'REJECTED';
      call.endedReason = 'BLOCKED';
      call.endedAtIso = new Date().toISOString();
      calls[callId] = call;
      writeCallsMap(calls);
      this.emitCallUpdate(call, profileId);
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Call terminated because this account is blocked.'
      );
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

    call.signals = [...call.signals, enriched];
    if (signal.type === 'HANGUP') {
      call.status = 'ENDED';
      call.endedReason = 'HANGUP';
      call.endedAtIso = nowIso;
    }

    calls[callId] = call;
    writeCallsMap(calls);
    this.emitCallUpdate(call, profileId);
  }

  subscribeCallEvents(
    callId: string,
    listener: (
      session: VoiceCallSessionDTO,
      incomingSignals: VoiceSignalPayload[]
    ) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    let set = this.callListeners.get(callId);
    if (!set) {
      set = new Set();
      this.callListeners.set(callId, set);
    }
    set.add(listener);

    try {
      const { profileId } = getViewerContext();
      const call = readCallsMap()[callId];
      if (call) {
        const isCaller = call.callerProfileId === profileId;
        const peerRole = isCaller ? 'CALLEE' : 'CALLER';
        listener(
          toSessionDto(call, profileId),
          call.signals.filter((s) => s.senderRole === peerRole)
        );
      }
    } catch {
      // Ignore if unauthenticated
    }

    return () => {
      const target = this.callListeners.get(callId);
      target?.delete(listener);
      if (target && target.size === 0) {
        this.callListeners.delete(callId);
      }
    };
  }

  subscribeIncomingCalls(
    listener: (incomingCall: VoiceCallSessionDTO | null) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    this.incomingListeners.add(listener);
    try {
      const { profileId } = getViewerContext();
      this.emitIncomingCallsForViewer(profileId);
    } catch {
      listener(null);
    }
    return () => {
      this.incomingListeners.delete(listener);
    };
  }

  // =========================================================================
  // PREVIEW-ONLY QA HELPERS (Used exclusively when VITE_API_PROVIDER === 'mock')
  // =========================================================================

  /**
   * Simulates an inbound RINGING call from the match/anonymous peer.
   * Deliberately works even if the viewer has exhausted their 2/2 daily outbound quota,
   * verifying that receiving & declining calls is NEVER paywalled.
   */
  async previewSimulateIncomingCall(
    scope: VoiceCallScope,
    targetId: string
  ): Promise<VoiceCallSessionDTO> {
    const { uid, profileId } = getViewerContext();
    const { peerProfileId, peerLabelForCaller } = this.resolveTargetParticipants(
      scope,
      targetId,
      profileId
    );
    if (isPeerBlockedOrSuspended(peerProfileId)) {
      throw new DomainError(
        DomainErrorCode.BLOCKED_USER,
        'Blocked member cannot reach you.'
      );
    }

    const calls = readCallsMap();
    const entitlement = readEntitlementForUid(uid);
    const policy = getVoiceQuotaPolicy(entitlement.tier);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const callId = `vcall_in_${nowMs.toString(36)}`;

    const incomingCall: StoredVoiceCall = {
      callId,
      scope,
      targetId,
      callerProfileId: peerProfileId,
      calleeProfileId: profileId,
      peerLabelForCaller: 'You',
      peerLabelForCallee: peerLabelForCaller,
      status: 'RINGING',
      iceServers: buildDefaultIceServers(
        new Date(nowMs + 10 * 60 * 1000).toISOString()
      ),
      maxDurationSeconds: policy.maxCallDurationSeconds,
      startedAtIso: nowIso,
      signals: [],
    };

    calls[callId] = incomingCall;
    writeCallsMap(calls);
    this.emitCallUpdate(incomingCall, profileId);
    return toSessionDto(incomingCall, profileId);
  }

  async previewSimulatePeerAccept(callId: string): Promise<VoiceCallSessionDTO> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Call not found.');
    }
    const nowIso = new Date().toISOString();
    call.status = 'CONNECTED';
    call.connectedAtIso = call.connectedAtIso ?? nowIso;
    calls[callId] = call;
    writeCallsMap(calls);
    this.emitCallUpdate(call, profileId);
    return toSessionDto(call, profileId);
  }

  async previewSimulatePeerReject(callId: string): Promise<void> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) return;
    call.status = 'REJECTED';
    call.endedReason = 'REJECTED';
    call.endedAtIso = new Date().toISOString();
    calls[callId] = call;
    writeCallsMap(calls);
    this.emitCallUpdate(call, profileId);
  }

  async previewSimulateBlockedCallerRejection(callId: string): Promise<void> {
    const { profileId } = getViewerContext();
    const calls = readCallsMap();
    const call = calls[callId];
    if (!call) return;
    call.status = 'REJECTED';
    call.endedReason = 'BLOCKED';
    call.endedAtIso = new Date().toISOString();
    calls[callId] = call;
    writeCallsMap(calls);
    this.emitCallUpdate(call, profileId);
  }

  async previewResetDailyQuota(): Promise<VoiceQuotaDTO> {
    const { uid } = getViewerContext();
    const map = readUsageMap();
    delete map[uid];
    writeUsageMap(map);
    return this.getVoiceQuota();
  }
}
