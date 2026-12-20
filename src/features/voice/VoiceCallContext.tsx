import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getAppEnvironment } from '../../config/env';
import {
  DomainErrorCode,
  VoiceCallScope,
  VoiceCallSessionDTO,
  VoiceQuotaDTO,
  isDomainError,
} from '../../domain';
import { useI18n } from '../../i18n';
import { MockVoiceAdapter, getVoiceRepository } from '../../repositories';
import { useAuth } from '../auth/AuthContext';
import { MicPermissionStatus, WebRtcAudioClient } from './webrtcAudioClient';

interface VoiceCallContextValue {
  activeCall: VoiceCallSessionDTO | null;
  incomingCall: VoiceCallSessionDTO | null;
  quota: VoiceQuotaDTO | null;
  quotaExceededOpen: boolean;
  muted: boolean;
  speakerOn: boolean;
  elapsedSeconds: number;
  micStatus: MicPermissionStatus;
  iceState: RTCPeerConnectionState | 'new';
  callNotice: string | null;
  clearCallNotice: () => void;
  closeQuotaExceeded: () => void;
  refreshQuota: () => Promise<void>;
  startCall: (scope: VoiceCallScope, targetId: string) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  declineIncomingCall: () => Promise<void>;
  endActiveCall: () => Promise<void>;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
  // Preview-only QA helpers in mock mode
  isMockMode: boolean;
  previewSimulateIncomingCall: (
    scope: VoiceCallScope,
    targetId: string
  ) => Promise<void>;
  previewSimulatePeerAccept: () => Promise<void>;
  previewSimulatePeerReject: () => Promise<void>;
  previewSimulateBlockedCaller: () => Promise<void>;
  previewResetDailyQuota: () => Promise<void>;
}

const VoiceCallContext = createContext<VoiceCallContextValue | null>(null);

export function VoiceCallProvider({ children }: { children: React.ReactNode }) {
  const { gateStatus } = useAuth();
  const { t } = useI18n();
  const { apiProvider } = getAppEnvironment();
  const voiceRepo = useMemo(() => getVoiceRepository(), []);

  const mockAdapter =
    apiProvider === 'mock' && voiceRepo instanceof MockVoiceAdapter
      ? voiceRepo
      : null;

  const [activeCall, setActiveCall] = useState<VoiceCallSessionDTO | null>(null);
  const [incomingCall, setIncomingCall] = useState<VoiceCallSessionDTO | null>(
    null
  );
  const [quota, setQuota] = useState<VoiceQuotaDTO | null>(null);
  const [quotaExceededOpen, setQuotaExceededOpen] = useState(false);

  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [micStatus, setMicStatus] = useState<MicPermissionStatus>('IDLE');
  const [iceState, setIceState] = useState<RTCPeerConnectionState | 'new'>(
    'new'
  );
  const [callNotice, setCallNotice] = useState<string | null>(null);

  const rtcRef = useRef<WebRtcAudioClient | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const timeoutSentRef = useRef(false);

  const cleanupMediaAndRtc = useCallback(() => {
    if (rtcRef.current) {
      rtcRef.current.dispose();
      rtcRef.current = null;
    }
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {
        // Ignore cleanup errors
      }
    }
    processedSignalIdsRef.current.clear();
    setMuted(false);
    setMicStatus('IDLE');
    setIceState('new');
    setElapsedSeconds(0);
  }, []);

  const refreshQuota = useCallback(async () => {
    if (gateStatus !== 'AUTHENTICATED') {
      setQuota(null);
      return;
    }
    try {
      const q = await voiceRepo.getVoiceQuota();
      setQuota(q);
    } catch {
      // Ignore quota fetch errors when unauthenticated/loading
    }
  }, [gateStatus, voiceRepo]);

  // Keep voice quota & incoming call subscription synced when authenticated
  useEffect(() => {
    if (gateStatus !== 'AUTHENTICATED') {
      cleanupMediaAndRtc();
      setActiveCall(null);
      setIncomingCall(null);
      setQuota(null);
      return;
    }

    void refreshQuota();
    const unsubIncoming = voiceRepo.subscribeIncomingCalls((incoming) => {
      setIncomingCall(incoming ?? null);
    });

    return () => {
      unsubIncoming();
    };
  }, [cleanupMediaAndRtc, gateStatus, refreshQuota, voiceRepo]);

  // Subscribe to active call state & incoming WebRTC signals
  const activeCallId = activeCall?.callId ?? null;
  useEffect(() => {
    if (!activeCallId) return;

    const unsub = voiceRepo.subscribeCallEvents(
      activeCallId,
      (latestSession, incomingSignals) => {
        setActiveCall(latestSession);

        if (
          latestSession.status === 'ENDED' ||
          latestSession.status === 'REJECTED'
        ) {
          cleanupMediaAndRtc();
          setActiveCall(null);
          void refreshQuota();

          if (latestSession.endedReason === 'BLOCKED') {
            setCallNotice(t('voice.noticeBlocked'));
          } else if (latestSession.endedReason === 'REJECTED') {
            setCallNotice(t('voice.noticeDeclined'));
          } else if (latestSession.endedReason === 'TIMEOUT') {
            setCallNotice(t('voice.noticeMaxDuration'));
          } else {
            setCallNotice(t('voice.noticeEnded'));
          }
          return;
        }

        const rtc = rtcRef.current;
        if (rtc && incomingSignals.length > 0) {
          for (const sig of incomingSignals) {
            const sigKey =
              sig.signalId ??
              `${sig.type}_${sig.sentAtIso ?? ''}_${sig.sdp?.slice(0, 12) ?? ''}`;
            if (processedSignalIdsRef.current.has(sigKey)) continue;
            processedSignalIdsRef.current.add(sigKey);

            void rtc.handleIncomingSignal(sig).then((answerSdp) => {
              if (answerSdp) {
                void voiceRepo
                  .sendSignal(latestSession.callId, {
                    type: 'ANSWER',
                    sdp: answerSdp,
                  })
                  .catch(() => {});
              }
            });
          }
        }
      }
    );

    return () => {
      unsub();
    };
  }, [activeCallId, cleanupMediaAndRtc, refreshQuota, t, voiceRepo]);

  // Enforce server-authoritative max call duration timer on connected call
  useEffect(() => {
    if (!activeCall || activeCall.status !== 'CONNECTED') {
      timeoutSentRef.current = false;
      return;
    }

    const connectedMs = activeCall.connectedAtIso
      ? Date.parse(activeCall.connectedAtIso)
      : Date.now();

    const updateTimer = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - connectedMs) / 1000));
      setElapsedSeconds(Math.min(elapsed, activeCall.maxDurationSeconds));
      if (
        elapsed >= activeCall.maxDurationSeconds &&
        !timeoutSentRef.current
      ) {
        timeoutSentRef.current = true;
        cleanupMediaAndRtc();
        void voiceRepo.endVoiceCall(activeCall.callId).finally(() => {
          setActiveCall(null);
          setCallNotice(t('voice.noticeMaxDuration'));
          void refreshQuota();
        });
      }
    };

    updateTimer();
    const interval = window.setInterval(updateTimer, 250);
    return () => window.clearInterval(interval);
  }, [activeCall, cleanupMediaAndRtc, refreshQuota, t, voiceRepo]);

  // Ensure complete WebRTC + microphone cleanup on provider unmount
  useEffect(() => {
    return () => {
      cleanupMediaAndRtc();
    };
  }, [cleanupMediaAndRtc]);

  const initWebRtcForCall = useCallback(
    async (session: VoiceCallSessionDTO, createOffer: boolean) => {
      cleanupMediaAndRtc();
      const client = new WebRtcAudioClient({
        onIceCandidate: (candidateJson) => {
          void voiceRepo
            .sendSignal(session.callId, {
              type: 'ICE_CANDIDATE',
              candidateJson,
            })
            .catch(() => {});
        },
        onConnectionStateChange: (state) => {
          setIceState(state);
        },
        onRemoteStream: (stream) => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            remoteAudioRef.current.muted = false;
            remoteAudioRef.current.volume = speakerOn ? 1 : 0.45;
            void remoteAudioRef.current.play().catch(() => {});
          }
        },
        onMicStatusChange: setMicStatus,
      });

      rtcRef.current = client;
      await client.initialize(session.iceServers);

      if (createOffer) {
        const offerSdp = await client.createOfferSdp();
        if (offerSdp) {
          await voiceRepo
            .sendSignal(session.callId, {
              type: 'OFFER',
              sdp: offerSdp,
            })
            .catch(() => {});
        }
      }
    },
    [cleanupMediaAndRtc, speakerOn, voiceRepo]
  );

  const startCall = useCallback(
    async (scope: VoiceCallScope, targetId: string) => {
      setCallNotice(null);
      try {
        const session = await voiceRepo.startVoiceCall(scope, targetId);
        setActiveCall(session);
        await refreshQuota();
        await initWebRtcForCall(session, true);
      } catch (err) {
        if (isDomainError(err)) {
          if (err.code === DomainErrorCode.QUOTA_EXCEEDED) {
            await refreshQuota();
            setQuotaExceededOpen(true);
            return;
          }
          if (err.code === DomainErrorCode.BLOCKED_USER) {
            setCallNotice(t('voice.noticeBlocked'));
            return;
          }
          setCallNotice(err.message);
          return;
        }
        setCallNotice(t('auth.genericError'));
      }
    },
    [initWebRtcForCall, refreshQuota, t, voiceRepo]
  );

  const acceptIncomingCall = useCallback(async () => {
    if (!incomingCall) return;
    setCallNotice(null);
    const targetCall = incomingCall;
    try {
      const accepted = await voiceRepo.acceptVoiceCall(targetCall.callId);
      setIncomingCall(null);
      setActiveCall(accepted);
      await initWebRtcForCall(accepted, false);
    } catch (err) {
      setIncomingCall(null);
      cleanupMediaAndRtc();
      if (isDomainError(err) && err.code === DomainErrorCode.BLOCKED_USER) {
        setCallNotice(t('voice.noticeBlocked'));
      } else {
        setCallNotice(
          isDomainError(err) ? err.message : t('auth.genericError')
        );
      }
    }
  }, [cleanupMediaAndRtc, incomingCall, initWebRtcForCall, t, voiceRepo]);

  const declineIncomingCall = useCallback(async () => {
    if (!incomingCall) return;
    const targetId = incomingCall.callId;
    setIncomingCall(null);
    cleanupMediaAndRtc();
    try {
      await voiceRepo.rejectVoiceCall(targetId);
      setCallNotice(t('voice.noticeDeclined'));
    } catch {
      // Ignore reject cleanup error
    }
  }, [cleanupMediaAndRtc, incomingCall, t, voiceRepo]);

  const endActiveCall = useCallback(async () => {
    if (!activeCall) return;
    const targetId = activeCall.callId;
    cleanupMediaAndRtc();
    setActiveCall(null);
    try {
      await voiceRepo.sendSignal(targetId, { type: 'HANGUP' }).catch(() => {});
      await voiceRepo.endVoiceCall(targetId);
      await refreshQuota();
    } catch {
      // Ignore hangup cleanup error
    }
  }, [activeCall, cleanupMediaAndRtc, refreshQuota, voiceRepo]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      rtcRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((prev) => {
      const next = !prev;
      if (remoteAudioRef.current) {
        remoteAudioRef.current.volume = next ? 1 : 0.45;
      }
      return next;
    });
  }, []);

  const previewSimulateIncomingCall = useCallback(
    async (scope: VoiceCallScope, targetId: string) => {
      if (!mockAdapter) return;
      try {
        await mockAdapter.previewSimulateIncomingCall(scope, targetId);
      } catch (err) {
        setCallNotice(
          isDomainError(err) ? err.message : t('auth.genericError')
        );
      }
    },
    [mockAdapter, t]
  );

  const previewSimulatePeerAccept = useCallback(async () => {
    if (!mockAdapter || !activeCall) return;
    await mockAdapter.previewSimulatePeerAccept(activeCall.callId);
  }, [activeCall, mockAdapter]);

  const previewSimulatePeerReject = useCallback(async () => {
    if (!mockAdapter || !activeCall) return;
    await mockAdapter.previewSimulatePeerReject(activeCall.callId);
  }, [activeCall, mockAdapter]);

  const previewSimulateBlockedCaller = useCallback(async () => {
    if (!mockAdapter || !activeCall) return;
    await mockAdapter.previewSimulateBlockedCallerRejection(activeCall.callId);
  }, [activeCall, mockAdapter]);

  const previewResetDailyQuota = useCallback(async () => {
    if (!mockAdapter) return;
    const next = await mockAdapter.previewResetDailyQuota();
    setQuota(next);
  }, [mockAdapter]);

  return (
    <VoiceCallContext.Provider
      value={{
        activeCall,
        incomingCall,
        quota,
        quotaExceededOpen,
        muted,
        speakerOn,
        elapsedSeconds,
        micStatus,
        iceState,
        callNotice,
        clearCallNotice: () => setCallNotice(null),
        closeQuotaExceeded: () => setQuotaExceededOpen(false),
        refreshQuota,
        startCall,
        acceptIncomingCall,
        declineIncomingCall,
        endActiveCall,
        toggleMute,
        toggleSpeaker,
        remoteAudioRef,
        isMockMode: Boolean(mockAdapter),
        previewSimulateIncomingCall,
        previewSimulatePeerAccept,
        previewSimulatePeerReject,
        previewSimulateBlockedCaller,
        previewResetDailyQuota,
      }}
    >
      {children}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        className="sr-only"
        aria-hidden="true"
      />
    </VoiceCallContext.Provider>
  );
}

export function useVoiceCall(): VoiceCallContextValue {
  const ctx = useContext(VoiceCallContext);
  if (!ctx) {
    throw new Error('useVoiceCall must be used inside VoiceCallProvider');
  }
  return ctx;
}
