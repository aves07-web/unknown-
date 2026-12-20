import React from 'react';
import { Button } from './Button';
import { Card } from './Card';

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  metaLine?: string;
}

export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  metaLine,
}: EmptyStateProps) {
  return (
    <Card padding="lg" className="text-center flex flex-col items-center gap-4">
      <div className="w-12 h-12 rounded-full bg-[#FFFFFF] dark:bg-[#000000] border border-[#E4E4E7] dark:border-[#262626] flex items-center justify-center text-[#71717A] dark:text-[#A1A1AA]">
        {icon}
      </div>

      <div className="flex flex-col gap-1.5 max-w-[300px]">
        {metaLine ? (
          <p className="text-xs font-medium text-[#DC2636] dark:text-[#E53945] tabular-nums">
            {metaLine}
          </p>
        ) : null}
        <h2 className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA] text-balance">
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
          {body}
        </p>
      </div>

      {actionLabel && onAction ? (
        <Button variant="secondary" size="md" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </Card>
  );
}
