import {
  AnonymousMessageDTO,
  AnonymousTextMessageOptions,
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  MatchDTO,
  MatchMessageDTO,
  PagedResult,
  PrivateIdentityDTO,
  UserRole,
  isModerationAdminRole,
  validateAnonymousTextOnlyMessage,
  validateChatMessageBody,
} from '../../domain';
import { ChatRepository, UnsubscribeFn } from '../contracts';
import type { StoredAnonymousSession } from './MockSessionAdapter';

const MATCHES_KEY = 'unknown_mock_matches_v1';
const MESSAGES_KEY = 'unknown_mock_match_messages_v1';
const ANON_SESSIONS_KEY = 'unknown_mock_anon_sessions_v1';
const ANON_MESSAGES_KEY = 'unknown_mock_anon_messages_v1';
const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';

const MAX_MESSAGE_PAGE = 25;
const MAX_ANON_MESSAGES = 50;
const SEND_COOLDOWN_MS = 800;
const RATE_WINDOW_MS = 30_000;
const MAX_MESSAGES_PER_WINDOW = 12;

interface StoredMatchMessage {
  messageId: string;
  clientMessageId?: string;
  matchId: string;
  senderProfileId: string;
  body: string;
  sentAtIso: string;
  readAtIso?: string;
}

interface StoredAnonymousMessage {
  messageId: string;
  clientMessageId?: string;
  sessionId: string;
  senderProfileId: string;
  senderAlias: string;
  body: string;
  sentAtIso: string;
}

function getViewerContext(): {
  uid: string;
  profileId: string;
  role: UserRole;
} {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to message.'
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
      'Complete 18+ verification before messaging.'
    );
  }
  return {
    uid: session.uid,
    profileId: identity.publicProfileId,
    role: identity.role ?? 'USER',
  };
}

function readBlockedIds(): Set<string> {
  try {
    const rawBlocks = window.localStorage.getItem(BLOCKS_KEY);
    const blocks = rawBlocks ? (JSON.parse(rawBlocks) as BlockEntryDTO[]) : [];
    return new Set(blocks.map((b) => b.blockId.replace(/^blk_/, '')));
  } catch {
    return new Set();
  }
}

function assertActiveUnblockedMatch(
  matchId: string,
  viewerProfileId: string
): MatchDTO {
  const rawMatches = window.localStorage.getItem(MATCHES_KEY);
  const matches = rawMatches
    ? (JSON.parse(rawMatches) as Record<string, MatchDTO>)
    : {};
  const match = matches[matchId];
  if (!match || !match.matchId.includes(viewerProfileId)) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'This conversation is no longer active.'
    );
  }

  const blockedIds = readBlockedIds();
  if (blockedIds.has(match.peerProfile.profileId)) {
    throw new DomainError(
      DomainErrorCode.BLOCKED_USER,
      'Messaging is unavailable because this account is blocked.'
    );
  }

  return match;
}

function readAllMessages(): Record<string, StoredMatchMessage[]> {
  try {
    const raw = window.localStorage.getItem(MESSAGES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredMatchMessage[]>) : {};
  } catch {
    return {};
  }
}

function writeAllMessages(map: Record<string, StoredMatchMessage[]>): void {
  window.localStorage.setItem(MESSAGES_KEY, JSON.stringify(map));
}

function readAllAnonMessages(): Record<string, StoredAnonymousMessage[]> {
  try {
    const raw = window.localStorage.getItem(ANON_MESSAGES_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, StoredAnonymousMessage[]>)
      : {};
  } catch {
    return {};
  }
}

function writeAllAnonMessages(
  map: Record<string, StoredAnonymousMessage[]>
): void {
  window.localStorage.setItem(ANON_MESSAGES_KEY, JSON.stringify(map));
}

function toDto(
  msg: StoredMatchMessage,
  viewerProfileId: string
): MatchMessageDTO {
  return {
    messageId: msg.messageId,
    clientMessageId: msg.clientMessageId,
    matchId: msg.matchId,
    senderProfileId: msg.senderProfileId,
    body: msg.body,
    sentAtIso: msg.sentAtIso,
    isSelf: msg.senderProfileId === viewerProfileId,
    deliveryStatus: 'SENT',
    readAtIso: msg.readAtIso,
  };
}

function toAnonDto(
  msg: StoredAnonymousMessage,
  viewerProfileId: string
): AnonymousMessageDTO {
  return {
    messageId: msg.messageId,
    clientMessageId: msg.clientMessageId,
    sessionId: msg.sessionId,
    senderAlias: msg.senderAlias,
    body: msg.body,
    sentAtIso: msg.sentAtIso,
    isSelf: msg.senderProfileId === viewerProfileId,
    deliveryStatus: 'SENT',
  };
}

function assertAnonymousSessionAccess(
  sessionId: string,
  viewerProfileId: string,
  viewerRole: UserRole,
  requireWritable: boolean
): {
  session: StoredAnonymousSession;
  selfAlias: string;
} {
  const rawSessions = window.localStorage.getItem(ANON_SESSIONS_KEY);
  const sessions = rawSessions
    ? (JSON.parse(rawSessions) as Record<string, StoredAnonymousSession>)
    : {};
  const session = sessions[sessionId];
  if (!session) {
    throw new DomainError(
      DomainErrorCode.NOT_FOUND,
      'Anonymous session not found.'
    );
  }

  const isA = session.participantAProfileId === viewerProfileId;
  const isB = session.participantBProfileId === viewerProfileId;
  if (!isA && !isB) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'You are not a participant in this session.'
    );
  }

  const peerId = isA
    ? session.participantBProfileId
    : session.participantAProfileId;
  if (readBlockedIds().has(peerId)) {
    throw new DomainError(
      DomainErrorCode.BLOCKED_USER,
      'This anonymous session is unavailable because the member is blocked.'
    );
  }

  // Regular users cannot read or recover messages from ended/reported/locked sessions
  if (
    !isModerationAdminRole(viewerRole) &&
    (session.lockedForReview ||
      session.status === 'REPORTED' ||
      session.status === 'ENDED')
  ) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'Messages from this anonymous session are no longer accessible.'
    );
  }

  if (requireWritable) {
    if (session.status !== 'ACTIVE' || session.lockedForReview) {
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

/**
 * Local mock implementation of ChatRepository.
 *
 * Security & Storage Note:
 * Production adapters (Firebase / Spring Boot) enforce TLS in transit and
 * access-controlled storage at rest (not E2EE). All rendering remains plain text
 * without HTML evaluation.
 */
export class MockChatAdapter implements ChatRepository {
  private activeThreadSubscription: {
    matchId: string;
    listener: (messages: MatchMessageDTO[]) => void;
  } | null = null;

  private activeAnonSubscription: {
    sessionId: string;
    listener: (messages: AnonymousMessageDTO[]) => void;
  } | null = null;

  private storageListenerAttached = false;
  private lastSendTimestampMs = 0;
  private recentSendTimestampsMs: number[] = [];

  private ensureStorageSync(): void {
    if (this.storageListenerAttached || typeof window === 'undefined') return;
    this.storageListenerAttached = true;
    window.addEventListener('storage', (event) => {
      if (event.key === ANON_MESSAGES_KEY && this.activeAnonSubscription) {
        try {
          const { profileId } = getViewerContext();
          const { sessionId, listener } = this.activeAnonSubscription;
          const all = readAllAnonMessages();
          const list = (all[sessionId] ?? [])
            .slice(-MAX_ANON_MESSAGES)
            .map((m) => toAnonDto(m, profileId));
          listener(list);
        } catch {
          // Ignore if signed out
        }
      }
      if (event.key === MESSAGES_KEY && this.activeThreadSubscription) {
        try {
          const { profileId } = getViewerContext();
          const { matchId, listener } = this.activeThreadSubscription;
          const all = readAllMessages();
          const list = (all[matchId] ?? [])
            .slice(-MAX_MESSAGE_PAGE)
            .map((m) => toDto(m, profileId));
          listener(list);
        } catch {
          // Ignore if signed out
        }
      }
    });
  }

  private assertRateLimit(): number {
    const nowMs = Date.now();
    if (nowMs - this.lastSendTimestampMs < SEND_COOLDOWN_MS) {
      throw new DomainError(
        DomainErrorCode.RATE_LIMITED,
        'Please wait a moment before sending another message.',
        { retryAfterSeconds: 1 }
      );
    }
    this.recentSendTimestampsMs = this.recentSendTimestampsMs.filter(
      (ts) => nowMs - ts < RATE_WINDOW_MS
    );
    if (this.recentSendTimestampsMs.length >= MAX_MESSAGES_PER_WINDOW) {
      throw new DomainError(
        DomainErrorCode.RATE_LIMITED,
        'You are sending messages too quickly. Please pause briefly.',
        { retryAfterSeconds: 10 }
      );
    }
    this.lastSendTimestampMs = nowMs;
    this.recentSendTimestampsMs.push(nowMs);
    return nowMs;
  }

  private notifyActiveThread(matchId: string, viewerProfileId: string): void {
    if (
      !this.activeThreadSubscription ||
      this.activeThreadSubscription.matchId !== matchId
    ) {
      return;
    }
    const all = readAllMessages();
    const thread = (all[matchId] ?? [])
      .slice(-MAX_MESSAGE_PAGE)
      .map((m) => toDto(m, viewerProfileId));
    this.activeThreadSubscription.listener(thread);
  }

  private notifyActiveAnonThread(
    sessionId: string,
    viewerProfileId: string
  ): void {
    if (
      !this.activeAnonSubscription ||
      this.activeAnonSubscription.sessionId !== sessionId
    ) {
      return;
    }
    const all = readAllAnonMessages();
    const thread = (all[sessionId] ?? [])
      .slice(-MAX_ANON_MESSAGES)
      .map((m) => toAnonDto(m, viewerProfileId));
    this.activeAnonSubscription.listener(thread);
  }

  async listMatchMessages(
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>> {
    const { profileId } = getViewerContext();
    assertActiveUnblockedMatch(matchId, profileId);

    const bounded = Math.min(Math.max(1, limit), MAX_MESSAGE_PAGE);
    const all = readAllMessages();
    const thread = all[matchId] ?? [];

    const endIndex = cursor
      ? Math.max(0, Math.min(thread.length, Number(cursor) || thread.length))
      : thread.length;
    const startIndex = Math.max(0, endIndex - bounded);
    const pageSlice = thread
      .slice(startIndex, endIndex)
      .map((m) => toDto(m, profileId));

    return {
      items: pageSlice,
      nextCursor: startIndex > 0 ? String(startIndex) : null,
      hasMore: startIndex > 0,
    };
  }

  async sendMatchMessage(
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO> {
    const { profileId } = getViewerContext();
    const match = assertActiveUnblockedMatch(matchId, profileId);
    const cleanBody = validateChatMessageBody(body);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'You appear to be offline. Retry once connected.'
      );
    }

    const all = readAllMessages();
    const thread = all[matchId] ?? [];

    if (clientMessageId) {
      const existing = thread.find(
        (m) =>
          m.clientMessageId === clientMessageId &&
          m.senderProfileId === profileId
      );
      if (existing) {
        return toDto(existing, profileId);
      }
    }

    const nowMs = this.assertRateLimit();
    const nowIso = new Date(nowMs).toISOString();
    const stored: StoredMatchMessage = {
      messageId: `msg_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      clientMessageId,
      matchId,
      senderProfileId: profileId,
      body: cleanBody,
      sentAtIso: nowIso,
    };

    all[matchId] = [...thread, stored];
    writeAllMessages(all);

    try {
      const rawMatches = window.localStorage.getItem(MATCHES_KEY);
      const matches = rawMatches
        ? (JSON.parse(rawMatches) as Record<string, MatchDTO>)
        : {};
      if (matches[matchId]) {
        matches[matchId] = {
          ...match,
          lastMessagePreview:
            cleanBody.length > 72
              ? `${cleanBody.slice(0, 72)}...`
              : cleanBody,
          lastMessageAtIso: nowIso,
        };
        window.localStorage.setItem(MATCHES_KEY, JSON.stringify(matches));
      }
    } catch {
      // Ignore match preview update error
    }

    this.notifyActiveThread(matchId, profileId);
    return toDto(stored, profileId);
  }

  async markMatchRead(matchId: string, upToMessageId: string): Promise<void> {
    const { profileId } = getViewerContext();
    assertActiveUnblockedMatch(matchId, profileId);
    const all = readAllMessages();
    const thread = all[matchId] ?? [];
    const nowIso = new Date().toISOString();
    let changed = false;

    for (const msg of thread) {
      if (msg.senderProfileId !== profileId && !msg.readAtIso) {
        msg.readAtIso = nowIso;
        changed = true;
      }
      if (msg.messageId === upToMessageId) {
        break;
      }
    }

    if (changed) {
      all[matchId] = thread;
      writeAllMessages(all);
    }
  }

  subscribeMatchMessages(
    matchId: string,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    const { profileId } = getViewerContext();
    assertActiveUnblockedMatch(matchId, profileId);

    this.activeThreadSubscription = { matchId, listener };

    return () => {
      if (
        this.activeThreadSubscription &&
        this.activeThreadSubscription.matchId === matchId &&
        this.activeThreadSubscription.listener === listener
      ) {
        this.activeThreadSubscription = null;
      }
    };
  }

  async listAnonymousMessages(
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]> {
    const { profileId, role } = getViewerContext();
    assertAnonymousSessionAccess(sessionId, profileId, role, false);
    const bounded = Math.min(Math.max(1, limit), MAX_ANON_MESSAGES);
    const all = readAllAnonMessages();
    return (all[sessionId] ?? [])
      .slice(-bounded)
      .map((m) => toAnonDto(m, profileId));
  }

  async sendAnonymousMessage(
    sessionId: string,
    body: string,
    clientMessageId?: string,
    textOnlyOptions?: AnonymousTextMessageOptions
  ): Promise<AnonymousMessageDTO> {
    const { profileId, role } = getViewerContext();
    const { selfAlias } = assertAnonymousSessionAccess(
      sessionId,
      profileId,
      role,
      true
    );
    const cleanBody = validateAnonymousTextOnlyMessage(body, textOnlyOptions);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'You appear to be offline. Retry once connected.'
      );
    }

    const all = readAllAnonMessages();
    const thread = all[sessionId] ?? [];

    if (clientMessageId) {
      const existing = thread.find(
        (m) =>
          m.clientMessageId === clientMessageId &&
          m.senderProfileId === profileId
      );
      if (existing) {
        return toAnonDto(existing, profileId);
      }
    }

    const nowMs = this.assertRateLimit();
    const stored: StoredAnonymousMessage = {
      messageId: `amsg_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      clientMessageId,
      sessionId,
      senderProfileId: profileId,
      senderAlias: selfAlias,
      body: cleanBody,
      sentAtIso: new Date(nowMs).toISOString(),
    };

    all[sessionId] = [...thread, stored];
    writeAllAnonMessages(all);
    this.notifyActiveAnonThread(sessionId, profileId);
    return toAnonDto(stored, profileId);
  }

  subscribeAnonymousMessages(
    sessionId: string,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    const { profileId, role } = getViewerContext();
    assertAnonymousSessionAccess(sessionId, profileId, role, false);

    this.activeAnonSubscription = { sessionId, listener };
    return () => {
      if (
        this.activeAnonSubscription &&
        this.activeAnonSubscription.sessionId === sessionId &&
        this.activeAnonSubscription.listener === listener
      ) {
        this.activeAnonSubscription = null;
      }
    };
  }
}
