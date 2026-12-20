import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  EyeOff,
  FileText,
  Lock,
  MessageSquareWarning,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserX,
  XCircle,
} from 'lucide-react';
import {
  AuditEventDTO,
  ModerationActionType,
  ModerationReportItemDTO,
  isDomainError,
  isModerationAdminRole,
  validateModerationActionReason,
} from '../../domain';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import { getSafetyRepository } from '../../repositories';
import { useAuth } from '../auth/AuthContext';

export interface ModerationAdminViewProps {
  onBack: () => void;
}

type ConsoleTab = 'OPEN' | 'REPORTED_CHATS' | 'RESOLVED' | 'AUDIT';

export function ModerationAdminView({ onBack }: ModerationAdminViewProps) {
  const { locale, t } = useI18n();
  const { identity } = useAuth();
  const safetyRepo = useMemo(() => getSafetyRepository(), []);

  const isAdmin = isModerationAdminRole(identity?.role);

  const [tab, setTab] = useState<ConsoleTab>('OPEN');
  const [reports, setReports] = useState<ModerationReportItemDTO[]>([]);
  const [audits, setAudits] = useState<AuditEventDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [queueItems, auditItems] = await Promise.all([
        safetyRepo.listModerationQueue(),
        safetyRepo.listAuditEvents(50),
      ]);
      setReports(queueItems);
      setAudits(auditItems);
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, safetyRepo, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Strict defense-in-depth RBAC guard inside component
  if (!isAdmin) {
    return (
      <div className="py-6 flex flex-col gap-4">
        <EmptyState
          icon={<Lock className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />}
          title={t('moderation.accessDeniedTitle')}
          body={t('moderation.accessDeniedBody')}
          actionLabel={t('moderation.returnToApp')}
          onAction={onBack}
        />
      </div>
    );
  }

  const formatDateTime = (iso: string) =>
    new Date(iso).toLocaleString(locale === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  const formatDateOnly = (iso: string) =>
    new Date(iso).toLocaleDateString(locale === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  const actionLabel = (action: ModerationActionType) => {
    if (action === 'DELETE_CHAT_PERMANENTLY') {
      return t('moderation.actionDeleteChat');
    }
    if (action === 'DISMISS') return t('moderation.actionDismiss');
    if (action === 'WARN_USER') return t('moderation.actionWarn');
    if (action === 'HIDE_PHOTO') return t('moderation.actionHidePhoto');
    return t('moderation.actionBan');
  };

  const defaultAuditNote = (action: ModerationActionType): string => {
    if (action === 'DELETE_CHAT_PERMANENTLY') {
      return 'Admin permanently deleted reported chat messages and closed report.';
    }
    if (action === 'DISMISS') {
      return 'Admin dismissed report after review.';
    }
    if (action === 'WARN_USER') {
      return 'Admin issued formal safety warning to reported account.';
    }
    if (action === 'HIDE_PHOTO') {
      return 'Admin hid profile photos pending policy compliance.';
    }
    return 'Admin banned reported account for safety violation.';
  };

  const surfaceLabel = (source: ModerationReportItemDTO['targetType']) => {
    if (source === 'MATCH') return t('moderation.sourceMatch');
    if (source === 'ANONYMOUS_SESSION') return t('moderation.sourceAnonymous');
    return t('moderation.sourceProfile');
  };

  const handleApplyAction = async (
    reportId: string,
    action: ModerationActionType
  ) => {
    const rawDraft = (reasonDrafts[reportId] ?? '').trim();
    const resolvedReason = rawDraft || defaultAuditNote(action);
    try {
      validateModerationActionReason(resolvedReason);
    } catch {
      setActionErrors((prev) => ({
        ...prev,
        [reportId]: t('moderation.actionReasonError'),
      }));
      return;
    }

    setBusyReportId(reportId);
    setActionErrors((prev) => {
      const next = { ...prev };
      delete next[reportId];
      return next;
    });

    try {
      await safetyRepo.applyModerationAction({
        reportId,
        action,
        reason: resolvedReason,
      });
      setReasonDrafts((prev) => {
        const next = { ...prev };
        delete next[reportId];
        return next;
      });
      await loadData();
    } catch (err) {
      setActionErrors((prev) => ({
        ...prev,
        [reportId]: isDomainError(err) ? err.message : t('auth.genericError'),
      }));
    } finally {
      setBusyReportId(null);
    }
  };

  const openReports = reports.filter((r) => r.status === 'OPEN');
  const reportedChatReports = reports.filter(
    (r) => r.status === 'OPEN' && r.targetType === 'ANONYMOUS_SESSION'
  );
  const resolvedReports = reports.filter((r) => r.status === 'RESOLVED');

  const displayedReports =
    tab === 'REPORTED_CHATS'
      ? reportedChatReports
      : tab === 'RESOLVED'
        ? resolvedReports
        : openReports;

  return (
    <div className="flex flex-col gap-4">
      {/* Admin Console Top Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('moderation.backToApp')}
            className="min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-full text-[#2D1619] dark:text-[#F7ECEE] hover:bg-[#FBF0EC] dark:hover:bg-[#2E1E22] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]"
          >
            <ArrowLeft className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-lg font-semibold text-[#2D1619] dark:text-[#F7ECEE] truncate">
              {t('moderation.title')}
            </h1>
            <Badge tone="accent">{t('moderation.roleBadge')}</Badge>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          aria-label={t('common.refresh')}
          className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-full text-[#75565B] dark:text-[#B89AA0] hover:text-[#2D1619] dark:hover:text-[#F7ECEE] hover:bg-[#FBF0EC] dark:hover:bg-[#2E1E22] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]"
        >
          <RefreshCw className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
        </button>
      </div>

      {/* Scope Disclosure Notice */}
      <Card padding="sm" className="bg-[#FFF8F5] dark:bg-[#191012]">
        <p className="text-xs leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
          {t('moderation.scopeNotice')}
        </p>
      </Card>

      {/* Segmented Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-[8px] bg-[#FBF0EC] dark:bg-[#2E1E22] border border-[#EEDCD6] dark:border-[#3B252A]">
        {(
          [
            {
              id: 'OPEN',
              label: `${t('moderation.tabOpen')} (${openReports.length})`,
            },
            {
              id: 'REPORTED_CHATS',
              label: `${t('moderation.tabReportedChats')} (${reportedChatReports.length})`,
            },
            {
              id: 'RESOLVED',
              label: `${t('moderation.tabResolved')} (${resolvedReports.length})`,
            },
            {
              id: 'AUDIT',
              label: `${t('moderation.tabAudit')} (${audits.length})`,
            },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={active}
              className={[
                'min-h-[40px] px-2 rounded-[6px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums truncate',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]',
                active
                  ? 'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A]'
                  : 'text-[#75565B] dark:text-[#B89AA0] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2.5 text-xs text-[#9B1C2E] dark:text-[#F06475]"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="flex flex-col gap-3">
          <SkeletonRow lines={3} showAvatar={false} label={t('moderation.loadingLabel')} />
          <SkeletonRow lines={3} showAvatar={false} label={t('moderation.loadingLabel')} />
        </div>
      ) : tab === 'AUDIT' ? (
        audits.length === 0 ? (
          <EmptyState
            icon={<FileText className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />}
            title={t('moderation.emptyAuditTitle')}
            body={t('moderation.emptyAuditBody')}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {audits.map((ev) => (
              <Card key={ev.auditId} padding="md" className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                    {actionLabel(ev.action)}
                  </span>
                  <span className="text-[11px] text-[#75565B] dark:text-[#B89AA0] tabular-nums">
                    {formatDateTime(ev.timestampIso)}
                  </span>
                </div>
                <p className="text-xs text-[#2D1619] dark:text-[#F7ECEE] leading-relaxed">
                  {ev.reason}
                </p>
                <p className="text-[11px] text-[#75565B] dark:text-[#B89AA0] font-mono truncate">
                  {ev.reportId} · {t('moderation.auditActor')}: {ev.actorId} ·{' '}
                  {t('moderation.auditTarget')}: {ev.targetId}
                </p>
              </Card>
            ))}
          </div>
        )
      ) : displayedReports.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />}
          title={
            tab === 'RESOLVED'
              ? t('moderation.emptyResolvedTitle')
              : tab === 'REPORTED_CHATS'
                ? t('moderation.emptyReportedChatsTitle')
                : t('moderation.emptyOpenTitle')
          }
          body={
            tab === 'RESOLVED'
              ? t('moderation.emptyResolvedBody')
              : tab === 'REPORTED_CHATS'
                ? t('moderation.emptyReportedChatsBody')
                : t('moderation.emptyOpenBody')
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {displayedReports.map((report) => {
            const draft = reasonDrafts[report.reportId] ?? '';
            const actionError = actionErrors[report.reportId];
            const isBusy = busyReportId === report.reportId;

            const threadMessages =
              report.evidence.fullMessages &&
              report.evidence.fullMessages.length >=
                report.evidence.boundedMessages.length
                ? report.evidence.fullMessages
                : report.evidence.boundedMessages;

            const statusMarkers: string[] = [];
            if ((report.targetWarningsCount ?? 0) > 0) {
              statusMarkers.push(
                t('moderation.warningsCount').replace(
                  '{count}',
                  String(report.targetWarningsCount)
                )
              );
            }
            if (report.targetPhotosHidden) {
              statusMarkers.push(t('moderation.photosHiddenFlag'));
            }
            if (report.targetSuspended) {
              statusMarkers.push(t('moderation.suspendedFlag'));
            }

            return (
              <Card key={report.reportId} padding="md" className="flex flex-col gap-3">
                {/* Report Meta */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[#75565B] dark:text-[#B89AA0] tabular-nums">
                      {report.reportId} · {surfaceLabel(report.targetType)} ·{' '}
                      {formatDateTime(report.submittedAtIso)}
                    </p>
                    {report.lockedForReview ? (
                      <Badge tone="warning">
                        <Lock className="w-3 h-3 stroke-[2]" aria-hidden="true" />
                        {t('moderation.lockedForReviewBadge')}
                      </Badge>
                    ) : report.status === 'RESOLVED' ? (
                      <Badge tone="neutral">
                        <CheckCircle2 className="w-3 h-3 stroke-[2]" aria-hidden="true" />
                        {t('moderation.tabResolved')}
                      </Badge>
                    ) : null}
                  </div>

                  <h2 className="text-sm font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                    {t(`discover.reportReasons.${report.reason}`)}
                  </h2>

                  <div className="grid grid-cols-1 gap-0.5 text-xs text-[#2D1619] dark:text-[#F7ECEE]">
                    <p>
                      <span className="text-[#75565B] dark:text-[#B89AA0]">
                        {t('moderation.reportedAccountLabel')}:{' '}
                      </span>
                      {report.targetLabel}
                      <span className="text-[#75565B] dark:text-[#B89AA0] font-mono">
                        {' '}
                        ({report.targetProfileId})
                      </span>
                    </p>
                    {report.reporterId ? (
                      <p className="truncate">
                        <span className="text-[#75565B] dark:text-[#B89AA0]">
                          {t('moderation.reporterIdLabel')}:{' '}
                        </span>
                        <span className="font-mono">{report.reporterId}</span>
                      </p>
                    ) : null}
                    {report.sessionId ? (
                      <p className="truncate">
                        <span className="text-[#75565B] dark:text-[#B89AA0]">
                          {t('moderation.sessionIdLabel')}:{' '}
                        </span>
                        <span className="font-mono">{report.sessionId}</span>
                        {report.sessionStatus ? ` · ${report.sessionStatus}` : ''}
                      </p>
                    ) : null}
                  </div>

                  {statusMarkers.length > 0 ? (
                    <p className="text-[11px] font-medium text-[#7E5100] dark:text-[#FFD470]">
                      {statusMarkers.join(' · ')}
                    </p>
                  ) : null}
                </div>

                {/* Reporter Written Context */}
                <div className="rounded-[8px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFF8F5] dark:bg-[#191012] px-3 py-2 flex flex-col gap-0.5">
                  <span className="text-[11px] font-medium text-[#75565B] dark:text-[#B89AA0]">
                    {t('moderation.detailsLabel')}
                  </span>
                  <p className="text-xs leading-relaxed text-[#2D1619] dark:text-[#F7ECEE]">
                    {report.details || t('moderation.noDetails')}
                  </p>
                </div>

                {/* Full Retained Message Log */}
                <div className="rounded-[8px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFF8F5] dark:bg-[#191012] px-3 py-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-[#2D1619] dark:text-[#F7ECEE] inline-flex items-center gap-1.5">
                        <MessageSquareWarning
                          className="w-3.5 h-3.5 text-[#C83E4D] dark:text-[#E05A68] stroke-[1.75]"
                          aria-hidden="true"
                        />
                        {report.targetType === 'ANONYMOUS_SESSION'
                          ? t('moderation.fullThreadHeading')
                          : t('moderation.evidenceHeading')}
                      </span>
                      <span className="text-[11px] text-[#75565B] dark:text-[#B89AA0] tabular-nums">
                        {t('moderation.evidenceRetention')
                          .replace('{days}', String(report.evidence.retentionDays))
                          .replace(
                            '{date}',
                            formatDateOnly(report.evidence.retentionExpiresAtIso)
                          )}
                      </span>
                    </div>
                    <Badge tone="neutral" className="tabular-nums">
                      {threadMessages.length}
                    </Badge>
                  </div>

                  {threadMessages.length === 0 ? (
                    <p className="text-xs text-[#75565B] dark:text-[#B89AA0]">
                      {t('moderation.evidenceEmpty')}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 border-t border-[#EEDCD6] dark:border-[#3B252A] pt-2 max-h-72 overflow-y-auto pr-1">
                      {threadMessages.map((msg, idx) => (
                        <div
                          key={`${msg.messageId ?? report.evidence.evidenceId}_${idx}`}
                          className="rounded-[6px] border border-[#EEDCD6] dark:border-[#3B252A] bg-[#FFFFFF] dark:bg-[#24171A] px-2.5 py-2 text-xs leading-snug"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-0.5">
                            <span className="font-semibold text-[#2D1619] dark:text-[#F7ECEE]">
                              {msg.senderRole === 'REPORTER'
                                ? t('moderation.roleReporter')
                                : t('moderation.roleReported')}
                              {msg.senderAlias ? ` (${msg.senderAlias})` : ''}
                            </span>
                            <span className="text-[11px] text-[#75565B] dark:text-[#B89AA0] tabular-nums">
                              {formatDateTime(msg.sentAtIso)}
                            </span>
                          </div>
                          {msg.senderId ? (
                            <p className="text-[10px] font-mono text-[#75565B] dark:text-[#B89AA0] mb-1 truncate">
                              {t('moderation.senderIdPrefix')}: {msg.senderId}
                            </p>
                          ) : null}
                          <p className="text-[#2D1619] dark:text-[#F7ECEE] whitespace-pre-wrap break-words">
                            {msg.bodyExcerpt}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Action Form (Open) OR Resolution Summary (Resolved) */}
                {report.status === 'OPEN' ? (
                  <div className="border-t border-[#EEDCD6] dark:border-[#3B252A] pt-3 flex flex-col gap-2.5">
                    <label
                      htmlFor={`mod-reason-${report.reportId}`}
                      className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]"
                    >
                      {t('moderation.actionReasonOptionalLabel')}
                    </label>
                    <input
                      id={`mod-reason-${report.reportId}`}
                      type="text"
                      maxLength={300}
                      value={draft}
                      disabled={isBusy}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReasonDrafts((prev) => ({
                          ...prev,
                          [report.reportId]: val,
                        }));
                        if (actionError) {
                          setActionErrors((prev) => {
                            const next = { ...prev };
                            delete next[report.reportId];
                            return next;
                          });
                        }
                      }}
                      placeholder={t('moderation.actionReasonPlaceholder')}
                      className="w-full min-h-[44px] px-3 py-2 text-xs rounded-[8px] bg-[#FFFFFF] dark:bg-[#191012] text-[#2D1619] dark:text-[#F7ECEE] placeholder:text-[#75565B] dark:placeholder:text-[#B89AA0] border border-[#EEDCD6] dark:border-[#3B252A] focus:outline-none focus:ring-2 focus:ring-[#C83E4D] dark:focus:ring-[#E05A68]"
                    />

                    {actionError ? (
                      <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                        {actionError}
                      </p>
                    ) : null}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        loading={isBusy}
                        onClick={() =>
                          void handleApplyAction(
                            report.reportId,
                            'DELETE_CHAT_PERMANENTLY'
                          )
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                        {t('moderation.actionDeleteChat')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isBusy}
                        onClick={() => void handleApplyAction(report.reportId, 'DISMISS')}
                      >
                        <XCircle className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                        {t('moderation.actionDismiss')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isBusy}
                        onClick={() =>
                          void handleApplyAction(report.reportId, 'WARN_USER')
                        }
                      >
                        <AlertTriangle
                          className="w-3.5 h-3.5 stroke-[1.75]"
                          aria-hidden="true"
                        />
                        {t('moderation.actionWarn')}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={isBusy}
                        onClick={() =>
                          void handleApplyAction(report.reportId, 'SUSPEND_ACCOUNT')
                        }
                      >
                        <UserX className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                        {t('moderation.actionBan')}
                      </Button>
                      {report.targetType !== 'ANONYMOUS_SESSION' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          fullWidth
                          loading={isBusy}
                          onClick={() =>
                            void handleApplyAction(report.reportId, 'HIDE_PHOTO')
                          }
                          className="sm:col-span-2"
                        >
                          <EyeOff className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
                          {t('moderation.actionHidePhoto')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="border-t border-[#EEDCD6] dark:border-[#3B252A] pt-2.5 flex flex-col gap-1 text-xs text-[#75565B] dark:text-[#B89AA0] tabular-nums">
                    <span>
                      {report.resolutionAction && report.resolvedAtIso
                        ? t('moderation.resolvedSummary')
                            .replace('{action}', actionLabel(report.resolutionAction))
                            .replace('{date}', formatDateTime(report.resolvedAtIso))
                        : ''}
                    </span>
                    {report.resolvedByAdminId ? (
                      <span className="text-[11px] font-mono truncate">
                        {t('moderation.resolvedByAdminLabel')}: {report.resolvedByAdminId}
                      </span>
                    ) : null}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
