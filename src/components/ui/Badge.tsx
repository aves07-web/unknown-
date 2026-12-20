import React from 'react';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'signal'
  | 'success'
  | 'warning'
  | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral:
    'bg-[#FFFFFF] dark:bg-[#000000] text-[#71717A] dark:text-[#A1A1AA] border-[#E4E4E7] dark:border-[#262626]',
  accent:
    'bg-[#FCE4E6] dark:bg-[#3D1F25] text-[#B91C1C] dark:text-[#F58B98] border-[#F2C6CA] dark:border-[#593038]',
  signal:
    'bg-[#F5A623] dark:bg-[#FFB84D] text-[#09090B] border-[#DF9112] dark:border-[#ECA234]',
  success:
    'bg-[#E6F4EC] dark:bg-[#1B3326] text-[#246B45] dark:text-[#6DD39C] border-[#C5E4D3] dark:border-[#2A4F3B]',
  warning:
    'bg-[#FFF2CC] dark:bg-[#3B321A] text-[#7E5100] dark:text-[#FFD470] border-[#E8D69E] dark:border-[#574A28]',
  danger:
    'bg-[#FDF0F2] dark:bg-[#31151B] text-[#9B1C2E] dark:text-[#F06475] border-[#EBC2C8] dark:border-[#6B2B35]',
};

export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap shrink-0',
        toneClasses[tone],
        className,
      ].join(' ')}
    >
      {children}
    </span>
  );
}
