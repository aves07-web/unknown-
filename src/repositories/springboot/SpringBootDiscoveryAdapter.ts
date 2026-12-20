import {
  DiscoveryCardDTO,
  DiscoveryLikeQuotaDTO,
  LikeResultDTO,
  PagedResult,
} from '../../domain';
import { DiscoveryRepository } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

const MAX_DISCOVERY_BATCH = 15;

export class SpringBootDiscoveryAdapter implements DiscoveryRepository {
  private readonly client: SpringBootClient;
  private cachedBatch: {
    cursor: string | null;
    result: PagedResult<DiscoveryCardDTO>;
    fetchedAtMs: number;
  } | null = null;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async fetchDiscoveryBatch(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<DiscoveryCardDTO>> {
    const boundedLimit = Math.min(Math.max(1, limit), MAX_DISCOVERY_BATCH);
    if (
      this.cachedBatch &&
      this.cachedBatch.cursor === cursor &&
      Date.now() - this.cachedBatch.fetchedAtMs < 20_000
    ) {
      return this.cachedBatch.result;
    }

    const params = new URLSearchParams({ limit: String(boundedLimit) });
    if (cursor) {
      params.set('cursor', cursor);
    }

    const result = await this.client.request<PagedResult<DiscoveryCardDTO>>(
      `/api/v1/discovery/feed?${params.toString()}`,
      { method: 'GET' }
    );
    this.cachedBatch = {
      cursor,
      result,
      fetchedAtMs: Date.now(),
    };
    return result;
  }

  async getDailyLikeQuota(): Promise<DiscoveryLikeQuotaDTO> {
    return this.client.request<DiscoveryLikeQuotaDTO>(
      '/api/v1/discovery/likes/quota',
      { method: 'GET' }
    );
  }

  async sendLike(targetProfileId: string): Promise<LikeResultDTO> {
    this.cachedBatch = null;
    return this.client.request<LikeResultDTO>('/api/v1/discovery/likes', {
      method: 'POST',
      body: JSON.stringify({ targetProfileId }),
    });
  }

  async passProfile(targetProfileId: string): Promise<void> {
    this.cachedBatch = null;
    await this.client.request<void>('/api/v1/discovery/passes', {
      method: 'POST',
      body: JSON.stringify({ targetProfileId }),
    });
  }
}
