import React from 'react';
import { Button, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

export interface SelectFieldOption {
  value: string;
  label: string;
  /** Shown greyed out, can't be picked */
  disabled?: boolean;
}

export interface SelectFieldProps {
  /** Put on the button, so a <label htmlFor> elsewhere points at it */
  id?: string;
  /** Names the list: shown above it, or only to screen readers with hideLabel */
  label: string;
  hideLabel?: boolean;
  options: SelectFieldOption[];
  value: string | null | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** Smaller, for filters and table toolbars */
  compact?: boolean;
  className?: string;
  /** Extra classes for the button that opens the list */
  buttonClassName?: string;
}

/**
 * A drop-down list built on React Aria's Select, as the tip reporting system's is: a button showing the choice,
 * opening a list that keyboard, typing and screen readers can use. It keeps a hidden native <select> in step
 * with it (React Aria's, for forms and autofill), which tests pick from with selectField() from src/test.
 */
export const SelectField: React.FC<SelectFieldProps> = ({
  label,
  hideLabel,
  options,
  value,
  onChange,
  placeholder,
  isDisabled,
  isRequired,
  isInvalid,
  compact,
  className = '',
  buttonClassName = '',
  id,
}) => (
  <Select
    data-select-label={label}
    aria-label={hideLabel ? label : undefined}
    selectedKey={value || null}
    onSelectionChange={(key) => key !== null && onChange(String(key))}
    placeholder={placeholder}
    isDisabled={isDisabled}
    isRequired={isRequired}
    isInvalid={isInvalid}
    disabledKeys={options.filter((o) => o.disabled).map((o) => o.value)}
    className={`w-full text-left ${className}`}
  >
    {!hideLabel && <Label className="mb-1 block text-xs font-semibold text-ink-muted">{label}</Label>}
    <Button
      id={id}
      className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border bg-white px-3 text-left text-ink outline-none transition-colors cursor-pointer ${
        compact ? 'h-9 text-sm' : 'h-10 text-base'
      } ${
        isInvalid
          ? 'border-error shadow-[inset_0_0_0_1px_var(--color-error)]'
          : 'border-field data-[hovered]:border-field-hover data-[focus-visible]:border-focus-ring data-[focus-visible]:shadow-[inset_0_0_0_1px_var(--color-focus-ring)] data-[pressed]:border-focus-ring'
      } data-[disabled]:cursor-not-allowed data-[disabled]:bg-line-soft data-[disabled]:text-ink-muted ${buttonClassName}`}
    >
      <SelectValue className="truncate data-[placeholder]:text-ink-muted" />
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0 text-ink-muted" fill="currentColor">
        <path d="M2 5h12L8 12z" />
      </svg>
    </Button>
    {/* The popover scrolls, not the list, so a long list can't spill over the field (as in the tip reporting system) */}
    <Popover className="max-h-72 w-(--trigger-width) min-w-40 overflow-auto rounded-[var(--radius-control)] border border-line bg-white py-1 shadow-[0_8px_24px_rgba(25,33,43,0.16)] outline-none">
      <ListBox className={`outline-none ${compact ? 'text-sm' : 'text-base'}`}>
        {options.map((o) => (
          <ListBoxItem
            key={o.value}
            id={o.value}
            textValue={o.label}
            className="cursor-pointer px-3 py-1.5 text-ink outline-none data-[focused]:bg-ghost-hover data-[selected]:font-semibold data-[selected]:text-moa-green data-[disabled]:cursor-not-allowed data-[disabled]:text-slate-400"
          >
            {o.label}
          </ListBoxItem>
        ))}
      </ListBox>
    </Popover>
  </Select>
);
