import {
  DomainError,
  DomainErrorCode,
  VoiceCallScope,
  VoiceCallSessionDTO,
  VoiceQuotaDTO,
  VoiceSignalPayload,
} from '../../domain';
import { UnsubscribeFn, VoiceRepository } from '../contracts';

/**
 * Typed Firebase Firestore / Cloud Functions bridge wired in Stage 10.
 *
 * Security & Architecture Contract:
 * - Outbound call quota (`dailyLimitCalls`, `maxDurationSeconds`) and tier
 *   entitlements are validated strictly inside server-side Cloud Functions /
 *   Firestore security rules — never trusted from client booleans.
 * - Uses public STUN (`stun:stun.l.google.com:19302`) for P2P-first WebRTC and
 *   mints short-lived ephemeral TURN credentials per-call without storing permanent
 *   TURN secrets in the client bundle.
 * - Receiving, declining, blocking, and reporting are NEVER paywalled.
 */
export interface FirebaseVoiceBridge {
  getCurrentUid(): string | null;
  getVoiceQuota(uid: string): Promise<VoiceQuotaDTO>;
  startVoiceCall(
    uid: string,
    scope: VoiceCallScope,
    targetId: string
  ): Promise<VoiceCallSessionDTO>;
  acceptVoiceCall(uid: string, callId: string): Promise<VoiceCallSessionDTO>;
  rejectVoiceCall(uid: string, callId: string): Promise<void>;
  endVoiceCall(uid: string, callId: string): Promise<void>;
  sendSignal(
    uid: string,
    callId: string,
    signal: VoiceSignalPayload
  ): Promise<void>;
  subscribeCallEvents(
    uid: string,
    callId: string,
    listener: (
      session: VoiceCallSessionDTO,
      incomingSignals: VoiceSignalPayload[]
    ) => void
  ): UnsubscribeFn;
  subscribeIncomingCalls(
    uid: string,
    listener: (incomingCall: VoiceCallSessionDTO | null) => void
  ): UnsubscribeFn;
}

export class FirebaseVoiceAdapter implements VoiceRepository {
  private readonly bridge: FirebaseVoiceBridge | null;

  constructor(bridge: FirebaseVoiceBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): { bridge: FirebaseVoiceBridge; uid: string } {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Voice bridge is not linked yet. Configure in Stage 10 or use mock mode.'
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

  async getVoiceQuota(): Promise<VoiceQuotaDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getVoiceQuota(uid);
  }

  async startVoiceCall(
    scope: VoiceCallScope,
    targetId: string
  ): Promise<VoiceCallSessionDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.startVoiceCall(uid, scope, targetId);
  }

  async acceptVoiceCall(callId: string): Promise<VoiceCallSessionDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.acceptVoiceCall(uid, callId);
  }

  async rejectVoiceCall(callId: string): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.rejectVoiceCall(uid, callId);
  }

  async endVoiceCall(callId: string): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.endVoiceCall(uid, callId);
  }

  async sendSignal(callId: string, signal: VoiceSignalPayload): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.sendSignal(uid, callId, signal);
  }

  subscribeCallEvents(
    callId: string,
    listener: (
      session: VoiceCallSessionDTO,
      incomingSignals: VoiceSignalPayload[]
    ) => void
  ): UnsubscribeFn {
    const { bridge, uid } = this.requireBridge();
    return bridge.subscribeCallEvents(uid, callId, listener);
  }

  subscribeIncomingCalls(
    listener: (incomingCall: VoiceCallSessionDTO | null) => void
  ): UnsubscribeFn {
    const { bridge, uid } = this.requireBridge();
    return bridge.subscribeIncomingCalls(uid, listener);
  }
}
