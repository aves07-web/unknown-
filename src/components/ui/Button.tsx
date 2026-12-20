import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'signal';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#DC2636] text-[#FFFFFF] border border-[#DC2636] hover:bg-[#B91C1C] dark:bg-[#E53945] dark:text-[#FFFFFF] dark:border-[#E53945] dark:hover:bg-[#DC2636] dark:hover:text-[#FFFFFF]',
  signal:
    'bg-[#F5A623] text-[#09090B] border border-[#F5A623] hover:bg-[#E09416] dark:bg-[#FFB84D] dark:text-[#09090B] dark:border-[#FFB84D] dark:hover:bg-[#EEA436]',
  secondary:
    'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA] border border-[#E4E4E7] dark:border-[#262626] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B]',
  ghost:
    'bg-transparent text-[#71717A] dark:text-[#A1A1AA] border border-transparent hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] hover:text-[#09090B] dark:hover:text-[#FAFAFA]',
  danger:
    'bg-transparent text-[#9B1C2E] dark:text-[#F06475] border border-[#E4E4E7] dark:border-[#262626] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B]',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-3.5 py-2 text-xs',
  md: 'min-h-[44px] px-5 py-2.5 text-sm',
  lg: 'min-h-[48px] px-6 py-3 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap shrink-0 transition-colors duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636] dark:focus-visible:ring-[#E53945] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFFFF] dark:focus-visible:ring-offset-[#000000]',
        'disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
        variantClasses[variant],
        sizeClasses[size],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}
