import React, { useId } from 'react';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  errorText?: string;
}

export function Input({
  label,
  helperText,
  errorText,
  id,
  className = '',
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="flex flex-col gap-1.5 w-full">
      {label ? (
        <label
          htmlFor={inputId}
          className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
        >
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        className={[
          'w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px]',
          'bg-[#FFFFFF] dark:bg-[#111111] text-[#09090B] dark:text-[#FAFAFA]',
          'placeholder:text-[#71717A] dark:placeholder:text-[#A1A1AA]',
          'border transition-colors duration-150',
          errorText
            ? 'border-[#9B1C2E] dark:border-[#F06475]'
            : 'border-[#E4E4E7] dark:border-[#262626] focus:border-[#DC2636] dark:focus:border-[#E53945]',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2636]/30 dark:focus-visible:ring-[#E53945]/35',
          className,
        ].join(' ')}
        aria-invalid={Boolean(errorText)}
        {...rest}
      />
      {errorText ? (
        <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">{errorText}</p>
      ) : helperText ? (
        <p className="text-xs text-[#71717A] dark:text-[#A1A1AA]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
