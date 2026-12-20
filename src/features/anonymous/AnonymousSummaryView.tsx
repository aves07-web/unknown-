import { useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck, UserX } from 'lucide-react';
import { AnonymousSessionDTO } from '../../domain';
import { Button, Card } from '../../components/ui';
import { useI18n } from '../../i18n';
import { AnonymousSafetyDialogs } from './AnonymousSafetyDialogs';

export interface AnonymousSummaryViewProps {
  session: AnonymousSessionDTO;
  initialBlocked?: boolean;
  initialReported?: boolean;
  onReenterQueue: () => void;
}

export function AnonymousSummaryView({
  session,
  initialBlocked = false,
  initialReported = false,
  onReenterQueue,
}: AnonymousSummaryViewProps) {
  const { locale, t } = useI18n();
  const [safetyMode, setSafetyMode] = useState<'none' | 'report' | 'block'>(
    'none'
  );
  const [reported, setReported] = useState(initialReported);
  const [reportNotice, setReportNotice] = useState<string | undefined>(() =>
    initialReported ? t('anonymous.reportLockedNotice') : undefined
  );
  const [blocked, setBlocked] = useState(initialBlocked);

  const isDeclined = session.revealState === 'DECLINED';

  const title = isDeclined
    ? t('anonymous.summaryDeclinedTitle')
    : t('anonymous.summaryEndedTitle');

  const body = reported
    ? t('anonymous.summaryReportedBody')
    : isDeclined
      ? t('anonymous.summaryDeclinedBody')
      : t('anonymous.summaryEndedWipedBody');

  const formattedTime = new Date(
    session.reportedAtIso ?? session.endedAtIso ?? session.serverNowIso
  ).toLocaleTimeString(locale === 'bn' ? 'bn-BD' : 'en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div className="flex flex-col gap-4">
      <Card padding="lg" className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-[#F4F4F5] dark:bg-[#18181B] flex items-center justify-center shrink-0 text-[#71717A] dark:text-[#A1A1AA]">
            {reported ? (
              <ShieldCheck className="w-5 h-5 stroke-[1.75] text-[#246B45] dark:text-[#6DD39C]" aria-hidden="true" />
            ) : (
              <Lock className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] tabular-nums">
              {session.peerAlias} · {formattedTime}
            </p>
            <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {title}
            </h2>
            <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              {body}
            </p>
          </div>
        </div>
      </Card>

      <Card padding="md" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
            {t('anonymous.summarySafetyHeading')}
          </h3>
          <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('anonymous.summarySafetyBody')}
          </p>
        </div>

        {reportNotice ? (
          <div className="rounded-[8px] border border-[#C5E4D3] dark:border-[#2A4F3B] bg-[#E6F4EC] dark:bg-[#1B3326] px-3 py-2 text-xs text-[#246B45] dark:text-[#6DD39C]">
            {reportNotice}
          </div>
        ) : null}

        {blocked ? (
          <div className="rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] px-3 py-2 text-xs text-[#9B1C2E] dark:text-[#F06475]">
            {t('anonymous.blockSuccessNotice')}
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="danger"
            size="sm"
            disabled={reported}
            onClick={() => setSafetyMode('report')}
          >
            <ShieldAlert className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            {reported
              ? t('anonymous.reportedButtonLabel')
              : t('anonymous.reportButtonShort')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={blocked}
            onClick={() => setSafetyMode('block')}
          >
            <UserX className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
            {t('anonymous.blockParticipant')}
          </Button>
        </div>
      </Card>

      <Button variant="primary" size="lg" fullWidth onClick={onReenterQueue}>
        {t('anonymous.reenterQueueButton')}
      </Button>

      <AnonymousSafetyDialogs
        sessionId={session.sessionId}
        mode={safetyMode}
        onClose={() => setSafetyMode('none')}
        onReportSubmitted={(msg) => {
          setReported(true);
          setReportNotice(msg);
        }}
        onBlocked={() => setBlocked(true)}
      />
    </div>
  );
}
