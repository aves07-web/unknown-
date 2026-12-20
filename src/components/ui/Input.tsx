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
          className="text-xs font-medium text-[#2D1619] dark:text-[#F7ECEE]"
        >
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        className={[
          'w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-[8px]',
          'bg-[#FFFFFF] dark:bg-[#24171A] text-[#2D1619] dark:text-[#F7ECEE]',
          'placeholder:text-[#75565B] dark:placeholder:text-[#B89AA0]',
          'border transition-colors duration-150',
          errorText
            ? 'border-[#9B1C2E] dark:border-[#F06475]'
            : 'border-[#EEDCD6] dark:border-[#3B252A] focus:border-[#C83E4D] dark:focus:border-[#E05A68]',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E4D]/30 dark:focus-visible:ring-[#E05A68]/35',
          className,
        ].join(' ')}
        aria-invalid={Boolean(errorText)}
        {...rest}
      />
      {errorText ? (
        <p className="text-xs text-[#9B1C2E] dark:text-[#F06475]">{errorText}</p>
      ) : helperText ? (
        <p className="text-xs text-[#75565B] dark:text-[#B89AA0]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
