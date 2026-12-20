import {
  AnonymousMessageDTO,
  AnonymousTextMessageOptions,
  MatchMessageDTO,
  PagedResult,
  validateAnonymousTextOnlyMessage,
  validateChatMessageBody,
} from '../../domain';
import { ChatRepository, UnsubscribeFn } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

const MAX_MESSAGE_PAGE = 25;
const MAX_ANON_MESSAGES = 50;

export class SpringBootChatAdapter implements ChatRepository {
  private readonly client: SpringBootClient;
  private activeMatchUnsub: UnsubscribeFn | null = null;
  private activeAnonUnsub: UnsubscribeFn | null = null;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async listMatchMessages(
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>> {
    const bounded = Math.min(Math.max(1, limit), MAX_MESSAGE_PAGE);
    const params = new URLSearchParams({ limit: String(bounded) });
    if (cursor) {
      params.set('cursor', cursor);
    }
    return this.client.request<PagedResult<MatchMessageDTO>>(
      `/api/v1/chat/matches/${encodeURIComponent(matchId)}/messages?${params.toString()}`,
      { method: 'GET' }
    );
  }

  async sendMatchMessage(
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO> {
    const cleanBody = validateChatMessageBody(body);
    return this.client.request<MatchMessageDTO>(
      `/api/v1/chat/matches/${encodeURIComponent(matchId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          body: cleanBody,
          clientMessageId,
        }),
      }
    );
  }

  async markMatchRead(matchId: string, upToMessageId: string): Promise<void> {
    await this.client.request<void>(
      `/api/v1/chat/matches/${encodeURIComponent(matchId)}/read`,
      {
        method: 'POST',
        body: JSON.stringify({ upToMessageId }),
      }
    );
  }

  subscribeMatchMessages(
    matchId: string,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn {
    if (this.activeMatchUnsub) {
      this.activeMatchUnsub();
      this.activeMatchUnsub = null;
    }

    let currentMessages: MatchMessageDTO[] = [];
    let cancelled = false;

    const mergeAndEmit = (incoming: MatchMessageDTO) => {
      if (cancelled) return;
      const exists = currentMessages.some(
        (m) =>
          m.messageId === incoming.messageId ||
          (incoming.clientMessageId &&
            m.clientMessageId === incoming.clientMessageId)
      );
      currentMessages = exists
        ? currentMessages.map((m) =>
            m.messageId === incoming.messageId ||
            (incoming.clientMessageId &&
              m.clientMessageId === incoming.clientMessageId)
              ? incoming
              : m
          )
        : [...currentMessages, incoming];
      listener(currentMessages);
    };

    void this.listMatchMessages(matchId, null, MAX_MESSAGE_PAGE)
      .then((page) => {
        if (cancelled) return;
        currentMessages = page.items;
        listener(currentMessages);
      })
      .catch(() => {});

    const unsubStomp = this.client.subscribeStompTopic<MatchMessageDTO>(
      `/topic/match.${matchId}`,
      mergeAndEmit
    );

    const unsub: UnsubscribeFn = () => {
      cancelled = true;
      unsubStomp();
      if (this.activeMatchUnsub === unsub) {
        this.activeMatchUnsub = null;
      }
    };

    this.activeMatchUnsub = unsub;
    return unsub;
  }

  async listAnonymousMessages(
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]> {
    const bounded = Math.min(Math.max(1, limit), MAX_ANON_MESSAGES);
    return this.client.request<AnonymousMessageDTO[]>(
      `/api/v1/chat/anonymous/${encodeURIComponent(sessionId)}/messages?limit=${bounded}`,
      { method: 'GET' }
    );
  }

  async sendAnonymousMessage(
    sessionId: string,
    body: string,
    clientMessageId?: string,
    textOnlyOptions?: AnonymousTextMessageOptions
  ): Promise<AnonymousMessageDTO> {
    const cleanBody = validateAnonymousTextOnlyMessage(body, textOnlyOptions);
    return this.client.request<AnonymousMessageDTO>(
      `/api/v1/chat/anonymous/${encodeURIComponent(sessionId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({
          body: cleanBody,
          clientMessageId,
        }),
      }
    );
  }

  subscribeAnonymousMessages(
    sessionId: string,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn {
    if (this.activeAnonUnsub) {
      this.activeAnonUnsub();
      this.activeAnonUnsub = null;
    }

    let currentMessages: AnonymousMessageDTO[] = [];
    let cancelled = false;

    const mergeAndEmit = (incoming: AnonymousMessageDTO) => {
      if (cancelled) return;
      const exists = currentMessages.some(
        (m) =>
          m.messageId === incoming.messageId ||
          (incoming.clientMessageId &&
            m.clientMessageId === incoming.clientMessageId)
      );
      currentMessages = exists
        ? currentMessages.map((m) =>
            m.messageId === incoming.messageId ||
            (incoming.clientMessageId &&
              m.clientMessageId === incoming.clientMessageId)
              ? incoming
              : m
          )
        : [...currentMessages, incoming];
      listener(currentMessages);
    };

    void this.listAnonymousMessages(sessionId, MAX_ANON_MESSAGES)
      .then((items) => {
        if (cancelled) return;
        currentMessages = items;
        listener(currentMessages);
      })
      .catch(() => {});

    const unsubStomp = this.client.subscribeStompTopic<AnonymousMessageDTO>(
      `/topic/anonymous.chat.${sessionId}`,
      mergeAndEmit
    );

    const unsub: UnsubscribeFn = () => {
      cancelled = true;
      unsubStomp();
      if (this.activeAnonUnsub === unsub) {
        this.activeAnonUnsub = null;
      }
    };

    this.activeAnonUnsub = unsub;
    return unsub;
  }
}
