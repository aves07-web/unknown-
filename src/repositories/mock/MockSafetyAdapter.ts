import {
  AnonymousSessionStatus,
  ApplyModerationActionInput,
  AuditEventDTO,
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  MatchDTO,
  ModerationEvidenceMessageDTO,
  ModerationReportItemDTO,
  ModerationReportStatus,
  PrivateIdentityDTO,
  SafetyReportInput,
  SafetyReportReceiptDTO,
  SafetyReportReason,
  isModerationAdminRole,
  validateModerationActionReason,
  validateReportDetails,
} from '../../domain';
import { SafetyRepository } from '../contracts';
import { BD_DEV_FIXTURES } from './devFixtures';
import {
  deleteAnonymousSessionMessages,
  type StoredAnonymousSession,
} from './MockSessionAdapter';

const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';
const REPORTS_KEY = 'unknown_mock_safety_reports_v1';
const AUDIT_KEY = 'unknown_mock_audit_events_v1';
const MODERATION_STATE_KEY = 'unknown_mock_moderation_state_v1';
const MATCHES_KEY = 'unknown_mock_matches_v1';
const MATCH_MESSAGES_KEY = 'unknown_mock_match_messages_v1';
const ANON_SESSIONS_KEY = 'unknown_mock_anon_sessions_v1';
const ANON_MESSAGES_KEY = 'unknown_mock_anon_messages_v1';
const VOICE_CALLS_KEY = 'unknown_mock_voice_calls_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';

const EVIDENCE_RETENTION_DAYS = 30;
const MAX_BOUNDED_EVIDENCE_MESSAGES = 5;
const MAX_EXCERPT_LENGTH = 240;

export interface TargetModerationState {
  warningsCount: number;
  photosHidden: boolean;
  suspended: boolean;
}

interface StoredMessageLike {
  messageId?: string;
  senderProfileId: string;
  senderAlias?: string;
  body: string;
  sentAtIso: string;
}

function readViewerIdentity(): PrivateIdentityDTO | null {
  try {
    const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
    if (!rawSession) return null;
    const session = JSON.parse(rawSession) as { uid: string };
    const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
    const records = rawPrivate
      ? (JSON.parse(rawPrivate) as Record<
          string,
          { identity: PrivateIdentityDTO }
        >)
      : {};
    return records[session.uid]?.identity ?? null;
  } catch {
    return null;
  }
}

function assertModeratorIdentity(): PrivateIdentityDTO {
  const identity = readViewerIdentity();
  if (!identity) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to access moderation controls.'
    );
  }
  if (!isModerationAdminRole(identity.role)) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'Access denied. Admin or Moderator role required.'
    );
  }
  return identity;
}

function readBlocks(): BlockEntryDTO[] {
  try {
    const raw = window.localStorage.getItem(BLOCKS_KEY);
    return raw ? (JSON.parse(raw) as BlockEntryDTO[]) : [];
  } catch {
    return [];
  }
}

function writeBlocks(blocks: BlockEntryDTO[]): void {
  window.localStorage.setItem(BLOCKS_KEY, JSON.stringify(blocks));
}

function readReports(): ModerationReportItemDTO[] {
  try {
    const raw = window.localStorage.getItem(REPORTS_KEY);
    return raw ? (JSON.parse(raw) as ModerationReportItemDTO[]) : [];
  } catch {
    return [];
  }
}

function writeReports(reports: ModerationReportItemDTO[]): void {
  window.localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
}

function readAuditEvents(): AuditEventDTO[] {
  try {
    const raw = window.localStorage.getItem(AUDIT_KEY);
    return raw ? (JSON.parse(raw) as AuditEventDTO[]) : [];
  } catch {
    return [];
  }
}

function writeAuditEvents(events: AuditEventDTO[]): void {
  window.localStorage.setItem(AUDIT_KEY, JSON.stringify(events));
}

export function readModerationStateMap(): Record<
  string,
  TargetModerationState
> {
  try {
    const raw = window.localStorage.getItem(MODERATION_STATE_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, TargetModerationState>)
      : {};
  } catch {
    return {};
  }
}

function writeModerationStateMap(
  map: Record<string, TargetModerationState>
): void {
  window.localStorage.setItem(MODERATION_STATE_KEY, JSON.stringify(map));
}

function resolveDisplayLabelForProfile(profileId: string): string {
  const fixture = BD_DEV_FIXTURES.find(
    (f) => f.profile.profileId === profileId
  );
  if (fixture) return fixture.profile.displayName;
  try {
    const rawPublic = window.localStorage.getItem(PUBLIC_STORE_KEY);
    const profiles = rawPublic
      ? (JSON.parse(rawPublic) as Record<string, { displayName?: string }>)
      : {};
    if (profiles[profileId]?.displayName) {
      return profiles[profileId].displayName;
    }
  } catch {
    // Ignore storage read error
  }
  return 'Member profile';
}

function terminateConnectionsForProfile(targetProfileId: string): void {
  // Remove any matches involving targetProfileId (locks Match chat immediately)
  try {
    const rawMatches = window.localStorage.getItem(MATCHES_KEY);
    const matches = rawMatches
      ? (JSON.parse(rawMatches) as Record<string, MatchDTO>)
      : {};
    let changed = false;
    for (const [mId, match] of Object.entries(matches)) {
      if (match.peerProfile.profileId === targetProfileId) {
        delete matches[mId];
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(MATCHES_KEY, JSON.stringify(matches));
    }
  } catch {
    // Ignore storage read error
  }

  // Terminate any active anonymous sessions involving targetProfileId
  try {
    const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
    const sessions = rawSessions
      ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSession>)
      : {};
    let changed = false;
    const nowIso = new Date().toISOString();
    for (const [sId, sess] of Object.entries(sessions)) {
      if (
        sess.status === 'ACTIVE' &&
        (sess.participantAProfileId === targetProfileId ||
          sess.participantBProfileId === targetProfileId)
      ) {
        const isReported =
          Boolean(sess.lockedForReview) || Boolean(sess.reportedAtIso);
        sess.status = isReported ? 'REPORTED' : 'ENDED';
        sess.endedAtIso = sess.endedAtIso ?? nowIso;
        sess.matched = false;
        sessions[sId] = sess;
        changed = true;
        if (!isReported) {
          deleteAnonymousSessionMessages(sId);
        }
      }
    }
    if (changed) {
      window.localStorage.setItem(ANON_SESSIONS_KEY, JSON.stringify(sessions));
    }
  } catch {
    // Ignore storage read error
  }

  // Terminate any active or ringing voice calls involving targetProfileId
  try {
    const rawCalls = window.localStorage.getItem(VOICE_CALLS_KEY);
    const calls = rawCalls
      ? (JSON.parse(rawCalls) as Record<
          string,
          {
            callId: string;
            callerProfileId: string;
            calleeProfileId: string;
            status: string;
            endedReason?: string;
            endedAtIso?: string;
          }
        >)
      : {};
    let callsChanged = false;
    const nowIso = new Date().toISOString();
    for (const [cId, call] of Object.entries(calls)) {
      if (
        (call.status === 'RINGING' ||
          call.status === 'CONNECTING' ||
          call.status === 'CONNECTED') &&
        (call.callerProfileId === targetProfileId ||
          call.calleeProfileId === targetProfileId)
      ) {
        call.status = 'REJECTED';
        call.endedReason = 'BLOCKED';
        call.endedAtIso = nowIso;
        calls[cId] = call;
        callsChanged = true;
      }
    }
    if (callsChanged) {
      window.localStorage.setItem(VOICE_CALLS_KEY, JSON.stringify(calls));
    }
  } catch {
    // Ignore storage read error
  }
}

function captureEvidenceMessages(
  targetType: SafetyReportInput['targetType'],
  targetId: string,
  reporterProfileId: string | null
): {
  boundedMessages: ModerationEvidenceMessageDTO[];
  fullMessages: ModerationEvidenceMessageDTO[];
} {
  if (targetType === 'MATCH') {
    try {
      const raw = window.localStorage.getItem(MATCH_MESSAGES_KEY);
      const map = raw
        ? (JSON.parse(raw) as Record<string, StoredMessageLike[]>)
        : {};
      const list = map[targetId] ?? [];
      const bounded = list.slice(-MAX_BOUNDED_EVIDENCE_MESSAGES).map((m) => ({
        messageId: m.messageId,
        senderId: m.senderProfileId,
        senderRole: (reporterProfileId && m.senderProfileId === reporterProfileId
          ? 'REPORTER'
          : 'REPORTED_MEMBER') as ModerationEvidenceMessageDTO['senderRole'],
        bodyExcerpt: m.body.slice(0, MAX_EXCERPT_LENGTH),
        sentAtIso: m.sentAtIso,
      }));
      return { boundedMessages: bounded, fullMessages: bounded };
    } catch {
      return { boundedMessages: [], fullMessages: [] };
    }
  }

  if (targetType === 'ANONYMOUS_SESSION') {
    try {
      const raw = window.localStorage.getItem(ANON_MESSAGES_KEY);
      const map = raw
        ? (JSON.parse(raw) as Record<string, StoredMessageLike[]>)
        : {};
      const list = map[targetId] ?? [];
      // Retain the FULL message log for reported anonymous chats (sender ID, timestamp, text)
      const fullMessages: ModerationEvidenceMessageDTO[] = list.map((m) => ({
        messageId: m.messageId,
        senderId: m.senderProfileId,
        senderAlias: m.senderAlias,
        senderRole:
          reporterProfileId && m.senderProfileId === reporterProfileId
            ? 'REPORTER'
            : 'REPORTED_MEMBER',
        bodyExcerpt: m.body,
        sentAtIso: m.sentAtIso,
      }));
      return {
        boundedMessages: fullMessages.slice(-MAX_BOUNDED_EVIDENCE_MESSAGES),
        fullMessages,
      };
    } catch {
      return { boundedMessages: [], fullMessages: [] };
    }
  }

  return { boundedMessages: [], fullMessages: [] };
}

export class MockSafetyAdapter implements SafetyRepository {
  async blockTarget(
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO> {
    const existing = readBlocks();
    const viewerProfileId = readViewerIdentity()?.publicProfileId ?? null;

    let resolvedTargetId = targetId;
    let resolvedLabel =
      targetType === 'ANONYMOUS_SESSION'
        ? 'Anonymous session member'
        : 'Member profile';

    if (targetType === 'ANONYMOUS_SESSION') {
      try {
        const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
        const sessions = rawSessions
          ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSession>)
          : {};
        const session = sessions[targetId];
        if (session && viewerProfileId) {
          resolvedTargetId =
            session.participantAProfileId === viewerProfileId
              ? session.participantBProfileId
              : session.participantAProfileId;
          resolvedLabel =
            session.status === 'REVEALED'
              ? resolveDisplayLabelForProfile(resolvedTargetId)
              : 'Anonymous session member';
        }
      } catch {
        // Ignore storage read error
      }
    } else if (targetType === 'MATCH') {
      try {
        const rawMatches = window.localStorage.getItem(MATCHES_KEY);
        const matches = rawMatches
          ? (JSON.parse(rawMatches) as Record<string, MatchDTO>)
          : {};
        const match = matches[targetId];
        if (match) {
          resolvedTargetId = match.peerProfile.profileId;
          resolvedLabel = match.peerProfile.displayName;
        }
      } catch {
        // Ignore storage read error
      }
    } else if (targetType === 'PROFILE') {
      resolvedLabel = resolveDisplayLabelForProfile(targetId);
    }

    // Enforce instant bidirectional effect across Match chat, Discovery, and Anonymous sessions
    terminateConnectionsForProfile(resolvedTargetId);

    const blockId = `blk_${resolvedTargetId}`;
    const duplicate = existing.find((b) => b.blockId === blockId);
    if (duplicate) return duplicate;

    const entry: BlockEntryDTO = {
      blockId,
      blockedLabel: resolvedLabel,
      createdAtIso: new Date().toISOString(),
    };
    writeBlocks([entry, ...existing]);
    return entry;
  }

  async unblock(blockId: string): Promise<void> {
    const next = readBlocks().filter((b) => b.blockId !== blockId);
    writeBlocks(next);
  }

  async listBlocks(): Promise<BlockEntryDTO[]> {
    return readBlocks().slice(0, 100);
  }

  async submitReport(
    input: SafetyReportInput
  ): Promise<SafetyReportReceiptDTO> {
    const cleanReason: SafetyReportReason = input.reason ?? 'UNSPECIFIED';
    const details = validateReportDetails(cleanReason, input.details);
    const viewerIdentity = readViewerIdentity();
    if (!viewerIdentity) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Please sign in to submit a report.'
      );
    }
    const viewerProfileId = viewerIdentity.publicProfileId ?? viewerIdentity.uid;
    const nowMs = Date.now();
    const submittedAtIso = new Date(nowMs).toISOString();
    const retentionExpiresAtIso = new Date(
      nowMs + EVIDENCE_RETENTION_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();
    const reportId = `rep_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    let resolvedProfileId = input.targetId;
    let targetLabel = 'Member profile';
    let sessionId: string | undefined;
    let sessionStatus: AnonymousSessionStatus | undefined;
    let lockedForReview = false;
    let sessionMatched = false;

    if (input.targetType === 'MATCH') {
      try {
        const rawMatches = window.localStorage.getItem(MATCHES_KEY);
        const matches = rawMatches
          ? (JSON.parse(rawMatches) as Record<string, MatchDTO>)
          : {};
        const match = matches[input.targetId];
        if (match) {
          resolvedProfileId = match.peerProfile.profileId;
          targetLabel = match.peerProfile.displayName;
        }
      } catch {
        // Ignore storage read error
      }
    } else if (input.targetType === 'ANONYMOUS_SESSION') {
      const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
      const sessions = rawSessions
        ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSession>)
        : {};
      const sess = sessions[input.targetId];
      if (!sess) {
        throw new DomainError(
          DomainErrorCode.NOT_FOUND,
          'Anonymous session not found.'
        );
      }

      const isParticipant =
        sess.participantAProfileId === viewerProfileId ||
        sess.participantBProfileId === viewerProfileId;
      if (!isParticipant) {
        throw new DomainError(
          DomainErrorCode.FORBIDDEN,
          'Only session participants can report an anonymous conversation.'
        );
      }

      sessionId = sess.sessionId;
      sessionMatched =
        Boolean(sess.matched) ||
        (sess.status === 'REVEALED' && Boolean(sess.revealedMatchId));
      resolvedProfileId =
        sess.participantAProfileId === viewerProfileId
          ? sess.participantBProfileId
          : sess.participantAProfileId;
      targetLabel = sessionMatched
        ? resolveDisplayLabelForProfile(resolvedProfileId)
        : 'Anonymous session member';

      // Cancel/skip auto-deletion, lock for admin review, and hide/end chat for regular users
      lockedForReview = true;
      sess.lockedForReview = true;
      sess.reportedAtIso = sess.reportedAtIso ?? submittedAtIso;
      sess.reportedByProfileId = viewerProfileId;
      sess.reportReason = cleanReason;
      sess.reportId = reportId;
      sess.matched = sessionMatched;
      if (!sessionMatched) {
        sess.status = 'REPORTED';
        sess.endedAtIso = sess.endedAtIso ?? submittedAtIso;
      }
      sessionStatus = sess.status;
      sessions[sess.sessionId] = sess;
      window.localStorage.setItem(ANON_SESSIONS_KEY, JSON.stringify(sessions));
    } else if (input.targetType === 'PROFILE') {
      targetLabel = resolveDisplayLabelForProfile(input.targetId);
    }

    const { boundedMessages, fullMessages } = captureEvidenceMessages(
      input.targetType,
      input.targetId,
      viewerProfileId
    );

    const modMap = readModerationStateMap();
    const targetMod = modMap[resolvedProfileId] ?? {
      warningsCount: 0,
      photosHidden: false,
      suspended: false,
    };

    const reportItem: ModerationReportItemDTO = {
      reportId,
      targetType: input.targetType,
      reporterId: viewerProfileId,
      sessionId,
      sessionStatus,
      lockedForReview,
      sessionMatched,
      targetProfileId: resolvedProfileId,
      targetLabel,
      reason: cleanReason,
      details,
      status: 'OPEN',
      submittedAtIso,
      evidence: {
        evidenceId: `ev_${nowMs.toString(36)}`,
        sourceType: input.targetType,
        boundedMessages,
        fullMessages,
        retentionExpiresAtIso,
        retentionDays: EVIDENCE_RETENTION_DAYS,
      },
      targetWarningsCount: targetMod.warningsCount,
      targetPhotosHidden: targetMod.photosHidden,
      targetSuspended: targetMod.suspended,
    };

    const existing = readReports();
    writeReports([reportItem, ...existing]);

    return {
      reportId,
      submittedAtIso,
      status: 'RECEIVED',
      retentionDays: EVIDENCE_RETENTION_DAYS,
    };
  }

  async requestAccountDeletion(confirmationPhrase: string): Promise<void> {
    if (confirmationPhrase.trim().toUpperCase() !== 'DELETE') {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Type DELETE to confirm account deletion.'
      );
    }

    const viewer = readViewerIdentity();
    if (viewer) {
      if (viewer.publicProfileId) {
        terminateConnectionsForProfile(viewer.publicProfileId);

        try {
          const rawPublic = window.localStorage.getItem(PUBLIC_STORE_KEY);
          if (rawPublic) {
            const profiles = JSON.parse(rawPublic) as Record<string, unknown>;
            delete profiles[viewer.publicProfileId];
            window.localStorage.setItem(
              PUBLIC_STORE_KEY,
              JSON.stringify(profiles)
            );
          }
        } catch {
          // Ignore storage cleanup error
        }

        const profileKeys = [
          'unknown_mock_likes_v1',
          'unknown_mock_passes_v1',
          'unknown_mock_discovery_prefs_v1',
          'unknown_mock_anon_prefs_v1',
          'unknown_mock_anon_queues_v1',
        ];
        for (const key of profileKeys) {
          try {
            const raw = window.localStorage.getItem(key);
            if (!raw) continue;
            const map = JSON.parse(raw) as Record<string, unknown>;
            delete map[viewer.publicProfileId];
            delete map[viewer.uid];
            window.localStorage.setItem(key, JSON.stringify(map));
          } catch {
            // Ignore storage cleanup error
          }
        }
      }

      try {
        const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
        if (rawPrivate) {
          const records = JSON.parse(rawPrivate) as Record<string, unknown>;
          delete records[viewer.uid];
          window.localStorage.setItem(
            PRIVATE_STORE_KEY,
            JSON.stringify(records)
          );
        }
      } catch {
        // Ignore storage cleanup error
      }

      for (const uidMapKey of [
        'unknown_mock_voice_usage_v1',
        'unknown_mock_entitlements_v1',
        'unknown_notification_prefs_v1',
        'unknown_mock_push_devices_v1',
      ]) {
        try {
          const raw = window.localStorage.getItem(uidMapKey);
          if (!raw) continue;
          const map = JSON.parse(raw) as Record<string, unknown>;
          delete map[viewer.uid];
          window.localStorage.setItem(uidMapKey, JSON.stringify(map));
        } catch {
          // Ignore storage cleanup error
        }
      }

      try {
        const rawLedger = window.localStorage.getItem(
          'unknown_mock_billing_ledger_v1'
        );
        if (rawLedger) {
          const entries = JSON.parse(rawLedger) as Array<{ uid?: string }>;
          const filtered = entries.filter((e) => e.uid !== viewer.uid);
          window.localStorage.setItem(
            'unknown_mock_billing_ledger_v1',
            JSON.stringify(filtered)
          );
        }
      } catch {
        // Ignore ledger cleanup error
      }
      // NOTE: `unknown_mock_audit_events_v1` moderation audit records are intentionally
      // preserved for legal/safety compliance accountability.
    }

    window.localStorage.removeItem(BLOCKS_KEY);
    window.localStorage.removeItem(CURRENT_SESSION_KEY);
  }

  async listModerationQueue(
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]> {
    assertModeratorIdentity();
    const reports = readReports();
    const modMap = readModerationStateMap();

    return reports
      .filter((r) => (status ? r.status === status : true))
      .slice(0, 100)
      .map((r) => {
        const targetState = modMap[r.targetProfileId];
        return {
          ...r,
          targetWarningsCount:
            targetState?.warningsCount ?? r.targetWarningsCount ?? 0,
          targetPhotosHidden:
            targetState?.photosHidden ?? r.targetPhotosHidden ?? false,
          targetSuspended:
            targetState?.suspended ?? r.targetSuspended ?? false,
        };
      });
  }

  async applyModerationAction(
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO> {
    const moderator = assertModeratorIdentity();
    const cleanReason = validateModerationActionReason(input.reason);
    const reports = readReports();
    const index = reports.findIndex((r) => r.reportId === input.reportId);
    if (index === -1) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Report not found.');
    }

    const report = reports[index];
    const nowIso = new Date().toISOString();
    const modMap = readModerationStateMap();
    const currentState: TargetModerationState = modMap[
      report.targetProfileId
    ] ?? {
      warningsCount: 0,
      photosHidden: false,
      suspended: false,
    };

    if (input.action === 'WARN_USER') {
      currentState.warningsCount += 1;
    } else if (input.action === 'HIDE_PHOTO') {
      currentState.photosHidden = true;
    } else if (input.action === 'SUSPEND_ACCOUNT') {
      currentState.suspended = true;
      terminateConnectionsForProfile(report.targetProfileId);
      try {
        const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
        if (rawPrivate) {
          const records = JSON.parse(rawPrivate) as Record<
            string,
            { identity: PrivateIdentityDTO }
          >;
          let privChanged = false;
          for (const [uid, rec] of Object.entries(records)) {
            if (rec.identity?.publicProfileId === report.targetProfileId) {
              records[uid] = {
                ...rec,
                identity: {
                  ...rec.identity,
                  accountStatus: 'SUSPENDED',
                  updatedAt: nowIso,
                },
              };
              privChanged = true;
            }
          }
          if (privChanged) {
            window.localStorage.setItem(
              PRIVATE_STORE_KEY,
              JSON.stringify(records)
            );
          }
        }
      } catch {
        // Ignore storage write error
      }
    }

    modMap[report.targetProfileId] = currentState;
    writeModerationStateMap(modMap);

    let nextEvidence = report.evidence;
    let nextSessionStatus = report.sessionStatus;

    if (report.sessionId) {
      const shouldWipeChatMessages =
        input.action === 'DELETE_CHAT_PERMANENTLY' || !report.sessionMatched;

      if (shouldWipeChatMessages) {
        deleteAnonymousSessionMessages(report.sessionId);
        nextEvidence = {
          ...report.evidence,
          boundedMessages: [],
          fullMessages: [],
        };
      }

      try {
        const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
        const sessions = rawSessions
          ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSession>)
          : {};
        const sess = sessions[report.sessionId];
        if (sess) {
          sess.lockedForReview = false;
          sess.status = report.sessionMatched ? 'REVEALED' : 'ENDED';
          nextSessionStatus = sess.status;
          sessions[report.sessionId] = sess;
          window.localStorage.setItem(
            ANON_SESSIONS_KEY,
            JSON.stringify(sessions)
          );
        }
      } catch {
        // Ignore session unlock error
      }
    }

    reports[index] = {
      ...report,
      status: 'RESOLVED',
      lockedForReview: false,
      sessionStatus: nextSessionStatus,
      evidence: nextEvidence,
      resolutionAction: input.action,
      resolvedByAdminId: moderator.uid,
      resolvedAtIso: nowIso,
      targetWarningsCount: currentState.warningsCount,
      targetPhotosHidden: currentState.photosHidden,
      targetSuspended: currentState.suspended,
    };
    writeReports(reports);

    const auditEvent: AuditEventDTO = {
      auditId: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      actorId: moderator.uid,
      targetId: report.targetProfileId,
      reportId: report.reportId,
      action: input.action,
      reason: cleanReason,
      timestampIso: nowIso,
    };
    const existingAudits = readAuditEvents();
    writeAuditEvents([auditEvent, ...existingAudits]);

    return auditEvent;
  }

  async listAuditEvents(limit = 50): Promise<AuditEventDTO[]> {
    assertModeratorIdentity();
    return readAuditEvents().slice(0, Math.max(1, Math.min(100, limit)));
  }
}
