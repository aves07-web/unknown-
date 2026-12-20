import {
  ApplyModerationActionInput,
  AuditEventDTO,
  BlockEntryDTO,
  ModerationReportItemDTO,
  ModerationReportStatus,
  SafetyReportInput,
  SafetyReportReceiptDTO,
  validateModerationActionReason,
  validateReportDetails,
} from '../../domain';
import { SafetyRepository } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

export class SpringBootSafetyAdapter implements SafetyRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async blockTarget(
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO> {
    return this.client.request<BlockEntryDTO>('/api/v1/safety/blocks', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId }),
    });
  }

  async unblock(blockId: string): Promise<void> {
    await this.client.request<void>(
      `/api/v1/safety/blocks/${encodeURIComponent(blockId)}`,
      { method: 'DELETE' }
    );
  }

  async listBlocks(): Promise<BlockEntryDTO[]> {
    return this.client.request<BlockEntryDTO[]>('/api/v1/safety/blocks', {
      method: 'GET',
    });
  }

  async submitReport(
    input: SafetyReportInput
  ): Promise<SafetyReportReceiptDTO> {
    const reason = input.reason ?? 'UNSPECIFIED';
    const details = validateReportDetails(reason, input.details);
    return this.client.request<SafetyReportReceiptDTO>(
      '/api/v1/safety/reports',
      {
        method: 'POST',
        body: JSON.stringify({
          targetType: input.targetType,
          targetId: input.targetId,
          reason,
          details,
        }),
      }
    );
  }

  async requestAccountDeletion(confirmationPhrase: string): Promise<void> {
    await this.client.request<void>('/api/v1/safety/account-deletion', {
      method: 'POST',
      body: JSON.stringify({ confirmationPhrase }),
    });
  }

  async listModerationQueue(
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.client.request<ModerationReportItemDTO[]>(
      `/api/v1/admin/moderation/reports${query}`,
      { method: 'GET' }
    );
  }

  async applyModerationAction(
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO> {
    const cleanReason = validateModerationActionReason(input.reason);
    return this.client.request<AuditEventDTO>(
      `/api/v1/admin/moderation/reports/${encodeURIComponent(input.reportId)}/actions`,
      {
        method: 'POST',
        body: JSON.stringify({
          action: input.action,
          reason: cleanReason,
        }),
      }
    );
  }

  async listAuditEvents(limit = 50): Promise<AuditEventDTO[]> {
    const bounded = Math.max(1, Math.min(100, limit));
    return this.client.request<AuditEventDTO[]>(
      `/api/v1/admin/moderation/audit-events?limit=${bounded}`,
      { method: 'GET' }
    );
  }
}
