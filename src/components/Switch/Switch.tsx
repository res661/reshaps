import { cx } from '../../lib/cx';
import { haptic } from '../../lib/telegram';
import styles from './Switch.module.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Обязательная подпись для скринридера. */
  label: string;
  disabled?: boolean;
  id?: string;
}

export function Switch({ checked, onChange, label, disabled = false, id }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={cx(styles.switch, checked && styles.on)}
      onClick={() => {
        haptic.selection();
        onChange(!checked);
      }}
    >
      <span className={styles.knob} />
    </button>
  );
}
