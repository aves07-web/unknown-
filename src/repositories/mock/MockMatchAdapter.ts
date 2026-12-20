import {
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  MatchDTO,
  PagedResult,
  PrivateIdentityDTO,
  PublicProfileDTO,
} from '../../domain';
import { MatchRepository, UnsubscribeFn } from '../contracts';
import { BD_DEV_FIXTURES } from './devFixtures';
import { readModerationStateMap } from './MockSafetyAdapter';

const MATCHES_KEY = 'unknown_mock_matches_v1';
const BLOCKS_KEY = 'unknown_mock_safety_blocks_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';
const PUBLIC_STORE_KEY = 'unknown_mock_public_profiles_v1';

const MAX_MATCH_PAGE = 20;

export interface StoredMatchRecord extends MatchDTO {
  participantAProfileId?: string;
  participantBProfileId?: string;
  photoVisibleByProfileId?: Record<string, boolean>;
}

function getViewerProfileId(): string {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to view matches.'
    );
  }
  const session = JSON.parse(rawSession) as { uid: string };
  const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
  const records = rawPrivate
    ? (JSON.parse(rawPrivate) as Record<string, { identity: PrivateIdentityDTO }>)
    : {};
  const profileId = records[session.uid]?.identity.publicProfileId;
  if (!profileId) {
    throw new DomainError(
      DomainErrorCode.AGE_VERIFICATION_REQUIRED,
      'Complete 18+ verification first.'
    );
  }
  return profileId;
}

function readBlockedIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(BLOCKS_KEY);
    const list = raw ? (JSON.parse(raw) as BlockEntryDTO[]) : [];
    return new Set(list.map((b) => b.blockId.replace(/^blk_/, '')));
  } catch {
    return new Set();
  }
}

function readMatchesMap(): Record<string, StoredMatchRecord> {
  try {
    const raw = window.localStorage.getItem(MATCHES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredMatchRecord>) : {};
  } catch {
    return {};
  }
}

function writeMatchesMap(map: Record<string, StoredMatchRecord>): void {
  window.localStorage.setItem(MATCHES_KEY, JSON.stringify(map));
}

function resolvePeerId(
  stored: StoredMatchRecord,
  viewerProfileId: string
): string {
  if (stored.participantAProfileId && stored.participantBProfileId) {
    return stored.participantAProfileId === viewerProfileId
      ? stored.participantBProfileId
      : stored.participantAProfileId;
  }
  return stored.peerProfile.profileId;
}

function resolveLivePublicProfile(
  profileId: string,
  fallback: PublicProfileDTO
): PublicProfileDTO {
  try {
    const rawPublic = window.localStorage.getItem(PUBLIC_STORE_KEY);
    const publicMap = rawPublic
      ? (JSON.parse(rawPublic) as Record<string, PublicProfileDTO>)
      : {};
    const localProfile = publicMap[profileId];
    if (localProfile) {
      const sourcePhotos = localProfile.galleryPhotos?.length
        ? localProfile.galleryPhotos
        : localProfile.photos ?? [];
      const approved = sourcePhotos.filter(
        (ph) => ph.moderationStatus === 'APPROVED'
      );
      return {
        ...localProfile,
        galleryPhotos: approved,
        photos: approved,
        photoUrls: approved.map((ph) => ph.url),
      };
    }
  } catch {
    // Fallback to fixture or stored snapshot
  }

  const fixture = BD_DEV_FIXTURES.find(
    (f) => f.profile.profileId === profileId
  );
  if (fixture) {
    const approved = fixture.profile.photos.filter(
      (ph) => ph.moderationStatus === 'APPROVED'
    );
    return {
      ...fixture.profile,
      galleryPhotos: approved,
      photos: approved,
      photoUrls: approved.map((ph) => ph.url),
    };
  }

  return fallback;
}

function stripProfilePhotos(profile: PublicProfileDTO): PublicProfileDTO {
  return {
    ...profile,
    coverPhotoUrl: undefined,
    avatarUrl: undefined,
    galleryPhotos: [],
    photos: [],
    photoUrls: [],
  };
}

function projectMatchForViewer(
  stored: StoredMatchRecord,
  viewerProfileId: string,
  modHidden: boolean
): MatchDTO {
  const peerId = resolvePeerId(stored, viewerProfileId);
  const defaultVisible = stored.source !== 'ANONYMOUS_REVEAL';
  const visibilityMap = stored.photoVisibleByProfileId;

  const myPhotoVisible =
    visibilityMap && viewerProfileId in visibilityMap
      ? Boolean(visibilityMap[viewerProfileId])
      : stored.myPhotoVisible ?? defaultVisible;
  const peerPhotoVisible =
    visibilityMap && peerId in visibilityMap
      ? Boolean(visibilityMap[peerId])
      : stored.peerPhotoVisible ?? defaultVisible;

  const livePeer = resolveLivePublicProfile(peerId, stored.peerProfile);
  const finalPeer =
    !peerPhotoVisible || modHidden ? stripProfilePhotos(livePeer) : livePeer;

  const {
    participantAProfileId: _a,
    participantBProfileId: _b,
    photoVisibleByProfileId: _vis,
    ...baseMatch
  } = stored;

  return {
    ...baseMatch,
    peerProfile: finalPeer,
    myPhotoVisible,
    peerPhotoVisible: peerPhotoVisible && !modHidden,
  };
}

function isParticipant(
  stored: StoredMatchRecord,
  viewerProfileId: string
): boolean {
  if (stored.participantAProfileId && stored.participantBProfileId) {
    return (
      stored.participantAProfileId === viewerProfileId ||
      stored.participantBProfileId === viewerProfileId
    );
  }
  return stored.matchId.includes(viewerProfileId);
}

export class MockMatchAdapter implements MatchRepository {
  private listeners = new Set<(matches: MatchDTO[]) => void>();
  private storageListenerAttached = false;

  private ensureStorageSync(): void {
    if (this.storageListenerAttached || typeof window === 'undefined') return;
    this.storageListenerAttached = true;
    window.addEventListener('storage', (event) => {
      if (event.key === MATCHES_KEY || event.key === BLOCKS_KEY) {
        this.emitCurrentMatches();
      }
    });
  }

  private getSortedViewerMatches(): MatchDTO[] {
    const viewerProfileId = getViewerProfileId();
    const blocked = readBlockedIds();
    const modMap = readModerationStateMap();
    const map = readMatchesMap();

    return Object.values(map)
      .filter((m) => {
        if (!isParticipant(m, viewerProfileId)) return false;
        const peerId = resolvePeerId(m, viewerProfileId);
        return !blocked.has(peerId) && !modMap[peerId]?.suspended;
      })
      .map((m) => {
        const peerId = resolvePeerId(m, viewerProfileId);
        const modHidden = Boolean(modMap[peerId]?.photosHidden);
        return projectMatchForViewer(m, viewerProfileId, modHidden);
      })
      .sort(
        (a, b) =>
          new Date(b.lastMessageAtIso ?? b.matchedAtIso).getTime() -
          new Date(a.lastMessageAtIso ?? a.matchedAtIso).getTime()
      );
  }

  emitCurrentMatches(): void {
    try {
      const list = this.getSortedViewerMatches();
      for (const listener of this.listeners) {
        listener(list);
      }
    } catch {
      for (const listener of this.listeners) {
        listener([]);
      }
    }
  }

  async listMatches(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>> {
    const bounded = Math.min(Math.max(1, limit), MAX_MATCH_PAGE);
    const sorted = this.getSortedViewerMatches();
    const offset = cursor ? Math.max(0, Number(cursor) || 0) : 0;
    const items = sorted.slice(offset, offset + bounded);
    const hasMore = offset + bounded < sorted.length;

    return {
      items,
      nextCursor: hasMore ? String(offset + bounded) : null,
      hasMore,
    };
  }

  async getMatchById(matchId: string): Promise<MatchDTO> {
    const viewerProfileId = getViewerProfileId();
    const blocked = readBlockedIds();
    const modMap = readModerationStateMap();
    const map = readMatchesMap();
    const match = map[matchId];
    if (!match || !isParticipant(match, viewerProfileId)) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    const peerId = resolvePeerId(match, viewerProfileId);
    if (blocked.has(peerId) || modMap[peerId]?.suspended) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    return projectMatchForViewer(
      match,
      viewerProfileId,
      Boolean(modMap[peerId]?.photosHidden)
    );
  }

  async setMatchPhotoVisibility(
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO> {
    const viewerProfileId = getViewerProfileId();
    const blocked = readBlockedIds();
    const modMap = readModerationStateMap();
    const map = readMatchesMap();
    const target = map[matchId];
    if (!target || !isParticipant(target, viewerProfileId)) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    const peerId = resolvePeerId(target, viewerProfileId);
    if (blocked.has(peerId) || modMap[peerId]?.suspended) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }

    const defaultVisible = target.source !== 'ANONYMOUS_REVEAL';
    const existingMap = target.photoVisibleByProfileId ?? {
      [viewerProfileId]: target.myPhotoVisible ?? defaultVisible,
      [peerId]: target.peerPhotoVisible ?? defaultVisible,
    };

    const updated: StoredMatchRecord = {
      ...target,
      participantAProfileId: target.participantAProfileId ?? viewerProfileId,
      participantBProfileId: target.participantBProfileId ?? peerId,
      photoVisibleByProfileId: {
        ...existingMap,
        [viewerProfileId]: visible,
      },
    };

    map[matchId] = updated;
    writeMatchesMap(map);
    this.emitCurrentMatches();

    return projectMatchForViewer(
      updated,
      viewerProfileId,
      Boolean(modMap[peerId]?.photosHidden)
    );
  }

  async previewSimulatePeerPhotoVisibility(
    matchId: string,
    peerVisible: boolean
  ): Promise<MatchDTO> {
    const viewerProfileId = getViewerProfileId();
    const modMap = readModerationStateMap();
    const map = readMatchesMap();
    const target = map[matchId];
    if (!target || !isParticipant(target, viewerProfileId)) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    const peerId = resolvePeerId(target, viewerProfileId);
    const defaultVisible = target.source !== 'ANONYMOUS_REVEAL';
    const existingMap = target.photoVisibleByProfileId ?? {
      [viewerProfileId]: target.myPhotoVisible ?? defaultVisible,
      [peerId]: target.peerPhotoVisible ?? defaultVisible,
    };

    const updated: StoredMatchRecord = {
      ...target,
      participantAProfileId: target.participantAProfileId ?? viewerProfileId,
      participantBProfileId: target.participantBProfileId ?? peerId,
      photoVisibleByProfileId: {
        ...existingMap,
        [peerId]: peerVisible,
      },
    };

    map[matchId] = updated;
    writeMatchesMap(map);
    this.emitCurrentMatches();

    return projectMatchForViewer(
      updated,
      viewerProfileId,
      Boolean(modMap[peerId]?.photosHidden)
    );
  }

  async unmatch(matchId: string): Promise<void> {
    const viewerProfileId = getViewerProfileId();
    const map = readMatchesMap();
    const target = map[matchId];
    if (!target || !isParticipant(target, viewerProfileId)) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Match not found.');
    }
    delete map[matchId];
    writeMatchesMap(map);
    this.emitCurrentMatches();
  }

  subscribeMatchUpdates(
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn {
    this.ensureStorageSync();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
