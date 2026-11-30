import { cx } from '../../lib/cx';
import styles from './Badge.module.css';

export type BadgeTone = 'accent' | 'danger' | 'neutral';

export interface BadgeProps {
  /** Число или короткий текст. Больше 99 → «99+». */
  count?: number | string;
  /** Точка без текста. */
  dot?: boolean;
  tone?: BadgeTone;
  className?: string;
}

export function Badge({ count, dot = false, tone = 'accent', className }: BadgeProps) {
  if (!dot && (count === undefined || count === null || count === '')) {
    return null;
  }

  if (dot) {
    return (
      <span
        className={cx(styles.badge, styles.dot, styles[tone], className)}
        aria-hidden="true"
      />
    );
  }

  const label =
    typeof count === 'number' && count > 99 ? '99+' : String(count);

  return <span className={cx(styles.badge, styles[tone], className)}>{label}</span>;
}
