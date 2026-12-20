import {
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  DomainError,
  DomainErrorCode,
  LikeResultDTO,
  PagedResult,
} from '../../domain';
import { DiscoveryRepository } from '../contracts';

export interface FirebaseDiscoveryBridge {
  getCurrentUid(): string | null;
  fetchEligibleDiscoveryBatch(
    uid: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>>;
  getDailyLikeQuota(uid: string): Promise<DiscoveryLikeQuotaDTO>;
  sendDeterministicLike(
    uid: string,
    targetProfileId: string
  ): Promise<LikeResultDTO>;
  recordPass(uid: string, targetProfileId: string): Promise<void>;
}

const MAX_DISCOVERY_BATCH = 15;

export class FirebaseDiscoveryAdapter implements DiscoveryRepository {
  private readonly bridge: FirebaseDiscoveryBridge | null;

  constructor(bridge: FirebaseDiscoveryBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): FirebaseDiscoveryBridge {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Discovery bridge is not linked yet. Configure in Stage 10 or use mock mode.'
      );
    }
    return this.bridge;
  }

  async fetchDiscoveryBatch(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const boundedLimit = Math.min(Math.max(1, limit), MAX_DISCOVERY_BATCH);
    return bridge.fetchEligibleDiscoveryBatch(uid, cursor, boundedLimit);
  }

  async getDailyLikeQuota(): Promise<DiscoveryLikeQuotaDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.getDailyLikeQuota(uid);
  }

  async sendLike(targetProfileId: string): Promise<LikeResultDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.sendDeterministicLike(uid, targetProfileId);
  }

  async passProfile(targetProfileId: string): Promise<void> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return;
    await bridge.recordPass(uid, targetProfileId);
  }
}
