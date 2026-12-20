import React, { useEffect, useRef } from 'react';
import { useScrollDirection } from '../../hooks/useScrollDirection';
import { AppTabId, BottomNav, BottomNavProps } from './BottomNav';

export interface AppShellProps {
  brandTitle: string;
  sectionTitle: string;
  headerAction?: React.ReactNode;
  bottomNav?: BottomNavProps;
  reserveBottomNavSpace?: boolean;
  hideHeader?: boolean;
  fullBleed?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  brandTitle,
  sectionTitle,
  headerAction,
  bottomNav,
  reserveBottomNavSpace,
  hideHeader = false,
  fullBleed = false,
  children,
}: AppShellProps) {
  const mainRef = useRef<HTMLElement | null>(null);
  const prevTabRef = useRef<AppTabId | undefined>(bottomNav?.activeTab);

  useEffect(() => {
    const nextTab = bottomNav?.activeTab;
    if (nextTab && prevTabRef.current && prevTabRef.current !== nextTab) {
      if (mainRef.current) {
        mainRef.current.scrollTop = 0;
      }
      if (typeof window !== 'undefined' && window.scrollY > 0) {
        window.scrollTo({ top: 0 });
      }
    }
    if (nextTab) {
      prevTabRef.current = nextTab;
    }
  }, [bottomNav?.activeTab]);

  const { isVisible: dockVisible, show: showDock } = useScrollDirection({
    scrollContainerRef: mainRef,
    enabled: Boolean(bottomNav),
    resetKey: bottomNav?.activeTab,
  });

  const shouldPadBottom =
    !fullBleed && (reserveBottomNavSpace ?? Boolean(bottomNav));

  return (
    <div className="min-h-dvh w-full bg-[#F7EBE6] dark:bg-[#110A0C] safe-x md:py-6 md:px-4 flex justify-center items-start">
      <div
        className={[
          'relative w-full max-w-[440px] flex flex-col bg-[#FFF8F5] dark:bg-[#191012] md:rounded-[16px] md:border md:border-[#EEDCD6] md:dark:border-[#3B252A] overflow-x-clip md:overflow-hidden',
          fullBleed
            ? 'h-dvh md:h-[calc(100dvh-3rem)] md:max-h-[860px]'
            : 'min-h-dvh md:min-h-[calc(100dvh-3rem)] md:h-[calc(100dvh-3rem)] md:max-h-[860px]',
        ].join(' ')}
      >
        {!hideHeader ? (
          <header className="sticky top-0 z-20 shrink-0 safe-top bg-[#FFF8F5] dark:bg-[#191012] border-b border-[#EEDCD6] dark:border-[#3B252A]">
            <div className="h-[52px] px-4 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-sm font-bold tracking-tight text-[#2D1619] dark:text-[#F7ECEE] whitespace-nowrap shrink-0">
                  {brandTitle}
                </span>
                <span
                  aria-hidden="true"
                  className="text-xs text-[#75565B] dark:text-[#B89AA0]"
                >
                  ·
                </span>
                <h1 className="text-sm font-medium text-[#75565B] dark:text-[#B89AA0] truncate">
                  {sectionTitle}
                </h1>
              </div>

              {headerAction ? (
                <div className="shrink-0 flex items-center">{headerAction}</div>
              ) : null}
            </div>
          </header>
        ) : null}

        <main
          ref={mainRef}
          className={
            fullBleed
              ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
              : [
                  'flex-1 overflow-y-auto px-4 pt-5',
                  shouldPadBottom ? 'pb-28' : 'pb-5',
                ].join(' ')
          }
        >
          {children}
        </main>

        {bottomNav ? (
          <BottomNav
            {...bottomNav}
            visible={dockVisible}
            onFocusWithin={showDock}
          />
        ) : null}
      </div>
    </div>
  );
}
