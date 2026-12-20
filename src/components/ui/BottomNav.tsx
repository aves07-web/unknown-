import React from 'react';
import { Clock, Compass, MessageCircle, User } from 'lucide-react';

export type AppTabId = 'discover' | 'anonymous' | 'matches' | 'profile';

export interface BottomNavLabels {
  discover: string;
  anonymous: string;
  matches: string;
  profile: string;
}

export interface BottomNavProps {
  activeTab: AppTabId;
  onSelectTab: (tab: AppTabId) => void;
  labels: BottomNavLabels;
  anonymousEnabled?: boolean;
  visible?: boolean;
  onFocusWithin?: () => void;
}

const TAB_ICONS: Record<AppTabId, React.ComponentType<{ className?: string }>> = {
  discover: Compass,
  anonymous: Clock,
  matches: MessageCircle,
  profile: User,
};

const TAB_ORDER: AppTabId[] = ['discover', 'anonymous', 'matches', 'profile'];

export function BottomNav({
  activeTab,
  onSelectTab,
  labels,
  anonymousEnabled = true,
  visible = true,
  onFocusWithin,
}: BottomNavProps) {
  const visibleTabs = anonymousEnabled
    ? TAB_ORDER
    : TAB_ORDER.filter((id) => id !== 'anonymous');

  return (
    <div className="fixed bottom-[calc(12px+env(safe-area-inset-bottom,0px))] inset-x-0 z-30 flex justify-center pl-[calc(12px+env(safe-area-inset-left,0px))] pr-[calc(12px+env(safe-area-inset-right,0px))] pointer-events-none md:absolute md:bottom-3 md:inset-x-0 md:px-4">
      <nav
        aria-label="Primary navigation"
        onFocus={onFocusWithin}
        className={[
          'w-full max-w-[408px] rounded-full bg-[#FFFFFF] dark:bg-[#24171A] border border-[#EEDCD6] dark:border-[#3B252A] shadow-sm',
          'transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none will-change-transform',
          'focus-within:translate-y-0 focus-within:opacity-100 focus-within:pointer-events-auto',
          visible
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-[calc(100%+24px+env(safe-area-inset-bottom))] opacity-0 pointer-events-none',
        ].join(' ')}
      >
        <div
          className={`grid h-[56px] p-1 gap-1 ${visibleTabs.length === 3 ? 'grid-cols-3' : 'grid-cols-4'}`}
        >
          {visibleTabs.map((tabId) => {
            const Icon = TAB_ICONS[tabId];
            const isActive = activeTab === tabId;

            return (
              <button
                key={tabId}
                type="button"
                onClick={() => onSelectTab(tabId)}
                aria-current={isActive ? 'page' : undefined}
                className={[
                  'relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-full transition-colors cursor-pointer',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68]',
                  isActive
                    ? 'bg-[#FCE4E6] text-[#A62F3C] dark:bg-[#3D1F25] dark:text-[#F7ECEE]'
                    : 'text-[#75565B] dark:text-[#B89AA0] hover:text-[#2D1619] dark:hover:text-[#F7ECEE] hover:bg-[#FBF0EC] dark:hover:bg-[#2E1E22]',
                ].join(' ')}
              >
                <Icon
                  className={[
                    'w-[18px] h-[18px] stroke-[1.75] shrink-0',
                    isActive ? 'text-[#C83E4D] dark:text-[#E05A68]' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-medium leading-none whitespace-nowrap">
                  {labels[tabId]}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
