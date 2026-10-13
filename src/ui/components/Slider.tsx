import { useId } from 'react';
import { useT } from '../i18n/i18n';
import { Icon, type IconName } from './Icon';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  digits?: number;
  /** Double-clicking the label restores this value. */
  defaultValue?: number;
  onChange: (value: number) => void;
}

/** Compact labelled range input with its value, in the style of the Alice studio inspector. */
export function Slider({ label, value, min, max, step = 0.1, unit = '', digits = 1, defaultValue, onChange }: SliderProps) {
  const id = useId();
  const t = useT();
  return (
    <div className="slider">
      <label htmlFor={id} title={defaultValue !== undefined ? t('slider.reset') : undefined}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}>
        {label}
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)} />
      <output htmlFor={id}>{value.toFixed(digits)}{unit}</output>
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  title?: string;
}

interface SegmentedProps<T extends string> {
  value: T | undefined;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  small?: boolean;
  /** Show only the icons (labels move to the tooltip). */
  iconsOnly?: boolean;
}

export function Segmented<T extends string>({ value, options, onChange, small, iconsOnly }: SegmentedProps<T>) {
  return (
    <div className={'segmented' + (small ? ' small' : '')} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''}
          title={o.title ?? (iconsOnly ? o.label : undefined)} aria-label={o.label} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} />}
          {!iconsOnly && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}
