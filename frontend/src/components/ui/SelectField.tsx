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
  /** An option with value '' is a real choice (e.g. "None"); with none, an empty value shows the placeholder */
  options: SelectFieldOption[];
  value: string | null | undefined;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** Smaller, for filters and table toolbars */
  compact?: boolean;
  className?: string;
  /** Extra classes for the button that opens the list */
  buttonClassName?: string;
  /** Replaces the button's own look (border, size, colours), e.g. with a table cell's */
  triggerClassName?: string;
}

/** React Aria keys can't be '', so an option with value '' goes by this key */
export const EMPTY_KEY = '__none__';
const toKey = (v: string) => (v === '' ? EMPTY_KEY : v);
const fromKey = (k: string) => (k === EMPTY_KEY ? '' : k);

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
  onBlur,
  placeholder = 'Select…',
  isDisabled,
  isRequired,
  isInvalid,
  compact,
  className = '',
  buttonClassName = '',
  triggerClassName,
  id,
}) => {
  const hasEmpty = options.some((o) => o.value === '');
  const selectedKey = value == null || (value === '' && !hasEmpty) ? null : toKey(value);
  const look =
    triggerClassName ??
    `rounded-[var(--radius-control)] border bg-white px-3 text-ink ${compact ? 'h-9' : 'h-10'} text-sm ${
      isInvalid
        ? 'border-error shadow-[inset_0_0_0_1px_var(--color-error)]'
        : 'border-field data-[hovered]:border-field-hover data-[focus-visible]:border-focus-ring data-[focus-visible]:shadow-[inset_0_0_0_1px_var(--color-focus-ring)] data-[pressed]:border-focus-ring'
    } data-[disabled]:bg-line-soft data-[disabled]:text-ink-muted`;

  return (
    <Select
      data-select-label={label}
      aria-label={hideLabel ? label : undefined}
      selectedKey={selectedKey}
      onSelectionChange={(key) => key !== null && onChange(fromKey(String(key)))}
      onBlur={onBlur}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isRequired={isRequired}
      isInvalid={isInvalid}
      disabledKeys={options.filter((o) => o.disabled).map((o) => toKey(o.value))}
      className={`w-full text-left ${className}`}
    >
      {!hideLabel && <Label className="mb-1 block text-xs font-semibold text-ink-muted">{label}</Label>}
      <Button
        id={id}
        className={`flex w-full min-w-0 items-center justify-between gap-2 text-left outline-none transition-colors cursor-pointer data-[disabled]:cursor-not-allowed ${look} ${buttonClassName}`}
      >
        <SelectValue className="truncate data-[placeholder]:text-ink-muted" />
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 shrink-0 text-ink-muted" fill="currentColor">
          <path d="M2 5h12L8 12z" />
        </svg>
      </Button>
      {/* The popover scrolls, not the list, so a long list can't spill over the field (as in the tip reporting system) */}
      <Popover className="max-h-72 w-(--trigger-width) min-w-40 overflow-auto rounded-[var(--radius-control)] border border-line bg-white py-1 shadow-[0_8px_24px_rgba(25,33,43,0.16)] outline-none">
        <ListBox className="outline-none text-sm">
          {options.map((o) => (
            <ListBoxItem
              key={toKey(o.value)}
              id={toKey(o.value)}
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
};

/** The look of a list inside a table row (as SlipLines' cellClass): smaller and tighter */
export const cellTriggerClass = (invalid?: boolean) =>
  `h-9 rounded-md border bg-white px-2.5 text-xs text-ink ${
    invalid
      ? 'border-rose-600 shadow-[inset_0_0_0_1px_var(--color-rose-600)]'
      : 'border-field data-[hovered]:border-field-hover data-[focus-visible]:border-focus-ring data-[focus-visible]:shadow-[inset_0_0_0_1px_var(--color-focus-ring)]'
  } data-[disabled]:bg-line-soft data-[disabled]:text-ink-muted`;
