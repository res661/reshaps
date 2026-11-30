import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import styles from './Radio.module.css';

export interface RadioOption {
  value: string;
  label: string;
}

export interface RadioGroupProps {
  options: readonly RadioOption[];
  value: string;
  onChange: (value: string) => void;
  /** Подпись группы для скринридера. */
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function RadioGroup({
  options,
  value,
  onChange,
  label,
  disabled = false,
  className,
}: RadioGroupProps) {
  return (
    <div role="radiogroup" aria-label={label} className={cx(styles.group, className)}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={disabled}
            className={styles.row}
            onClick={() => {
              if (checked) return;
              haptic.selection();
              onChange(option.value);
            }}
          >
            <span className={cx(styles.dot, checked && styles.active)} />
            <span className={styles.label}>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
