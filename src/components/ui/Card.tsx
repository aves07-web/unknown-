import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const paddingClasses: Record<NonNullable<CardProps['padding']>, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
};

export function Card({
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'rounded-[12px] bg-[#FFFFFF] dark:bg-[#24171A] border border-[#EEDCD6] dark:border-[#3B252A]',
        paddingClasses[padding],
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}
