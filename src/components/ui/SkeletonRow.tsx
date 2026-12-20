import { Card } from './Card';

export interface SkeletonRowProps {
  lines?: 2 | 3;
  showAvatar?: boolean;
  label?: string;
}

export function SkeletonRow({
  lines = 2,
  showAvatar = true,
  label,
}: SkeletonRowProps) {
  return (
    <Card
      padding="md"
      role="status"
      aria-label={label ?? 'Loading'}
      className="flex items-center gap-3.5"
    >
      {showAvatar ? (
        <div
          aria-hidden="true"
          className="w-11 h-11 rounded-full shrink-0 bg-[#EEDCD6]/75 dark:bg-[#3B252A]"
        />
      ) : null}
      <div className="flex-1 flex flex-col gap-2 min-w-0">
        <div
          aria-hidden="true"
          className="h-3.5 w-2/5 rounded-[4px] bg-[#EEDCD6]/85 dark:bg-[#3B252A]"
        />
        <div
          aria-hidden="true"
          className="h-3 w-4/5 rounded-[4px] bg-[#EEDCD6]/60 dark:bg-[#3B252A]/75"
        />
        {lines === 3 ? (
          <div
            aria-hidden="true"
            className="h-3 w-3/5 rounded-[4px] bg-[#EEDCD6]/45 dark:bg-[#3B252A]/55"
          />
        ) : null}
      </div>
    </Card>
  );
}
