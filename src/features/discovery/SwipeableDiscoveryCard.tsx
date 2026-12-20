import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Heart, Lock, X } from 'lucide-react';
import {
  DiscoveryCardDTO,
  formatInterestLabel,
  formatLocationLabel,
  sanitizeImageSrc,
} from '../../domain';
import { Avatar, Card, InterestChip } from '../../components/ui';
import { useI18n } from '../../i18n';

export interface SwipeableDiscoveryCardProps {
  card: DiscoveryCardDTO;
  peekCard: DiscoveryCardDTO | null;
  exitingDirection: 'left' | 'right' | null;
  snapResetToken: number;
  disabled?: boolean;
  isMockMode?: boolean;
  prefersReducedMotion?: boolean;
  onSwipeCommit: (direction: 'left' | 'right') => void;
  onTapCard: () => void;
}

const HORIZONTAL_INTENT_PX = 12;
const TAP_MAX_DISTANCE_PX = 8;
const STAMP_START_PX = 35;
const COMMIT_DISTANCE_PX = 110;
const FLICK_MIN_DISTANCE_PX = 48;
const FLICK_MIN_VELOCITY_PX_PER_MS = 0.55;
const FLICK_STALE_MS = 90;
const EXIT_TRANSLATE_PX = 480;

interface DragTracker {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  maxDistance: number;
  axisLock: 'none' | 'horizontal' | 'vertical';
  captured: boolean;
}

function createInitialTracker(): DragTracker {
  return {
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    maxDistance: 0,
    axisLock: 'none',
    captured: false,
  };
}

interface DiscoveryCardFaceProps {
  card: DiscoveryCardDTO;
  isMockMode: boolean;
  likeStampOpacity?: number;
  passStampOpacity?: number;
}

function DiscoveryCardFace({
  card,
  isMockMode,
  likeStampOpacity = 0,
  passStampOpacity = 0,
}: DiscoveryCardFaceProps) {
  const { t } = useI18n();
  const profile = card.profile;
  const primaryPhoto = sanitizeImageSrc(
    profile.avatarUrl ?? profile.photoUrls[0]
  );
  const isMatchedOnlyLocked =
    profile.visibilitySettings.photoVisibility === 'MATCHED_ONLY';
  const shouldBlurPhoto = Boolean(
    profile.visibilitySettings.blurPhotosUntilMatched
  );

  return (
    <Card padding="none" className="relative overflow-hidden flex flex-col">
      {likeStampOpacity > 0 ? (
        <div
          aria-hidden="true"
          style={{ opacity: likeStampOpacity }}
          className="pointer-events-none absolute top-4 left-4 z-20 px-3.5 py-1.5 rounded-full border-2 border-[#DC2636] dark:border-[#E53945] bg-[#FFFFFF]/95 dark:bg-[#000000]/95 text-[#DC2636] dark:text-[#E53945] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm -rotate-6 motion-reduce:rotate-0"
        >
          <Heart className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
          <span>{t('discover.likeStamp')}</span>
        </div>
      ) : null}

      {passStampOpacity > 0 ? (
        <div
          aria-hidden="true"
          style={{ opacity: passStampOpacity }}
          className="pointer-events-none absolute top-4 right-4 z-20 px-3.5 py-1.5 rounded-full border-2 border-[#09090B] dark:border-[#FFFFFF] bg-[#FFFFFF]/95 dark:bg-[#000000]/95 text-[#09090B] dark:text-[#FFFFFF] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm rotate-6 motion-reduce:rotate-0"
        >
          <X className="w-3.5 h-3.5 stroke-[2.25]" aria-hidden="true" />
          <span>{t('discover.passStamp')}</span>
        </div>
      ) : null}

      {primaryPhoto ? (
        <div className="relative aspect-[4/5] w-full bg-[#F4F4F5] dark:bg-[#18181B] border-b border-[#E4E4E7] dark:border-[#262626] overflow-hidden">
          <img
            src={primaryPhoto}
            alt={profile.displayName}
            draggable={false}
            referrerPolicy="no-referrer"
            className={[
              'w-full h-full object-cover select-none',
              shouldBlurPhoto ? 'blur-lg scale-105' : '',
            ].join(' ')}
          />
          {shouldBlurPhoto ? (
            <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-[6px] bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626] text-[11px] font-medium text-[#09090B] dark:text-[#FAFAFA]">
              {t('discover.blurredPhotoBadge')}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="aspect-[4/3] w-full bg-[#FFFFFF] dark:bg-[#000000] border-b border-[#E4E4E7] dark:border-[#262626] flex flex-col items-center justify-center text-center p-6 gap-2.5">
          {isMatchedOnlyLocked ? (
            <div className="w-11 h-11 rounded-full border border-[#E4E4E7] dark:border-[#262626] bg-[#FFFFFF] dark:bg-[#111111] flex items-center justify-center text-[#71717A] dark:text-[#A1A1AA]">
              <Lock className="w-5 h-5 stroke-[1.75]" aria-hidden="true" />
            </div>
          ) : (
            <Avatar
              alt={profile.displayName}
              initials={profile.displayName.slice(0, 2)}
              size="xl"
            />
          )}
          <p className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {isMatchedOnlyLocked
              ? t('discover.photoLockedTitle')
              : t('discover.noPhotoTitle')}
          </p>
          {isMatchedOnlyLocked ? (
            <p className="text-xs text-[#71717A] dark:text-[#A1A1AA] max-w-[240px]">
              {t('discover.photoLockedBody')}
            </p>
          ) : null}
        </div>
      )}

      <div className="p-4 flex flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-lg font-semibold text-[#09090B] dark:text-[#FAFAFA]">
              {profile.displayName},{' '}
              <span className="tabular-nums">{profile.age}</span>
            </h2>
            {profile.intention ? (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#F4F4F5] dark:bg-[#18181B] text-[#71717A] dark:text-[#A1A1AA] border border-[#E4E4E7] dark:border-[#262626]">
                {t(`profile.intentionOptions.${profile.intention}`)}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
            {formatLocationLabel(profile, t)} · {t('common.verified18')}
            {isMockMode ? ` · ${t('discover.devFixtureNote')}` : ''}
          </p>
        </div>

        {profile.bio ? (
          <p className="text-sm leading-relaxed text-[#09090B] dark:text-[#FAFAFA]">
            {profile.bio}
          </p>
        ) : null}

        {profile.interests.length > 0 ? (
          <div className="flex flex-col gap-1.5 pt-0.5">
            {card.compatibilityHints.length > 0 ? (
              <span className="text-[11px] font-medium text-[#71717A] dark:text-[#A1A1AA]">
                {t('discover.sharedInterestsPrefix')}
              </span>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {profile.interests.map((tag, idx) => (
                <InterestChip
                  key={tag}
                  toneKey={idx}
                  label={formatInterestLabel(tag, t)}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function SwipeableDiscoveryCard({
  card,
  peekCard,
  exitingDirection,
  snapResetToken,
  disabled = false,
  isMockMode = false,
  prefersReducedMotion = false,
  onSwipeCommit,
  onTapCard,
}: SwipeableDiscoveryCardProps) {
  const { t } = useI18n();
  const [dragX, setDragX] = useState(0);
  const [isDraggingHorizontal, setIsDraggingHorizontal] = useState(false);
  const [isSnappingBack, setIsSnappingBack] = useState(false);

  const dragRef = useRef<DragTracker>(createInitialTracker());
  const rafRef = useRef<number | null>(null);
  const pendingDragXRef = useRef<number | null>(null);

  const cancelPendingRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingDragXRef.current = null;
  }, []);

  const scheduleDragX = useCallback((nextX: number) => {
    pendingDragXRef.current = nextX;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (pendingDragXRef.current !== null) {
        setDragX(pendingDragXRef.current);
      }
    });
  }, []);

  useEffect(() => {
    return () => cancelPendingRaf();
  }, [cancelPendingRaf]);

  useEffect(() => {
    if (snapResetToken === 0) return;
    cancelPendingRaf();
    dragRef.current.active = false;
    dragRef.current.captured = false;
    setIsDraggingHorizontal(false);
    setIsSnappingBack(true);
    setDragX(0);
  }, [snapResetToken, cancelPendingRaf]);

  const releaseCaptureSafely = (
    el: HTMLDivElement,
    pointerId: number,
    wasCaptured: boolean
  ) => {
    if (!wasCaptured) return;
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore synthetic pointer events without active capture
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || exitingDirection !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, a, input, textarea, select')) {
      return;
    }

    cancelPendingRaf();
    const now = performance.now();
    const tracker = createInitialTracker();
    tracker.active = true;
    tracker.pointerId = e.pointerId;
    tracker.startX = e.clientX;
    tracker.startY = e.clientY;
    tracker.lastX = e.clientX;
    tracker.lastTime = now;

    if (e.pointerType === 'mouse') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
        tracker.captured = true;
      } catch {
        // Ignore if capture is unavailable
      }
    }

    dragRef.current = tracker;
    setIsSnappingBack(false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || e.pointerId !== d.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const dist = Math.hypot(dx, dy);
    if (dist > d.maxDistance) {
      d.maxDistance = dist;
    }

    const now = performance.now();
    const dt = now - d.lastTime;
    if (dt > 0) {
      const instantVelocity = (e.clientX - d.lastX) / dt;
      d.velocityX = d.velocityX * 0.4 + instantVelocity * 0.6;
      d.lastX = e.clientX;
      d.lastTime = now;
    }

    if (d.axisLock === 'none') {
      if (Math.abs(dy) > HORIZONTAL_INTENT_PX && Math.abs(dy) > Math.abs(dx)) {
        d.axisLock = 'vertical';
        releaseCaptureSafely(e.currentTarget, e.pointerId, d.captured);
        d.captured = false;
        return;
      }

      if (Math.abs(dx) > HORIZONTAL_INTENT_PX && Math.abs(dx) >= Math.abs(dy)) {
        d.axisLock = 'horizontal';
        if (!d.captured) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            d.captured = true;
          } catch {
            // Ignore if capture is unavailable
          }
        }
        setIsDraggingHorizontal(true);
        setIsSnappingBack(false);
      } else {
        return;
      }
    }

    if (d.axisLock === 'horizontal') {
      scheduleDragX(dx);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || e.pointerId !== d.pointerId) return;

    cancelPendingRaf();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const totalDistance = Math.max(d.maxDistance, Math.hypot(dx, dy));
    const axis = d.axisLock;
    const isFreshFlick = performance.now() - d.lastTime <= FLICK_STALE_MS;
    const effectiveVelocity = isFreshFlick ? d.velocityX : 0;
    const wasCaptured = d.captured;

    d.active = false;
    d.captured = false;
    releaseCaptureSafely(e.currentTarget, e.pointerId, wasCaptured);
    setIsDraggingHorizontal(false);

    if (axis !== 'horizontal' && totalDistance <= TAP_MAX_DISTANCE_PX) {
      setDragX(0);
      onTapCard();
      return;
    }

    if (axis !== 'horizontal') {
      setIsSnappingBack(true);
      setDragX(0);
      return;
    }

    const isFlickRight =
      effectiveVelocity >= FLICK_MIN_VELOCITY_PX_PER_MS &&
      dx >= FLICK_MIN_DISTANCE_PX;
    const isFlickLeft =
      effectiveVelocity <= -FLICK_MIN_VELOCITY_PX_PER_MS &&
      dx <= -FLICK_MIN_DISTANCE_PX;

    if (dx >= COMMIT_DISTANCE_PX || isFlickRight) {
      setDragX(dx);
      onSwipeCommit('right');
    } else if (dx <= -COMMIT_DISTANCE_PX || isFlickLeft) {
      setDragX(dx);
      onSwipeCommit('left');
    } else {
      setIsSnappingBack(true);
      setDragX(0);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || e.pointerId !== d.pointerId) return;

    cancelPendingRaf();
    const wasCaptured = d.captured;
    d.active = false;
    d.captured = false;
    releaseCaptureSafely(e.currentTarget, e.pointerId, wasCaptured);
    setIsDraggingHorizontal(false);
    setIsSnappingBack(true);
    setDragX(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || exitingDirection !== null) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTapCard();
    }
  };

  const likeStampOpacity =
    exitingDirection === 'right'
      ? 1
      : dragX > STAMP_START_PX
        ? Math.min(1, (dragX - STAMP_START_PX) / (COMMIT_DISTANCE_PX - STAMP_START_PX))
        : 0;

  const passStampOpacity =
    exitingDirection === 'left'
      ? 1
      : dragX < -STAMP_START_PX
        ? Math.min(1, (-dragX - STAMP_START_PX) / (COMMIT_DISTANCE_PX - STAMP_START_PX))
        : 0;

  const dragProgress = exitingDirection
    ? 1
    : Math.min(1, Math.abs(dragX) / COMMIT_DISTANCE_PX);

  let translateX = dragX;
  let tiltDeg = prefersReducedMotion
    ? 0
    : Math.max(-12, Math.min(12, dragX * 0.04));
  let cardOpacity = 1;
  let transitionValue = 'none';

  if (exitingDirection !== null) {
    if (prefersReducedMotion) {
      translateX = 0;
      tiltDeg = 0;
      cardOpacity = 0;
      transitionValue = 'opacity 120ms ease-out';
    } else {
      translateX =
        exitingDirection === 'right' ? EXIT_TRANSLATE_PX : -EXIT_TRANSLATE_PX;
      tiltDeg = exitingDirection === 'right' ? 12 : -12;
      cardOpacity = 0;
      transitionValue = 'transform 200ms ease-out, opacity 200ms ease-out';
    }
  } else if (!isDraggingHorizontal && isSnappingBack) {
    transitionValue = prefersReducedMotion ? 'none' : 'transform 180ms ease-out';
  }

  const peekScale = prefersReducedMotion ? 1 : 0.96 + 0.04 * dragProgress;
  const peekTranslateY = prefersReducedMotion ? 0 : 8 * (1 - dragProgress);
  const peekOpacity = 0.72 + 0.28 * dragProgress;

  return (
    <div className="relative">
      {peekCard ? (
        <div
          aria-hidden="true"
          style={{
            transform: `translate3d(0, ${peekTranslateY}px, 0) scale(${peekScale})`,
            opacity: peekOpacity,
            transition: isDraggingHorizontal
              ? 'none'
              : prefersReducedMotion
                ? 'opacity 120ms ease-out'
                : 'transform 180ms ease-out, opacity 180ms ease-out',
          }}
          className="absolute inset-x-0 top-0 bottom-0 z-0 pointer-events-none select-none overflow-hidden rounded-[12px]"
        >
          <DiscoveryCardFace card={peekCard} isMockMode={isMockMode} />
        </div>
      ) : null}

      <div
        role="group"
        aria-label={`${card.profile.displayName}, ${card.profile.age}. ${t('discover.detailsButton')}`}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        style={{
          transform: `translate3d(${translateX}px, 0, 0) rotate(${tiltDeg}deg)`,
          opacity: cardOpacity,
          transition: transitionValue,
        }}
        className={[
          'relative z-10 touch-pan-y select-none rounded-[12px] will-change-transform',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945]',
          isDraggingHorizontal ? 'cursor-grabbing' : 'cursor-grab',
        ].join(' ')}
      >
        <DiscoveryCardFace
          card={card}
          isMockMode={isMockMode}
          likeStampOpacity={likeStampOpacity}
          passStampOpacity={passStampOpacity}
        />
      </div>
    </div>
  );
}
