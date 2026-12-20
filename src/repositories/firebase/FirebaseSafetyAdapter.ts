import {
  ApplyModerationActionInput,
  AuditEventDTO,
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  ModerationReportItemDTO,
  ModerationReportStatus,
  SafetyReportInput,
  SafetyReportReceiptDTO,
  validateModerationActionReason,
  validateReportDetails,
} from '../../domain';
import { SafetyRepository } from '../contracts';

/**
 * Typed Firebase Firestore / Cloud Functions bridge wired in Stage 10.
 *
 * Security & Privacy Boundary:
 * - Blocking is enforced server-side across Discovery, Matches, and Anonymous
 *   Sessions using bidirectional block rules.
 * - Reports with MATCH or ANONYMOUS_SESSION targets capture only a bounded
 *   recent message snippet (max 5 messages) sealed under ModerationEvidence
 *   with 30-day TTL retention.
 * - Moderation endpoints validate `request.auth.token.moderator === true`
 *   server-side and append immutable AuditEvent records.
 */
export interface FirebaseSafetyBridge {
  getCurrentUid(): string | null;
  blockTarget(
    uid: string,
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO>;
  unblock(uid: string, blockId: string): Promise<void>;
  listBlocks(uid: string): Promise<BlockEntryDTO[]>;
  submitReport(
    uid: string,
    input: SafetyReportInput
  ): Promise<SafetyReportReceiptDTO>;
  requestAccountDeletion(
    uid: string,
    confirmationPhrase: string
  ): Promise<void>;
  listModerationQueue(
    uid: string,
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]>;
  applyModerationAction(
    uid: string,
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO>;
  listAuditEvents(uid: string, limit?: number): Promise<AuditEventDTO[]>;
}

export class FirebaseSafetyAdapter implements SafetyRepository {
  private readonly bridge: FirebaseSafetyBridge | null;

  constructor(bridge: FirebaseSafetyBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): { bridge: FirebaseSafetyBridge; uid: string } {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Safety bridge is not linked yet. Configure in Stage 10 or use mock mode.'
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

  async blockTarget(
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.blockTarget(uid, targetType, targetId);
  }

  async unblock(blockId: string): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.unblock(uid, blockId);
  }

  async listBlocks(): Promise<BlockEntryDTO[]> {
    const { bridge, uid } = this.requireBridge();
    return bridge.listBlocks(uid);
  }

  async submitReport(
    input: SafetyReportInput
  ): Promise<SafetyReportReceiptDTO> {
    const cleanReason = input.reason ?? 'UNSPECIFIED';
    const cleanDetails = validateReportDetails(cleanReason, input.details);
    const { bridge, uid } = this.requireBridge();
    return bridge.submitReport(uid, {
      ...input,
      reason: cleanReason,
      details: cleanDetails,
    });
  }

  async requestAccountDeletion(confirmationPhrase: string): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.requestAccountDeletion(uid, confirmationPhrase);
  }

  async listModerationQueue(
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]> {
    const { bridge, uid } = this.requireBridge();
    return bridge.listModerationQueue(uid, status);
  }

  async applyModerationAction(
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO> {
    const cleanReason = validateModerationActionReason(input.reason);
    const { bridge, uid } = this.requireBridge();
    return bridge.applyModerationAction(uid, { ...input, reason: cleanReason });
  }

  async listAuditEvents(limit = 50): Promise<AuditEventDTO[]> {
    const { bridge, uid } = this.requireBridge();
    const bounded = Math.max(1, Math.min(100, limit));
    return bridge.listAuditEvents(uid, bounded);
  }
}
