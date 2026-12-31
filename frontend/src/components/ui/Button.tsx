import React from 'react';
import { RefreshCw } from 'lucide-react';
import clsx from 'clsx';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  leftIcon,
  rightIcon,
  className,
  disabled,
  ...props
}) => {
  // The tip reporting system's staff buttons: flat, 3px corners, semibold, a blue focus ring
  const baseStyles =
    'inline-flex items-center justify-center font-semibold whitespace-nowrap rounded-[3px] border transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring';

  const sizeStyles: Record<ButtonSize, string> = {
    sm: 'h-9 px-3 text-sm gap-1.5',
    md: 'h-10 px-4 text-base gap-2',
    lg: 'h-11 px-5 text-base gap-2',
  };

  // primary: solid blue, the main action. secondary: white with blue text, its edge turns blue on hover.
  // outline: white with grey text (neutral). danger: solid red. ghost: no edge, a light grey square on hover.
  const variantStyles: Record<ButtonVariant, string> = {
    primary: 'border-moa-green bg-moa-green hover:border-moa-green-hover hover:bg-moa-green-hover active:bg-moa-green-deep text-white',
    success: 'border-moa-green bg-moa-green hover:border-moa-green-hover hover:bg-moa-green-hover active:bg-moa-green-deep text-white',
    secondary: 'border-line bg-white text-moa-green hover:border-moa-green active:bg-ghost-active',
    outline: 'border-line bg-white text-ink-muted hover:border-ink-muted active:bg-ghost-active',
    danger: 'border-error bg-error hover:border-error-hover hover:bg-error-hover text-white',
    ghost: 'border-transparent bg-transparent text-ink hover:bg-ghost-hover active:bg-ghost-active',
  };

  return (
    <button
      className={clsx(baseStyles, sizeStyles[size], variantStyles[variant], className)}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
      ) : (
        leftIcon && <span className="shrink-0">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </button>
  );
};
