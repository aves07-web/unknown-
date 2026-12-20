import {
  DomainError,
  DomainErrorCode,
  MatchDTO,
  PagedResult,
} from '../../domain';
import { MatchRepository, UnsubscribeFn } from '../contracts';

export interface FirebaseMatchBridge {
  getCurrentUid(): string | null;
  listMatches(
    uid: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>>;
  getMatchById(uid: string, matchId: string): Promise<MatchDTO>;
  setMatchPhotoVisibility(
    uid: string,
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO>;
  unmatch(uid: string, matchId: string): Promise<void>;
  subscribeMatches(
    uid: string,
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn;
}

export class FirebaseMatchAdapter implements MatchRepository {
  private readonly bridge: FirebaseMatchBridge | null;

  constructor(bridge: FirebaseMatchBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): FirebaseMatchBridge {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Match bridge is not linked yet. Configure in Stage 10 or use mock mode.'
      );
    }
    return this.bridge;
  }

  async listMatches(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.listMatches(uid, cursor, Math.min(Math.max(1, limit), 20));
  }

  async getMatchById(matchId: string): Promise<MatchDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.getMatchById(uid, matchId);
  }

  async setMatchPhotoVisibility(
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.setMatchPhotoVisibility(uid, matchId, visible);
  }

  async unmatch(matchId: string): Promise<void> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return;
    await bridge.unmatch(uid, matchId);
  }

  subscribeMatchUpdates(
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn {
    if (!this.bridge) return () => {};
    const uid = this.bridge.getCurrentUid();
    if (!uid) return () => {};
    return this.bridge.subscribeMatches(uid, listener);
  }
}
