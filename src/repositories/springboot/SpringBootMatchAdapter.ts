import { MatchDTO, PagedResult } from '../../domain';
import { MatchRepository, UnsubscribeFn } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

const MAX_MATCH_PAGE = 20;

export class SpringBootMatchAdapter implements MatchRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async listMatches(
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchDTO>> {
    const bounded = Math.min(Math.max(1, limit), MAX_MATCH_PAGE);
    const params = new URLSearchParams({ limit: String(bounded) });
    if (cursor) {
      params.set('cursor', cursor);
    }
    return this.client.request<PagedResult<MatchDTO>>(
      `/api/v1/matches?${params.toString()}`,
      { method: 'GET' }
    );
  }

  async getMatchById(matchId: string): Promise<MatchDTO> {
    return this.client.request<MatchDTO>(
      `/api/v1/matches/${encodeURIComponent(matchId)}`,
      { method: 'GET' }
    );
  }

  async setMatchPhotoVisibility(
    matchId: string,
    visible: boolean
  ): Promise<MatchDTO> {
    return this.client.request<MatchDTO>(
      `/api/v1/matches/${encodeURIComponent(matchId)}/photo-visibility`,
      {
        method: 'PUT',
        body: JSON.stringify({ visible }),
      }
    );
  }

  async unmatch(matchId: string): Promise<void> {
    await this.client.request<void>(
      `/api/v1/matches/${encodeURIComponent(matchId)}`,
      { method: 'DELETE' }
    );
  }

  subscribeMatchUpdates(
    listener: (matches: MatchDTO[]) => void
  ): UnsubscribeFn {
    const unsubStomp = this.client.subscribeStompTopic<MatchDTO[]>(
      '/topic/matches',
      listener
    );
    const timer = setInterval(() => {
      void this.listMatches(null, MAX_MATCH_PAGE)
        .then((page) => listener(page.items))
        .catch(() => {});
    }, 6000);

    return () => {
      clearInterval(timer);
      unsubStomp();
    };
  }
}
