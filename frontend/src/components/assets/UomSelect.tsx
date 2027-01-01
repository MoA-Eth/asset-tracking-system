import React, { useState } from 'react';
import { COMMON_UOMS, COMMON_UOM_OPTIONS } from './receipt-options';
import { cellClass } from './SlipLines';
import { SelectField, cellTriggerClass } from '../ui/SelectField';

const OTHER = '__OTHER__';

export interface UomSelectProps {
  id?: string;
  ariaLabel?: string;
  value?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
}

export const UomSelect: React.FC<UomSelectProps> = ({
  id,
  ariaLabel = 'Unit of measure',
  value = 'EA',
  onChange,
  onBlur,
  invalid,
}) => {
  const currentUpper = (value || '').trim().toUpperCase();
  const isStandard = COMMON_UOMS.includes(currentUpper);
  const [customMode, setCustomMode] = useState(false);

  if (customMode) {
    return (
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          autoFocus
          aria-label={ariaLabel}
          placeholder="e.g. TON"
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onBlur={onBlur}
          className={`${cellClass({ align: 'center', mono: true, invalid })} uppercase pr-5`}
        />
        <button
          type="button"
          onClick={() => {
            setCustomMode(false);
            if (!value) onChange('EA');
          }}
          title="Choose from standard units"
          aria-label="Back to standard units"
          className="absolute right-1 text-slate-400 hover:text-emerald-700 cursor-pointer text-xs font-bold"
        >
          ✕
        </button>
      </div>
    );
  }

  return (
    <SelectField
      id={id}
      label={ariaLabel}
      hideLabel
      options={[
        // A non-standard unit read from a slip is kept as a choice
        ...(value && !isStandard ? [{ value, label: value }] : []),
        ...COMMON_UOM_OPTIONS,
        { value: OTHER, label: '+ Other (type custom)…' },
      ]}
      value={isStandard ? currentUpper : (value ? value : 'EA')}
      onChange={(v) => {
        if (v === OTHER) {
          setCustomMode(true);
          onChange('');
        } else {
          onChange(v);
        }
      }}
      onBlur={onBlur}
      triggerClassName={`${cellTriggerClass(invalid)} font-mono uppercase !px-1.5`}
      buttonClassName="!gap-0.5"
    />
  );
};
