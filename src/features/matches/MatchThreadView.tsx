import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  HeartHandshake,
  Lock,
  MoreVertical,
  Phone,
  PhoneIncoming,
  RotateCcw,
  SendHorizontal,
  ShieldAlert,
  User,
  UserMinus,
  UserX,
  WifiOff,
} from 'lucide-react';
import {
  DomainErrorCode,
  MAX_CHAT_MESSAGE_LENGTH,
  MatchDTO,
  MatchMessageDTO,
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
  MockMatchAdapter,
  getChatRepository,
  getMatchRepository,
} from '../../repositories';
import { ProfileDetailSheet } from '../discovery/ProfileDetailSheet';
import { useVoiceCall } from '../voice/VoiceCallContext';

export interface MatchThreadViewProps {
  match: MatchDTO;
  onBack: () => void;
  onMatchUpdated?: (updated: MatchDTO) => void;
  onMatchRemoved: (matchId: string) => void;
}

const MESSAGE_PAGE_SIZE = 25;

function createClientMessageId(): string {
  return `cl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function mergeMessages(
  existing: MatchMessageDTO[],
  incoming: MatchMessageDTO[]
): MatchMessageDTO[] {
  const byKey = new Map<string, MatchMessageDTO>();

  for (const msg of existing) {
    const key = msg.clientMessageId || msg.messageId;
    byKey.set(key, msg);
  }

  for (const msg of incoming) {
    // If an optimistic message used clientMessageId, reconcile with confirmed record
    if (msg.clientMessageId && byKey.has(msg.clientMessageId)) {
      byKey.set(msg.clientMessageId, msg);
    } else {
      const key = msg.clientMessageId || msg.messageId;
      byKey.set(key, msg);
    }
  }

  return Array.from(byKey.values()).sort(
    (a, b) => new Date(a.sentAtIso).getTime() - new Date(b.sentAtIso).getTime()
  );
}

export function MatchThreadView({
  match,
  onBack,
  onMatchUpdated,
  onMatchRemoved,
}: MatchThreadViewProps) {
  const { locale, t } = useI18n();
  const chatRepo = useMemo(() => getChatRepository(), []);
  const matchRepo = useMemo(() => getMatchRepository(), []);
  const { startCall, isMockMode, previewSimulateIncomingCall } = useVoiceCall();

  const [messages, setMessages] = useState<MatchMessageDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const [draft, setDraft] = useState('');
  const [composerError, setComposerError] = useState<string | undefined>();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [lockedReason, setLockedReason] = useState<
    'none' | 'unmatched' | 'blocked'
  >('none');

  const [menuOpen, setMenuOpen] = useState(false);
  const [photoToggleBusy, setPhotoToggleBusy] = useState(false);
  const [profileSheetOpen, setProfileSheetOpen] = useState(false);
  const [profileSheetMode, setProfileSheetMode] = useState<
    'none' | 'block' | 'report'
  >('none');
  const [unmatchConfirmOpen, setUnmatchConfirmOpen] = useState(false);
  const [unmatching, setUnmatching] = useState(false);
  const [kindExitOpen, setKindExitOpen] = useState(false);
  const [selectedKindNoteIndex, setSelectedKindNoteIndex] = useState(0);
  const [kindExitBusy, setKindExitBusy] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const shouldScrollToBottomRef = useRef(true);

  const isLocked = lockedReason !== 'none';
  const myPhotoVisible =
    match.myPhotoVisible ?? match.source !== 'ANONYMOUS_REVEAL';
  const peerPhotoVisible =
    match.peerPhotoVisible ?? match.source !== 'ANONYMOUS_REVEAL';

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleLockError = useCallback(
    (err: unknown): boolean => {
      if (!isDomainError(err)) return false;
      if (err.code === DomainErrorCode.BLOCKED_USER) {
        setLockedReason('blocked');
        onMatchRemoved(match.matchId);
        return true;
      }
      if (
        err.code === DomainErrorCode.FORBIDDEN ||
        err.code === DomainErrorCode.NOT_FOUND
      ) {
        setLockedReason('unmatched');
        onMatchRemoved(match.matchId);
        return true;
      }
      return false;
    },
    [match.matchId, onMatchRemoved]
  );

  const markLatestPeerMessageRead = useCallback(
    (list: MatchMessageDTO[]) => {
      const unreadPeer = [...list]
        .reverse()
        .find((m) => !m.isSelf && !m.readAtIso);
      if (unreadPeer) {
        void chatRepo
          .markMatchRead(match.matchId, unreadPeer.messageId)
          .catch(() => {});
      }
    },
    [chatRepo, match.matchId]
  );

  // Track browser connectivity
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

  // Load initial paginated page + attach single active thread listener
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    setLoading(true);
    setMessages([]);
    setNextCursor(null);
    setHasMore(false);
    setLockedReason('none');
    setComposerError(undefined);
    shouldScrollToBottomRef.current = true;

    void chatRepo
      .listMatchMessages(match.matchId, null, MESSAGE_PAGE_SIZE)
      .then((page) => {
        if (!active) return;
        setMessages(page.items);
        setNextCursor(page.nextCursor);
        setHasMore(page.hasMore);
        markLatestPeerMessageRead(page.items);
      })
      .catch((err) => {
        if (!active) return;
        if (!handleLockError(err)) {
          setComposerError(
            isDomainError(err) ? err.message : t('auth.genericError')
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    try {
      unsubscribe = chatRepo.subscribeMatchMessages(
        match.matchId,
        (latestItems) => {
          if (!active) return;
          shouldScrollToBottomRef.current = true;
          setMessages((prev) => {
            const failedLocal = prev.filter(
              (m) => m.deliveryStatus === 'FAILED' || m.deliveryStatus === 'SENDING'
            );
            const merged = mergeMessages(prev, latestItems);
            // Keep any failed/sending bubbles that haven't settled on server yet
            return mergeMessages(merged, failedLocal);
          });
          markLatestPeerMessageRead(latestItems);
        }
      );
    } catch (err) {
      handleLockError(err);
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [
    chatRepo,
    handleLockError,
    markLatestPeerMessageRead,
    match.matchId,
    t,
  ]);

  // Auto-scroll to bottom when new messages arrive and user is expecting tail
  useEffect(() => {
    if (!loading && shouldScrollToBottomRef.current) {
      scrollToBottom('auto');
      shouldScrollToBottomRef.current = false;
    }
  }, [loading, messages.length, scrollToBottom]);

  // Auto-resize composer textarea cleanly up to 4 lines
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  const handleLoadEarlier = async () => {
    if (!hasMore || !nextCursor || loadingEarlier || isLocked) return;
    const scroller = scrollContainerRef.current;
    const prevScrollHeight = scroller?.scrollHeight ?? 0;

    setLoadingEarlier(true);
    try {
      const page = await chatRepo.listMatchMessages(
        match.matchId,
        nextCursor,
        MESSAGE_PAGE_SIZE
      );
      shouldScrollToBottomRef.current = false;
      setMessages((prev) => mergeMessages(page.items, prev));
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);

      requestAnimationFrame(() => {
        if (scroller) {
          const delta = scroller.scrollHeight - prevScrollHeight;
          scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
        }
      });
    } catch (err) {
      if (!handleLockError(err)) {
        setComposerError(
          isDomainError(err) ? err.message : t('auth.genericError')
        );
      }
    } finally {
      setLoadingEarlier(false);
    }
  };

  const dispatchMessage = async (
    bodyText: string,
    clientMessageId: string
  ) => {
    setComposerError(undefined);
    const optimistic: MatchMessageDTO = {
      messageId: clientMessageId,
      clientMessageId,
      matchId: match.matchId,
      senderProfileId: 'self',
      body: bodyText,
      sentAtIso: new Date().toISOString(),
      isSelf: true,
      deliveryStatus: 'SENDING',
    };

    shouldScrollToBottomRef.current = true;
    setMessages((prev) => mergeMessages(prev, [optimistic]));

    try {
      const confirmed = await chatRepo.sendMatchMessage(
        match.matchId,
        bodyText,
        clientMessageId
      );
      setMessages((prev) =>
        mergeMessages(
          prev.filter((m) => m.clientMessageId !== clientMessageId),
          [{ ...confirmed, clientMessageId, deliveryStatus: 'SENT' }]
        )
      );
    } catch (err) {
      if (handleLockError(err)) {
        setMessages((prev) =>
          prev.filter((m) => m.clientMessageId !== clientMessageId)
        );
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
    if (isLocked) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
      setComposerError(
        `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`
      );
      return;
    }

    const clientMessageId = createClientMessageId();
    setDraft('');
    await dispatchMessage(trimmed, clientMessageId);
  };

  const handleRetryFailed = (failedMsg: MatchMessageDTO) => {
    if (isLocked) return;
    const retryId = failedMsg.clientMessageId || createClientMessageId();
    void dispatchMessage(failedMsg.body, retryId);
  };

  const handleConfirmUnmatch = async () => {
    setUnmatching(true);
    try {
      await matchRepo.unmatch(match.matchId);
      setUnmatchConfirmOpen(false);
      setLockedReason('unmatched');
      onMatchRemoved(match.matchId);
    } catch (err) {
      setComposerError(
        isDomainError(err) ? err.message : t('auth.genericError')
      );
      setUnmatchConfirmOpen(false);
    } finally {
      setUnmatching(false);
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
    if (isLocked || kindExitBusy) return;
    const chosenNote = kindNotes[selectedKindNoteIndex] ?? kindNotes[0];
    setKindExitBusy(true);
    setComposerError(undefined);
    try {
      await chatRepo.sendMatchMessage(
        match.matchId,
        chosenNote,
        createClientMessageId()
      );
      await matchRepo.unmatch(match.matchId);
      setKindExitOpen(false);
      setLockedReason('unmatched');
      onMatchRemoved(match.matchId);
    } catch (err) {
      if (!handleLockError(err)) {
        setComposerError(
          isDomainError(err) ? err.message : t('auth.genericError')
        );
      }
      setKindExitOpen(false);
    } finally {
      setKindExitBusy(false);
    }
  };

  const handleToggleMyPhotoVisibility = async () => {
    if (isLocked || photoToggleBusy) return;
    setPhotoToggleBusy(true);
    setComposerError(undefined);
    try {
      const updated = await matchRepo.setMatchPhotoVisibility(
        match.matchId,
        !myPhotoVisible
      );
      onMatchUpdated?.(updated);
    } catch (err) {
      if (!handleLockError(err)) {
        setComposerError(
          isDomainError(err) ? err.message : t('auth.genericError')
        );
      }
    } finally {
      setPhotoToggleBusy(false);
    }
  };

  const handleTogglePreviewPeerPhoto = async () => {
    if (
      !isMockMode ||
      isLocked ||
      photoToggleBusy ||
      !(matchRepo instanceof MockMatchAdapter)
    ) {
      return;
    }
    setPhotoToggleBusy(true);
    try {
      const updated = await matchRepo.previewSimulatePeerPhotoVisibility(
        match.matchId,
        !peerPhotoVisible
      );
      onMatchUpdated?.(updated);
    } catch (err) {
      setComposerError(
        isDomainError(err) ? err.message : t('auth.genericError')
      );
    } finally {
      setPhotoToggleBusy(false);
    }
  };

  const handleStarterClick = (text: string) => {
    if (isLocked) return;
    setDraft(text);
    setComposerError(undefined);
    requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
  };

  const peer = match.peerProfile;
  const starters = useMemo(() => {
    const list = [
      t('matches.starterTea'),
      t('matches.starterWeekend'),
      t('matches.starterBook'),
    ];
    if (peer.interests.length > 0) {
      const firstInterest = formatInterestLabel(peer.interests[0], t);
      list.unshift(
        t('matches.starterInterests').replace('{interest}', firstInterest)
      );
    }
    return list.slice(0, 3);
  }, [peer.interests, t]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#FFFFFF] dark:bg-[#000000]">
      {/* Sticky Thread Header */}
      <header className="shrink-0 safe-top bg-[#FFFFFF] dark:bg-[#000000] border-b border-[#E4E4E7] dark:border-[#262626] relative z-20">
        <div className="h-[56px] px-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={t('matches.backToMatches')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <ArrowLeft className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileSheetMode('none');
                setProfileSheetOpen(true);
              }}
              className="min-h-[44px] flex items-center gap-2.5 min-w-0 text-left pr-2 rounded-[8px] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <Avatar
                src={
                  peerPhotoVisible
                    ? peer.avatarUrl ?? peer.photoUrls[0]
                    : undefined
                }
                alt={peer.displayName}
                initials={peer.displayName.slice(0, 2)}
                size="sm"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
                  {peer.displayName},{' '}
                  <span className="tabular-nums">{peer.age}</span>
                </p>
                <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                  {formatLocationLabel(peer, t)}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-0.5 relative shrink-0">
            <button
              type="button"
              disabled={isLocked}
              onClick={() => void startCall('MATCH', match.matchId)}
              aria-label={t('voice.startCallLabel')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[#71717A] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
            >
              <Phone className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={t('matches.menuButton')}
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
                  className="absolute right-1 top-12 z-30 w-52 rounded-[12px] bg-[#FFFFFF] dark:bg-[#111111] border border-[#E4E4E7] dark:border-[#262626] py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setProfileSheetMode('none');
                      setProfileSheetOpen(true);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer text-left"
                  >
                    <User className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                    {t('matches.viewProfile')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isLocked || photoToggleBusy}
                    onClick={() => {
                      setMenuOpen(false);
                      void handleToggleMyPhotoVisibility();
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50 cursor-pointer text-left"
                  >
                    {myPhotoVisible ? (
                      <EyeOff
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Eye
                        className="w-4 h-4 stroke-[1.75]"
                        aria-hidden="true"
                      />
                    )}
                    {myPhotoVisible
                      ? t('matches.hideMyPhotoAction')
                      : t('matches.showMyPhotoAction')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setProfileSheetMode('report');
                      setProfileSheetOpen(true);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] cursor-pointer text-left"
                  >
                    <ShieldAlert
                      className="w-4 h-4 stroke-[1.75]"
                      aria-hidden="true"
                    />
                    {t('matches.reportUser')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isLocked}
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
                    disabled={isLocked}
                    onClick={() => {
                      setMenuOpen(false);
                      setUnmatchConfirmOpen(true);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50 cursor-pointer text-left"
                  >
                    <UserMinus
                      className="w-4 h-4 stroke-[1.75]"
                      aria-hidden="true"
                    />
                    {t('matches.unmatchButton')}
                  </button>
                    {isMockMode && !isLocked ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            void previewSimulateIncomingCall('MATCH', match.matchId);
                          }}
                          className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer text-left"
                        >
                          <PhoneIncoming
                            className="w-4 h-4 stroke-[1.75]"
                            aria-hidden="true"
                          />
                          {t('voice.previewSimulateIncoming')}
                        </button>
                        {matchRepo instanceof MockMatchAdapter ? (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={photoToggleBusy}
                            onClick={() => {
                              setMenuOpen(false);
                              void handleTogglePreviewPeerPhoto();
                            }}
                            className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] disabled:opacity-50 cursor-pointer text-left"
                          >
                            {peerPhotoVisible ? (
                              <EyeOff
                                className="w-4 h-4 stroke-[1.75]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Eye
                                className="w-4 h-4 stroke-[1.75]"
                                aria-hidden="true"
                              />
                            )}
                            {t('matches.previewTogglePeerPhoto')}
                          </button>
                        ) : null}
                      </>
                    ) : null}
                    <div className="my-1 border-t border-[#E4E4E7] dark:border-[#262626]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setProfileSheetMode('block');
                      setProfileSheetOpen(true);
                    }}
                    className="w-full min-h-[44px] px-3.5 flex items-center gap-2.5 text-sm text-[#9B1C2E] dark:text-[#F06475] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B] cursor-pointer text-left"
                  >
                    <UserX className="w-4 h-4 stroke-[1.75]" aria-hidden="true" />
                    {t('matches.blockUser')}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && !isLocked ? (
        <div
          role="status"
          className="shrink-0 px-4 py-2 bg-[#FFF2CC] dark:bg-[#3B321A] border-b border-[#E8D69E] dark:border-[#574A28] flex items-center gap-2 text-xs text-[#7E5100] dark:text-[#FFD470]"
        >
          <WifiOff className="w-4 h-4 shrink-0 stroke-[1.75]" aria-hidden="true" />
          <span>{t('matches.offlineBanner')}</span>
        </div>
      ) : null}

      {/* Scrollable Message History */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-3"
      >
        <p className="text-[11px] leading-relaxed text-center text-[#71717A] dark:text-[#A1A1AA] px-2">
          {t('matches.securityNote')}
        </p>

        {match.source === 'ANONYMOUS_REVEAL' ? (() => {
          const sharedParts: string[] = [];
          if (match.sharedCity) {
            sharedParts.push(t(`profile.cities.${match.sharedCity}`));
          }
          if (match.sharedInterests && match.sharedInterests.length > 0) {
            sharedParts.push(
              match.sharedInterests
                .slice(0, 3)
                .map((tag) => formatInterestLabel(tag, t))
                .join(', ')
            );
          }
          return (
            <div className="px-3 py-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111] text-[11px] text-center text-[#71717A] dark:text-[#A1A1AA]">
              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                {t('matches.memoryNotePrefix')}
              </span>
              {sharedParts.length > 0
                ? ` · ${t('matches.memorySharedLabel').replace('{items}', sharedParts.join(' · '))}`
                : ''}
            </div>
          );
        })() : null}

        {match.source === 'ANONYMOUS_REVEAL' ||
        !myPhotoVisible ||
        !peerPhotoVisible ? (
          <div className="px-3 py-2 rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111] flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {myPhotoVisible ? (
                <Eye
                  className="w-3.5 h-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
              ) : (
                <EyeOff
                  className="w-3.5 h-3.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                  aria-hidden="true"
                />
              )}
              <span className="text-[11px] leading-snug text-[#71717A] dark:text-[#A1A1AA]">
                {!myPhotoVisible && !peerPhotoVisible
                  ? t('matches.photosBothHiddenNotice')
                  : !myPhotoVisible && peerPhotoVisible
                    ? t('matches.myPhotoHiddenPeerVisibleNotice').replace(
                        '{name}',
                        peer.displayName
                      )
                    : myPhotoVisible && !peerPhotoVisible
                      ? t('matches.myPhotoVisiblePeerHiddenNotice').replace(
                          '{name}',
                          peer.displayName
                        )
                      : t('matches.myPhotoVisiblePeerVisibleNotice').replace(
                          '{name}',
                          peer.displayName
                        )}
              </span>
            </div>
            {!isLocked ? (
              <button
                type="button"
                disabled={photoToggleBusy}
                onClick={() => void handleToggleMyPhotoVisibility()}
                className="min-h-[36px] px-2.5 rounded-[6px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA] hover:border-[#DC2636] dark:hover:border-[#E53945] disabled:opacity-50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                {myPhotoVisible
                  ? t('matches.hideMyPhotoAction')
                  : t('matches.showMyPhotoAction')}
              </button>
            ) : null}
          </div>
        ) : null}

        {hasMore && !loading ? (
          <div className="flex justify-center">
            <Button
              variant="secondary"
              size="sm"
              loading={loadingEarlier}
              onClick={() => void handleLoadEarlier()}
            >
              {loadingEarlier
                ? t('matches.loadingEarlier')
                : t('matches.loadEarlier')}
            </Button>
          </div>
        ) : null}

        {loading ? (
          <div className="flex flex-col gap-3 py-2">
            <SkeletonRow
              lines={2}
              showAvatar={false}
              label={t('matches.loadingMessages')}
            />
            <SkeletonRow
              lines={2}
              showAvatar={false}
              label={t('matches.loadingMessages')}
            />
          </div>
        ) : messages.length === 0 && !isLocked ? (
          <div className="my-auto py-4">
            <Card padding="lg" className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {t('matches.startersHeading')}
                </h2>
                <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('matches.startersEmptyBody').replace(
                    '{name}',
                    peer.displayName
                  )}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {starters.map((promptText) => (
                  <button
                    key={promptText}
                    type="button"
                    onClick={() => handleStarterClick(promptText)}
                    className="min-h-[44px] px-3 py-2 text-left text-xs leading-snug rounded-[8px] border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#000000] text-[#09090B] dark:text-[#FAFAFA] hover:border-[#DC2636] dark:hover:border-[#E53945] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]"
                  >
                    {promptText}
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
                  <div
                    className={[
                      'px-3.5 py-2.5 rounded-[12px] text-sm leading-relaxed whitespace-pre-wrap break-words',
                      msg.isSelf
                        ? isFailed
                          ? 'bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] border border-[#EBC2C8] dark:border-[#6B2B35]'
                          : 'bg-[#DC2636] text-[#FFFFFF] dark:bg-[#E53945] dark:text-[#000000]'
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
                          onClick={() => handleRetryFailed(msg)}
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
      </div>

      {/* Bottom Area: Lockout Notice OR Sticky Keyboard-Safe Composer */}
      {isLocked ? (
        <div className="shrink-0 keyboard-safe-bottom safe-x px-4 py-3 bg-[#FFFFFF] dark:bg-[#111111] border-t border-[#E4E4E7] dark:border-[#262626]">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-start gap-2.5">
              <Lock
                className="w-4 h-4 mt-0.5 shrink-0 text-[#71717A] dark:text-[#A1A1AA] stroke-[1.75]"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-0.5 min-w-0">
                <p className="text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  {lockedReason === 'blocked'
                    ? t('matches.lockedBlockedTitle')
                    : t('matches.lockedUnmatchedTitle')}
                </p>
                <p className="text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {t('matches.lockedGenericBody')}
                </p>
              </div>
            </div>
            <Button variant="secondary" size="sm" fullWidth onClick={onBack}>
              {t('matches.backToMatches')}
            </Button>
          </div>
        </div>
      ) : (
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
            <div className="flex-1 min-w-0 relative">
              <textarea
                ref={composerRef}
                rows={1}
                maxLength={MAX_CHAT_MESSAGE_LENGTH}
                value={draft}
                onFocus={() => {
                  window.setTimeout(() => scrollToBottom('smooth'), 120);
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
                placeholder={t('matches.inputPlaceholder')}
                aria-label={t('matches.inputPlaceholder')}
                className="w-full min-h-[44px] max-h-[112px] px-3 py-2.5 text-sm leading-snug rounded-[8px] bg-[#FFFFFF] dark:bg-[#000000] text-[#09090B] dark:text-[#FAFAFA] placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626] focus:outline-none focus:ring-2 focus:ring-[#DC2636] dark:focus:ring-[#E53945] resize-none overflow-y-auto"
              />
            </div>

            <button
              type="submit"
              disabled={draft.trim().length === 0}
              aria-label={t('matches.sendButton')}
              className="min-h-[44px] min-w-[44px] px-3.5 inline-flex items-center justify-center rounded-[8px] bg-[#DC2636] text-[#FFFFFF] hover:bg-[#B91C1C] dark:bg-[#E53945] dark:text-[#000000] dark:hover:bg-[#DC2636] dark:hover:text-[#FFFFFF] disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945] shrink-0"
            >
              <SendHorizontal
                className="w-4 h-4 stroke-[2]"
                aria-hidden="true"
              />
            </button>
          </div>

          {draft.length > 750 ? (
            <div className="flex justify-end px-1">
              <span
                className={[
                  'text-[11px] tabular-nums',
                  draft.length >= MAX_CHAT_MESSAGE_LENGTH
                    ? 'text-[#9B1C2E] dark:text-[#F06475] font-medium'
                    : 'text-[#71717A] dark:text-[#A1A1AA]',
                ].join(' ')}
              >
                {draft.length}/{MAX_CHAT_MESSAGE_LENGTH}
              </span>
            </div>
          ) : null}
        </form>
      )}

      <ProfileDetailSheet
        profile={peer}
        open={profileSheetOpen}
        isMatched
        forceHidePhotos={!peerPhotoVisible}
        hiddenPhotosNotice={t('matches.peerPhotoHiddenProfileBody').replace(
          '{name}',
          peer.displayName
        )}
        reportTargetType="MATCH"
        reportTargetId={match.matchId}
        initialSafetyMode={profileSheetMode}
        onClose={() => setProfileSheetOpen(false)}
        onBlocked={() => {
          setProfileSheetOpen(false);
          setLockedReason('blocked');
          onMatchRemoved(match.matchId);
        }}
        onMessage={() => setProfileSheetOpen(false)}
        onUnmatch={() => {
          setProfileSheetOpen(false);
          setUnmatchConfirmOpen(true);
        }}
      />

      <ModalSheet
        open={unmatchConfirmOpen}
        onClose={() => setUnmatchConfirmOpen(false)}
        title={t('matches.unmatchConfirmTitle').replace(
          '{name}',
          peer.displayName
        )}
        closeLabel={t('common.close')}
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
            {t('matches.unmatchConfirmBody')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="secondary"
              fullWidth
              disabled={unmatching}
              onClick={() => setUnmatchConfirmOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={unmatching}
              onClick={() => void handleConfirmUnmatch()}
            >
              {t('matches.unmatchConfirmAction')}
            </Button>
          </div>
        </div>
      </ModalSheet>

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
              {t('matches.endKindlyConfirmMatch')}
            </Button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
}
