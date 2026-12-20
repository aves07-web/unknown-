import {
  AnonymousQueuePreferencesDTO,
  AnonymousQueueTicketDTO,
  AnonymousSessionDTO,
  DomainError,
  DomainErrorCode,
  validateAnonymousQueuePreferences,
} from '../../domain';
import { SessionRepository, UnsubscribeFn } from '../contracts';

/**
 * Typed Firebase Firestore / Cloud Functions bridge wired in Stage 10.
 *
 * Security & Privacy Boundary:
 * - Anonymous session documents only return opaque aliases (Participant A / B)
 *   and server-authoritative elapsed timestamps (`serverStartedAt`).
 * - Real profile fields remain in private/profile collections unreachable
 *   until a server-side Cloud Function transaction verifies BOTH consent flags
 *   and commits `MUTUAL_ACCEPTED` + permanent Match.
 */
export interface FirebaseSessionBridge {
  getCurrentUid(): string | null;
  getQueuePreferences(uid: string): Promise<AnonymousQueuePreferencesDTO>;
  updateQueuePreferences(
    uid: string,
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO>;
  enterQueue(
    uid: string,
    prefs?: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueueTicketDTO>;
  leaveQueue(uid: string, ticketId: string): Promise<void>;
  getActiveQueueTicket(uid: string): Promise<AnonymousQueueTicketDTO | null>;
  subscribeQueueTicket(
    uid: string,
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn;
  getActiveSession(uid: string): Promise<AnonymousSessionDTO | null>;
  getSessionById(
    uid: string,
    sessionId: string
  ): Promise<AnonymousSessionDTO | null>;
  subscribeSession(
    uid: string,
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn;
  requestReveal(uid: string, sessionId: string): Promise<AnonymousSessionDTO>;
  respondToReveal(
    uid: string,
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO>;
  endSession(uid: string, sessionId: string): Promise<AnonymousSessionDTO>;
}

export class FirebaseSessionAdapter implements SessionRepository {
  private readonly bridge: FirebaseSessionBridge | null;

  constructor(bridge: FirebaseSessionBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): { bridge: FirebaseSessionBridge; uid: string } {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Session bridge is not linked yet. Configure in Stage 10 or use mock mode.'
      );
    }
    const uid = this.bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return { bridge: this.bridge, uid };
  }

  async getQueuePreferences(): Promise<AnonymousQueuePreferencesDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getQueuePreferences(uid);
  }

  async updateQueuePreferences(
    prefs: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueuePreferencesDTO> {
    const validated = validateAnonymousQueuePreferences(prefs);
    const { bridge, uid } = this.requireBridge();
    return bridge.updateQueuePreferences(uid, validated);
  }

  async enterQueue(
    prefs?: AnonymousQueuePreferencesDTO
  ): Promise<AnonymousQueueTicketDTO> {
    const validated = prefs
      ? validateAnonymousQueuePreferences(prefs)
      : undefined;
    const { bridge, uid } = this.requireBridge();
    return bridge.enterQueue(uid, validated);
  }

  async leaveQueue(ticketId: string): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.leaveQueue(uid, ticketId);
  }

  async getActiveQueueTicket(): Promise<AnonymousQueueTicketDTO | null> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getActiveQueueTicket(uid);
  }

  subscribeQueueTicket(
    ticketId: string,
    listener: (ticket: AnonymousQueueTicketDTO) => void
  ): UnsubscribeFn {
    if (!this.bridge) return () => {};
    const uid = this.bridge.getCurrentUid();
    if (!uid) return () => {};
    return this.bridge.subscribeQueueTicket(uid, ticketId, listener);
  }

  async getActiveSession(): Promise<AnonymousSessionDTO | null> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getActiveSession(uid);
  }

  async getSessionById(sessionId: string): Promise<AnonymousSessionDTO | null> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getSessionById(uid, sessionId);
  }

  subscribeSession(
    sessionId: string,
    listener: (session: AnonymousSessionDTO) => void
  ): UnsubscribeFn {
    if (!this.bridge) return () => {};
    const uid = this.bridge.getCurrentUid();
    if (!uid) return () => {};
    return this.bridge.subscribeSession(uid, sessionId, listener);
  }

  async requestReveal(sessionId: string): Promise<AnonymousSessionDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.requestReveal(uid, sessionId);
  }

  async respondToReveal(
    sessionId: string,
    accept: boolean
  ): Promise<AnonymousSessionDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.respondToReveal(uid, sessionId, accept);
  }

  async endSession(sessionId: string): Promise<AnonymousSessionDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.endSession(uid, sessionId);
  }
}
