import {
  AnonymousSessionStatus,
  ApplyModerationActionInput,
  AuditEventDTO,
  BlockEntryDTO,
  DomainError,
  DomainErrorCode,
  ModerationActionType,
  ModerationEvidenceDTO,
  ModerationEvidenceMessageDTO,
  ModerationReportItemDTO,
  ModerationReportStatus,
  SafetyReportInput,
  SafetyReportReason,
  SafetyReportReceiptDTO,
  isModerationAdminRole,
  validateModerationActionReason,
  validateReportDetails,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { SafetyRepository } from '../contracts';
import type { SupabaseMatchRow } from './SupabaseMatchAdapter';
import type { SupabaseAnonymousSessionRow } from './SupabaseSessionAdapter';
import {
  PUBLIC_PROFILE_COLUMNS,
  SupabaseProfileRow,
  findProfileByAnyId,
  isUuidString,
  mapSupabaseError,
  requireAuthenticatedOwnRow,
} from './supabaseHelpers';

const EVIDENCE_RETENTION_DAYS = 30;
const MAX_BOUNDED_EVIDENCE_MESSAGES = 5;
const MAX_EXCERPT_LENGTH = 240;

interface SupabaseSafetyReportRow {
  id: string;
  target_type: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION' | 'MESSAGE';
  reporter_id: string;
  session_id: string | null;
  session_status: AnonymousSessionStatus | null;
  locked_for_review: boolean;
  session_matched: boolean;
  target_user_id: string | null;
  target_profile_id: string;
  target_label: string;
  reason: SafetyReportReason;
  details: string;
  status: ModerationReportStatus;
  submitted_at: string;
  evidence: ModerationEvidenceDTO;
  resolution_action: ModerationActionType | null;
  resolved_by_admin_id: string | null;
  resolved_at: string | null;
}

interface SupabaseModerationAuditRow {
  id: string;
  actor_id: string;
  target_id: string;
  report_id: string;
  action: ModerationActionType;
  reason: string;
  created_at: string;
}

interface RawMessageRow {
  id: string;
  sender_id: string;
  sender_alias: string | null;
  body: string;
  sent_at: string;
}

export class SupabaseSafetyAdapter implements SafetyRepository {
  private async terminateConnectionsWithPeer(
    viewerUid: string,
    peerUid: string
  ): Promise<void> {
    const client = requireSupabase();
    const [sortedA, sortedB] = [viewerUid, peerUid].sort();
    const matchKey = `m_${sortedA}__${sortedB}`;
    await client.from('matches').delete().eq('match_key', matchKey);

    const { data: activeSessions } = await client
      .from('anonymous_sessions')
      .select('id, locked_for_review, reported_at')
      .eq('status', 'ACTIVE')
      .or(
        `and(participant_a_id.eq.${viewerUid},participant_b_id.eq.${peerUid}),and(participant_a_id.eq.${peerUid},participant_b_id.eq.${viewerUid})`
      );

    const nowIso = new Date().toISOString();
    for (const sess of (activeSessions ?? []) as Array<{
      id: string;
      locked_for_review: boolean;
      reported_at: string | null;
    }>) {
      const isReported = Boolean(sess.locked_for_review || sess.reported_at);
      await client
        .from('anonymous_sessions')
        .update({
          status: isReported ? 'REPORTED' : 'ENDED',
          ended_at: nowIso,
          matched: false,
        })
        .eq('id', sess.id);

      if (!isReported) {
        await client
          .from('messages')
          .delete()
          .eq('session_id', sess.id)
          .eq('scope', 'ANONYMOUS_SESSION');
      }
    }

    try {
      await client
        .from('voice_calls')
        .update({
          status: 'REJECTED',
          ended_reason: 'BLOCKED',
          ended_at: nowIso,
        })
        .in('status', ['RINGING', 'CONNECTING', 'CONNECTED'])
        .or(
          `and(caller_id.eq.${viewerUid},callee_id.eq.${peerUid}),and(caller_id.eq.${peerUid},callee_id.eq.${viewerUid})`
        );
    } catch {
      // Ignore if voice_calls table is absent
    }
  }

  private async captureEvidenceMessages(
    targetType: SafetyReportInput['targetType'],
    targetId: string,
    reporterUid: string,
    matchKey?: string
  ): Promise<{
    boundedMessages: ModerationEvidenceMessageDTO[];
    fullMessages: ModerationEvidenceMessageDTO[];
  }> {
    const client = requireSupabase();

    if (targetType === 'MATCH') {
      const resolvedMatchKey = matchKey ?? targetId;
      const { data } = await client
        .from('messages')
        .select('id, sender_id, sender_alias, body, sent_at')
        .eq('scope', 'MATCH')
        .eq('match_id', resolvedMatchKey)
        .order('sent_at', { ascending: false })
        .limit(MAX_BOUNDED_EVIDENCE_MESSAGES);

      const list = ((data ?? []) as RawMessageRow[]).slice().reverse();
      const bounded = list.map((m) => ({
        messageId: m.id,
        senderId: m.sender_id,
        senderRole: (m.sender_id === reporterUid
          ? 'REPORTER'
          : 'REPORTED_MEMBER') as ModerationEvidenceMessageDTO['senderRole'],
        bodyExcerpt: m.body.slice(0, MAX_EXCERPT_LENGTH),
        sentAtIso: m.sent_at,
      }));
      return { boundedMessages: bounded, fullMessages: bounded };
    }

    if (targetType === 'ANONYMOUS_SESSION') {
      const { data } = await client
        .from('messages')
        .select('id, sender_id, sender_alias, body, sent_at')
        .eq('scope', 'ANONYMOUS_SESSION')
        .eq('session_id', targetId)
        .order('sent_at', { ascending: true });

      const fullMessages: ModerationEvidenceMessageDTO[] = (
        (data ?? []) as RawMessageRow[]
      ).map((m) => ({
        messageId: m.id,
        senderId: m.sender_id,
        senderAlias: m.sender_alias ?? undefined,
        senderRole:
          m.sender_id === reporterUid ? 'REPORTER' : 'REPORTED_MEMBER',
        bodyExcerpt: m.body,
        sentAtIso: m.sent_at,
      }));

      return {
        boundedMessages: fullMessages.slice(-MAX_BOUNDED_EVIDENCE_MESSAGES),
        fullMessages,
      };
    }

    return { boundedMessages: [], fullMessages: [] };
  }

  async blockTarget(
    targetType: 'PROFILE' | 'MATCH' | 'ANONYMOUS_SESSION',
    targetId: string
  ): Promise<BlockEntryDTO> {
    const client = requireSupabase();
    const { user, row: ownRow } = await requireAuthenticatedOwnRow(client);

    let peerUid: string | null = null;
    let peerPublicId: string = targetId;
    let blockedLabel =
      targetType === 'ANONYMOUS_SESSION'
        ? 'Anonymous session member'
        : 'Member profile';

    if (targetType === 'ANONYMOUS_SESSION') {
      const { data: session } = await client
        .from('anonymous_sessions')
        .select('*')
        .eq('id', targetId)
        .maybeSingle<SupabaseAnonymousSessionRow>();
      if (session) {
        peerUid =
          session.participant_a_id === user.id
            ? session.participant_b_id
            : session.participant_a_id;
        if (peerUid) {
          const peerRow = await findProfileByAnyId(client, peerUid);
          if (peerRow) {
            peerPublicId = peerRow.public_profile_id ?? peerRow.id;
            if (session.status === 'REVEALED') {
              blockedLabel = peerRow.display_name?.trim() || 'Member profile';
            }
          } else {
            peerPublicId = peerUid;
          }
        }
      }
    } else if (targetType === 'MATCH') {
      const query = isUuidString(targetId)
        ? client
            .from('matches')
            .select('*')
            .or(`match_key.eq.${targetId},id.eq.${targetId}`)
        : client.from('matches').select('*').eq('match_key', targetId);
      const { data: matchRow } = await query.maybeSingle<SupabaseMatchRow>();
      if (matchRow) {
        peerUid =
          matchRow.user_a_id === user.id
            ? matchRow.user_b_id
            : matchRow.user_a_id;
        const peerRow = await findProfileByAnyId(client, peerUid);
        if (peerRow) {
          peerPublicId = peerRow.public_profile_id ?? peerRow.id;
          blockedLabel = peerRow.display_name?.trim() || 'Member profile';
        }
      }
    } else if (targetType === 'PROFILE') {
      const peerRow = await findProfileByAnyId(client, targetId);
      if (peerRow) {
        peerUid = peerRow.id;
        peerPublicId = peerRow.public_profile_id ?? peerRow.id;
        blockedLabel = peerRow.display_name?.trim() || 'Member profile';
      }
    }

    if (peerUid && peerUid === user.id) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Cannot block your own account.'
      );
    }

    const updatedSet = new Set(ownRow.blocked_profile_ids ?? []);
    if (peerUid) updatedSet.add(peerUid);
    if (peerPublicId) updatedSet.add(peerPublicId);

    const nowIso = new Date().toISOString();
    const { error } = await client
      .from('profiles')
      .update({
        blocked_profile_ids: Array.from(updatedSet),
        updated_at: nowIso,
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }

    if (peerUid) {
      await this.terminateConnectionsWithPeer(user.id, peerUid);
    }

    return {
      blockId: `blk_${peerUid ?? peerPublicId}`,
      blockedLabel,
      createdAtIso: nowIso,
    };
  }

  async unblock(blockId: string): Promise<void> {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    const targetToken = blockId.replace(/^blk_/, '');

    let matchingPublicId: string | null = null;
    let matchingUid: string | null = null;
    const peerRow = await findProfileByAnyId(client, targetToken);
    if (peerRow) {
      matchingUid = peerRow.id;
      matchingPublicId = peerRow.public_profile_id ?? peerRow.id;
    }

    const nextBlocked = (row.blocked_profile_ids ?? []).filter(
      (id) =>
        id !== targetToken &&
        id !== matchingUid &&
        id !== matchingPublicId
    );

    const { error } = await client
      .from('profiles')
      .update({
        blocked_profile_ids: nextBlocked,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
  }

  async listBlocks(): Promise<BlockEntryDTO[]> {
    const client = requireSupabase();
    const { row } = await requireAuthenticatedOwnRow(client);
    const tokens = row.blocked_profile_ids ?? [];
    if (tokens.length === 0) return [];

    const uuids = tokens.filter((t) => isUuidString(t));
    const publicIds = tokens.filter((t) => !isUuidString(t));

    const foundRows: SupabaseProfileRow[] = [];
    if (uuids.length > 0) {
      const { data } = await client
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .in('id', uuids)
        .returns<SupabaseProfileRow[]>();
      if (data) foundRows.push(...data);
    }
    if (publicIds.length > 0) {
      const { data } = await client
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .in('public_profile_id', publicIds)
        .returns<SupabaseProfileRow[]>();
      if (data) foundRows.push(...data);
    }

    const byUid = new Map<string, SupabaseProfileRow>();
    const seenUids = new Set<string>();
    const entries: BlockEntryDTO[] = [];

    for (const r of foundRows) {
      byUid.set(r.id, r);
      if (!seenUids.has(r.id)) {
        seenUids.add(r.id);
        entries.push({
          blockId: `blk_${r.id}`,
          blockedLabel: r.display_name?.trim() || 'Member profile',
          createdAtIso: r.updated_at ?? new Date().toISOString(),
        });
      }
    }

    for (const token of tokens) {
      const alreadyMatched = foundRows.some(
        (r) => r.id === token || r.public_profile_id === token
      );
      if (!alreadyMatched) {
        entries.push({
          blockId: `blk_${token}`,
          blockedLabel: 'Member profile',
          createdAtIso: row.updated_at ?? new Date().toISOString(),
        });
      }
    }

    return entries.slice(0, 100);
  }

  async submitReport(
    input: SafetyReportInput
  ): Promise<SafetyReportReceiptDTO> {
    const cleanReason: SafetyReportReason = input.reason ?? 'UNSPECIFIED';
    const details = validateReportDetails(cleanReason, input.details);
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const nowMs = Date.now();
    const submittedAtIso = new Date(nowMs).toISOString();
    const retentionExpiresAtIso = new Date(
      nowMs + EVIDENCE_RETENTION_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();
    const reportId = `rep_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    let targetUserId: string | null = null;
    let targetProfileId = input.targetId;
    let targetLabel = 'Member profile';
    let sessionId: string | null = null;
    let sessionStatus: AnonymousSessionStatus | null = null;
    let lockedForReview = false;
    let sessionMatched = false;
    let resolvedMatchKey: string | undefined;

    if (input.targetType === 'MATCH') {
      const query = isUuidString(input.targetId)
        ? client
            .from('matches')
            .select('*')
            .or(`match_key.eq.${input.targetId},id.eq.${input.targetId}`)
        : client.from('matches').select('*').eq('match_key', input.targetId);
      const { data: matchRow } = await query.maybeSingle<SupabaseMatchRow>();
      if (matchRow) {
        resolvedMatchKey = matchRow.match_key;
        targetUserId =
          matchRow.user_a_id === user.id
            ? matchRow.user_b_id
            : matchRow.user_a_id;
        const peerRow = await findProfileByAnyId(client, targetUserId);
        if (peerRow) {
          targetProfileId = peerRow.public_profile_id ?? peerRow.id;
          targetLabel = peerRow.display_name?.trim() || 'Member profile';
        }
      }
    } else if (input.targetType === 'ANONYMOUS_SESSION') {
      const { data: sess, error: sessErr } = await client
        .from('anonymous_sessions')
        .select('*')
        .eq('id', input.targetId)
        .maybeSingle<SupabaseAnonymousSessionRow>();

      if (sessErr) throw mapSupabaseError(sessErr);
      if (!sess) {
        throw new DomainError(
          DomainErrorCode.NOT_FOUND,
          'Anonymous session not found.'
        );
      }
      if (
        sess.participant_a_id !== user.id &&
        sess.participant_b_id !== user.id
      ) {
        throw new DomainError(
          DomainErrorCode.FORBIDDEN,
          'Only session participants can report an anonymous conversation.'
        );
      }

      sessionId = sess.id;
      sessionMatched =
        Boolean(sess.matched) ||
        (sess.status === 'REVEALED' && Boolean(sess.revealed_match_id));
      targetUserId =
        sess.participant_a_id === user.id
          ? sess.participant_b_id
          : sess.participant_a_id;

      if (targetUserId) {
        const peerRow = await findProfileByAnyId(client, targetUserId);
        if (peerRow) {
          targetProfileId = peerRow.public_profile_id ?? peerRow.id;
          if (sessionMatched) {
            targetLabel = peerRow.display_name?.trim() || 'Member profile';
          } else {
            targetLabel = 'Anonymous session member';
          }
        }
      }

      lockedForReview = true;
      sessionStatus = sessionMatched ? 'REVEALED' : 'REPORTED';

      await client
        .from('anonymous_sessions')
        .update({
          locked_for_review: true,
          reported_at: sess.reported_at ?? submittedAtIso,
          reported_by_id: user.id,
          report_reason: cleanReason,
          report_details: details,
          matched: sessionMatched,
          status: sessionStatus,
          ended_at: sess.ended_at ?? submittedAtIso,
        })
        .eq('id', sess.id);
    } else if (input.targetType === 'PROFILE') {
      const peerRow = await findProfileByAnyId(client, input.targetId);
      if (peerRow) {
        targetUserId = peerRow.id;
        targetProfileId = peerRow.public_profile_id ?? peerRow.id;
        targetLabel = peerRow.display_name?.trim() || 'Member profile';
      }
    }

    const { boundedMessages, fullMessages } = await this.captureEvidenceMessages(
      input.targetType,
      input.targetId,
      user.id,
      resolvedMatchKey
    );

    const evidence: ModerationEvidenceDTO = {
      evidenceId: `ev_${nowMs.toString(36)}`,
      sourceType: input.targetType,
      boundedMessages,
      fullMessages,
      retentionExpiresAtIso,
      retentionDays: EVIDENCE_RETENTION_DAYS,
    };

    const { error: insertErr } = await client.from('safety_reports').insert({
      id: reportId,
      target_type: input.targetType,
      reporter_id: user.id,
      session_id: sessionId,
      session_status: sessionStatus,
      locked_for_review: lockedForReview,
      session_matched: sessionMatched,
      target_user_id: targetUserId,
      target_profile_id: targetProfileId,
      target_label: targetLabel,
      reason: cleanReason,
      details,
      status: 'OPEN',
      submitted_at: submittedAtIso,
      evidence,
    });

    if (insertErr) {
      throw mapSupabaseError(insertErr);
    }

    return {
      reportId,
      submittedAtIso,
      status: 'RECEIVED',
      retentionDays: EVIDENCE_RETENTION_DAYS,
    };
  }

  async requestAccountDeletion(confirmationPhrase: string): Promise<void> {
    if (confirmationPhrase.trim().toUpperCase() !== 'DELETE') {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Type DELETE to confirm account deletion.'
      );
    }

    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);
    const nowIso = new Date().toISOString();

    await client
      .from('swipes')
      .delete()
      .or(`swiper_id.eq.${user.id},target_id.eq.${user.id}`);

    await client
      .from('matches')
      .delete()
      .or(`user_a_id.eq.${user.id},user_b_id.eq.${user.id}`);

    await client
      .from('anonymous_sessions')
      .update({ status: 'ENDED', ended_at: nowIso, matched: false })
      .in('status', ['QUEUED', 'ACTIVE'])
      .or(`participant_a_id.eq.${user.id},participant_b_id.eq.${user.id}`);

    try {
      await client.from('push_devices').delete().eq('user_id', user.id);
    } catch {
      // Ignore if push_devices absent
    }

    const { error } = await client
      .from('profiles')
      .update({
        account_status: 'DELETION_REQUESTED',
        onboarding_complete: false,
        onboarding_draft: null,
        avatar_url: null,
        cover_photo_url: null,
        gallery_photos: [],
        updated_at: nowIso,
      })
      .eq('id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }

    await client.auth.signOut();
  }

  private async requireModeratorIdentity() {
    const client = requireSupabase();
    const { user, row } = await requireAuthenticatedOwnRow(client);
    if (!isModerationAdminRole(row.role)) {
      throw new DomainError(
        DomainErrorCode.FORBIDDEN,
        'Access denied. Admin or Moderator role required.'
      );
    }
    return { client, user, row };
  }

  async listModerationQueue(
    status?: ModerationReportStatus
  ): Promise<ModerationReportItemDTO[]> {
    const { client } = await this.requireModeratorIdentity();

    let query = client
      .from('safety_reports')
      .select('*')
      .order('submitted_at', { ascending: false })
      .limit(100);

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) {
      throw mapSupabaseError(error);
    }

    const rows = (data ?? []) as SupabaseSafetyReportRow[];
    const targetUids = Array.from(
      new Set(
        rows
          .map((r) => r.target_user_id)
          .filter((id): id is string => Boolean(id))
      )
    );

    const modMap = new Map<string, SupabaseProfileRow>();
    if (targetUids.length > 0) {
      const { data: profiles } = await client
        .from('profiles')
        .select(PUBLIC_PROFILE_COLUMNS)
        .in('id', targetUids)
        .returns<SupabaseProfileRow[]>();
      for (const p of profiles ?? []) {
        modMap.set(p.id, p);
      }
    }

    return rows.map((r) => {
      const profile = r.target_user_id ? modMap.get(r.target_user_id) : undefined;
      return {
        reportId: r.id,
        targetType: r.target_type,
        reporterId: r.reporter_id,
        sessionId: r.session_id ?? undefined,
        sessionStatus: r.session_status ?? undefined,
        lockedForReview: Boolean(r.locked_for_review),
        sessionMatched: Boolean(r.session_matched),
        targetProfileId: r.target_profile_id,
        targetLabel: r.target_label,
        reason: r.reason,
        details: r.details,
        status: r.status,
        submittedAtIso: r.submitted_at,
        evidence: r.evidence,
        targetWarningsCount: profile?.moderation_warnings ?? 0,
        targetPhotosHidden: Boolean(profile?.moderation_photos_hidden),
        targetSuspended: Boolean(profile?.moderation_suspended),
        resolutionAction: r.resolution_action ?? undefined,
        resolvedByAdminId: r.resolved_by_admin_id ?? undefined,
        resolvedAtIso: r.resolved_at ?? undefined,
      };
    });
  }

  async applyModerationAction(
    input: ApplyModerationActionInput
  ): Promise<AuditEventDTO> {
    const { client, user } = await this.requireModeratorIdentity();
    const cleanReason = validateModerationActionReason(input.reason);

    const { data: report, error: fetchErr } = await client
      .from('safety_reports')
      .select('*')
      .eq('id', input.reportId)
      .maybeSingle<SupabaseSafetyReportRow>();

    if (fetchErr) throw mapSupabaseError(fetchErr);
    if (!report) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, 'Report not found.');
    }

    const nowIso = new Date().toISOString();
    let targetUid = report.target_user_id;
    if (!targetUid) {
      const resolved = await findProfileByAnyId(client, report.target_profile_id);
      targetUid = resolved?.id ?? null;
    }

    if (targetUid) {
      const { data: targetProfile } = await client
        .from('profiles')
        .select('moderation_warnings, moderation_photos_hidden, moderation_suspended')
        .eq('id', targetUid)
        .maybeSingle<{
          moderation_warnings: number | null;
          moderation_photos_hidden: boolean | null;
          moderation_suspended: boolean | null;
        }>();

      const updateFields: Record<string, unknown> = { updated_at: nowIso };
      if (input.action === 'WARN_USER') {
        updateFields.moderation_warnings =
          (targetProfile?.moderation_warnings ?? 0) + 1;
      } else if (input.action === 'HIDE_PHOTO') {
        updateFields.moderation_photos_hidden = true;
      } else if (input.action === 'SUSPEND_ACCOUNT') {
        updateFields.moderation_suspended = true;
        updateFields.account_status = 'SUSPENDED';
      }

      if (Object.keys(updateFields).length > 1) {
        await client.from('profiles').update(updateFields).eq('id', targetUid);
      }
    }

    let nextEvidence = report.evidence;
    let nextSessionStatus = report.session_status;

    if (report.session_id) {
      const shouldWipeChatMessages =
        input.action === 'DELETE_CHAT_PERMANENTLY' || !report.session_matched;

      if (shouldWipeChatMessages) {
        await client
          .from('messages')
          .delete()
          .eq('session_id', report.session_id)
          .eq('scope', 'ANONYMOUS_SESSION');

        nextEvidence = {
          ...report.evidence,
          boundedMessages: [],
          fullMessages: [],
        };
      }

      nextSessionStatus = report.session_matched ? 'REVEALED' : 'ENDED';
      await client
        .from('anonymous_sessions')
        .update({
          locked_for_review: false,
          status: nextSessionStatus,
        })
        .eq('id', report.session_id);
    }

    const { error: updateReportErr } = await client
      .from('safety_reports')
      .update({
        status: 'RESOLVED',
        locked_for_review: false,
        session_status: nextSessionStatus,
        evidence: nextEvidence,
        resolution_action: input.action,
        resolved_by_admin_id: user.id,
        resolved_at: nowIso,
      })
      .eq('id', report.id);

    if (updateReportErr) {
      throw mapSupabaseError(updateReportErr);
    }

    const auditId = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const { error: auditErr } = await client
      .from('moderation_audit_events')
      .insert({
        id: auditId,
        actor_id: user.id,
        target_id: report.target_profile_id,
        report_id: report.id,
        action: input.action,
        reason: cleanReason,
        created_at: nowIso,
      });

    if (auditErr) {
      throw mapSupabaseError(auditErr);
    }

    return {
      auditId,
      actorId: user.id,
      targetId: report.target_profile_id,
      reportId: report.id,
      action: input.action,
      reason: cleanReason,
      timestampIso: nowIso,
    };
  }

  async listAuditEvents(limit = 50): Promise<AuditEventDTO[]> {
    const { client } = await this.requireModeratorIdentity();
    const bounded = Math.max(1, Math.min(100, limit));

    const { data, error } = await client
      .from('moderation_audit_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(bounded);

    if (error) {
      throw mapSupabaseError(error);
    }

    return ((data ?? []) as SupabaseModerationAuditRow[]).map((row) => ({
      auditId: row.id,
      actorId: row.actor_id,
      targetId: row.target_id,
      reportId: row.report_id,
      action: row.action,
      reason: row.reason,
      timestampIso: row.created_at,
    }));
  }
}
