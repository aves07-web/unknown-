import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface UseScrollDirectionOptions {
  scrollContainerRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  resetKey?: string | number;
  threshold?: number;
  topPinThreshold?: number;
}

export interface UseScrollDirectionResult {
  isVisible: boolean;
  show: () => void;
}

function getActiveScrollMetrics(
  el: HTMLElement | null,
  preferredSource?: 'element' | 'window'
): { scrollTop: number; maxScroll: number } {
  if (
    preferredSource === 'element' ||
    (preferredSource !== 'window' && el && el.scrollHeight > el.clientHeight + 1)
  ) {
    if (el) {
      return {
        scrollTop: el.scrollTop,
        maxScroll: Math.max(0, el.scrollHeight - el.clientHeight),
      };
    }
  }

  const docEl = document.documentElement;
  const winTop = window.scrollY || docEl.scrollTop || 0;
  const winMax = Math.max(0, docEl.scrollHeight - window.innerHeight);
  return {
    scrollTop: winTop,
    maxScroll: winMax,
  };
}

/**
 * Tracks scroll direction on the active scroll container (either AppShell's
 * inner <main> on desktop or window on mobile) using requestAnimationFrame
 * throttling, a deadzone threshold, and top-pinning near scrollTop <= 40px.
 */
export function useScrollDirection({
  scrollContainerRef,
  enabled = true,
  resetKey,
  threshold = 14,
  topPinThreshold = 40,
}: UseScrollDirectionOptions): UseScrollDirectionResult {
  const [isVisible, setIsVisible] = useState(true);
  const visibleRef = useRef(true);
  const anchorTopRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const sourceRef = useRef<'element' | 'window' | undefined>(undefined);

  const setVisibility = useCallback((nextVisible: boolean) => {
    if (visibleRef.current !== nextVisible) {
      visibleRef.current = nextVisible;
      setIsVisible(nextVisible);
    }
  }, []);

  const show = useCallback(() => {
    const { scrollTop, maxScroll } = getActiveScrollMetrics(
      scrollContainerRef.current
    );
    anchorTopRef.current = Math.max(0, Math.min(scrollTop, maxScroll));
    setVisibility(true);
  }, [scrollContainerRef, setVisibility]);

  useEffect(() => {
    if (!enabled) {
      setVisibility(true);
      return;
    }

    const { scrollTop, maxScroll } = getActiveScrollMetrics(
      scrollContainerRef.current
    );
    anchorTopRef.current = Math.max(0, Math.min(scrollTop, maxScroll));
    setVisibility(true);
  }, [enabled, resetKey, scrollContainerRef, setVisibility]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return;
    }

    const scrollEl = scrollContainerRef.current;

    const evaluateScroll = () => {
      rafIdRef.current = null;
      const { scrollTop: rawTop, maxScroll } = getActiveScrollMetrics(
        scrollContainerRef.current,
        sourceRef.current
      );

      if (maxScroll <= 0) {
        anchorTopRef.current = 0;
        setVisibility(true);
        return;
      }

      const currentTop = Math.max(0, Math.min(rawTop, maxScroll));

      if (currentTop <= topPinThreshold) {
        anchorTopRef.current = currentTop;
        setVisibility(true);
        return;
      }

      const delta = currentTop - anchorTopRef.current;

      if (visibleRef.current) {
        if (delta >= threshold) {
          anchorTopRef.current = currentTop;
          setVisibility(false);
        } else if (delta < 0) {
          anchorTopRef.current = currentTop;
        }
      } else {
        if (delta <= -threshold) {
          anchorTopRef.current = currentTop;
          setVisibility(true);
        } else if (delta > 0) {
          anchorTopRef.current = currentTop;
        }
      }
    };

    const scheduleEvaluation = (source: 'element' | 'window') => {
      sourceRef.current = source;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(evaluateScroll);
    };

    const handleElementScroll = () => scheduleEvaluation('element');
    const handleWindowScroll = () => scheduleEvaluation('window');

    scrollEl?.addEventListener('scroll', handleElementScroll, { passive: true });
    window.addEventListener('scroll', handleWindowScroll, { passive: true });

    return () => {
      scrollEl?.removeEventListener('scroll', handleElementScroll);
      window.removeEventListener('scroll', handleWindowScroll);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [enabled, scrollContainerRef, setVisibility, threshold, topPinThreshold]);

  return { isVisible, show };
}
