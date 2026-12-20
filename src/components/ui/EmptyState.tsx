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
      <div className="w-12 h-12 rounded-full bg-[#FFF8F5] dark:bg-[#191012] border border-[#EEDCD6] dark:border-[#3B252A] flex items-center justify-center text-[#75565B] dark:text-[#B89AA0]">
        {icon}
      </div>

      <div className="flex flex-col gap-1.5 max-w-[300px]">
        {metaLine ? (
          <p className="text-xs font-medium text-[#C83E4D] dark:text-[#E05A68] tabular-nums">
            {metaLine}
          </p>
        ) : null}
        <h2 className="text-base font-semibold text-[#2D1619] dark:text-[#F7ECEE] text-balance">
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-[#75565B] dark:text-[#B89AA0]">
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
