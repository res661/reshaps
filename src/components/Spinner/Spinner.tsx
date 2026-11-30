import { cx } from '../../lib/cx';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  size?: number;
  className?: string;
}

export function Spinner({ size = 18, className }: SpinnerProps) {
  return (
    <span
      className={cx(styles.spinner, className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}
