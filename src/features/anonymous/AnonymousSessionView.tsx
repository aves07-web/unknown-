import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  HeartHandshake,
  MoreVertical,
  Phone,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserX,
  WifiOff,
  X,
} from 'lucide-react';
import { getAppEnvironment } from '../../config/env';
import {
  AnonymousMessageDTO,
  AnonymousSessionDTO,
  DomainErrorCode,
  MATCH_PROMPT_DELAY_MS,
  MAX_CHAT_MESSAGE_LENGTH,
  formatGenderLabel,
  formatInterestLabel,
  formatLocationLabel,
  isDomainError,
} from '../../domain';
import {
  Avatar,
  Button,
  Card,
  ModalSheet,
  SkeletonRow,
} from '../../components/ui';
import { useI18n } from '../../i18n';
import {
  MockSessionAdapter,
  getChatRepository,
  getSessionRepository,
} from '../../repositories';
import { useVoiceCall } from '../voice/VoiceCallContext';
import { AnonymousSafetyDialogs } from './AnonymousSafetyDialogs';
import { buildIcebreakerDeck, getIcebreakerText } from './icebreakers';

export interface AnonymousSessionViewProps {
  session: AnonymousSessionDTO;
  onSessionUpdated: (next: AnonymousSessionDTO) => void;
  onSessionEnded: (
    finalSession: AnonymousSessionDTO,
    blocked?: boolean,
    reported?: boolean
  ) => void;
  onOpenMatchedConversation: (matchId: string) => void;
  onDismissRevealedSession: () => void;
}

const ANON_MESSAGE_LIMIT = 50;

function createClientMessageId(): string {
  return `acl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function mergeAnonMessages(
  existing: AnonymousMessageDTO[],
  incoming: AnonymousMessageDTO[]
): AnonymousMessageDTO[] {
  const byKey = new Map<string, AnonymousMessageDTO>();
  for (const msg of existing) {
    byKey.set(msg.clientMessageId || msg.messageId, msg);
  }
  for (const msg of incoming) {
    if (msg.clientMessageId && byKey.has(msg.clientMessageId)) {
      byKey.set(msg.clientMessageId, msg);
    } else {
      byKey.set(msg.clientMessageId || msg.messageId, msg);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.sentAtIso).getTime() - new Date(b.sentAtIso).getTime()
  );
}

export function AnonymousSessionView({
  session,
  onSessionUpdated,
  onSessionEnded,
  onOpenMatchedConversation,
  onDismissRevealedSession,
}: AnonymousSessionViewProps) {
  const { locale, t } = useI18n();
  const { apiProvider } = getAppEnvironment();
  const sessionRepo = useMemo(() => getSessionRepository(), []);
  const chatRepo = useMemo(() => getChatRepository(), []);
  const { startCall, previewSimulateIncomingCall } = useVoiceCall();

  // Track server clock offset so silent elapsed duration matches server time
  const serverOffsetMsRef = useRef<number>(
    Date.parse(session.serverNowIso) - Date.now()
  );
  useEffect(() => {
    serverOffsetMsRef.current = Date.parse(session.serverNowIso) - Date.now();
  }, [session.serverNowIso]);

  const computeElapsedMs = useCallback(() => {
    const serverNowMs = Date.now() + serverOffsetMsRef.current;
    return Math.max(0, serverNowMs - Date.parse(session.startedAtIso));
  }, [session.startedAtIso]);

  const [elapsedMs, setElapsedMs] = useState<number>(() => computeElapsedMs());
  const [matchPromptDismissed, setMatchPromptDismissed] = useState(false);
  const [messages, setMessages] = useState<AnonymousMessageDTO[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [draft, setDraft] = useState('');
  const [composerError, setComposerError] = useState<string | undefined>();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [revealBusy, setRevealBusy] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [endingBusy, setEndingBusy] = useState(false);
  const [kindExitOpen, setKindExitOpen] = useState(false);
  const [selectedKindNoteIndex, setSelectedKindNoteIndex] = useState(0);
  const [kindExitBusy, setKindExitBusy] = useState(false);
  const [safetyMode, setSafetyMode] = useState<'none' | 'report' | 'block'>(
    'none'
  );
  const [reportNotice, setReportNotice] = useState<string | undefined>();
  const [previewToolsOpen, setPreviewToolsOpen] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | undefined>();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
  }, []);

  // Reset inline prompt dismissal when a new session starts
  useEffect(() => {
    setMatchPromptDismissed(false);
  }, [session.sessionId]);

  // Track connectivity
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Silent elapsed duration tracker for the 5-minute Match Chat prompt
  useEffect(() => {
    setElapsedMs(computeElapsedMs());
    if (session.status !== 'ACTIVE') return;

    const interval = window.setInterval(() => {
      setElapsedMs(computeElapsedMs());
    }, 1000);

    return () => window.clearInterval(interval);
  }, [computeElapsedMs, session.status]);

  // Subscribe to session state changes
  useEffect(() => {
    const unsub = sessionRepo.subscribeSession(session.sessionId, (next) => {
      onSessionUpdated(next);
      if (next.status === 'ENDED' || next.status === 'REPORTED') {
        onSessionEnded(next, false, next.status === 'REPORTED');
      }
    });
    return () => unsub();
  }, [onSessionEnded, onSessionUpdated, session.sessionId, sessionRepo]);

  // Load initial messages + attach single active anonymous message listener
  useEffect(() => {
    let active = true;
    let unsub: (() => void) | null = null;
    setLoadingMessages(true);

    void chatRepo
      .listAnonymousMessages(session.sessionId, ANON_MESSAGE_LIMIT)
      .then((list) => {
        if (active) setMessages(list);
      })
      .catch((err) => {
        if (active && isDomainError(err)) {
          setComposerError(err.message);
        }
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });

    try {
      unsub = chatRepo.subscribeAnonymousMessages(
        session.sessionId,
        (latest) => {
          if (!active) return;
          setMessages((prev) => {
            const localUnsent = prev.filter(
              (m) =>
                m.deliveryStatus === 'FAILED' || m.deliveryStatus === 'SENDING'
            );
            return mergeAnonMessages(mergeAnonMessages(prev, latest), localUnsent);
          });
        }
      );
    } catch {
      // Handled by session status listener
    }

    return () => {
      active = false;
      unsub?.();
    };
  }, [chatRepo, session.sessionId]);

  useEffect(() => {
    if (!loadingMessages) {
      scrollToBottom();
    }
  }, [loadingMessages, messages.length, scrollToBottom]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  const handleTransitionError = async (err: unknown) => {
    if (!isDomainError(err)) {
      setComposerError(t('auth.genericError'));
      return;
    }
    if (
      err.code === DomainErrorCode.SESSION_EXPIRED ||
      err.code === DomainErrorCode.SESSION_ALREADY_ENDED ||
      err.code === DomainErrorCode.BLOCKED_USER
    ) {
      const latest = await sessionRepo
        .getSessionById(session.sessionId)
        .catch(() => null);
      if (latest) {
        onSessionUpdated(latest);
        if (latest.status === 'ENDED' || latest.status === 'REPORTED') {
          onSessionEnded(
            latest,
            err.code === DomainErrorCode.BLOCKED_USER,
            latest.status === 'REPORTED'
          );
        }
      }
    }
    setComposerError(err.message);
  };

  const dispatchMessage = async (
    bodyText: string,
    clientMessageId: string
  ) => {
    setComposerError(undefined);
    const optimistic: AnonymousMessageDTO = {
      messageId: clientMessageId,
      clientMessageId,
      sessionId: session.sessionId,
      senderAlias: session.selfAlias,
      body: bodyText,
      sentAtIso: new Date().toISOString(),
      isSelf: true,
      deliveryStatus: 'SENDING',
    };
    setMessages((prev) => mergeAnonMessages(prev, [optimistic]));

    try {
      const confirmed = await chatRepo.sendAnonymousMessage(
        session.sessionId,
        bodyText,
        clientMessageId
      );
      setMessages((prev) =>
        mergeAnonMessages(
          prev.filter((m) => m.clientMessageId !== clientMessageId),
          [{ ...confirmed, clientMessageId, deliveryStatus: 'SENT' }]
        )
      );
    } catch (err) {
      if (
        isDomainError(err) &&
        (err.code === DomainErrorCode.SESSION_EXPIRED ||
          err.code === DomainErrorCode.SESSION_ALREADY_ENDED ||
          err.code === DomainErrorCode.BLOCKED_USER)
      ) {
        setMessages((prev) =>
          prev.filter((m) => m.clientMessageId !== clientMessageId)
        );
        await handleTransitionError(err);
        return;
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.clientMessageId === clientMessageId
            ? { ...m, deliveryStatus: 'FAILED' }
            : m
        )
      );

      if (isDomainError(err)) {
        if (err.code === DomainErrorCode.RATE_LIMITED) {
          setComposerError(t('matches.rateLimitedError'));
        } else if (err.code === DomainErrorCode.NETWORK_ERROR) {
          setComposerError(t('matches.offlineBanner'));
        } else {
          setComposerError(err.message);
        }
      } else {
        setComposerError(t('auth.genericError'));
      }
    }
  };

  const handleSend = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (session.status !== 'ACTIVE') return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    const cid = createClientMessageId();
    setDraft('');
    await dispatchMessage(trimmed, cid);
  };

  const handleRequestReveal = async () => {
    setRevealBusy(true);
    setComposerError(undefined);
    try {
      const updated = await sessionRepo.requestReveal(session.sessionId);
      onSessionUpdated(updated);
    } catch (err) {
      await handleTransitionError(err);
    } finally {
      setRevealBusy(false);
    }
  };

  const handleRespondReveal = async (accept: boolean) => {
    setRevealBusy(true);
    setComposerError(undefined);
    try {
      const updated = await sessionRepo.respondToReveal(
        session.sessionId,
        accept
      );
      onSessionUpdated(updated);
      if (updated.status === 'ENDED' || updated.status === 'REPORTED') {
        onSessionEnded(updated, false, updated.status === 'REPORTED');
      }
    } catch (err) {
      await handleTransitionError(err);
    } finally {
      setRevealBusy(false);
    }
  };

  const handleConfirmEndSession = async () => {
    setEndingBusy(true);
    try {
      const ended = await sessionRepo.endSession(session.sessionId);
      setEndConfirmOpen(false);
      onSessionEnded(ended);
    } catch (err) {
      setEndConfirmOpen(false);
      await handleTransitionError(err);
    } finally {
      setEndingBusy(false);
    }
  };

  const kindNotes = useMemo(
    () => [
      t('matches.endKindlyNote1'),
      t('matches.endKindlyNote2'),
      t('matches.endKindlyNote3'),
    ],
    [t]
  );

  const handleConfirmKindExit = async () => {
    if (kindExitBusy) return;
    const chosenNote = kindNotes[selectedKindNoteIndex] ?? kindNotes[0];
    setKindExitBusy(true);
    setComposerError(undefined);
    try {
      if (session.status === 'ACTIVE') {
        await chatRepo.sendAnonymousMessage(
          session.sessionId,
          chosenNote,
          createClientMessageId()
        );
      }
      const ended = await sessionRepo.endSession(session.sessionId);
      setKindExitOpen(false);
      onSessionEnded(ended);
    } catch (err) {
      setKindExitOpen(false);
      await handleTransitionError(err);
    } finally {
      setKindExitBusy(false);
    }
  };

  // Preview-only helpers in VITE_API_PROVIDER=mock mode
  const mockAdapter =
    apiProvider === 'mock' && sessionRepo instanceof MockSessionAdapter
      ? sessionRepo
      : null;

  const showInlineMatchPrompt =
    session.status === 'ACTIVE' &&
    session.revealState === 'NONE' &&
    elapsedMs >= MATCH_PROMPT_DELAY_MS &&
    !matchPromptDismissed;

  const isRevealed =
    session.status === 'REVEALED' &&
    session.revealState === 'MUTUAL_ACCEPTED' &&
    Boolean(session.revealedPeerProfile);

  const icebreakerDeck = useMemo(
    () => buildIcebreakerDeck(session.sessionId, session.sharedInterests),
    [session.sessionId, session.sharedInterests]
  );
  const activeIcebreaker =
    icebreakerDeck[promptIndex % Math.max(1, icebreakerDeck.length)];

  const starters = [
    t('anonymous.starter1'),
    t('anonymous.starter2'),
    t('anonymous.starter3'),
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#FFFFFF] dark:bg-[#000000]">
      {/* Sticky Header with Calm Text-Only Status */}
      <header className="shrink-0 safe-top bg-[#FFFFFF] dark:bg-[#000000] border-b border-[#E4E4E7] dark:border-[#262626] relative z-20">
        <div className="h-[56px] px-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setEndConfirmOpen(true)}
              aria-label={t('anonymous.leaveSessionAction')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <ArrowLeft className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                {session.peerAlias}
              </p>
              <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                {session.selfAlias} · {t('anonymous.headerStatus')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSafetyMode('report')}
              aria-label={t('anonymous.reportParticipant')}
              className="min-h-[40px] px-2.5 rounded-[8px] border border-[#EBC2C8] dark:border-[#6B2B35] bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FCE4E6] dark:hover:bg-[#3D1F25] inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <ShieldAlert className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
              <span>{t('anonymous.reportButtonShort')}</span>
            </button>

            <button
              type="button"
              disabled={session.status !== 'ACTIVE'}
              onClick={() =>
                void startCall('ANONYMOUS_SESSION', session.sessionId)
              }
              aria-label={t('voice.startCallLabel')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <Phone className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label={t('anonymous.sessionMenuLabel')}
                aria-expanded={menuOpen}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
              >
                <MoreVertical
                  className="w-5 h-5 stroke-[1.75]"
                  aria-hidden="true"
                />
              </button>

              {menuOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    className="absolute right-1 top-12 z-30 w-56 rounded-[12px] bg-[#FFFFFF] dark:bg-[#111111] border border-[#E4E4E7] dark:border-[#262626] py-1"
                  >
                    {session.status === 'ACTIVE' &&
                    session.revealState === 'NONE' ? (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={revealBusy}
                        onClick={() => {
                          setMenuOpen(false);
                          void handleRequestReveal();
                        }}
                        className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm font-medium text-[#DC2636] dark:text-[#E53945] hover:bg-[#FCE4E6] dark:hover:bg-[#3D1F25] disabled:opacity-50 cursor-pointer text-left"
                      >
                        <UserCheck
                          className="w-4 h-4 stroke-[1.75]"
                          aria-hidden="true"
                        />
                        {t('anonymous.revealRequestButton')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setSafetyMode('report');
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] cursor-pointer text-left"
                    >
                      <ShieldAlert
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                      {t('anonymous.reportParticipant')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={session.status !== 'ACTIVE'}
                      onClick={() => {
                        setMenuOpen(false);
                        setSelectedKindNoteIndex(0);
                        setKindExitOpen(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50 cursor-pointer text-left"
                    >
                      <HeartHandshake
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                      {t('matches.endKindlyButton')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setEndConfirmOpen(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer text-left"
                    >
                      <X
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                      {t('anonymous.leaveSessionAction')}
                    </button>
                    <div className="my-1 border-t border-[#E4E4E7] dark:border-[#262626]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setSafetyMode('block');
                      }}
                      className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] cursor-pointer text-left"
                    >
                      <UserX
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                      {t('anonymous.blockParticipant')}
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Two-Consent Reveal Strip */}
        {session.status === 'ACTIVE' ? (
          <div className="px-4 py-2.5 border-t border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111]">
            {session.revealState === 'PEER_REQUESTED' ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-0.5">
                  <p className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                    {t('anonymous.revealPeerTitle').replace(
                      '{alias}',
                      session.peerAlias
                    )}
                  </p>
                  <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                    {t('anonymous.revealPeerBody')}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={revealBusy}
                    onClick={() => void handleRespondReveal(false)}
                  >
                    {t('anonymous.revealDeclineButton')}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={revealBusy}
                    onClick={() => void handleRespondReveal(true)}
                  >
                    {t('anonymous.revealAcceptButton')}
                  </Button>
                </div>
              </div>
            ) : session.revealState === 'SELF_REQUESTED' ? (
              <div className="flex items-center gap-2 text-xs text-[#DC2636] dark:text-[#E53945]">
                <UserCheck
                  className="w-4 h-4 shrink-0 stroke-[1.75]"
                  aria-hidden="true"
                />
                <span>
                  {t('anonymous.revealWaitingBanner').replace(
                    '{alias}',
                    session.peerAlias
                  )}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                  {t('anonymous.revealPrivacyFoot')}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={revealBusy}
                  onClick={() => void handleRequestReveal()}
                  className="shrink-0"
                >
                  {t('anonymous.revealRequestButton')}
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </header>

      {/* Offline Banner */}
      {!isOnline ? (
        <div
          role="status"
          className="shrink-0 px-4 py-2 bg-[#FFF2CC] dark:bg-[#3B321A] border-b border-[#E8D69E] dark:border-[#574A28] flex items-center gap-2 text-xs text-[#7E5100] dark:text-[#FFD470]"
        >
          <WifiOff
            className="w-4 h-4 shrink-0 stroke-[1.75]"
            aria-hidden="true"
          />
          <span>{t('matches.offlineBanner')}</span>
        </div>
      ) : null}

      {/* Report confirmation notice */}
      {reportNotice ? (
        <div className="shrink-0 px-4 py-2 bg-[#E6F4EC] dark:bg-[#1B3326] border-b border-[#C5E4D3] dark:border-[#2A4F3B] text-xs text-[#246B45] dark:text-[#6DD39C]">
          {reportNotice}
        </div>
      ) : null}

      {/* Scrollable Ephemeral Chat History */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-3"
      >
        <p className="text-[11px] leading-relaxed text-center text-[#71717A] dark:text-[#A1A1AA] px-2">
          {t('anonymous.privacyReminder')}
        </p>

        {/* Pinned Local Shared Icebreaker Card (0 DB reads) */}
        {session.status === 'ACTIVE' && activeIcebreaker ? (
          <Card padding="sm" className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles
                  className="w-3.5 h-3.5 shrink-0 text-[#DC2636] dark:text-[#E53945] stroke-[1.75]"
                  aria-hidden="true"
                />
                <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {session.sharedInterests && session.sharedInterests.length > 0
                    ? t('anonymous.icebreakerSharedPrefix').replace(
                        '{interests}',
                        session.sharedInterests
                          .slice(0, 2)
                          .map((tag) => formatInterestLabel(tag, t))
                          .join(' · ')
                      )
                    : t('anonymous.icebreakerLabel')}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPromptIndex((prev) => (prev + 1) % icebreakerDeck.length)
                }
                className="min-h-[32px] px-2 inline-flex items-center gap-1 rounded-[6px] text-[11px] font-medium text-[#DC2636] dark:text-[#E53945] hover:bg-[#FCE4E6] dark:hover:bg-[#3D1F25] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3 stroke-[2]" aria-hidden="true" />
                {t('anonymous.icebreakerNextPrompt')}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
              {getIcebreakerText(activeIcebreaker, locale)}
            </p>
          </Card>
        ) : null}

        {/* Gentle 5-Minute Match Chat Conversion Prompt (Dismissible; re-triggerable from menu) */}
        {showInlineMatchPrompt ? (
          <Card
            padding="sm"
            className="flex flex-col gap-2.5 border-[#E4E4E7] dark:border-[#262626]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5 min-w-0">
                <p className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {t('anonymous.matchPromptTitle')}
                </p>
                <p className="text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('anonymous.matchPromptBody')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMatchPromptDismissed(true)}
                aria-label={t('anonymous.matchPromptDismiss')}
                className="min-h-[36px] min-w-[36px] -mt-1 -mr-1 inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={revealBusy}
                onClick={() => void handleRequestReveal()}
                className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 rounded-[8px] text-xs font-semibold bg-[#DC2636] text-[#FFFFFF] hover:bg-[#B91C1C] dark:bg-[#E53945] dark:text-[#FFFFFF] dark:hover:bg-[#C82834] disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
              >
                <UserCheck className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
                {t('anonymous.matchPromptAction')}
              </button>
            </div>
          </Card>
        ) : null}

        {loadingMessages ? (
          <div className="flex flex-col gap-3">
            <SkeletonRow
              lines={2}
              showAvatar={false}
              label={t('matches.loadingMessages')}
            />
          </div>
        ) : messages.length === 0 ? (
          <div className="my-auto py-4">
            <Card padding="lg" className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {t('anonymous.emptyChatHeading')}
                </h2>
                <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('anonymous.emptyChatBody')
                    .replace('{self}', session.selfAlias)
                    .replace('{peer}', session.peerAlias)}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {starters.map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => {
                      setDraft(text);
                      composerRef.current?.focus();
                    }}
                    className="min-h-[44px] px-3 py-2 text-left text-xs leading-snug rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] text-[#09090B] dark:text-[#FAFAFA] hover:border-[#DC2636] dark:hover:border-[#E53945] transition-colors cursor-pointer"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </Card>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 mt-auto">
            {messages.map((msg) => {
              const formattedTime = new Date(msg.sentAtIso).toLocaleTimeString(
                locale === 'bn' ? 'bn-BD' : 'en-US',
                { hour: 'numeric', minute: '2-digit' }
              );
              const isFailed = msg.deliveryStatus === 'FAILED';
              const isSending = msg.deliveryStatus === 'SENDING';

              return (
                <div
                  key={msg.messageId || msg.clientMessageId}
                  className={[
                    'flex flex-col max-w-[82%]',
                    msg.isSelf ? 'self-end items-end' : 'self-start items-start',
                  ].join(' ')}
                >
                  <span className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] mb-0.5 px-1">
                    {msg.senderAlias}
                  </span>
                  <div
                    className={[
                      'px-3.5 py-2.5 rounded-[12px] text-sm leading-relaxed whitespace-pre-wrap break-words',
                      msg.isSelf
                        ? isFailed
                          ? 'bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] border border-[#EBC2C8] dark:border-[#6B2B35]'
                          : 'bg-[#09090B] text-[#FFFFFF] dark:bg-[#262626] dark:text-[#FAFAFA] dark:border dark:border-[#593038]'
                        : 'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626]',
                    ].join(' ')}
                  >
                    {msg.body}
                  </div>
                  <div className="mt-1 px-0.5 flex items-center gap-2 text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                    <span className="tabular-nums">{formattedTime}</span>
                    {msg.isSelf ? (
                      isSending ? (
                        <span>{t('matches.sending')}</span>
                      ) : isFailed ? (
                        <button
                          type="button"
                          onClick={() =>
                            void dispatchMessage(
                              msg.body,
                              msg.clientMessageId || createClientMessageId()
                            )
                          }
                          className="inline-flex items-center gap-1 font-medium text-[#9B1C2E] dark:text-[#F06475] hover:underline cursor-pointer min-h-[28px] px-1"
                        >
                          <RotateCcw
                            className="w-3 h-3 stroke-[2]"
                            aria-hidden="true"
                          />
                          {t('matches.failed')} · {t('matches.retrySend')}
                        </button>
                      ) : (
                        <span>{t('matches.sent')}</span>
                      )
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Collapsed Local Preview QA Drawer (mock mode only) */}
        {mockAdapter && session.status === 'ACTIVE' ? (
          <div className="pt-2 border-t border-[#E4E4E7] dark:border-[#262626]">
            <button
              type="button"
              onClick={() => setPreviewToolsOpen((prev) => !prev)}
              className="min-h-[36px] w-full flex items-center justify-between text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer"
            >
              <span>{t('anonymous.previewToolsToggle')}</span>
              <ChevronDown
                className={[
                  'w-3.5 h-3.5 transition-transform',
                  previewToolsOpen ? 'rotate-180' : '',
                ].join(' ')}
                aria-hidden="true"
              />
            </button>

            {previewToolsOpen ? (
              <div className="mt-2 flex flex-col gap-2">
                {previewNotice ? (
                  <p className="text-[11px] text-[#246B45] dark:text-[#6DD39C]">
                    {previewNotice}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      await mockAdapter.previewSimulatePeerMessage(
                        session.sessionId
                      );
                      const latestMsgs = await chatRepo.listAnonymousMessages(
                        session.sessionId,
                        ANON_MESSAGE_LIMIT
                      );
                      setMessages(latestMsgs);
                    }}
                  >
                    {t('anonymous.previewPeerMessage')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const next =
                        await mockAdapter.previewSimulatePeerRevealRequest(
                          session.sessionId
                        );
                      onSessionUpdated(next);
                    }}
                  >
                    {t('anonymous.previewPeerRequestReveal')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const next = await mockAdapter.previewSimulatePeerDecline(
                        session.sessionId
                      );
                      onSessionUpdated(next);
                      onSessionEnded(next);
                    }}
                  >
                    {t('anonymous.previewPeerDecline')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const next =
                        await mockAdapter.previewSimulateSimultaneousRevealRace(
                          session.sessionId
                        );
                      setPreviewNotice(t('anonymous.previewRaceNotice'));
                      onSessionUpdated(next);
                    }}
                  >
                    {t('anonymous.previewSimultaneousRace')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const next =
                        await mockAdapter.previewFastForwardElapsed(
                          session.sessionId,
                          MATCH_PROMPT_DELAY_MS
                        );
                      setMatchPromptDismissed(false);
                      onSessionUpdated(next);
                    }}
                  >
                    {t('anonymous.previewFastForwardPrompt')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void previewSimulateIncomingCall(
                        'ANONYMOUS_SESSION',
                        session.sessionId
                      )
                    }
                  >
                    {t('voice.previewSimulateIncoming')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Sticky Keyboard-Safe Composer */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="shrink-0 keyboard-safe-bottom safe-x bg-[#FFFFFF] dark:bg-[#111111] border-t border-[#E4E4E7] dark:border-[#262626] px-3 py-2.5 flex flex-col gap-1.5"
      >
        {composerError ? (
          <p className="text-xs text-[#9B1C2E] dark:text-[#F06475] px-1">
            {composerError}
          </p>
        ) : null}

        <div className="flex items-end gap-2">
          <div className="flex-1 min-w-0">
            <textarea
              ref={composerRef}
              rows={1}
              maxLength={MAX_CHAT_MESSAGE_LENGTH}
              value={draft}
              disabled={session.status !== 'ACTIVE'}
              onFocus={() => {
                window.setTimeout(() => scrollToBottom(), 120);
              }}
              onChange={(e) => {
                setDraft(e.target.value);
                if (composerError) setComposerError(undefined);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={t('anonymous.inputPlaceholder').replace(
                '{alias}',
                session.peerAlias
              )}
              aria-label={t('anonymous.inputPlaceholder').replace(
                '{alias}',
                session.peerAlias
              )}
              className="w-full min-h-[44px] max-h-[112px] px-3 py-2.5 text-sm leading-snug rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:outline-none focus:ring-2 focus:ring-[#DC2636] dark:focus:ring-[#E53945] resize-none overflow-y-auto disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={
              session.status !== 'ACTIVE' || draft.trim().length === 0
            }
            aria-label={t('matches.sendButton')}
            className="min-h-[44px] min-w-[44px] px-3.5 inline-flex items-center justify-center rounded-[8px] bg-[#DC2636] text-[#FFFFFF] hover:bg-[#B91C1C] dark:bg-[#E53945] dark:text-[#000000] dark:hover:bg-[#DC2636] dark:hover:text-[#FFFFFF] disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945] shrink-0"
          >
            <SendHorizontal className="w-4 h-4 stroke-[2]" aria-hidden="true" />
          </button>
        </div>

        {draft.length > 750 ? (
          <div className="flex justify-end px-1">
            <span className="text-[11px] tabular-nums text-[#71717A] dark:text-[#A1A1AA]">
              {draft.length}/{MAX_CHAT_MESSAGE_LENGTH}
            </span>
          </div>
        ) : null}
      </form>

      {/* End Session Confirmation */}
      <ModalSheet
        open={endConfirmOpen}
        onClose={() => setEndConfirmOpen(false)}
        title={t('anonymous.endConfirmTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('anonymous.endConfirmBody')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              fullWidth
              disabled={endingBusy}
              onClick={() => setEndConfirmOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={endingBusy}
              onClick={() => void handleConfirmEndSession()}
            >
              {t('anonymous.endConfirmAction')}
            </Button>
          </div>
          <button
            type="button"
            disabled={endingBusy}
            onClick={() => {
              setEndConfirmOpen(false);
              setSafetyMode('report');
            }}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#9B1C2E] dark:text-[#F06475] hover:underline cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 stroke-[1.75]" aria-hidden="true" />
            {t('anonymous.endConfirmReportInstead')}
          </button>
        </div>
      </ModalSheet>

      {/* Gentle Exit ("End Kindly") */}
      <ModalSheet
        open={kindExitOpen}
        onClose={() => setKindExitOpen(false)}
        title={t('matches.endKindlyTitle')}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-3.5">
          <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('matches.endKindlyBody')}
          </p>
          <div className="flex flex-col gap-2">
            {kindNotes.map((note, idx) => {
              const selected = selectedKindNoteIndex === idx;
              return (
                <button
                  key={note}
                  type="button"
                  onClick={() => setSelectedKindNoteIndex(idx)}
                  aria-pressed={selected}
                  disabled={kindExitBusy}
                  className={[
                    'min-h-[44px] px-3 py-2.5 rounded-[8px] border text-left text-xs leading-relaxed transition-colors cursor-pointer',
                    selected
                      ? 'bg-[#FCE4E6] dark:bg-[#3D1F25] border-[#DC2636] dark:border-[#E53945] text-[#09090B] dark:text-[#FAFAFA]'
                      : 'bg-[#FFFFFF] dark:bg-[#000000] border-[#E4E4E7] dark:border-[#262626] text-[#71717A] dark:text-[#A1A1AA]',
                  ].join(' ')}
                >
                  {note}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Button
              variant="secondary"
              fullWidth
              disabled={kindExitBusy}
              onClick={() => setKindExitOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              fullWidth
              loading={kindExitBusy}
              onClick={() => void handleConfirmKindExit()}
            >
              {t('matches.endKindlyConfirmAnon')}
            </Button>
          </div>
        </div>
      </ModalSheet>

      {/* Mutual Identity Reveal Sheet */}
      <ModalSheet
        open={isRevealed}
        onClose={onDismissRevealedSession}
        title={t('anonymous.revealedModalTitle')}
        closeLabel={t('common.close')}
      >
        {session.revealedPeerProfile ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#DC2636] dark:text-[#E53945] flex items-center justify-center shrink-0">
                <UserCheck
                  className="w-5 h-5 stroke-[1.75]"
                  aria-hidden="true"
                />
              </div>
              <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {t('anonymous.revealedModalBody')}
              </p>
            </div>

            <Card padding="md" className="flex items-center gap-3">
              <Avatar
                src={
                  session.revealedPeerProfile.avatarUrl ??
                  session.revealedPeerProfile.photoUrls[0]
                }
                alt={session.revealedPeerProfile.displayName}
                initials={session.revealedPeerProfile.displayName.slice(0, 2)}
                size="lg"
              />
              <div className="min-w-0 flex flex-col gap-0.5">
                <h3 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {session.revealedPeerProfile.displayName},{' '}
                  <span className="tabular-nums">
                    {session.revealedPeerProfile.age}
                  </span>
                </h3>
                <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {formatLocationLabel(session.revealedPeerProfile, t)} ·{' '}
                  {formatGenderLabel(session.revealedPeerProfile, t)}
                </p>
                {session.revealedPeerProfile.bio ? (
                  <p className="text-xs text-[#09090B] dark:text-[#FAFAFA] line-clamp-2 pt-0.5">
                    {session.revealedPeerProfile.bio}
                  </p>
                ) : null}
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="secondary"
                fullWidth
                onClick={onDismissRevealedSession}
              >
                {t('anonymous.stayOnSummaryButton')}
              </Button>
              <Button
                variant="primary"
                fullWidth
                onClick={() => {
                  if (session.revealedMatchId) {
                    onOpenMatchedConversation(session.revealedMatchId);
                  }
                }}
              >
                {t('anonymous.openMatchChatButton')}
              </Button>
            </div>
          </div>
        ) : null}
      </ModalSheet>

      <AnonymousSafetyDialogs
        sessionId={session.sessionId}
        mode={safetyMode}
        onClose={() => setSafetyMode('none')}
        onReportSubmitted={(msg) => {
          setReportNotice(msg);
          // Immediately hide/end the reported chat for regular users while admins retain full log
          onSessionEnded(
            {
              ...session,
              status: 'REPORTED',
              lockedForReview: true,
              reportedAtIso: new Date().toISOString(),
              endedAtIso: session.endedAtIso ?? new Date().toISOString(),
            },
            false,
            true
          );
        }}
        onBlocked={() => {
          void sessionRepo
            .getSessionById(session.sessionId)
            .catch(() => null)
            .then((latest) => {
              onSessionEnded(
                latest ?? { ...session, status: 'ENDED' },
                true,
                latest?.status === 'REPORTED'
              );
            });
        }}
      />
    </div>
  );
}
