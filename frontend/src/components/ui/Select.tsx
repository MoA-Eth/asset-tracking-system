import React, { forwardRef } from 'react';
import clsx from 'clsx';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options?: Array<{ value: string; label: string }>;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, helperText, options, children, className, id, required, ...props }, ref) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div className="w-full space-y-1">
        {label && (
          <label htmlFor={selectId} className="mb-1 block text-xs font-semibold text-ink-muted">
            {label} {required && <span className="text-error font-bold">*</span>}
          </label>
        )}
        <select
          id={selectId}
          ref={ref}
          required={required}
          className={clsx(
            'w-full h-10 px-3 bg-white border rounded-[3px] text-base text-ink transition-colors cursor-pointer',
            'focus:outline-none',
            error
              ? 'border-error shadow-[inset_0_0_0_1px_var(--color-error)] focus:border-error'
              : 'border-field hover:border-field-hover focus:border-focus-ring focus:shadow-[inset_0_0_0_1px_var(--color-focus-ring)]',
            className
          )}
          {...props}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        {error && <p className="mt-1 text-sm font-semibold text-error">{error}</p>}
        {!error && helperText && <p className="mt-1 text-xs text-ink-muted">{helperText}</p>}
      </div>
    );
  }
);

Select.displayName = 'Select';
