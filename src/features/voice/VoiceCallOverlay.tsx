import React, { useMemo, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  ShieldAlert,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getVoiceQuotaPolicy } from '../../config/voiceQuotas';
import { SafetyReportReason, isDomainError } from '../../domain';
import { Avatar, Button, Card, ModalSheet } from '../../components/ui';
import { useI18n } from '../../i18n';
import { getSafetyRepository } from '../../repositories';
import { useVoiceCall } from './VoiceCallContext';

const REPORT_REASONS: SafetyReportReason[] = [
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

function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VoiceCallOverlay() {
  const { locale, t } = useI18n();
  const safetyRepo = useMemo(() => getSafetyRepository(), []);
  const {
    activeCall,
    incomingCall,
    quota,
    quotaExceededOpen,
    muted,
    speakerOn,
    elapsedSeconds,
    micStatus,
    callNotice,
    clearCallNotice,
    closeQuotaExceeded,
    acceptIncomingCall,
    declineIncomingCall,
    endActiveCall,
    toggleMute,
    toggleSpeaker,
    isMockMode,
    previewSimulatePeerAccept,
    previewSimulatePeerReject,
    previewSimulateBlockedCaller,
  } = useVoiceCall();

  const [safetySheet, setSafetySheet] = useState<'none' | 'block' | 'report'>(
    'none'
  );
  const [reportReason, setReportReason] =
    useState<SafetyReportReason>('HARASSMENT');
  const [reportDetails, setReportDetails] = useState('');
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [safetyError, setSafetyError] = useState<string | undefined>();
  const [safetyFeedback, setSafetyFeedback] = useState<string | undefined>();

  const freePolicy = useMemo(() => getVoiceQuotaPolicy('FREE'), []);
  const premiumPolicy = useMemo(() => getVoiceQuotaPolicy('PREMIUM'), []);

  const handleConfirmInCallBlock = async () => {
    if (!activeCall) return;
    setSafetyBusy(true);
    setSafetyError(undefined);
    try {
      await safetyRepo.blockTarget(activeCall.scope, activeCall.targetId);
      setSafetySheet('none');
      await endActiveCall();
    } catch (err) {
      setSafetyError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setSafetyBusy(false);
    }
  };

  const handleSubmitInCallReport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeCall) return;
    setSafetyBusy(true);
    setSafetyError(undefined);
    try {
      await safetyRepo.submitReport({
        targetType: activeCall.scope,
        targetId: activeCall.targetId,
        reason: reportReason,
        details: reportDetails,
      });
      setReportDetails('');
      setSafetySheet('none');
      setSafetyFeedback(t('discover.reportSubmitted'));
    } catch (err) {
      setSafetyError(isDomainError(err) ? err.message : t('auth.genericError'));
    } finally {
      setSafetyBusy(false);
    }
  };

  const peerLabel = activeCall?.peerLabel || incomingCall?.peerLabel || t('voice.memberFallback');

  return (
    <>
      {/* Call Lifecycle Notice Toast */}
      {callNotice && !activeCall && !incomingCall ? (
        <div
          role="status"
          className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[416px] rounded-[12px] bg-[#FFFFFF] dark:bg-[#111111] border border-[#E4E4E7] dark:border-[#262626] px-3.5 py-2.5 flex items-center justify-between gap-2"
        >
          <p className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {callNotice}
          </p>
          <button
            type="button"
            onClick={clearCallNotice}
            aria-label={t('common.close')}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer"
          >
            <X className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Incoming Call Banner / Sheet (NEVER paywalled) */}
      {incomingCall && !activeCall ? (
        <div
          role="dialog"
          aria-label={t('voice.incomingTitle')}
          className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] safe-x z-50 px-3 flex justify-center pointer-events-none"
        >
          <Card
            padding="md"
            className="w-full max-w-[416px] pointer-events-auto bg-[#FFFFFF] dark:bg-[#111111] border border-[#DC2636] dark:border-[#E53945] flex flex-col gap-3"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#DC2636] dark:text-[#E53945] flex items-center justify-center shrink-0">
                <PhoneIncoming
                  className="w-5 h-5 stroke-[1.75]"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-[#DC2636] dark:text-[#E53945]">
                  {incomingCall.scope === 'ANONYMOUS_SESSION'
                    ? t('voice.scopeAnonymous')
                    : t('voice.scopeMatch')}
                </p>
                <p className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {incomingCall.peerLabel || t('voice.memberFallback')}
                </p>
                <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.incomingPrivacyNote')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Button
                variant="danger"
                size="md"
                onClick={() => void declineIncomingCall()}
              >
                <PhoneOff className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                {t('voice.declineButton')}
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => void acceptIncomingCall()}
              >
                <Phone className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                {t('voice.acceptButton')}
              </Button>
            </div>
          </Card>
        </div>
      ) : null}

      {/* Full-Viewport Outgoing Ringing / Active Call Screen */}
      {activeCall ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('voice.activeCallLabel')}
          className="fixed inset-0 z-50 bg-[#FFFFFF] dark:bg-[#000000] flex justify-center"
        >
          <div className="w-full max-w-[440px] h-full flex flex-col justify-between px-5 pt-6 pb-8 safe-top safe-bottom safe-x">
            {/* Top Bar: Privacy Scope + Instant Report / Block */}
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {activeCall.scope === 'ANONYMOUS_SESSION'
                    ? t('voice.scopeAnonymous')
                    : t('voice.scopeMatch')}
                </p>
                <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.p2pNoRecordNote')}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSafetyError(undefined);
                    setSafetySheet('report');
                  }}
                  aria-label={t('discover.reportAction')}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111] text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSafetyError(undefined);
                    setSafetySheet('block');
                  }}
                  aria-label={t('discover.blockAction')}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] hover:opacity-90 cursor-pointer"
                >
                  <UserX className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Center Focal Identity & Timer */}
            <div className="flex flex-col items-center text-center gap-4 my-auto py-4">
              <Avatar
                alt={peerLabel}
                initials={peerLabel.slice(0, 2)}
                size="xl"
              />

              <div className="flex flex-col gap-1">
                <h2 className="text-xl font-semibold text-[#09090B] dark:text-[#FAFAFA] text-balance">
                  {peerLabel}
                </h2>

                {activeCall.status === 'RINGING' ? (
                  <p className="text-sm text-[#71717A] dark:text-[#A1A1AA]">
                    {t('voice.statusRinging')}
                  </p>
                ) : (
                  <div className="flex flex-col items-center gap-1">
                    <p className="text-2xl font-semibold tabular-nums tracking-tight text-[#09090B] dark:text-[#FAFAFA]">
                      {formatDuration(elapsedSeconds)}
                      <span className="text-sm font-normal text-[#71717A] dark:text-[#A1A1AA]">
                        {' '}
                        / {formatDuration(activeCall.maxDurationSeconds)}
                      </span>
                    </p>
                    <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
                      {t('voice.statusConnectedP2P')}
                    </p>
                  </div>
                )}

                {micStatus === 'DENIED' || micStatus === 'UNAVAILABLE' ? (
                  <p className="text-xs text-[#7E5100] dark:text-[#FFD470] max-w-[280px] pt-1">
                    {t('voice.micUnavailableNote')}
                  </p>
                ) : null}

                {safetyFeedback ? (
                  <p className="text-xs text-[#246B45] dark:text-[#6DD39C] pt-1">
                    {safetyFeedback}
                  </p>
                ) : null}
              </div>

              {/* Preview-only Outgoing Call QA Helpers (mock mode only) */}
              {isMockMode && activeCall.status === 'RINGING' ? (
                <Card padding="sm" className="w-full flex flex-col gap-2 mt-2">
                  <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                    {t('voice.previewQaLabel')}
                  </span>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void previewSimulatePeerAccept()}
                    >
                      {t('voice.previewPeerAccept')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void previewSimulatePeerReject()}
                    >
                      {t('voice.previewPeerDecline')}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void previewSimulateBlockedCaller()}
                    >
                      {t('voice.previewBlockedReject')}
                    </Button>
                  </div>
                </Card>
              ) : null}
            </div>

            {/* Bottom Call Action Controls (Mute, Hang Up, Speaker) */}
            <div className="flex items-center justify-center gap-6">
              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-pressed={muted}
                  aria-label={muted ? t('voice.unmuteLabel') : t('voice.muteLabel')}
                  className={[
                    'w-14 h-14 rounded-full inline-flex items-center justify-center border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                    muted
                      ? 'bg-[#09090B] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#000000] border-[#09090B] dark:border-[#FAFAFA]'
                      : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border-[#E4E4E7] dark:border-[#262626]',
                  ].join(' ')}
                >
                  {muted ? (
                    <MicOff className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
                  ) : (
                    <Mic className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
                  )}
                </button>
                <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {muted ? t('voice.mutedText') : t('voice.muteLabel')}
                </span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  aria-label={t('voice.endCallLabel')}
                  className="w-16 h-16 rounded-full inline-flex items-center justify-center bg-[#9B1C2E] hover:bg-[#7D1524] text-[#FFFFFF] dark:bg-[#F06475] dark:hover:bg-[#DF5163] dark:text-[#000000] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9B1C2E] dark:focus-visible:ring-[#F06475]"
                >
                  <PhoneOff className="w-6 h-6 stroke-[1.75]" aria-hidden="true" />
                </button>
                <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.endCallLabel')}
                </span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleSpeaker}
                  aria-pressed={speakerOn}
                  aria-label={t('voice.speakerLabel')}
                  className={[
                    'w-14 h-14 rounded-full inline-flex items-center justify-center border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
                    !speakerOn
                      ? 'bg-[#FFFFFF] dark:bg-[#111111] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626]'
                      : 'bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#DC2636] dark:text-[#E53945] border-[#F2C6CA] dark:border-[#593038]',
                  ].join(' ')}
                >
                  {speakerOn ? (
                    <Volume2 className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
                  )}
                </button>
                <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.speakerLabel')}
                </span>
              </div>
            </div>
          </div>

          {/* Mid-Call Block Confirmation Sheet */}
          <ModalSheet
            open={safetySheet === 'block'}
            onClose={() => setSafetySheet('none')}
            title={t('discover.blockConfirmTitle')}
            closeLabel={t('common.close')}
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.inCallBlockConfirmBody')}
              </p>
              {safetyError ? (
                <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                  {safetyError}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={safetyBusy}
                  onClick={() => setSafetySheet('none')}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="danger"
                  fullWidth
                  loading={safetyBusy}
                  onClick={() => void handleConfirmInCallBlock()}
                >
                  {t('discover.blockConfirmButton')}
                </Button>
              </div>
            </div>
          </ModalSheet>

          {/* Mid-Call Structured Report Sheet */}
          <ModalSheet
            open={safetySheet === 'report'}
            onClose={() => setSafetySheet('none')}
            title={t('discover.reportTitle')}
            closeLabel={t('common.close')}
          >
            <Card padding="md">
              <form
                onSubmit={(e) => void handleSubmitInCallReport(e)}
                className="flex flex-col gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="voice-report-reason"
                    className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    {t('discover.reportReasonLabel')}
                  </label>
                  <select
                    id="voice-report-reason"
                    value={reportReason}
                    onChange={(e) =>
                      setReportReason(e.target.value as SafetyReportReason)
                    }
                    disabled={safetyBusy}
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
                    htmlFor="voice-report-details"
                    className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    {t('discover.reportDetailsLabel')}
                  </label>
                  <textarea
                    id="voice-report-details"
                    rows={3}
                    maxLength={500}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder={t('discover.reportDetailsPlaceholder')}
                    disabled={safetyBusy}
                    className="w-full px-3 py-2 text-sm rounded-[8px] bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945] focus:outline-none resize-none"
                  />
                </div>

                {safetyError ? (
                  <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">
                    {safetyError}
                  </p>
                ) : null}

                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('voice.noCallAudioRecordedNote')}
                </p>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <Button
                    variant="secondary"
                    disabled={safetyBusy}
                    onClick={() => setSafetySheet('none')}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button type="submit" variant="danger" loading={safetyBusy}>
                    {t('discover.reportSubmitButton')}
                  </Button>
                </div>
              </form>
            </Card>
          </ModalSheet>
        </div>
      ) : null}

      {/* Outbound Voice Quota Reached Informational Sheet */}
      <ModalSheet
        open={quotaExceededOpen}
        onClose={closeQuotaExceeded}
        title={t('voice.quotaReachedTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('voice.quotaReachedBody')
              .replace('{used}', String(quota?.usedTodayCalls ?? freePolicy.dailyLimitCalls))
              .replace('{limit}', String(quota?.dailyLimitCalls ?? freePolicy.dailyLimitCalls))}
          </p>

          <Card padding="md" className="flex flex-col gap-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.currentTierLabel')}
              </span>
              <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                {quota?.tier === 'PREMIUM' ? t('voice.tierPremium') : t('voice.tierFree')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.callsTodayLabel')}
              </span>
              <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                {quota?.usedTodayCalls ?? 0} / {quota?.dailyLimitCalls ?? freePolicy.dailyLimitCalls}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.resetsAtLabel')}
              </span>
              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                {quota
                  ? new Date(quota.resetsAtIso).toLocaleTimeString(
                      locale === 'bn' ? 'bn-BD' : 'en-US',
                      { hour: 'numeric', minute: '2-digit' }
                    )
                  : '00:00 UTC'}
              </span>
            </div>
          </Card>

          <Card padding="md" className="flex flex-col gap-2 bg-[#FFFFFF] dark:bg-[#000000]">
            <h3 className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {t('voice.tierComparisonHeading')}
            </h3>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#71717A] dark:text-[#A1A1AA]">
                {t('voice.tierFree')}
              </span>
              <span className="text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                {t('voice.tierAllowanceFormat')
                  .replace('{calls}', String(freePolicy.dailyLimitCalls))
                  .replace('{mins}', String(Math.round(freePolicy.maxCallDurationSeconds / 60)))}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#DC2636] dark:text-[#E53945]">
                {t('voice.tierPremium')}
              </span>
              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA] tabular-nums">
                {t('voice.tierAllowanceFormat')
                  .replace('{calls}', String(premiumPolicy.dailyLimitCalls))
                  .replace('{mins}', String(Math.round(premiumPolicy.maxCallDurationSeconds / 60)))}
              </span>
            </div>
          </Card>

          <p className="text-xs leading-relaxed text-[#246B45] dark:text-[#6DD39C]">
            {t('voice.neverPaywalledNote')}
          </p>

          <Button variant="primary" fullWidth onClick={closeQuotaExceeded}>
            {t('common.close')}
          </Button>
        </div>
      </ModalSheet>
    </>
  );
}
