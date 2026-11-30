import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import styles from './Checkbox.module.css';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}

/** Строка с чекбоксом в стиле iOS: вся строка — цель нажатия. */
export function Checkbox({ checked, onChange, children, disabled = false }: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      className={cx(styles.row, disabled && styles.disabled)}
      onClick={() => {
        haptic.tap();
        onChange(!checked);
      }}
    >
      <span className={cx(styles.box, checked && styles.checked)}>
        {checked ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}
      </span>
      <span className={styles.label}>{children}</span>
    </button>
  );
}
