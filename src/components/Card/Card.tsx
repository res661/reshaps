import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../../lib/cx';
import styles from './Card.module.css';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Внутренние отступы 16px. Для готовых блоков (шторка, пустое состояние) можно выключить. */
  padded?: boolean;
  children?: ReactNode;
}

export function Card({ padded = true, className, children, ...rest }: CardProps) {
  return (
    <div className={cx(styles.card, padded && styles.padded, className)} {...rest}>
      {children}
    </div>
  );
}
