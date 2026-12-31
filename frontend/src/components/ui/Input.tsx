import React, { forwardRef } from 'react';
import clsx from 'clsx';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, leftIcon, className, id, required, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div className="w-full space-y-1">
        {label && (
          <label htmlFor={inputId} className="mb-1 block text-xs font-semibold text-ink-muted">
            {label} {required && <span className="text-error font-bold">*</span>}
          </label>
        )}
        <div className="relative">
          {leftIcon && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
              {leftIcon}
            </div>
          )}
          <input
            id={inputId}
            ref={ref}
            required={required}
            className={clsx(
              'w-full h-10 px-3 bg-white border rounded-[3px] text-base text-ink placeholder-slate-400 transition-colors',
              'focus:outline-none',
              leftIcon ? 'pl-9' : 'pl-3',
              error
                ? 'border-error shadow-[inset_0_0_0_1px_var(--color-error)] focus:border-error'
                : 'border-field hover:border-field-hover focus:border-focus-ring focus:shadow-[inset_0_0_0_1px_var(--color-focus-ring)]',
              className
            )}
            {...props}
          />
        </div>
        {error && <p className="mt-1 text-sm font-semibold text-error">{error}</p>}
        {!error && helperText && <p className="mt-1 text-xs text-ink-muted">{helperText}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
