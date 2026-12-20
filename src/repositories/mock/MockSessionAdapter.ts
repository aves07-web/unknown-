import {
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousRevealState,
  AnonymousSessionDTO,
  AnonymousSessionStatus,
  BlockEntryDTO,
  DiscoveryPreferencesDTO,
  DomainError,
  DomainErrorCode,
  GenderIdentity,
  InterestPreference,
  MATCH_PROMPT_DELAY_MS,
  PrivateIdentityDTO,
  PublicProfileDTO,
  validateAnonymousQueuePreferences,
} from '../../domain';
import { SessionRepository, UnsubscribeFn } from '../contracts';
import { getAppEnvironment } from '../../config/env';
import { BD_DEV_FIXTURES } from './devFixtures';
import type { StoredMatchRecord } from './MockMatchAdapter';
import { readModerationStateMap } from './MockSafetyAdapter';

const QUEUES_KEY = 'unknown_mock_anon_queues_v1';
const SESSIONS_KEY = 'unknown_mock_anon_sessions_v1';
const ANON_PREFS_KEY = 'unknown_mock_anon_prefs_v1';
const ANON_MESSAGES_KEY = 'unknown_mock_anon_messages_v1';
const MESSAGES_KEY = 'unknown_mock_match_messages_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';
const DISCOVERY_PREFS_KEY = 'unknown_mock_discovery_prefs_v1';
const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';
const MATCHES_KEY = 'unknown_mock_matches_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';

const QUEUE_TICKET_TTL_MS = 3 * 60 * 1000;

interface StoredQueueTicket {
  ticketId: string;
  uid: string;
  profileId: string;
  preferences: AnonymousQueuePreferencesDTO;
  status: 'QUEUED' | 'MATCHED' | 'CANCELLED' | 'EXPIRED';
  queuedAtIso: string;
  expiresAtIso: string;
  matchedSessionId?: string;
}

export interface StoredAnonymousSession {
  sessionId: string;
  participantAProfileId: string;
  participantBProfileId: string;
  participantBIsFixture: boolean;
  status: AnonymousSessionStatus;
  startedAtIso: string;
  endedAtIso?: string;
  reportedAtIso?: string;
  reportedByProfileId?: string;
  reportReason?: string;
  reportId?: string;
  lockedForReview?: boolean;
  matched?: boolean;
  sharedInterests?: string[];
  revealRequestedByA: boolean;
  revealRequestedByB: boolean;
  revealDeclinedBy?: string;
  revealLockVersion: number;
  revealedMatchId?: string;
}

export function deleteAnonymousSessionMessages(sessionId: string): void {
  try {
    const rawMsgs = window.localStorage.getItem(ANON_MESSAGES_KEY);
    if (!rawMsgs) return;
    const msgsMap = JSON.parse(rawMsgs) as Record<string, unknown[]>;
    if (sessionId in msgsMap) {
      delete msgsMap[sessionId];
      window.localStorage.setItem(ANON_MESSAGES_KEY, JSON.stringify(msgsMap));
    }
  } catch {
    // Ignore storage cleanup error
  }
}

function getViewerContext(): {
  uid: string;
  profileId: string;
  identity: PrivateIdentityDTO;
  profile: PublicProfileDTO;
} {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to join an anonymous introduction.'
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
      'Complete 18+ verification before joining anonymous mode.'
    );
  }
  if (
    identity.accountStatus !== 'ACTIVE' ||
    readModerationStateMap()[identity.publicProfileId]?.suspended
  ) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'This account is not eligible for anonymous sessions.'
    );
  }

  const rawPublic = window.localStorage.getItem(PUBLIC_STORE_KEY);
  const profiles = rawPublic
    ? (JSON.parse(rawPublic) as Record<string, PublicProfileDTO>)
    : {};
  const profile = profiles[identity.publicProfileId];
  if (!profile) {
    throw new DomainError(
      DomainErrorCode.PROFILE_INCOMPLETE,
      'Complete your profile setup before entering the anonymous queue.'
    );
  }

  return {
    uid: session.uid,
    profileId: identity.publicProfileId,
    identity,
    profile,
  };
}

function readQueues(): Record<string, StoredQueueTicket> {
  try {
    const raw = window.localStorage.getItem(QUEUES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredQueueTicket>) : {};
  } catch {
    return {};
  }
}

function writeQueues(map: Record<string, StoredQueueTicket>): void {
  window.localStorage.setItem(QUEUES_KEY, JSON.stringify(map));
}

function readSessions(): Record<string, StoredAnonymousSession> {
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, StoredAnonymousSession>)
      : {};
  } catch {
    return {};
  }
}

function writeSessions(map: Record<string, StoredAnonymousSession>): void {
  window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(map));
}

function readBlockedProfileIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(BLOCKS_KEY);
    const list = raw ? (JSON.parse(raw) as BlockEntryDTO[]) : [];
    return new Set(list.map((b) => b.blockId.replace(/^blk_/, '')));
  } catch {
    return new Set();
  }
}

function readPublicProfilesMap(): Record<string, PublicProfileDTO> {
  try {
    const raw = window.localStorage.getItem(PUBLIC_STORE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PublicProfileDTO>) : {};
  } catch {
    return {};
  }
}

function readAllAnonPrefs(): Record<string, AnonymousQueuePreferencesDTO> {
  try {
    const raw = window.localStorage.getItem(ANON_PREFS_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, AnonymousQueuePreferencesDTO>)
      : {};
  } catch {
    return {};
  }
}

function writeAllAnonPrefs(
  map: Record<string, AnonymousQueuePreferencesDTO>
): void {
  window.localStorage.setItem(ANON_PREFS_KEY, JSON.stringify(map));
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

function resolvePublicProfileById(profileId: string): PublicProfileDTO | null {
  const photosHidden = Boolean(readModerationStateMap()[profileId]?.photosHidden);
  const localProfiles = readPublicProfilesMap();
  if (localProfiles[profileId]) {
    const p = localProfiles[profileId];
    const sourcePhotos = p.galleryPhotos?.length
      ? p.galleryPhotos
      : p.photos ?? [];
    const approved = photosHidden
      ? []
      : sourcePhotos.filter((ph) => ph.moderationStatus === 'APPROVED');
    return {
      ...p,
      coverPhotoUrl: photosHidden ? undefined : p.coverPhotoUrl,
      avatarUrl: photosHidden ? undefined : p.avatarUrl,
      galleryPhotos: approved,
      photos: approved,
      photoUrls: approved.map((ph) => ph.url),
    };
  }
  const fixture = BD_DEV_FIXTURES.find(
    (f) => f.profile.profileId === profileId
  );
  if (!fixture) return null;
  if (!photosHidden) return fixture.profile;
  return {
    ...fixture.profile,
    coverPhotoUrl: undefined,
    avatarUrl: undefined,
    galleryPhotos: [],
    photos: [],
    photoUrls: [],
  };
}

function deterministicMatchId(profileIdA: string, profileIdB: string): string {
  const [first, second] = [profileIdA, profileIdB].sort();
  return `m_${first}__${second}`;
}

function toQueueTicketDto(stored: StoredQueueTicket): AnonymousQueueTicketDTO {
  return {
    ticketId: stored.ticketId,
    status: stored.status,
    preferences: stored.preferences,
    queuedAtIso: stored.queuedAtIso,
    expiresAtIso: stored.expiresAtIso,
    matchedSessionId: stored.matchedSessionId,
  };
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

/**
 * Builds AnonymousSessionDTO with strict privacy isolation:
 * Peer identity (profile, matchId, city, photos, name) MUST remain undefined
 * unless status === 'REVEALED' and revealState === 'MUTUAL_ACCEPTED'.
 */
function toSessionDto(
  stored: StoredAnonymousSession,
  viewerProfileId: string,
  serverNowMs: number
): { dto: AnonymousSessionDTO; mutated: boolean } {
  const isA = stored.participantAProfileId === viewerProfileId;
  const isB = stored.participantBProfileId === viewerProfileId;
  if (!isA && !isB) {
    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'You are not a participant in this session.'
    );
  }

  let revealState: AnonymousRevealState = 'NONE';
  if (
    stored.status === 'REVEALED' &&
    stored.revealRequestedByA &&
    stored.revealRequestedByB &&
    !stored.revealDeclinedBy
  ) {
    revealState = 'MUTUAL_ACCEPTED';
  } else if (stored.revealDeclinedBy) {
    revealState = 'DECLINED';
  } else if (
    (isA && stored.revealRequestedByA) ||
    (isB && stored.revealRequestedByB)
  ) {
    revealState = 'SELF_REQUESTED';
  } else if (
    (isA && stored.revealRequestedByB) ||
    (isB && stored.revealRequestedByA)
  ) {
    revealState = 'PEER_REQUESTED';
  }

  const dto: AnonymousSessionDTO = {
    sessionId: stored.sessionId,
    selfAlias: isA ? 'Participant A' : 'Participant B',
    peerAlias: isA ? 'Participant B' : 'Participant A',
    status: stored.status,
    revealState,
    startedAtIso: stored.startedAtIso,
    endedAtIso: stored.endedAtIso,
    reportedAtIso: stored.reportedAtIso,
    lockedForReview: Boolean(stored.lockedForReview),
    matched: Boolean(stored.matched || stored.status === 'REVEALED'),
    serverNowIso: new Date(serverNowMs).toISOString(),
    sharedInterests: stored.sharedInterests ?? [],
  };

  if (stored.status === 'REVEALED' && revealState === 'MUTUAL_ACCEPTED') {
    const peerProfileId = isA
      ? stored.participantBProfileId
      : stored.participantAProfileId;
    const resolvedPeer = resolvePublicProfileById(peerProfileId);
    if (stored.revealedMatchId && resolvedPeer) {
      dto.revealedMatchId = stored.revealedMatchId;
      // Match Chats converted from Anonymous keep photos hidden until each participant toggles theirs ON
      dto.revealedPeerProfile = stripPhotos(resolvedPeer);
    }
  }

  return { dto, mutated: false };
}

/**
 * Local mock implementation of SessionRepository.
 * Supports both cross-tab localStorage atomic pairing and single-tab preview
 * verification for 5-minute match conversion, decline, simultaneous reveal race, and reporting.
 */
export class MockSessionAdapter implements SessionRepository {
  private ticketListeners = new Map<
    string,
    Set<(ticket: AnonymousQueueTicketDTO) => void>
  >();
  private sessionListeners = new Map<
    string,
    Set<(session: AnonymousSessionDTO) => void>
  >();
  private storageListenerAttached = false;

  private ensureStorageSync(): void {
    if (this.storageListenerAttached || typeof window === 'undefined') return;
    this.storageListenerAttached = true;
    window.addEventListener('storage', (event) => {
      if (event.key === QUEUES_KEY) {
        const queues = readQueues();
        for (const [ticketId, listeners] of this.ticketListeners.entries()) {
          const ticket = queues[ticketId];
          if (ticket) {
            const dto = toQueueTicketDto(ticket);
            listeners.forEach((fn) => fn(dto));
          }
        }
      }
      if (event.key === SESSIONS_KEY) {
        try {
          const { profileId } = getViewerContext();
          const sessions = readSessions();
          const nowMs = Date.now();
          for (const [sessionId, listeners] of this.sessionListeners.entries()) {
            const stored = sessions[sessionId];
            if (stored) {
              const { dto } = toSessionDto({ ...stored }, profileId, nowMs);
              listeners.forEach((fn) => fn(dto));
            }
          }
        } catch {
          // Ignore if signed out in another tab
        }
      }
    });
  }

  private emitTicketUpdate(ticket: StoredQueueTicket): void {
    const listeners = this.ticketListeners.get(ticket.ticketId);
    if (!listeners) return;
    const dto = toQueueTicketDto(ticket);
    listeners.forEach((fn) => fn(dto));
  }

  private emitSessionUpdate(
    stored: StoredAnonymousSession,
    viewerProfileId: string,
    serverNowMs: number
  ): void {
    const listeners = this.sessionListeners.get(stored.sessionId);
    if (!listeners) return;
    const { dto } = toSessionDto(stored, viewerProfileId, serverNowMs);
    listeners.forEach((fn) => fn(dto));
  }

  private commitMutualReveal(
    stored: StoredAnonymousSession,
    serverNowIso: string,
    callerProfileId: string
  ): StoredAnonymousSession {
    if (stored.status === 'REVEALED' && stored.revealedMatchId) {
      return stored;
    }

    const matchId = deterministicMatchId(
      stored.participantAProfileId,
      stored.participantBProfileId
    );
    const profileA = resolvePublicProfileById(stored.participantAProfileId);
    const profileB = resolvePublicProfileById(stored.participantBProfileId);

    if (!profileA || !profileB) {
      throw new DomainError(
        DomainErrorCode.NOT_FOUND,
        'Participant profile is unavailable.'
      );
    }

    const rawMatches = window.localStorage.getItem(MATCHES_KEY);
    const matches = rawMatches
      ? (JSON.parse(rawMatches) as Record<string, StoredMatchRecord>)
      : {};

    // Carry anonymous messages over into the persistent Match Chat thread (idempotent)
    let lastPreview: string | undefined;
    let lastAtIso: string | undefined;
    try {
      const rawAnonMsgs = window.localStorage.getItem(ANON_MESSAGES_KEY);
      const anonMsgsMap = rawAnonMsgs
        ? (JSON.parse(rawAnonMsgs) as Record<
            string,
            Array<{
              messageId: string;
              clientMessageId?: string;
              senderProfileId: string;
              body: string;
              sentAtIso: string;
            }>
          >)
        : {};
      const anonThread = anonMsgsMap[stored.sessionId] ?? [];

      const rawMatchMsgs = window.localStorage.getItem(MESSAGES_KEY);
      const matchMsgsMap = rawMatchMsgs
        ? (JSON.parse(rawMatchMsgs) as Record<
            string,
            Array<{
              messageId: string;
              clientMessageId?: string;
              matchId: string;
              senderProfileId: string;
              body: string;
              sentAtIso: string;
            }>
          >)
        : {};

      const existingThread = matchMsgsMap[matchId] ?? [];
      if (anonThread.length > 0 && existingThread.length === 0) {
        const carried = anonThread.map((msg) => ({
          messageId: `msg_${msg.messageId}`,
          clientMessageId: msg.clientMessageId,
          matchId,
          senderProfileId: msg.senderProfileId,
          body: msg.body,
          sentAtIso: msg.sentAtIso,
        }));
        matchMsgsMap[matchId] = carried;
        window.localStorage.setItem(MESSAGES_KEY, JSON.stringify(matchMsgsMap));
      }

      const activeThread = matchMsgsMap[matchId] ?? [];
      const latest = activeThread[activeThread.length - 1];
      if (latest) {
        lastPreview =
          latest.body.length > 72
            ? `${latest.body.slice(0, 72)}...`
            : latest.body;
        lastAtIso = latest.sentAtIso;
      }
    } catch {
      // Non-fatal carry-over fallback
    }

    // Deterministic match key prevents duplicate matches on simultaneous reveal race
    if (!matches[matchId]) {
      const peerForCaller =
        callerProfileId === stored.participantAProfileId ? profileB : profileA;
      const sharedInterests =
        stored.sharedInterests && stored.sharedInterests.length > 0
          ? stored.sharedInterests
          : profileA.interests.filter((tag) => profileB.interests.includes(tag));
      const sharedCity =
        profileA.city === profileB.city ? profileA.city : null;
      matches[matchId] = {
        matchId,
        peerProfile: stripPhotos(peerForCaller),
        source: 'ANONYMOUS_REVEAL',
        matchedAtIso: serverNowIso,
        lastMessagePreview: lastPreview,
        lastMessageAtIso: lastAtIso,
        unreadCount: 0,
        sharedInterests,
        sharedCity,
        myPhotoVisible: false,
        peerPhotoVisible: false,
        participantAProfileId: stored.participantAProfileId,
        participantBProfileId: stored.participantBProfileId,
        photoVisibleByProfileId: {
          [stored.participantAProfileId]: false,
          [stored.participantBProfileId]: false,
        },
      };
      window.localStorage.setItem(MATCHES_KEY, JSON.stringify(matches));
    }

    stored.status = 'REVEALED';
    stored.matched = true;
    stored.revealedMatchId = matchId;
    stored.revealLockVersion += 1;
    stored.endedAtIso = serverNowIso;
    return stored;
  }

  async getQueuePreferences(): Promise<AnonymousQueuePreferencesDTO> {
    const { uid } = getViewerContext();
    const allAnonPrefs = readAllAnonPrefs();
    if (allAnonPrefs[uid]) return allAnonPrefs[uid];

    try {
      const rawDiscovery = window.localStorage.getItem(DISCOVERY_PREFS_KEY);
      const allDiscovery = rawDiscovery
        ? (JSON.parse(rawDiscovery) as Record<string, DiscoveryPreferencesDTO>)
        : {};
      const d = allDiscovery[uid];
      if (d) {
        return {
          interestedIn: d.interestedIn,
          minAge: d.minAge,
          maxAge: d.maxAge,
          language: 'both',
        };
      }
    } catch {
      // Ignore fallback error
    }

    return {
      interestedIn: 'EVERYONE',
      minAge: 18,
      maxAge: 35,
      language: 'both',
    };
  }

  async updateQueuePreferences(
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO> {
    const validated = validateAnonymousQueuePreferences(prefs);
    const { uid } = getViewerContext();
    const all = readAllAnonPrefs();
    all[uid] = validated;
    writeAllAnonPrefs(all);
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
    const { uid, profileId, profile } = getViewerContext();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Prevent holding multiple simultaneous active anonymous sessions
    const sessions = readSessions();
    for (const s of Object.values(sessions)) {
      const isParticipant =
        s.participantAProfileId === profileId ||
        s.participantBProfileId === profileId;
      if (!isParticipant) continue;
      if (s.status === 'ACTIVE') {
        throw new DomainError(
          DomainErrorCode.DUPLICATE_ACTION,
          'You already have an active anonymous session.'
        );
      }
    }

    const queuePrefs = prefs
      ? await this.updateQueuePreferences(prefs)
      : await this.getQueuePreferences();

    const queues = readQueues();
    const blockedIds = readBlockedProfileIds();

    // Cancel any stale active queue tickets belonging to this viewer
    for (const t of Object.values(queues)) {
      if (t.profileId === profileId && t.status === 'QUEUED') {
        t.status = 'CANCELLED';
      }
    }

    const modMap = readModerationStateMap();

    // Attempt atomic pairing with another real queued local user first
    const compatiblePeerTicket = Object.values(queues).find((candidate) => {
      if (candidate.status !== 'QUEUED') return false;
      if (candidate.profileId === profileId) return false;
      if (nowMs >= Date.parse(candidate.expiresAtIso)) return false;
      if (blockedIds.has(candidate.profileId)) return false;
      if (modMap[candidate.profileId]?.suspended) return false;
      const candidateProfile = resolvePublicProfileById(candidate.profileId);
      if (
        !candidateProfile ||
        !candidateProfile.visibilitySettings.anonymousQueueEnabled
      ) {
        return false;
      }
      return areMutuallyCompatible(
        profile,
        queuePrefs,
        candidateProfile,
        candidate.preferences
      );
    });

    const ticketId = `qt_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    if (compatiblePeerTicket) {
      const sessionId = `anon_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

      const peerProfile = resolvePublicProfileById(
        compatiblePeerTicket.profileId
      );
      const sharedInterests = peerProfile
        ? profile.interests.filter((tag) => peerProfile.interests.includes(tag))
        : [];
      const newSession: StoredAnonymousSession = {
        sessionId,
        participantAProfileId: compatiblePeerTicket.profileId,
        participantBProfileId: profileId,
        participantBIsFixture: false,
        status: 'ACTIVE',
        startedAtIso: nowIso,
        sharedInterests,
        revealRequestedByA: false,
        revealRequestedByB: false,
        revealLockVersion: 0,
      };
      sessions[sessionId] = newSession;
      writeSessions(sessions);

      compatiblePeerTicket.status = 'MATCHED';
      compatiblePeerTicket.matchedSessionId = sessionId;
      queues[compatiblePeerTicket.ticketId] = compatiblePeerTicket;

      const viewerTicket: StoredQueueTicket = {
        ticketId,
        uid,
        profileId,
        preferences: queuePrefs,
        status: 'MATCHED',
        queuedAtIso: nowIso,
        expiresAtIso: new Date(nowMs + QUEUE_TICKET_TTL_MS).toISOString(),
        matchedSessionId: sessionId,
      };
      queues[ticketId] = viewerTicket;
      writeQueues(queues);

      this.emitTicketUpdate(compatiblePeerTicket);
      return toQueueTicketDto(viewerTicket);
    }

    const viewerTicket: StoredQueueTicket = {
      ticketId,
      uid,
      profileId,
      preferences: queuePrefs,
      status: 'QUEUED',
      queuedAtIso: nowIso,
      expiresAtIso: new Date(nowMs + QUEUE_TICKET_TTL_MS).toISOString(),
    };
    queues[ticketId] = viewerTicket;
    writeQueues(queues);
    return toQueueTicketDto(viewerTicket);
  }

  async leaveQueue(ticketId: string): Promise<void> {
    const { profileId } = getViewerContext();
    const queues = readQueues();
    const ticket = queues[ticketId];
    if (!ticket || ticket.profileId !== profileId) return;
    if (ticket.status === 'QUEUED') {
      ticket.status = 'CANCELLED';
      queues[ticketId] = ticket;
      writeQueues(queues);
      this.emitTicketUpdate(ticket);
    }
  }

  async getActiveQueueTicket(): Promise<AnonymousQueueTicketDTO | null> {
    const { profileId } = getViewerContext();
    const queues = readQueues();
    const nowMs = Date.now();
    let mutated = false;
    let active: StoredQueueTicket | null = null;

    for (const t of Object.values(queues)) {
      if (t.profileId !== profileId || t.status !== 'QUEUED') continue;
      if (nowMs >= Date.parse(t.expiresAtIso)) {
        t.status = 'EXPIRED';
        mutated = true;
      } else if (
        !active ||
        Date.parse(t.queuedAtIso) > Date.parse(active.queuedAtIso)
      ) {
        active = t;
      }
    }

    if (mutated) writeQueues(queues);
    return active ? toQueueTicketDto(active) : null;
  }

  subscribeQueueTicket(
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    let set = this.ticketListeners.get(ticketId);
    if (!set) {
      set = new Set();
      this.ticketListeners.set(ticketId, set);
    }
    set.add(listener);
    return () => {
      const target = this.ticketListeners.get(ticketId);
      target?.delete(listener);
      if (target && target.size === 0) {
        this.ticketListeners.delete(ticketId);
      }
    };
  }

  async getActiveSession(): Promise<AnonymousSessionDTO | null> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const blockedIds = readBlockedProfileIds();
    const nowMs = Date.now();
    let mutated = false;

    const list = Object.values(sessions)
      .filter(
        (s) =>
          s.participantAProfileId === profileId ||
          s.participantBProfileId === profileId
      )
      .sort(
        (a, b) => Date.parse(b.startedAtIso) - Date.parse(a.startedAtIso)
      );

    for (const s of list) {
      const peerId =
        s.participantAProfileId === profileId
          ? s.participantBProfileId
          : s.participantAProfileId;
      if (blockedIds.has(peerId)) continue;

      if (s.status === 'ACTIVE') {
        const res = toSessionDto(s, profileId, nowMs);
        if (res.mutated) mutated = true;
        if (res.dto.status === 'ACTIVE') {
          if (mutated) writeSessions(sessions);
          return res.dto;
        }
      }
    }

    if (mutated) writeSessions(sessions);
    return null;
  }

  async getSessionById(sessionId: string): Promise<AnonymousSessionDTO | null> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) return null;
    const { dto, mutated } = toSessionDto(stored, profileId, Date.now());
    if (mutated) writeSessions(sessions);
    return dto;
  }

  subscribeSession(
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    let set = this.sessionListeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.sessionListeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      const target = this.sessionListeners.get(sessionId);
      target?.delete(listener);
      if (target && target.size === 0) {
        this.sessionListeners.delete(sessionId);
      }
    };
  }

  async requestReveal(sessionId: string): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }

    const isA = stored.participantAProfileId === profileId;
    const isB = stored.participantBProfileId === profileId;
    if (!isA && !isB) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (stored.status !== 'ACTIVE' || stored.revealDeclinedBy) {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This anonymous session is no longer active.'
      );
    }

    if (isA) stored.revealRequestedByA = true;
    if (isB) stored.revealRequestedByB = true;

    if (stored.revealRequestedByA && stored.revealRequestedByB) {
      this.commitMutualReveal(stored, nowIso, profileId);
    }

    sessions[sessionId] = stored;
    writeSessions(sessions);
    this.emitSessionUpdate(stored, profileId, nowMs);
    return toSessionDto(stored, profileId, nowMs).dto;
  }

  async respondToReveal(
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }

    const isA = stored.participantAProfileId === profileId;
    const isB = stored.participantBProfileId === profileId;
    if (!isA && !isB) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (stored.status !== 'ACTIVE' || stored.revealDeclinedBy) {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'This anonymous session has already ended.'
      );
    }

    if (!accept) {
      // "Not now" dismisses the pending match chat request while keeping unlimited anonymous chat active
      stored.revealRequestedByA = false;
      stored.revealRequestedByB = false;
      sessions[sessionId] = stored;
      writeSessions(sessions);
      this.emitSessionUpdate(stored, profileId, nowMs);
      return toSessionDto(stored, profileId, nowMs).dto;
    }

    if (isA) stored.revealRequestedByA = true;
    if (isB) stored.revealRequestedByB = true;

    if (stored.revealRequestedByA && stored.revealRequestedByB) {
      this.commitMutualReveal(stored, nowIso, profileId);
    }

    sessions[sessionId] = stored;
    writeSessions(sessions);
    this.emitSessionUpdate(stored, profileId, nowMs);
    return toSessionDto(stored, profileId, nowMs).dto;
  }

  async endSession(sessionId: string): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }
    const isParticipant =
      stored.participantAProfileId === profileId ||
      stored.participantBProfileId === profileId;
    if (!isParticipant) {
      throw new DomainError(DomainErrorCode.FORBIDDEN, 'Access denied.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (stored.status === 'ACTIVE') {
      const isReported =
        Boolean(stored.lockedForReview) || Boolean(stored.reportedAtIso);
      stored.status = isReported ? 'REPORTED' : 'ENDED';
      stored.endedAtIso = stored.endedAtIso ?? nowIso;
      stored.matched = false;
      sessions[sessionId] = stored;
      writeSessions(sessions);

      // Auto-delete all messages immediately on non-match UNLESS reported for review
      if (!isReported) {
        deleteAnonymousSessionMessages(sessionId);
      }

      this.emitSessionUpdate(stored, profileId, nowMs);
    } else if (
      stored.status === 'ENDED' &&
      !stored.matched &&
      !stored.lockedForReview
    ) {
      deleteAnonymousSessionMessages(sessionId);
    }

    return toSessionDto(stored, profileId, nowMs).dto;
  }

  /**
   * MOCK MODE ONLY:
   * Pairs a waiting ticket with a strictly compatible local BD fixture
   * (honoring gender, age range, language, anonymousQueueEnabled, and bidirectional blocks).
   * Returns null if no compatible fixture exists (preserving strict compatibility).
   */
  async pairTicketWithPreviewPeer(
    ticketId: string
  ): Promise<AnonymousQueueTicketDTO | null> {
    const { profileId, profile } = getViewerContext();
    const queues = readQueues();
    const ticket = queues[ticketId];
    if (!ticket || ticket.profileId !== profileId) return null;
    if (ticket.status !== 'QUEUED') return toQueueTicketDto(ticket);

    const blockedIds = readBlockedProfileIds();
    const modMap = readModerationStateMap();
    const compatibleFixture = BD_DEV_FIXTURES.find((fx) => {
      if (fx.accountStatus !== 'ACTIVE') return false;
      if (modMap[fx.profile.profileId]?.suspended) return false;
      if (fx.blocksViewer) return false;
      if (blockedIds.has(fx.profile.profileId)) return false;
      if (!fx.profile.visibilitySettings.anonymousQueueEnabled) return false;
      const candidatePrefs: AnonymousQueuePreferencesDTO = {
        interestedIn: fx.profile.interestedIn,
        minAge: 18,
        maxAge: 60,
        language: 'both',
      };
      return areMutuallyCompatible(
        profile,
        ticket.preferences,
        fx.profile,
        candidatePrefs
      );
    });

    if (!compatibleFixture) {
      return null;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const sessionId = `anon_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    const sharedInterests = profile.interests.filter((tag) =>
      compatibleFixture.profile.interests.includes(tag)
    );
    const sessions = readSessions();
    sessions[sessionId] = {
      sessionId,
      participantAProfileId: profileId,
      participantBProfileId: compatibleFixture.profile.profileId,
      participantBIsFixture: true,
      status: 'ACTIVE',
      startedAtIso: nowIso,
      sharedInterests,
      revealRequestedByA: false,
      revealRequestedByB: false,
      revealLockVersion: 0,
    };
    writeSessions(sessions);

    ticket.status = 'MATCHED';
    ticket.matchedSessionId = sessionId;
    queues[ticketId] = ticket;
    writeQueues(queues);

    // Seed an opening line from Participant B using only alias (no identity leak)
    try {
      const rawMsgs = window.localStorage.getItem(ANON_MESSAGES_KEY);
      const msgsMap = rawMsgs
        ? (JSON.parse(rawMsgs) as Record<string, unknown[]>)
        : {};
      msgsMap[sessionId] = [
        {
          messageId: `amsg_${nowMs.toString(36)}_init`,
          sessionId,
          senderProfileId: compatibleFixture.profile.profileId,
          senderAlias: 'Participant B',
          body: 'Hello! Glad our preferences matched for a calm anonymous text chat.',
          sentAtIso: nowIso,
        },
      ];
      window.localStorage.setItem(ANON_MESSAGES_KEY, JSON.stringify(msgsMap));
    } catch {
      // Ignore message seed error
    }

    const dto = toQueueTicketDto(ticket);
    this.emitTicketUpdate(ticket);
    return dto;
  }

  /**
   * MOCK MODE ONLY: Simulates peer requesting reveal so QA can verify Accept/Decline.
   */
  async previewSimulatePeerRevealRequest(
    sessionId: string
  ): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }
    const nowMs = Date.now();
    if (stored.status !== 'ACTIVE') {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'Session is no longer active.'
      );
    }

    const isA = stored.participantAProfileId === profileId;
    if (isA) stored.revealRequestedByB = true;
    else stored.revealRequestedByA = true;

    if (stored.revealRequestedByA && stored.revealRequestedByB) {
      this.commitMutualReveal(stored, new Date(nowMs).toISOString(), profileId);
    }

    sessions[sessionId] = stored;
    writeSessions(sessions);
    this.emitSessionUpdate(stored, profileId, nowMs);
    return toSessionDto(stored, profileId, nowMs).dto;
  }

  /**
   * MOCK MODE ONLY: Simulates peer declining reveal -> immediate lock & zero identity leak.
   */
  async previewSimulatePeerDecline(
    sessionId: string
  ): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }
    const nowMs = Date.now();
    if (stored.status !== 'ACTIVE') {
      return toSessionDto(stored, profileId, nowMs).dto;
    }

    const peerId =
      stored.participantAProfileId === profileId
        ? stored.participantBProfileId
        : stored.participantAProfileId;

    const isReported =
      Boolean(stored.lockedForReview) || Boolean(stored.reportedAtIso);
    stored.revealDeclinedBy = peerId;
    stored.status = isReported ? 'REPORTED' : 'ENDED';
    stored.matched = false;
    stored.endedAtIso = new Date(nowMs).toISOString();
    sessions[sessionId] = stored;
    writeSessions(sessions);

    if (!isReported) {
      deleteAnonymousSessionMessages(sessionId);
    }

    this.emitSessionUpdate(stored, profileId, nowMs);
    return toSessionDto(stored, profileId, nowMs).dto;
  }

  /**
   * MOCK MODE ONLY: Runs concurrent self + peer reveal commits to verify
   * atomic race protection and deterministic single-match creation.
   */
  async previewSimulateSimultaneousRevealRace(
    sessionId: string
  ): Promise<AnonymousSessionDTO> {
    const [selfRes, peerRes] = await Promise.all([
      this.requestReveal(sessionId),
      this.previewSimulatePeerRevealRequest(sessionId),
    ]);
    return peerRes.status === 'REVEALED' ? peerRes : selfRes;
  }

  /**
   * MOCK MODE ONLY: Moves startedAtIso backward by MATCH_PROMPT_DELAY_MS
   * so QA can verify the 5-minute "Make a match chat" prompt immediately.
   */
  async previewFastForwardElapsed(
    sessionId: string,
    elapsedMs = MATCH_PROMPT_DELAY_MS
  ): Promise<AnonymousSessionDTO> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }
    const nowMs = Date.now();
    stored.startedAtIso = new Date(
      nowMs - Math.max(0, elapsedMs + 2000)
    ).toISOString();
    sessions[sessionId] = stored;
    writeSessions(sessions);
    this.emitSessionUpdate(stored, profileId, nowMs);
    return toSessionDto(stored, profileId, nowMs).dto;
  }

  /**
   * MOCK MODE ONLY: Appends a peer message using only peerAlias so QA can
   * verify two-way aliased chat without external backend sockets.
   */
  async previewSimulatePeerMessage(sessionId: string): Promise<void> {
    const { profileId } = getViewerContext();
    const sessions = readSessions();
    const stored = sessions[sessionId];
    if (!stored) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Session not found.');
    }
    const nowMs = Date.now();
    if (stored.status !== 'ACTIVE') {
      throw new DomainError(
        DomainErrorCode.SESSION_ALREADY_ENDED,
        'Session is no longer active.'
      );
    }

    const isA = stored.participantAProfileId === profileId;
    const peerProfileId = isA
      ? stored.participantBProfileId
      : stored.participantAProfileId;
    const peerAlias = isA ? 'Participant B' : 'Participant A';

    const replies = [
      'That sounds great — I usually unwind with a cup of cha and an acoustic playlist.',
      'I appreciate how calm a text-only chat feels without photos up front.',
      'If our conversation keeps flowing like this, I would be happy to make this a match chat.',
    ];

    const rawMsgs = window.localStorage.getItem(ANON_MESSAGES_KEY);
    const msgsMap = rawMsgs
      ? (JSON.parse(rawMsgs) as Record<string, unknown[]>)
      : {};
    const existing = msgsMap[sessionId] ?? [];
    const replyBody = replies[existing.length % replies.length];

    msgsMap[sessionId] = [
      ...existing,
      {
        messageId: `amsg_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        sessionId,
        senderProfileId: peerProfileId,
        senderAlias: peerAlias,
        body: replyBody,
        sentAtIso: new Date(nowMs).toISOString(),
      },
    ];
    window.localStorage.setItem(ANON_MESSAGES_KEY, JSON.stringify(msgsMap));
  }
}
