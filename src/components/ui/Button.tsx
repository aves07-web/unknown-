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
    'bg-[#C83E4D] text-[#FFFFFF] border border-[#C83E4D] hover:bg-[#A62F3C] dark:bg-[#E05A68] dark:text-[#191012] dark:border-[#E05A68] dark:hover:bg-[#C84553] dark:hover:text-[#FFFFFF]',
  signal:
    'bg-[#F5A623] text-[#2D1619] border border-[#F5A623] hover:bg-[#E09416] dark:bg-[#FFB84D] dark:text-[#2D1619] dark:border-[#FFB84D] dark:hover:bg-[#EEA436]',
  secondary:
    'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE] border border-[#EEDCD6] dark:border-[#3B252A] hover:bg-[#FBF0EC] dark:hover:bg-[#2E1E22]',
  ghost:
    'bg-transparent text-[#75565B] dark:text-[#B89AA0] border border-transparent hover:bg-[#FBF0EC] dark:hover:bg-[#2E1E22] hover:text-[#2D1619] dark:hover:text-[#F7ECEE]',
  danger:
    'bg-transparent text-[#9B1C2E] dark:text-[#F06475] border border-[#EEDCD6] dark:border-[#3B252A] hover:bg-[#FDF0F2] dark:hover:bg-[#31151B]',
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
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D] dark:focus-visible:ring-[#E05A68] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFF8F5] dark:focus-visible:ring-offset-[#191012]',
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
