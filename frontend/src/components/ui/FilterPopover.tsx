import React, { useState } from 'react';
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components';
import { ListFilter, X } from 'lucide-react';
import { SelectField } from './SelectField';

export interface FilterPopoverProps {
  label?: string;
  iconOnly?: boolean;
  ariaLabel?: string;
  title?: string;
  activeCount?: number;
  onReset?: () => void;
  /** What the Clear button beside the trigger does; defaults to onReset. Use it to also clear search or sort. */
  onClear?: () => void;
  /** Whether the Clear button shows; defaults to "any filter in the popover is active" */
  showClear?: boolean;
  resetLabel?: string;
  resultCountText?: string;
  children: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
  triggerId?: string;
}

/**
 * The filter button and its pop-up, built on React Aria's DialogTrigger and Popover as the tip reporting
 * system's are: focus moves into the pop-up and back to the button, Escape or a click outside closes it.
 * A bottom sheet on phones (<640px), a card under the button from tablets up.
 */
export const FilterPopover: React.FC<FilterPopoverProps> = ({
  label = 'Filter',
  iconOnly = false,
  ariaLabel,
  title = 'Filters',
  activeCount = 0,
  onReset,
  onClear,
  showClear,
  resetLabel = 'Reset all',
  resultCountText,
  children,
  align = 'right',
  className = '',
  triggerId = 'filter-popover-button',
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const hasActive = activeCount > 0;
  const clear = onClear ?? onReset;
  const clearShown = !!clear && (showClear ?? hasActive);
  const showText = !iconOnly && !!label;
  const accessibleLabel = ariaLabel || label || title || 'Filter assets';
  const lit = hasActive || isOpen;

  return (
    <div className={`relative inline-flex items-center gap-1.5 text-left ${className}`}>
      <DialogTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
        <Button
          id={triggerId}
          aria-label={`${accessibleLabel}${hasActive ? ` (${activeCount} active)` : ''}`}
          className={`inline-flex items-center justify-center gap-1.5 ${
            showText ? 'px-2.5 sm:px-3.5 h-9 text-xs' : 'px-2.5 h-9'
          } rounded-[3px] border font-semibold transition-colors cursor-pointer select-none outline-none data-[focus-visible]:shadow-[0_0_0_2px_var(--color-focus-ring)] ${
            lit
              ? 'border-moa-green bg-emerald-50/80 text-emerald-950'
              : 'border-line bg-white text-slate-800 data-[hovered]:border-moa-green data-[hovered]:text-moa-green'
          }`}
        >
          <span title={accessibleLabel} className="inline-flex items-center gap-1.5">
            <ListFilter className={`w-3.5 h-3.5 shrink-0 transition-colors ${lit ? 'text-emerald-800' : 'text-slate-700'}`} />
            {showText && <span className="hidden sm:inline">{label}</span>}
            {hasActive && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-moa-green px-1 text-xs font-bold text-white leading-none">
                {activeCount}
              </span>
            )}
          </span>
        </Button>

        {/* On phones the pop-up becomes a bottom sheet: these override the position React Aria sets */}
        <Popover
          placement={align === 'right' ? 'bottom end' : 'bottom start'}
          offset={8}
          className="w-88 max-w-[calc(100vw-1rem)] rounded-md border border-slate-200 bg-white shadow-lg outline-none animate-fadeIn max-sm:fixed! max-sm:inset-x-0! max-sm:top-auto! max-sm:bottom-0! max-sm:w-full! max-sm:max-w-none! max-sm:max-h-[85vh]! max-sm:rounded-b-none max-sm:rounded-t-2xl max-sm:border-x-0 max-sm:border-b-0 max-sm:shadow-[0_-12px_32px_rgba(25,33,43,0.18)]"
        >
          <Dialog aria-label={title} className="flex max-h-[inherit] flex-col p-4 outline-none max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            {({ close }) => (
              <>
                {/* Phone: drag handle and header */}
                <div className="flex sm:hidden flex-col mb-3">
                  <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-300" />
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-sm font-bold text-slate-900">{title}</span>
                    <Button
                      onPress={close}
                      className="rounded p-1 text-slate-400 outline-none data-[hovered]:bg-slate-100 data-[hovered]:text-slate-700 data-[focus-visible]:shadow-[0_0_0_2px_var(--color-focus-ring)] cursor-pointer"
                      aria-label="Close filters"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div className="flex max-h-[58vh] sm:max-h-[62vh] flex-col gap-4 overflow-y-auto overscroll-contain pr-1">
                  {children}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs">
                  <span className="truncate text-slate-500">{resultCountText ? `Showing ${resultCountText}` : ''}</span>
                  <div className="flex items-center gap-2">
                    {hasActive && onReset && (
                      <button
                        type="button"
                        onClick={onReset}
                        title="Reset all filters"
                        className="shrink-0 font-medium text-slate-600 transition hover:text-rose-700 hover:underline cursor-pointer py-1 px-2"
                      >
                        {resetLabel}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={close}
                      className="sm:hidden rounded bg-moa-green px-3.5 py-1.5 font-semibold text-white shadow-xs hover:bg-moa-green-hover cursor-pointer text-xs"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </>
            )}
          </Dialog>
        </Popover>
      </DialogTrigger>

      {/* Clear sits beside the trigger, so filters can be removed without opening the pop-up */}
      {clearShown && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear filters"
          title="Clear all filters"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[3px] text-xs font-semibold text-slate-600 hover:text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer select-none"
        >
          <X className="w-3.5 h-3.5" />
          <span>Clear</span>
        </button>
      )}
    </div>
  );
};

/**
 * Reusable Section component for items inside FilterPopover
 */
export const FilterSection: React.FC<{
  label: string;
  htmlFor?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ label, htmlFor, badge, children, className = '' }) => (
  <div className={className}>
    <div className="mb-1.5 flex items-center justify-between">
      <label htmlFor={htmlFor} className="block text-xs font-semibold text-slate-700">
        {label}
      </label>
      {badge && <span className="text-xs text-slate-400 font-medium">{badge}</span>}
    </div>
    {children}
  </div>
);

/**
 * A filter's drop-down list: SelectField, with the placeholder as its "all" choice (value 'ALL').
 * Tests pick from it with selectField(ariaLabel or placeholder).
 */
export const FilterSelect: React.FC<{
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { label: string; value: string }[];
  placeholder?: string;
  ariaLabel?: string;
}> = ({ id, value, onChange, options, placeholder, ariaLabel }) => {
  const choices = placeholder
    ? [{ value: 'ALL', label: placeholder }, ...options.filter((o) => o.value !== 'ALL')]
    : options;
  return (
    <SelectField
      id={id}
      compact
      hideLabel
      label={ariaLabel || placeholder || 'Select option'}
      options={choices}
      value={value || (placeholder ? 'ALL' : '')}
      onChange={onChange}
      placeholder={placeholder || 'Select option'}
    />
  );
};

/**
 * Pill button helper for segmented filter options (e.g. status)
 */
export const FilterPill: React.FC<{
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
  /** What the count means, on hover */
  title?: string;
}> = ({ label, count, active, onClick, title }) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    aria-pressed={active}
    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-xs font-semibold transition cursor-pointer select-none ${
      active
        ? 'bg-moa-green text-white shadow-xs'
        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 hover:text-slate-900'
    }`}
  >
    <span>{label}</span>
    {typeof count === 'number' && (
      <>
        {' '}
        <span
          className={`text-xs font-mono rounded px-1 py-0.2 leading-tight ${
            active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
          }`}
        >
          {count}
        </span>
      </>
    )}
  </button>
);

export default FilterPopover;
