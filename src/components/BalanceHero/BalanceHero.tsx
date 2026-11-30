import { cx } from '../../lib/cx';
import styles from './BalanceHero.module.css';

export interface BalanceHeroProps {
  /** Подпись сверху, 13px --hint. */
  label: string;
  /** Крупное число без валюты. */
  amount: string;
  currency?: string;
  /** Таблетка справа, например «Рефералка». */
  tag?: string;
  hint?: string;
  className?: string;
}

/** Hero-блок дохода: подпись, крупная цифра 36px, таблетка-тег. */
export function BalanceHero({
  label,
  amount,
  currency,
  tag,
  hint,
  className,
}: BalanceHeroProps) {
  return (
    <div className={cx(styles.card, className)}>
      <div className={styles.top}>
        <span className={styles.label}>{label}</span>
        {tag ? <span className={styles.tag}>{tag}</span> : null}
      </div>
      <div className={styles.amountRow}>
        <span className={styles.amount}>{amount}</span>
        {currency ? <span className={styles.currency}>{currency}</span> : null}
      </div>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}
