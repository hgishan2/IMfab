import React, { useEffect, useState } from 'react';

interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'
  > {
  value: number;
  min?: number;
  max?: number;
  step?: number | 'any';
  allowDecimal?: boolean;
  onValueChange: (next: number) => void;
}

/**
 * Ergonomic numeric input that allows typing any number freely without fighting
 * cursor jumps or coarse step-25 constraints, clamping cleanly to [min, max].
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  min = 0,
  max = 5000,
  step = 1,
  allowDecimal = false,
  onValueChange,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const clampVal = (num: number): number => {
    const clamped = Math.min(max, Math.max(min, num));
    return allowDecimal ? Number(clamped.toFixed(2)) : Math.round(clamped);
  };

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (!raw.trim() || !Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const finalVal = clampVal(parsed);
    setDraft(String(finalVal));
    if (finalVal !== value) {
      onValueChange(finalVal);
    }
  };

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      step={step}
      value={focused ? draft : value}
      onFocus={(e) => {
        setFocused(true);
        setDraft(String(value));
        onFocus?.(e);
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const parsed = Number(nextRaw);
        if (nextRaw.trim() !== '' && Number.isFinite(parsed)) {
          if (parsed >= min && parsed <= max) {
            const normalized = allowDecimal ? Number(parsed.toFixed(2)) : Math.round(parsed);
            onValueChange(normalized);
          } else if (parsed > max) {
            onValueChange(max);
          }
        }
      }}
      onBlur={(e) => {
        setFocused(false);
        commitDraft(draft);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitDraft(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
};
