import {
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousSessionDTO,
  validateAnonymousQueuePreferences,
} from '../../domain';
import { SessionRepository, UnsubscribeFn } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

export class SpringBootSessionAdapter implements SessionRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async getQueuePreferences(): Promise<AnonymousQueuePreferencesDTO> {
    return this.client.request<AnonymousQueuePreferencesDTO>(
      '/api/v1/anonymous/preferences',
      { method: 'GET' }
    );
  }

  async updateQueuePreferences(
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO> {
    const validated = validateAnonymousQueuePreferences(prefs);
    return this.client.request<AnonymousQueuePreferencesDTO>(
      '/api/v1/anonymous/preferences',
      {
        method: 'PUT',
        body: JSON.stringify(validated),
      }
    );
  }

  async enterQueue(
    prefs?: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueueTicketDTO> {
    const validated = prefs
      ? validateAnonymousQueuePreferences(prefs)
      : undefined;
    return this.client.request<AnonymousQueueTicketDTO>(
      '/api/v1/anonymous/queue',
      {
        method: 'POST',
        body: JSON.stringify(validated ?? {}),
      }
    );
  }

  async leaveQueue(ticketId: string): Promise<void> {
    await this.client.request<void>(
      `/api/v1/anonymous/queue/${encodeURIComponent(ticketId)}`,
      { method: 'DELETE' }
    );
  }

  async getActiveQueueTicket(): Promise<AnonymousQueueTicketDTO | null> {
    return this.client.request<AnonymousQueueTicketDTO | null>(
      '/api/v1/anonymous/queue/active',
      { method: 'GET' }
    );
  }

  subscribeQueueTicket(
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn {
    const unsubStomp = this.client.subscribeStompTopic<AnonymousQueueTicketDTO>(
      `/topic/anonymous.queue.${ticketId}`,
      listener
    );
    const timer = setInterval(() => {
      void this.getActiveQueueTicket()
        .then((ticket) => {
          if (ticket && ticket.ticketId === ticketId) {
            listener(ticket);
          }
        })
        .catch(() => {});
    }, 3500);

    return () => {
      clearInterval(timer);
      unsubStomp();
    };
  }

  async getActiveSession(): Promise<AnonymousSessionDTO | null> {
    return this.client.request<AnonymousSessionDTO | null>(
      '/api/v1/anonymous/sessions/active',
      { method: 'GET' }
    );
  }

  async getSessionById(sessionId: string): Promise<AnonymousSessionDTO | null> {
    return this.client.request<AnonymousSessionDTO | null>(
      `/api/v1/anonymous/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'GET' }
    );
  }

  subscribeSession(
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn {
    const unsubStomp = this.client.subscribeStompTopic<AnonymousSessionDTO>(
      `/topic/anonymous.session.${sessionId}`,
      listener
    );
    const timer = setInterval(() => {
      void this.getSessionById(sessionId)
        .then((session) => {
          if (session) listener(session);
        })
        .catch(() => {});
    }, 4000);

    return () => {
      clearInterval(timer);
      unsubStomp();
    };
  }

  async requestReveal(sessionId: string): Promise<AnonymousSessionDTO> {
    return this.client.request<AnonymousSessionDTO>(
      `/api/v1/anonymous/sessions/${encodeURIComponent(sessionId)}/reveal-request`,
      { method: 'POST' }
    );
  }

  async respondToReveal(
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO> {
    return this.client.request<AnonymousSessionDTO>(
      `/api/v1/anonymous/sessions/${encodeURIComponent(sessionId)}/reveal-response`,
      {
        method: 'POST',
        body: JSON.stringify({ accept }),
      }
    );
  }

  async endSession(sessionId: string): Promise<AnonymousSessionDTO> {
    return this.client.request<AnonymousSessionDTO>(
      `/api/v1/anonymous/sessions/${encodeURIComponent(sessionId)}/end`,
      { method: 'POST' }
    );
  }
}
