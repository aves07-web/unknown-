import {
  AnonymousMessageDTO,
  AnonymousTextMessageOptions,
  DomainError,
  DomainErrorCode,
  MatchMessageDTO,
  PagedResult,
  validateAnonymousTextOnlyMessage,
  validateChatMessageBody,
} from '../../domain';
import { ChatRepository, UnsubscribeFn } from '../contracts';

/**
 * Typed Firebase Firestore chat bridge wired in Stage 10.
 *
 * Security & Storage Model:
 * - Transport encrypted via HTTPS/TLS.
 * - Storage protected by Firestore Security Rules restricting reads/writes to
 *   verified, non-blocked participants of an active match or active anonymous
 *   session (strictly text-only, NOT end-to-end encrypted).
 * - Only one active thread onSnapshot listener is permitted at a time to protect
 *   free-tier read budgets.
 */
export interface FirebaseChatBridge {
  getCurrentUid(): string | null;
  listMatchMessages(
    uid: string,
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>>;
  sendMatchMessage(
    uid: string,
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO>;
  markMatchRead(
    uid: string,
    matchId: string,
    upToMessageId: string
  ): Promise<void>;
  subscribeSingleMatchThread(
    uid: string,
    matchId: string,
    limit: number,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn;
  listAnonymousMessages(
    uid: string,
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]>;
  sendAnonymousMessage(
    uid: string,
    sessionId: string,
    body: string,
    clientMessageId?: string
  ): Promise<AnonymousMessageDTO>;
  subscribeAnonymousMessages(
    uid: string,
    sessionId: string,
    limit: number,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn;
}

const MAX_MESSAGE_PAGE = 25;
const MAX_ANON_MESSAGES = 50;

export class FirebaseChatAdapter implements ChatRepository {
  private readonly bridge: FirebaseChatBridge | null;
  private activeUnsub: UnsubscribeFn | null = null;
  private activeAnonUnsub: UnsubscribeFn | null = null;

  constructor(bridge: FirebaseChatBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): FirebaseChatBridge {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Chat bridge is not linked yet. Configure in Stage 10 or use mock mode.'
      );
    }
    return this.bridge;
  }

  async listMatchMessages(
    matchId: string,
    cursor: string | null,
    limit: number
  ): Promise<PagedResult<MatchMessageDTO>> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.listMatchMessages(
      uid,
      matchId,
      cursor,
      Math.min(Math.max(1, limit), MAX_MESSAGE_PAGE)
    );
  }

  async sendMatchMessage(
    matchId: string,
    body: string,
    clientMessageId?: string
  ): Promise<MatchMessageDTO> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    const cleanBody = validateChatMessageBody(body);
    return bridge.sendMatchMessage(uid, matchId, cleanBody, clientMessageId);
  }

  async markMatchRead(matchId: string, upToMessageId: string): Promise<void> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) return;
    await bridge.markMatchRead(uid, matchId, upToMessageId);
  }

  subscribeMatchMessages(
    matchId: string,
    listener: (messages: MatchMessageDTO[]) => void
  ): UnsubscribeFn {
    if (!this.bridge) return () => {};
    const uid = this.bridge.getCurrentUid();
    if (!uid) return () => {};

    if (this.activeUnsub) {
      this.activeUnsub();
      this.activeUnsub = null;
    }

    const unsub = this.bridge.subscribeSingleMatchThread(
      uid,
      matchId,
      MAX_MESSAGE_PAGE,
      listener
    );
    this.activeUnsub = unsub;

    return () => {
      unsub();
      if (this.activeUnsub === unsub) {
        this.activeUnsub = null;
      }
    };
  }

  async listAnonymousMessages(
    sessionId: string,
    limit: number
  ): Promise<AnonymousMessageDTO[]> {
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.listAnonymousMessages(
      uid,
      sessionId,
      Math.min(Math.max(1, limit), MAX_ANON_MESSAGES)
    );
  }

  async sendAnonymousMessage(
    sessionId: string,
    body: string,
    clientMessageId?: string,
    textOnlyOptions?: AnonymousTextMessageOptions
  ): Promise<AnonymousMessageDTO> {
    const cleanBody = validateAnonymousTextOnlyMessage(body, textOnlyOptions);
    const bridge = this.requireBridge();
    const uid = bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return bridge.sendAnonymousMessage(
      uid,
      sessionId,
      cleanBody,
      clientMessageId
    );
  }

  subscribeAnonymousMessages(
    sessionId: string,
    listener: (messages: AnonymousMessageDTO[]) => void
  ): UnsubscribeFn {
    if (!this.bridge) return () => {};
    const uid = this.bridge.getCurrentUid();
    if (!uid) return () => {};

    if (this.activeAnonUnsub) {
      this.activeAnonUnsub();
      this.activeAnonUnsub = null;
    }

    const unsub = this.bridge.subscribeAnonymousMessages(
      uid,
      sessionId,
      MAX_ANON_MESSAGES,
      listener
    );
    this.activeAnonUnsub = unsub;

    return () => {
      unsub();
      if (this.activeAnonUnsub === unsub) {
        this.activeAnonUnsub = null;
      }
    };
  }
}
