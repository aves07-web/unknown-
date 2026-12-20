import React, { useEffect, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { SafetyReportReason, isDomainError } from '../../domain';
import { Button, Card, ModalSheet } from '../../components/ui';
import { useI18n } from '../../i18n';
import { getSafetyRepository } from '../../repositories';

export interface AnonymousSafetyDialogsProps {
  sessionId: string;
  mode: 'none' | 'report' | 'block';
  onClose: () => void;
  onReportSubmitted: (message: string) => void;
  onBlocked: () => void;
}

const REPORT_REASONS: SafetyReportReason[] = [
  'UNSPECIFIED',
  'HARASSMENT',
  'THREATS_VIOLENCE',
  'SEXUAL_HARASSMENT',
  'NON_CONSENSUAL_CONTENT',
  'UNDERAGE_SUSPICION',
  'SCAM_FRAUD',
  'IMPERSONATION_OR_FAKE',
  'SPAM',
  'OTHER',
];

export function AnonymousSafetyDialogs({
  sessionId,
  mode,
  onClose,
  onReportSubmitted,
  onBlocked,
}: AnonymousSafetyDialogsProps) {
  const { t } = useI18n();
  const safetyRepo = useMemo(() => getSafetyRepository(), []);

  const [reason, setReason] = useState<SafetyReportReason>('UNSPECIFIED');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'none') {
      setError(undefined);
    }
  }, [mode]);

  const handleConfirmBlock = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await safetyRepo.blockTarget('ANONYMOUS_SESSION', sessionId);
      onBlocked();
      onClose();
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReport = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await safetyRepo.submitReport({
        targetType: 'ANONYMOUS_SESSION',
        targetId: sessionId,
        reason,
        details,
      });
      setDetails('');
      setReason('UNSPECIFIED');
      onReportSubmitted(t('anonymous.reportLockedNotice'));
      onClose();
    } catch (err) {
      setError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalSheet
        open={mode === 'block'}
        onClose={onClose}
        title={t('anonymous.blockConfirmTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('anonymous.blockConfirmBody')}
          </p>
          {error ? (
            <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              fullWidth
              disabled={busy}
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={busy}
              onClick={() => void handleConfirmBlock()}
            >
              {t('anonymous.blockConfirmButton')}
            </Button>
          </div>
        </div>
      </ModalSheet>

      <ModalSheet
        open={mode === 'report'}
        onClose={onClose}
        title={t('anonymous.reportModalTitle')}
        closeLabel={t('common.close')}
      >
        <Card padding="md">
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            className="flex flex-col gap-3.5"
          >
            <div className="rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] p-3 flex items-start gap-2.5">
              <ShieldAlert
                className="w-4 h-4 text-[#9B1C2E] dark:text-[#F06475] shrink-0 mt-0.5 stroke-[1.75]"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {t('anonymous.reportPreservesNotice')}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="anon-report-reason"
                className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
              >
                {t('anonymous.reportReasonOptionalLabel')}
              </label>
              <select
                id="anon-report-reason"
                value={reason}
                onChange={(e) =>
                  setReason(e.target.value as SafetyReportReason)
                }
                disabled={busy}
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {t(`discover.reportReasons.${r}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="anon-report-details"
                className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
              >
                {t('anonymous.reportDetailsOptionalLabel')}
              </label>
              <textarea
                id="anon-report-details"
                rows={3}
                maxLength={500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={t('discover.reportDetailsPlaceholder')}
                disabled={busy}
                className="w-full px-3 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none resize-none"
              />
            </div>

            {error ? (
              <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                {error}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={onClose}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="danger" loading={busy}>
                {t('discover.reportSubmitButton')}
              </Button>
            </div>
          </form>
        </Card>
      </ModalSheet>
    </>
  );
}
